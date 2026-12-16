/**
 * The land around the track: a lattice of heights that follows the road where it is close to it, with the
 * river, the sea, lakes and the hills the tunnels run through, and a coarse ring of far land to the horizon.
 */
import * as THREE from 'three';
import type { MapDef } from '../../data/maps';
import { CURB_W, type Track } from '../track';
import type { ThemeId } from '../types';
import { Noise, mix, smooth } from './noise';
import { riverOf, type RiverPoint } from './river';
import type { Steps } from './steps';

export const CELL = 4;
/** the lattice reaches this far from the middle of the map */
export const HALF = 600;
const N = (HALF * 2) / CELL + 1;
/** the water lies this far below the lowest road */
const WATER = 7;
const FAR_AWAY = 999;
/** the roof of a tunnel: how high the ground above it starts, how thick the wall around its mouth is */
export const ROOF = 12;
export const MOUTH = 7;

export type TunnelKind = 'rock' | 'box' | 'hall';

interface Form {
  /** hills between the roads (m) and their size (m) */
  hills: number;
  size: number;
  /** the sea lies in this direction (degrees, 0 = +z, 90 = +x) */
  sea?: number;
  /** height of the far land */
  far: (n: Noise, x: number, z: number, r: number) => number;
  tunnel: TunnelKind;
  /** pavement this far behind the walls */
  pave: number;
  lakes?: number;
  rock?: number;
}

const mountains = (top: number, size: number, from = 700) => (n: Noise, x: number, z: number, r: number) => smooth(from, from + 900, r) * n.ridge(x / size, z / size, 5) ** 1.5 * top + n.fbm(x / 300, z / 300, 3) * 14;
const flat = (n: Noise, x: number, z: number) => n.fbm(x / 400, z / 400, 2) * 3;
/** mountains only in one direction */
const range = (deg: number, top: number, size: number) => {
  const a = (deg * Math.PI) / 180;
  const ridge = mountains(top, size, 1100);
  return (n: Noise, x: number, z: number, r: number) => flat(n, x, z) + ridge(n, x, z, r) * smooth(0.1, 0.8, (x * Math.sin(a) + z * Math.cos(a)) / (r || 1));
};

export const FORMS: Record<ThemeId, Form> = {
  tashkent: { hills: 1.5, size: 130, far: range(40, 620, 620), tunnel: 'box', pave: 13 },
  tokyo: {
    hills: 1,
    size: 120,
    // one great volcano above the roofs
    far: (n, x, z) => {
      const r = Math.hypot(x + 1500, z - 1900);
      return flat(n, x, z) + 780 * Math.exp(-r / 430) + (r < 1100 ? n.ridge(x / 140, z / 140, 3) * 26 * smooth(1100, 300, r) : 0);
    },
    tunnel: 'box',
    pave: 16,
  },
  nature: { hills: 13, size: 150, far: (n, x, z, r) => mountains(430, 760)(n, x, z, r) + n.fbm(x / 420, z / 420, 4) * 70 * smooth(560, 1000, r) + 10, tunnel: 'rock', pave: 0, lakes: 3 },
  miami: { hills: 0.8, size: 120, sea: 90, far: flat, tunnel: 'box', pave: 15 },
  dubai: { hills: 2.5, size: 90, sea: 300, far: (n, x, z) => n.ridge(x / 260, z / 260, 2) * 16, tunnel: 'box', pave: 12 },
  alpine: { hills: 22, size: 170, far: (n, x, z, r) => mountains(1050, 820, 480)(n, x, z, r) + 12, tunnel: 'rock', pave: 0, lakes: 1, rock: 0.25 },
  la: { hills: 5, size: 160, sea: 250, far: (n, x, z, r) => range(40, 420, 640)(n, x, z, r) + smooth(650, 1200, r) * smooth(-0.1, 0.7, (x * 0.64 + z * 0.77) / (r || 1)) * (60 + n.fbm(x / 260, z / 260, 4) * 90), tunnel: 'rock', pave: 9 },
  desert: {
    hills: 8,
    size: 120,
    // table mountains: steep sides, flat tops
    far: (n, x, z, r) => smooth(560, 800, r) * (smooth(0.16, 0.3, n.fbm(x / 420, z / 420, 3, 0.4)) * 150 + smooth(0.36, 0.44, n.fbm(x / 420, z / 420, 3, 0.4)) * 80) + n.fbm(x / 130, z / 130, 3) * 9 + 6,
    tunnel: 'rock',
    pave: 0,
    rock: 0.1,
  },
  forest: { hills: 12, size: 130, far: (n, x, z, r) => mountains(260, 620)(n, x, z, r) + n.fbm(x / 300, z / 300, 4) * 60 * smooth(560, 900, r) + 12, tunnel: 'rock', pave: 0, lakes: 1 },
  coast: { hills: 12, size: 140, sea: 85, far: (n, x, z, r) => mountains(420, 700, 620)(n, x, z, r) + 14, tunnel: 'rock', pave: 0, rock: 0.12 },
  industrial: { hills: 0.8, size: 120, sea: 180, far: flat, tunnel: 'hall', pave: 22 },
  snowcity: { hills: 3, size: 130, far: range(330, 560, 600), tunnel: 'box', pave: 14 },
};

export class Land {
  readonly h = new Float32Array(N * N);
  /** metres from the walls of the nearest road (negative: on it), tunnels included */
  readonly dist = new Float32Array(N * N).fill(FAR_AWAY);
  /** metres from the edge of the water of the river, a lake or the sea (negative: in it) */
  readonly shore = new Float32Array(N * N).fill(FAR_AWAY);
  readonly waterY: number;
  readonly form: Form;
  readonly river: RiverPoint[];
  readonly noise: Noise;
  /** direction to the sea */
  readonly sea: { x: number; z: number } | null;
  /** lattice points right above a tunnel: the ground is left open there and covered by a strip of its own */
  private readonly hole = new Uint8Array(N * N);
  private readonly pave = new Float32Array(N * N);
  private readonly seaLine = new Float32Array(64);
  private readonly base: Float32Array;
  private readonly seed: number;
  readonly meshes: THREE.Mesh[] = [];
  readonly covers: THREE.Mesh[] = [];

  constructor(
    private readonly track: Track,
    map: MapDef,
    place: ThemeId,
  ) {
    this.seed = map.seed;
    const form = (this.form = FORMS[place]);
    this.noise = new Noise(map.seed);
    this.waterY = -WATER;
    this.river = riverOf(track, map.river);
    if (form.sea !== undefined) {
      const a = (form.sea * Math.PI) / 180;
      this.sea = { x: Math.sin(a), z: Math.cos(a) };
      this.findShore();
    } else this.sea = null;
    this.base = this.roadLevels();
  }

  /** works out the ground, piece by piece */
  *build(): Steps {
    const { track, form } = this;
    // ---- how far every point is from the road, and how high that road is
    const roadY = new Float32Array(N * N);
    const open = new Float32Array(N * N).fill(FAR_AWAY);
    const away = new Float32Array(N * N).fill(FAR_AWAY);
    const rock = form.tunnel === 'rock';
    if (track.oval) {
      for (let i = 0; i < N * N; i++) {
        const d = track.distToCenter(this.x(i), this.z(i), 400) - track.halfWidth - 1;
        this.dist[i] = open[i] = away[i] = d;
      }
    } else {
      const R = 84;
      const splat = (x: number, z: number, y: number, edge: number, inside: boolean, near: boolean) => {
        this.around(x, z, R, (i, dx, dz) => {
          const d = Math.sqrt(dx * dx + dz * dz) - edge;
          if (d < this.dist[i]) this.dist[i] = d;
          if (inside) return;
          if (d < open[i]) {
            open[i] = d;
            roadY[i] = y;
          }
          if (!near && d < away[i]) away[i] = d;
        });
      };
      for (let k = 0; k < track.samples.length; k++) {
        const s = track.samples[k];
        const edge = track.halfWidth + CURB_W + Math.max(track.extraAt(k, -1), track.extraAt(k, 1));
        splat(s.x, s.z, s.y, edge, rock && track.tunnelAt(s.d, -MOUTH) >= 0, rock && track.tunnelAt(s.d, 70) >= 0);
        if (k % 60 === 59) yield;
      }
      for (const sc of track.shortcuts) for (const p of sc.pts) splat(p.x, p.z, p.y, sc.halfWidth + 1.4, false, false);
    }

    yield;
    // ---- natural ground, levelled towards the road
    for (let i = 0; i < N * N; i++) {
      if (i % (N * 30) === 0) yield;
      const x = this.x(i);
      const z = this.z(i);
      const d = open[i];
      let h = this.natural(x, z, d);
      if (d < 75) h = mix((track.oval ? 0 : roadY[i]) - 0.3, h, smooth(10, 66, d));
      this.h[i] = h;
      this.pave[i] = form.pave ? smooth(form.pave + 3, form.pave - 3, d) : 0;
    }
    if (rock) for (const t of track.tunnels) this.raise(t.d0, t.d1, away);
    yield;
    this.carve(open, this.seed);
    yield;
    yield* this.mesh();
    yield* this.farLand();
  }

  x = (i: number) => (i % N) * CELL - HALF;
  z = (i: number) => Math.floor(i / N) * CELL - HALF;

  private around(x: number, z: number, r: number, fn: (i: number, dx: number, dz: number) => void) {
    const i0 = Math.max(0, Math.ceil((x - r + HALF) / CELL));
    const i1 = Math.min(N - 1, Math.floor((x + r + HALF) / CELL));
    const k0 = Math.max(0, Math.ceil((z - r + HALF) / CELL));
    const k1 = Math.min(N - 1, Math.floor((z + r + HALF) / CELL));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) fn(k * N + i, i * CELL - HALF - x, k * CELL - HALF - z);
  }

  /** the mean height of the roads around, every 40 m */
  private roadLevels() {
    const out = new Float32Array(31 * 31);
    const s = this.track.samples;
    for (let k = 0; k < 31; k++)
      for (let i = 0; i < 31; i++) {
        let sum = 0;
        let w = 0;
        for (let j = 0; j < s.length; j += 8) {
          const q = 1 / ((s[j].x - (i * 40 - HALF)) ** 2 + (s[j].z - (k * 40 - HALF)) ** 2 + 900) ** 1.5;
          sum += s[j].y * q;
          w += q;
        }
        out[k * 31 + i] = sum / w;
      }
    return out;
  }

  private level(x: number, z: number) {
    const fx = Math.max(0, Math.min(29.999, (x + HALF) / 40));
    const fz = Math.max(0, Math.min(29.999, (z + HALF) / 40));
    const i = Math.floor(fx);
    const k = Math.floor(fz);
    const b = this.base;
    const at = (a: number, c: number) => b[c * 31 + a];
    return mix(mix(at(i, k), at(i + 1, k), fx - i), mix(at(i, k + 1), at(i + 1, k + 1), fx - i), fz - k);
  }

  private natural(x: number, z: number, d: number) {
    const { form, noise } = this;
    const r = Math.max(Math.abs(x), Math.abs(z));
    const hills = noise.fbm(x / form.size, z / form.size, 4) * form.hills * smooth(8, 110, d) + form.hills * 0.25;
    const near = this.level(x, z) + hills;
    const far = smooth(520, 900, r);
    return far > 0 ? mix(near, form.far(noise, x, z, Math.hypot(x, z)), far) : near;
  }

  // ---------------------------------------------------------------- sea

  /** how far the land reaches towards the sea, in strips of 40 m */
  private findShore() {
    const s = this.sea!;
    const raw = new Float32Array(64).fill(-1e9);
    const pts = this.track.oval ? Array.from({ length: 60 }, (_, i) => ({ x: Math.cos(i / 9.55) * this.track.oval!.a, z: Math.sin(i / 9.55) * this.track.oval!.b })) : this.track.samples;
    for (const p of pts) {
      const along = p.x * s.z - p.z * s.x;
      const b = Math.round(along / 40) + 32;
      for (let k = -3; k <= 3; k++) if (b + k >= 0 && b + k < 64) raw[b + k] = Math.max(raw[b + k], p.x * s.x + p.z * s.z);
    }
    let last = Math.max(...raw);
    for (let i = 0; i < 64; i++) last = raw[i] = raw[i] < -1e8 ? last : raw[i];
    for (let i = 0; i < 64; i++) {
      let v = 0;
      for (let k = -2; k <= 2; k++) v += Math.max(raw[Math.max(0, Math.min(63, i + k))], raw[i]) / 5;
      this.seaLine[i] = v + (this.track.oval ? 70 : 92);
    }
  }

  /** metres out at sea (negative: on land) */
  seaward(x: number, z: number) {
    const s = this.sea;
    if (!s) return -FAR_AWAY;
    const along = x * s.z - z * s.x;
    const f = Math.max(0, Math.min(62.99, along / 40 + 32));
    const i = Math.floor(f);
    return x * s.x + z * s.z - mix(this.seaLine[i], this.seaLine[i + 1], f - i) - this.noise.fbm(along / 90, 7.7, 3) * 16;
  }

  // ---------------------------------------------------------------- hills over the tunnels, water

  private raise(d0: number, d1: number, away: Float32Array) {
    const tr = this.track;
    const W = tr.halfWidth + CURB_W;
    const best = new Map<number, [number, number, number]>();
    for (let d = d0; d <= d1; d += 2) {
      const s = tr.sampleAt(d);
      this.around(s.x, s.z, W + 74, (i, dx, dz) => {
        const q = dx * dx + dz * dz;
        const b = best.get(i);
        if (b && b[0] <= q) return;
        best.set(i, [q, d + dx * s.tx + dz * s.tz, dx * s.nx + dz * s.nz]);
      });
    }
    for (const [i, [, d, lat]] of best) {
      if (d < d0 + MOUTH - 1 || d > d1 - MOUTH + 1) continue;
      const a = Math.abs(lat);
      const k = smooth(W + 70, W + 8, a) * (a < W + 14 ? 1 : smooth(14, 44, away[i]));
      this.h[i] = mix(this.h[i], this.roof(d0, d1, d, this.x(i), this.z(i)), k);
      if (a < W + 5) this.hole[i] = 1;
    }
    this.cover(d0, d1);
  }

  /** height of the ground above a tunnel */
  private roof(d0: number, d1: number, d: number, x: number, z: number) {
    const crown = smooth(0, 55, Math.min(d - d0, d1 - d));
    return this.track.baseAt(d) + ROOF + crown * (8 + this.form.hills * 0.8) + this.noise.fbm(x / 34, z / 34, 3) * 5 * crown;
  }

  private cover(d0: number, d1: number) {
    const W = this.track.halfWidth + CURB_W + 12;
    const g = new Patch();
    const lats = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((k) => k * W);
    let rows = 0;
    const len = d1 - d0 - MOUTH * 2 + 4;
    const n = Math.ceil(len / 6);
    for (let r = 0; r <= n; r++, rows++)
      for (const lat of lats) {
        const d = d0 + MOUTH - 2 + (len * r) / n;
        const p = this.track.pointAt(d, lat);
        const y = (a: number, b: number) => this.roof(d0, d1, Math.max(d0, Math.min(d1, a)), b, p.z);
        const slope = (y(d + 3, p.x) - y(d - 3, p.x)) / 6;
        g.vert(p.x, y(d, p.x) + (Math.abs(lat) === W ? -0.4 : 0.1), p.z, -slope * Math.sin(p.heading), 1, -slope * Math.cos(p.heading), this.form.rock ?? 0, 0, 0, 0.4);
      }
    const w = lats.length;
    // (the offset grows towards the driver's right: -x when driving towards +z)
    for (let r = 0; r < rows - 1; r++) for (let i = 0; i < w - 1; i++) g.quad(r * w + i, r * w + i + 1, (r + 1) * w + i, (r + 1) * w + i + 1);
    this.covers.push(new THREE.Mesh(g.geometry()));
  }

  private carve(open: Float32Array, seed: number) {
    const { waterY, h, shore, noise } = this;
    // lakes: away from all roads
    const lakes: [number, number, number][] = [];
    for (let t = 0; t < 900 && lakes.length < (this.form.lakes ?? 0); t++) {
      const x = noise.at(t * 1.7 + seed, 3.1) * 560;
      const z = noise.at(9.3, t * 1.9 + seed) * 560;
      const r = 46 - t * 0.025;
      const i = this.index(x, z);
      let free = open[i] > r + 40 && lakes.every(([a, b, c]) => Math.hypot(a - x, b - z) > c + r + 50);
      for (let a = 0; a < 8 && free; a++) free = open[this.index(x + Math.cos(a) * (r + 25), z + Math.sin(a) * (r + 25))] > 28;
      if (free) lakes.push([x, z, r]);
    }
    for (const [x, z, r] of lakes)
      this.around(x, z, r + 90, (i, dx, dz) => {
        const a = Math.atan2(dx, dz);
        shore[i] = Math.min(shore[i], Math.hypot(dx, dz) - r * (1 + noise.at(Math.cos(a) * 1.4 + x, Math.sin(a) * 1.4 + z) * 0.35));
      });
    for (const p of this.river) this.around(p.x, p.z, p.w + 80, (i, dx, dz) => (shore[i] = Math.min(shore[i], Math.hypot(dx, dz) - p.w)));
    for (let i = 0; i < N * N; i++) {
      const sea = this.seaward(this.x(i), this.z(i));
      if (shore[i] < 85) {
        // steep beside the road, which needs the ground to stand on
        const bank = mix(4, 9 + Math.max(0, h[i] - waterY) * 1.25, smooth(6, 46, open[i]));
        const d = shore[i];
        h[i] = d < 0 ? waterY - Math.min(3.6, 0.4 - d * 0.6) : mix(waterY - 0.2, h[i], smooth(0, bank, d));
      }
      if (sea > -60) {
        const t = smooth(-58, 0, sea) * smooth(4, 24, open[i]);
        h[i] = sea < 0 ? mix(h[i], Math.min(h[i], waterY - 0.2), t) : Math.min(h[i], waterY - 0.3 - Math.min(7, sea * 0.1));
        shore[i] = Math.min(shore[i], -sea);
      }
    }
  }

  // ---------------------------------------------------------------- questions

  index(x: number, z: number) {
    const i = Math.max(0, Math.min(N - 1, Math.round((x + HALF) / CELL)));
    return Math.max(0, Math.min(N - 1, Math.round((z + HALF) / CELL))) * N + i;
  }

  /** height of the ground at a point of the lattice */
  at(x: number, z: number) {
    const fx = Math.max(0, Math.min(N - 1.001, (x + HALF) / CELL));
    const fz = Math.max(0, Math.min(N - 1.001, (z + HALF) / CELL));
    const i = Math.floor(fx);
    const k = Math.floor(fz);
    const { h } = this;
    const o = k * N + i;
    return mix(mix(h[o], h[o + 1], fx - i), mix(h[o + N], h[o + N + 1], fx - i), fz - k);
  }

  /** the same anywhere, also far outside */
  height(x: number, z: number) {
    if (Math.max(Math.abs(x), Math.abs(z)) < HALF) return this.at(x, z);
    let y = this.natural(x, z, FAR_AWAY);
    for (const p of this.river) {
      const q = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (q >= (p.w + 120) ** 2) continue;
      const d = Math.sqrt(q) - p.w;
      y = Math.min(y, d < 0 ? this.waterY - 2 : this.waterY + d * 0.5);
    }
    const sea = this.seaward(x, z);
    if (sea > -120) y = Math.min(y, sea > 0 ? this.waterY - 4 : this.waterY - sea * 0.35);
    return y;
  }

  roadDist(x: number, z: number) {
    return this.dist[this.index(x, z)];
  }

  shoreDist(x: number, z: number) {
    return Math.min(this.shore[this.index(x, z)], -this.seaward(x, z));
  }

  /** the difference between the highest and the lowest ground within r metres */
  uneven(x: number, z: number, r: number) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const [a, b] of [[0, 0], [r, r], [-r, r], [r, -r], [-r, -r], [r, 0], [-r, 0], [0, r], [0, -r]]) {
      const y = this.height(x + a, z + b);
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return { lo, hi };
  }

  // ---------------------------------------------------------------- shapes

  private *mesh(): Steps {
    const { h } = this;
    const B = 25;
    const at = (i: number, k: number) => h[Math.max(0, Math.min(N - 1, k)) * N + Math.max(0, Math.min(N - 1, i))];
    const put = (g: Patch, i: number, k: number, drop: number, s: number) => {
      const o = k * N + i;
      const y = h[o];
      const low = smooth(3.2, 1.2, y - this.waterY) * (this.shore[o] < 60 ? 1 : 0);
      const lush = 0.5 + this.noise.at(i / 22, k / 22) * 0.5;
      g.vert(this.x(o), y - drop, this.z(o), (at(i - s, k) - at(i + s, k)) / (2 * s * CELL), 1, (at(i, k - s) - at(i, k + s)) / (2 * s * CELL), this.form.rock ?? 0, low, this.pave[o], lush);
    };
    for (let ck = 0; ck + 1 < N; ck += B)
      for (let ci = 0; ci + 1 < N; ci += B) {
        yield;
        // the closer to the road, the finer (the camera never leaves it)
        let near = FAR_AWAY;
        for (let k = ck; k <= ck + B; k += 5) for (let i = ci; i <= ci + B; i += 5) near = Math.min(near, this.dist[k * N + i]);
        const s = near < 50 ? 1 : 5;
        const g = new Patch();
        const w = B / s + 1;
        for (let k = 0; k <= B; k += s) for (let i = 0; i <= B; i += s) put(g, ci + i, ck + k, 0, s);
        for (let k = 0; k < w - 1; k++)
          for (let i = 0; i < w - 1; i++) {
            const a = k * w + i;
            if (s === 1) {
              const o = (ck + k) * N + ci + i;
              if (this.hole[o] || this.hole[o + 1] || this.hole[o + N] || this.hole[o + N + 1]) continue;
            }
            g.quad(a, a + w, a + 1, a + w + 1, true);
          }
        // a hem hides the gaps between fine and coarse pieces
        for (let side = 0; side < 4; side++) {
          const from = g.n;
          const over: number[] = [];
          for (let q = 0; q <= B; q += s) {
            const [i, k] = [[q, 0], [B, q], [B - q, B], [0, B - q]][side];
            over.push(this.hole[(ck + k) * N + ci + i]);
            put(g, ci + i, ck + k, 0, s);
            put(g, ci + i, ck + k, 9, s);
          }
          // (not above a tunnel: it would hang down into it)
          for (let q = 0; q < w - 1; q++) if (!over[q] && !over[q + 1]) g.idx.push(from + q * 2, from + q * 2 + 2, from + q * 2 + 1, from + q * 2 + 1, from + q * 2 + 2, from + q * 2 + 3);
        }
        if (g.idx.length) this.meshes.push(new THREE.Mesh(g.geometry()));
      }
  }

  /** square rings around the lattice, each wider than the one before */
  private *farLand(): Steps {
    const side = 56;
    const sizes = [HALF - 8];
    while (sizes[sizes.length - 1] < 3300) sizes.push(sizes[sizes.length - 1] * 1.085);
    const ring = (s: number) => {
      const out: [number, number][] = [];
      for (let q = 0; q < 4; q++)
        for (let i = 0; i < side; i++) {
          const t = -1 + (2 * i) / side;
          out.push(([[t, -1], [1, t], [-t, 1], [-1, -t]] as [number, number][])[q].map((v) => v * s) as [number, number]);
        }
      return out;
    };
    // four pieces: those behind the camera are not drawn
    const ys = sizes.map((s, r) => ring(s).map(([x, z]) => this.height(x, z) - (r ? 0 : 1.5)));
    for (let q = 0; q < 4; q++) {
      yield;
      const g = new Patch();
      for (let r = 0; r < sizes.length; r++) {
        if (r % 8 === 7) yield;
        const s = sizes[r];
        const pts = ring(s);
        const n = pts.length;
        for (let i = 0; i <= side; i++) {
          const j = (q * side + i) % n;
          const [x, z] = pts[j];
          const e = 26 + s * 0.03;
          const gx = (this.height(x - e, z) - this.height(x + e, z)) / (2 * e);
          const gz = (this.height(x, z - e) - this.height(x, z + e)) / (2 * e);
          const y = ys[r][j];
          g.vert(x, y, z, gx, 1, gz, (this.form.rock ?? 0) + smooth(200, 480, y) * 0.5, y < this.waterY + 4 ? 1 : 0, 0, 0.5 + this.noise.at(x / 130, z / 130) * 0.5);
        }
      }
      const w = side + 1;
      for (let r = 0; r + 1 < sizes.length; r++) for (let i = 0; i < side; i++) g.quad(r * w + i, r * w + i + 1, (r + 1) * w + i, (r + 1) * w + i + 1);
      this.meshes.push(new THREE.Mesh(g.geometry()));
    }
  }

  /** for the water: 0 … 8 m deep */
  depthTexture() {
    const data = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) data[i] = Math.max(0, Math.min(255, ((this.waterY - this.h[i]) / 8) * 255));
    const t = new THREE.DataTexture(data, N, N, THREE.RedFormat);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
    return t;
  }
}

/** a piece of ground while it is written */
class Patch {
  n = 0;
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly kind: number[] = [];
  readonly idx: number[] = [];

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, rock: number, sand: number, pave: number, lush: number) {
    const l = Math.hypot(nx, ny, nz);
    this.pos.push(x, y, z);
    this.nrm.push((nx / l) * 127, (ny / l) * 127, (nz / l) * 127, 0);
    for (const v of [rock, sand, pave, lush]) this.kind.push(Math.max(0, Math.min(255, v * 255)));
    return this.n++;
  }

  /** a quad seen from above; `steep`: split along the diagonal that follows the ground better */
  quad(a: number, b: number, c: number, d: number, steep = false) {
    const y = (i: number) => this.pos[i * 3 + 1];
    if (steep && Math.abs(y(a) - y(d)) < Math.abs(y(b) - y(c))) this.idx.push(a, b, d, a, d, c);
    else this.idx.push(a, b, c, c, b, d);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.nrm), 4, true));
    g.setAttribute('kind', new THREE.BufferAttribute(new Uint8Array(this.kind), 4, true));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}
