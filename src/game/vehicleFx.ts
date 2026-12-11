/**
 * The moving parts of one car, configured per car: nitro flames at the car's own exhaust pipes,
 * suspension that compresses on landings and bumps, engine vibration, the shield (a shell shaped
 * like the car, see shell.ts) and electric arcs, and the damage states (darker paint, smoke from
 * where the engine sits, a sagging body when the car is disabled).
 *
 * The configuration comes from the car's class and is varied per car, so no two models move or burn
 * exactly alike. Geometries and materials shared by all cars are made once per race (RigAssets);
 * nothing here allocates per frame.
 */
import * as THREE from 'three';
import type { BodyType, CarDef, EngineKind } from './types';
import type { CarModel } from './cars/core';
import { arcMaterial, buildShell, shieldMaterial, type Shell, type ShieldUniforms } from './shell';

export interface VehicleFxConfig {
  /** nitro flame: outer colour, core colour, length and width (car units) */
  flame: { color: string; core: string; length: number; width: number };
  /** suspension: how far the body can sink (m), spring rate (1/s²), damping (1/s), roll / pitch per class */
  suspension: { travel: number; spring: number; damping: number; roll: number; pitch: number };
  /** engine vibration amplitude (m) at full revs */
  vibration: number;
  /** where damage smoke comes out (body-local): over the engine */
  engineAt: THREE.Vector3;
}

const CLASS: Record<BodyType, { flame: VehicleFxConfig['flame']; suspension: VehicleFxConfig['suspension']; vibration: number; engineRear: boolean }> = {
  // open-wheelers: stiff, short blue-white flames from the single central pipe
  f1: { flame: { color: '#60a5fa', core: '#e0f2fe', length: 1.0, width: 0.16 }, suspension: { travel: 0.035, spring: 260, damping: 26, roll: 0.045, pitch: 0.018 }, vibration: 0.006, engineRear: true },
  gt: { flame: { color: '#fb923c', core: '#fef3c7', length: 1.2, width: 0.2 }, suspension: { travel: 0.07, spring: 150, damping: 17, roll: 0.075, pitch: 0.028 }, vibration: 0.008, engineRear: false },
  proto: { flame: { color: '#38bdf8', core: '#f0f9ff', length: 1.35, width: 0.18 }, suspension: { travel: 0.05, spring: 200, damping: 22, roll: 0.055, pitch: 0.022 }, vibration: 0.006, engineRear: true },
  // rally cars: soft and bouncy, long popping orange flames
  rally: { flame: { color: '#f97316', core: '#fde68a', length: 1.1, width: 0.22 }, suspension: { travel: 0.13, spring: 95, damping: 11, roll: 0.11, pitch: 0.04 }, vibration: 0.011, engineRear: false },
  hyper: { flame: { color: '#a855f7', core: '#f5d0fe', length: 1.45, width: 0.2 }, suspension: { travel: 0.06, spring: 170, damping: 19, roll: 0.065, pitch: 0.025 }, vibration: 0.007, engineRear: true },
};

/** bigger engines shake more and spit longer flames */
const ENGINE_SIZE: Partial<Record<EngineKind, number>> = { i4: 0.85, i5: 0.9, boxer: 0.9, v6: 0.95, v8: 1.08, v10: 1.12, v12: 1.15, f1: 1, f1h: 1, diesel: 1.1, single: 0.75, electric: 0.7 };

function hash01(s: string, salt: number) {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10007) / 10007;
}

/** the configuration of one car: its class, its engine and a stable per-car variation */
export function vehicleConfig(def: CarDef, model: Pick<CarModel, 'length' | 'wheelRadius'>): VehicleFxConfig {
  const c = CLASS[def.body];
  const v = (salt: number, lo: number, hi: number) => lo + (hi - lo) * hash01(def.id, salt);
  const size = ENGINE_SIZE[def.engine] ?? 1;
  // an electric car has no exhaust flame colour of its own: its glow colour, or a cold cyan
  const color = def.engine === 'electric' ? def.glow ?? '#22d3ee' : def.glow && def.body === 'hyper' ? def.glow : c.flame.color;
  return {
    flame: { color, core: c.flame.core, length: c.flame.length * size * v(11, 0.9, 1.1), width: c.flame.width * v(12, 0.9, 1.15) },
    suspension: { ...c.suspension, travel: c.suspension.travel * v(13, 0.85, 1.15), spring: c.suspension.spring * v(14, 0.9, 1.1) },
    vibration: c.vibration * size,
    engineAt: new THREE.Vector3(0, model.wheelRadius * 2.1, (c.engineRear ? -1 : 1) * model.length * 0.3),
  };
}

/** geometries / materials every car of a race shares */
export interface RigAssets {
  flameGeo: THREE.ConeGeometry;
  /** the shell of every car model, by car id */
  shells: Map<string, Shell>;
  flameMats: Map<string, THREE.MeshBasicMaterial>;
  dispose(): void;
}

export function makeRigAssets(): RigAssets {
  // a cone with its base at the pipe and its tip pointing backwards (−z)
  const flameGeo = new THREE.ConeGeometry(1, 1, 10, 1, true);
  flameGeo.rotateX(-Math.PI / 2);
  flameGeo.translate(0, 0, -0.5);
  const shells = new Map<string, Shell>();
  const flameMats = new Map<string, THREE.MeshBasicMaterial>();
  return {
    flameGeo,
    shells,
    flameMats,
    dispose() {
      flameGeo.dispose();
      for (const x of shells.values()) x.geometry.dispose();
      shells.clear();
      for (const m of flameMats.values()) m.dispose();
      flameMats.clear();
    },
  };
}

function flameMat(a: RigAssets, color: string) {
  let m = a.flameMats.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    a.flameMats.set(color, m);
  }
  return m;
}

/** what the rig shows this frame */
export interface RigState {
  /** nitro burning (0..1) */
  nitro: number;
  /** 0 none, 1 all around, -1 rear barrier; `shieldLeft` 0..1 makes it flicker when it is about to go */
  shield: 0 | 1 | -1;
  shieldLeft: number;
  /** health 0..1 */
  health: number;
  disabled: boolean;
  /** engine revs 0..1 (vibration) */
  revs: number;
  /** electric arcs over the body (0..1) and their colour */
  arc: number;
  arcColor: number;
}

/** seconds the shield takes to close from the roof to the road */
const SHIELD_CLOSE = 0.35;

export class VehicleRig {
  readonly config: VehicleFxConfig;
  private readonly shield: THREE.Mesh;
  private readonly shieldMat: THREE.ShaderMaterial;
  private readonly arcs: THREE.Mesh;
  private readonly arcMat: THREE.ShaderMaterial;
  /** seconds since the shield went up */
  private shieldAge = 0;
  private readonly flames: { outer: THREE.Mesh; core: THREE.Mesh }[] = [];
  private readonly holders: { o: THREE.Object3D; y: number }[] = [];
  private readonly bodyY: number;
  private readonly paint: THREE.MeshStandardMaterial | null;
  private readonly paintColor = new THREE.Color();
  /** suspension compression (m, + = body lower) and its speed */
  private comp = 0;
  private compV = 0;
  private shownHealth = -1;
  private shownShield: 0 | 1 | -1 = 0;

  constructor(
    def: CarDef,
    private readonly model: CarModel,
    assets: RigAssets,
  ) {
    this.config = vehicleConfig(def, model);
    // the car's own shell, measured once per car model (before the flames hang on the body: they are not part of it)
    let shell = assets.shells.get(def.id);
    if (!shell) assets.shells.set(def.id, (shell = buildShell(model)));
    const f = this.config.flame;
    const outer = flameMat(assets, f.color);
    const core = flameMat(assets, f.core);
    for (const e of model.exhausts) {
      const o = new THREE.Mesh(assets.flameGeo, outer);
      o.position.copy(e);
      o.visible = false;
      const c = new THREE.Mesh(assets.flameGeo, core);
      c.position.copy(e);
      c.visible = false;
      model.body.add(o, c);
      this.flames.push({ outer: o, core: c });
    }
    // the wheels hang in the body: when the body sinks they are moved back down to the road
    for (const w of model.wheels) if (w.parent) this.holders.push({ o: w.parent, y: w.parent.position.y });
    this.bodyY = model.body.position.y;
    const paintMesh = model.body.getObjectByName('paint') as THREE.Mesh | undefined;
    this.paint = (paintMesh?.material as THREE.MeshStandardMaterial | undefined) ?? null;
    if (this.paint) this.paintColor.copy(this.paint.color);
    // ---- shield and arcs are drawn on it
    this.shieldMat = shieldMaterial(shell);
    this.shield = new THREE.Mesh(shell.geometry, this.shieldMat);
    this.arcMat = arcMaterial();
    this.arcs = new THREE.Mesh(shell.geometry, this.arcMat);
    // after the windows (glass is drawn at 2)
    this.shield.renderOrder = 4;
    this.arcs.renderOrder = 3;
    for (const o of [this.shield, this.arcs]) {
      o.visible = false;
      model.body.add(o);
    }
  }

  /** something hit the shield: it flashes */
  shieldHit() {
    (this.shieldMat.uniforms as ShieldUniforms).flash.value = 1;
  }

  /** a landing or a knock: the body is pushed down with this speed (m/s) */
  impact(v: number) {
    this.compV += Math.min(4, Math.max(0, v)) * 0.35;
  }

  update(s: RigState, dt: number, time: number) {
    const k = Math.min(dt, 1 / 30);
    // ---- suspension: a damped spring around the rest position
    const sp = this.config.suspension;
    const target = s.disabled ? sp.travel * 0.8 : 0;
    this.compV += (-(this.comp - target) * sp.spring - this.compV * sp.damping) * k;
    this.comp += this.compV * k;
    if (this.comp > sp.travel) {
      this.comp = sp.travel;
      this.compV = Math.min(0, this.compV);
    } else if (this.comp < -sp.travel * 0.6) {
      this.comp = -sp.travel * 0.6;
      this.compV = Math.max(0, this.compV);
    }
    const vib = s.disabled ? 0 : Math.sin(time * (70 + s.revs * 90)) * this.config.vibration * (0.25 + s.revs * 0.75);
    this.model.body.position.y = this.bodyY - this.comp + vib;
    for (const h of this.holders) h.o.position.y = h.y + this.comp - vib;

    // ---- nitro flames out of the real pipes, flickering with the burn
    const fl = this.config.flame;
    const on = s.nitro > 0.01;
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.outer.visible = on;
      f.core.visible = on;
      if (!on) continue;
      const flick = 0.75 + 0.25 * Math.sin(time * 47 + i * 2.1) + Math.random() * 0.2;
      const len = fl.length * s.nitro * flick;
      f.outer.scale.set(fl.width, fl.width, len);
      f.core.scale.set(fl.width * 0.5, fl.width * 0.5, len * 0.62);
    }

    // ---- shield: closes over the car from the roof down, flickers in its last second
    const u = this.shieldMat.uniforms as ShieldUniforms;
    if (s.shield !== this.shownShield) {
      this.shownShield = s.shield;
      this.shieldAge = 0;
      u.flash.value = 0;
      u.rear.value = s.shield < 0 ? 1 : 0;
    }
    this.shield.visible = s.shield !== 0;
    if (this.shield.visible) {
      this.shieldAge += dt;
      u.time.value = time;
      u.reveal.value = Math.min(1, this.shieldAge / SHIELD_CLOSE);
      u.flash.value = Math.max(0, u.flash.value - dt * 3);
      u.power.value = s.shieldLeft < 1 ? 0.35 + 0.65 * Math.abs(Math.sin(time * 13)) : 1;
    }

    // ---- arcs after a shock wave or a shock field
    this.arcs.visible = s.arc > 0.01;
    if (this.arcs.visible) {
      this.arcMat.uniforms.time.value = time;
      this.arcMat.uniforms.power.value = s.arc;
      (this.arcMat.uniforms.color.value as THREE.Color).set(s.arcColor);
    }

    // ---- damage: the paint darkens as the health goes (updated in steps, not every frame)
    const h = Math.round(Math.max(0, Math.min(1, s.health)) * 20) / 20;
    if (h !== this.shownHealth && this.paint) {
      this.shownHealth = h;
      const dark = h >= 0.6 ? 1 : 0.55 + 0.45 * (h / 0.6);
      this.paint.color.copy(this.paintColor).multiplyScalar(dark);
      this.model.surf.paint.value = dark;
    }
  }

  dispose() {
    this.shieldMat.dispose();
    this.arcMat.dispose();
    this.shield.removeFromParent();
    this.arcs.removeFromParent();
    for (const f of this.flames) {
      f.outer.removeFromParent();
      f.core.removeFromParent();
    }
    if (this.paint) this.paint.color.copy(this.paintColor);
  }
}
