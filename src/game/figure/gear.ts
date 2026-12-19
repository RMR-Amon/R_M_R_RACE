/**
 * What a driver wears on the head when the helmet is off: glasses, sunglasses, cap, headset, mohawk, crown.
 * Everything on the figure as modelled, in metres; it hangs on the bone of the head. (Scarf and chain lie on
 * the suit, see scripts/art/driver/worn.ts; the cape is in cape.ts.)
 */
import * as THREE from 'three';
import type { Accessory, DriverLook } from '../types';
import type { FigureData } from './data';
import { Soup, cross, unit, type P3 } from './soup';

const GOLD = '#f2b632';
const BLACK = '#0d0e11';
const M = () => new THREE.Matrix4();
const lerp = THREE.MathUtils.lerp;
const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const pow = (x: number, e: number) => Math.sign(x) * Math.abs(x) ** e;

// ------------------------------------------------------------------------------------------ glasses
/** the line round a lens at the angle a, from its middle: spectacles are almost square, sunglasses drop at their outer side */
const rim = (shades: boolean, a: number): [number, number] => {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  if (!shades) return [0.0248 * pow(c, 0.66), 0.0182 * pow(s, 0.66) - 0.0012 * c];
  const low = Math.max(0, -s);
  return [0.0292 * pow(c, 0.8) - 0.002 * low, 0.0215 * pow(s, 0.8) - 0.0055 * low * (0.6 + 0.4 * c)];
};
const MIDDLE = { x: 0.0335, y: 1.6535 };
/** how far in front of the face the glasses are at x */
const before = (x: number) => 0.1705 - 4.6 * x * x;
const onLens = (shades: boolean, side: number, a: number, k: number): P3 => {
  const [x, y] = rim(shades, a);
  const px = MIDDLE.x + x * k;
  return [side * px, MIDDLE.y + y * k + (shades ? 0.0015 : 0), before(px) + 0.0012 * (1 - k * k)];
};

function glasses(s: Soup, shades: boolean) {
  const frame = () => (shades ? s.paint(GOLD, 0.22, 1) : s.paint(BLACK, 0.16));
  const thick: [number, number] = shades ? [0.0011, 0.0011] : [0.0017, 0.0024];
  for (const side of [1, -1]) {
    frame().rod((t) => onLens(shades, side, side * t * 2 * Math.PI, 1), 36, 8, () => thick, () => [0, 0, 1]);
    // pads on the nose
    frame().solid(new THREE.SphereGeometry(0.0026, 10, 8), M().compose(new THREE.Vector3(side * 0.0088, 1.6475, 0.1605), new THREE.Quaternion(), new THREE.Vector3(0.7, 1.5, 1)));
    // the bows: from the hinge over the ear and down behind it
    const way = new THREE.CatmullRomCurve3([[0.0585, 1.6655, 0.1545], [0.0665, 1.6665, 0.1405], [0.0715, 1.667, 0.1], [0.0762, 1.668, 0.05], [0.0762, 1.6655, 0.026], [0.0735, 1.652, 0.012], [0.07, 1.64, 0.0075]].map(([x, y, z]) => new THREE.Vector3(side * x, y, z)));
    const p = new THREE.Vector3();
    (shades ? s.paint(GOLD, 0.22, 1) : s.paint(BLACK, 0.16)).rod((t) => way.getPoint(t, p).toArray() as P3, 22, 8, (t) => (shades ? [0.0011, 0.0011] : [lerp(0.0032, 0.0022, t), 0.0011]), () => [0, 1, 0], shades ? 2 : 3);
    // the dark glass of sunglasses, blue from above where it mirrors the sky
    if (shades) {
      s.paint('#0a1020', 0.05, 0.9).grid(20, 5, (u, v) => {
        const q = onLens(true, side, -u * 2 * Math.PI * side, v);
        return [q, unit([side * 0.18 + (q[0] - side * MIDDLE.x) * 5, (q[1] - MIDDLE.y) * 4, 1])];
      });
    }
  }
  // over the nose
  const bridge = (y: number, up: number, z: number) => (t: number): P3 => {
    const x = (t * 2 - 1) * (shades ? 0.0075 : 0.0105);
    return [x, y + up * (1 - (t * 2 - 1) ** 2), before(x) + z];
  };
  frame().rod(bridge(shades ? 1.6605 : 1.6585, 0.003, 0), 8, 8, () => thick, () => [0, 0, 1]);
  if (shades) frame().rod((t) => [(t * 2 - 1) * 0.019, 1.6735, before(0.012)], 6, 8, () => [0.0011, 0.0011], () => [0, 0, 1]);
}

/** clear lenses: a thin shine over the eyes */
export function lenses(): THREE.Mesh {
  const s = new Soup();
  for (const side of [1, -1])
    s.as(0).grid(20, 4, (u, v) => {
      const q = onLens(false, side, -u * 2 * Math.PI * side, v);
      return [q, unit([side * 0.16 + (q[0] - side * MIDDLE.x) * 6, (q[1] - MIDDLE.y) * 6, 1])];
    });
  return new THREE.Mesh(s.geometry(), new THREE.MeshStandardMaterial({ color: '#dbeafe', transparent: true, opacity: 0.16, roughness: 0.02, metalness: 0.3, depthWrite: false }));
}

// ------------------------------------------------------------------------------------------ headset
function headset(s: Soup, color: string) {
  const C = { x: 0.083, y: 1.652, z: 0.034 };
  // the band over the head: metal outside, padding inside
  const way = (r: number) => (t: number): P3 => {
    const a = (t * 2 - 1) * 1.72;
    return [(C.x + 0.008 + r) * pow(Math.sin(a), 0.86), 1.672 + (0.121 + r) * Math.cos(a), C.z + 0.004 - 0.012 * Math.cos(a)];
  };
  s.paint(BLACK, 0.35, 0.1).rod(way(0), 36, 12, (t) => [0.0135 - 0.004 * Math.abs(2 * t - 1) ** 3, 0.0022], () => [0, 0, 1], 3);
  s.paint('#17181c', 0.85).rod((t) => way(-0.0055)(0.2 + t * 0.6), 24, 12, (t) => [0.0125 * (1 - 0.5 * Math.abs(2 * t - 1) ** 6), 0.0048], () => [0, 0, 1], 2.6);
  for (const side of [1, -1]) {
    const out: P3 = [side, 0, 0];
    const ring = (a: number, r: number): [number, number] => [Math.cos(a) * r * 0.92, Math.sin(a) * r * 1.12];
    /** a turned piece round the axis of the ear: [distance from the head, radius] */
    const turned = (prof: [number, number][], n: number) =>
      s.sheet(n, (prof.length - 1) * 3, (u, v) => {
        const i = Math.min(prof.length - 2, Math.floor(v * (prof.length - 1)));
        const k = v * (prof.length - 1) - i;
        const [h, r] = [lerp(prof[i][0], prof[i + 1][0], k), lerp(prof[i][1], prof[i + 1][1], k)];
        const [z, y] = ring(side * -u * 2 * Math.PI, r);
        return [side * (C.x - 0.004 + h), C.y + y, C.z + z];
      });
    // the soft cushion, the shell, a ring in colour, the cap with a grille
    s.paint('#15161a', 0.8);
    turned([[-0.012, 0.022], [-0.012, 0.03], [-0.004, 0.0355], [0.004, 0.035], [0.006, 0.031]], 30);
    s.paint(BLACK, 0.3, 0.1);
    turned([[0.004, 0.028], [0.006, 0.0345], [0.015, 0.0345], [0.023, 0.0305], [0.025, 0.027]], 30);
    s.paint(color, 0.3, 0.15);
    turned([[0.0235, 0.029], [0.0262, 0.0285], [0.0262, 0.0235], [0.0245, 0.023]], 30);
    s.paint('#2a2c33', 0.5, 0.6);
    turned([[0.0238, 0.0232], [0.0248, 0.018], [0.0252, 0.0001]], 24);
    // the fork that holds the cup
    s.paint('#8a8f99', 0.3, 1).rod((t) => {
      const a = lerp(0.35, Math.PI - 0.35, t);
      return [side * (C.x + 0.0135), C.y + Math.sin(a) * 0.0425, C.z + Math.cos(a) * 0.0345];
    }, 14, 8, () => [0.0028, 0.0016], () => out);
  }
  // the microphone: an arm from the left cup to the corner of the mouth
  const arm = new THREE.CatmullRomCurve3([[0.092, 1.636, 0.05], [0.09, 1.618, 0.085], [0.074, 1.604, 0.128], [0.05, 1.6, 0.158], [0.034, 1.601, 0.168]].map((v) => new THREE.Vector3(...(v as P3))));
  const p = new THREE.Vector3();
  s.paint('#1a1b20', 0.4, 0.3).rod((t) => arm.getPoint(t, p).toArray() as P3, 20, 8, () => [0.0017, 0.0017], () => [0, 1, 0]);
  s.paint('#101115', 0.95).solid(new THREE.SphereGeometry(0.0085, 14, 10), M().compose(new THREE.Vector3(0.031, 1.601, 0.17), new THREE.Quaternion(), new THREE.Vector3(1.25, 1, 1)));
}

// ------------------------------------------------------------------------------------------ crown
/** where it sits on the hair, its half-width and half-length */
export const CROWN = { at: [0, 1.737, 0.047] as P3, rx: 0.079, rz: 0.094 };
function crown(s: Soup, color: string, at: P3, k: number) {
  const N = 8;
  const [rx, rz] = [CROWN.rx * k, CROWN.rz * k];
  const around = (a: number, r: number, y: number): P3 => [at[0] + Math.sin(a) * (rx + r), at[1] + y, at[2] + Math.cos(a) * (rz + r)];
  /** the upper edge: eight tall points with a low one between them */
  const top = (a: number) => {
    const t = ((a / (2 * Math.PI)) * N + 64) % 1;
    const d = Math.abs(t - 0.5) * 2;
    return 0.030 + 0.038 * ease(0.42, 1, d) ** 1.5 + 0.011 * ease(0.3, 0, d);
  };
  const lean = (y: number) => 0.16 * y;
  for (const inner of [false, true])
    s.paint(inner ? '#b7791f' : GOLD, 0.2, 1).sheet(N * 14, 5, (u, v) => {
      const a = (inner ? 1 - u : u) * 2 * Math.PI;
      const y = top(a) * v;
      return around(a, lean(y) + (inner ? -0.0022 : 0.0006), y);
    });
  // the rings below and above the stones, a line of small beads
  for (const [y, r] of [[0.002, 0.0032], [0.0215, 0.0022]])
    s.paint(GOLD, 0.18, 1).rod((t) => around(t * 2 * Math.PI, lean(y) + 0.001, y), 64, 8, () => [r, r], () => [0, 1, 0]);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * 2 * Math.PI;
    const high = top(a);
    // pearls on the points, cut stones round the band
    const [x, y, z] = around(a, lean(high) - 0.0004, high + 0.0045);
    s.paint('#fbf7ee', 0.16, 0.1).solid(new THREE.SphereGeometry(0.0062, 16, 12), M().makeTranslation(x, y, z));
    const b = a + Math.PI / N;
    const q = around(b, lean(high) + 0.0012, lerp(top(b), 0.03, 0.2) + 0.002);
    s.paint(GOLD, 0.18, 1).solid(new THREE.SphereGeometry(0.0036, 12, 8), M().makeTranslation(...q));
    for (const [c, col, size] of [[a, i % 2 ? '#0b5cff' : '#d40f2c', 1], [b, i % 2 ? '#0fa35a' : color, 0.72]] as const) {
      const g = new THREE.OctahedronGeometry(0.0078 * size, 1).toNonIndexed();
      g.computeVertexNormals();
      const e = around(c, 0.0025, 0.0118);
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), c);
      s.paint(col, 0.06, 0.25).solid(g, M().compose(new THREE.Vector3(...e), turn, new THREE.Vector3(1, 1, 0.55)));
    }
  }
  // red velvet inside
  s.paint('#7a0a1c', 0.95).sheet(28, 6, (u, v) => {
    const a = u * 2 * Math.PI;
    const r = Math.cos(v * 1.5);
    return [at[0] + Math.sin(a) * (rx - 0.003) * r, at[1] + 0.012 + 0.034 * Math.sin(v * 1.5) * (1 + 0.1 * Math.sin(a * 8)), at[2] + Math.cos(a) * (rz - 0.003) * r];
  });
}

// ------------------------------------------------------------------------------------------ mohawk
/** small random numbers, the same every time */
const chance = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};
/** a strip of hair standing up from the forehead to the neck; on a helmet it is a brush of bristles */
function mohawk(s: Soup, color: string, root: (a: number) => P3, from: number, to: number, high: number, low: boolean) {
  const u = chance(7);
  const many = low ? 120 : 420;
  const steps = low ? 2 : 4;
  s.paint(color, 0.45);
  for (let i = 0; i < many; i++) {
    const k = (i + u()) / many;
    const a = lerp(from, to, k);
    const b = root(a);
    const up = unit([0, b[1] - 1.66, (b[2] - 0.03) * 0.8]);
    const row = (u() + u() - 1) * 0.0125;
    const tall = high * (0.62 + 0.38 * Math.sin(Math.PI * (0.12 + k * 0.82)) ** 0.7) * (0.8 + 0.3 * u()) * (1 - Math.abs(row) * 22);
    const lean: P3 = [row * 9 + (u() - 0.5) * 0.22, 0, -0.22 - 0.25 * k + (u() - 0.5) * 0.3];
    const wide = 0.0028 + 0.0016 * u();
    const face = (u() - 0.5) * 2.4;
    const side: P3 = [Math.cos(face), 0, Math.sin(face)];
    const tone = 0.75 + 0.5 * u();
    for (const back of [1, -1]) {
      let last: [number, number] | null = null;
      for (let j = 0; j <= steps; j++) {
        const t = j / steps;
        const w = wide * (1 - t ** 2.2) * Math.min(1, 0.4 + 3 * t) + 0.00025;
        const bend = t * t * tall;
        const q: P3 = [b[0] + row + up[0] * tall * t + lean[0] * bend, b[1] - 0.003 + up[1] * tall * t - 0.08 * bend, b[2] + up[2] * tall * t + lean[2] * bend];
        const n = unit(cross(side, up)).map((x) => x * back) as P3;
        // rounded like a lock, not flat
        const n0 = unit([n[0] - side[0] * 0.7, n[1] + 0.25, n[2] - side[2] * 0.7]);
        const n1 = unit([n[0] + side[0] * 0.7, n[1] + 0.25, n[2] + side[2] * 0.7]);
        const shade = tone * (0.28 + 0.72 * t ** 0.7);
        const p0 = s.point([q[0] - side[0] * w, q[1], q[2] - side[2] * w], n0, shade);
        const p1 = s.point([q[0] + side[0] * w, q[1], q[2] + side[2] * w], n1, shade);
        if (last) {
          const [a0, a1] = last;
          if (back > 0) (s.triangle(a0, a1, p0), s.triangle(a1, p1, p0));
          else (s.triangle(a0, p0, a1), s.triangle(a1, p0, p1));
        }
        last = [p0, p1];
      }
    }
  }
}
/** the line of the skull from the forehead over the top, by the angle seen from inside the head */
const skull = (a: number): P3 => {
  const R: [number, number][] = [[0.44, 0.105], [0.7, 0.097], [0.96, 0.087], [1.22, 0.08], [1.48, 0.075], [2.0, 0.075], [2.27, 0.078], [2.53, 0.08], [2.79, 0.083], [3.05, 0.086], [3.6, 0.091]];
  let i = 0;
  while (i < R.length - 2 && R[i + 1][0] < a) i++;
  const t = Math.min(1, Math.max(0, (a - R[i][0]) / (R[i + 1][0] - R[i][0])));
  const r = lerp(R[i][1], R[i + 1][1], t);
  return [0, 1.69 + Math.sin(a) * r, 0.045 + Math.cos(a) * r];
};
/** the same on the helmet */
const shellTop = (a: number): P3 => {
  const [y, z] = [Math.sin(a), Math.cos(a)];
  const r = 1 / Math.sqrt((y / 0.1345) ** 2 + (z / (z > 0 ? 0.148 : 0.152)) ** 2);
  return [0, 1.668 + y * r, 0.045 + z * r];
};

const PINK = '#ec4899';
/** black hair makes no mohawk anybody would see: that one is dyed */
export const mohawkColor = (hair: string) => (hair.toLowerCase() === '#1c1917' ? PINK : hair);

/** everything rigid the driver wears on the head, as one geometry; null: nothing */
export function headGear(d: FigureData, look: DriverLook, low: boolean): THREE.BufferGeometry | null {
  const has = (a: Accessory) => look.accessories.includes(a);
  const s = new Soup();
  if (has('glasses')) glasses(s, false);
  if (has('shades')) glasses(s, true);
  if (has('headphones')) headset(s, look.suitAccent);
  if (has('crown')) crown(s, look.suitAccent, CROWN.at, 1);
  if (has('mohawk')) mohawk(s, mohawkColor(look.hair), skull, 0.62, 3.2, 0.082, low);
  if (has('cap')) {
    const m = d.mesh['gear-cap'];
    const [a, n] = m.runs.high;
    s.mesh(m.p, m.normal, m.info, m.index.subarray(a, a + n));
  }
  return s.empty ? null : s.geometry();
}
/** what stays on top when the helmet is on: a crown, a mohawk */
export function helmetGear(look: DriverLook, low: boolean): THREE.BufferGeometry | null {
  const s = new Soup();
  if (look.accessories.includes('crown')) crown(s, look.suitAccent, [0, 1.775, 0.042], 0.96);
  if (look.accessories.includes('mohawk')) mohawk(s, mohawkColor(look.hair), shellTop, 0.75, 3.0, 0.075, low);
  return s.empty ? null : s.geometry();
}
