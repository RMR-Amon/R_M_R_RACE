/**
 * Draws the combat: pickups on the road, homing rockets with their countdown, bolts, mines (with
 * their lob), shock fields and the shock waves of the barge. It reads a CombatState, so it works the
 * same for the local world (single player) and the host's copy (LAN / online).
 *
 * All pickups together are three draw calls (blocks.ts). Every other object comes from a pool that
 * grows to the busiest moment of the race and is reused, and all geometries / materials are made
 * once: nothing is allocated per frame.
 */
import * as THREE from 'three';
import { makeLabel } from '../nameTag';
import type { Particles } from '../particles';
import { pose } from '../pose';
import type { Track } from '../track';
import { PickupBlocks } from './blocks';
import { COMBAT_RULES as R } from './config';
import { ShockFieldFx } from './field';
import { ABILITY_INFO } from './info';
import type { CombatState } from './view';
import { ShockWave, WAVE_TIME, type WaveSource } from './wave';

/** objects keyed by entity id; the ones not touched in a frame go back to the pool */
class Pool<T extends THREE.Object3D> {
  private free: T[] = [];
  private used = new Map<number, T>();
  private seen = new Set<number>();
  constructor(
    private readonly make: () => T,
    private readonly parent: THREE.Object3D,
  ) {}
  begin() {
    this.seen.clear();
  }
  /** the object of entity `id` and whether it is new this frame */
  get(id: number): { o: T; fresh: boolean } {
    let o = this.used.get(id);
    let fresh = false;
    if (!o) {
      o = this.free.pop() ?? this.create();
      this.used.set(id, o);
      o.visible = true;
      fresh = true;
    }
    this.seen.add(id);
    return { o, fresh };
  }
  end() {
    for (const [id, o] of this.used) {
      if (this.seen.has(id)) continue;
      o.visible = false;
      this.used.delete(id);
      this.free.push(o);
    }
  }
  get size() {
    return this.used.size + this.free.length;
  }
  each(fn: (o: T) => void) {
    for (const o of this.used.values()) fn(o);
    this.free.forEach(fn);
  }
  /** one hidden object made in advance, so the game can compile its shader before the race */
  prime() {
    if (this.free.length || this.used.size) return;
    const o = this.create();
    o.visible = false;
    this.free.push(o);
  }
  private create() {
    const o = this.make();
    this.parent.add(o);
    return o;
  }
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const MINE_LOB_HEIGHT = 5;
/** the countdown over a rocket: readable this close, gone further away (m) */
const LABEL_FAR = 190;
/** the last seconds of a rocket are shown in red */
const LABEL_LAST = 3;

export class CombatFx {
  readonly group = new THREE.Group();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly texs: THREE.Texture[] = [];
  private readonly blocks: PickupBlocks;
  // ---- entities
  private shunts: Pool<THREE.Group>;
  private bolts: Pool<THREE.Group>;
  private mines: Pool<THREE.Group>;
  private fields: Pool<ShockFieldFx>;
  private waves: Pool<ShockWave>;
  private waveList: { id: number; car: WaveSource; heading: number; r: number; back: boolean; t: number }[] = [];
  private waveId = 1;
  private glow: THREE.Texture;

  constructor(
    scene: THREE.Scene,
    private readonly particles: Particles,
    private readonly track: Track,
  ) {
    scene.add(this.group);
    this.glow = this.tex(glowTexture());
    this.blocks = new PickupBlocks(this.group, this.glow);

    // ---- shunt: a homing rocket (built along +z, the way it flies): white body, red nose and fins,
    // a flame and a glow at the nozzle
    const rocketCol = ABILITY_INFO.shunt.color;
    const body = this.geo(new THREE.CylinderGeometry(0.24, 0.27, 1.5, 14));
    body.rotateX(Math.PI / 2);
    const nose = this.geo(new THREE.ConeGeometry(0.24, 0.62, 14));
    nose.rotateX(Math.PI / 2);
    nose.translate(0, 0, 1.06);
    const band = this.geo(new THREE.CylinderGeometry(0.255, 0.255, 0.16, 14));
    band.rotateX(Math.PI / 2);
    band.translate(0, 0, 0.42);
    const nozzle = this.geo(new THREE.CylinderGeometry(0.2, 0.15, 0.22, 12));
    nozzle.rotateX(Math.PI / 2);
    nozzle.translate(0, 0, -0.86);
    // one fin: a thin swept plate from the body outwards
    const finShape = new THREE.Shape();
    finShape.moveTo(0, -0.62);
    finShape.lineTo(0.42, -0.86);
    finShape.lineTo(0.42, -0.6);
    finShape.lineTo(0, -0.2);
    finShape.closePath();
    const fin = this.geo(new THREE.ExtrudeGeometry(finShape, { depth: 0.04, bevelEnabled: false }));
    fin.translate(0, 0, -0.02);
    // the shape is drawn in x / y; turn it so it runs along z and stands out sideways
    fin.rotateX(Math.PI / 2);
    fin.translate(0.22, 0, 0);
    const flame = this.geo(new THREE.ConeGeometry(0.17, 1.1, 10, 1, true));
    flame.rotateX(-Math.PI / 2);
    // base at the origin, tip backwards: the flicker stretches it from the nozzle
    flame.translate(0, 0, -0.55);
    const hullMat = this.mat(new THREE.MeshStandardMaterial({ color: '#f1f5f9', metalness: 0.45, roughness: 0.35 }));
    const redMat = this.mat(new THREE.MeshStandardMaterial({ color: rocketCol, emissive: rocketCol, emissiveIntensity: 0.35, metalness: 0.3, roughness: 0.4 }));
    const nozzleMat = this.mat(new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.8, roughness: 0.3 }));
    const flameMat = this.mat(new THREE.MeshBasicMaterial({ color: '#fdba74', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    const exhaust = this.mat(new THREE.SpriteMaterial({ map: this.glow, color: '#fb923c', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    const warn = this.mat(new THREE.SpriteMaterial({ map: this.glow, color: rocketCol, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.shunts = new Pool(() => {
      const g = new THREE.Group();
      const rocket = new THREE.Group();
      rocket.name = 'rocket';
      rocket.add(new THREE.Mesh(body, hullMat), new THREE.Mesh(nose, redMat), new THREE.Mesh(band, redMat), new THREE.Mesh(nozzle, nozzleMat));
      for (let k = 0; k < 4; k++) {
        const f = new THREE.Mesh(fin, redMat);
        f.rotation.z = (k * Math.PI) / 2 + Math.PI / 4;
        rocket.add(f);
      }
      const fl = new THREE.Mesh(flame, flameMat);
      fl.name = 'flame';
      fl.position.z = -0.95;
      rocket.add(fl);
      const glow = new THREE.Sprite(exhaust);
      glow.position.z = -1.1;
      glow.scale.setScalar(1.9);
      // a faint red glow around the whole rocket: easy to spot in the mirrors and from far away
      const halo = new THREE.Sprite(warn);
      halo.scale.setScalar(3.4);
      // a bit larger than life: readable from a few car lengths away
      g.scale.setScalar(1.35);
      // the seconds until it destroys itself
      const label = makeLabel(150, 60);
      label.sprite.name = 'label';
      g.userData.count = label.draw;
      this.ownedMats.push(label.sprite.material);
      this.texs.push(label.sprite.material.map!);
      g.add(rocket, glow, halo, label.sprite);
      return g;
    }, this.group);

    // ---- bolt: a stretched bright slug along its heading
    const slug = this.geo(new THREE.CapsuleGeometry(0.13, 1.9, 4, 8));
    slug.rotateX(Math.PI / 2);
    const boltMat = this.mat(new THREE.MeshBasicMaterial({ color: '#ffe4f5' }));
    const boltHalo = this.mat(new THREE.SpriteMaterial({ map: this.glow, color: ABILITY_INFO.bolt.color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.bolts = new Pool(() => {
      const g = new THREE.Group();
      const halo = new THREE.Sprite(boltHalo);
      halo.scale.set(2, 2, 1);
      g.add(new THREE.Mesh(slug, boltMat), halo);
      return g;
    }, this.group);

    // ---- mine: a dark disc with a blinking dome and its trigger radius on the road
    const disc = this.geo(new THREE.CylinderGeometry(0.85, 0.95, 0.28, 18));
    const dome = this.geo(new THREE.SphereGeometry(0.42, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2));
    const zone = this.geo(new THREE.RingGeometry(0.92, 1, 40));
    zone.rotateX(-Math.PI / 2);
    const discMat = this.mat(new THREE.MeshStandardMaterial({ color: '#1f2937', metalness: 0.7, roughness: 0.35 }));
    const mineCol = ABILITY_INFO.mine.color;
    this.mines = new Pool(() => {
      const g = new THREE.Group();
      const d = new THREE.Mesh(disc, discMat);
      d.castShadow = true;
      const lamp = new THREE.Mesh(dome, new THREE.MeshStandardMaterial({ color: mineCol, emissive: mineCol, emissiveIntensity: 1.5 }));
      lamp.name = 'lamp';
      lamp.position.y = 0.14;
      const z = new THREE.Mesh(zone, new THREE.MeshBasicMaterial({ color: mineCol, transparent: true, opacity: 0.35, depthWrite: false }));
      z.name = 'zone';
      z.position.y = -0.1;
      g.add(d, lamp, z);
      this.owned(lamp, z);
      return g;
    }, this.group);

    this.fields = new Pool(() => new ShockFieldFx(), this.group);
    this.waves = new Pool(() => new ShockWave(), this.group);

    // one hidden object of every kind exists from the start: the engine compiles their shaders
    // while the intro runs (Game.warmShaders), not when the first shot of the race appears
    for (const pool of [this.shunts, this.bolts, this.mines, this.fields, this.waves] as Pool<THREE.Object3D>[]) pool.prime();
  }

  private ownedMats: THREE.Material[] = [];

  /** per-object materials (opacity animated per object) are freed with the pool */
  private owned(...meshes: THREE.Mesh[]) {
    for (const m of meshes) this.ownedMats.push(m.material as THREE.Material);
  }
  private geo<G extends THREE.BufferGeometry>(g: G): G {
    this.geos.push(g);
    return g;
  }
  private mat<M extends THREE.Material>(m: M): M {
    this.mats.push(m);
    return m;
  }
  private tex<T extends THREE.Texture>(t: T): T {
    this.texs.push(t);
    return t;
  }

  private readonly grade = { gx: 0, gz: 0 };

  /** something lying on the road somewhere: square to its slope */
  private lay(o: THREE.Object3D, x: number, z: number) {
    pose(o, this.track.gradeAt(this.track.project(x, z), this.grade), 0);
  }

  /** the shock wave of a barge: spreads around `car` up to `radius` and moves with it (`back`: only behind it) */
  wave(car: WaveSource, radius: number, back: boolean) {
    this.waveList.push({ id: this.waveId++, car, heading: car.heading, r: radius, back, t: 0 });
  }

  /** objects in the pools (the performance test reads it) */
  get pooled() {
    return this.shunts.size + this.bolts.size + this.mines.size + this.fields.size + this.waves.size;
  }

  update(s: CombatState, time: number, dt: number, eye: THREE.Vector3) {
    const now = s.time;
    this.blocks.update(s.pickups, time, dt, eye);
    // ---- shots
    this.shunts.begin();
    this.bolts.begin();
    for (const sh of s.shots) {
      const pool = sh.kind === 'bolt' ? this.bolts : this.shunts;
      const { o, fresh } = pool.get(sh.id);
      // nose up or down hill, as it flies
      const far = fresh ? 0 : Math.hypot(sh.x - o.position.x, sh.z - o.position.z);
      const climb = far > 0.2 ? Math.atan2(sh.y - o.position.y, far) : 0;
      const pitch = fresh ? 0 : o.rotation.x + (-climb - o.rotation.x) * (1 - Math.exp(-10 * dt));
      o.position.set(sh.x, sh.y, sh.z);
      o.rotation.set(pitch, sh.heading, 0, 'YXZ');
      if (sh.kind === 'bolt') continue;
      // the rocket rolls around its axis and its flame flickers
      const rocket = o.getObjectByName('rocket');
      if (rocket) rocket.rotation.z = time * 9 + sh.id;
      const flame = o.getObjectByName('flame');
      if (flame) flame.scale.set(1, 1, 0.75 + Math.random() * 0.5);
      this.countdown(o, sh.life, eye);
      // fire and smoke behind the nozzle
      const bx = sh.x - Math.sin(sh.heading) * 1.4;
      const bz = sh.z - Math.cos(sh.heading) * 1.4;
      if (Math.random() < 0.9) {
        const fire = Math.random() > 0.45;
        this.particles.emit(bx, sh.y, bz, (Math.random() - 0.5) * 1.5, (Math.random() - 0.2) * 1.5, (Math.random() - 0.5) * 1.5, fire ? (Math.random() > 0.5 ? '#fb923c' : '#fde68a') : '#9ca3af', fire ? 0.5 : 0.8, fire ? 0.25 : 0.5);
      }
    }
    this.shunts.end();
    this.bolts.end();

    // ---- mines: lobbed in an arc, then lying armed (the lamp blinks faster once armed)
    this.mines.begin();
    for (const m of s.mines) {
      const { o, fresh } = this.mines.get(m.id);
      if (fresh) {
        o.userData.fromY = this.track.levelAt(this.track.project(m.fromX, m.fromZ));
        o.userData.lies = false;
      }
      if (now < m.landAt && m.landAt > m.launchedAt) {
        const k = Math.max(0, Math.min(1, (now - m.launchedAt) / (m.landAt - m.launchedAt)));
        const y = o.userData.fromY + (m.y - o.userData.fromY) * k;
        o.position.set(m.fromX + (m.x - m.fromX) * k, y + 4 * k * (1 - k) * MINE_LOB_HEIGHT + 0.15, m.fromZ + (m.z - m.fromZ) * k);
        o.rotation.set(k * 9, 0, k * 5);
      } else {
        o.position.set(m.x, m.y + 0.15, m.z);
        if (!o.userData.lies) {
          o.userData.lies = true;
          this.lay(o, m.x, m.z);
        } else o.rotateY(dt * 0.5);
      }
      const armed = now >= m.armAt;
      const lamp = o.getObjectByName('lamp') as THREE.Mesh;
      (lamp.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(time * (armed ? 14 : 5)) > 0 ? 2.2 : 0.4;
      const zone = o.getObjectByName('zone') as THREE.Mesh;
      zone.visible = armed && now >= m.landAt;
      zone.scale.setScalar(m.radius);
      const fade = Math.min(1, (m.dieAt - now) / 1.5);
      (zone.material as THREE.MeshBasicMaterial).opacity = 0.35 * Math.max(0, fade);
    }
    this.mines.end();

    // ---- shock fields: a warning, then lightning with sparks, then they fade out
    this.fields.begin();
    for (const f of s.fields) {
      const { o, fresh } = this.fields.get(f.id);
      if (fresh) this.lay(o, f.x, f.z);
      const live = now >= f.liveAt;
      o.show(f.x, f.y, f.z, f.radius, live, Math.max(0, Math.min(1, (f.dieAt - now) / 0.8)), time);
      if (live && Math.random() < 0.6) {
        const a = Math.random() * Math.PI * 2;
        const rr = Math.random() * f.radius;
        this.particles.emit(f.x + Math.cos(a) * rr, f.y + 0.3 + Math.random() * 2.5, f.z + Math.sin(a) * rr, 0, 1.5, 0, Math.random() > 0.5 ? '#a5f3fc' : '#ffffff', 0.35, 0.25);
      }
    }
    this.fields.end();

    // ---- shock waves
    this.waves.begin();
    for (let i = this.waveList.length - 1; i >= 0; i--) {
      const w = this.waveList[i];
      w.t += dt;
      if (w.t >= WAVE_TIME) {
        this.waveList.splice(i, 1);
        continue;
      }
      const { o } = this.waves.get(w.id);
      const edge = o.show(w.car, w.heading, w.r, w.back, w.t, time);
      // sparks jump off the ring while it grows
      if (edge > 0)
        for (let n = 0; n < 3; n++) {
          const a = w.back ? w.heading + Math.PI + (Math.random() - 0.5) * 2 * R.BARGE.CONE_BACK : Math.random() * Math.PI * 2;
          const sx = Math.sin(a);
          const sz = Math.cos(a);
          const v = 9 + Math.random() * 10;
          this.particles.emit(w.car.x + sx * edge, w.car.y + 0.3, w.car.z + sz * edge, sx * v, 2 + Math.random() * 4, sz * v, Math.random() > 0.55 ? '#ffd166' : '#c9b6ff', 0.4, 0.35, 12);
        }
    }
    this.waves.end();
  }

  /** the seconds left over a rocket: the same size on screen at any distance, red at the end */
  private countdown(o: THREE.Object3D, life: number, eye: THREE.Vector3) {
    const label = o.getObjectByName('label') as THREE.Sprite;
    const dist = eye.distanceTo(o.position);
    label.visible = dist < LABEL_FAR;
    if (!label.visible) return;
    const grow = Math.min(5, Math.max(0.8, dist / 24));
    label.scale.set(1.75 * grow, 0.7 * grow, 1);
    label.position.y = 0.75 + 0.45 * grow;
    (o.userData.count as ReturnType<typeof makeLabel>['draw'])(`⏱ ${life.toFixed(1)}`, life <= LABEL_LAST ? 'rgba(220,38,38,0.95)' : 'rgba(10,12,26,0.82)');
  }

  dispose() {
    this.group.removeFromParent();
    this.blocks.dispose();
    this.waves.each((w) => w.dispose());
    ShockWave.disposeShared();
    this.fields.each((f) => f.dispose());
    ShockFieldFx.disposeShared();
    for (const g of this.geos) g.dispose();
    for (const m of [...this.mats, ...this.ownedMats]) m.dispose();
    for (const t of this.texs) t.dispose();
  }
}

/** the trigger radius a mine shows (for the HUD legend) */
export const MINE_RADIUS = R.MINE.RADIUS;
