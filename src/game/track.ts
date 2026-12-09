import * as THREE from 'three';
import type { MapDef } from '../data/maps';
import { makeRng } from './rng';

export interface TrackSample {
  x: number;
  z: number;
  /** unit tangent (driving direction) */
  tx: number;
  tz: number;
  /** unit normal pointing to the driver's right */
  nx: number;
  nz: number;
  d: number;
  /** signed curvature (1 / radius) */
  curv: number;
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
  gate: { x: number; z: number; tx: number; tz: number; width: number; s: number; brokenT: number };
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

export const STEP = 2;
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
const TRACK_SCALE = 0.82;
const SMOOTH_ITER = 500;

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
  /** extra drivable width per sample on the left (lat < 0) and right (lat > 0) edge: apex curbs */
  extraL: Float32Array = new Float32Array(0);
  extraR: Float32Array = new Float32Array(0);
  private grid = new Map<string, number[]>();
  private readonly cell = 24;

  constructor(map: MapDef) {
    this.halfWidth = map.width / 2;
    this.arena = !!map.arena;
    this.oval = map.oval ?? null;
    const scale = this.oval ? 1 : TRACK_SCALE;
    const curve = new THREE.CatmullRomCurve3(
      map.points.map(([x, z]) => new THREE.Vector3(x * scale, 0, z * scale)),
      true,
      'centripetal',
    );
    // dense sampling, then a light smoothing pass to iron out any tight spots
    const dense = curve.getSpacedPoints(1600).slice(0, -1).map((p) => [p.x, p.z] as [number, number]);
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
        tx: 0, tz: 0, nx: 0, nz: 0,
        d: i * STEP,
        curv: 0,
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

    this.placeFeatures(map.seed, map.shortcuts ?? []);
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

  /** road surface height at track distance d */
  heightAt(d: number) {
    const g = this.gap;
    if (!g) return 0;
    if (d >= g.rampStart && d <= g.rampEnd) {
      const t = (d - g.rampStart) / (g.rampEnd - g.rampStart);
      // gentle curved lip
      return g.rampHeight * (t * 0.55 + t * t * 0.45);
    }
    return 0;
  }

  /** ground height for physics (pit inside the gap); with `lat` the small launch ramps count too */
  groundAt(d: number, lat?: number) {
    if (this.inGap(d)) return -80;
    const h = this.heightAt(d);
    return lat === undefined ? h : Math.max(h, this.kickerAt(d, lat));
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

  /** World-space rectangle of the chasm, used to cut the ground and keep decor out */
  chasmRect() {
    const g = this.gap;
    if (!g) return null;
    const mid = (g.gapStart + g.gapEnd) / 2;
    const s = this.sampleAt(mid);
    return {
      cx: s.x,
      cz: s.z,
      tx: s.tx,
      tz: s.tz,
      nx: s.nx,
      nz: s.nz,
      halfLen: (g.gapEnd - g.gapStart) / 2,
      halfWide: 150,
    };
  }

  inChasm(x: number, z: number, margin = 0) {
    const c = this.chasmRect();
    if (!c) return false;
    const dx = x - c.cx;
    const dz = z - c.cz;
    const a = dx * c.tx + dz * c.tz;
    const b = dx * c.nx + dz * c.nz;
    return Math.abs(a) < c.halfLen + margin && Math.abs(b) < c.halfWide + margin;
  }

  private placeFeatures(seed: number, shortcutHints: [number, number][]) {
    const rng = makeRng(seed);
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
      // ---- the jump: find the straightest window away from the start
      const windowLen = 140;
      let bestStart = L * 0.45;
      let bestScore = Infinity;
      for (let d = 260; d < L - 260; d += STEP * 2) {
        let score = 0;
        for (let k = 0; k <= windowLen; k += STEP * 2) score += Math.abs(this.sampleAt(d + k).curv);
        if (score < bestScore) {
          bestScore = score;
          bestStart = d;
        }
      }
      const rampStart = bestStart + 40;
      const rampLen = 18;
      const gapLen = 15;
      this.gap = {
        rampStart,
        rampEnd: rampStart + rampLen,
        gapStart: rampStart + rampLen,
        gapEnd: rampStart + rampLen + gapLen,
        rampHeight: 3.4,
      };
      occupy(rampStart - 45, rampStart + rampLen + gapLen + 35);
      // boost pad right before the ramp to help clear the cliff
      this.boosts.push({ d: rampStart - 34, lat: 0, len: 14, width: hw * 1.1 });
    }

    if (!this.arena) {
      // ---- shortcuts (their entry / exit zones stay clear of everything else)
      for (const [d0, d1] of shortcutHints) {
        if (!free(d0 - 30, d0 + 20) || !free(d1 - 20, d1 + 30)) continue;
        const sc = this.buildShortcut(d0, d1);
        if (!sc) continue;
        this.shortcuts.push(sc);
        occupy(sc.dOut - 45, sc.dOut + 25);
        occupy(sc.dIn - 25, sc.dIn + 40);
      }

      // ---- launch ramps on straights: a fun jump with a little boost on landing
      const want = 3;
      for (let d = 160 + rng.range(0, 120); d < L - 160 && this.kickers.length < want; d += rng.range(260, 420)) {
        // straight from the ramp to well past the landing
        let straight = true;
        for (let k = -10; k <= 70; k += STEP * 2) if (Math.abs(this.sampleAt(d + k).curv) > 0.006) straight = false;
        if (!straight || !free(d - 20, d + 60)) continue;
        const side = this.kickers.length % 2 ? 1 : -1;
        this.kickers.push({ d, len: 9, lat: side * hw * 0.42, width: hw * 0.78, height: 1.7 });
        occupy(d - 25, d + 70);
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
      // (the random offset is drawn first: the rest of the track keeps its random sequence)
      const lat = rng.range(-hw * 0.5, hw * 0.5);
      if (!clearOfGrid(d + len + 4)) continue;
      this.boosts.push({ d, lat, len, width: 9 });
      occupy(d - 10, d + len + 10);
    }

    // ---- barricades (leave a clear lane every time)
    const barEvery = this.arena ? 95 : 170;
    for (let d = 200; d < L - 80; d += barEvery + rng.range(-40, 40)) {
      if (!free(d - 6, d + 6) || !clearOfGrid(d + 6)) continue;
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
    if (length > span * 0.82 || span - length < 35) return null;
    const pts: ShortcutPoint[] = [];
    let j = 0;
    for (let s = 0; s <= length + 1e-6; s += STEP) {
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
      const x = dense[j][0] + (dense[j + 1][0] - dense[j][0]) * t;
      const z = dense[j][1] + (dense[j + 1][1] - dense[j][1]) * t;
      pts.push({ x, z, tx: 0, tz: 0, nx: 0, nz: 0, s });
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
    if (this.ahead(d0 - 30, dOut) > 120 || this.ahead(dIn, d1 + 30) > 120) return null;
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
      gate: { x: g.x, z: g.z, tx: g.tx, tz: g.tz, width: (SC_HALF + SC_CURB) * 2, s: sOut + 3, brokenT: 0 },
    };
    return sc;
  }

  private scPointAt(pts: ShortcutPoint[], s: number) {
    return pts[Math.max(0, Math.min(pts.length - 1, Math.round(s / STEP)))];
  }

  /** searches the bends for good shortcuts (offline tool: the results are stored in the map data) */
  findShortcuts(max = 2): [number, number][] {
    const L = this.length;
    const found: [number, number, number][] = [];
    for (let d0 = 140; d0 < L - 220; d0 += 10) {
      for (let span = 150; span <= 460; span += 10) {
        const d1 = d0 + span;
        if (d1 > L - 90) break;
        const sc = this.buildShortcut(d0, d1);
        if (sc) found.push([d0, d1, sc.saves]);
      }
    }
    found.sort((p, q) => q[2] - p[2]);
    const out: [number, number][] = [];
    for (const [d0, d1] of found) {
      if (out.length >= max) break;
      if (out.some(([a, b]) => !(d1 + 80 < a || d0 - 80 > b))) continue;
      const g = this.gap;
      if (g && !(d1 + 60 < g.rampStart || d0 - 40 > g.gapEnd)) continue;
      out.push([d0, d1]);
    }
    return out.sort((p, q) => p[0] - q[0]);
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
      this.barriers.push({ d: pr.d, lat: pr.lat, width: rng.pick([7, 8, 9]), depth: 2.2, x, z, tx: Math.sin(ang), tz: Math.cos(ang), brokenT: 0 });
      taken.push([x, z, 7]);
    }
  }
}
