/**
 * One moment of a film: the game itself with the cars of the moment on its map, driven by the game's own
 * drivers and held in formation, stepped picture by picture. A take places the camera (director.ts) on a
 * real lens, gives the cars live reflections (shine.ts), fire from their own pipes, sparks, and writes
 * down for the sound what every engine does.
 */
import * as THREE from 'three';
import { Game } from '../../../src/game/engine';
import { setDetail, type CarModel } from '../../../src/game/carModel';
import type { Track } from '../../../src/game/track';
import type { Gearbox, ExhaustPops } from '../../../src/game/audio';
import type { DriverLook, RaceConfig } from '../../../src/game/types';
import { getCar } from '../../../src/data/cars';
import { getMap } from '../../../src/data/maps';
import { DEFAULT_LOOK } from '../../../src/data/cosmetics';
import type { CarPlan, Moment, Place, Shot } from './edit';
import { Director, type Car, type Ground } from './director';
import { Shine, type Shining } from './shine';
import type { CarSample, PopSample } from './sound';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Racer = Car &
  Shining & {
    def: { id: string };
    params: { maxSpeed: number };
    model: CarModel;
    tag: any;
    seated: boolean;
    driver: any;
    detail: number;
    invulnT: number;
    padCooldown: number;
    boostT: number;
    boostPull: number;
    rubber: number;
    ai: any;
    rig: any;
    gearbox: Gearbox;
    pops: ExhaustPops;
    lastThrottle: number;
    vx: number;
    vy: number;
    vz: number;
  };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** low-discrepancy numbers 0..1 */
export function halton(i: number, base: number) {
  let f = 1;
  let r = 0;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

function placeD(tr: Track, p: number | Place) {
  if (typeof p === 'number') return p;
  if (p.at === 'jump') return tr.gap!.rampStart - p.m;
  if (p.at === 'tunnel') return tr.tunnels[p.n ?? 0].d0 - p.m;
  return tr.bridge!.d0 - p.m;
}

/** what a team wears */
const TEAM: Record<string, Partial<DriverLook>> = {
  ferrari: { suit: '#c8102e', suitAccent: '#f8fafc', helmet: '#d40000', visor: '#0b1220' },
  redbull: { suit: '#15204a', suitAccent: '#e11d2a', helmet: '#f2c200', visor: '#0b1220' },
  mercedes: { suit: '#101418', suitAccent: '#19c9b4', helmet: '#7c3aed', visor: '#0b1220' },
  mclaren: { suit: '#e8261c', suitAccent: '#f8fafc', helmet: '#f5c400', visor: '#0b1220' },
  williams: { suit: '#1d3f94', suitAccent: '#f5c400', helmet: '#1e40af', visor: '#0b1220' },
  porsche: { suit: '#f4f5f7', suitAccent: '#c8102e', helmet: '#f8fafc', visor: '#10151f' },
  aston: { suit: '#0d4f43', suitAccent: '#c9e265', helmet: '#0f5a4c', visor: '#0b1220' },
};

const TEAM_OF: Record<string, string> = {
  f2002: 'ferrari',
  f2004: 'ferrari',
  fxxk: 'ferrari',
  f499p: 'ferrari',
  rb19: 'redbull',
  w11: 'mercedes',
  mp44: 'mclaren',
  fw14b: 'williams',
  p962c: 'porsche',
  gt1: 'porsche',
  p919: 'porsche',
  p963: 'porsche',
  vantage: 'aston',
  valkyrie: 'aston',
};

/** the cars of a film have just been polished: a dull paint would mirror nothing of the world around it */
function polish(cars: Racer[]) {
  for (const r of cars)
    r.model.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshPhysicalMaterial | undefined;
      if (o.name !== 'paint' || !m?.isMeshPhysicalMaterial || m.roughness < 0.35) return;
      m.roughness = 0.36;
      m.metalness = 0.4;
      m.clearcoat = 0.75;
      m.clearcoatRoughness = 0.14;
    });
}

const lookOf = (c: CarPlan): DriverLook => ({ ...DEFAULT_LOOK, ...TEAM[TEAM_OF[c.car]], accessories: [] });

export class Take {
  readonly g: Game;
  readonly tr: Track;
  readonly cars: Racer[] = [];
  readonly cam: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly director: Director;
  readonly night: boolean;
  /** shots of the exhausts since the sound last asked */
  readonly popped: PopSample[] = [];
  /** film time handed to the camera (shot time) and of the whole film */
  shotNow = 0;
  filmNow = 0;
  shooting = false;
  private readonly G: any;
  private readonly shine: Shine;
  private readonly draw: () => void;
  private clock: number;
  private shot: Shot | null = null;
  /** how hard the engines are working: share of the top speed their gearboxes believe in */
  private pull: number;
  private readonly pullRate: number;
  /** the point of the lens and the part of a pixel this picture is seen from */
  private lens = [0, 0];
  private jitter = [0, 0];
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly speed: number;

  constructor(
    stage: HTMLElement,
    private readonly m: Moment,
    private readonly size: { w: number; h: number },
  ) {
    const map = getMap(m.map);
    const cfg: RaceConfig = {
      mapId: m.map,
      theme: map.theme,
      season: m.season,
      mode: { kind: 'race', laps: 99 },
      carId: m.cars[0].car,
      difficulty: 'hard',
      opponents: m.cars.length - 1,
      items: false,
      driver: DEFAULT_LOOK,
      intro: false,
      quality: 'high',
    };
    // the cars of the moment, in their order, instead of the opponents the game would choose
    const proto = Game.prototype as any;
    const make = proto.makeRacer;
    const cars = this.cars;
    let bots = 0;
    proto.makeRacer = function (k: number, isPlayer: boolean, _def: unknown, name: string, _look: unknown, ...rest: unknown[]) {
      const i = isPlayer ? 0 : ++bots;
      const plan = m.cars[i];
      return (cars[i] = make.call(this, k, isPlayer, getCar(plan.car), name, lookOf(plan), ...rest));
    };
    let g: Game;
    try {
      g = new Game(stage, null, cfg, { onHud: () => undefined, onFinish: () => undefined, onPauseRequest: () => undefined }, null, false);
    } finally {
      proto.makeRacer = make;
    }
    const G = g as any;
    this.g = g;
    this.G = G;
    g.autopilot = true;
    // the best picture, always: no governor, every car with all its parts
    G.gov.enabled = false;
    G.gov.level.samples = Math.min(4, G.gov.best ?? 4);
    G.gov.level.scale = 1;
    G.applyLevel();
    G.carDetail = () => {
      for (const r of G.racers) {
        r.detail = 0;
        setDetail(r.model, 0);
        if (r.seated) r.driver.root.visible = true;
      }
    };
    // no speed streaks of the player's view, no slips, no short cuts: the film keeps to the road
    G.post.setRush(0);
    G.post.setRush = () => undefined;
    G.diff = { ...G.diff, shortcut: 0, slips: 0, wobble: 0, pads: false };
    // the bends are taken at the speed of the film
    G.rubberTarget = (r: Racer) => r.rubber;
    // no barricades on the road (their wreckage would fly through the shots) and nothing on the lens
    for (const b of G.track.barriers) b.brokenT = 1e9;
    for (const o of G.scenery.barriers) o.visible = false;
    G.post.setSeason('summer');
    // many pictures become one: sharpening each of them would only add noise
    G.post.present.uniforms.uSharp = { value: 0 };
    G.countdown = 1.001;
    for (const r of G.racers) {
      if (r.tag) {
        r.tag.sprite.parent?.remove(r.tag.sprite);
        r.tag.dispose();
        r.tag = null;
      }
    }
    this.tr = G.track;
    this.cam = G.camera;
    this.canvas = G.renderer.domElement;
    this.clock = G.last;
    this.night = G.scenery.style.night;
    this.speed = m.speed ?? Math.min(...cars.map((r) => r.params.maxSpeed)) * 0.96;

    const land = G.scenery.land;
    const ground: Ground = { height: (x, z) => land.height(x, z), waterY: land.waterY };
    this.director = new Director(this.tr, ground);
    g.cine = (cam) => {
      if (this.shooting) this.director.place(cam, this.shotNow);
      else this.parkCamera(cam);
    };
    const real = G.post.render.bind(G.post);
    this.draw = () => {
      this.throughLens();
      real();
    };
    polish(cars);
    const lit = m.light ?? {};
    this.shine = new Shine(
      G.renderer,
      G.scene,
      cars,
      [G.particles.points, G.smoke.points, ...(G.scenery.weather.mesh ? [G.scenery.weather.mesh] : []), ...G.racers.map((r: any) => r.rig.flames.mesh)],
      { power: lit.mirror ?? (this.night ? 1.5 : 1), panel: lit.panel ?? (this.night ? 1.1 : 0.9) },
      this.night ? { lamps: G.scenery.lights.lamps, color: G.scenery.style.lamp, ground: ground.height } : null,
    );

    // the gearboxes of the film: the engines pull through their gears although the cars keep their distance
    const seconds = m.shots.reduce((s, x) => s + x.len * (x.pace ?? 1) + (x.skip ?? 0), 0);
    const [from, to] = m.pull ?? [0.66, 1];
    this.pull = from;
    this.pullRate = (to - from) / Math.max(0.5, seconds);
    cars.forEach((r, i) => {
      const turn = r.gearbox.update.bind(r.gearbox);
      r.gearbox.update = (_v: number, max: number, thr: number, dt: number, free?: boolean) => turn((this.pull - i * 0.035) * max, max, thr, dt, free);
      const spit = r.pops.update.bind(r.pops);
      r.pops.update = (dt: number, s: Parameters<ExhaustPops['update']>[1]) => {
        const strength = spit(dt, s);
        if (strength > 0 && this.shooting) this.popped.push({ t: this.filmNow, car: i, strength });
        return strength;
      };
      // the fire of the film on top of what the race does
      const show = r.rig.update.bind(r.rig);
      r.rig.update = (s: { nitro: number }, dt: number, time: number) => show({ ...s, nitro: Math.max(s.nitro, this.fireOf(i)) }, dt, time);
    });

    const d0 = placeD(this.tr, m.at);
    m.cars.forEach((c, i) => this.put(cars[i], d0 - (c.gap ?? 0), c.lane));
  }

  /** nitro of a car right now (0..1) */
  private fireOf(i: number) {
    if (!this.shooting || !this.shot?.fire) return 0;
    const t = this.shotNow;
    return this.shot.fire.some(([car, from, to]) => car === i && t >= from && t < to) ? 1 : 0;
  }

  private put(r: Racer, d: number, lat: number) {
    this.G.respawnAt(r, d, lat);
    r.speed = this.speed;
    r.vx = Math.sin(r.heading) * this.speed;
    r.vz = Math.cos(r.heading) * this.speed;
    r.invulnT = 0;
    r.ai.lane = r.ai.laneTarget = lat;
  }

  /** while nothing is filmed the camera waits behind the first car (the world around it stays awake) */
  private parkCamera(cam: THREE.PerspectiveCamera) {
    const a = this.cars[0];
    cam.position.set(a.x - Math.sin(a.heading) * 12, a.y + 4, a.z - Math.cos(a.heading) * 12);
    cam.lookAt(a.x, a.y + 1, a.z);
  }

  /** every car keeps its lane and its distance to the first one */
  private formation() {
    const a = this.cars[0];
    const L = this.tr.length;
    this.cars.forEach((r, i) => {
      const plan = this.m.cars[i];
      r.ai.laneTarget = plan.lane + (this.shooting ? (this.shot?.drift ?? 0) * this.shotNow * (i ? 1 : 0) : 0);
      r.ai.laneTimer = 99;
      // the pads of the road would push a car out of the formation
      r.padCooldown = 1;
      r.invulnT = 0;
      const behind = ((((a.lastD - r.lastD) % L) + L * 1.5) % L) - L / 2;
      const gap = plan.gap ?? 0;
      r.rubber = (this.speed / r.params.maxSpeed) * (i ? 1 + clamp((behind - gap) * 0.03, -0.14, 0.14) : 1);
      if (this.fireOf(i) && this.shot?.boost) {
        r.boostT = Math.max(r.boostT, 0.05);
        r.boostPull = 1;
      }
    });
  }

  /** sparks from the floor of a low car that touches the road */
  private sparks(dt: number) {
    for (const i of this.shot?.sparks ?? []) {
      const r = this.cars[i];
      if (r.airborne) continue;
      const on = Math.sin(this.filmNow * 7.3 + i * 2) + Math.sin(this.filmNow * 17.1 + i) * 0.7;
      if (on < 0.15) continue;
      const n = dt * 900 * Math.min(1, on);
      for (let k = 0; k < n; k++) {
        if (Math.random() > n - k) break;
        const fx = Math.sin(r.heading);
        const fz = Math.cos(r.heading);
        const side = (Math.random() - 0.5) * 1.1;
        const back = r.model.length * 0.32 * 1.4;
        const x = r.x - fx * back - fz * side;
        const z = r.z - fz * back + fx * side;
        // they are thrown back, but still fly along with most of the speed of the car
        const v = r.speed * (0.35 + Math.random() * 0.4);
        this.G.particles.emit(x, r.y + 0.08, z, fx * v + (Math.random() - 0.5) * 5, 0.6 + Math.random() * 3.2, fz * v + (Math.random() - 0.5) * 5, Math.random() < 0.6 ? '#ffd08a' : '#ff9a3c', 0.09 + Math.random() * 0.07, 0.2 + Math.random() * 0.35, 9);
      }
    }
  }

  /** the picture is seen through one point of a real lens: what is not in focus moves between the pictures */
  private throughLens() {
    const { w, h } = this.size;
    const cam = this.cam;
    const R = this.shot?.lens ?? 0.02;
    const ox = this.lens[0] * R;
    const oy = this.lens[1] * R;
    cam.updateMatrixWorld();
    this.right.setFromMatrixColumn(cam.matrixWorld, 0);
    this.up.setFromMatrixColumn(cam.matrixWorld, 1);
    cam.position.addScaledVector(this.right, ox).addScaledVector(this.up, oy);
    cam.updateMatrixWorld();
    // the plane in focus keeps its place in the picture
    const f = h / 2 / Math.tan((cam.fov * Math.PI) / 360) / Math.max(0.5, this.director.focus);
    const [sx, sy] = this.shot?.shift ?? [0, 0];
    cam.setViewOffset(w, h, this.jitter[0] - ox * f - sx * w, this.jitter[1] + oy * f - sy * h, w, h);
  }

  /** what the next picture is seen through: `lens` a point of the unit disc, `jitter` part of a pixel */
  aim(lens: [number, number], jitter: [number, number]) {
    this.lens = lens;
    this.jitter = jitter;
  }

  start(shot: Shot) {
    this.shot = shot;
    this.director.start(shot, this.cars);
    this.shooting = true;
  }

  stop() {
    this.shooting = false;
    this.cam.clearViewOffset();
  }

  /** the mirrors of the cars, once per film frame */
  reflect() {
    this.shine.update();
  }

  /** the race goes on for `dt` seconds; `draw`: the game draws its picture */
  tick(dt: number, draw: boolean) {
    const G = this.G;
    this.formation();
    this.pull = Math.min(1.02, this.pull + this.pullRate * dt);
    if (this.shooting && this.shot?.sparks) this.sparks(dt);
    G.post.render = draw ? this.draw : () => undefined;
    this.clock += Math.max(1e-4, dt) * 1000;
    G.frame(this.clock);
  }

  /** race seconds that are not filmed */
  run(s: number, hold = false) {
    const was = this.shooting;
    this.shooting = false;
    const pull = this.pull;
    for (let t = 0; t < s - 1e-6; t += 1 / 60) {
      this.tick(Math.min(1 / 60, s - t), false);
      // before the first shot the engines wait in the gear the moment starts with
      if (hold) this.pull = pull;
    }
    this.shooting = was;
  }

  /** the race goes on unseen until the first car is at track distance `d` */
  runUntil(p: Place | number) {
    const tr = this.tr;
    const d = placeD(tr, p);
    const a = this.cars[0];
    for (let i = 0; i < 60 * 30; i++) {
      const left = tr.ahead(a.lastD, d);
      if (left > tr.length / 2 || left < 0.3) return;
      this.tick(Math.min(1 / 60, left / Math.max(10, a.speed)), false);
    }
    throw new Error('the car never got there');
  }

  /** what every car does and where it is in the picture, for the sound */
  sample(): CarSample[] {
    const cam = this.cam;
    cam.updateMatrixWorld();
    return this.cars.map((r, i) => {
      const p = this.tmp.set(r.x, r.y + 0.6, r.z);
      const dist = p.distanceTo(cam.position);
      p.applyMatrix4(cam.matrixWorldInverse);
      const pan = p.x / Math.max(3, Math.hypot(p.x, p.z));
      const g = r.gearbox;
      return { car: r.def.id, dist, pan: clamp(pan * 1.2, -1, 1), speed: Math.abs(r.speed) / r.params.maxSpeed, air: r.airborne, rpm: g.rpm, throttle: r.airborne ? 0.9 : 1, shifting: g.shiftT > 0, nitro: this.fireOf(i) > 0 || r.boostT > 0 };
    });
  }

  dispose() {
    this.shine.dispose();
    this.g.dispose();
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */
