import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Accessory, DriverLook } from './types';
import { PartBin, T, roundBox } from './meshKit';

/**
 * Articulated racing driver: walks and waves on the grid, and sits in the car the way a driver does,
 * leaning back as far as the car's roof asks for, hands on the steering wheel, feet on the pedals, belts
 * done up. Every limb segment is a single merged, vertex-coloured mesh; in the car all of them become
 * one, so a seated driver is three draw calls (suit, helmet, visor).
 */

/** The driver's measurements, before the figure's scale. The cars fit their cockpits to them. */
export const FIGURE = {
  /** hip joints above the soles */
  hip: 0.95,
  hipX: 0.09,
  /** where the back starts to lean (above the hips); from there along the back: shoulders, joint of the neck */
  waist: 0.05,
  shoulder: 0.46,
  neck: 0.64,
  shoulderX: 0.2,
  upperArm: 0.3,
  foreArm: 0.25,
  thigh: 0.43,
  shin: 0.39,
  /** ankle above the heel of a foot that stands on a pedal */
  heel: 0.137,
  /** middle of the helmet above the joint of the neck; its half-width, half-height and half-length */
  helmet: 0.085,
  size: [0.15, 0.155, 0.178] as const,
};

/** How a car seats its driver: in the space of the car's body, in metres */
export interface SeatPose {
  /** hips */
  at: THREE.Vector3;
  /** scale of the figure */
  scale: number;
  /** how far the back leans (radians from upright) */
  lean: number;
  /** middle of the steering wheel, how far its top leans away from the driver, the hands' distance from its middle */
  wheel: THREE.Vector3;
  tilt: number;
  grip: number;
  /** the point between the ankles */
  feet: THREE.Vector3;
  /** colour of the belts */
  belt: string;
  /** head and neck support on the shoulders (compulsory since 2003) */
  hans: boolean;
  /** a roof over the head: nothing is worn on top of the helmet */
  roof: boolean;
  /** a narrow tub (single-seaters): shoulders drawn in, elbows and knees together */
  narrow?: boolean;
}

/** point of a seated driver's back, `s` along it from the waist */
export function backPoint(p: Pick<SeatPose, 'at' | 'scale' | 'lean'>, s: number, out = new THREE.Vector3()) {
  return out.set(p.at.x, p.at.y + p.scale * (FIGURE.waist + s * Math.cos(p.lean)), p.at.z - p.scale * s * Math.sin(p.lean));
}
/** middle of a seated driver's helmet (the head is held upright) */
export function helmetPoint(p: Pick<SeatPose, 'at' | 'scale' | 'lean'>) {
  const v = backPoint(p, FIGURE.neck);
  v.y += p.scale * FIGURE.helmet;
  return v;
}

export interface DriverModel {
  root: THREE.Group;
  hips: THREE.Group;
  setHelmet(on: boolean): void;
  stand(): void;
  /** phase in radians; one full cycle = two steps */
  walk(phase: number): void;
  /** raise one arm and wave; side 1 = left hand, -1 = right hand */
  wave(t: number, side: number): void;
  /** the seated pose of a car (see seatDriver) */
  sit(p: SeatPose): void;
  /** seated: turns the head (radians, + = left) */
  look(yaw: number): void;
  dispose(): void;
}

/** puts a driver into a car: helmet on, belts done up, hands on the wheel */
export function seatDriver(car: { body: THREE.Object3D; seat: SeatPose }, d: DriverModel) {
  const { at, scale } = car.seat;
  d.setHelmet(true);
  d.sit(car.seat);
  d.root.rotation.set(0, 0, 0);
  d.root.scale.setScalar(scale);
  d.root.position.set(at.x, at.y - FIGURE.hip * scale, at.z);
  car.body.add(d.root);
}

const DARK = '#17181d';
const GLOVE = '#1e1f25';
const SOLE = '#3a3b42';
const WHITE = '#eeeeee';
const GOLD = '#e8b83a';
const CARBON = '#24262b';

const shade = (hex: string, k: number) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------------------------------ helmet
const [HX, HY, HZ] = FIGURE.size;

/**
 * A full-face racing helmet: the point of its shell in direction d (+z = the face, +y = up), `off` above
 * it, and the direction the shell faces there. The chin bar is squarer than the rest, the lower edge is cut
 * off for the neck, a little deeper at the chin.
 */
function shell(d: THREE.Vector3, off: number, p: THREE.Vector3, n: THREE.Vector3) {
  const low = step(0.05, -0.55, d.y) * step(-0.25, 0.6, d.z);
  const e = 2 + 1.2 * low;
  const x = Math.abs(d.x) / HX;
  const y = Math.abs(d.y) / HY;
  const z = Math.abs(d.z) / HZ;
  const r = (x ** e + y ** e + z ** e) ** (-1 / e);
  p.copy(d).multiplyScalar(r + off);
  n.set((Math.sign(d.x) * x ** (e - 1)) / HX, (Math.sign(d.y) * y ** (e - 1)) / HY, (Math.sign(d.z) * z ** (e - 1)) / HZ).normalize();
  const edge = -0.117 - 0.07 * p.z - off;
  if (p.y < edge) {
    p.y = edge;
    n.set(0, -1, 0);
  }
}

/** a piece of the helmet's surface, `off` above it: `dir` gives the direction for u, v in 0..1 (u to the driver's left, v up) */
function shellPiece(nu: number, nv: number, dir: (u: number, v: number, d: THREE.Vector3) => void, off: number | ((u: number, v: number) => number) = 0) {
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const d = new THREE.Vector3();
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i <= nv; i++)
    for (let j = 0; j <= nu; j++) {
      dir(j / nu, i / nv, d);
      shell(d.normalize(), typeof off === 'number' ? off : off(j / nu, i / nv), p, n);
      pos.push(p.x, p.y, p.z);
      nrm.push(n.x, n.y, n.z);
      if (i < nv && j < nu) {
        const a = i * (nu + 1) + j;
        idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}
/** direction from the angle round the head (0 = the face, + = left) and the height angle */
const globe = (az: number, el: number, d: THREE.Vector3) => d.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));

function helmetParts(bin: PartBin, look: DriverLook) {
  const PI = Math.PI;
  const add = (g: THREE.BufferGeometry, col: string, key = 'c', m?: THREE.Matrix4) => bin.add(key, g, col, m);
  add(shellPiece(28, 18, (u, v, d) => globe((u - 0.5) * 2 * PI, (v - 0.5) * PI, d)), look.helmet);
  // the opening for the neck with its rubber edge
  add(shellPiece(20, 2, (u, v, d) => globe((u - 0.5) * 2 * PI, -PI / 2 + v * 0.62, d), 0.0015), DARK);
  add(new THREE.TorusGeometry(1, 0.075, 5, 28), DARK, 'c', T(0, -0.117, 0, PI / 2 + 0.07, 0, 0, 0.1, 0.122, 0.1));
  // the eye port: rubber seal, visor, sun strip across its top
  const port = (grow: number, v0: number, v1: number) => (u: number, v: number, d: THREE.Vector3) => {
    const t = u * 2 - 1;
    const az = t * (1.2 + grow);
    const end = Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 7));
    const lo = -0.2 + 0.1 * t * t - grow;
    const hi = 0.42 - 0.14 * t * t + grow;
    const mid = (lo + hi) / 2;
    const k = v0 + (v1 - v0) * v;
    globe(az, mid + (lo + (hi - lo) * k - mid) * end, d);
  };
  add(shellPiece(22, 3, port(0.05, 0, 1), 0.0015), DARK);
  add(shellPiece(22, 4, port(0, 0, 1), 0.0055), look.visor, 'v');
  add(shellPiece(22, 1, port(0, 0.76, 1), 0.0075), look.suitAccent);
  for (const s of [-1, 1]) {
    const d = globe(s * 1.3, 0.08, new THREE.Vector3());
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    shell(d, 0.004, p, n);
    add(new THREE.CylinderGeometry(0.016, 0.018, 0.012, 12), DARK, 'c', new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n), new THREE.Vector3(1, 1, 1)));
    // a wedge of colour from the visor to the back of the head
    add(shellPiece(12, 3, (u, v, q) => globe(s * (s > 0 ? 1.42 + u * 1.3 : 1.42 + (1 - u) * 1.3), -0.3 + (s > 0 ? u : 1 - u) * 0.28 + v * (0.12 + 0.34 * (s > 0 ? u : 1 - u)), q), 0.0015), look.suitAccent);
    // post of the neck support
    shell(globe(s * 1.95, -0.42, d), 0.004, p, n);
    add(new THREE.SphereGeometry(0.009, 6, 5), GOLD, 'c', T(p.x, p.y, p.z));
  }
  // a band of colour over the top, from the visor down the back
  add(shellPiece(4, 20, (u, v, d) => {
    const a = 0.56 + v * 2.25;
    d.set((0.5 - u) * -(0.24 + 0.2 * v), Math.sin(a), Math.cos(a));
  }, 0.0015), look.suitAccent);
  // air intakes: two on the forehead, slots in the chin; the lip that keeps the helmet down at speed
  for (const s of [-1, 1]) {
    add(roundBox(0.03, 0.012, 0.04, 0.005, 1), DARK, 'c', T(s * 0.062, 0.137, 0.062, 0.62, 0, s * -0.36));
    add(roundBox(0.022, 0.014, 0.012, 0.005, 1), DARK, 'c', T(s * 0.034, -0.077, 0.17, 0, s * 0.2, 0));
  }
  const lip = (u: number, v: number) => 0.002 + 0.014 * v * Math.sin(u * PI) ** 0.6;
  add(shellPiece(16, 3, (u, v, d) => globe(PI + (u - 0.5) * 1.7, 0.12 + v * 0.4, d), (u, v) => lip(u, 1 - v)), look.helmet);
  add(shellPiece(16, 1, (u, _v, d) => globe(PI + (u - 0.5) * 1.7, 0.12, d), lip), DARK);
}

// ------------------------------------------------------------------------------------------ limbs
const DOWN = new THREE.Vector3(0, -1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();

/**
 * Bends a limb of two parts (lengths a and b, hanging down when straight) so that its end reaches from
 * `from` to `to`; the joint between them points towards `pole`.
 */
function reach(root: THREE.Object3D, joint: THREE.Object3D, a: number, b: number, from: THREE.Vector3, to: THREE.Vector3, pole: THREE.Vector3) {
  const u = _a.copy(to).sub(from);
  const d = Math.min(u.length(), (a + b) * 0.998);
  u.normalize();
  const k = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - k * k));
  const out = _b.copy(pole).addScaledVector(u, -pole.dot(u)).normalize();
  const first = _c.copy(u).multiplyScalar(k).addScaledVector(out, h);
  const second = u.multiplyScalar(d).sub(first).normalize();
  root.quaternion.setFromUnitVectors(DOWN, first.normalize());
  joint.quaternion.setFromUnitVectors(DOWN, second.applyQuaternion(_q.copy(root.quaternion).invert()));
}

// ------------------------------------------------------------------------------------------ the suit
/** the torso is a lathe: [radius, height above the waist], wider than it is deep */
const TORSO: [number, number][] = [[0, 0], [0.135, 0], [0.15, 0.08], [0.17, 0.2], [0.185, 0.32], [0.18, 0.42], [0.15, 0.49], [0.09, 0.53], [0, 0.54]];
const TORSO_X = 1.06;
const TORSO_Z = 0.82;
/** radius of the torso at a height */
function girth(y: number) {
  let i = 1;
  while (i < TORSO.length - 2 && TORSO[i + 1][1] < y) i++;
  const [r0, y0] = TORSO[i];
  const [r1, y1] = TORSO[i + 1];
  return r0 + (r1 - r0) * Math.min(1, Math.max(0, (y - y0) / (y1 - y0)));
}
/** how far in front of (or behind) the spine the suit is at x, y */
const chest = (x: number, y: number) => TORSO_Z * Math.sqrt(Math.max(0, girth(y) ** 2 - (x / TORSO_X) ** 2));

/**
 * A patch of cloth on the torso: round the angle `az` (0 = the front, + = left) by ±`half`, from y0 to y1;
 * `square`: 2 = an oval, the larger the sharper its corners.
 */
function onTorso(az: number, half: number, y0: number, y1: number, square: number, off: number) {
  const nu = Math.max(2, Math.ceil(half / 0.08));
  const nv = Math.max(8, Math.ceil((y1 - y0) / 0.03));
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const n = new THREE.Vector3();
  for (let i = 0; i <= nv; i++) {
    const t = -Math.cos((Math.PI * i) / nv);
    const y = (y0 + y1) / 2 + (t * (y1 - y0)) / 2;
    const w = half * (1 - Math.abs(t) ** square) ** (1 / square);
    const r = girth(y);
    const slope = (girth(y + 0.01) - girth(y - 0.01)) / 0.02;
    for (let j = 0; j <= nu; j++) {
      const a = az + w * ((2 * j) / nu - 1);
      n.set(Math.sin(a) / TORSO_X, -slope, Math.cos(a) / TORSO_Z).normalize();
      pos.push(r * TORSO_X * Math.sin(a) + n.x * off, y + n.y * off, r * TORSO_Z * Math.cos(a) + n.z * off);
      nrm.push(n.x, n.y, n.z);
      if (i < nv && j < nu) {
        const k = i * (nu + 1) + j;
        idx.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

export function buildDriver(look: DriverLook): DriverModel {
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mk = <M extends THREE.Material>(m: M) => (mats.push(m), m);
  const cloth = mk(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.04 }));
  const gloss = mk(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.06 }));
  const metal = mk(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.9 }));

  const suit = look.suit;
  const acc = look.suitAccent;
  const suitDark = shade(suit, 0.72);
  const has = (a: Accessory) => look.accessories.includes(a);

  /** builds one merged mesh from a bin under a parent */
  const emit = (bin: PartBin, parent: THREE.Object3D, key = 'c', mat: THREE.Material = cloth) => {
    const m = bin.mesh(key, mat, parent, true);
    if (m) geos.push(m.geometry);
    return m;
  };
  const group = (parent: THREE.Object3D, x: number, y: number, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };

  const root = new THREE.Group();
  const hips = group(root, 0, FIGURE.hip);

  // ---------- pelvis
  const pelvis = group(hips, 0, 0);
  const pel = new PartBin();
  pel.add('c', roundBox(0.3, 0.18, 0.2, 0.08, 2), suit, T(0, -0.01, 0));
  emit(pel, pelvis);

  // ---------- legs
  const leg = (side: number) => {
    const hip = group(hips, side * FIGURE.hipX, -0.03);
    const thigh = new PartBin();
    thigh.add('c', new THREE.CapsuleGeometry(0.078, 0.28, 4, 12), suit, T(0, -0.21, 0));
    thigh.add('c', new THREE.CylinderGeometry(0.081, 0.081, 0.035, 14), acc, T(0, -0.1, 0)); // stripe band
    emit(thigh, hip);
    const knee = group(hip, 0, -FIGURE.thigh);
    const shin = new PartBin();
    shin.add('c', new THREE.CapsuleGeometry(0.066, 0.26, 4, 12), suit, T(0, -0.19, 0));
    shin.add('c', new THREE.SphereGeometry(0.075, 12, 8), suitDark, T(0, 0, 0.02, 0, 0, 0, 1, 0.8, 1)); // knee pad
    shin.add('c', new THREE.CylinderGeometry(0.07, 0.066, 0.05, 14), acc, T(0, -0.35, 0)); // cuff
    emit(shin, knee);
    // boot: rounded, with a light sole and toe cap
    const foot = group(knee, 0, -FIGURE.shin);
    const boot = new PartBin();
    boot.add('c', new THREE.CylinderGeometry(0.058, 0.064, 0.09, 12), DARK, T(0, 0.01, 0));
    boot.add('c', roundBox(0.125, 0.11, 0.25, 0.05, 2), DARK, T(0, -0.045, 0.045));
    boot.add('c', roundBox(0.13, 0.03, 0.27, 0.014, 2), SOLE, T(0, -0.1, 0.05));
    emit(boot, foot);
    return { hip, knee, foot };
  };
  const L = leg(1);
  const R = leg(-1);

  // ---------- torso (lathe: waist → chest → shoulders)
  const spine = group(hips, 0, FIGURE.waist);
  const tor = new PartBin();
  tor.add('c', new THREE.LatheGeometry(TORSO.map(([r, y]) => new THREE.Vector2(r, y)), 20), suit, T(0, 0, 0, 0, 0, 0, TORSO_X, 1, TORSO_Z));
  // belt and buckle
  tor.add('c', onTorso(0, Math.PI, 0.002, 0.048, 40, 0.007), DARK);
  tor.add('c', roundBox(0.062, 0.04, 0.016, 0.007, 1), GOLD, T(0, 0.025, chest(0, 0.025) + 0.009));
  // colours of the suit, sewn onto it: chest and back panels, side stripes, zip, badge; the collar
  tor.add('c', onTorso(0, 0.66, 0.25, 0.43, 5, 0.004), acc);
  tor.add('c', onTorso(Math.PI, 0.6, 0.2, 0.42, 5, 0.004), acc);
  for (const side of [-1, 1]) tor.add('c', onTorso((side * Math.PI) / 2, 0.3, 0.04, 0.47, 24, 0.004), acc);
  tor.add('c', onTorso(0, 0.035, 0.06, 0.5, 24, 0.0065), DARK);
  tor.add('c', onTorso(0.42, 0.15, 0.36, 0.41, 2, 0.0065), WHITE);
  tor.add('c', new THREE.TorusGeometry(0.075, 0.026, 8, 18), acc, T(0, 0.53, 0, Math.PI / 2, 0, 0));
  tor.add('c', new THREE.CylinderGeometry(0.05, 0.058, 0.1, 12), look.skin, T(0, 0.58, 0)); // neck
  emit(tor, spine);

  // ---------- head
  const head = group(spine, 0, FIGURE.neck);
  const face = new PartBin();
  face.add('c', new THREE.SphereGeometry(0.135, 22, 16), look.skin, T(0, 0.08, 0, 0, 0, 0, 0.94, 1.04, 1));
  for (const side of [-1, 1]) {
    face.add('c', new THREE.SphereGeometry(0.026, 10, 8), WHITE, T(side * 0.047, 0.095, 0.112, 0, 0, 0, 1, 1.15, 0.55));
    face.add('c', new THREE.SphereGeometry(0.015, 8, 6), '#2a1d14', T(side * 0.047, 0.093, 0.125));
    face.add('c', roundBox(0.045, 0.012, 0.012, 0.005, 1), shade(look.hair, 0.9), T(side * 0.048, 0.135, 0.122, 0, 0, side * -0.12));
    face.add('c', new THREE.SphereGeometry(0.03, 10, 8), look.skin, T(side * 0.128, 0.075, 0, 0, 0, 0, 0.45, 1, 0.8)); // ear
    face.add('c', new THREE.SphereGeometry(0.022, 8, 6), '#e8907a', T(side * 0.075, 0.045, 0.108, 0, 0, 0, 1, 0.6, 0.4)); // cheek
  }
  face.add('c', new THREE.SphereGeometry(0.02, 10, 8), shade(look.skin, 0.92), T(0, 0.065, 0.135));
  face.add('c', new THREE.TorusGeometry(0.032, 0.007, 6, 14, Math.PI), '#7a2e2e', T(0, 0.032, 0.122, 0, 0, Math.PI));

  // hair (and everything worn on the head without a helmet)
  face.add('c', new THREE.SphereGeometry(0.143, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), look.hair, T(0, 0.085, -0.012, -0.22, 0, 0));
  face.add('c', roundBox(0.2, 0.05, 0.06, 0.025, 2), look.hair, T(0, 0.17, 0.09, 0.5, 0, 0)); // fringe
  if (has('glasses') || has('shades')) {
    const frame = has('shades') ? DARK : GOLD;
    for (const side of [-1, 1]) {
      if (has('shades')) face.add('c', roundBox(0.065, 0.04, 0.012, 0.012, 1), DARK, T(side * 0.047, 0.095, 0.135));
      else face.add('c', new THREE.TorusGeometry(0.028, 0.005, 6, 16), frame, T(side * 0.047, 0.095, 0.132));
    }
    face.add('c', new THREE.BoxGeometry(0.035, 0.006, 0.006), frame, T(0, 0.1, 0.137));
  }
  if (has('cap')) {
    face.add('c', new THREE.SphereGeometry(0.148, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), acc, T(0, 0.1, 0));
    face.add('c', new THREE.CylinderGeometry(0.11, 0.11, 0.014, 16, 1, false, -Math.PI / 2, Math.PI), acc, T(0, 0.105, 0.1));
  }
  if (has('headphones')) {
    face.add('c', new THREE.TorusGeometry(0.15, 0.015, 6, 20, Math.PI), DARK, T(0, 0.08, 0));
    for (const side of [-1, 1]) face.add('c', new THREE.CylinderGeometry(0.05, 0.05, 0.04, 14), acc, T(side * 0.145, 0.07, 0, 0, 0, Math.PI / 2));
  }
  const bare = emit(face, head)!;

  const helmet = group(head, 0, FIGURE.helmet);
  const hel = new PartBin();
  helmetParts(hel, look);
  emit(hel, helmet, 'c', gloss);
  emit(hel, helmet, 'v', metal);

  // ---------- arms
  /** what only a standing driver / only a seated one has */
  const standing: THREE.Object3D[] = [];
  const seatedOnly: THREE.Object3D[] = [];
  const arm = (side: number) => {
    const shoulder = group(spine, side * FIGURE.shoulderX, FIGURE.shoulder);
    const up = new PartBin();
    up.add('c', new THREE.SphereGeometry(0.075, 12, 10), acc, T(0, 0, 0)); // shoulder cap
    up.add('c', new THREE.CapsuleGeometry(0.06, 0.2, 4, 12), suit, T(0, -0.15, 0));
    emit(up, shoulder);
    const elbow = group(shoulder, 0, -FIGURE.upperArm);
    const fore = new PartBin();
    fore.add('c', new THREE.SphereGeometry(0.056, 12, 8), suit);
    fore.add('c', new THREE.CylinderGeometry(0.055, 0.041, 0.2, 12, 1, true), suit, T(0, -0.1, 0));
    fore.add('c', new THREE.CylinderGeometry(0.052, 0.044, 0.07, 12), acc, T(0, -0.2, 0)); // glove cuff
    fore.add('c', new THREE.CylinderGeometry(0.041, 0.04, 0.05, 12), GLOVE, T(0, -0.25, 0));
    emit(fore, elbow);
    const hand = group(elbow, 0, -FIGURE.foreArm);
    // the open hand: palm, four fingers a little bent, thumb
    const open = new PartBin();
    open.add('c', roundBox(0.04, 0.09, 0.088, 0.018, 2), GLOVE, T(0, -0.06, 0));
    for (let i = 0; i < 4; i++) open.add('c', new THREE.CapsuleGeometry(0.0125, 0.052, 3, 6), GLOVE, T(-side * 0.008, -0.128, -0.033 + i * 0.022, 0, 0, side * -0.22));
    open.add('c', new THREE.CapsuleGeometry(0.0145, 0.045, 3, 6), GLOVE, T(-side * 0.012, -0.07, 0.056, -0.5, 0, 0)); // thumb
    standing.push(emit(open, hand)!);
    // the hand round the wheel: in the wheel's own axes (+y = its top, +z = away from the driver), the grip
    // at `hold` from the wrist; palm outside, the fingers round the far side, the thumb on the near one
    const fist = new PartBin();
    const [gx, gy, gz] = [-0.05, 0.012, 0.075];
    const F = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => T(side * (gx + x), gy + y, gz + z, rx, side * ry, side * rz);
    fist.add('c', roundBox(0.036, 0.09, 0.085, 0.016, 2), GLOVE, F(0.046, 0, -0.012));
    for (let i = 0; i < 4; i++) {
      const y = 0.033 - i * 0.0215;
      fist.add('c', new THREE.CapsuleGeometry(0.0125, 0.048, 3, 6), GLOVE, F(0.018, y, 0.035, 0, -0.15, Math.PI / 2));
      fist.add('c', new THREE.CapsuleGeometry(0.0118, 0.026, 3, 6), shade(GLOVE, 1.5), F(-0.022, y, 0.012, Math.PI / 2, 0, 0));
    }
    fist.add('c', new THREE.CapsuleGeometry(0.0145, 0.048, 3, 6), GLOVE, F(0.008, 0.034, -0.034, 0, 0.25, Math.PI / 2 - 0.35));
    const grip = group(hand, 0, 0);
    seatedOnly.push(emit(fist, grip)!);
    return { shoulder, elbow, hand, grip };
  };
  const AL = arm(1);
  const AR = arm(-1);

  // ---------- accessories on the body / on top of the helmet
  let topper: THREE.Group | null = null;
  let onHelmet = 0;
  if (has('mohawk')) {
    const b = new PartBin();
    const col = look.hair === '#1c1917' ? '#ec4899' : look.hair;
    for (let i = 0; i < 6; i++) b.add('c', new THREE.ConeGeometry(0.028, 0.13, 6), col, T(0, 0, -0.09 + i * 0.037, -0.3 + i * 0.12, 0, 0));
    topper = group(head, 0, 0.2);
    onHelmet = 0.27;
    emit(b, topper);
  }
  if (has('crown')) {
    const b = new PartBin();
    b.add('c', new THREE.CylinderGeometry(0.09, 0.085, 0.065, 18, 1, true), GOLD);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.add('c', new THREE.ConeGeometry(0.019, 0.065, 5), GOLD, T(Math.cos(a) * 0.087, 0.06, Math.sin(a) * 0.087));
      b.add('c', new THREE.SphereGeometry(0.013, 6, 4), i % 2 ? WHITE : look.helmet, T(Math.cos(a) * 0.09, 0, Math.sin(a) * 0.09));
    }
    topper = group(head, 0, 0.21);
    onHelmet = 0.24;
    emit(b, topper, 'c', metal);
  }
  const bareTop = topper?.position.y ?? 0;
  if (has('scarf') || has('chain')) {
    const b = new PartBin();
    if (has('scarf')) {
      b.add('c', new THREE.TorusGeometry(0.078, 0.032, 8, 18), acc, T(0, 0.55, 0, Math.PI / 2, 0, 0));
      b.add('c', roundBox(0.065, 0.23, 0.03, 0.015, 2), acc, T(0.06, 0.43, 0.13, 0, 0, 0.15));
    }
    if (has('chain')) {
      b.add('c', new THREE.TorusGeometry(0.115, 0.008, 6, 24), GOLD, T(0, 0.47, 0.05, Math.PI / 2 - 0.5, 0, 0));
      b.add('c', new THREE.CylinderGeometry(0.032, 0.032, 0.009, 14), GOLD, T(0, 0.39, 0.16, Math.PI / 2, 0, 0));
    }
    emit(b, spine);
  }
  let cape: THREE.Mesh | null = null;
  if (has('cape')) {
    const geo = new THREE.PlaneGeometry(0.5, 0.75, 1, 4);
    geo.translate(0, -0.375, 0);
    geos.push(geo);
    cape = new THREE.Mesh(geo, mk(new THREE.MeshStandardMaterial({ color: acc === suit ? '#dc2626' : acc, roughness: 0.7, side: THREE.DoubleSide })));
    cape.position.set(0, 0.52, -0.15);
    cape.rotation.x = 0.12;
    cape.castShadow = true;
    spine.add(cape);
  }

  const setHelmet = (on: boolean) => {
    helmet.visible = on;
    bare.visible = !on;
    // crown / mohawk sit on top of the helmet when it is on
    if (topper) topper.position.y = on ? onHelmet : bareTop;
  };
  setHelmet(false);

  /** belts over the chest and the lap, the support of head and neck on the shoulders */
  const belts = (col: string, hans: boolean) => {
    const b = new PartBin();
    const strap = (pts: [number, number, number][], w: number, c: string) => {
      const pos: number[] = [];
      const V = pts.map((p) => new THREE.Vector3(...p));
      const rows = V.map((p, i) => {
        const along = V[Math.min(V.length - 1, i + 1)].clone().sub(V[Math.max(0, i - 1)]).normalize();
        const out = new THREE.Vector3(p.x * 0.4, p.y > 0.49 ? 0.2 : 0, p.z).normalize();
        const across = along.cross(out).normalize().multiplyScalar(w / 2);
        return [p.clone().sub(across), p.clone().add(across)];
      });
      for (let i = 0; i + 1 < rows.length; i++) {
        const [a, d] = rows[i];
        const [e, f] = rows[i + 1];
        for (const q of [a, d, e, d, f, e]) pos.push(q.x, q.y, q.z);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      b.add('c', g, c);
    };
    const over = hans ? 0.018 : 0.008;
    for (const s of [1, -1]) {
      const front: [number, number, number][] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const x = 0.102 - 0.084 * t ** 1.9;
        const y = 0.495 - 0.425 * t;
        front.push([s * x, y, chest(x, y) + 0.012]);
      }
      strap([[s * 0.105, 0.4, -chest(0.105, 0.4) - 0.01], [s * 0.105, 0.5, -chest(0.105, 0.5) - 0.012], [s * 0.104, 0.532 + over, -0.03], [s * 0.103, 0.528 + over, 0.04], ...front], 0.048, col);
      strap([[s * 0.03, 0.045, 0.128], [s * 0.12, 0.03, 0.112], [s * 0.19, -0.01, 0.04], [s * 0.2, -0.07, -0.04]], 0.048, col);
      if (hans) b.add('c', roundBox(0.05, 0.02, 0.2, 0.009, 1), CARBON, T(s * 0.112, 0.522, 0.015, 0.34, 0, s * -0.3));
    }
    // the fireproof hood under the helmet
    b.add('c', new THREE.CylinderGeometry(0.066, 0.078, 0.14, 14, 1, true), WHITE, T(0, 0.585, 0.005));
    b.add('c', new THREE.CylinderGeometry(0.034, 0.034, 0.022, 14), DARK, T(0, 0.052, 0.133, Math.PI / 2, 0, 0));
    b.add('c', new THREE.CylinderGeometry(0.016, 0.016, 0.026, 10), '#c81e1e', T(0, 0.052, 0.135, Math.PI / 2, 0, 0));
    if (hans) b.add('c', new THREE.TorusGeometry(0.12, 0.024, 6, 14, Math.PI), CARBON, T(0, 0.525, -0.02, -0.95, 0, 0, 1, 1, 0.5));
    return b.geometry('c')!;
  };

  // Seated, the driver is inside the car and their shadow falls inside the car's own: they cast shadows
  // only while they are out of it.
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  let whole: THREE.Mesh | null = null;

  const shoulders = [AL.shoulder, AR.shoulder];
  const joints = [spine, pelvis, head, AL.shoulder, AR.shoulder, AL.elbow, AR.elbow, AL.grip, AR.grip, L.hip, R.hip, L.knee, R.knee, L.foot, R.foot];
  /** back to the single parts, all joints straight */
  const zero = () => {
    for (const g of joints) g.rotation.set(0, 0, 0);
    shoulders.forEach((g, i) => g.position.set((i ? -1 : 1) * FIGURE.shoulderX, FIGURE.shoulder, 0));
    hips.position.y = FIGURE.hip;
    if (whole) {
      whole.geometry.dispose();
      root.remove(whole);
      whole = null;
    }
    for (const m of meshes) {
      m.castShadow = true;
      if (m.material === cloth && m !== bare) m.visible = !seatedOnly.includes(m);
    }
    if (cape) cape.visible = true;
    if (topper) topper.visible = true;
  };
  zero();

  return {
    root,
    hips,
    setHelmet,
    stand() {
      zero();
      AL.shoulder.rotation.z = 0.1;
      AR.shoulder.rotation.z = -0.1;
      AL.elbow.rotation.x = -0.12;
      AR.elbow.rotation.x = -0.12;
    },
    walk(phase: number) {
      zero();
      const s = Math.sin(phase);
      L.hip.rotation.x = -s * 0.55;
      R.hip.rotation.x = s * 0.55;
      L.knee.rotation.x = Math.max(0, s) * 0.7;
      R.knee.rotation.x = Math.max(0, -s) * 0.7;
      L.foot.rotation.x = -L.hip.rotation.x * 0.3;
      R.foot.rotation.x = -R.hip.rotation.x * 0.3;
      AL.shoulder.rotation.x = s * 0.5;
      AR.shoulder.rotation.x = -s * 0.5;
      AL.elbow.rotation.x = -0.35;
      AR.elbow.rotation.x = -0.35;
      AL.shoulder.rotation.z = 0.1;
      AR.shoulder.rotation.z = -0.1;
      hips.position.y = FIGURE.hip + Math.abs(Math.cos(phase)) * 0.03;
      spine.rotation.y = s * 0.08;
      if (cape) cape.rotation.x = 0.35 + Math.abs(s) * 0.15;
    },
    wave(t: number, side: number) {
      const sh = side > 0 ? AL : AR;
      sh.shoulder.rotation.set(0, 0, side * 2.55);
      sh.elbow.rotation.set(0, 0, side * (0.35 + Math.sin(t * 11) * 0.45));
      head.rotation.y = side * 0.25;
    },
    sit(p: SeatPose) {
      zero();
      const k = 1 / p.scale;
      // everything below in the figure's own measure, seen from the hips
      const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(p.tilt, 0, 0));
      const back = new THREE.Quaternion().setFromEuler(new THREE.Euler(-p.lean, 0, 0));
      spine.rotation.x = -p.lean;
      pelvis.rotation.x = -p.lean * 0.7;
      head.rotation.x = p.lean * 0.96;
      const from = new THREE.Vector3();
      const to = new THREE.Vector3();
      const pole = new THREE.Vector3();
      for (const [a, side] of [[AL, 1], [AR, -1]] as const) {
        // the wrist, as the hand on the rim wants it, then into the leaning back's own axes
        to.set(side * (p.grip * k + 0.05), -0.012, -0.075).applyQuaternion(tilt).addScaledVector(_a.copy(p.wheel).sub(p.at), k);
        to.y -= FIGURE.waist;
        to.applyQuaternion(_q.copy(back).invert());
        pole.set(side * (p.narrow ? 0.12 : 0.5), -1, 0).applyQuaternion(_q);
        // arms held out in front take the shoulders along
        a.shoulder.position.x = side * (p.narrow ? 0.168 : 0.19);
        a.shoulder.position.z = p.narrow ? 0.035 : 0.02;
        reach(a.shoulder, a.elbow, FIGURE.upperArm, FIGURE.foreArm, from.copy(a.shoulder.position), to, pole);
        _q.copy(back).multiply(a.shoulder.quaternion).multiply(a.elbow.quaternion).invert();
        a.grip.quaternion.copy(_q).multiply(tilt);
      }
      const toe = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.87, 0, 0));
      for (const [l, side] of [[L, 1], [R, -1]] as const) {
        to.copy(p.feet).sub(p.at).multiplyScalar(k);
        to.x += side * (p.narrow ? 0.07 : 0.09);
        reach(l.hip, l.knee, FIGURE.thigh, FIGURE.shin, from.set(side * FIGURE.hipX, -0.03, 0), to, pole.set(side * (p.narrow ? 0.04 : 0.22), 1, 0));
        _q.copy(l.hip.quaternion).multiply(l.knee.quaternion).invert();
        l.foot.quaternion.copy(_q).multiply(toe);
      }
      for (const m of standing) m.visible = false;
      for (const m of seatedOnly) m.visible = true;
      if (cape) cape.visible = false;
      if (topper) topper.visible = !p.roof;
      // one mesh of everything that does not move any more (the head does)
      root.updateMatrixWorld(true);
      const inv = root.matrixWorld.clone().invert();
      const parts: THREE.BufferGeometry[] = [];
      for (const m of meshes) {
        m.castShadow = false;
        if (m.material !== cloth || !m.visible || m === bare || (topper && m.parent === topper)) continue;
        parts.push(m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
        m.visible = false;
      }
      const harness = belts(p.belt, p.hans);
      parts.push(harness.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, spine.matrixWorld)));
      const geo = mergeGeometries(parts, false)!;
      parts.forEach((g) => g.dispose());
      geo.computeBoundingSphere();
      whole = new THREE.Mesh(geo, cloth);
      whole.name = 'driver';
      root.add(whole);
    },
    look(yaw: number) {
      head.rotation.y = yaw;
    },
    dispose() {
      whole?.geometry.dispose();
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}
