/**
 * Draws the combat: pickups on the road, homing rockets, bolts, mines (with their lob), shock
 * fields and the barge shock waves. It reads a CombatState, so it works the same
 * for the local world (single player) and the host's copy (LAN / online).
 *
 * Every object comes from a pool that grows to the busiest moment of the race and is reused, and
 * all geometries / materials are made once: nothing is allocated per frame.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Particles } from '../particles';
import { ABILITY_IDS, COMBAT_RULES as R, type AbilityId } from './config';
import { drawAbilityBadge } from './icons';
import { ABILITY_INFO } from './info';
import type { CombatState } from './view';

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

/** a face of a pickup block: dark glass with a rim in the ability colour and its badge */
function blockTexture(id: AbilityId, color: string) {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, 'rgba(40,44,66,0.95)');
  g.addColorStop(1, 'rgba(8,10,20,0.95)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // rim, and a thin light line inside it
  ctx.lineWidth = 16;
  ctx.strokeStyle = color;
  ctx.strokeRect(8, 8, S - 16, S - 16);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.strokeRect(22, 22, S - 44, S - 44);
  drawAbilityBadge(ctx, id, color, S / 2, S / 2, 184);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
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
/** edge of a pickup block (m): taller than the cars, so a row reads from far away */
const PICKUP_SIZE = 2.8;
/**
 * The block's centre over the pickup point, and the road under it (the point is 1.4 m up). The
 * lift keeps the lowest corner of the bobbing, tilting block clear of the road. The ring on the
 * road (1.05–1.28 × the edge) is about where a car takes the pickup (PICKUPS.RADIUS).
 */
const PICKUP_LIFT = 0.65;
const PICKUP_GROUND = -1.35;

export class CombatFx {
  readonly group = new THREE.Group();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly texs: THREE.Texture[] = [];
  // ---- pickups: one block per spot (fixed for the race)
  private pickupObjs: { g: THREE.Group; block: THREE.Mesh; halo: THREE.Sprite; ring: THREE.Mesh; scale: number; ability: AbilityId | null }[] = [];
  private blockMat = {} as Record<AbilityId, THREE.MeshStandardMaterial>;
  private ringMat = {} as Record<AbilityId, THREE.MeshBasicMaterial>;
  private haloMat = {} as Record<AbilityId, THREE.SpriteMaterial>;
  // ---- entities
  private shunts: Pool<THREE.Group>;
  private bolts: Pool<THREE.Group>;
  private mines: Pool<THREE.Group>;
  private fields: Pool<THREE.Group>;
  private waves: Pool<THREE.Mesh>;
  private waveList: { id: number; x: number; y: number; z: number; r: number; t: number; color: THREE.Color }[] = [];
  private waveId = 1;
  private glow: THREE.Texture;

  constructor(
    scene: THREE.Scene,
    private readonly particles: Particles,
  ) {
    scene.add(this.group);
    this.glow = this.tex(glowTexture());
    // a big rounded block with the ability's picture on every side, a glow around it and a ring on
    // the road under it: readable from far away and clearly showing what it gives
    const block = this.geo(new RoundedBoxGeometry(PICKUP_SIZE, PICKUP_SIZE, PICKUP_SIZE, 3, PICKUP_SIZE * 0.1));
    const ring = this.geo(new THREE.RingGeometry(PICKUP_SIZE * 1.05, PICKUP_SIZE * 1.28, 40));
    ring.rotateX(-Math.PI / 2);
    for (const a of ABILITY_IDS) {
      const col = ABILITY_INFO[a].color;
      const face = this.tex(blockTexture(a, col));
      this.blockMat[a] = this.mat(
        new THREE.MeshStandardMaterial({ map: face, emissive: '#ffffff', emissiveMap: face, emissiveIntensity: 0.6, roughness: 0.32, metalness: 0.15, transparent: true, opacity: 0.97 }),
      );
      this.ringMat[a] = this.mat(new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
      this.haloMat[a] = this.mat(new THREE.SpriteMaterial({ map: this.glow, color: col, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    }
    this.makePickupObjects = () => {
      const g = new THREE.Group();
      const b = new THREE.Mesh(block, this.blockMat.nitro);
      b.castShadow = true;
      const halo = new THREE.Sprite(this.haloMat.nitro);
      halo.scale.setScalar(PICKUP_SIZE * 2.3);
      const r = new THREE.Mesh(ring, this.ringMat.nitro);
      g.add(halo, b, r);
      this.group.add(g);
      return { g, block: b, halo, ring: r, scale: 0, ability: null };
    };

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
      g.add(rocket, glow, halo);
      return g;
    }, this.group);

    // ---- bolt: a stretched bright slug along its heading
    const slug = this.geo(new THREE.CapsuleGeometry(0.13, 1.9, 4, 8));
    slug.rotateX(Math.PI / 2);
    const boltMat = this.mat(new THREE.MeshBasicMaterial({ color: '#fef9c3' }));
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


    // ---- shock field: an electric column on the road (blinks while it warns, glows while live)
    const column = this.geo(new THREE.CylinderGeometry(1, 1, 3.2, 28, 1, true));
    column.translate(0, 1.6, 0);
    const floor = this.geo(new THREE.CircleGeometry(1, 32));
    floor.rotateX(-Math.PI / 2);
    const shockCol = ABILITY_INFO.shock.color;
    this.fields = new Pool(() => {
      const g = new THREE.Group();
      const c = new THREE.Mesh(column, new THREE.MeshBasicMaterial({ color: shockCol, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      c.name = 'column';
      const f = new THREE.Mesh(floor, new THREE.MeshBasicMaterial({ color: shockCol, transparent: true, opacity: 0.25, depthWrite: false }));
      f.name = 'floor';
      f.position.y = 0.06;
      g.add(c, f);
      this.owned(c, f);
      return g;
    }, this.group);

    // ---- barge: a ring that sweeps outwards
    const wave = this.geo(new THREE.RingGeometry(0.86, 1, 48));
    wave.rotateX(-Math.PI / 2);
    this.waves = new Pool(() => {
      const m = new THREE.Mesh(wave, new THREE.MeshBasicMaterial({ color: ABILITY_INFO.barge.color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      this.owned(m);
      return m;
    }, this.group);

    // one hidden object of every kind exists from the start: the engine compiles their shaders
    // while the intro runs (Game.warmShaders), not when the first shot of the race appears
    for (const pool of [this.shunts, this.bolts, this.mines, this.fields, this.waves] as Pool<THREE.Object3D>[]) pool.prime();
    const first = this.makePickupObjects();
    first.g.visible = false;
    this.pickupObjs.push(first);
  }

  private makePickupObjects: () => CombatFx['pickupObjs'][number];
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

  /** a barge shock wave at (x, z) growing to `radius` */
  wave(x: number, y: number, z: number, radius: number, color = ABILITY_INFO.barge.color) {
    this.waveList.push({ id: this.waveId++, x, y, z, r: radius, t: 0, color: new THREE.Color(color) });
  }

  /** objects in the pools (the performance test reads it) */
  get pooled() {
    return this.shunts.size + this.bolts.size + this.mines.size + this.fields.size + this.waves.size;
  }

  update(s: CombatState, time: number, dt: number) {
    const now = s.time;
    // ---- pickups: spin, bob, grow back in after a respawn
    while (this.pickupObjs.length < s.pickups.length) this.pickupObjs.push(this.makePickupObjects());
    s.pickups.forEach((k, i) => {
      const o = this.pickupObjs[i];
      if (o.ability !== k.ability) {
        o.ability = k.ability;
        o.block.material = this.blockMat[k.ability];
        o.halo.material = this.haloMat[k.ability];
        o.ring.material = this.ringMat[k.ability];
      }
      o.scale = k.active ? Math.min(1, o.scale + dt * 3) : 0;
      o.g.visible = o.scale > 0.01;
      if (!o.g.visible) return;
      const e = 1 - (1 - o.scale) ** 3;
      // the block floats over the road (its bottom stays clear of it) and turns slowly
      const bob = Math.sin(time * 2.4 + i) * 0.18;
      o.g.position.set(k.x, k.y + PICKUP_LIFT + bob, k.z);
      o.g.scale.setScalar(e);
      o.block.rotation.set(Math.sin(time * 1.3 + i) * 0.12, time * 1.1 + i, 0);
      // the ring stays on the road
      o.ring.position.y = (PICKUP_GROUND - PICKUP_LIFT - bob) / Math.max(0.05, e);
    });

    // ---- shots
    this.shunts.begin();
    this.bolts.begin();
    for (const sh of s.shots) {
      const pool = sh.kind === 'bolt' ? this.bolts : this.shunts;
      const { o } = pool.get(sh.id);
      o.position.set(sh.x, sh.y, sh.z);
      o.rotation.set(0, sh.heading, 0);
      if (sh.kind === 'bolt') continue;
      // the rocket rolls around its axis and its flame flickers
      const rocket = o.getObjectByName('rocket');
      if (rocket) rocket.rotation.z = time * 9 + sh.id;
      const flame = o.getObjectByName('flame');
      if (flame) flame.scale.set(1, 1, 0.75 + Math.random() * 0.5);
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
      const { o } = this.mines.get(m.id);
      if (now < m.landAt && m.landAt > m.launchedAt) {
        const k = Math.max(0, Math.min(1, (now - m.launchedAt) / (m.landAt - m.launchedAt)));
        o.position.set(m.fromX + (m.x - m.fromX) * k, m.y + 4 * k * (1 - k) * MINE_LOB_HEIGHT + 0.15, m.fromZ + (m.z - m.fromZ) * k);
        o.rotation.set(k * 9, 0, k * 5);
      } else {
        o.position.set(m.x, m.y + 0.15, m.z);
        o.rotation.set(0, time * 0.5, 0);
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

    // ---- shock fields: warning blink, live glow with sparks, fade out
    this.fields.begin();
    for (const f of s.fields) {
      const { o } = this.fields.get(f.id);
      o.position.set(f.x, f.y, f.z);
      o.scale.set(f.radius, 1, f.radius);
      const live = now >= f.liveAt;
      const fade = Math.max(0, Math.min(1, (f.dieAt - now) / 0.8));
      const col = o.getObjectByName('column') as THREE.Mesh;
      const flo = o.getObjectByName('floor') as THREE.Mesh;
      const blink = Math.sin(time * 18) > 0 ? 1 : 0.25;
      (col.material as THREE.MeshBasicMaterial).opacity = (live ? 0.32 + Math.sin(time * 30) * 0.08 : 0.16 * blink) * fade;
      (flo.material as THREE.MeshBasicMaterial).opacity = (live ? 0.3 : 0.12 * blink) * fade;
      col.visible = live || blink > 0.5;
      if (live && Math.random() < 0.6) {
        const a = Math.random() * Math.PI * 2;
        const rr = Math.random() * f.radius;
        this.particles.emit(f.x + Math.cos(a) * rr, f.y + 0.3 + Math.random() * 2.5, f.z + Math.sin(a) * rr, 0, 1.5, 0, Math.random() > 0.5 ? '#a5f3fc' : '#ffffff', 0.35, 0.25);
      }
    }
    this.fields.end();

    // ---- barge waves
    this.waves.begin();
    for (let i = this.waveList.length - 1; i >= 0; i--) {
      const w = this.waveList[i];
      w.t += dt;
      const k = w.t / 0.4;
      if (k >= 1) {
        this.waveList.splice(i, 1);
        continue;
      }
      const { o } = this.waves.get(w.id);
      const r = 2 + (w.r - 2) * (1 - (1 - k) ** 2);
      o.position.set(w.x, w.y + 0.4, w.z);
      o.scale.setScalar(r);
      const m = o.material as THREE.MeshBasicMaterial;
      m.color.copy(w.color);
      m.opacity = 0.85 * (1 - k);
    }
    this.waves.end();
  }

  dispose() {
    this.group.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of [...this.mats, ...this.ownedMats]) m.dispose();
    for (const t of this.texs) t.dispose();
  }
}

/** the trigger radius a mine shows (for the HUD legend) */
export const MINE_RADIUS = R.MINE.RADIUS;
