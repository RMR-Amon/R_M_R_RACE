import * as THREE from 'three';
import type { MapDef } from '../data/maps';
import { makeRng } from './rng';

export interface TrackSample {
  x: number;
  z: number;
  /** height of the road */
  y: number;
  /** unit tangent (driving direction) */
  tx: number;
  tz: number;
  /** unit normal pointing to the driver's right */
  nx: number;
  nz: number;
  d: number;
  /** signed curvature (1 / radius) */
  curv: number;
  /** how steeply the road climbs (metres up per metre) */
  slope: number;
}

export interface GapInfo {
  rampStart: number;
  rampEnd: number;
  gapStart: number;
  gapEnd: number;
  rampHeight: number;
}

export interface BoostPad {
  d: number;
  lat: number;
  len: number;
  width: number;
  /** arena pads are placed freely: world-space centre and direction */
  x?: number;
  z?: number;
  heading?: number;
}

export interface Barrier {
  d: number;
  lat: number;
  width: number;
  depth: number;
  x: number;
  z: number;
  /** the road it stands on */
  y: number;
  tx: number;
  tz: number;
  /** > 0 while the barricade is smashed (seconds until it is rebuilt) */
  brokenT: number;
}

export interface Projection {
  index: number;
  d: number;
  /** lateral offset: from the main road's centre line, or from the shortcut's when `sc` >= 0 */
  lat: number;
  /** index of the shortcut the point is on (outside the main road), -1 = main road */
  sc: number;
  /** distance along that shortcut (0 on the main road) */
  s: number;
}

/** a small launch ramp on part of the road width */
export interface Kicker {
  d: number;
  len: number;
  lat: number;
  width: number;
  height: number;
}

export interface ShortcutPoint {
  x: number;
  z: number;
  y: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  /** distance along the shortcut */
  s: number;
}

/**
 * A short side road across the inside of a long bend. It leaves the main road at `sOut` (main-road
 * distance `dOut`) and rejoins it at `sIn` (`dIn`); its entrance is closed by a thin wall (`gate`)
 * that breaks on contact and costs the car 10 km/h.
 */
export interface Shortcut {
  pts: ShortcutPoint[];
  length: number;
  halfWidth: number;
  side: 1 | -1;
  sOut: number;
  sIn: number;
  dOut: number;
  dIn: number;
  /** main-road metres the shortcut skips */
  saves: number;
  /**
   * Side of the shortcut (sign of its lateral offset) that faces the island between it and the
   * main road, at the entrance and at the exit: there the island starts with a blunt nose.
   */
  islandOut: 1 | -1;
  islandIn: 1 | -1;
  gate: { x: number; z: number; y: number; tx: number; tz: number; width: number; s: number; brokenT: number };
}

/**
 * The blunt nose of the island at one end of a shortcut. `rows` pair each wall point on the
 * shortcut's island side (`p`) with the main road's wall beside it (`q`, `off` metres apart), from
 * just before the tip where the two wall lines cross to the nose, the last row, where they are
 * SC_NOSE apart. `s` is the nose's distance along the shortcut and `side` the island's side of it.
 */
export interface IslandNose {
  rows: { p: { x: number; z: number }; q: { x: number; z: number }; off: number; s: number }[];
  s: number;
  side: 1 | -1;
}

/** a stretch of the road that runs through a tunnel or over a bridge */
export interface Stretch {
  d0: number;
  d1: number;
}

export const STEP = 2;
/** the jump over the river: ramp, gap between the banks, height of the ramp's lip */
const RAMP_LEN = 18;
const GAP_LEN = 24;
const RAMP_H = 3.4;
/** straight road the jump needs: the run-up, the ramp, the gap and the landing */
const JUMP_STRAIGHT = 170;
/** the pit inside the gap (below the road; a car that falls in is put back long before) */
const PIT = 80;
/**
 * The ramp has its own boost strip. The regular ones keep this far away before it: a second strip on the
 * way to the jump made the cars arrive too fast.
 */
const PAD_FREE = 260;
/** the steepest the road gets (metres up per metre) */
const MAX_SLOPE = 0.12;
/** the bridge rises over the river: how much, and how far from its middle the rise starts */
const BRIDGE_RISE = 2.6;
const BRIDGE_REACH = 75;
/** half the length of the bridge deck */
export const BRIDGE_HALF = 34;
/** half width of the river where it passes under the road (its banks are walls there) */
export const RIVER_HALF = GAP_LEN / 2;
/** painted curb strip along both road edges */
export const CURB_W = 1.8;
/** shortcut road: half width and curb */
export const SC_HALF = 6.5;
export const SC_CURB = 1.2;
/** cars are drawn (and collide) this much bigger than real size: the world is built to an arcade scale */
export const CAR_SCALE = 1.4;
/** how far a car's centre keeps from the wall (the outer edge of the curb) */
export const WALL_GAP = 1.05 * CAR_SCALE;
/**
 * The starting grid of up to 20 cars reaches 88.5 m behind the line (grid.ts). Nothing a car
 * standing there would touch (ability pickups, barricades, boost pads) is placed closer than
 * this before the line: the cars at the back would start with a free ability, inside a
 * barricade or with a boost.
 */
export const GRID_CLEAR = 100;
/**
 * A point this far inside the wall line may already be on a shortcut. It must lie inside the
 * reach of a car pressed against the wall (WALL_GAP), or the shortcut entrance works like a wall.
 */
const SC_SWITCH = WALL_GAP + 0.6;
/**
 * The island between a shortcut and the main road starts (and ends) with a blunt nose this wide:
 * where the island would be thinner, the gap between the two walls is open road. Otherwise a car
 * cutting the corner into a shortcut catches a needle-sharp wall end and is thrown back.
 */
export const SC_NOSE = 6;
/** a nose can only be this close to where the shortcut leaves or rejoins the main road (m along it) */
const NOSE_ZONE = 60;
/** race distance on a shortcut blends from the main road's own over this many metres from its ends */
const SC_BLEND = 30;
/** … and over this many metres out of the main road */
const SC_BLEND_LAT = 8;
/** widest apex curb (extra drivable width on the inside of a tight corner) */
const APEX_MAX = 4.6;
const SMOOTH_ITER = 500;

/** `count` points at even distances along the closed line from corner to corner */
function alongCorners(corners: [number, number][], count: number): [number, number][] {
  const len = corners.map(([x, z], i) => {
    const [x1, z1] = corners[(i + 1) % corners.length];
    return Math.hypot(x1 - x, z1 - z);
  });
  const step = len.reduce((a, b) => a + b, 0) / count;
  const out: [number, number][] = [];
  let i = 0;
  let from = 0;
  for (let k = 0; k < count; k++) {
    const d = k * step;
    while (i < corners.length - 1 && d >= from + len[i]) from += len[i++];
    const [x0, z0] = corners[i];
    const [x1, z1] = corners[(i + 1) % corners.length];
    const t = (d - from) / len[i];
    out.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
  }
  return out;
}

export class Track {
  readonly samples: TrackSample[] = [];
  readonly length: number;
  readonly halfWidth: number;
  readonly arena: boolean;
  /** battle arena ellipse (drivable everywhere inside) */
  readonly oval: { a: number; b: number } | null;
  /** free item-box positions inside the arena */
  arenaBoxes: { x: number; z: number }[] = [];
  gap: GapInfo | null = null;
  boosts: BoostPad[] = [];
  itemRows: number[] = [];
  barriers: Barrier[] = [];
  kickers: Kicker[] = [];
  shortcuts: Shortcut[] = [];
  tunnels: Stretch[] = [];
  bridge: Stretch | null = null;
  /** extra drivable width per sample on the left (lat < 0) and right (lat > 0) edge: apex curbs */
  extraL: Float32Array = new Float32Array(0);
  extraR: Float32Array = new Float32Array(0);
  private grid = new Map<string, number[]>();
  private readonly cell = 24;

  constructor(map: MapDef) {
    this.halfWidth = map.width / 2;
    this.arena = !!map.arena;
    this.oval = map.oval ?? null;
    // points of the centre line at even distances: around the arena a curve through the points, on a circuit
    // straight lines from corner to corner, rounded below
    const dense: [number, number][] = this.oval
      ? new THREE.CatmullRomCurve3(map.points.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal').getSpacedPoints(1600).slice(0, -1).map((p) => [p.x, p.z])
      : alongCorners(map.points, 1600);
    // (flat buffers: the online server builds tracks too, with a small CPU budget)
    if (!this.oval) {
      const n = dense.length;
      let from = new Float64Array(n * 2);
      let to = new Float64Array(n * 2);
      dense.forEach((p, i) => {
        from[i * 2] = p[0];
        from[i * 2 + 1] = p[1];
      });
      for (let it = 0; it < SMOOTH_ITER; it++) {
        for (let i = 0; i < n; i++) {
          const a = i === 0 ? n - 1 : i - 1;
          const b = i === n - 1 ? 0 : i + 1;
          to[i * 2] = (from[a * 2] + 2 * from[i * 2] + from[b * 2]) / 4;
          to[i * 2 + 1] = (from[a * 2 + 1] + 2 * from[i * 2 + 1] + from[b * 2 + 1]) / 4;
        }
        [from, to] = [to, from];
      }
      dense.forEach((p, i) => {
        p[0] = from[i * 2];
        p[1] = from[i * 2 + 1];
      });
    }
    // cumulative length
    const cum: number[] = [0];
    for (let i = 1; i <= dense.length; i++) {
      const a = dense[i - 1];
      const b = dense[i % dense.length];
      cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const total = cum[cum.length - 1];
    const count = Math.round(total / STEP);
    this.length = count * STEP;
    const stretch = total / this.length;
    let j = 0;
    for (let i = 0; i < count; i++) {
      const target = i * STEP * stretch;
      while (cum[j + 1] < target) j++;
      const a = dense[j];
      const b = dense[(j + 1) % dense.length];
      const t = (target - cum[j]) / (cum[j + 1] - cum[j] || 1);
      this.samples.push({
        x: a[0] + (b[0] - a[0]) * t,
        z: a[1] + (b[1] - a[1]) * t,
        y: 0,
        tx: 0, tz: 0, nx: 0, nz: 0,
        d: i * STEP,
        curv: 0,
        slope: 0,
      });
    }
    const n = this.samples.length;
    for (let i = 0; i < n; i++) {
      const p = this.samples[(i - 1 + n) % n];
      const q = this.samples[(i + 1) % n];
      const s = this.samples[i];
      let tx = q.x - p.x;
      let tz = q.z - p.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      s.tx = tx;
      s.tz = tz;
      // right-hand normal for a +z forward / y-up world is (-tz, tx)
      s.nx = -tz;
      s.nz = tx;
    }
    for (let i = 0; i < n; i++) {
      const p = this.samples[(i - 2 + n) % n];
      const q = this.samples[(i + 2) % n];
      const a1 = Math.atan2(p.tx, p.tz);
      const a2 = Math.atan2(q.tx, q.tz);
      let da = a2 - a1;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      this.samples[i].curv = da / (4 * STEP);
    }
    // spatial grid for fast distance queries
    this.samples.forEach((s, i) => {
      const k = this.key(Math.floor(s.x / this.cell), Math.floor(s.z / this.cell));
      const arr = this.grid.get(k);
      if (arr) arr.push(i);
      else this.grid.set(k, [i]);
    });

    this.placeFeatures(map);
    if (!this.oval && map.relief) this.layHeights(map.seed, map.relief);
  }

  private key(cx: number, cz: number) {
    return cx + ',' + cz;
  }

  wrapD(d: number) {
    const L = this.length;
    return ((d % L) + L) % L;
  }

  /** forward distance from a to b along the loop (0..L) */
  ahead(a: number, b: number) {
    return this.wrapD(b - a);
  }

  sampleAt(d: number): TrackSample {
    const i = Math.round(this.wrapD(d) / STEP) % this.samples.length;
    return this.samples[i];
  }

  /** world position at track distance d and lateral offset lat */
  pointAt(d: number, lat: number) {
    const dd = this.wrapD(d);
    const i0 = Math.floor(dd / STEP) % this.samples.length;
    const i1 = (i0 + 1) % this.samples.length;
    const t = (dd - i0 * STEP) / STEP;
    const a = this.samples[i0];
    const b = this.samples[i1];
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    const nx = a.nx + (b.nx - a.nx) * t;
    const nz = a.nz + (b.nz - a.nz) * t;
    return { x: x + nx * lat, z: z + nz * lat, heading: Math.atan2(a.tx + (b.tx - a.tx) * t, a.tz + (b.tz - a.tz) * t) };
  }

  /**
   * Track position of a world point: distance along the race and lateral offset. A point on a
   * shortcut (outside the main road) gets the shortcut's own lateral offset and `sc` >= 0, and a
   * distance that runs smoothly from where the shortcut leaves the road to where it rejoins it.
   */
  project(x: number, z: number, hint = -1): Projection {
    const main = this.projectMain(x, z, hint);
    const ms = this.samples[main.index];
    const far = (x - ms.x) ** 2 + (z - ms.z) ** 2 > (this.halfWidth + CURB_W + APEX_MAX + STEP) ** 2;
    const edge = this.halfWidth + CURB_W - SC_SWITCH + this.extraAt(main.index, main.lat);
    if (this.shortcuts.length && (far || Math.abs(main.lat) > edge)) {
      const sp = this.onShortcut(x, z);
      if (sp) {
        // near its ends the main road's own distance is exact; blending from it into the shortcut's
        // keeps the race progress from jumping when a car moves between the two: by the distance
        // along the shortcut, and by how far out of the main road the car is (none where it switches)
        const sc = this.shortcuts[sp.sc];
        const out = far ? 1 : (Math.abs(main.lat) - edge) / SC_BLEND_LAT;
        const w = Math.min(1, out, Math.max(0, (sp.s - sc.sOut) / SC_BLEND), Math.max(0, (sc.sIn - sp.s) / SC_BLEND));
        if (w < 1) {
          let dd = sp.d - main.d;
          if (dd > this.length / 2) dd -= this.length;
          if (dd < -this.length / 2) dd += this.length;
          sp.d = this.wrapD(main.d + dd * w);
          sp.index = Math.round(sp.d / STEP) % this.samples.length;
        }
        return sp;
      }
    }
    return main;
  }

  /** side of the shortcut with an island nose near `s` metres along it (0 = no nose there) */
  noseSide(sc: Shortcut, s: number): 0 | 1 | -1 {
    if (s < sc.sOut + NOSE_ZONE) return sc.islandOut;
    if (s > sc.sIn - NOSE_ZONE) return sc.islandIn;
    return 0;
  }

  private noses = new Map<Shortcut, (IslandNose | null)[]>();

  /** the island's nose where a shortcut leaves (`out`) or rejoins (`in`) the main road, if it has one */
  nose(sc: Shortcut, end: 'out' | 'in'): IslandNose | null {
    let pair = this.noses.get(sc);
    if (!pair) {
      pair = [this.buildNose(sc, 'out'), this.buildNose(sc, 'in')];
      this.noses.set(sc, pair);
    }
    return pair[end === 'out' ? 0 : 1];
  }

  private buildNose(sc: Shortcut, end: 'out' | 'in'): IslandNose | null {
    const side = end === 'out' ? sc.islandOut : sc.islandIn;
    const lat = side * (SC_HALF + SC_CURB);
    const rows: IslandNose['rows'] = [];
    for (const pt of sc.pts) {
      if (this.noseSide(sc, pt.s) !== side || (end === 'out' ? pt.s > sc.length / 2 : pt.s < sc.length / 2)) continue;
      const x = pt.x + pt.nx * lat;
      const z = pt.z + pt.nz * lat;
      const m = this.projectMain(x, z);
      const sm = this.samples[m.index];
      const ms = Math.sign(m.lat) || 1;
      const off = Math.abs(m.lat) - (this.halfWidth + CURB_W + this.extraAt(m.index, m.lat));
      rows.push({ p: { x, z }, q: { x: x - sm.nx * ms * off, z: z - sm.nz * ms * off }, off, s: pt.s });
    }
    if (end === 'in') rows.reverse();
    // from the tip (the wall lines cross) to the nose (SC_NOSE apart)
    const t0 = rows.findIndex((r) => r.off > 0);
    if (t0 < 0) return null;
    let t1 = t0;
    while (t1 < rows.length - 1 && rows[t1].off < SC_NOSE) t1++;
    return { rows: rows.slice(Math.max(0, t0 - 1), t1 + 1), s: rows[t1].s, side };
  }

  /** extra (apex curb) width at a sample on the side of `lat` */
  extraAt(index: number, lat: number) {
    const a = lat < 0 ? this.extraL : this.extraR;
    return a.length ? a[index] : 0;
  }

  /**
   * The point on a shortcut, or null when it is not inside any shortcut corridor (widened by
   * `margin`, and near the ends by the open nose too unless `nose` is false).
   */
  onShortcut(x: number, z: number, margin = 2, nose = true): Projection | null {
    let best: Projection | null = null;
    let bestLat = Infinity;
    for (let k = 0; k < this.shortcuts.length; k++) {
      const sc = this.shortcuts[k];
      let bi = -1;
      let bd = Infinity;
      for (let i = 0; i < sc.pts.length; i++) {
        const p = sc.pts[i];
        const dd = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (dd < bd) {
          bd = dd;
          bi = i;
        }
      }
      const wide = margin + (nose ? SC_NOSE : 0);
      if (bd > (sc.halfWidth + SC_CURB + wide + STEP) ** 2) continue;
      const p = sc.pts[bi];
      const dx = x - p.x;
      const dz = z - p.z;
      const lat = dx * p.nx + dz * p.nz;
      const s = p.s + dx * p.tx + dz * p.tz;
      const m = nose && this.noseSide(sc, s) === Math.sign(lat) ? wide : margin;
      if (s < 0 || s > sc.length || Math.abs(lat) > sc.halfWidth + SC_CURB + m) continue;
      if (Math.abs(lat) >= bestLat) continue;
      bestLat = Math.abs(lat);
      const d = this.scToD(sc, s);
      best = { index: Math.round(d / STEP) % this.samples.length, d, lat, sc: k, s };
    }
    return best;
  }

  /** race distance of a point `s` metres along a shortcut */
  scToD(sc: Shortcut, s: number) {
    if (s <= sc.sOut) return this.wrapD(sc.dOut - (sc.sOut - s));
    if (s >= sc.sIn) return this.wrapD(sc.dIn + (s - sc.sIn));
    const k = (s - sc.sOut) / (sc.sIn - sc.sOut || 1);
    return this.wrapD(sc.dOut + this.ahead(sc.dOut, sc.dIn) * k);
  }

  /** the shortcut point nearest to distance `s` along it */
  scPoint(sc: Shortcut, s: number): ShortcutPoint {
    const i = Math.max(0, Math.min(sc.pts.length - 1, Math.round(s / STEP)));
    return sc.pts[i];
  }

  /** driving direction (heading) at a projected position: the shortcut's own on a shortcut */
  roadHeading(pr: Pick<Projection, 'index' | 'sc' | 's'>) {
    if (pr.sc >= 0) {
      const p = this.scPoint(this.shortcuts[pr.sc], pr.s);
      return Math.atan2(p.tx, p.tz);
    }
    const s = this.samples[pr.index];
    return Math.atan2(s.tx, s.tz);
  }

  /** inverse of scToD inside the shortcut (approximate outside it) */
  dToSc(sc: Shortcut, d: number) {
    const span = this.ahead(sc.dOut, sc.dIn) || 1;
    const k = this.ahead(sc.dOut, d) / span;
    return sc.sOut + Math.min(1, k) * (sc.sIn - sc.sOut);
  }

  /** like project(), but always onto the main road */
  projectMain(x: number, z: number, hint = -1): Projection {
    const n = this.samples.length;
    let best = -1;
    let bestD = Infinity;
    let edge = false;
    if (hint >= 0) {
      for (let k = -40; k <= 40; k++) {
        const i = (hint + k + n) % n;
        const s = this.samples[i];
        const dd = (s.x - x) ** 2 + (s.z - z) ** 2;
        if (dd < bestD) {
          bestD = dd;
          best = i;
          edge = k === -40 || k === 40;
        }
      }
    }
    // far from the road, or nearest at the end of the searched stretch: not the real nearest point
    if (best < 0 || edge || bestD > (this.halfWidth * 3) ** 2) {
      for (let i = 0; i < n; i++) {
        const s = this.samples[i];
        const dd = (s.x - x) ** 2 + (s.z - z) ** 2;
        if (dd < bestD) {
          bestD = dd;
          best = i;
        }
      }
    }
    const s = this.samples[best];
    const dx = x - s.x;
    const dz = z - s.z;
    return {
      index: best,
      d: this.wrapD(s.d + dx * s.tx + dz * s.tz),
      lat: dx * s.nx + dz * s.nz,
      sc: -1,
      s: 0,
    };
  }

  /** >1 outside the arena ellipse, <1 inside */
  ovalValue(x: number, z: number) {
    const o = this.oval!;
    return (x / o.a) ** 2 + (z / o.b) ** 2;
  }

  /**
   * Distance from any world point to the track centre line (approximate, capped).
   * In the oval arena the whole inside is road, so the result is 0 there and grows outside the wall.
   */
  distToCenter(x: number, z: number, maxR = 120): number {
    if (this.oval) {
      const k = Math.sqrt(this.ovalValue(x, z));
      if (k <= 1) return 0;
      const r = Math.hypot(x, z);
      return Math.min(maxR, this.halfWidth + r * (1 - 1 / k));
    }
    const near = this.ringNearest(x, z, maxR);
    let best = near.dist;
    // a widened (apex curb) edge counts as road
    if (near.index >= 0 && this.extraL.length) {
      const sm = this.samples[near.index];
      const lat = (x - sm.x) * sm.nx + (z - sm.z) * sm.nz;
      best = Math.max(0, best - this.extraAt(near.index, lat));
    }
    // shortcut roads count as road too (measured as if they were as wide as the main road)
    for (const sc of this.shortcuts) {
      for (const p of sc.pts) {
        const dd = Math.hypot(p.x - x, p.z - z) - (sc.halfWidth - this.halfWidth);
        if (dd < best) best = Math.max(0, dd);
      }
    }
    return Math.min(best, maxR);
  }

  private ringNearest(x: number, z: number, maxR: number): { dist: number; index: number } {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    const r = Math.ceil(maxR / this.cell);
    let best = maxR * maxR;
    let index = -1;
    for (let i = -r; i <= r; i++) {
      for (let k = -r; k <= r; k++) {
        const arr = this.grid.get(this.key(cx + i, cz + k));
        if (!arr) continue;
        for (const idx of arr) {
          const s = this.samples[idx];
          const dd = (s.x - x) ** 2 + (s.z - z) ** 2;
          if (dd < best) {
            best = dd;
            index = idx;
          }
        }
      }
    }
    return { dist: Math.sqrt(best), index };
  }

  inGap(d: number) {
    const g = this.gap;
    return !!g && d > g.gapStart && d < g.gapEnd;
  }

  /** height of the road without its ramps */
  baseAt(d: number) {
    const dd = this.wrapD(d);
    const i = Math.floor(dd / STEP) % this.samples.length;
    const a = this.samples[i].y;
    return a + (this.samples[(i + 1) % this.samples.length].y - a) * (dd / STEP - Math.floor(dd / STEP));
  }

  /** road surface height at track distance d: the road and the ramp of the jump */
  heightAt(d: number) {
    const g = this.gap;
    const base = this.baseAt(d);
    if (!g || d < g.rampStart || d > g.rampEnd) return base;
    const t = (d - g.rampStart) / (g.rampEnd - g.rampStart);
    // gentle curved lip
    return base + g.rampHeight * (t * 0.55 + t * t * 0.45);
  }

  /**
   * Ground height for physics (a pit inside the gap). With `lat` the small launch ramps count too; a
   * point on a shortcut (`sc` >= 0, `s` metres along it) has the shortcut's own height.
   */
  groundAt(d: number, lat?: number, sc = -1, s = 0) {
    if (sc >= 0) return this.scHeight(this.shortcuts[sc], s);
    if (this.inGap(d)) return this.baseAt(d) - PIT;
    return this.heightAt(d) + (lat === undefined ? 0 : this.kickerAt(d, lat));
  }

  /** height of the road itself under a projected point: without ramps and without the pit */
  roadAt(p: Pick<Projection, 'd' | 'sc' | 's'>) {
    return p.sc >= 0 ? this.scHeight(this.shortcuts[p.sc], p.s) : this.baseAt(p.d);
  }

  /** the road under a projected point without the pit: for what flies over it, and to put a car back */
  levelAt(p: Pick<Projection, 'd' | 'lat' | 'sc' | 's'>) {
    if (p.sc >= 0) return this.scHeight(this.shortcuts[p.sc], p.s);
    return this.inGap(p.d) ? this.baseAt(p.d) : this.heightAt(p.d) + this.kickerAt(p.d, p.lat);
  }

  /** height of a shortcut's road `s` metres along it */
  scHeight(sc: Shortcut, s: number) {
    const k = Math.max(0, Math.min(sc.pts.length - 1, s / STEP));
    const i = Math.min(sc.pts.length - 2, Math.floor(k));
    return sc.pts[i].y + (sc.pts[i + 1].y - sc.pts[i].y) * (k - i);
  }

  /** how steeply the ground climbs along the road under a projected point, with or without the ramps on it */
  slopeAt(p: Pick<Projection, 'd' | 'lat' | 'sc' | 's'>, ramps = true) {
    if (p.sc >= 0) {
      const sc = this.shortcuts[p.sc];
      return (this.scHeight(sc, p.s + 3) - this.scHeight(sc, p.s - 3)) / 6;
    }
    const g = this.gap;
    let slope = this.samples[Math.round(this.wrapD(p.d) / STEP) % this.samples.length].slope;
    if (!ramps) return slope;
    if (g && p.d >= g.rampStart && p.d <= g.rampEnd) {
      const len = g.rampEnd - g.rampStart;
      slope += (g.rampHeight * (0.55 + (0.9 * (p.d - g.rampStart)) / len)) / len;
    }
    for (const k of this.kickers) {
      const t = this.ahead(k.d, p.d);
      if (t <= k.len && Math.abs(p.lat - k.lat) <= k.width / 2) slope += (k.height * (0.5 + t / k.len)) / k.len;
    }
    return slope;
  }

  /** the same as a direction: metres up per metre towards +x and +z */
  gradeAt<T extends { gx: number; gz: number }>(p: Projection, out: T): T {
    const slope = this.oval ? 0 : this.slopeAt(p);
    const at = p.sc >= 0 ? this.scPoint(this.shortcuts[p.sc], p.s) : this.samples[p.index];
    out.gx = slope * at.tx;
    out.gz = slope * at.tz;
    return out;
  }

  /** the tunnel over the road at this distance, -1 = open sky */
  tunnelAt(d: number, margin = 0) {
    const dd = this.wrapD(d);
    return this.tunnels.findIndex((t) => dd > t.d0 - margin && dd < t.d1 + margin);
  }

  /**
   * The road climbs and falls in a few long waves around the lap. It is laid by its slope, so it can be
   * exactly level where the track needs that: on the starting grid, at the jump and where a shortcut
   * leaves or joins it.
   */
  private layHeights(seed: number, relief: number) {
    const n = this.samples.length;
    const L = this.length;
    const rng = makeRng(seed * 31 + 7);
    const level: [number, number][] = [[-GRID_CLEAR - 20, 90]];
    const g = this.gap;
    if (g) level.push([g.rampStart - 60, g.gapEnd + 80]);
    for (const sc of this.shortcuts) level.push([sc.dOut - sc.sOut - 12, sc.dOut + 45], [sc.dIn - 45, sc.dIn + (sc.length - sc.sIn) + 12]);
    // 0 in a level stretch, 1 from 70 m away from it
    const free = this.samples.map((s) => {
      let k = 1;
      for (const [a, b] of level) {
        const into = this.ahead(a, s.d);
        const gap = into <= b - a ? 0 : Math.min(into - (b - a), this.ahead(s.d, a));
        k = Math.min(k, gap / 70);
      }
      return k * k * (3 - 2 * k);
    });
    const waves = [1, 2, 3, 4, 5].map((k) => ({ k, a: rng.range(0.5, 1) / (k < 2 ? 1.6 : 1), p: rng.range(0, Math.PI * 2) }));
    const slope = this.samples.map((s, i) => free[i] * waves.reduce((v, w) => v + w.a * Math.cos((w.k * s.d * 2 * Math.PI) / L + w.p), 0));
    // around the lap the road must come back to where it started
    const sum = slope.reduce((a, b) => a + b, 0) / free.reduce((a, b) => a + b, 0);
    for (let i = 0; i < n; i++) slope[i] -= sum * free[i];
    const y = new Float64Array(n);
    for (let i = 1; i < n; i++) y[i] = y[i - 1] + ((slope[i - 1] + slope[i]) / 2) * STEP;
    const low = Math.min(...y);
    const scale = Math.min(relief / (Math.max(...y) - low || 1), MAX_SLOPE / Math.max(...slope.map(Math.abs), 1e-9));
    const br = this.bridge;
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      s.y = (y[i] - low) * scale;
      if (!br) continue;
      let off = s.d - (br.d0 + br.d1) / 2;
      if (off > L / 2) off -= L;
      if (off < -L / 2) off += L;
      if (Math.abs(off) < BRIDGE_REACH) s.y += BRIDGE_RISE * Math.cos((off / BRIDGE_REACH) * (Math.PI / 2)) ** 2;
    }
    for (let i = 0; i < n; i++) this.samples[i].slope = (this.samples[(i + 1) % n].y - this.samples[(i - 1 + n) % n].y) / (2 * STEP);
    // a shortcut climbs from one end to the other where the island keeps the two roads apart
    for (const sc of this.shortcuts) {
      const from = (this.nose(sc, 'out')?.s ?? sc.sOut + 30) + 4;
      const to = (this.nose(sc, 'in')?.s ?? sc.sIn - 30) - 4;
      const a = this.baseAt(sc.dOut);
      const b = this.baseAt(sc.dIn);
      for (const p of sc.pts) {
        const k = Math.max(0, Math.min(1, (p.s - from) / Math.max(1, to - from)));
        p.y = a + (b - a) * k * k * (3 - 2 * k);
      }
      sc.gate.y = this.scHeight(sc, sc.gate.s);
    }
    for (const b of this.barriers) b.y = this.baseAt(b.d);
  }

  /** height of a launch ramp under a point (0 = none) */
  kickerAt(d: number, lat: number) {
    for (const k of this.kickers) {
      const t = this.ahead(k.d, d);
      if (t > k.len || Math.abs(lat - k.lat) > k.width / 2) continue;
      const u = t / k.len;
      return k.height * (u * 0.5 + u * u * 0.5);
    }
    return 0;
  }

  /** where the straightest `len` metres away from the start begin */
  private straightest(len: number) {
    let best = this.length * 0.45;
    let bestScore = Infinity;
    for (let d = 260; d < this.length - 260 - len + 140; d += STEP * 2) {
      let score = 0;
      for (let k = 0; k <= len; k += STEP * 2) score += Math.abs(this.sampleAt(d + k).curv);
      if (score < bestScore) {
        bestScore = score;
        best = d;
      }
    }
    return best;
  }

  private placeFeatures(map: MapDef) {
    const rng = makeRng(map.seed);
    if (this.oval) {
      this.placeArenaFeatures(rng);
      return;
    }
    const L = this.length;
    const hw = this.halfWidth;
    const occupied: [number, number][] = [];
    const free = (d0: number, d1: number) =>
      occupied.every(([a, b]) => d1 < a || d0 > b) && d0 > 60 && d1 < L - 40;
    const occupy = (d0: number, d1: number) => occupied.push([d0, d1]);
    /** clear of the starting grid (GRID_CLEAR); the arena has no grid on the road */
    const clearOfGrid = (d1: number) => this.arena || d1 < L - GRID_CLEAR;

    if (!this.arena) {
      // ---- the jump over the river
      const rampStart = (map.jump ?? this.straightest(JUMP_STRAIGHT)) + 40;
      const gapStart = rampStart + RAMP_LEN;
      this.gap = { rampStart, rampEnd: gapStart, gapStart, gapEnd: gapStart + GAP_LEN, rampHeight: RAMP_H };
      occupy(rampStart - 45, this.gap.gapEnd + 35);
      // the one boost strip before the ramp, to help clear the river
      this.boosts.push({ d: rampStart - 34, lat: 0, len: 14, width: hw * 1.1 });

      // ---- shortcuts (their entry / exit zones stay clear of everything else)
      for (const [d0, d1] of map.shortcuts ?? []) {
        if (!free(d0 - 30, d0 + 20) || !free(d1 - 20, d1 + 30)) continue;
        const sc = this.buildShortcut(d0, d1);
        if (!sc) continue;
        this.shortcuts.push(sc);
        occupy(sc.dOut - 45, sc.dOut + 25);
        occupy(sc.dIn - 25, sc.dIn + 40);
      }

      // ---- the bridge and the tunnels
      if (map.river) this.bridge = { d0: map.river.bridge - BRIDGE_HALF, d1: map.river.bridge + BRIDGE_HALF };
      for (const [d0, d1] of map.tunnels ?? []) this.tunnels.push({ d0, d1 });

      // ---- launch ramps on straights: a fun jump with a little boost on landing
      const want = 3;
      for (let d = 160 + rng.range(0, 120); d < L - 160 && this.kickers.length < want; d += rng.range(260, 420)) {
        // straight from the ramp to well past the landing, under the open sky
        let straight = true;
        for (let k = -10; k <= 80; k += STEP * 2) if (Math.abs(this.sampleAt(d + k).curv) > 0.006) straight = false;
        for (const t of this.tunnels) if (d > t.d0 - 120 && d < t.d1 + 25) straight = false;
        if (this.bridge && d > this.bridge.d0 - 90 && d < this.bridge.d1 + 20) straight = false;
        if (!straight || !free(d - 20, d + 70)) continue;
        const side = this.kickers.length % 2 ? 1 : -1;
        this.kickers.push({ d, len: 9, lat: side * hw * 0.42, width: hw * 0.78, height: 1.7 });
        occupy(d - 25, d + 80);
      }
    }

    // ---- item box rows
    const rowEvery = this.arena ? 110 : 260;
    for (let d = this.arena ? 40 : 150; d < L - 60; d += rowEvery + rng.range(-30, 30)) {
      if (!free(d - 8, d + 8) || !clearOfGrid(d + 8)) continue;
      this.itemRows.push(d);
      occupy(d - 25, d + 25);
    }

    // ---- boost pads
    const boostEvery = this.arena ? 160 : 210;
    for (let d = 120; d < L - 60; d += boostEvery + rng.range(-40, 40)) {
      const len = 14;
      if (!free(d - 4, d + len + 4)) continue;
      // only where the road stays fairly straight well past the pad (the boost lasts ~2 s and the
      // extra speed takes as long again to fade), and not right before a shortcut: its narrow
      // entrance cannot be taken at boost speed
      let bend = 0;
      if (!this.arena) for (let k = -10; k <= len + 160; k += STEP * 2) bend = Math.max(bend, Math.abs(this.sampleAt(d + k).curv));
      if (bend > 0.014 || this.shortcuts.some((sc) => this.ahead(d, sc.dOut - sc.sOut) < 160)) continue;
      // the stretch before the jump keeps its own strip only
      if (this.gap && this.ahead(d, this.gap.rampStart) < PAD_FREE) continue;
      // (the random offset is drawn first: the rest of the track keeps its random sequence)
      const lat = rng.range(-hw * 0.5, hw * 0.5);
      if (!clearOfGrid(d + len + 4)) continue;
      this.boosts.push({ d, lat, len, width: 9 });
      occupy(d - 10, d + len + 10);
    }

    // ---- barricades (leave a clear lane every time)
    const barEvery = this.arena ? 95 : 170;
    for (let d = 200; d < L - 80; d += barEvery + rng.range(-40, 40)) {
      if (!free(d - 6, d + 6) || !clearOfGrid(d + 6) || this.tunnelAt(d, 25) >= 0) continue;
      const count = this.arena ? rng.int(1, 2) : rng.int(1, 2);
      const lanes = [-0.55, 0, 0.55];
      const used = new Set<number>();
      for (let c = 0; c < count; c++) {
        let li = rng.int(0, 2);
        if (used.has(li)) li = (li + 1) % 3;
        used.add(li);
        const lat = lanes[li] * hw + rng.range(-2, 2);
        const s = this.sampleAt(d);
        this.barriers.push({
          d,
          lat,
          width: rng.pick([7, 8, 9]),
          depth: 2.2,
          x: s.x + s.nx * lat,
          z: s.z + s.nz * lat,
          y: 0,
          tx: s.tx,
          tz: s.tz,
          brokenT: 0,
        });
      }
      occupy(d - 30, d + 30);
    }
    this.boosts.sort((a, b) => a.d - b.d);
    if (!this.arena) this.placeApexCurbs();
  }

  /**
   * Wide curbs on the inside of tight corners: the wall there moves out by up to APEX_MAX metres,
   * so a brave driver can cut the corner over the rumble strip (it shakes and costs a little speed).
   */
  private placeApexCurbs() {
    const n = this.samples.length;
    const raw = new Float32Array(n);
    const side = new Int8Array(n);
    for (let i = 0; i < n; i++) {
      const a = this.samples[(i - 4 + n) % n];
      const b = this.samples[(i + 4) % n];
      const s = this.samples[i];
      // the tangent turns towards the inside of the corner
      const turn = (b.tx - a.tx) * s.nx + (b.tz - a.tz) * s.nz;
      side[i] = turn > 0 ? 1 : -1;
      raw[i] = Math.max(0, Math.min(1, (Math.abs(s.curv) - 0.0085) / 0.011)) * APEX_MAX;
    }
    const blocked = (d: number) => {
      if (d < 50 || d > this.length - 70) return true;
      const g = this.gap;
      if (g && d > g.rampStart - 30 && d < g.gapEnd + 30) return true;
      // tunnels and the bridge have straight sides
      if (this.tunnelAt(d, 12) >= 0 || (this.bridge && d > this.bridge.d0 - 14 && d < this.bridge.d1 + 14)) return true;
      for (const sc of this.shortcuts) {
        if (this.ahead(sc.dOut - 45, d) < 75 || this.ahead(sc.dIn - 35, d) < 75) return true;
      }
      return false;
    };
    // next to a blocked stretch the curb fades out over ~30 m (a sudden step would be a wall corner)
    const fade = new Float32Array(n).fill(1e9);
    for (let i = 0; i < n; i++) if (blocked(this.samples[i].d)) fade[i] = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < 2 * n; i++) {
        const a = i % n;
        const b = (i + 1) % n;
        fade[b] = Math.min(fade[b], fade[a] + STEP);
      }
      for (let i = 2 * n; i > 0; i--) {
        const a = i % n;
        const b = (i - 1) % n;
        fade[b] = Math.min(fade[b], fade[a] + STEP);
      }
    }
    // smooth along the road: a curb grows and shrinks gently over ~30 m
    this.extraL = new Float32Array(n);
    this.extraR = new Float32Array(n);
    const W = 12;
    for (let i = 0; i < n; i++) {
      if (fade[i] <= 0) continue;
      const k = Math.min(1, fade[i] / 30);
      let sumL = 0;
      let sumR = 0;
      for (let k = -W; k <= W; k++) {
        const j = (i + k + n) % n;
        const w = 1 - Math.abs(k) / (W + 1);
        if (side[j] > 0) sumR += raw[j] * w;
        else sumL += raw[j] * w;
      }
      const norm = W + 1;
      this.extraL[i] = Math.min(APEX_MAX, sumL / norm) * k;
      this.extraR[i] = Math.min(APEX_MAX, sumR / norm) * k;
      // tiny curbs are dropped, without leaving a step where they end
      this.extraL[i] = (Math.max(0, this.extraL[i] - 0.35) * APEX_MAX) / (APEX_MAX - 0.35);
      this.extraR[i] = (Math.max(0, this.extraR[i] - 0.35) * APEX_MAX) / (APEX_MAX - 0.35);
    }
  }

  /** nearest main-road sample to a point (any part of the track) */
  private nearestSample(x: number, z: number): number {
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    let best = -1;
    let bd = Infinity;
    for (let r = 1; r <= 6 && best < 0; r += 2) {
      for (let i = -r; i <= r; i++) {
        for (let k = -r; k <= r; k++) {
          const arr = this.grid.get(this.key(cx + i, cz + k));
          if (!arr) continue;
          for (const idx of arr) {
            const s = this.samples[idx];
            const dd = (s.x - x) ** 2 + (s.z - z) ** 2;
            if (dd < bd) {
              bd = dd;
              best = idx;
            }
          }
        }
      }
    }
    if (best < 0) {
      for (let i = 0; i < this.samples.length; i++) {
        const s = this.samples[i];
        const dd = (s.x - x) ** 2 + (s.z - z) ** 2;
        if (dd < bd) {
          bd = dd;
          best = i;
        }
      }
    }
    return best;
  }

  /**
   * A smooth side road from main-road distance d0 to d1 across the inside of the bend between them,
   * or null when it would not be a good one (too tight, not shorter, or too close to another part
   * of the track).
   */
  buildShortcut(d0: number, d1: number): Shortcut | null {
    const hw = this.halfWidth;
    const a = this.sampleAt(d0);
    const b = this.sampleAt(d1);
    const h0 = Math.atan2(a.tx, a.tz);
    const h1 = Math.atan2(b.tx, b.tz);
    let turn = h1 - h0;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    if (Math.abs(turn) < 0.8 || Math.abs(turn) > 2.9) return null;
    // the bend turns towards -normal when the heading angle grows
    const side: 1 | -1 = turn > 0 ? -1 : 1;
    const A = this.pointAt(d0, side * hw * 0.3);
    const B = this.pointAt(d1, side * hw * 0.3);
    const chord = Math.hypot(B.x - A.x, B.z - A.z);
    const span = this.ahead(d0, d1);
    if (chord > span * 0.8 || chord < 50) return null;
    const k = chord * 0.36;
    const P0 = [A.x, A.z];
    const P1 = [A.x + a.tx * k, A.z + a.tz * k];
    const P2 = [B.x - b.tx * k, B.z - b.tz * k];
    const P3 = [B.x, B.z];
    // dense Bézier, then resampled every STEP metres
    const dense: [number, number][] = [];
    const N = 240;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const u = 1 - t;
      dense.push([
        u * u * u * P0[0] + 3 * u * u * t * P1[0] + 3 * u * t * t * P2[0] + t * t * t * P3[0],
        u * u * u * P0[1] + 3 * u * u * t * P1[1] + 3 * u * t * t * P2[1] + t * t * t * P3[1],
      ]);
    }
    const cum = [0];
    for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
    const length = cum[cum.length - 1];
    if (length > span * 0.87 || span - length < 35) return null;
    const pts: ShortcutPoint[] = [];
    let j = 0;
    for (let s = 0; s <= length + 1e-6; s += STEP) {
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
      const x = dense[j][0] + (dense[j + 1][0] - dense[j][0]) * t;
      const z = dense[j][1] + (dense[j + 1][1] - dense[j][1]) * t;
      pts.push({ x, z, y: 0, tx: 0, tz: 0, nx: 0, nz: 0, s });
    }
    for (let i = 0; i < pts.length; i++) {
      const p = pts[Math.max(0, i - 1)];
      const q = pts[Math.min(pts.length - 1, i + 1)];
      let tx = q.x - p.x;
      let tz = q.z - p.z;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      pts[i].tx = tx;
      pts[i].tz = tz;
      pts[i].nx = -tz;
      pts[i].nz = tx;
    }
    // no hairpins on the side road itself
    for (let i = 3; i < pts.length - 3; i++) {
      const p = pts[i - 3];
      const q = pts[i + 3];
      let da = Math.atan2(q.tx, q.tz) - Math.atan2(p.tx, p.tz);
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      if (Math.abs(da) / (6 * STEP) > 1 / 32) return null;
    }
    // where it leaves and rejoins the main road; in between it must keep clear of every part of the track
    const band = hw + CURB_W + 0.5;
    const clear = hw + CURB_W + SC_HALF + SC_CURB + 4;
    let sOut = -1;
    let sIn = -1;
    let dOut = 0;
    let dIn = 0;
    for (const p of pts) {
      const i = this.nearestSample(p.x, p.z);
      const sm = this.samples[i];
      const lat = (p.x - sm.x) * sm.nx + (p.z - sm.z) * sm.nz;
      const dist = Math.hypot(p.x - sm.x, p.z - sm.z);
      const inBand = Math.abs(lat) < band && dist < band + 2;
      if (!inBand) {
        if (sOut < 0) {
          sOut = p.s;
          dOut = this.wrapD(sm.d + (p.x - sm.x) * sm.tx + (p.z - sm.z) * sm.tz);
        }
        sIn = p.s;
        dIn = this.wrapD(sm.d + (p.x - sm.x) * sm.tx + (p.z - sm.z) * sm.tz);
      } else if (sOut >= 0 && p.s < length - 40) {
        // came back onto the road in the middle: not a clean shortcut
        return null;
      }
    }
    if (sOut < 0 || sIn - sOut < 30) return null;
    for (const p of pts) {
      if (p.s < sOut + 26 || p.s > sIn - 26) continue;
      const i = this.nearestSample(p.x, p.z);
      const sm = this.samples[i];
      if (Math.hypot(p.x - sm.x, p.z - sm.z) < clear) return null;
    }
    // the merge zones must touch the road near d0 / d1, not some other part of the track
    if (this.ahead(d0 - 30, dOut) > 150 || this.ahead(dIn, d1 + 30) > 150) return null;
    // the island side at each end: the wall that leaves the main road last / rejoins it first
    const wallOff = (p: ShortcutPoint, side: number) => {
      const x = p.x + p.nx * side * (SC_HALF + SC_CURB);
      const z = p.z + p.nz * side * (SC_HALF + SC_CURB);
      const sm = this.samples[this.nearestSample(x, z)];
      return Math.abs((x - sm.x) * sm.nx + (z - sm.z) * sm.nz) > hw + CURB_W;
    };
    const firstOff = (side: number) => pts.find((p) => wallOff(p, side))?.s ?? 0;
    const lastOff = (side: number) => [...pts].reverse().find((p) => wallOff(p, side))?.s ?? length;
    const islandOut: 1 | -1 = firstOff(1) > firstOff(-1) ? 1 : -1;
    const islandIn: 1 | -1 = lastOff(1) < lastOff(-1) ? 1 : -1;
    // the thin wall closes the entrance right behind the main road's wall line
    const g = this.scPointAt(pts, sOut + 3);
    const sc: Shortcut = {
      pts,
      length,
      halfWidth: SC_HALF,
      side,
      sOut,
      sIn,
      dOut,
      dIn,
      saves: span - length,
      islandOut,
      islandIn,
      gate: { x: g.x, z: g.z, y: 0, tx: g.tx, tz: g.tz, width: (SC_HALF + SC_CURB) * 2, s: sOut + 3, brokenT: 0 },
    };
    return sc;
  }

  private scPointAt(pts: ShortcutPoint[], s: number) {
    return pts[Math.max(0, Math.min(pts.length - 1, Math.round(s / STEP)))];
  }

  /** every good shortcut across a bend, the one that saves most first (for scripts/tracks.ts) */
  findShortcuts(): [number, number][] {
    const found: [number, number, number][] = [];
    for (let d0 = 140; d0 < this.length - 220; d0 += 10) {
      for (let span = 150; span <= 800 && d0 + span <= this.length - 90; span += 10) {
        const sc = this.buildShortcut(d0, d0 + span);
        // (one that saves more would decide the race)
        if (sc && sc.saves < 200) found.push([d0, d0 + span, sc.saves]);
      }
    }
    return found.sort((p, q) => q[2] - p[2]).map(([a, b]) => [a, b]);
  }

  /** Oval arena: boxes, pads and barricades scattered over the whole floor */
  private placeArenaFeatures(rng: ReturnType<typeof makeRng>) {
    const o = this.oval!;
    const taken: [number, number, number][] = [];
    const freeSpot = (x: number, z: number, r: number) =>
      this.ovalValue(x, z) < 0.78 && taken.every(([tx, tz, tr]) => (tx - x) ** 2 + (tz - z) ** 2 > (tr + r) ** 2);
    // item boxes in rings + centre cluster
    for (const [rx, count] of [[0.25, 6], [0.55, 10], [0.8, 14]] as const) {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + rx;
        const x = Math.cos(a) * o.a * rx;
        const z = Math.sin(a) * o.b * rx;
        this.arenaBoxes.push({ x, z });
        taken.push([x, z, 4]);
      }
    }
    // boost pads pointing around the oval
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const x = Math.cos(a) * o.a * 0.68;
      const z = Math.sin(a) * o.b * 0.68;
      if (!freeSpot(x, z, 7)) continue;
      const heading = Math.atan2(-Math.sin(a) * o.a, Math.cos(a) * o.b);
      const pr = this.project(x, z);
      this.boosts.push({ d: pr.d, lat: pr.lat, len: 12, width: 8, x, z, heading });
      taken.push([x, z, 8]);
    }
    // barricades scattered as cover
    let tries = 0;
    while (this.barriers.length < 14 && tries++ < 400) {
      const x = rng.range(-o.a, o.a);
      const z = rng.range(-o.b, o.b);
      if (!freeSpot(x, z, 7) || Math.hypot(x, z) < 22) continue;
      const ang = rng.range(0, Math.PI);
      const pr = this.project(x, z);
      this.barriers.push({ d: pr.d, lat: pr.lat, width: rng.pick([7, 8, 9]), depth: 2.2, x, z, y: 0, tx: Math.sin(ang), tz: Math.cos(ang), brokenT: 0 });
      taken.push([x, z, 7]);
    }
  }
}
