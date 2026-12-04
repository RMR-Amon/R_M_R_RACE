import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BodyType, CarDef, Quality } from './types';
import { T, rodGeo, roundBox } from './meshKit';
import { canvasTexture } from './textures';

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
const DETAILS: Record<Quality, number> = { low: 0.6, medium: 0.8, high: 1 };
const segs = (n: number, min = 4) => Math.max(min, Math.round(n * DETAIL));

const PI = Math.PI;
const HALF = PI / 2;
/** piano-black trim */
const GLOSS = '#0b0c0f';
/** wheel wells and the underside */
const WELL = '#08080a';
/** unpainted plastic */
const TRIM = '#1c1d21';
const INTERIOR = '#17181c';

type Col = THREE.ColorRepresentation;
const _c = new THREE.Color();
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

function shade(hex: string, k: number) {
  return '#' + _c.set(hex).multiplyScalar(k).getHexString();
}
function isDark(hex: string) {
  _c.set(hex);
  return _c.r + _c.g + _c.b < 0.12;
}
/** car paint is softened a little: pure white / very bright clearcoat glares in the sun */
function softPaint(hex: string) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l > 0.86) c.setHSL(hsl.h, hsl.s, 0.86);
  return '#' + c.getHexString();
}

// ------------------------------------------------------------------------------------------ parts bin
type Bin = 'paint' | 'matte' | 'glass' | 'chrome' | 'head' | 'tail' | 'glow' | 'caliper' | 'interior' | 'tire' | 'rim';

/** collects baked parts (transform applied, vertex colour) per material and merges them */
class Kit {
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
}

// ------------------------------------------------------------------------------------------ primitives
const rb = (w: number, h: number, d: number, r: number, seg = 1) => roundBox(w, h, d, r, seg);
const cyl = (r0: number, r1: number, h: number, seg = 16, open = false) => new THREE.CylinderGeometry(r0, r1, h, segs(seg, 6), 1, open);
function tube(points: THREE.Vector3[], r: number, seg = 24, radial = 8) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return new THREE.TubeGeometry(curve, segs(seg, 4), r, segs(radial, 5), false);
}
/** helix (coil spring) between two points */
function coil(a: THREE.Vector3, b: THREE.Vector3, radius: number, turns: number, wire: number) {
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
function frameAt(p: THREE.Vector3, n: THREE.Vector3) {
  const z = n.clone().normalize();
  const up = Math.abs(z.y) > 0.95 ? V(0, 0, 1) : V(0, 1, 0);
  const x = new THREE.Vector3().crossVectors(up, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(p);
}
/** thin wing profile, span along x, leading edge towards +z */
function aerofoil(span: number, chord: number, thick: number) {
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
interface Sec {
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
}

/** point on the right (+x) half: th from -π/2 (bottom) through 0 (widest) to π/2 (top) */
function prof(s: Sec, th: number): [number, number] {
  const c = Math.max(0, Math.cos(th));
  const sn = Math.sin(th);
  if (sn >= 0) {
    const e = 2 / s.nt;
    const py = sn ** e;
    return [c ** e * (s.w + (s.wt - s.w) * py * py), s.ym + py * (s.yt - s.ym)];
  }
  const e = 2 / s.nb;
  const py = (-sn) ** e;
  return [c ** e * (s.w + (s.wb - s.w) * py * py), s.ym - py * (s.ym - s.yb)];
}
/** angle of the right half at height y */
function thAtY(s: Sec, y: number) {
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
function thAtX(s: Sec, x: number) {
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
function ringXY(s: Sec, th: number): [number, number] {
  let t = th;
  if (t < -HALF) t += 2 * PI;
  if (t > 1.5 * PI) t -= 2 * PI;
  if (t <= HALF) return prof(s, t);
  const p = prof(s, PI - t);
  return [-p[0], p[1]];
}
/** angles from th0 to the top, spaced half by angle and half by arc length (even mesh, round corners) */
function arcParams(s: Sec, th0: number, n: number) {
  const M = 40;
  const ts: number[] = [];
  const cum: number[] = [0];
  let prev = prof(s, th0);
  for (let i = 0; i <= M; i++) {
    const th = th0 + (HALF - th0) * (i / M);
    ts.push(th);
    if (i > 0) {
      const p = prof(s, th);
      cum.push(cum[i - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1]));
      prev = p;
    }
  }
  const L = cum[M] || 1;
  const f = (j: number) => 0.5 * (j / M) + 0.5 * (cum[j] / L);
  const out: number[] = [];
  let j = 0;
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    while (j < M - 1 && f(j + 1) < u) j++;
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
function monotone(xs: number[], ys: number[]) {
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
class Spline {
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

type AFn = (z: number) => number;
const K = (v: number): AFn => () => v;
const _p = [0, 1, 2, 3].map(() => new THREE.Vector3());
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** a surface made of sections along z, addressed by (z, angle) */
abstract class Surf {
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

interface Axle {
  z: number;
  y: number;
  R: number;
}

/** rounded end caps: [scale of the ring, distance beyond the last section] */
const CAP: [number, number][] = [
  [0.92, 0.014],
  [0.72, 0.027],
  [0.38, 0.036],
];
const CAP_END = 0.04;
function capOffset(r: number) {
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
class EndMap {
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
class Body extends Surf {
  private sp: Spline;
  private maps: (EndMap | null)[] = [null, null];
  constructor(
    keys: number[][],
    readonly axles: Axle[] = [],
  ) {
    super();
    this.sp = new Spline(keys);
  }
  get z0() {
    return this.sp.z0;
  }
  get z1() {
    return this.sp.z1;
  }
  protected compute(z: number): Sec {
    const v = this.sp.at(z);
    return { yb: v[0], ym: v[1], yt: v[2], w: v[3], wt: v[4], wb: v[5], nt: v[6], nb: v[7] };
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
    const nu = segs(16, 9);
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
      const out: Vx[] = [{ x: 0, y: yF, nx: 0, ny: -1, nz: 0, well }];
      for (let i = 1; i < nf; i++) out.push({ x: xc * (1 - (1 - i / nf) ** 2), y: yF, nx: 0, ny: -1, nz: 0, well });
      for (let i = 0; i <= nu; i++) {
        const [x, y] = prof(s, ths[i]);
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
interface CabinSpec {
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
}

class Cabin extends Surf {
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
    return { yb: ym - 0.4, ym, yt: Math.max(v[0], ym + 0.004), w: v[1], wt: v[2], wb: v[1], nt: v[3], nb: 2 };
  }
  /** angle where the side glass starts */
  sill(z: number) {
    const s = this.sec(z);
    return Math.min(this.c.corner - this.c.frame, Math.max(0, thAtY(s, s.ym + this.c.sill)));
  }
}

// ------------------------------------------------------------------------------------------ wheels
type RimStyle = 'split5' | 'mesh10' | 'dish5' | 'hubcap' | 'beadlock' | 'aero' | 'race' | 'kart';
interface WheelLook {
  rim: RimStyle;
  color: string;
  lip?: string;
  cap?: string;
  tire?: 'road' | 'slick' | 'offroad';
  /** coloured ring on the tyre wall (white walls, compound stripe) */
  band?: string;
}

const wheelCache = new Map<string, { tire: THREE.BufferGeometry; rim: THREE.BufferGeometry }>();

/** wheel with its face towards +x (left side); right wheels are mirrored */
function wheelGeometry(r: number, w: number, look: WheelLook) {
  const key = `${r}|${w}|${look.rim}|${look.color}|${look.lip}|${look.cap}|${look.tire}|${look.band}|${DETAIL}`;
  const hit = wheelCache.get(key);
  if (hit) return hit;
  const kit = new Kit();
  const hw = w / 2;
  const bead = r * 0.69;
  const tire = look.tire ?? 'road';
  // ---- tyre: lathe profile from the inner bead over the tread to the outer bead
  const pts: [number, number][] = [
    [bead, -hw * 0.86],
    [r * 0.8, -hw],
    [r * 0.92, -hw * 0.98],
    [r * 0.975, -hw * 0.88],
  ];
  const edge = 0.76;
  pts.push([r, -hw * edge]);
  if (tire === 'road') {
    for (const g of [-0.3, 0.3]) pts.push([r, hw * (g - 0.07)], [r * 0.983, hw * (g - 0.04)], [r * 0.983, hw * (g + 0.04)], [r, hw * (g + 0.07)]);
  } else pts.push([r * 1.002, 0]);
  pts.push([r, hw * edge], [r * 0.975, hw * 0.88], [r * 0.92, hw * 0.98], [r * 0.8, hw], [bead, hw * 0.86]);
  kit.add('tire', new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), segs(30, 14)), '#1d1d21', T(0, 0, 0, 0, 0, -HALF));
  if (look.band) kit.add('tire', new THREE.TorusGeometry(r * 0.835, r * 0.035, 4, segs(32, 12)), look.band, T(hw * 0.97, 0, 0, 0, HALF, 0, 1, 1, 0.3));
  if (tire === 'offroad') {
    const n = Math.round((2 * PI * r) / 0.115);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * PI * 2;
      const st = k % 2 ? 0.12 : -0.12;
      for (const ax of [-0.32, 0.32]) kit.add('tire', new THREE.BoxGeometry(hw * 0.5, 0.045, 0.075), '#222226', new THREE.Matrix4().makeRotationX(a).multiply(T(hw * (ax + st), r + 0.012, 0)));
      if (k % 2 === 0) for (const s of [-1, 1]) kit.add('tire', new THREE.BoxGeometry(hw * 0.16, 0.04, 0.09), '#222226', new THREE.Matrix4().makeRotationX(a + PI / n).multiply(T(s * hw * 0.9, r - 0.03, 0)));
    }
  }
  // ---- rim, face plane at xf
  const xf = hw * 0.5;
  const col = look.color;
  const lip = look.lip ?? col;
  const ax = (x: number) => T(x, 0, 0, 0, 0, -HALF);
  const spoke = (a: number, r0: number, r1: number, wid: number, th: number, c: string, x = xf - 0.01, tilt = 0.12) =>
    kit.add('rim', new THREE.BoxGeometry(th, r1 - r0, wid), c, new THREE.Matrix4().makeRotationX(a).multiply(T(x, (r0 + r1) / 2, 0, 0, 0, -tilt)));
  kit.add('rim', cyl(bead * 0.97, bead * 0.97, w * 0.84, 26, true), shade(col, 0.45), ax(-hw * 0.05));
  kit.add('rim', cyl(r * 0.5, r * 0.5, 0.026, 24), '#7d8087', ax(xf - 0.11));
  kit.add('rim', cyl(r * 0.24, r * 0.24, 0.06, 14), '#3d3f45', ax(xf - 0.08));
  kit.add('rim', new THREE.RingGeometry(bead * 0.84, bead * 0.975, segs(32, 12), 1), lip, T(xf, 0, 0, 0, HALF, 0));
  kit.add('rim', new THREE.TorusGeometry(bead * 0.965, Math.max(0.008, r * 0.035), 4, segs(28, 12)), lip, T(xf, 0, 0, 0, HALF, 0));
  const hub = (rad: number, c: string, emblem = look.cap ?? '#c9ccd2') => {
    kit.add('rim', cyl(rad, rad * 1.12, 0.06, 16), c, ax(xf + 0.004));
    kit.add('rim', cyl(rad * 0.55, rad * 0.55, 0.012, 14), emblem, ax(xf + 0.036));
  };
  const nuts = (n: number, rad: number) => {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * PI * 2;
      kit.add('rim', cyl(0.014, 0.014, 0.03, 6), '#c9ccd2', new THREE.Matrix4().makeRotationX(a).multiply(T(xf + 0.02, rad, 0, 0, 0, -HALF)));
    }
  };
  const r0 = r * 0.15;
  const r1 = bead * 0.9;
  switch (look.rim) {
    case 'split5':
      for (let k = 0; k < 5; k++) for (const o of [-0.09, 0.09]) spoke((k / 5) * PI * 2 + o, r0, r1, r * 0.06, 0.032, col);
      hub(r * 0.15, col);
      nuts(5, r * 0.22);
      break;
    case 'mesh10':
      for (let k = 0; k < 10; k++) spoke((k / 10) * PI * 2, r0, r1, r * 0.045, 0.026, col);
      for (let k = 0; k < 10; k++) spoke((k / 10) * PI * 2 + PI / 10, r * 0.38, r1, r * 0.035, 0.022, col, xf - 0.005, 0.05);
      kit.add('rim', new THREE.TorusGeometry(r * 0.38, 0.012, 5, segs(24, 10)), col, T(xf - 0.01, 0, 0, 0, HALF, 0));
      hub(r * 0.14, col);
      break;
    case 'dish5':
      kit.add('rim', new THREE.RingGeometry(bead * 0.62, bead * 0.86, segs(32, 12), 1), lip, T(xf - 0.002, 0, 0, 0, HALF, 0));
      for (let k = 0; k < 5; k++) spoke((k / 5) * PI * 2, r0, bead * 0.64, r * 0.15, 0.04, col, xf - 0.05, 0.2);
      hub(r * 0.16, col);
      nuts(5, r * 0.25);
      break;
    case 'hubcap': {
      kit.add('rim', cyl(bead * 0.95, bead * 0.95, 0.02, 28), col, ax(xf - 0.012));
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * PI * 2;
        kit.add('rim', cyl(r * 0.06, r * 0.06, 0.012, 10), '#141417', new THREE.Matrix4().makeRotationX(a).multiply(T(xf - 0.001, bead * 0.66, 0, 0, 0, -HALF)));
      }
      const dome = new THREE.SphereGeometry(r * 0.42, segs(18, 10), segs(8, 5), 0, PI * 2, 0, 0.95);
      kit.add('rim', dome, lip, T(xf - r * 0.3, 0, 0, 0, 0, -HALF, 1, 0.55, 1));
      kit.add('rim', cyl(r * 0.1, r * 0.1, 0.01, 12), look.cap ?? col, ax(xf + r * 0.06));
      break;
    }
    case 'beadlock':
      for (let k = 0; k < 6; k++) spoke((k / 6) * PI * 2, r0, r1, r * 0.12, 0.05, col, xf - 0.015, 0.18);
      kit.add('rim', new THREE.TorusGeometry(bead * 0.88, 0.022, 6, segs(30, 12)), lip, T(xf + 0.01, 0, 0, 0, HALF, 0));
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * PI * 2;
        kit.add('rim', cyl(0.011, 0.011, 0.03, 6), '#d7d9dd', new THREE.Matrix4().makeRotationX(a).multiply(T(xf + 0.025, bead * 0.88, 0, 0, 0, -HALF)));
      }
      hub(r * 0.17, col);
      break;
    case 'aero':
      kit.add('rim', cyl(bead * 0.95, bead * 0.95, 0.03, 30), col, ax(xf - 0.01));
      for (let k = 0; k < 5; k++) spoke((k / 5) * PI * 2, r * 0.2, bead * 0.88, r * 0.05, 0.02, lip, xf + 0.008, 0);
      kit.add('rim', new THREE.TorusGeometry(bead * 0.78, 0.01, 5, segs(32, 12)), look.cap ?? lip, T(xf + 0.006, 0, 0, 0, HALF, 0));
      hub(r * 0.16, col);
      break;
    case 'race':
      kit.add('rim', cyl(bead * 0.95, bead * 0.95, 0.02, 28), col, ax(xf - 0.015));
      for (let k = 0; k < 12; k++) spoke((k / 12) * PI * 2, r * 0.18, r1, r * 0.035, 0.02, shade(col, 1.6), xf - 0.004, 0.06);
      hub(r * 0.17, look.cap ?? '#e11d2e', look.cap ?? '#e11d2e');
      break;
    case 'kart':
      for (let k = 0; k < 6; k++) spoke((k / 6) * PI * 2, r0, r1, r * 0.1, 0.03, col, xf - 0.01, 0.1);
      hub(r * 0.2, col);
      break;
  }
  const g = { tire: kit.geometry('tire')!, rim: kit.geometry('rim')! };
  wheelCache.set(key, g);
  return g;
}

// ------------------------------------------------------------------------------------------ decals
/** race-number roundel decal for the doors */
function numberTexture(num: number, accent: string) {
  return canvasTexture(`roundel-${num}-${accent}`, 128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#ececec';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = accent;
    ctx.stroke();
    ctx.fillStyle = '#16171b';
    ctx.font = '900 64px "Russo One", Nunito, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), w / 2, h / 2 + 4);
  }, { repeat: false });
}

function raceNumber(id: string) {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return 2 + (h % 97);
}

// ------------------------------------------------------------------------------------------ builders
interface WheelSet {
  z: number;
  r: number;
  w: number;
  /** half track */
  track: number;
}

interface Layout {
  length: number;
  width: number;
  front: WheelSet;
  rear: WheelSet;
  wheel: WheelLook;
  seat: [number, number, number, number];
  /** calipers visible behind the spokes */
  calipers?: boolean;
}

interface Ctx {
  def: CarDef;
  kit: Kit;
  paint: string;
  accent: string;
  /** accent, but never so dark it disappears on dark paint */
  trim: string;
  glow: string | null;
  exhausts: THREE.Vector3[];
  decals: THREE.BufferGeometry[];
}

/** per-car flavour on top of the body type */
interface Variant {
  wing?: 'wing' | 'lip' | 'none';
  hood?: 'scoop' | 'blower' | 'vents' | 'none';
  wheel?: Partial<WheelLook>;
  stripes?: boolean;
  rack?: boolean;
}
const VARIANTS: Record<string, Variant> = {
  ember: { wing: 'wing', wheel: { rim: 'split5', color: '#2c2e34', lip: '#c9ccd2' } },
  glacier: { wing: 'lip', wheel: { rim: 'mesh10', color: '#e2e6ec' } },
  golden: { wing: 'wing', wheel: { rim: 'mesh10', color: '#d6a531', lip: '#f3d27a' } },
  viper: { wing: 'lip', hood: 'scoop', stripes: true, wheel: { rim: 'dish5', color: '#1f2025', lip: '#dfe2e7' } },
  inferno: { wing: 'wing', hood: 'blower', stripes: true, wheel: { rim: 'dish5', color: '#c9ccd2', lip: '#eceef2' } },
  neon: { wheel: { rim: 'aero', color: '#1b1c22', lip: '#2a2c33' } },
  shadow: { wheel: { rim: 'aero', color: '#16171b', lip: '#30323a' } },
  urban: { wheel: { rim: 'hubcap', color: '#d9dbe0', band: '#ece8dc' } },
  sugar: { rack: true, wheel: { rim: 'hubcap', color: '#fff1f2', band: '#ece8dc' } },
};

type Field = (x: number, y: number, z: number) => number;

/**
 * Splits a vertex-coloured skin into the paint and the part where field(x, y, z) < 0 (two-tone
 * paint, cladding). Triangles crossing the zero line are cut along it, so the edge is crisp instead
 * of a gradient. Vertices that are not `paint` (wells, cabin floor) keep their colour.
 */
function toneSplit(geo: THREE.BufferGeometry, field: Field, tone: Col, paint: Col): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const src = geo.index ? geo.toNonIndexed() : geo;
  const P = src.attributes.position.array;
  const N = src.attributes.normal.array;
  const C = src.attributes.color.array;
  const tc = new THREE.Color(tone);
  const pc = new THREE.Color(paint);
  const out = [
    { pos: [] as number[], nrm: [] as number[], col: [] as number[] },
    { pos: [] as number[], nrm: [] as number[], col: [] as number[] },
  ];
  /** x y z nx ny nz r g b */
  type Vx = number[];
  const vx = (i: number): Vx => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2], C[i * 3], C[i * 3 + 1], C[i * 3 + 2]];
  const isPaint = (v: Vx) => Math.abs(v[6] - pc.r) + Math.abs(v[7] - pc.g) + Math.abs(v[8] - pc.b) < 2e-3;
  const lerp = (a: Vx, b: Vx, t: number): Vx => a.map((v, k) => v + (b[k] - v) * t);
  const tri = (part: number, vs: Vx[], c: THREE.Color | null) => {
    const o = out[part];
    for (const v of vs) {
      o.pos.push(v[0], v[1], v[2]);
      _a.set(v[3], v[4], v[5]).normalize();
      o.nrm.push(_a.x, _a.y, _a.z);
      if (c) o.col.push(c.r, c.g, c.b);
      else o.col.push(v[6], v[7], v[8]);
    }
  };
  for (let t = 0; t < P.length / 9; t++) {
    const vs = [vx(t * 3), vx(t * 3 + 1), vx(t * 3 + 2)];
    const fs = vs.map((v) => field(v[0], v[1], v[2]));
    const neg = fs.map((f) => f < 0);
    const cnt = neg.filter(Boolean).length;
    if (!vs.every(isPaint)) {
      // a wheel-well or floor edge: tone the paint vertices, keep the rest
      const toned = cnt > 0 && vs.some((v, k) => isPaint(v) && neg[k]);
      tri(
        toned ? 1 : 0,
        vs.map((v, k) => (isPaint(v) && neg[k] ? [...v.slice(0, 6), tc.r, tc.g, tc.b] : v)),
        null,
      );
      continue;
    }
    if (cnt === 0 || cnt === 3) {
      tri(cnt ? 1 : 0, vs, cnt ? tc : pc);
      continue;
    }
    // the vertex alone on its side first (winding kept), then cut both edges leaving it
    const k = neg.findIndex((s) => (cnt === 1 ? s : !s));
    const a = vs[k];
    const b = vs[(k + 1) % 3];
    const c = vs[(k + 2) % 3];
    const fa = fs[k];
    const ab = lerp(a, b, fa / (fa - fs[(k + 1) % 3]));
    const ac = lerp(a, c, fa / (fa - fs[(k + 2) % 3]));
    const aTone = fa < 0;
    tri(aTone ? 1 : 0, [a, ab, ac], aTone ? tc : pc);
    tri(aTone ? 0 : 1, [ab, b, c, ab, c, ac], aTone ? pc : tc);
  }
  if (src !== geo) src.dispose();
  geo.dispose();
  return out.map((o) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(o.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(o.col, 3));
    return g;
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
}

function patch2(ctx: Ctx, s: Surf, z0: number, z1: number, lo: AFn, hi: AFn, off: number, bin: Bin, col: Col | null) {
  ctx.kit.add(bin, s.patch(z0, z1, lo, hi, off), col);
  ctx.kit.add(
    bin,
    s.patch(z0, z1, (z) => PI - hi(z), (z) => PI - lo(z), off),
    col,
  );
}

/** decal plane where a ray from `origin` along `dir` meets the geometry */
function decalOn(ctx: Ctx, geo: THREE.BufferGeometry, origin: THREE.Vector3, dir: THREE.Vector3, size: number, m?: THREE.Matrix4) {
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

function exhaustTips(ctx: Ctx, b: Body, xs: number[], y: number, r: number, len = 0.14) {
  for (const x of xs) {
    const z = b.end(x, y, false) - 0.01;
    ctx.kit.add('chrome', cyl(r, r * 1.05, len, 16, true), null, T(x, y, z + len * 0.25, HALF, 0, 0));
    ctx.kit.add('matte', new THREE.CircleGeometry(r * 0.92, 14), WELL, T(x, y, z - len * 0.05, 0, PI, 0));
    ctx.kit.add('chrome', new THREE.TorusGeometry(r, r * 0.14, 6, 18), null, T(x, y, z - len * 0.25));
    ctx.exhausts.push(V(x, y, z - len * 0.25 - 0.12));
  }
}

function plate(ctx: Ctx, b: Body, y: number, front: boolean) {
  ctx.kit.add('matte', b.ribbon(-0.27, 0.27, y - 0.075, y + 0.075, front, 0.005, 8, 1), TRIM);
  ctx.kit.add('matte', b.ribbon(-0.25, 0.25, y - 0.06, y + 0.06, front, 0.009, 8, 1), '#d6d6cf');
}

/** lamp following the body surface: dark housing + glowing lens */
function lamp(ctx: Ctx, s: Surf, z0: number, z1: number, lo: AFn, hi: AFn, lens: Bin, inset = 0.035, lensCol: Col | null = null) {
  patch2(ctx, s, z0, z1, lo, hi, 0.004, 'paint', GLOSS);
  const dz = (z1 - z0) * 0.07;
  patch2(ctx, s, z0 + dz, z1 - dz, (z) => lo(z) + inset, (z) => hi(z) - inset, 0.008, lens, lensCol);
}

function roundLamp(ctx: Ctx, b: Body, x: number, y: number, r: number, front: boolean, bin: Bin = 'head', bezel: Bin = 'chrome') {
  const m = b.endFrame(x, y, front, 0.005);
  ctx.kit.add(bezel, new THREE.TorusGeometry(r, r * 0.16, 6, 20), bezel === 'chrome' ? null : GLOSS, m);
  ctx.kit.add('paint', cyl(r * 0.98, r * 0.98, 0.03, 20), GLOSS, m.clone().multiply(T(0, 0, -0.01, HALF, 0, 0)));
  ctx.kit.add(bin, new THREE.SphereGeometry(r * 0.88, 16, 8, 0, PI * 2, 0, 1.1), null, m.clone().multiply(T(0, 0, -r * 0.45, HALF, 0, 0, 1, 0.45, 1)));
}

function wing(ctx: Ctx, b: Body, span: number, chord: number, h: number, z: number, strutX: number, col: string) {
  const deck = b.topY(z, strutX);
  const y = deck + h;
  ctx.kit.add('paint', aerofoil(span, chord, chord * 0.13), col, T(0, y, z, 0.1, 0, 0));
  for (const s of [-1, 1]) {
    ctx.kit.add('paint', rb(0.03, 0.2, chord + 0.1, 0.012), col, T((s * span) / 2, y - 0.02, z - 0.01));
    ctx.kit.add('paint', rb(0.035, h + 0.05, 0.13, 0.014), GLOSS, T(s * strutX, deck + h / 2 - 0.01, z - 0.03, 0.12, 0, 0));
  }
}

function lipSpoiler(ctx: Ctx, b: Body, col: string, width: number) {
  const z = b.z0 + 0.12;
  ctx.kit.add('paint', aerofoil(width, 0.26, 0.032), col, T(0, b.topY(z, 0) + 0.02, z, -0.32, 0, 0));
}

function mirrors(ctx: Ctx, cab: Cabin, z: number, col: string, big = 1) {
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
function wells(ctx: Ctx, L: Layout, axles: Axle[], bottom: number) {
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

/** dashboard, seats and the steering wheel, seen through the glass */
function cockpit(ctx: Ctx, b: Body, cab: Cabin, seat: [number, number, number, number], wheelY = 0.46) {
  const [sx, sy, sz, ds] = seat;
  // dashboard under the windscreen
  let zd = cab.zf;
  while (zd > cab.zb && cab.sec(zd).yt - b.topY(zd, 0) < 0.3) zd -= 0.01;
  zd -= 0.08;
  const wd = cab.sec(zd).w - 0.08;
  const yd = b.topY(zd, wd * 0.6);
  ctx.kit.add('matte', rb(wd * 2, 0.16, 0.36, 0.06), INTERIOR, T(0, yd + 0.03, zd));
  const seatCol = isDark(ctx.accent) ? '#2a2b31' : shade(ctx.accent, 0.55);
  for (const s of [-1, 1]) {
    ctx.kit.add('matte', rb(0.46, 0.66, 0.13, 0.06), INTERIOR, T(s * sx, sy + 0.3 * ds, sz - 0.3 * ds, -0.22, 0, 0));
    ctx.kit.add('matte', rb(0.2, 0.5, 0.135, 0.04, 1), seatCol, T(s * sx, sy + 0.3 * ds, sz - 0.3 * ds + 0.004, -0.22, 0, 0));
    ctx.kit.add('matte', rb(0.26, 0.17, 0.11, 0.05), INTERIOR, T(s * sx, sy + 0.72 * ds, sz - 0.4 * ds, -0.12, 0, 0));
  }
  const wz = sz + 0.42 * ds;
  const wy = sy + wheelY * ds;
  ctx.kit.add('matte', new THREE.TorusGeometry(0.15 * ds, 0.022, 6, 18), '#101114', T(sx, wy, wz, -0.35, 0, 0));
  ctx.kit.add('matte', rodGeo(V(sx, wy - 0.03, wz + 0.02), V(sx, yd + 0.05, zd - 0.1), 0.028, 6), '#101114');
}

// ---------------------------------------------------------------- closed cars (body + glasshouse)
interface ClosedSpec {
  length: number;
  width: number;
  front: WheelSet;
  rear: WheelSet;
  /** arch radius = tyre radius + gap; arch centre = axle height + lift */
  gap: number;
  lift: number;
  /** z, yb, ym, yt, w, wt, wb, nt, nb */
  body: number[][];
  cabin: CabinSpec;
  seat: [number, number, number, number];
  wheel: WheelLook;
  /** door handle line / race number height */
  doorY: number;
  /** second paint zone where the field is negative (two-tone paint, cladding) */
  tone?: (ctx: Ctx) => { f: Field; col: Col; matte?: boolean };
  details: (ctx: Ctx, b: Body, c: Cabin, s: ClosedSpec, v: Variant) => void;
}

function closedCar(ctx: Ctx, spec: ClosedSpec, v: Variant): Layout {
  const { kit } = ctx;
  const axles: Axle[] = [spec.front, spec.rear].map((a) => ({ z: a.z, y: a.r + spec.lift, R: a.r + spec.gap }));
  const b = new Body(spec.body, axles);
  const cab = new Cabin(spec.cabin, b);
  const c = spec.cabin;
  // where the glasshouse is open (tall enough), the body top inside it is the dark cabin floor
  let zo0 = cab.zf;
  let zo1 = cab.zb;
  for (let z = cab.zb; z <= cab.zf; z += 0.02) {
    if (cab.sec(z).yt - b.topY(z, 0) > 0.16) {
      zo0 = Math.min(zo0, z);
      zo1 = Math.max(zo1, z);
    }
  }
  const geo = b.geometry((x, _y, z, ny, well) => {
    if (well || ny < -0.62) return WELL;
    if (z > zo0 + 0.06 && z < zo1 - 0.06 && ny > 0.45 && Math.abs(x) < cab.sec(z).w - 0.02) return INTERIOR;
    return ctx.paint;
  });
  // race number on both doors
  const zd = (c.side[0] + c.side[1]) / 2 + (spec.front.z + spec.rear.z) * 0.08;
  for (const s of [-1, 1]) decalOn(ctx, geo, V(s * 4, spec.doorY, zd), V(-s, 0, 0), Math.min(0.56, (b.topY(zd, b.sec(zd).w * 0.8) - spec.doorY) * 2.2));
  if (spec.tone) {
    const t = spec.tone(ctx);
    const [main, toned] = toneSplit(geo, t.f, t.col, ctx.paint);
    kit.add('paint', main, null);
    if (toned.attributes.position.count) kit.add(t.matte ? 'matte' : 'paint', toned, null);
  } else kit.add('paint', geo, null);

  // ---- glasshouse
  const frameBin: Bin = c.frameColor === 'chrome' ? 'chrome' : 'paint';
  const frameCol = c.frameColor === 'dark' ? GLOSS : c.frameColor === 'chrome' ? null : ctx.paint;
  const top = c.corner - c.frame;
  const sill = (z: number) => cab.sill(z);
  patch2(ctx, cab, cab.zb, cab.zf, K(0), sill, 0, 'paint', ctx.paint);
  patch2(ctx, cab, cab.zb, cab.zf, K(top), K(c.corner + c.frame), 0, frameBin, frameCol);
  const posts = [...c.posts].sort((p, q) => p[0] - q[0]);
  let z0 = c.side[0];
  for (const [pz, pw] of posts) {
    patch2(ctx, cab, z0, pz - pw, sill, K(top), 0, 'glass', null);
    patch2(ctx, cab, pz - pw, pz + pw, sill, K(top), 0, frameBin, frameCol);
    z0 = pz + pw;
  }
  patch2(ctx, cab, z0, c.side[1], sill, K(top), 0, 'glass', null);
  if (c.side[0] > cab.zb) patch2(ctx, cab, cab.zb, c.side[0], sill, K(top), 0, 'paint', ctx.paint);
  if (c.side[1] < cab.zf) patch2(ctx, cab, c.side[1], cab.zf, sill, K(top), 0, 'paint', ctx.paint);
  const lo = K(c.corner + c.frame);
  const hi = K(PI - c.corner - c.frame);
  kit.add('glass', cab.patch(c.roofFront, cab.zf, lo, hi), null);
  const roofCol = c.roof === 'accent' ? ctx.accent : c.roof === 'dark' ? GLOSS : ctx.paint;
  kit.add(c.roof === 'glass' ? 'glass' : 'paint', cab.patch(c.roofRear, c.roofFront, lo, hi), c.roof === 'glass' ? null : roofCol);
  const gr = c.glassRear ?? cab.zb;
  kit.add('glass', cab.patch(gr, c.roofRear, lo, hi), null);
  if (gr > cab.zb) kit.add('paint', cab.patch(cab.zb, gr, lo, hi), c.deck === 'dark' ? GLOSS : ctx.paint);
  // inside of the glasshouse
  kit.add('interior', cab.patch(cab.zb + 0.02, cab.zf - 0.02, K(0.02), K(PI - 0.02), -0.016, 0.2, 0.32), null);

  const L: Layout = { length: spec.length, width: spec.width, front: spec.front, rear: spec.rear, wheel: spec.wheel, seat: spec.seat, calipers: true };
  let bottom = Infinity;
  for (let z = b.z0; z <= b.z1; z += 0.1) bottom = Math.min(bottom, b.sec(z).yb);
  wells(ctx, L, axles, bottom);
  cockpit(ctx, b, cab, spec.seat);
  spec.details(ctx, b, cab, spec, v);
  if (ctx.glow) {
    // neon sill strips
    const zA = spec.rear.z + axles[1].R + 0.05;
    const zB = spec.front.z - axles[0].R - 0.05;
    patch2(ctx, b, zA, zB, K(-0.6), K(-0.54), 0.008, 'glow', null);
  }
  return L;
}

// ---------------------------------------------------------------- shared detail sets
function skirts(ctx: Ctx, b: Body, s: ClosedSpec, col: string, lo = -0.95, hi = -0.62) {
  const zA = s.rear.z + s.rear.r + s.gap + 0.02;
  const zB = s.front.z - s.front.r - s.gap - 0.02;
  patch2(ctx, b, zA, zB, K(lo), K(hi), 0.006, 'paint', col);
}

function diffuser(ctx: Ctx, b: Body, w: number, y0: number, h: number, fins: number) {
  ctx.kit.add('matte', b.ribbon(-w, w, y0, y0 + h, false, 0.004, 16, 2), TRIM);
  for (let i = 0; i < fins; i++) {
    const x = -w * 0.7 + (1.4 * w * i) / Math.max(1, fins - 1);
    const z = b.end(x, y0 + h * 0.5, false);
    ctx.kit.add('matte', rb(0.016, h * 0.72, 0.11, 0.006), GLOSS, T(x, y0 + h * 0.38, z + 0.015));
  }
}

function doorHandles(ctx: Ctx, b: Body, z: number, y: number) {
  for (const s of [-1, 1]) {
    const x = b.halfWidth(z, y);
    ctx.kit.add('chrome', rb(0.025, 0.03, 0.16, 0.012, 1), null, T(s * (x + 0.006), y, z));
  }
}

const SPECS: Partial<Record<BodyType, ClosedSpec>> = {
  // mid-engined coupe: short nose, cab forward, wide rear haunches
  sport: {
    length: 4.5,
    width: 2.08,
    front: { z: 1.4, r: 0.34, w: 0.29, track: 0.84 },
    rear: { z: -1.32, r: 0.36, w: 0.35, track: 0.85 },
    gap: 0.06,
    lift: 0.02,
    body: [
      [-2.26, 0.38, 0.66, 0.9, 0.9, 0.7, 0.8, 3.0, 2.4],
      [-2.12, 0.31, 0.68, 0.97, 1.0, 0.76, 0.88, 3.4, 2.8],
      [-1.32, 0.28, 0.7, 1.0, 1.06, 0.78, 0.9, 3.8, 3.0],
      [-0.5, 0.27, 0.64, 0.95, 0.99, 0.74, 0.88, 3.6, 3.0],
      [0.5, 0.27, 0.64, 0.9, 1.0, 0.76, 0.88, 3.6, 3.0],
      [1.4, 0.28, 0.66, 0.9, 1.02, 0.76, 0.88, 3.8, 3.0],
      [1.92, 0.29, 0.54, 0.7, 0.97, 0.72, 0.86, 3.2, 2.8],
      [2.24, 0.31, 0.45, 0.56, 0.86, 0.64, 0.78, 2.8, 2.6],
    ],
    cabin: {
      keys: [
        [-2.05, 0.92, 0.66, 0.44, 2.6],
        [-1.75, 1.0, 0.74, 0.5, 2.6],
        [-1.15, 1.15, 0.8, 0.56, 2.6],
        [-0.5, 1.25, 0.82, 0.6, 2.6],
        [0.15, 1.22, 0.82, 0.6, 2.6],
        [0.62, 1.02, 0.82, 0.58, 2.6],
        [1.05, 0.86, 0.8, 0.56, 2.6],
      ],
      roofFront: 0.1,
      roofRear: -0.85,
      glassRear: -1.5,
      side: [-1.2, 0.98],
      posts: [[-0.8, 0.035]],
      corner: 0.85,
      frame: 0.09,
      sill: 0.05,
      frameColor: 'dark',
      roof: 'paint',
    },
    seat: [0.37, 0.33, -0.3, 0.86],
    wheel: { rim: 'split5', color: '#2c2e34', lip: '#c9ccd2' },
    doorY: 0.6,
    details: (ctx, b, c, s, v) => {
      const { kit } = ctx;
      lamp(ctx, b, 1.78, 2.19, K(0.22), K(0.47), 'head', 0.065);
      // louvres on the engine cover
      const top = c.c.corner + c.c.frame + 0.1;
      for (let i = 0; i < 5; i++) kit.add('paint', c.patch(-1.94 + i * 0.075, -1.91 + i * 0.075, K(top), K(PI - top), 0.004), GLOSS);
      kit.add('matte', b.ribbon(-0.62, 0.62, 0.34, 0.45, true, 0.004, 16, 2), WELL);
      kit.add('paint', b.ribbon(-0.82, 0.82, 0.3, 0.335, true, 0.03, 16, 1), GLOSS);
      patch2(ctx, b, 1.5, 1.78, K(1.02), K(1.24), 0.003, 'paint', GLOSS);
      const zi = s.rear.z + s.rear.r + s.gap + 0.06;
      patch2(ctx, b, zi, zi + 0.42, K(-0.1), K(0.32), 0.003, 'matte', WELL);
      skirts(ctx, b, s, isDark(ctx.accent) ? GLOSS : ctx.accent);
      kit.add('paint', b.ribbon(-0.74, 0.74, 0.75, 0.87, false, 0.004, 22, 2), GLOSS);
      kit.add('tail', b.ribbon(-0.7, 0.7, 0.79, 0.825, false, 0.008, 22, 1), null);
      diffuser(ctx, b, 0.7, 0.34, 0.15, 5);
      exhaustTips(ctx, b, [-0.13, 0.13], 0.42, 0.045);
      plate(ctx, b, 0.6, false);
      mirrors(ctx, c, 0.78, ctx.paint);
      doorHandles(ctx, b, -0.55, 0.78);
      if (v.wing === 'wing') wing(ctx, b, 1.9, 0.34, 0.34, -1.95, 0.5, ctx.trim);
      else if (v.wing === 'lip') lipSpoiler(ctx, b, ctx.trim, 1.5);
    },
  },
  // front-engined fastback: long flat hood, short deck, wide hips
  muscle: {
    length: 4.84,
    width: 2.1,
    front: { z: 1.5, r: 0.38, w: 0.32, track: 0.86 },
    rear: { z: -1.4, r: 0.4, w: 0.38, track: 0.85 },
    gap: 0.06,
    lift: 0.03,
    body: [
      [-2.4, 0.38, 0.74, 1.0, 0.97, 0.86, 0.9, 5, 3],
      [-2.26, 0.33, 0.76, 1.05, 1.04, 0.9, 0.96, 5, 3.2],
      [-1.4, 0.32, 0.78, 1.07, 1.08, 0.9, 0.98, 5, 3.4],
      [-0.4, 0.31, 0.74, 1.02, 1.03, 0.88, 0.96, 4.6, 3.4],
      [0.6, 0.31, 0.74, 1.02, 1.04, 0.9, 0.96, 4.6, 3.4],
      [1.5, 0.32, 0.76, 1.03, 1.05, 0.9, 0.97, 5, 3.4],
      [2.24, 0.34, 0.72, 0.98, 1.0, 0.88, 0.93, 5, 3.2],
      [2.42, 0.37, 0.7, 0.92, 0.95, 0.84, 0.88, 4.6, 3],
    ],
    cabin: {
      keys: [
        [-2.15, 1.03, 0.78, 0.6, 3.2],
        [-1.6, 1.25, 0.84, 0.66, 3.2],
        [-1.0, 1.42, 0.86, 0.7, 3.2],
        [-0.35, 1.42, 0.86, 0.7, 3.2],
        [0.1, 1.24, 0.86, 0.68, 3.2],
        [0.5, 0.98, 0.84, 0.66, 3.2],
      ],
      roofFront: -0.3,
      roofRear: -1.05,
      glassRear: -1.85,
      side: [-1.5, 0.42],
      posts: [[-1.02, 0.04]],
      corner: 0.85,
      frame: 0.08,
      sill: 0.05,
      frameColor: 'chrome',
      roof: 'paint',
    },
    seat: [0.4, 0.44, -0.55, 0.9],
    wheel: { rim: 'dish5', color: '#1f2025', lip: '#dfe2e7' },
    doorY: 0.66,
    details: (ctx, b, c, s, v) => {
      const { kit } = ctx;
      // full-width grille with quad round lamps
      kit.add('matte', b.ribbon(-0.88, 0.88, 0.56, 0.84, true, 0.004, 22, 3), WELL);
      kit.add('chrome', b.ribbon(-0.9, 0.9, 0.84, 0.855, true, 0.006, 22, 1), null);
      kit.add('chrome', b.ribbon(-0.9, 0.9, 0.545, 0.56, true, 0.006, 22, 1), null);
      for (let i = 0; i < 4; i++) kit.add('chrome', b.ribbon(-0.3, 0.3, 0.6 + i * 0.055, 0.607 + i * 0.055, true, 0.007, 8, 1), null);
      for (const x of [-0.66, -0.47, 0.47, 0.66]) roundLamp(ctx, b, x, 0.7, Math.abs(x) > 0.6 ? 0.085 : 0.07, true);
      const bar = (y: number, front: boolean) => {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 10; i++) {
          const x = -0.95 + (1.9 * i) / 10;
          pts.push(V(x, y, b.end(x, y, front) + (front ? 0.04 : -0.04)));
        }
        kit.add('chrome', tube(pts, 0.045, 30, 8), null);
      };
      bar(0.47, true);
      bar(0.5, false);
      // twin wide tail lamps
      for (const sx of [-1, 1]) {
        kit.add('paint', b.ribbon(sx > 0 ? 0.1 : -0.9, sx > 0 ? 0.9 : -0.1, 0.76, 0.9, false, 0.004, 14, 2), GLOSS);
        kit.add('tail', b.ribbon(sx > 0 ? 0.14 : -0.86, sx > 0 ? 0.86 : -0.14, 0.785, 0.875, false, 0.008, 14, 2), null);
      }
      exhaustTips(ctx, b, [-0.58, 0.58], 0.42, 0.055);
      plate(ctx, b, 0.65, false);
      skirts(ctx, b, s, GLOSS);
      mirrors(ctx, c, 0.32, ctx.paint);
      doorHandles(ctx, b, -0.75, 0.86);
      if (v.stripes) {
        const sx = (z: number, x: number) => thAtX(b.sec(z), x);
        const cx = (z: number, x: number) => thAtX(c.sec(z), x);
        for (const [x0, x1] of [[0.08, 0.27]]) {
          const lo = (z: number) => sx(z, x1);
          const hi = (z: number) => sx(z, x0);
          patch2(ctx, b, c.zf - 0.05, b.z1, lo, hi, 0.004, 'paint', ctx.trim);
          patch2(ctx, b, b.z0, c.zb + 0.05, lo, hi, 0.004, 'paint', ctx.trim);
          patch2(ctx, c, c.c.roofRear, c.c.roofFront, (z) => cx(z, x1), (z) => cx(z, x0), 0.004, 'paint', ctx.trim);
        }
      }
      if (v.hood === 'scoop') {
        const z = 1.1;
        const y = b.topY(z, 0);
        kit.add('paint', rb(0.64, 0.14, 0.95, 0.065, 2), GLOSS, T(0, y + 0.02, z, 0.04, 0, 0));
        kit.add('matte', rb(0.46, 0.08, 0.04, 0.03, 1), WELL, T(0, y + 0.065, z + 0.465, 0.04, 0, 0));
      } else if (v.hood === 'blower') {
        const z = 1.05;
        const y = b.topY(z, 0);
        kit.add('chrome', rb(0.46, 0.2, 0.62, 0.05, 2), null, T(0, y + 0.1, z));
        kit.add('matte', rb(0.36, 0.2, 0.34, 0.05, 2), GLOSS, T(0, y + 0.28, z + 0.04));
        kit.add('chrome', cyl(0.09, 0.09, 0.05, 16), null, T(0, y + 0.1, z + 0.34, HALF, 0, 0));
        for (let i = 0; i < 3; i++) kit.add('matte', rb(0.3, 0.015, 0.3, 0.006, 1), '#3a3c42', T(0, y + 0.39 + i * 0.001, z - 0.12 + i * 0.12));
      }
      if (v.wing === 'wing') wing(ctx, b, 1.8, 0.3, 0.26, -2.08, 0.55, ctx.trim);
      else if (v.wing === 'lip') lipSpoiler(ctx, b, ctx.trim, 1.6);
    },
  },
  // tall off-roader: square stance, black cladding, spare wheel on the tailgate
  suv: {
    length: 4.64,
    width: 2.2,
    front: { z: 1.45, r: 0.46, w: 0.4, track: 0.88 },
    rear: { z: -1.42, r: 0.46, w: 0.4, track: 0.88 },
    gap: 0.07,
    lift: 0.04,
    body: [
      [-2.32, 0.6, 1.0, 1.36, 1.0, 0.92, 0.96, 5.5, 4],
      [-2.18, 0.54, 1.02, 1.42, 1.08, 0.98, 1.02, 6, 4.5],
      [-1.42, 0.52, 1.04, 1.44, 1.12, 1.0, 1.05, 6, 4.5],
      [0, 0.52, 1.02, 1.43, 1.1, 0.98, 1.04, 6, 4.5],
      [1.45, 0.52, 1.02, 1.4, 1.12, 0.98, 1.05, 6, 4.5],
      [2.12, 0.56, 0.98, 1.3, 1.06, 0.94, 1.0, 5.5, 4],
      [2.32, 0.62, 0.96, 1.2, 0.99, 0.88, 0.94, 5, 3.6],
    ],
    cabin: {
      keys: [
        [-2.26, 1.38, 0.96, 0.86, 5],
        [-2.1, 2.0, 0.98, 0.88, 5],
        [-1.8, 2.08, 1.0, 0.9, 5],
        [0.45, 2.06, 1.0, 0.9, 5],
        [0.75, 1.9, 1.0, 0.9, 5],
        [1.2, 1.35, 1.0, 0.9, 5],
      ],
      roofFront: 0.4,
      roofRear: -1.95,
      side: [-1.98, 1.05],
      posts: [
        [-0.25, 0.05],
        [-1.38, 0.06],
      ],
      corner: 0.95,
      frame: 0.07,
      sill: 0.05,
      frameColor: 'dark',
      roof: 'paint',
    },
    seat: [0.42, 0.85, 0.0, 0.95],
    wheel: { rim: 'beadlock', color: '#2a2c31', lip: '#3a3c42', tire: 'offroad' },
    doorY: 1.0,
    tone: () => ({
      f: (x, y, z) => Math.min(y - 0.74, ...[1.45, -1.42].map((a) => Math.max(Math.hypot(z - a, y - 0.5) - 0.64, 0.86 - Math.abs(x)))),
      col: '#26282d',
      matte: true,
    }),
    details: (ctx, b, c, s) => {
      const { kit } = ctx;
      kit.add('matte', b.ribbon(-0.6, 0.6, 0.84, 1.14, true, 0.004, 14, 3), WELL);
      for (let i = 0; i < 7; i++) {
        const x = -0.5 + i / 6;
        kit.add('chrome', b.ribbon(x - 0.012, x + 0.012, 0.86, 1.12, true, 0.008, 2, 2), null);
      }
      kit.add('chrome', b.ribbon(-0.62, 0.62, 1.14, 1.16, true, 0.008, 14, 1), null);
      for (const sx of [-1, 1]) {
        const x0 = sx > 0 ? 0.64 : -0.95;
        const x1 = sx > 0 ? 0.95 : -0.64;
        kit.add('paint', b.ribbon(x0, x1, 0.94, 1.12, true, 0.005, 8, 2), GLOSS);
        kit.add('head', b.ribbon(x0 + 0.03, x1 - 0.03, 0.98, 1.08, true, 0.009, 8, 2), null);
        roundLamp(ctx, b, sx * 0.72, 0.66, 0.05, true);
        kit.add('paint', b.ribbon(sx > 0 ? 0.76 : -1.0, sx > 0 ? 1.0 : -0.76, 0.9, 1.3, false, 0.005, 6, 3), GLOSS);
        kit.add('tail', b.ribbon(sx > 0 ? 0.79 : -0.97, sx > 0 ? 0.97 : -0.79, 0.94, 1.26, false, 0.009, 6, 3), null);
        // roof rails
        const yr = c.sec(-0.6).yt;
        const xr = sx * (c.sec(-0.6).wt - 0.1);
        kit.add('matte', rodGeo(V(xr, yr + 0.08, -1.7), V(xr, yr + 0.08, 0.25), 0.025, 8), '#2b2d33');
        for (const zz of [-1.6, -0.7, 0.15]) kit.add('matte', rb(0.05, 0.08, 0.06, 0.015, 1), '#2b2d33', T(xr, c.sec(zz).yt + 0.04, zz));
        // side steps
        kit.add('matte', rb(0.16, 0.05, 1.5, 0.02, 1), '#2b2d33', T(sx * 0.98, 0.5, 0.02));
      }
      kit.add('matte', b.ribbon(-0.56, 0.56, 0.6, 0.72, true, 0.025, 12, 1), '#b9bcc2');
      // spare wheel on the tailgate
      const zs = b.end(0, 1.02, false);
      const sp = wheelGeometry(0.42, 0.3, { ...s.wheel });
      kit.add('tire', sp.tire.clone(), null, T(0, 1.02, zs - 0.16, 0, HALF, 0));
      kit.add('rim', sp.rim.clone(), null, T(0, 1.02, zs - 0.16, 0, HALF, 0));
      exhaustTips(ctx, b, [-0.62], 0.62, 0.045);
      plate(ctx, b, 0.75, false);
      mirrors(ctx, c, 1.02, ctx.paint, 1.2);
      doorHandles(ctx, b, 0.25, 1.16);
      doorHandles(ctx, b, -0.85, 1.16);
    },
  },
  // round little city car: round lamps, chrome bumpers, two-tone roof, white walls
  retro: {
    length: 3.76,
    width: 1.86,
    front: { z: 1.2, r: 0.33, w: 0.25, track: 0.78 },
    rear: { z: -1.15, r: 0.33, w: 0.25, track: 0.78 },
    gap: 0.06,
    lift: 0.03,
    body: [
      [-1.84, 0.37, 0.64, 0.92, 0.86, 0.76, 0.8, 3.2, 2.6],
      [-1.7, 0.32, 0.66, 0.98, 0.92, 0.8, 0.86, 3.4, 2.8],
      [-1.15, 0.31, 0.66, 1.0, 0.94, 0.8, 0.88, 3.4, 2.8],
      [0.2, 0.31, 0.66, 1.0, 0.94, 0.8, 0.88, 3.4, 2.8],
      [1.2, 0.32, 0.66, 0.95, 0.93, 0.79, 0.88, 3.2, 2.8],
      [1.72, 0.34, 0.62, 0.86, 0.88, 0.74, 0.84, 3, 2.6],
      [1.88, 0.38, 0.6, 0.79, 0.8, 0.68, 0.76, 2.8, 2.4],
    ],
    cabin: {
      keys: [
        [-1.74, 0.96, 0.8, 0.62, 3],
        [-1.58, 1.5, 0.82, 0.66, 3],
        [-1.3, 1.62, 0.84, 0.68, 3],
        [0.42, 1.6, 0.84, 0.68, 3],
        [0.72, 1.42, 0.84, 0.66, 3],
        [1.08, 0.93, 0.82, 0.62, 3],
      ],
      roofFront: 0.4,
      roofRear: -1.36,
      side: [-1.5, 0.95],
      posts: [[-0.3, 0.05]],
      corner: 0.85,
      frame: 0.07,
      sill: 0.05,
      frameColor: 'chrome',
      roof: 'accent',
    },
    seat: [0.36, 0.58, -0.25, 0.9],
    wheel: { rim: 'hubcap', color: '#d9dbe0', band: '#ece8dc' },
    doorY: 0.6,
    details: (ctx, b, c, s, v) => {
      const { kit } = ctx;
      for (const sx of [-1, 1]) {
        roundLamp(ctx, b, sx * 0.56, 0.7, 0.115, true);
        roundLamp(ctx, b, sx * 0.62, 0.78, 0.07, false, 'tail');
      }
      kit.add('matte', b.ribbon(-0.3, 0.3, 0.57, 0.74, true, 0.004, 8, 2), WELL);
      for (let i = 0; i < 4; i++) kit.add('chrome', b.ribbon(-0.3, 0.3, 0.59 + i * 0.045, 0.6 + i * 0.045, true, 0.008, 8, 1), null);
      const bar = (y: number, front: boolean) => {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 12; i++) {
          const x = -0.86 + (1.72 * i) / 12;
          pts.push(V(x, y, b.end(x, y, front) + (front ? 0.045 : -0.045)));
        }
        kit.add('chrome', tube(pts, 0.05, 30, 8), null);
      };
      bar(0.44, true);
      bar(0.46, false);
      patch2(ctx, b, -1.55, 1.6, K(0.03), K(0.055), 0.004, 'chrome', null);
      exhaustTips(ctx, b, [0.45], 0.36, 0.035);
      plate(ctx, b, 0.6, false);
      mirrors(ctx, c, 0.9, ctx.paint, 0.9);
      doorHandles(ctx, b, -0.15, 0.86);
      void s;
      if (v.rack) {
        const y = c.sec(-0.4).yt + 0.07;
        for (const sx of [-1, 1]) kit.add('chrome', rodGeo(V(sx * 0.55, y, -1.1), V(sx * 0.55, y, 0.2), 0.02, 6), null);
        for (const zz of [-1.0, -0.45, 0.1]) kit.add('chrome', rodGeo(V(-0.58, y, zz), V(0.58, y, zz), 0.016, 6), null);
        kit.add('paint', rb(0.9, 0.24, 0.9, 0.09, 2), ctx.accent, T(0, y + 0.13, -0.45));
      }
    },
  },
  // one-box party van: two-tone, big windows, surfboard on the roof
  van: {
    length: 4.84,
    width: 2.16,
    front: { z: 1.55, r: 0.4, w: 0.32, track: 0.88 },
    rear: { z: -1.5, r: 0.4, w: 0.32, track: 0.88 },
    gap: 0.06,
    lift: 0.03,
    body: [
      [-2.42, 0.48, 0.92, 1.22, 1.0, 0.92, 0.94, 5, 4],
      [-2.28, 0.44, 0.94, 1.28, 1.07, 0.98, 1.0, 5.5, 4.5],
      [1.55, 0.44, 0.94, 1.26, 1.08, 0.98, 1.01, 5.5, 4.5],
      [2.18, 0.46, 0.9, 1.16, 1.04, 0.94, 0.98, 5, 4],
      [2.42, 0.5, 0.86, 1.04, 0.97, 0.86, 0.92, 4.4, 3.6],
    ],
    cabin: {
      keys: [
        [-2.38, 1.22, 0.98, 0.88, 5],
        [-2.25, 2.22, 1.0, 0.9, 5],
        [-2.05, 2.32, 1.02, 0.92, 5],
        [1.05, 2.3, 1.02, 0.92, 5],
        [1.45, 2.0, 1.02, 0.92, 5],
        [2.02, 1.18, 1.0, 0.9, 5],
      ],
      roofFront: 1.0,
      roofRear: -2.1,
      side: [-2.12, 1.55],
      posts: [
        [0.75, 0.06],
        [-0.55, 0.05],
        [-1.55, 0.05],
      ],
      corner: 0.95,
      frame: 0.07,
      sill: 0.06,
      frameColor: 'paint',
      roof: 'accent',
    },
    seat: [0.45, 0.84, 0.9, 0.95],
    wheel: { rim: 'hubcap', color: '#e9eaee' },
    doorY: 0.9,
    tone: (ctx) => ({ f: (_x, y) => y - 0.76, col: ctx.accent }),
    details: (ctx, b, c, s) => {
      const { kit } = ctx;
      for (const sx of [-1, 1]) {
        roundLamp(ctx, b, sx * 0.7, 0.88, 0.11, true);
        roundLamp(ctx, b, sx * 0.86, 0.72, 0.045, true, 'tail');
        kit.add('paint', b.ribbon(sx > 0 ? 0.8 : -1.0, sx > 0 ? 1.0 : -0.8, 0.86, 1.18, false, 0.005, 6, 3), GLOSS);
        kit.add('tail', b.ribbon(sx > 0 ? 0.83 : -0.97, sx > 0 ? 0.97 : -0.83, 0.89, 1.15, false, 0.009, 6, 3), null);
      }
      kit.add('matte', b.ribbon(-0.44, 0.44, 0.74, 0.9, true, 0.004, 10, 2), WELL);
      kit.add('chrome', b.ribbon(-0.44, 0.44, 0.81, 0.825, true, 0.008, 10, 1), null);
      kit.add('matte', b.ribbon(-1.0, 1.0, 0.5, 0.62, true, 0.03, 22, 2), TRIM);
      kit.add('matte', b.ribbon(-1.0, 1.0, 0.5, 0.62, false, 0.03, 22, 2), TRIM);
      exhaustTips(ctx, b, [-0.6], 0.5, 0.04);
      plate(ctx, b, 0.78, false);
      mirrors(ctx, c, 1.6, ctx.paint, 1.2);
      doorHandles(ctx, b, 0.95, 1.12);
      void s;
      // roof rack and surfboard
      const y = c.sec(0).yt + 0.08;
      for (const sx of [-1, 1]) kit.add('matte', rodGeo(V(sx * 0.7, y, -1.7), V(sx * 0.7, y, 0.7), 0.024, 6), '#2b2d33');
      for (const zz of [-1.6, -0.5, 0.6]) {
        kit.add('matte', rodGeo(V(-0.74, y, zz), V(0.74, y, zz), 0.02, 6), '#2b2d33');
        for (const sx of [-1, 1]) kit.add('matte', rb(0.05, 0.1, 0.05, 0.015, 1), '#2b2d33', T(sx * 0.7, y - 0.05, zz));
      }
      const board = new Body([
        [-1.15, 0, 0.02, 0.05, 0.12, 0.1, 0.1, 2.4, 2.4],
        [-0.9, 0, 0.025, 0.06, 0.25, 0.2, 0.22, 2.6, 2.6],
        [0.2, 0, 0.025, 0.06, 0.29, 0.24, 0.26, 2.6, 2.6],
        [0.95, 0, 0.025, 0.055, 0.2, 0.16, 0.18, 2.6, 2.6],
        [1.2, 0.01, 0.03, 0.05, 0.06, 0.05, 0.05, 2.4, 2.4],
      ]);
      kit.add('paint', board.geometry((x) => (Math.abs(x) < 0.045 ? ctx.paint : ctx.accent)), null, T(0, y + 0.02, -0.5));
    },
  },
  // low angular electric wedge: light bars, glass canopy, aero wheels
  cyber: {
    length: 4.64,
    width: 2.1,
    front: { z: 1.48, r: 0.38, w: 0.32, track: 0.86 },
    rear: { z: -1.4, r: 0.39, w: 0.37, track: 0.86 },
    gap: 0.05,
    lift: 0.02,
    body: [
      [-2.3, 0.42, 0.76, 1.05, 0.98, 0.84, 0.9, 7, 5],
      [-2.14, 0.36, 0.78, 1.1, 1.05, 0.88, 0.96, 7, 5],
      [-1.4, 0.34, 0.78, 1.1, 1.08, 0.9, 0.98, 7, 5],
      [0, 0.32, 0.72, 1.02, 1.04, 0.86, 0.96, 7, 5],
      [1.48, 0.33, 0.74, 0.94, 1.05, 0.86, 0.97, 7, 5],
      [2.08, 0.35, 0.56, 0.72, 1.0, 0.82, 0.92, 6, 5],
      [2.32, 0.37, 0.5, 0.6, 0.92, 0.76, 0.86, 5, 4],
    ],
    cabin: {
      keys: [
        [-2.2, 1.06, 0.8, 0.44, 2.4],
        [-1.6, 1.16, 0.84, 0.48, 2.4],
        [-0.9, 1.31, 0.86, 0.5, 2.4],
        [-0.15, 1.35, 0.86, 0.5, 2.4],
        [0.55, 1.15, 0.86, 0.48, 2.4],
        [1.15, 0.86, 0.84, 0.46, 2.4],
      ],
      roofFront: -0.1,
      roofRear: -0.95,
      glassRear: -1.75,
      side: [-1.55, 1.05],
      posts: [[-0.55, 0.04]],
      corner: 0.8,
      frame: 0.07,
      sill: 0.04,
      frameColor: 'dark',
      roof: 'glass',
      deck: 'dark',
    },
    seat: [0.4, 0.45, -0.2, 0.87],
    wheel: { rim: 'aero', color: '#1b1c22', lip: '#2a2c33' },
    doorY: 0.62,
    tone: () => ({ f: (_x, y) => y - 0.5, col: GLOSS }),
    details: (ctx, b, c, s) => {
      const { kit } = ctx;
      const front: Bin = ctx.glow ? 'glow' : 'head';
      kit.add('paint', b.ribbon(-0.9, 0.9, 0.53, 0.6, true, 0.004, 24, 2), GLOSS);
      kit.add(front, b.ribbon(-0.86, 0.86, 0.555, 0.578, true, 0.008, 24, 1), null);
      kit.add('paint', b.ribbon(-0.86, 0.86, 0.93, 1.02, false, 0.004, 24, 2), GLOSS);
      kit.add('tail', b.ribbon(-0.82, 0.82, 0.955, 0.985, false, 0.008, 24, 1), null);
      kit.add('matte', b.ribbon(-0.6, 0.6, 0.38, 0.48, true, 0.004, 14, 1), WELL);
      patch2(ctx, b, 1.6, 1.95, K(1.0), K(1.28), 0.003, 'paint', GLOSS);
      diffuser(ctx, b, 0.72, 0.4, 0.13, 6);
      plate(ctx, b, 0.68, false);
      for (const x of [-0.32, 0.32]) ctx.exhausts.push(V(x, 0.45, b.z0 - 0.15));
      // camera pods instead of mirrors
      const th = c.sill(0.82) * 0.4;
      for (const sx of [-1, 1]) {
        const p = c.point(0.82, sx > 0 ? th : PI - th);
        kit.add('paint', rb(0.16, 0.05, 0.12, 0.02, 1), GLOSS, T(p.x + sx * 0.08, p.y + 0.04, 0.8, 0, sx * 0.3, 0));
      }
      lipSpoiler(ctx, b, GLOSS, 1.7);
      void s;
    },
  },
};

// ---------------------------------------------------------------- open wheelers
function f1Car(ctx: Ctx): Layout {
  const { kit } = ctx;
  const accent = ctx.trim;
  const front: WheelSet = { z: 1.75, r: 0.34, w: 0.36, track: 0.82 };
  const rear: WheelSet = { z: -1.45, r: 0.37, w: 0.46, track: 0.78 };
  const mono = new Body([
    [-2.3, 0.22, 0.3, 0.36, 0.08, 0.06, 0.07, 2.4, 2.4],
    [-2.0, 0.18, 0.33, 0.46, 0.15, 0.1, 0.13, 2.6, 2.6],
    [-1.45, 0.14, 0.38, 0.62, 0.24, 0.12, 0.22, 2.8, 3],
    [-0.85, 0.12, 0.44, 0.92, 0.28, 0.1, 0.26, 2.4, 3],
    [-0.55, 0.12, 0.42, 0.88, 0.32, 0.14, 0.3, 2.6, 3],
    [-0.25, 0.12, 0.4, 0.62, 0.34, 0.22, 0.32, 3, 3],
    [0.35, 0.12, 0.4, 0.62, 0.32, 0.22, 0.3, 3, 3],
    [1.0, 0.14, 0.36, 0.54, 0.24, 0.16, 0.22, 2.8, 2.8],
    [1.8, 0.18, 0.3, 0.4, 0.13, 0.09, 0.12, 2.6, 2.6],
    [2.45, 0.2, 0.25, 0.3, 0.07, 0.05, 0.06, 2.4, 2.4],
  ]);
  const monoGeo = mono.geometry((x, y, z, ny) => {
    if (ny < -0.6) return WELL;
    if (z > -0.45 && z < 0.32 && y > 0.56 && Math.abs(x) < 0.24) return INTERIOR;
    if (z > 2.05 || (z < -0.62 && z > -0.95 && y > 0.7)) return accent;
    return ctx.paint;
  });
  for (const s of [-1, 1]) decalOn(ctx, monoGeo, V(s * 3, 0.62, -1.2), V(-s, 0, 0), 0.3);
  kit.add('paint', monoGeo, null);
  // side pods with intakes
  const pod = new Body([
    [-1.6, 0.14, 0.26, 0.34, 0.06, 0.05, 0.06, 2.6, 2.6],
    [-0.9, 0.12, 0.32, 0.5, 0.18, 0.12, 0.17, 3, 3],
    [-0.1, 0.12, 0.34, 0.56, 0.22, 0.16, 0.2, 3.2, 3],
    [0.35, 0.12, 0.34, 0.54, 0.22, 0.16, 0.2, 3.2, 3],
    [0.48, 0.14, 0.33, 0.5, 0.2, 0.14, 0.18, 3, 3],
  ]);
  for (const s of [-1, 1]) {
    const m = T(s * 0.5, 0, 0);
    kit.add('paint', pod.geometry((_x, y, z, ny) => (ny < -0.6 ? WELL : z < -0.2 && z > -0.5 && y > 0.4 ? accent : ctx.paint)), null, m);
    kit.add('matte', pod.ribbon(-0.15, 0.15, 0.22, 0.44, true, 0.004, 10, 2), WELL, m);
    // mirror
    kit.add('matte', rodGeo(V(s * 0.38, 0.52, 0.3), V(s * 0.52, 0.66, 0.28), 0.014, 6), TRIM);
    kit.add('paint', rb(0.16, 0.07, 0.07, 0.03, 1), ctx.paint, T(s * 0.56, 0.68, 0.28));
  }
  kit.add('matte', rb(1.3, 0.03, 3.4, 0.012, 1), WELL, T(0, 0.09, -0.15));
  // front wing
  kit.add('paint', aerofoil(2.0, 0.36, 0.035), accent, T(0, 0.12, 2.3, 0.06, 0, 0));
  kit.add('paint', aerofoil(1.86, 0.2, 0.022), accent, T(0, 0.2, 2.15, 0.35, 0, 0));
  for (const s of [-1, 1]) {
    kit.add('paint', rb(0.02, 0.24, 0.62, 0.008, 1), ctx.paint, T(s * 1.0, 0.2, 2.25));
    kit.add('matte', rb(0.02, 0.13, 0.2, 0.006, 1), TRIM, T(s * 0.12, 0.17, 2.25));
  }
  // rear wing + beam wing
  kit.add('paint', aerofoil(1.22, 0.34, 0.04), accent, T(0, 0.86, -2.08, 0.12, 0, 0));
  kit.add('paint', aerofoil(1.18, 0.18, 0.025), accent, T(0, 0.99, -2.2, 0.45, 0, 0));
  kit.add('matte', aerofoil(0.9, 0.2, 0.025), TRIM, T(0, 0.42, -2.1, 0.1, 0, 0));
  for (const s of [-1, 1]) kit.add('paint', rb(0.025, 0.58, 0.62, 0.01, 1), ctx.paint, T(s * 0.62, 0.72, -2.12));
  kit.add('matte', rb(0.04, 0.42, 0.14, 0.01, 1), GLOSS, T(0, 0.66, -1.98));
  kit.add('tail', rb(0.12, 0.06, 0.02, 0.01, 1), null, T(0, 0.33, -2.36));
  // halo
  kit.add('matte', new THREE.TorusGeometry(0.3, 0.032, 8, 20, PI), GLOSS, T(0, 0.98, -0.1, -HALF, 0, 0));
  kit.add('matte', rodGeo(V(0, 0.62, 0.45), V(0, 0.98, 0.2), 0.03, 8), GLOSS);
  for (const s of [-1, 1]) kit.add('matte', rodGeo(V(s * 0.3, 0.98, -0.1), V(s * 0.28, 0.62, -0.22), 0.028, 8), GLOSS);
  kit.add('matte', rb(0.18, 0.14, 0.05, 0.03, 1), WELL, T(0, 0.83, -0.73));
  // suspension arms
  const arm = (a: THREE.Vector3, b: THREE.Vector3) => kit.add('matte', rodGeo(a, b, 0.018, 6), '#222327');
  for (const s of [-1, 1]) {
    const hf = V(s * (front.track - 0.14), front.r, front.z);
    arm(V(s * 0.2, 0.24, front.z + 0.15), hf.clone().setY(front.r - 0.08));
    arm(V(s * 0.2, 0.24, front.z - 0.25), hf.clone().setY(front.r - 0.08));
    arm(V(s * 0.2, 0.42, front.z + 0.1), hf.clone().setY(front.r + 0.1));
    arm(V(s * 0.2, 0.42, front.z - 0.25), hf.clone().setY(front.r + 0.1));
    const hr = V(s * (rear.track - 0.18), rear.r, rear.z);
    arm(V(s * 0.25, 0.22, rear.z + 0.3), hr.clone().setY(rear.r - 0.1));
    arm(V(s * 0.22, 0.22, rear.z - 0.2), hr.clone().setY(rear.r - 0.1));
    arm(V(s * 0.25, 0.45, rear.z + 0.25), hr.clone().setY(rear.r + 0.1));
  }
  kit.add('chrome', cyl(0.05, 0.06, 0.2, 12, true), null, T(0, 0.45, -2.22, HALF, 0, 0));
  ctx.exhausts.push(V(0, 0.45, -2.45));
  return { length: 4.9, width: 2.0, front, rear, wheel: { rim: 'race', color: '#1e1f23', cap: ctx.trim, tire: 'slick', band: '#facc15' }, seat: [0, 0.32, -0.05, 0.85] };
}

function kartCar(ctx: Ctx): Layout {
  const { kit } = ctx;
  const front: WheelSet = { z: 0.98, r: 0.25, w: 0.22, track: 0.66 };
  const rear: WheelSet = { z: -0.92, r: 0.27, w: 0.3, track: 0.72 };
  const frame = '#3b3e45';
  const t = (pts: THREE.Vector3[], r = 0.022) => kit.add('matte', tube(pts, r, 20, 6), frame);
  for (const s of [-1, 1]) t([V(s * 0.3, 0.13, -1.0), V(s * 0.3, 0.12, 0.4), V(s * 0.24, 0.14, 1.12)]);
  t([V(-0.3, 0.13, -0.6), V(0.3, 0.13, -0.6)]);
  t([V(-0.3, 0.12, 0.3), V(0.3, 0.12, 0.3)]);
  t([V(-0.55, 0.2, -1.12), V(-0.3, 0.22, -1.24), V(0.3, 0.22, -1.24), V(0.55, 0.2, -1.12)], 0.026);
  kit.add('matte', rodGeo(V(-0.76, rear.r, rear.z), V(0.76, rear.r, rear.z), 0.025, 8), '#2a2c31');
  kit.add('matte', rb(0.62, 0.02, 1.5, 0.008, 1), WELL, T(0, 0.1, 0.25));
  const paint = (x: number, _y: number, z: number, ny: number) => (ny < -0.6 ? WELL : Math.abs(x) < 0.07 && z > 0.5 ? ctx.trim : ctx.paint);
  const nose = new Body([
    [1.0, 0.1, 0.19, 0.3, 0.5, 0.42, 0.46, 3, 3],
    [1.3, 0.1, 0.19, 0.29, 0.62, 0.52, 0.58, 3, 3],
    [1.45, 0.12, 0.19, 0.25, 0.58, 0.5, 0.54, 3, 3],
  ]);
  kit.add('paint', nose.geometry(paint), null);
  const panel = new Body([
    [0.42, 0.22, 0.34, 0.56, 0.24, 0.16, 0.22, 3, 3],
    [0.72, 0.16, 0.28, 0.48, 0.28, 0.2, 0.26, 3, 3],
    [0.95, 0.12, 0.24, 0.36, 0.3, 0.22, 0.28, 3, 3],
  ]);
  const panelGeo = panel.geometry(paint);
  decalOn(ctx, panelGeo, V(0, 0.44, 3), V(0, -0.35, -1), 0.26);
  kit.add('paint', panelGeo, null);
  const podB = new Body([
    [-0.62, 0.1, 0.19, 0.28, 0.08, 0.06, 0.07, 3, 3],
    [-0.25, 0.1, 0.21, 0.33, 0.13, 0.1, 0.12, 3, 3],
    [0.42, 0.1, 0.2, 0.29, 0.11, 0.08, 0.1, 3, 3],
  ]);
  for (const s of [-1, 1]) kit.add('paint', podB.geometry((_x, _y, _z, ny) => (ny < -0.6 ? WELL : ctx.paint)), null, T(s * 0.58, 0, 0));
  // seat
  kit.add('matte', rb(0.44, 0.1, 0.44, 0.04, 2), GLOSS, T(0, 0.2, -0.32));
  kit.add('matte', rb(0.44, 0.5, 0.1, 0.05, 2), GLOSS, T(0, 0.45, -0.56, -0.35, 0, 0));
  for (const s of [-1, 1]) kit.add('matte', rb(0.08, 0.3, 0.4, 0.03, 1), GLOSS, T(s * 0.24, 0.32, -0.38));
  // steering
  kit.add('matte', rodGeo(V(0, 0.25, 0.62), V(0, 0.6, 0.16), 0.018, 6), frame);
  kit.add('matte', new THREE.TorusGeometry(0.15, 0.022, 6, 18), '#111215', T(0, 0.62, 0.14, -0.9, 0, 0));
  kit.add('matte', rb(0.26, 0.04, 0.03, 0.01, 1), '#111215', T(0, 0.62, 0.14, -0.9, 0, 0));
  // engine beside the seat
  kit.add('matte', rb(0.24, 0.26, 0.3, 0.04), '#3a3c42', T(-0.42, 0.34, -0.62));
  for (let i = 0; i < 5; i++) kit.add('matte', rb(0.28, 0.014, 0.24, 0.005, 1), '#55585f', T(-0.42, 0.5 + i * 0.035, -0.62));
  kit.add('paint', cyl(0.08, 0.08, 0.16, 14), ctx.trim, T(-0.42, 0.42, -0.34, HALF, 0, 0));
  kit.add('chrome', tube([V(-0.32, 0.4, -0.74), V(-0.1, 0.36, -0.95), V(0.18, 0.32, -1.15), V(0.25, 0.32, -1.3)], 0.032, 20, 8), null);
  ctx.exhausts.push(V(0.25, 0.32, -1.42));
  return { length: 2.9, width: 1.66, front, rear, wheel: { rim: 'kart', color: '#c9ccd2', tire: 'slick' }, seat: [0, 0.42, -0.32, 0.85] };
}

function buggyCar(ctx: Ctx): Layout {
  const { kit } = ctx;
  const front: WheelSet = { z: 1.38, r: 0.48, w: 0.38, track: 0.92 };
  const rear: WheelSet = { z: -1.28, r: 0.54, w: 0.46, track: 0.95 };
  const tub = new Body([
    [-1.45, 0.48, 0.66, 0.92, 0.62, 0.54, 0.56, 3.2, 3],
    [-1.0, 0.44, 0.66, 0.98, 0.72, 0.62, 0.64, 3.4, 3],
    [0.0, 0.42, 0.66, 1.0, 0.74, 0.64, 0.66, 3.4, 3],
    [0.9, 0.44, 0.66, 0.96, 0.7, 0.6, 0.62, 3.4, 3],
    [1.6, 0.5, 0.68, 0.86, 0.58, 0.5, 0.52, 3.2, 3],
    [1.95, 0.6, 0.72, 0.8, 0.44, 0.38, 0.4, 3, 2.8],
  ]);
  const tubGeo = tub.geometry((x, y, z, ny) => {
    if (ny < -0.6) return WELL;
    if (z > -0.95 && z < 0.55 && y > 0.9 && Math.abs(x) < 0.6) return INTERIOR;
    if (y < 0.56) return TRIM;
    return ctx.paint;
  });
  for (const s of [-1, 1]) decalOn(ctx, tubGeo, V(s * 3, 0.76, -0.1), V(-s, 0, 0), 0.36);
  kit.add('paint', tubGeo, null);
  const cage = ctx.trim;
  const t = (pts: THREE.Vector3[], r = 0.045) => kit.add('paint', tube(pts, r, 26, 8), cage);
  t([V(-0.62, 0.95, -0.72), V(-0.6, 1.62, -0.68), V(-0.45, 1.8, -0.66), V(0.45, 1.8, -0.66), V(0.6, 1.62, -0.68), V(0.62, 0.95, -0.72)]);
  t([V(-0.66, 0.98, 0.62), V(-0.58, 1.55, 0.18), V(-0.45, 1.72, 0.05), V(0.45, 1.72, 0.05), V(0.58, 1.55, 0.18), V(0.66, 0.98, 0.62)]);
  for (const s of [-1, 1]) {
    t([V(s * 0.45, 1.8, -0.66), V(s * 0.45, 1.72, 0.05)], 0.04);
    t([V(s * 0.55, 1.7, -0.68), V(s * 0.5, 1.2, -1.1), V(s * 0.48, 0.95, -1.42)], 0.04);
  }
  t([V(-0.6, 1.62, -0.68), V(0.62, 0.98, -0.72)], 0.035);
  // light bar
  kit.add('matte', rb(1.1, 0.12, 0.1, 0.03), GLOSS, T(0, 1.86, 0.0));
  for (const x of [-0.39, -0.13, 0.13, 0.39]) {
    kit.add('chrome', new THREE.TorusGeometry(0.05, 0.01, 5, 14), null, T(x, 1.86, 0.055));
    kit.add('head', cyl(0.045, 0.045, 0.02, 14), null, T(x, 1.86, 0.05, HALF, 0, 0));
  }
  for (const s of [-1, 1]) roundLamp(ctx, tub, s * 0.3, 0.74, 0.07, true);
  kit.add('matte', tube([V(-0.62, 0.62, 1.82), V(-0.5, 0.56, 2.04), V(0.5, 0.56, 2.04), V(0.62, 0.62, 1.82)], 0.04, 20, 8), GLOSS);
  kit.add('matte', rb(0.9, 0.04, 0.5, 0.015, 1), '#9ea2a9', T(0, 0.5, 1.75, -0.25, 0, 0));
  // exposed engine
  kit.add('matte', rb(0.62, 0.34, 0.5, 0.06, 2), '#2f3137', T(0, 1.02, -1.22));
  for (const s of [-1, 1]) {
    kit.add('chrome', cyl(0.1, 0.1, 0.14, 16), null, T(s * 0.18, 1.25, -1.15));
    kit.add('chrome', tube([V(s * 0.25, 0.95, -1.45), V(s * 0.3, 1.0, -1.7), V(s * 0.36, 1.16, -1.86)], 0.04, 16, 8), null);
    ctx.exhausts.push(V(s * 0.37, 1.2, -1.92));
  }
  for (const s of [-1, 1]) {
    kit.add('matte', rb(0.44, 0.62, 0.12, 0.06), INTERIOR, T(s * 0.32, 1.18, -0.52, -0.2, 0, 0));
    // coil-over shocks
    const sh = (a: THREE.Vector3, b: THREE.Vector3) => {
      kit.add('chrome', rodGeo(a, b, 0.022, 8), null);
      const d = b.clone().sub(a);
      kit.add('paint', coil(a.clone().addScaledVector(d, 0.15), a.clone().addScaledVector(d, 0.75), 0.065, 7, 0.012), ctx.trim);
    };
    sh(V(s * 0.56, 1.32, 1.08), V(s * 0.8, front.r + 0.12, front.z + 0.02));
    sh(V(s * 0.6, 1.36, -0.92), V(s * 0.84, rear.r + 0.14, rear.z + 0.02));
  }
  // steering wheel
  kit.add('matte', new THREE.TorusGeometry(0.16, 0.022, 6, 18), '#101114', T(0, 1.26, 0.12, -0.5, 0, 0));
  kit.add('matte', rodGeo(V(0, 1.24, 0.14), V(0, 1.0, 0.5), 0.025, 6), '#101114');
  return { length: 3.9, width: 2.16, front, rear, wheel: { rim: 'beadlock', color: '#2a2c31', lip: ctx.trim, tire: 'offroad' }, seat: [0, 0.8, -0.3, 0.9] };
}

// ------------------------------------------------------------------------------------------ build
let shadowTex: THREE.Texture | null = null;
function contactShadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

export function buildCar(def: CarDef, quality: Quality = 'high'): CarModel {
  DETAIL = DETAILS[quality];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const materials: THREE.Material[] = [];
  const track = <M extends THREE.Material>(m: M) => {
    materials.push(m);
    return m;
  };
  const paint = softPaint(def.color);
  const accent = softPaint(def.accent);
  // a dark accent on dark paint would vanish: use a lighter grey for trims then
  const trim = isDark(accent) && isDark(paint) ? '#3a3d45' : accent;
  const mats: Partial<Record<Bin, THREE.Material>> = {
    paint: track(new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 })),
    matte: track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.15 })),
    glass: track(
      new THREE.MeshPhysicalMaterial({
        color: '#13202c',
        metalness: 0.2,
        roughness: 0.05,
        transparent: true,
        opacity: 0.55,
        clearcoat: 1,
        depthWrite: false,
        envMapIntensity: 1.6,
      }),
    ),
    chrome: track(new THREE.MeshStandardMaterial({ color: '#e8eaee', metalness: 1, roughness: 0.12 })),
    head: track(new THREE.MeshStandardMaterial({ color: '#f4f1e8', emissive: '#fff3d6', emissiveIntensity: 2.1, roughness: 0.1 })),
    tail: track(new THREE.MeshStandardMaterial({ color: '#d0191f', emissive: '#ff1a12', emissiveIntensity: 1.9, roughness: 0.2 })),
    caliper: track(new THREE.MeshStandardMaterial({ color: def.glow ?? (isDark(accent) ? '#dc2626' : accent), roughness: 0.35, metalness: 0.3 })),
    interior: track(new THREE.MeshStandardMaterial({ color: INTERIOR, roughness: 0.85, side: THREE.BackSide })),
    tire: track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })),
    rim: track(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.28 })),
  };
  if (def.glow) mats.glow = track(new THREE.MeshStandardMaterial({ color: def.glow, emissive: def.glow, emissiveIntensity: 3 }));
  const kit = new Kit();
  const ctx: Ctx = { def, kit, paint, accent, trim, glow: def.glow ?? null, exhausts: [], decals: [] };
  const variant = VARIANTS[def.id] ?? {};
  const spec = SPECS[def.body];
  let L: Layout;
  if (spec) L = closedCar(ctx, spec, { wing: def.body === 'sport' ? 'wing' : 'none', ...variant });
  else if (def.body === 'f1') L = f1Car(ctx);
  else if (def.body === 'kart') L = kartCar(ctx);
  else L = buggyCar(ctx);
  const wheelLook: WheelLook = { ...L.wheel, ...variant.wheel };

  // ---- wheels: holder (position, mirror, steering) > spinner (rolls)
  const frontPivots: THREE.Object3D[] = [];
  const wheels: THREE.Object3D[] = [];
  const rearWheels: THREE.Vector3[] = [];
  for (const [ws, isFront] of [
    [L.front, true],
    [L.rear, false],
  ] as const) {
    const g = wheelGeometry(ws.r, ws.w, wheelLook);
    for (const side of [-1, 1]) {
      const holder = new THREE.Group();
      holder.position.set(side * ws.track, ws.r, ws.z);
      if (side < 0) holder.scale.x = -1;
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(g.tire.clone(), mats.tire);
      tire.name = 'tire';
      tire.castShadow = true;
      spin.add(tire, new THREE.Mesh(g.rim.clone(), mats.rim));
      holder.add(spin);
      wheels.push(spin);
      if (L.calipers !== false && def.body !== 'kart') {
        const cal = rb(0.07, ws.r * 0.4, ws.r * 0.3, 0.02, 1);
        const m = new THREE.Matrix4().makeRotationX(0.75).multiply(T(ws.w * 0.25 - 0.06, ws.r * 0.37, 0));
        if (isFront) {
          const cm = new THREE.Mesh(cal, mats.caliper);
          cm.applyMatrix4(m);
          holder.add(cm);
        } else {
          kit.add('caliper', cal, null, T(side * ws.track, ws.r, ws.z, 0, 0, 0, side, 1, 1).multiply(m));
        }
      }
      body.add(holder);
      if (isFront) frontPivots.push(holder);
      else rearWheels.push(V(side * ws.track, 0, ws.z));
    }
  }

  // ---- static parts: one mesh per material
  for (const bin of kit.bins()) {
    const mat = mats[bin];
    const geo = kit.geometry(bin);
    if (!geo) continue;
    if (!mat) {
      geo.dispose();
      continue;
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = bin;
    const solid = bin !== 'glass' && bin !== 'head' && bin !== 'tail' && bin !== 'glow' && bin !== 'interior';
    mesh.castShadow = solid;
    mesh.receiveShadow = solid;
    if (bin === 'glass') mesh.renderOrder = 2;
    body.add(mesh);
  }
  if (ctx.decals.length) {
    const geo = mergeGeometries(ctx.decals, false);
    ctx.decals.forEach((d) => d.dispose());
    if (geo) {
      const decal = track(
        new THREE.MeshStandardMaterial({
          map: numberTexture(raceNumber(def.id), accent),
          transparent: true,
          roughness: 0.4,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
      );
      body.add(new THREE.Mesh(geo, decal));
    }
  }

  if (def.glow) {
    const under = new THREE.Mesh(
      new THREE.PlaneGeometry(L.width * 1.15, L.length * 0.95),
      track(new THREE.MeshBasicMaterial({ color: def.glow, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })),
    );
    under.rotation.x = -Math.PI / 2;
    under.position.y = 0.06;
    root.add(under);
  }

  // soft contact shadow grounds the car even where the shadow map is coarse
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(L.width * 1.35, L.length * 1.12),
    track(new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, color: '#000000', opacity: 0.6 })),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.04;
  contact.renderOrder = 1;
  contact.name = 'contact';
  root.add(contact);

  const [sx, sy, sz, ds] = L.seat;
  const seat = V(sx, sy, sz);
  // drivers always get in from the left (+x) side
  const door = V(L.width / 2 + 0.8, 0, sz + 0.2);
  const exhausts = ctx.exhausts.length ? ctx.exhausts : [V(0, 0.4, -L.length / 2 - 0.1)];
  return { root, body, frontPivots, wheels, wheelRadius: L.rear.r, length: L.length, width: L.width, exhausts, rearWheels, seat, door, driverScale: ds, materials };
}

export function disposeObject(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else if (mat) mat.dispose();
  });
}
