import * as THREE from 'three';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SurfUniforms } from '../meshOpt';
import type { CarDef, Quality } from '../types';
import { T, rodGeo, roundBox } from '../meshKit';
import { canvasTexture } from '../textures';

export { T, rodGeo, mergeGeometries };

export interface CarModel {
  root: THREE.Group;
  /** tilts / spins independently of the root heading */
  body: THREE.Group;
  /** steering pivots for front wheels */
  frontPivots: THREE.Object3D[];
  /** all wheel meshes that roll */
  wheels: THREE.Object3D[];
  wheelRadius: number;
  length: number;
  width: number;
  /** local exhaust positions for boost flames */
  exhausts: THREE.Vector3[];
  /** local rear tyre contact points (skid marks) */
  rearWheels: THREE.Vector3[];
  /** where the driver's hips sit (local, inside body) */
  seat: THREE.Vector3;
  /** ground point next to the driver's door, used by the intro walk */
  door: THREE.Vector3;
  driverScale: number;
  materials: THREE.Material[];
  /** brake lights and damage of the parts that share one material */
  surf: SurfUniforms;
  /** everything that is drawn up close only (see setDetail) */
  detail: THREE.Object3D[];
  /** races only: the simple shapes for the distance, and the one that casts the shadow */
  far: { near: THREE.Mesh; tiny: THREE.Mesh; caster: THREE.Mesh } | null;
}

/*
 * Car models
 * ----------
 * Bodies are lofted surfaces: a list of key cross-sections along the car (+z = forward, +x = the
 * car's left side) is interpolated smoothly and every section is an asymmetric superellipse (a
 * rounded box whose upper and lower halves have their own height, width and squareness). Wheel
 * arches are cut out of the body by clipping each section from below along the arch circle, so the
 * fenders wrap the tyres. The glasshouse is a second lofted surface sitting on the body; it is
 * built from patches in (length, angle) space, so the windows are real openings framed by pillars
 * and the driver can be seen through them. Lamps, stripes, vents and skirts are patches that follow
 * the body surface; parts on the nose and tail use a height map of the end faces.
 * Everything static is merged per material, so a car is a couple of dozen draw calls.
 */

// ------------------------------------------------------------------------------------------ detail
/** polygon budget of the car being built: fewer on lower graphics quality (see buildCar) */
let DETAIL = 1;
let QUALITY: Quality = 'high';
export const DETAILS: Record<Quality, number> = { low: 0.6, medium: 0.8, high: 1 };
export const segs = (n: number, min = 4) => Math.max(min, Math.round(n * DETAIL));
export function setQuality(q: Quality) {
  QUALITY = q;
  DETAIL = DETAILS[q];
}
/** small interior parts (switches, belts, cage braces) are left out on low quality */
export const fine = () => QUALITY !== 'low';

export const PI = Math.PI;
export const HALF = PI / 2;
/** piano-black trim */
export const GLOSS = '#0b0c0f';
/** wheel wells and the underside */
export const WELL = '#08080a';
/** unpainted plastic */
export const TRIM = '#1c1d21';
export const INTERIOR = '#17181c';
/** bare carbon fibre */
export const CARBON = '#202227';

export type Col = THREE.ColorRepresentation;
export const _c = new THREE.Color();
export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export function shade(hex: string, k: number) {
  return '#' + _c.set(hex).multiplyScalar(k).getHexString();
}
export function isDark(hex: string) {
  _c.set(hex);
  return _c.r + _c.g + _c.b < 0.12;
}
/** car paint is softened a little: pure white / very bright clearcoat glares in the sun */
export function softPaint(hex: string) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l > 0.86) c.setHSL(hsl.h, hsl.s, 0.86);
  return '#' + c.getHexString();
}

// ------------------------------------------------------------------------------------------ parts bin
export type Bin = 'paint' | 'matte' | 'carbon' | 'glass' | 'chrome' | 'head' | 'tail' | 'glow' | 'screen' | 'caliper' | 'interior' | 'tire' | 'rim';

/** collects baked parts (transform applied, vertex colour) per material and merges them */
export class Kit {
  private lists = new Map<Bin, THREE.BufferGeometry[]>();

  add(bin: Bin, geo: THREE.BufferGeometry, color: Col | null = null, m?: THREE.Matrix4) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    if (m) g.applyMatrix4(m);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'color') g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (color !== null || !g.attributes.color) {
      _c.set(color ?? '#ffffff');
      const n = g.attributes.position.count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        a[i * 3] = _c.r;
        a[i * 3 + 1] = _c.g;
        a[i * 3 + 2] = _c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    g.clearGroups();
    let list = this.lists.get(bin);
    if (!list) this.lists.set(bin, (list = []));
    list.push(g);
  }

  geometry(bin: Bin): THREE.BufferGeometry | null {
    const list = this.lists.get(bin);
    if (!list?.length) return null;
    this.lists.delete(bin);
    const g = list.length === 1 ? list[0] : mergeGeometries(list, false);
    if (list.length > 1) list.forEach((x) => x.dispose());
    g?.computeBoundingSphere();
    return g;
  }

  bins() {
    return [...this.lists.keys()];
  }

  /** narrows (k < 1) everything collected so far across the car */
  scaleX(k: number) {
    const m = new THREE.Matrix4().makeScale(k, 1, 1);
    for (const list of this.lists.values()) for (const g of list) g.applyMatrix4(m);
  }
}

// ------------------------------------------------------------------------------------------ primitives
export const rb = (w: number, h: number, d: number, r: number, seg = 1) => roundBox(w, h, d, r, seg);
export const cyl = (r0: number, r1: number, h: number, seg = 16, open = false) => new THREE.CylinderGeometry(r0, r1, h, segs(seg, 6), 1, open);
export function tube(points: THREE.Vector3[], r: number, seg = 24, radial = 8) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return new THREE.TubeGeometry(curve, segs(seg, 4), r, segs(radial, 5), false);
}
/** helix (coil spring) between two points */
export function coil(a: THREE.Vector3, b: THREE.Vector3, radius: number, turns: number, wire: number) {
  const axis = b.clone().sub(a);
  const len = axis.length();
  const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), axis.normalize());
  const pts: THREE.Vector3[] = [];
  const n = Math.round(turns * 10);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const ang = t * turns * PI * 2;
    pts.push(V(Math.cos(ang) * radius, t * len, Math.sin(ang) * radius).applyQuaternion(q).add(a));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segs(n * 2, 8), wire, 5, false);
}
/** matrix whose +z is the normal n at point p (x stays horizontal) */
export function frameAt(p: THREE.Vector3, n: THREE.Vector3) {
  const z = n.clone().normalize();
  const up = Math.abs(z.y) > 0.95 ? V(0, 0, 1) : V(0, 1, 0);
  const x = new THREE.Vector3().crossVectors(up, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(p);
}
/** thin wing profile, span along x, leading edge towards +z */
export function aerofoil(span: number, chord: number, thick: number) {
  const n = 12;
  const up: [number, number][] = [];
  const lo: [number, number][] = [];
  const tr = thick / chord;
  for (let i = 0; i <= n; i++) {
    const x = 0.5 * (1 + Math.cos((PI * i) / n)); // 1 (trailing edge) .. 0 (leading edge)
    const yt = 5 * tr * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    const cam = 0.35 * tr * (1 - (2 * x - 1) ** 2);
    up.push([chord * (0.5 - x), chord * (cam + yt)]);
    lo.unshift([chord * (0.5 - x), chord * (cam - yt)]);
  }
  const shape = new THREE.Shape();
  const all = [...up, ...lo.slice(1, -1)];
  shape.moveTo(all[0][0], all[0][1]);
  for (const [x, y] of all.slice(1)) shape.lineTo(x, y);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false, steps: 1 });
  g.translate(0, 0, -span / 2);
  g.rotateY(-HALF);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------------------------------ lofted surfaces
/** cross-section: an asymmetric superellipse with the widest point at height ym */
export interface Sec {
  yb: number;
  ym: number;
  yt: number;
  /** half-width at the widest point */
  w: number;
  /** half-width the upper / lower shoulders blend towards */
  wt: number;
  wb: number;
  /** squareness of the upper / lower half (2 = ellipse) */
  nt: number;
  nb: number;
  /** trough along the middle of the top (bonnet between the wing tops; negative: a power bulge): depth and half-width as a share of w */
  dip?: number;
  dw?: number;
}

/** point on the right (+x) half: th from -π/2 (bottom) through 0 (widest) to π/2 (top) */
export function prof(s: Sec, th: number): [number, number] {
  const c = Math.max(0, Math.cos(th));
  const sn = Math.sin(th);
  if (sn >= 0) {
    const e = 2 / s.nt;
    const py = sn ** e;
    const x = c ** e * (s.w + (s.wt - s.w) * py * py);
    let y = s.ym + py * (s.yt - s.ym);
    if (s.dip) {
      const u = x / (s.w * (s.dw ?? 0.6));
      if (u < 1) y -= s.dip * (1 - u * u) ** 2 * py;
    }
    return [x, y];
  }
  const e = 2 / s.nb;
  const py = (-sn) ** e;
  return [c ** e * (s.w + (s.wb - s.w) * py * py), s.ym - py * (s.ym - s.yb)];
}
/** angle of the right half at height y */
export function thAtY(s: Sec, y: number) {
  let lo = -HALF;
  let hi = HALF;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    if (prof(s, mid)[1] < y) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
/** angle of the upper right quarter at distance x from the centre line */
export function thAtX(s: Sec, x: number) {
  let lo = 0;
  let hi = HALF;
  for (let i = 0; i < 26; i++) {
    const mid = (lo + hi) / 2;
    if (prof(s, mid)[0] > x) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
/** full ring: th from -π/2 over the right side, the top (π/2) and the left side to 3π/2 */
export function ringXY(s: Sec, th: number): [number, number] {
  let t = th;
  if (t < -HALF) t += 2 * PI;
  if (t > 1.5 * PI) t -= 2 * PI;
  if (t <= HALF) return prof(s, t);
  const p = prof(s, PI - t);
  return [-p[0], p[1]];
}
/**
 * angles from th0 to the top, spaced partly by angle (round corners get their share) and partly by
 * arc length (wide flat tops and bonnet troughs too)
 */
export function arcParams(s: Sec, th0: number, n: number) {
  const ts: number[] = [th0];
  const cum: number[] = [0];
  let prev = prof(s, th0);
  // table of the arc: 40 steps by angle, split further wherever a step covers more than 2 cm
  const step = (ta: number, pa: [number, number], tb: number, pb: [number, number], depth: number) => {
    if (depth < 10 && Math.hypot(pb[0] - pa[0], pb[1] - pa[1]) > 0.02) {
      const tm = (ta + tb) / 2;
      const pm = prof(s, tm);
      step(ta, pa, tm, pm, depth + 1);
      step(tm, pm, tb, pb, depth + 1);
      return;
    }
    ts.push(tb);
    cum.push(cum[cum.length - 1] + Math.hypot(pb[0] - pa[0], pb[1] - pa[1]));
  };
  const M = 40;
  for (let i = 1; i <= M; i++) {
    const th = th0 + (HALF - th0) * (i / M);
    const p = prof(s, th);
    step(ts[ts.length - 1], prev, th, p, 0);
    prev = p;
  }
  const K2 = ts.length - 1;
  const L = cum[K2] || 1;
  const A = HALF - th0 || 1;
  const f = (j: number) => 0.4 * ((ts[j] - th0) / A) + 0.6 * (cum[j] / L);
  const out: number[] = [];
  let j = 0;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    while (j < K2 - 1 && f(j + 1) < u) j++;
    const f0 = f(j);
    const f1 = f(j + 1);
    const t = f1 > f0 ? Math.min(1, Math.max(0, (u - f0) / (f1 - f0))) : 0;
    out.push(ts[j] + (ts[j + 1] - ts[j]) * t);
  }
  out[0] = th0;
  out[n] = HALF;
  return out;
}

/** monotone cubic tangents (no overshoot between keys) */
export function monotone(xs: number[], ys: number[]) {
  const n = xs.length;
  const m: number[] = new Array(n).fill(0);
  if (n < 2) return m;
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      m[i] = k * a * d[i];
      m[i + 1] = k * b * d[i];
    }
  }
  return m;
}

/** smooth interpolation of keyed values along z: keys are [z, v1, v2, ...] */
export class Spline {
  readonly zs: number[];
  private vs: number[][] = [];
  private ms: number[][] = [];
  constructor(keys: number[][]) {
    this.zs = keys.map((k) => k[0]);
    for (let f = 1; f < keys[0].length; f++) {
      const ys = keys.map((k) => k[f]);
      this.vs.push(ys);
      this.ms.push(monotone(this.zs, ys));
    }
  }
  get z0() {
    return this.zs[0];
  }
  get z1() {
    return this.zs[this.zs.length - 1];
  }
  at(z: number): number[] {
    const zs = this.zs;
    const n = zs.length;
    if (z <= zs[0] || z >= zs[n - 1]) {
      const i = z <= zs[0] ? 0 : n - 1;
      return this.vs.map((v) => v[i]);
    }
    let i = 0;
    while (i < n - 2 && zs[i + 1] < z) i++;
    const h = zs[i + 1] - zs[i];
    const t = (z - zs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    const a = 2 * t3 - 3 * t2 + 1;
    const b = t3 - 2 * t2 + t;
    const c = -2 * t3 + 3 * t2;
    const d = t3 - t2;
    return this.vs.map((v, f) => a * v[i] + b * h * this.ms[f][i] + c * v[i + 1] + d * h * this.ms[f][i + 1]);
  }
}

export type AFn = (z: number) => number;
export const K = (v: number): AFn => () => v;
export const _p = [0, 1, 2, 3].map(() => new THREE.Vector3());
export const _a = new THREE.Vector3();
export const _b = new THREE.Vector3();

/** a surface made of sections along z, addressed by (z, angle) */
export abstract class Surf {
  private cache = new Map<number, Sec>();
  protected abstract compute(z: number): Sec;
  sec(z: number) {
    let s = this.cache.get(z);
    if (!s) {
      s = this.compute(z);
      this.cache.set(z, s);
    }
    return s;
  }
  point(z: number, th: number, out = new THREE.Vector3()) {
    const p = ringXY(this.sec(z), th);
    return out.set(p[0], p[1], z);
  }
  normal(z: number, th: number, out = new THREE.Vector3()) {
    const e = 0.003;
    this.point(z, th - e, _p[0]);
    this.point(z, th + e, _p[1]);
    this.point(z - e, th, _p[2]);
    this.point(z + e, th, _p[3]);
    _a.subVectors(_p[1], _p[0]);
    _b.subVectors(_p[3], _p[2]);
    out.crossVectors(_a, _b);
    const l = out.length();
    return l > 1e-12 ? out.multiplyScalar(1 / l) : out.set(0, 1, 0);
  }
  /** where parts laid on the surface go: the built mesh where it differs from the exact surface */
  surfPoint(z: number, th: number, out: THREE.Vector3) {
    return this.point(z, th, out);
  }
  /** (z, y) on the side, for shapes drawn in the side view: s = 1 the left (+x) side, -1 the right */
  sideAt(s: number): Mapper {
    return (z, y, p, n) => {
      const th = thAtY(this.sec(z), y);
      this.surfPoint(z, th, p);
      this.normal(z, th, n);
      if (s < 0) {
        p.x = -p.x;
        n.x = -n.x;
      }
    };
  }
  /** (x, z) on the upper surface, for shapes drawn in the top view */
  topAt(): Mapper {
    return (x, z, p, n) => {
      const t = thAtX(this.sec(z), Math.abs(x));
      const th = x >= 0 ? t : PI - t;
      this.surfPoint(z, th, p);
      this.normal(z, th, n);
    };
  }
  /** surface patch between z0..z1 and the angles lo(z)..hi(z), pushed out along the normal */
  patch(z0: number, z1: number, lo: AFn, hi: AFn, off = 0, dz = 0.08, dth = 0.13): THREE.BufferGeometry {
    const nz = Math.max(1, Math.ceil(Math.abs(z1 - z0) / (dz / DETAIL)));
    let span = 0;
    for (let i = 0; i <= 6; i++) {
      const z = z0 + ((z1 - z0) * i) / 6;
      span = Math.max(span, Math.abs(hi(z) - lo(z)));
    }
    const nt = Math.max(1, Math.ceil(span / (dth / DETAIL)));
    const pos = new Float32Array((nz + 1) * (nt + 1) * 3);
    const nrm = new Float32Array(pos.length);
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    let k = 0;
    for (let i = 0; i <= nz; i++) {
      const z = z0 + ((z1 - z0) * i) / nz;
      const a = lo(z);
      const b = hi(z);
      for (let j = 0; j <= nt; j++) {
        const th = a + ((b - a) * j) / nt;
        this.point(z, th, p);
        this.normal(z, th, n);
        if (off) p.addScaledVector(n, off);
        pos[k] = p.x;
        pos[k + 1] = p.y;
        pos[k + 2] = p.z;
        nrm[k] = n.x;
        nrm[k + 1] = n.y;
        nrm[k + 2] = n.z;
        k += 3;
      }
    }
    const idx: number[] = [];
    const row = nt + 1;
    for (let i = 0; i < nz; i++) {
      for (let j = 0; j < nt; j++) {
        const a = i * row + j;
        idx.push(a, a + 1, a + row, a + row, a + 1, a + row + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setIndex(idx);
    return g;
  }
}

export interface Axle {
  z: number;
  y: number;
  R: number;
}

/** rounded end caps: [scale of the ring, distance beyond the last section] */
export const CAP: [number, number][] = [
  [0.92, 0.014],
  [0.72, 0.027],
  [0.38, 0.036],
];
export const CAP_END = 0.04;
export function capOffset(r: number) {
  const pts: [number, number][] = [[1, 0], ...CAP, [0, CAP_END]];
  if (r >= 1) return 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [r0, o0] = pts[i];
    const [r1, o1] = pts[i + 1];
    if (r <= r0 && r >= r1) return o0 + ((o1 - o0) * (r0 - r)) / (r0 - r1 || 1);
  }
  return CAP_END;
}

/** where the nose / tail surface is, as a height map over (x, y) */
export class EndMap {
  private static X0 = -1.5;
  private static NX = 301;
  private static NY = 281;
  private static D = 0.01;
  private z: Float32Array;
  constructor(b: Body, readonly front: boolean) {
    const { X0, NX, NY, D } = EndMap;
    this.z = new Float32Array(NX * NY).fill(NaN);
    const zEnd = front ? b.z1 : b.z0;
    const dir = front ? -1 : 1;
    const span = Math.min(1.4, (b.z1 - b.z0) * 0.5);
    const filled = new Float32Array(NY).fill(-1);
    const steps = Math.ceil(span / 0.005);
    const px: number[] = [];
    const py: number[] = [];
    for (let k = 0; k <= steps; k++) {
      const z = zEnd + dir * k * 0.005;
      const s = b.sec(z);
      px.length = 0;
      py.length = 0;
      for (let i = 0; i <= 48; i++) {
        const p = prof(s, -HALF + (PI * i) / 48);
        px.push(p[0]);
        py.push(p[1]);
      }
      const cy = (s.yb + s.yt) / 2;
      const hh = (s.yt - s.yb) / 2;
      let seg = 0;
      for (let j = 0; j < NY; j++) {
        const y = j * D;
        if (y <= s.yb || y >= s.yt) continue;
        while (seg < 47 && py[seg + 1] < y) seg++;
        const t = (y - py[seg]) / (py[seg + 1] - py[seg] || 1);
        const hw = px[seg] + (px[seg + 1] - px[seg]) * t;
        if (hw <= filled[j]) continue;
        const iLo = Math.max(0, Math.ceil((-hw - X0) / D));
        const iHi = Math.min(NX - 1, Math.floor((hw - X0) / D));
        for (let i = iLo; i <= iHi; i++) {
          const x = X0 + i * D;
          if (Math.abs(x) <= filled[j]) continue;
          let zz = z;
          if (k === 0) zz = zEnd - dir * capOffset(Math.max(Math.abs(x) / hw, Math.abs(y - cy) / hh));
          this.z[j * NX + i] = zz;
        }
        filled[j] = hw;
      }
    }
  }
  get(x: number, y: number) {
    const { X0, NX, NY, D } = EndMap;
    const fx = (x - X0) / D;
    const fy = y / D;
    const i = Math.max(0, Math.min(NX - 2, Math.floor(fx)));
    const j = Math.max(0, Math.min(NY - 2, Math.floor(fy)));
    const tx = Math.min(1, Math.max(0, fx - i));
    const ty = Math.min(1, Math.max(0, fy - j));
    let sum = 0;
    let wsum = 0;
    const take = (ii: number, jj: number, w: number) => {
      const v = this.z[jj * NX + ii];
      if (!Number.isNaN(v) && w > 0) {
        sum += v * w;
        wsum += w;
      }
    };
    take(i, j, (1 - tx) * (1 - ty));
    take(i + 1, j, tx * (1 - ty));
    take(i, j + 1, (1 - tx) * ty);
    take(i + 1, j + 1, tx * ty);
    return wsum > 0 ? sum / wsum : NaN;
  }
}

/** a closed lofted body */
export class Body extends Surf {
  private sp: Spline;
  private maps: (EndMap | null)[] = [null, null];
  /** the rings of the built mesh (right half: angles and points) */
  private built: { z: number; ths: number[]; xs: number[]; ys: number[] }[] = [];
  constructor(
    keys: number[][],
    readonly axles: Axle[] = [],
  ) {
    super();
    // keys without a dip get none
    this.sp = new Spline(keys.map((k) => (k.length >= 11 ? k : k.length === 10 ? [...k, 0.6] : [...k, 0, 0.6])));
  }
  get z0() {
    return this.sp.z0;
  }
  get z1() {
    return this.sp.z1;
  }
  protected compute(z: number): Sec {
    const v = this.sp.at(z);
    return { yb: v[0], ym: v[1], yt: v[2], w: v[3], wt: v[4], wb: v[5], nt: v[6], nb: v[7], dip: v[8], dw: v[9] };
  }
  /** point of the built mesh at (z, th): flat facets lie above the exact surface in hollows */
  surfPoint(z: number, th: number, out: THREE.Vector3) {
    const R = this.built;
    if (R.length < 2 || z <= R[0].z || z >= R[R.length - 1].z) return this.point(z, th, out);
    let lo = 0;
    let hi = R.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (R[m].z <= z) lo = m;
      else hi = m;
    }
    const sx = th > HALF ? -1 : 1;
    const t0 = th > HALF ? PI - th : th;
    const at = (r: (typeof R)[number]): [number, number] => {
      const ts = r.ths;
      if (t0 <= ts[0]) return [r.xs[0], r.ys[0]];
      let i = 0;
      while (i < ts.length - 2 && ts[i + 1] < t0) i++;
      const k = Math.min(1, (t0 - ts[i]) / (ts[i + 1] - ts[i] || 1));
      return [r.xs[i] + (r.xs[i + 1] - r.xs[i]) * k, r.ys[i] + (r.ys[i + 1] - r.ys[i]) * k];
    };
    const a = at(R[lo]);
    const b = at(R[hi]);
    const k = (z - R[lo].z) / (R[hi].z - R[lo].z || 1);
    return out.set(sx * (a[0] + (b[0] - a[0]) * k), a[1] + (b[1] - a[1]) * k, z);
  }
  /** (x, y) on the nose / tail, for shapes drawn in the front / rear view */
  endAt(front: boolean): Mapper {
    return (x, y, p, n) => {
      n.copy(this.endNormal(x, y, front));
      p.set(x, y, this.end(x, y, front));
    };
  }
  /** height below which the section is cut away for a wheel */
  clip(z: number) {
    let c = -Infinity;
    for (const a of this.axles) {
      const d = Math.abs(z - a.z);
      if (d <= a.R) c = Math.max(c, a.y + Math.sqrt(a.R * a.R - d * d));
    }
    return c;
  }
  /** height of the upper surface at distance x from the centre line */
  topY(z: number, x: number) {
    const s = this.sec(z);
    return prof(s, thAtX(s, Math.abs(x)))[1];
  }
  halfWidth(z: number, y: number) {
    const s = this.sec(z);
    if (y <= s.yb || y >= s.yt) return 0;
    return prof(s, thAtY(s, y))[0];
  }
  /** z of the nose (front) or tail surface at (x, y) */
  end(x: number, y: number, front: boolean) {
    const k = front ? 1 : 0;
    const map = this.maps[k] ?? (this.maps[k] = new EndMap(this, front));
    const z = map.get(x, y);
    return Number.isNaN(z) ? (front ? this.z1 : this.z0) : z;
  }
  endNormal(x: number, y: number, front: boolean) {
    const e = 0.02;
    const fx = (this.end(x + e, y, front) - this.end(x - e, y, front)) / (2 * e);
    const fy = (this.end(x, y + e, front) - this.end(x, y - e, front)) / (2 * e);
    return front ? V(-fx, -fy, 1).normalize() : V(fx, fy, -1).normalize();
  }
  /** matrix for a part modelled facing +z, put on the nose / tail at (x, y) */
  endFrame(x: number, y: number, front: boolean, out = 0) {
    const n = this.endNormal(x, y, front);
    return frameAt(V(x, y, this.end(x, y, front)).addScaledVector(n, out), n);
  }
  /** strip lying on the nose / tail between x0..x1 and y0..y1 (wraps round the corners) */
  ribbon(x0: number, x1: number, y0: number, y1: number, front: boolean, off: number, nx = 22, ny = 2) {
    const pos: number[] = [];
    const n = segs(nx, 6);
    for (let i = 0; i <= n; i++) {
      const t = 0.5 - 0.5 * Math.cos((PI * i) / n);
      const x = x0 + (x1 - x0) * t;
      for (let j = 0; j <= ny; j++) {
        const y = y0 + ((y1 - y0) * j) / ny;
        const nn = this.endNormal(x, y, front);
        pos.push(x + nn.x * off, y + nn.y * off, this.end(x, y, front) + nn.z * off);
      }
    }
    const idx: number[] = [];
    const row = ny + 1;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < ny; j++) {
        const a = i * row + j;
        if (front) idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
        else idx.push(a, a + 1, a + row, a + row, a + 1, a + row + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  private samples() {
    const step = 0.1 / DETAIL;
    const arch: number[] = [];
    for (const a of this.axles) {
      const k = segs(12, 7);
      for (let i = 0; i <= k; i++) arch.push(a.z + a.R * Math.cos((PI * i) / k));
      arch.push(a.z - a.R - 0.006, a.z + a.R + 0.006);
    }
    const zs = arch.filter((z) => z > this.z0 && z < this.z1);
    const n = Math.ceil((this.z1 - this.z0) / step);
    for (let i = 0; i <= n; i++) {
      const z = this.z0 + ((this.z1 - this.z0) * i) / n;
      if (i === 0 || i === n || arch.every((q) => Math.abs(q - z) > step * 0.35)) zs.push(z);
    }
    for (const z of [this.z0 + 0.035, this.z1 - 0.035]) if (zs.every((q) => Math.abs(q - z) > 0.012)) zs.push(z);
    zs.sort((a, b) => a - b);
    return zs.filter((z, i) => i === 0 || z - zs[i - 1] > 0.002);
  }
  /**
   * The body skin with vertex colours from `paint(x, y, z, normalY, well)`; `well` marks the
   * clipped faces inside the wheel arches.
   */
  geometry(paint: (x: number, y: number, z: number, ny: number, well: boolean) => Col) {
    const nf = 4;
    const nu = segs(18, 10);
    const N = 2 * nf + 2 * nu;
    type Vx = { x: number; y: number; nx: number; ny: number; nz: number; well: boolean };
    const n = new THREE.Vector3();
    const ring = (z: number): Vx[] => {
      const s = this.sec(z);
      const clip = this.clip(z);
      let yF = s.yb;
      let xc = 0;
      let thc = -HALF;
      let well = false;
      if (clip > s.yb + 0.002) {
        yF = Math.min(clip, s.yt - 0.03);
        thc = thAtY(s, yF);
        xc = prof(s, thc)[0];
        well = true;
      }
      const ths = arcParams(s, thc, nu);
      const pts = ths.map((t) => prof(s, t));
      this.built.push({ z, ths, xs: pts.map((q) => q[0]), ys: pts.map((q) => q[1]) });
      const out: Vx[] = [{ x: 0, y: yF, nx: 0, ny: -1, nz: 0, well }];
      for (let i = 1; i < nf; i++) out.push({ x: xc * (1 - (1 - i / nf) ** 2), y: yF, nx: 0, ny: -1, nz: 0, well });
      for (let i = 0; i <= nu; i++) {
        const [x, y] = pts[i];
        this.normal(z, ths[i], n);
        out.push({ x, y, nx: n.x, ny: n.y, nz: n.z, well: false });
      }
      for (let i = nu - 1; i >= 0; i--) {
        const v = out[nf + i];
        out.push({ ...v, x: -v.x, nx: -v.nx });
      }
      for (let i = nf - 1; i >= 1; i--) {
        const v = out[i];
        out.push({ ...v, x: -v.x, nx: -v.nx });
      }
      return out;
    };
    this.built = [];
    const rings = this.samples().map((z) => ({ z, v: ring(z) }));
    const capRings = (r: { z: number; v: Vx[] }, dir: number) => {
      const cy = (r.v[0].y + r.v[nf + nu].y) / 2;
      return CAP.map(([k, off]) => ({
        z: r.z + dir * off,
        v: r.v.map((p) => {
          const b = 1 - k * k;
          _a.set(p.nx * (1 - b), p.ny * (1 - b), p.nz * (1 - b) + dir * b).normalize();
          return { x: p.x * k, y: cy + (p.y - cy) * k, nx: _a.x, ny: _a.y, nz: _a.z, well: p.well };
        }),
      }));
    };
    const first = rings[0];
    const last = rings[rings.length - 1];
    const all = [...capRings(first, -1).reverse(), ...rings, ...capRings(last, 1)];
    const pos: number[] = [];
    const nrm: number[] = [];
    const col: number[] = [];
    for (const r of all) {
      for (const p of r.v) {
        pos.push(p.x, p.y, r.z);
        nrm.push(p.nx, p.ny, p.nz);
        _c.set(paint(p.x, p.y, r.z, p.ny, p.well));
        col.push(_c.r, _c.g, _c.b);
      }
    }
    const cyF = (first.v[0].y + first.v[nf + nu].y) / 2;
    const cyL = (last.v[0].y + last.v[nf + nu].y) / 2;
    const iR = pos.length / 3;
    pos.push(0, cyF, first.z - CAP_END);
    nrm.push(0, 0, -1);
    _c.set(paint(0, cyF, first.z - CAP_END, 0, false));
    col.push(_c.r, _c.g, _c.b);
    const iF = iR + 1;
    pos.push(0, cyL, last.z + CAP_END);
    nrm.push(0, 0, 1);
    _c.set(paint(0, cyL, last.z + CAP_END, 0, false));
    col.push(_c.r, _c.g, _c.b);
    const idx: number[] = [];
    for (let r = 0; r < all.length - 1; r++) {
      for (let k = 0; k < N; k++) {
        const a = r * N + k;
        const b = r * N + ((k + 1) % N);
        idx.push(a, b, a + N, a + N, b, b + N);
      }
    }
    const lastBase = (all.length - 1) * N;
    for (let k = 0; k < N; k++) {
      idx.push((k + 1) % N, k, iR);
      idx.push(lastBase + k, lastBase + ((k + 1) % N), iF);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }
}

// ------------------------------------------------------------------------------------------ glasshouse
export interface CabinSpec {
  /** z, roof line height, half-width at the belt, half-width towards the roof, squareness */
  keys: number[][];
  roofFront: number;
  roofRear: number;
  /** the rear glass ends here; the deck behind it is painted */
  glassRear?: number;
  /** z range of the side glass */
  side: [number, number];
  /** posts between side windows: [z, half width] */
  posts: [number, number][];
  /** angle of the roof edge (A pillars / roof rails) and half the angle of that frame */
  corner: number;
  frame: number;
  /** painted band between the belt line and the side glass */
  sill: number;
  frameColor: 'paint' | 'dark' | 'chrome';
  roof: 'paint' | 'accent' | 'glass' | 'dark';
  deck?: 'paint' | 'dark';
  /** glasshouse height above the belt line, as a factor (see PROPORTIONS) */
  tall?: number;
}

export class Cabin extends Surf {
  private sp: Spline;
  readonly zb: number;
  readonly zf: number;
  constructor(
    readonly c: CabinSpec,
    readonly body: Body,
  ) {
    super();
    this.sp = new Spline(c.keys);
    this.zb = this.sp.z0;
    this.zf = this.sp.z1;
  }
  protected compute(z: number): Sec {
    const v = this.sp.at(z);
    const ym = this.body.topY(z, v[1]) - 0.025;
    const yt = ym + Math.max(0.004, (v[0] - ym) * (this.c.tall ?? 1));
    return { yb: ym - 0.4, ym, yt, w: v[1], wt: v[2], wb: v[1], nt: v[3], nb: 2 };
  }
  /** angle where the side glass starts */
  sill(z: number) {
    const s = this.sec(z);
    return Math.min(this.c.corner - this.c.frame, Math.max(0, thAtY(s, s.ym + this.c.sill)));
  }
}

// ------------------------------------------------------------------------------------------ shapes on surfaces
/** where a point drawn in one view (u, v) lands on a surface, and the surface normal there */
export type Mapper = (u: number, v: number, p: THREE.Vector3, n: THREE.Vector3) => void;
export type Pt = [number, number];

/**
 * A flat polygon drawn in one view (side: z, y; top: x, z; front / rear: x, y), cut into small
 * triangles and laid onto a surface `off` above it: vents, intakes, lamps, grilles, panels, stripes.
 */
export function bend(pts: Pt[], map: Mapper, off = 0.006, edge = 0.04, holes: Pt[][] = []) {
  const v2 = (q: Pt[]) => q.map(([u, v]) => new THREE.Vector2(u, v));
  const shape = new THREE.Shape(v2(pts));
  for (const h of holes) shape.holes.push(new THREE.Path(v2(h)));
  const g0 = new THREE.ShapeGeometry(shape);
  g0.deleteAttribute('uv');
  g0.deleteAttribute('normal');
  const g = new TessellateModifier(edge / DETAIL, 16).modify(g0);
  g0.dispose();
  const src = g.attributes.position.array;
  const pos = new Float32Array(src.length);
  const nrm = new Float32Array(src.length);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < src.length; i += 3) {
    map(src[i], src[i + 1], p, n);
    p.addScaledVector(n, off);
    pos[i] = p.x;
    pos[i + 1] = p.y;
    pos[i + 2] = p.z;
    nrm[i] = n.x;
    nrm[i + 1] = n.y;
    nrm[i + 2] = n.z;
  }
  g.dispose();
  // every triangle faces out of the surface
  for (let i = 0; i < pos.length; i += 9) {
    _a.set(pos[i + 3] - pos[i], pos[i + 4] - pos[i + 1], pos[i + 5] - pos[i + 2]);
    _b.set(pos[i + 6] - pos[i], pos[i + 7] - pos[i + 1], pos[i + 8] - pos[i + 2]);
    _a.cross(_b);
    const d = _a.x * (nrm[i] + nrm[i + 3] + nrm[i + 6]) + _a.y * (nrm[i + 1] + nrm[i + 4] + nrm[i + 7]) + _a.z * (nrm[i + 2] + nrm[i + 5] + nrm[i + 8]);
    if (d < 0) {
      for (const arr of [pos, nrm]) {
        for (let k = 0; k < 3; k++) {
          const t = arr[i + 3 + k];
          arr[i + 3 + k] = arr[i + 6 + k];
          arr[i + 6 + k] = t;
        }
      }
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  return out;
}

/** the mirror image of a mapper (the other side of the car) */
export const flipU = (m: Mapper): Mapper => (u, v, p, n) => m(-u, v, p, n);
/** both sides, for shapes drawn in the side view (z, y) */
export const sides = (s: Surf): Mapper[] => [s.sideAt(1), s.sideAt(-1)];
/** the nose / tail, the shape and its mirror image (x, y) */
export const ends = (b: Body, front: boolean): Mapper[] => [b.endAt(front), flipU(b.endAt(front))];
/** the top, the shape and its mirror image (x, z) */
export const tops = (s: Surf): Mapper[] => [s.topAt(), flipU(s.topAt())];

/** a shape laid onto the surface through each mapper */
export function shapeOn(ctx: Ctx, maps: Mapper[], pts: Pt[], bin: Bin, col: Col | null, off = 0.006, holes: Pt[][] = []) {
  for (const m of maps) ctx.kit.add(bin, bend(pts, m, off, 0.04, holes), col);
}
/** a frame of width w round the inside of a shape */
export function outlineOn(ctx: Ctx, maps: Mapper[], pts: Pt[], w: number, bin: Bin, col: Col | null, off = 0.008) {
  shapeOn(ctx, maps, pts, bin, col, off, [insetPoly(pts, w)]);
}
/** lamp: dark housing with a lit lens inset in it */
export function lampOn(ctx: Ctx, maps: Mapper[], pts: Pt[], lens: Bin = 'head', inset = 0.012, lensCol: Col | null = null) {
  shapeOn(ctx, maps, pts, 'paint', GLOSS, 0.005);
  shapeOn(ctx, maps, insetPoly(pts, inset), lens, lensCol, 0.009);
}

/** signed area (positive: counter-clockwise) */
export function polyArea(pts: Pt[]) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[(i + 1) % pts.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}
/** the polygon shrunk by d (grown when d < 0) */
export function insetPoly(pts: Pt[], d: number): Pt[] {
  const n = pts.length;
  const sg = polyArea(pts) > 0 ? 1 : -1;
  return pts.map((p, i) => {
    const a = pts[(i + n - 1) % n];
    const c = pts[(i + 1) % n];
    let ex = p[0] - a[0];
    let ey = p[1] - a[1];
    let l = Math.hypot(ex, ey) || 1;
    const n1x = (-ey / l) * sg;
    const n1y = (ex / l) * sg;
    ex = c[0] - p[0];
    ey = c[1] - p[1];
    l = Math.hypot(ex, ey) || 1;
    const n2x = (-ey / l) * sg;
    const n2y = (ex / l) * sg;
    let mx = n1x + n2x;
    let my = n1y + n2y;
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml;
    my /= ml;
    const k = d / Math.max(0.35, mx * n1x + my * n1y);
    return [p[0] + mx * k, p[1] + my * k];
  });
}
/** corners rounded with radius r (as far as the edges allow) */
export function roundPoly(pts: Pt[], r: number, seg = 3): Pt[] {
  const n = pts.length;
  const out: Pt[] = [];
  pts.forEach((p, i) => {
    const a = pts[(i + n - 1) % n];
    const c = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]) || 1;
    const lc = Math.hypot(c[0] - p[0], c[1] - p[1]) || 1;
    const ra = Math.min(r, la * 0.45);
    const rc = Math.min(r, lc * 0.45);
    const q0: Pt = [p[0] + ((a[0] - p[0]) * ra) / la, p[1] + ((a[1] - p[1]) * ra) / la];
    const q1: Pt = [p[0] + ((c[0] - p[0]) * rc) / lc, p[1] + ((c[1] - p[1]) * rc) / lc];
    for (let k = 0; k <= seg; k++) {
      const t = k / seg;
      const u = 1 - t;
      out.push([u * u * q0[0] + 2 * u * t * p[0] + t * t * q1[0], u * u * q0[1] + 2 * u * t * p[1] + t * t * q1[1]]);
    }
  });
  return out;
}
/** ellipse (or a slice of one) as a polygon */
export function ellipse(cu: number, cv: number, ru: number, rv: number, n = 20, a0 = 0, a1 = 2 * PI): Pt[] {
  const full = Math.abs(a1 - a0 - 2 * PI) < 1e-6;
  const m = full ? n : n + 1;
  const out: Pt[] = [];
  for (let i = 0; i < m; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    out.push([cu + Math.cos(a) * ru, cv + Math.sin(a) * rv]);
  }
  return out;
}

// ------------------------------------------------------------------------------------------ wheels
/**
 * split5 / mesh10 / dish5 / aero: road-style rims; race: many thin spokes (F1, older racers);
 * center: forged centre-lock race wheel; cover: flat aero disc (F1 2022+); fan: turbofan disc
 * (Group C); mag: cast slotted dish with a knock-off spinner (1960s)
 */
export type RimStyle = 'split5' | 'mesh10' | 'dish5' | 'aero' | 'race' | 'center' | 'cover' | 'fan' | 'mag';
export interface WheelLook {
  rim: RimStyle;
  color: string;
  lip?: string;
  /** centre nut / cap colour */
  cap?: string;
  /** slick, grooved (F1 1998–2008), road / rally tread */
  tire?: 'road' | 'slick' | 'grooved' | 'rally';
  /** coloured ring on the tyre wall (compound stripe, lettering) */
  band?: string;
  /** rim radius as a share of the tyre radius: low profile ≈ 0.7, 13-inch F1 ≈ 0.5 */
  bead?: number;
  spokes?: number;
  /** brake disc colour (carbon discs are dark) */
  disc?: string;
}

const wheelCache = new Map<string, { tire: THREE.BufferGeometry; rim: THREE.BufferGeometry }>();

/** wheel with its face towards +x (left side); right wheels are mirrored */
export function wheelGeometry(r: number, w: number, look: WheelLook) {
  const key = JSON.stringify([r, w, look, DETAIL]);
  const hit = wheelCache.get(key);
  if (hit) return hit;
  const kit = new Kit();
  const hw = w / 2;
  const R = r * (look.bead ?? 0.69);
  const sw = r - R;
  const tire = look.tire ?? 'road';
  // ---- tyre: lathe profile from the inner bead over the tread to the outer bead
  const pts: [number, number][] = [
    [R, -hw * 0.86],
    [R + sw * 0.35, -hw],
    [r - sw * 0.25, -hw * 0.98],
    [r - sw * 0.08, -hw * 0.88],
  ];
  const edge = 0.78;
  pts.push([r, -hw * edge]);
  const groove = (g: number, k: number) => pts.push([r, hw * (g - k)], [r * 0.985, hw * (g - k * 0.6)], [r * 0.985, hw * (g + k * 0.6)], [r, hw * (g + k)]);
  if (tire === 'road' || tire === 'rally') for (const g of [-0.3, 0.3]) groove(g, 0.07);
  else if (tire === 'grooved') for (const g of [-0.45, -0.15, 0.15, 0.45]) groove(g, 0.05);
  else pts.push([r * 1.002, 0]);
  pts.push([r, hw * edge], [r - sw * 0.08, hw * 0.88], [r - sw * 0.25, hw * 0.98], [R + sw * 0.35, hw], [R, hw * 0.86]);
  kit.add('tire', new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), segs(34, 14)), '#1d1d21', T(0, 0, 0, 0, 0, -HALF));
  if (look.band) kit.add('tire', new THREE.TorusGeometry(R + sw * 0.55, sw * 0.07, 4, segs(36, 12)), look.band, T(hw * 0.97, 0, 0, 0, HALF, 0, 1, 1, 0.3));
  if (tire === 'rally' && fine()) {
    // tarmac rally tread: sipes across both shoulders
    const n = Math.round((2 * PI * r) / 0.085);
    for (let k = 0; k < n; k++) {
      const m = new THREE.Matrix4().makeRotationX((k / n) * PI * 2);
      for (const s of [-1, 1]) kit.add('tire', new THREE.BoxGeometry(hw * 0.34, 0.012, 0.018), '#121215', m.clone().multiply(T(s * hw * 0.62, r - 0.002, 0, 0, s * 0.35, 0)));
    }
  }
  // ---- rim, face plane at xf
  const xf = hw * 0.52;
  const col = look.color;
  const lip = look.lip ?? col;
  const cap = look.cap ?? '#c9ccd2';
  const ax = (x: number) => T(x, 0, 0, 0, 0, -HALF);
  const rot = (a: number) => new THREE.Matrix4().makeRotationX(a);
  const spoke = (a: number, r0: number, r1: number, wid: number, th: number, c: string, x = xf - 0.01, tilt = 0.12) =>
    kit.add('rim', new THREE.BoxGeometry(th, r1 - r0, wid), c, rot(a).multiply(T(x, (r0 + r1) / 2, 0, 0, 0, -tilt)));
  kit.add('rim', cyl(R * 0.97, R * 0.97, w * 0.84, 28, true), shade(col, 0.45), ax(-hw * 0.05));
  kit.add('rim', cyl(R * 0.74, R * 0.74, 0.026, 24), look.disc ?? '#7d8087', ax(xf - 0.11));
  kit.add('rim', cyl(R * 0.34, R * 0.34, 0.06, 14), '#3d3f45', ax(xf - 0.08));
  kit.add('rim', new THREE.RingGeometry(R * 0.86, R * 0.985, segs(32, 12), 1), lip, T(xf, 0, 0, 0, HALF, 0));
  kit.add('rim', new THREE.TorusGeometry(R * 0.975, Math.max(0.007, R * 0.04), 4, segs(30, 12)), lip, T(xf, 0, 0, 0, HALF, 0));
  const hub = (rad: number, c: string, emblem = cap) => {
    kit.add('rim', cyl(rad, rad * 1.12, 0.06, 16), c, ax(xf + 0.004));
    kit.add('rim', cyl(rad * 0.55, rad * 0.55, 0.012, 14), emblem, ax(xf + 0.036));
  };
  const nuts = (n: number, rad: number) => {
    for (let k = 0; k < n; k++) kit.add('rim', cyl(R * 0.055, R * 0.055, 0.03, 6), '#c9ccd2', rot((k / n) * PI * 2).multiply(T(xf + 0.02, rad, 0, 0, 0, -HALF)));
  };
  /** single hexagon nut of a centre-lock wheel, with its safety pin */
  const centreLock = (rad: number) => {
    kit.add('rim', cyl(rad, rad, 0.06, 6), cap, ax(xf + 0.03));
    kit.add('rim', cyl(rad * 0.5, rad * 0.62, 0.05, 12), '#d7d9dd', ax(xf + 0.07));
    kit.add('rim', cyl(rad * 0.12, rad * 0.12, rad * 1.5, 6), '#d7d9dd', T(xf + 0.075, 0, 0, HALF, 0, 0));
  };
  const r0 = R * 0.24;
  const r1 = R * 0.9;
  switch (look.rim) {
    case 'split5':
      for (let k = 0; k < 5; k++) for (const o of [-0.09, 0.09]) spoke((k / 5) * PI * 2 + o, r0, r1, R * 0.085, 0.032, col);
      hub(R * 0.22, col);
      nuts(5, R * 0.32);
      break;
    case 'mesh10':
      for (let k = 0; k < 10; k++) spoke((k / 10) * PI * 2, r0, r1, R * 0.065, 0.026, col);
      for (let k = 0; k < 10; k++) spoke((k / 10) * PI * 2 + PI / 10, R * 0.55, r1, R * 0.05, 0.022, col, xf - 0.005, 0.05);
      kit.add('rim', new THREE.TorusGeometry(R * 0.55, R * 0.018, 5, segs(24, 10)), col, T(xf - 0.01, 0, 0, 0, HALF, 0));
      hub(R * 0.2, col);
      break;
    case 'dish5':
      kit.add('rim', new THREE.RingGeometry(R * 0.62, R * 0.86, segs(32, 12), 1), lip, T(xf - 0.002, 0, 0, 0, HALF, 0));
      for (let k = 0; k < 5; k++) spoke((k / 5) * PI * 2, r0, R * 0.64, R * 0.22, 0.04, col, xf - 0.05, 0.2);
      hub(R * 0.23, col);
      nuts(5, R * 0.36);
      break;
    case 'aero':
      kit.add('rim', cyl(R * 0.95, R * 0.95, 0.03, 30), col, ax(xf - 0.01));
      for (let k = 0; k < 5; k++) spoke((k / 5) * PI * 2, R * 0.29, R * 0.88, R * 0.07, 0.02, lip, xf + 0.008, 0);
      kit.add('rim', new THREE.TorusGeometry(R * 0.78, R * 0.015, 5, segs(32, 12)), look.cap ?? lip, T(xf + 0.006, 0, 0, 0, HALF, 0));
      hub(R * 0.23, col);
      break;
    case 'race': {
      const n = look.spokes ?? 12;
      kit.add('rim', cyl(R * 0.95, R * 0.95, 0.02, 28), shade(col, 0.6), ax(xf - 0.03));
      for (let k = 0; k < n; k++) spoke((k / n) * PI * 2, R * 0.26, r1, R * (0.45 / n + 0.02), 0.02, col, xf - 0.006, 0.06);
      hub(R * 0.25, col, cap);
      centreLock(R * 0.16);
      break;
    }
    case 'center': {
      const n = look.spokes ?? 10;
      for (let k = 0; k < n; k++) spoke((k / n) * PI * 2, R * 0.27, r1, R * (0.75 / n + 0.03), 0.03, col, xf - 0.012, 0.1);
      kit.add('rim', cyl(R * 0.3, R * 0.33, 0.05, 18), col, ax(xf - 0.005));
      centreLock(R * 0.17);
      break;
    }
    case 'cover':
      // flat carbon disc over the spokes, slightly dished, with the wheel nut in a recess
      kit.add('rim', cyl(R * 0.96, R * 0.96, 0.016, 34), col, ax(xf + 0.004));
      kit.add('rim', new THREE.TorusGeometry(R * 0.62, R * 0.012, 4, segs(30, 12)), lip, T(xf + 0.013, 0, 0, 0, HALF, 0));
      kit.add('rim', cyl(R * 0.2, R * 0.24, 0.02, 16), shade(col, 0.5), ax(xf + 0.014));
      centreLock(R * 0.13);
      break;
    case 'fan': {
      // Group C turbofan: a disc with curved blades that pull air through the brakes
      kit.add('rim', cyl(R * 0.94, R * 0.94, 0.02, 32), col, ax(xf - 0.01));
      const n = look.spokes ?? 14;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * PI * 2;
        kit.add('rim', new THREE.BoxGeometry(0.026, R * 0.58, R * 0.075), lip, rot(a).multiply(T(xf + 0.005, R * 0.6, 0, 0.55, 0, 0)));
      }
      kit.add('rim', cyl(R * 0.3, R * 0.3, 0.04, 18), lip, ax(xf + 0.005));
      centreLock(R * 0.15);
      break;
    }
    case 'mag': {
      // cast dish with slots round the edge and a two-eared knock-off spinner
      kit.add('rim', cyl(R * 0.93, R * 0.93, 0.024, 30), col, ax(xf - 0.008));
      const n = look.spokes ?? 8;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * PI * 2;
        kit.add('rim', cyl(R * 0.13, R * 0.13, 0.03, 12), '#141417', rot(a).multiply(T(xf - 0.004, R * 0.62, 0, 0, 0, -HALF, 1, 1, 1.6)));
      }
      kit.add('rim', cyl(R * 0.2, R * 0.24, 0.07, 16), cap, ax(xf + 0.02));
      for (const s of [-1, 1]) kit.add('rim', new THREE.BoxGeometry(0.03, R * 0.42, R * 0.07), cap, T(xf + 0.05, s * R * 0.2, 0, 0, 0, 0));
      break;
    }
  }
  const g = { tire: kit.geometry('tire')!, rim: kit.geometry('rim')! };
  wheelCache.set(key, g);
  return g;
}

// ------------------------------------------------------------------------------------------ decals
/** roundel: white disc with a coloured ring; panel: rounded plate; plain: digits with an outline */
export type NumStyle = 'roundel' | 'panel' | 'plain';

/** race-number decal (doors, nose, fin) */
export function numberTexture(num: number, style: NumStyle, fg: string, bg: string) {
  return canvasTexture(`num-${style}-${num}-${fg}-${bg}`, 128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    if (style === 'roundel') {
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, 58, 0, Math.PI * 2);
      ctx.fill();
    } else if (style === 'panel') {
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(10, 18, w - 20, h - 36, 14);
      ctx.fill();
    }
    ctx.font = `900 ${num > 99 ? 50 : 66}px "Russo One", Nunito, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (style === 'plain') {
      ctx.lineWidth = 8;
      ctx.strokeStyle = bg;
      ctx.strokeText(String(num), w / 2, h / 2 + 4);
    }
    ctx.fillStyle = fg;
    ctx.fillText(String(num), w / 2, h / 2 + 4);
  }, { repeat: false });
}

// ------------------------------------------------------------------------------------------ builders
export interface WheelSet {
  z: number;
  r: number;
  w: number;
  /** half track */
  track: number;
}

export interface Layout {
  length: number;
  width: number;
  front: WheelSet;
  rear: WheelSet;
  wheel: WheelLook;
  /** rear wheels when they differ (other tyre, rim width) */
  rearWheel?: Partial<WheelLook>;
  /** hips of the driver [x, y, z] and the driver's scale */
  seat: [number, number, number, number];
  /** brake calipers behind the spokes (false: none, string: their colour) */
  calipers?: boolean | string;
}

export interface Ctx {
  def: CarDef;
  kit: Kit;
  /** first and second livery colour (the player can repaint both) */
  paint: string;
  accent: string;
  /** accent, but never so dark it disappears on dark paint */
  trim: string;
  glow: string | null;
  exhausts: THREE.Vector3[];
  decals: THREE.BufferGeometry[];
  /** paint finish and race-number style, set by the car builder */
  finish: 'gloss' | 'satin' | 'matte';
  num: { n: number; style: NumStyle; fg: string; bg: string };
}

/**
 * Livery field: negative inside the painted region. `cuts` are the straight (linear) fields whose
 * zero lines bound the region; the painter cuts the skin along each of them, so narrow stripes and
 * sharp corners stay crisp however big the body's triangles are.
 */
export type Field = ((x: number, y: number, z: number) => number) & { cuts?: Field[] };
/** a livery layer: recolours the part of the paint where the field is negative */
export interface Layer {
  f: Field;
  col: Col;
}

const lin = (f: (x: number, y: number, z: number) => number): Field => {
  const g = f as Field;
  g.cuts = [g];
  return g;
};
const made = (f: (x: number, y: number, z: number) => number, cuts: Field[]): Field => {
  const g = f as Field;
  g.cuts = cuts;
  return g;
};
const cutsOf = (f: Field) => f.cuts ?? [f];

/** building blocks for livery fields (negative = inside the painted region) */
export const F = {
  /** below / above a height */
  below: (h: number) => lin((_x, y) => y - h),
  above: (h: number) => lin((_x, y) => h - y),
  /** behind / ahead of a station along the car */
  behind: (z0: number) => lin((_x, _y, z) => z - z0),
  ahead: (z0: number) => lin((_x, _y, z) => z0 - z),
  /** below the line through (z0, y0) and (z1, y1) seen from the side */
  under: (z0: number, y0: number, z1: number, y1: number) => lin((_x, y, z) => y - (y0 + ((y1 - y0) * (z - z0)) / (z1 - z0))),
  over: (z0: number, y0: number, z1: number, y1: number) => lin((_x, y, z) => y0 + ((y1 - y0) * (z - z0)) / (z1 - z0) - y),
  /** a band of the given half-width around the centre line */
  centre: (hw: number) => made((x) => Math.abs(x) - hw, [lin((x) => x - hw), lin((x) => x + hw)]),
  /** farther than hw from the centre line */
  outside: (hw: number) => made((x) => hw - Math.abs(x), [lin((x) => x - hw), lin((x) => x + hw)]),
  /** a stripe of width w following f = 0 (|f| < w/2) */
  stripe: (f: Field, w: number) =>
    made(
      (x, y, z) => Math.abs(f(x, y, z)) - w / 2,
      cutsOf(f).flatMap((c) => [lin((x, y, z) => c(x, y, z) - w / 2), lin((x, y, z) => c(x, y, z) + w / 2)]),
    ),
  and: (...fs: Field[]) => made((x, y, z) => Math.max(...fs.map((f) => f(x, y, z))), fs.flatMap(cutsOf)),
  or: (...fs: Field[]) => made((x, y, z) => Math.min(...fs.map((f) => f(x, y, z))), fs.flatMap(cutsOf)),
  not: (f: Field) => made((x, y, z) => -f(x, y, z), cutsOf(f)),
};

/**
 * Paints a vertex-coloured skin with livery layers: each layer recolours the part of the paint where
 * its field is negative, on top of the layers before it. Triangles are cut along every straight edge
 * of a layer first, so stripes and colour splits stay crisp instead of fading across a triangle.
 * Vertices that are not paint (wells, the cabin floor) keep their colour.
 */
export function livery(geo: THREE.BufferGeometry, base: Col, layers: Layer[]): THREE.BufferGeometry {
  if (!layers.length) return geo;
  const src = geo.index ? geo.toNonIndexed() : geo;
  const P = src.attributes.position.array;
  const N = src.attributes.normal.array;
  const C = src.attributes.color.array;
  const bc = new THREE.Color(base);
  /** x y z nx ny nz r g b */
  type Vx = number[];
  type Tri = { v: Vx[]; paint: boolean };
  const vx = (i: number): Vx => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2], C[i * 3], C[i * 3 + 1], C[i * 3 + 2]];
  const isBase = (v: Vx) => Math.abs(v[6] - bc.r) + Math.abs(v[7] - bc.g) + Math.abs(v[8] - bc.b) < 2e-3;
  const lerp = (a: Vx, b: Vx, t: number): Vx => a.map((v, k) => v + (b[k] - v) * t);
  const cols = layers.map((l) => new THREE.Color(l.col));
  const recol = (v: Vx, c: THREE.Color): Vx => [v[0], v[1], v[2], v[3], v[4], v[5], c.r, c.g, c.b];
  /** cuts a triangle along the zero line of a straight field (both sides kept, winding kept) */
  const split = (t: Tri, f: Field, out: Tri[]) => {
    const fs = t.v.map((v) => f(v[0], v[1], v[2]));
    const neg = fs.map((x) => x < 0);
    const cnt = neg.filter(Boolean).length;
    if (cnt === 0 || cnt === 3) {
      out.push(t);
      return;
    }
    const k = neg.findIndex((q) => (cnt === 1 ? q : !q));
    const a = t.v[k];
    const b = t.v[(k + 1) % 3];
    const c = t.v[(k + 2) % 3];
    const fa = fs[k];
    const ab = lerp(a, b, fa / (fa - fs[(k + 1) % 3]));
    const ac = lerp(a, c, fa / (fa - fs[(k + 2) % 3]));
    out.push({ v: [a, ab, ac], paint: t.paint }, { v: [ab, b, c], paint: t.paint }, { v: [ab, c, ac], paint: t.paint });
  };
  let tris: Tri[] = [];
  for (let t = 0; t < P.length / 9; t++) {
    const vs = [vx(t * 3), vx(t * 3 + 1), vx(t * 3 + 2)];
    tris.push({ v: vs, paint: vs.every(isBase) });
  }
  layers.forEach((L, li) => {
    const lc = cols[li];
    let pieces: Tri[] = [];
    // only painted triangles that the layer touches need cutting
    const keep: Tri[] = [];
    for (const t of tris) (t.paint ? pieces : keep).push(t);
    for (const c of cutsOf(L.f)) {
      const next: Tri[] = [];
      for (const t of pieces) split(t, c, next);
      pieces = next;
    }
    for (const t of pieces) {
      const cx = (t.v[0][0] + t.v[1][0] + t.v[2][0]) / 3;
      const cy = (t.v[0][1] + t.v[1][1] + t.v[2][1]) / 3;
      const cz = (t.v[0][2] + t.v[1][2] + t.v[2][2]) / 3;
      keep.push(L.f(cx, cy, cz) < 0 ? { v: t.v.map((v) => recol(v, lc)), paint: true } : t);
    }
    tris = keep;
  });
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  for (const t of tris) {
    for (const v of t.v) {
      let c: Vx = v;
      if (!t.paint && isBase(v)) {
        // mixed triangle (well edge): colour its paint corners like the livery around them
        for (let li = layers.length - 1; li >= 0; li--) {
          if (layers[li].f(v[0], v[1], v[2]) < 0) {
            c = recol(v, cols[li]);
            break;
          }
        }
      }
      pos.push(c[0], c[1], c[2]);
      _a.set(c[3], c[4], c[5]).normalize();
      nrm.push(_a.x, _a.y, _a.z);
      col.push(c[6], c[7], c[8]);
    }
  }
  if (src !== geo) src.dispose();
  geo.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export function patch2(ctx: Ctx, s: Surf, z0: number, z1: number, lo: AFn, hi: AFn, off: number, bin: Bin, col: Col | null) {
  ctx.kit.add(bin, s.patch(z0, z1, lo, hi, off), col);
  ctx.kit.add(
    bin,
    s.patch(z0, z1, (z) => PI - hi(z), (z) => PI - lo(z), off),
    col,
  );
}

/** decal plane where a ray from `origin` along `dir` meets the geometry */
export function decalOn(ctx: Ctx, geo: THREE.BufferGeometry, origin: THREE.Vector3, dir: THREE.Vector3, size: number, m?: THREE.Matrix4) {
  const mesh = new THREE.Mesh(geo);
  if (m) mesh.applyMatrix4(m);
  mesh.updateMatrixWorld(true);
  const hit = new THREE.Raycaster(origin, dir.clone().normalize()).intersectObject(mesh, false)[0];
  if (!hit || !hit.face) return;
  const n = hit.face.normal.clone().transformDirection(mesh.matrixWorld);
  if (n.dot(dir) > 0) n.negate();
  const plane = new THREE.PlaneGeometry(size, size);
  plane.applyMatrix4(frameAt(hit.point.clone().addScaledVector(n, 0.012), n));
  ctx.decals.push(plane);
}

export function exhaustTips(ctx: Ctx, b: Body, xs: number[], y: number, r: number, len = 0.14) {
  for (const x of xs) {
    const z = b.end(x, y, false) - 0.01;
    ctx.kit.add('chrome', cyl(r, r * 1.05, len, 16, true), null, T(x, y, z + len * 0.25, HALF, 0, 0));
    ctx.kit.add('matte', new THREE.CircleGeometry(r * 0.92, 14), WELL, T(x, y, z - len * 0.05, 0, PI, 0));
    ctx.kit.add('chrome', new THREE.TorusGeometry(r, r * 0.14, 6, 18), null, T(x, y, z - len * 0.25));
    ctx.exhausts.push(V(x, y, z - len * 0.25 - 0.12));
  }
}

export function plate(ctx: Ctx, b: Body, y: number, front: boolean) {
  ctx.kit.add('matte', b.ribbon(-0.27, 0.27, y - 0.075, y + 0.075, front, 0.005, 8, 1), TRIM);
  ctx.kit.add('matte', b.ribbon(-0.25, 0.25, y - 0.06, y + 0.06, front, 0.009, 8, 1), '#d6d6cf');
}

/** lamp following the body surface: dark housing + glowing lens */
export function lamp(ctx: Ctx, s: Surf, z0: number, z1: number, lo: AFn, hi: AFn, lens: Bin, inset = 0.035, lensCol: Col | null = null) {
  patch2(ctx, s, z0, z1, lo, hi, 0.004, 'paint', GLOSS);
  const dz = (z1 - z0) * 0.07;
  patch2(ctx, s, z0 + dz, z1 - dz, (z) => lo(z) + inset, (z) => hi(z) - inset, 0.008, lens, lensCol);
}

export function roundLamp(ctx: Ctx, b: Body, x: number, y: number, r: number, front: boolean, bin: Bin = 'head', bezel: Bin = 'chrome') {
  const m = b.endFrame(x, y, front, 0.005);
  ctx.kit.add(bezel, new THREE.TorusGeometry(r, r * 0.16, 6, 20), bezel === 'chrome' ? null : GLOSS, m);
  ctx.kit.add('paint', cyl(r * 0.98, r * 0.98, 0.03, 20), GLOSS, m.clone().multiply(T(0, 0, -0.01, HALF, 0, 0)));
  ctx.kit.add(bin, new THREE.SphereGeometry(r * 0.88, 16, 8, 0, PI * 2, 0, 1.1), null, m.clone().multiply(T(0, 0, -r * 0.45, HALF, 0, 0, 1, 0.45, 1)));
}

export function mirrors(ctx: Ctx, cab: Cabin, z: number, col: string, big = 1) {
  const th = cab.sill(z) * 0.4;
  for (const side of [-1, 1]) {
    const p = cab.point(z, side > 0 ? th : PI - th);
    const x = p.x;
    const y = p.y + 0.02;
    ctx.kit.add('matte', rodGeo(V(x - side * 0.02, y, z), V(x + side * 0.13 * big, y + 0.06, z - 0.04), 0.017, 6), TRIM);
    const m = T(x + side * 0.2 * big, y + 0.09, z - 0.05, 0, side * 0.12, 0);
    ctx.kit.add('paint', rb(0.21 * big, 0.12 * big, 0.11, 0.05, 2), col, m);
    ctx.kit.add('chrome', rb(0.17 * big, 0.088 * big, 0.012, 0.03, 1), null, m.clone().multiply(T(0, 0, -0.058)));
  }
}

/** dark walls behind the tyres so the arches read as wells */
export function wells(ctx: Ctx, L: Layout, axles: Axle[], bottom: number) {
  [L.front, L.rear].forEach((ws, i) => {
    const a = axles[i];
    for (const s of [-1, 1]) {
      ctx.kit.add('matte', new THREE.CircleGeometry(a.R * 0.99, 20), WELL, T(s * (ws.track - ws.w / 2 - 0.035), a.y, a.z, 0, (s * PI) / 2, 0));
    }
  });
  const inner = Math.min(L.front.track - L.front.w / 2, L.rear.track - L.rear.w / 2) - 0.05;
  const zc = (L.front.z + L.rear.z) / 2;
  const len = L.front.z - L.rear.z + Math.max(axles[0].R, axles[1].R) * 2;
  ctx.kit.add('matte', rb(inner * 2, 0.04, len, 0.015, 1), WELL, T(0, bottom + 0.03, zc));
}

// ------------------------------------------------------------------------------------------ interior
export type WheelStyle = 'f1' | 'gt' | 'round' | 'classic';

/**
 * Racing bucket seat with its hips at (x, y, z), facing +z: carbon shell with side and head
 * wings, padding and a six-point harness. `back` is how far the back leans (radians).
 */
export function raceSeat(ctx: Ctx, x: number, y: number, z: number, o: { shell?: string; pad?: string; belt?: string; back?: number; w?: number } = {}) {
  const { kit } = ctx;
  const shell = o.shell ?? CARBON;
  const pad = o.pad ?? '#26272c';
  const w = o.w ?? 0.46;
  const S = T(x, y, z);
  // cushion with thigh bolsters
  kit.add('matte', rb(w - 0.04, 0.07, 0.42, 0.03, 1), pad, S.clone().multiply(T(0, -0.1, 0.06)));
  for (const s of [-1, 1]) kit.add('carbon', rb(0.06, 0.13, 0.4, 0.025, 1), shell, S.clone().multiply(T(s * (w / 2 - 0.02), -0.06, 0.05)));
  // back, pivoting at the seat's rear edge
  const B = S.clone().multiply(T(0, -0.12, -0.15, -(o.back ?? 0.26), 0, 0));
  kit.add('carbon', rb(w, 0.74, 0.05, 0.03, 1), shell, B.clone().multiply(T(0, 0.37, -0.03)));
  kit.add('matte', rb(w - 0.12, 0.6, 0.025, 0.02, 1), pad, B.clone().multiply(T(0, 0.36, 0.01)));
  for (const s of [-1, 1]) {
    kit.add('carbon', rb(0.05, 0.42, 0.2, 0.02, 1), shell, B.clone().multiply(T(s * (w / 2 - 0.01), 0.27, 0.07, 0, -s * 0.18, 0)));
    // head restraint wings
    kit.add('carbon', rb(0.05, 0.2, 0.19, 0.02, 1), shell, B.clone().multiply(T(s * 0.15, 0.66, 0.08)));
  }
  if (fine()) {
    const belt = o.belt ?? '#c81e1e';
    for (const s of [-1, 1]) {
      kit.add('matte', rb(0.05, 0.56, 0.008, 0.003, 1), belt, B.clone().multiply(T(s * 0.08, 0.36, 0.03, 0, 0, s * 0.06)));
      kit.add('matte', rb(0.05, 0.008, 0.3, 0.003, 1), belt, S.clone().multiply(T(s * 0.13, -0.05, 0.1, 0, s * 0.5, 0)));
    }
    kit.add('chrome', rb(0.07, 0.05, 0.02, 0.008, 1), null, S.clone().multiply(T(0, -0.03, 0.2)));
  }
}

/**
 * Steering wheel centred at p, its top leaning `tilt` away from the driver, on a column to `to`:
 * f1 = small carbon wheel with grips, screen and shift lights; gt = wider rectangular race wheel;
 * round = suede rally wheel with the top marker; classic = 1960s–80s three-spoke wheel.
 */
export function steeringWheel(ctx: Ctx, style: WheelStyle, p: THREE.Vector3, tilt: number, to: THREE.Vector3 | null) {
  const { kit } = ctx;
  const M = T(p.x, p.y, p.z, tilt, 0, 0);
  const at = (x: number, y: number, z = 0, rx = 0, ry = 0, rz = 0) => M.clone().multiply(T(x, y, z, rx, ry, rz));
  if (style === 'f1' || style === 'gt') {
    const w = style === 'f1' ? 0.27 : 0.32;
    const h = style === 'f1' ? 0.12 : 0.15;
    kit.add('carbon', rb(w, h, 0.035, 0.02, 1), CARBON, at(0, 0));
    for (const s of [-1, 1]) kit.add('matte', rb(0.055, h + 0.05, 0.05, 0.022, 1), '#151518', at(s * (w / 2 + 0.005), -0.01));
    if (style === 'gt') kit.add('matte', rb(w + 0.04, 0.03, 0.04, 0.012, 1), '#151518', at(0, h / 2 + 0.03));
    kit.add('screen', rb(0.09, 0.05, 0.006, 0.004, 1), '#0e1726', at(0, 0.012, -0.02));
    kit.add('screen', rb(0.03, 0.022, 0.004, 0.002, 1), '#9be15d', at(0, 0.014, -0.024));
    if (fine()) {
      const leds = ['#22c55e', '#22c55e', '#22c55e', '#22c55e', '#ef4444', '#ef4444', '#ef4444', '#3b82f6', '#3b82f6'];
      leds.forEach((c, i) => kit.add('screen', rb(0.014, 0.008, 0.004, 0.002, 1), c, at(-0.06 + i * 0.015, h / 2 - 0.012, -0.02)));
      const btn = ['#ef4444', '#facc15', '#f8fafc', '#3b82f6', '#f97316', '#22c55e'];
      btn.forEach((c, i) => {
        const s = i % 2 ? 1 : -1;
        kit.add('matte', cyl(0.009, 0.009, 0.01, 8), c, at(s * (0.065 + (i >> 1) * 0.004), 0.03 - (i >> 1) * 0.026, -0.02, HALF, 0, 0));
      });
      for (const s of [-1, 1]) kit.add('matte', cyl(0.014, 0.014, 0.016, 10), '#3a3c42', at(s * 0.035, -0.04, -0.022, HALF, 0, 0));
      // paddles behind the wheel
      for (const s of [-1, 1]) kit.add('carbon', rb(0.07, 0.03, 0.01, 0.006, 1), CARBON, at(s * 0.09, 0.02, 0.035, 0, 0, s * 0.3));
    }
  } else {
    const R = style === 'round' ? 0.175 : 0.19;
    const rim = style === 'round' ? '#151518' : '#2a1d14';
    kit.add('matte', new THREE.TorusGeometry(R, style === 'round' ? 0.022 : 0.016, 6, segs(22, 12)), rim, at(0, 0));
    if (style === 'round') kit.add('matte', rb(0.025, 0.03, 0.05, 0.008, 1), '#facc15', at(0, R, 0));
    const spokeBin: Bin = style === 'classic' ? 'chrome' : 'matte';
    for (const a of [0, PI, -HALF]) {
      const len = R - 0.04;
      kit.add(spokeBin, rb(0.03, len, 0.012, 0.005, 1), style === 'classic' ? null : '#26272c', at(Math.cos(a) * len * 0.5, Math.sin(a) * len * 0.5, 0.01, 0, 0, a + HALF));
    }
    kit.add('matte', cyl(0.045, 0.05, 0.05, 12), '#1b1c20', at(0, 0, 0.02, HALF, 0, 0));
  }
  if (to) kit.add('matte', rodGeo(p.clone().add(V(0, 0, 0.04)), to, 0.024, 8), '#1b1c20');
}

/**
 * Dashboard across the car at station z: a dark panel with the race display in front of the driver
 * (x = dx) and a lit switch panel in the middle.
 */
export function dashboard(ctx: Ctx, o: { x0: number; x1: number; y: number; z: number; depth?: number; h?: number; dx: number; col?: string; console?: boolean }) {
  const { kit } = ctx;
  const depth = o.depth ?? 0.32;
  const h = o.h ?? 0.14;
  const col = o.col ?? '#1a1b1f';
  kit.add('carbon', rb(o.x1 - o.x0, h, depth, 0.04, 1), col, T((o.x0 + o.x1) / 2, o.y, o.z));
  // display in a hood in front of the driver
  const sz = o.z - depth / 2;
  kit.add('carbon', rb(0.3, 0.13, 0.08, 0.02, 1), col, T(o.dx, o.y + h / 2 + 0.03, sz + 0.06, -0.35, 0, 0));
  kit.add('screen', rb(0.22, 0.09, 0.005, 0.004, 1), '#0c1422', T(o.dx, o.y + h / 2 + 0.03, sz + 0.015, -0.35, 0, 0));
  if (fine()) {
    const bars = ['#22c55e', '#22c55e', '#22c55e', '#facc15', '#facc15', '#ef4444', '#ef4444'];
    bars.forEach((c, i) => kit.add('screen', rb(0.022, 0.012, 0.004, 0.002, 1), c, T(o.dx - 0.075 + i * 0.025, o.y + h / 2 + 0.06, sz + 0.004, -0.35, 0, 0)));
    kit.add('screen', rb(0.05, 0.035, 0.004, 0.002, 1), '#e2e8f0', T(o.dx, o.y + h / 2 + 0.02, sz + 0.008, -0.35, 0, 0));
    if (o.console !== false) {
      // switch panel: rows of lit buttons over the centre tunnel
      const cx = (o.x0 + o.x1) / 2 + (o.dx > 0 ? -0.08 : o.dx < 0 ? 0.08 : 0);
      kit.add('carbon', rb(0.2, 0.16, 0.05, 0.015, 1), col, T(cx, o.y - 0.1, sz - 0.02, 0.5, 0, 0));
      const lit = ['#ef4444', '#22c55e', '#facc15', '#f8fafc', '#3b82f6', '#f97316', '#22c55e', '#ef4444', '#f8fafc'];
      lit.forEach((c, i) => kit.add('screen', rb(0.028, 0.02, 0.006, 0.003, 1), c, T(cx - 0.05 + (i % 3) * 0.05, o.y - 0.06 - Math.floor(i / 3) * 0.04, sz - 0.04 - Math.floor(i / 3) * 0.022, 0.5, 0, 0)));
    }
  }
}

/**
 * Welded roll cage inside a glasshouse: main hoop behind the seats at zB, rails along the roof to the
 * windscreen, A-pillar bars down to the floor, rear stays, a diagonal and door bars.
 */
export function rollCage(ctx: Ctx, cab: Cabin, o: { zB: number; zR: number; floor: number; col: string; r?: number }) {
  const { kit } = ctx;
  const r = o.r ?? 0.022;
  const c = cab.c;
  const n = new THREE.Vector3();
  const inside = (z: number, th: number, inset = 0.05) => {
    const p = cab.point(z, th);
    cab.normal(z, th, n);
    return p.addScaledVector(n, -inset);
  };
  const add = (pts: THREE.Vector3[], rr = r) => kit.add('paint', tube(pts, rr, Math.max(8, pts.length * 4), 7), o.col);
  const sill = (z: number) => cab.sill(z) + 0.05;
  const corner = c.corner;
  // main hoop
  const hoop: THREE.Vector3[] = [];
  const s0 = sill(o.zB);
  for (let i = 0; i <= 10; i++) {
    const th = s0 + ((PI - 2 * s0) * i) / 10;
    hoop.push(inside(o.zB, th));
  }
  const legL = hoop[0].clone().setY(o.floor);
  const legR = hoop[hoop.length - 1].clone().setY(o.floor);
  add([legL, ...hoop, legR]);
  // roof rails and A-pillars, down to the floor in front of the doors
  const zf = cab.zf - 0.12;
  const zw = c.roofFront;
  for (const s of [1, -1]) {
    const th = s > 0 ? corner : PI - corner;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i++) pts.push(inside(o.zB + ((zw - o.zB) * i) / 4, th));
    for (let i = 1; i <= 4; i++) {
      const z = zw + ((zf - zw) * i) / 4;
      const t2 = s > 0 ? corner + (sill(z) - corner) * (i / 4) : PI - corner - (sill(z) - corner) * (i / 4);
      pts.push(inside(z, t2));
    }
    const foot = pts[pts.length - 1].clone().setY(o.floor);
    add([...pts, foot]);
    // door bars: a cross between the hoop leg and the A-pillar foot
    const hb = s > 0 ? hoop[0] : hoop[hoop.length - 1];
    const lo = (p: THREE.Vector3, y: number) => p.clone().setY(y);
    const yLo = o.floor + 0.12;
    add([lo(hb, yLo), lo(pts[pts.length - 1], hb.y - 0.05)]);
    add([lo(hb, hb.y - 0.05), lo(pts[pts.length - 1], yLo)]);
    // rear stay
    const top = s > 0 ? hoop[2] : hoop[hoop.length - 3];
    add([top, V(top.x * 0.85, o.floor + 0.2, o.zR)]);
  }
  // windscreen header bar and the hoop diagonal
  add([inside(zw, corner), inside(zw, PI - corner)]);
  if (fine()) add([hoop[1], legR.clone().setY(o.floor + 0.1)]);
}

/** red fire extinguisher bottle on the floor */
export function extinguisher(ctx: Ctx, x: number, y: number, z: number) {
  ctx.kit.add('paint', cyl(0.05, 0.05, 0.34, 12), '#d1191c', T(x, y, z, HALF, 0, 0));
  ctx.kit.add('chrome', cyl(0.025, 0.03, 0.06, 8), null, T(x, y, z + 0.2, HALF, 0, 0));
}

// ------------------------------------------------------------------------------------------ race parts
/**
 * Rear wing: main plane (and an optional flap) between endplates. mount 'struts' rises from the deck,
 * 'swan' hangs the wing from swan necks on its upper side, 'none' leaves it on the endplates.
 */
export function rearWing(
  ctx: Ctx,
  o: {
    span: number;
    chord: number;
    y: number;
    z: number;
    pitch?: number;
    thick?: number;
    flap?: { chord: number; dy: number; dz: number; pitch: number };
    plate?: { h: number; len: number; dy?: number; dz?: number };
    mount?: 'struts' | 'swan' | 'none';
    strutX?: number;
    deck?: (x: number) => number;
    col: Col;
    plateCol?: Col;
    strutCol?: Col;
    bin?: Bin;
  },
) {
  const { kit } = ctx;
  const bin = o.bin ?? 'paint';
  const pitch = o.pitch ?? 0.12;
  kit.add(bin, aerofoil(o.span, o.chord, o.thick ?? o.chord * 0.12), o.col, T(0, o.y, o.z, pitch, 0, 0));
  if (o.flap) kit.add(bin, aerofoil(o.span, o.flap.chord, o.flap.chord * 0.1), o.col, T(0, o.y + o.flap.dy, o.z + o.flap.dz, o.flap.pitch, 0, 0));
  const pl = o.plate;
  if (pl) for (const s of [-1, 1]) kit.add('paint', rb(0.014, pl.h, pl.len, 0.006, 1), o.plateCol ?? o.col, T((s * o.span) / 2, o.y + (pl.dy ?? 0), o.z + (pl.dz ?? 0)));
  const sx = o.strutX ?? o.span * 0.3;
  const sc = o.strutCol ?? GLOSS;
  if (o.mount === 'struts' && o.deck) {
    for (const s of [-1, 1]) {
      const base = o.deck(s * sx);
      const h = o.y - base;
      kit.add('carbon', rb(0.022, h + 0.02, o.chord * 0.55, 0.008, 1), sc, T(s * sx, base + h / 2, o.z - o.chord * 0.05));
    }
  } else if (o.mount === 'swan' && o.deck) {
    // swan necks: up from the deck ahead of the wing, over its leading edge, down onto its top
    for (const s of [-1, 1]) {
      const base = o.deck(s * sx);
      const top = o.y + o.chord * 0.22;
      const zf = o.z + o.chord * 0.5 + 0.14;
      const pts = [V(s * sx, base - 0.03, zf), V(s * sx, (base + top) / 2, zf - 0.04), V(s * sx, top, o.z + o.chord * 0.3), V(s * sx, top + 0.03, o.z), V(s * sx, o.y + 0.02, o.z - o.chord * 0.25)];
      kit.add('carbon', tube(pts, 0.03, 16, 6), sc, new THREE.Matrix4().makeTranslation(s * sx, 0, 0).multiply(new THREE.Matrix4().makeScale(0.4, 1, 1)).multiply(new THREE.Matrix4().makeTranslation(-s * sx, 0, 0)));
    }
  }
}

/** flat plate (splitter, floor edge) following the body outline at height y, sticking out by `out` */
export function plateUnder(ctx: Ctx, b: Body, o: { y: number; z0: number; z1: number; out: number; front?: number; col?: Col; thick?: number; bin?: Bin }) {
  const pts: [number, number][] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const z = o.z0 + ((o.z1 - o.z0) * i) / n;
    pts.push([Math.max(0.05, b.halfWidth(z, o.y + 0.06)) + o.out, z]);
  }
  const shape = new THREE.Shape();
  shape.moveTo(-pts[0][0], pts[0][1]);
  shape.lineTo(pts[0][0], pts[0][1]);
  for (const [x, z] of pts.slice(1)) shape.lineTo(x, z);
  const zt = o.z1 + (o.front ?? o.out);
  shape.lineTo(pts[n][0] * 0.92, zt);
  shape.lineTo(-pts[n][0] * 0.92, zt);
  for (const [x, z] of [...pts].reverse()) shape.lineTo(-x, z);
  const thick = o.thick ?? 0.025;
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, steps: 1 });
  g.rotateX(HALF);
  g.translate(0, o.y + thick, 0);
  ctx.kit.add(o.bin ?? 'carbon', g, o.col ?? CARBON);
}

/** flat profile (fin, endplate, winglet) drawn in the side view (z, y) and `thick` wide at x */
export function sidePlate(ctx: Ctx, pts: [number, number][], x: number, thick: number, col: Col | null, bin: Bin = 'paint') {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (const [z, y] of pts.slice(1)) shape.lineTo(z, y);
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, steps: 1 });
  g.rotateY(-HALF);
  g.translate(x + thick / 2, 0, 0);
  ctx.kit.add(bin, g, col);
  return g;
}

/** dive planes on the front corners */
export function canards(ctx: Ctx, b: Body, z: number, ys: number[], col: Col = CARBON, len = 0.2, span = 0.14) {
  for (const y of ys) {
    const hw = b.halfWidth(z, y);
    for (const s of [-1, 1]) ctx.kit.add('carbon', rb(span, 0.012, len, 0.005, 1), col, T(s * (hw + span * 0.35), y, z, 0.12, -s * 0.25, s * 0.22));
  }
}

/** dark slots across a surface (fender louvres, bonnet vents) */
export function louvres(ctx: Ctx, s: Surf, z0: number, z1: number, lo: number, hi: number, n: number, col: Col = WELL) {
  for (let i = 0; i < n; i++) {
    const z = z0 + ((z1 - z0) * i) / Math.max(1, n - 1);
    patch2(ctx, s, z - 0.014, z + 0.014, K(lo), K(hi), 0.004, 'matte', col);
  }
}

/** mud flaps behind the wheels (rally) */
export function mudflaps(ctx: Ctx, L: { front: WheelSet; rear: WheelSet }, col: Col, y1 = 0.36) {
  for (const ws of [L.front, L.rear]) {
    for (const s of [-1, 1]) ctx.kit.add('matte', rb(ws.w + 0.06, y1 - 0.05, 0.012, 0.004, 1), col, T(s * ws.track, 0.05 + (y1 - 0.05) / 2, ws.z - ws.r - 0.1, 0.12, 0, 0));
  }
}

/** mirror housing on a stalk (open-wheelers and prototypes); glass faces backwards */
export function mirrorPod(ctx: Ctx, at: THREE.Vector3, from: THREE.Vector3 | null, col: Col, w = 0.17, h = 0.075) {
  for (const s of [-1, 1]) {
    const p = V(s * at.x, at.y, at.z);
    ctx.kit.add('paint', rb(w, h, 0.09, 0.03, 1), col, T(p.x, p.y, p.z, 0, s * 0.1, 0));
    ctx.kit.add('chrome', rb(w - 0.025, h - 0.02, 0.01, 0.01, 1), null, T(p.x, p.y, p.z - 0.048, 0, s * 0.1, 0));
    if (from) ctx.kit.add('carbon', rodGeo(V(s * from.x, from.y, from.z), p, 0.012, 6), CARBON);
  }
}
