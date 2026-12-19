/**
 * What lies on the suit: the belts of the seat with the support of head and neck, a scarf, a chain. Rays find
 * the suit under every point, so it all follows the body; every point hangs on the bones of the cloth below it.
 */
import { Rays } from './mesh';

/** continues the numbers of KIND in figure.ts (see src/game/figure/cloth.ts) */
export const WORN = { strap: 6, carbon: 7, knit: 8, steel: 9, gold: 10, red: 11 } as const;

type P3 = [number, number, number];
export interface Worn {
  p: Float32Array;
  w: Map<number, number>[];
  uv: null;
  tris: Uint32Array;
  place: Uint32Array;
  kind: number;
  kinds: number[];
  more: (v: number) => [number, number];
}

const add = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: P3, b: P3) => add(a, b, -1);
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P3): P3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** a place on the way of a strap: a point inside the body and the way out of it */
interface Stop {
  c: P3;
  d: P3;
}

export function wornThings(suit: { p: Float32Array; tris: ArrayLike<number>; w: Map<number, number>[] }): Record<string, Worn> {
  const rays = new Rays(suit.p, suit.tris);
  const R = 0.45;
  /** distance from c to the outside of the suit along d */
  const reach = (c: P3, d: P3) => R - rays.hit(c[0] + d[0] * R, c[1] + d[1] * R, c[2] + d[2] * R, -d[0], -d[1], -d[2], R);
  /** the bones of the cloth below a place, softly from all of it around there: what lies on each other moves together */
  const bonesAt = (p: P3) => {
    let far = Infinity;
    const d = new Float32Array(suit.p.length / 3);
    for (let i = 0; i < suit.p.length; i += 3) {
      const q = Math.hypot(suit.p[i] - p[0], suit.p[i + 1] - p[1], suit.p[i + 2] - p[2]);
      d[i / 3] = q;
      if (q < far) far = q;
    }
    const out = new Map<number, number>();
    for (let v = 0; v < d.length; v++) {
      const x = (d[v] - far) / 0.016;
      if (x > 2.2) continue;
      const k = Math.exp(-x * x);
      for (const [b, w] of suit.w[v]) out.set(b, (out.get(b) ?? 0) + w * k);
    }
    return out;
  };

  /** collects pieces */
  const bag = () => {
    const p: number[] = [];
    const kinds: number[] = [];
    const more: [number, number][] = [];
    const w: Map<number, number>[] = [];
    const tris: number[] = [];
    const grid = (nu: number, nv: number, kind: number, at: (i: number, j: number) => P3, info: (i: number, j: number) => [number, number] = () => [0, 0], bones?: Map<number, number>, round = false) => {
      const o = p.length / 3;
      for (let j = 0; j <= nv; j++)
        for (let i = 0; i <= nu; i++) {
          const q = round && i === nu ? at(0, j) : at(i, j);
          p.push(...q);
          kinds.push(kind);
          more.push(info(i, j));
          w.push(bones ?? bonesAt(q));
          if (i < nu && j < nv) {
            const a = o + j * (nu + 1) + i;
            tris.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
          }
        }
    };
    const done = (): Worn => ({ p: Float32Array.from(p), w, uv: null, tris: Uint32Array.from(tris), place: Uint32Array.from(w, (_, i) => i), kind: 0, kinds, more: (v) => more[v] });
    return { grid, done, p, tris };
  };
  type Bag = ReturnType<typeof bag>;

  /**
   * A strap of webbing along `way`, so wide, `lift` above the suit, with edges that go down to it. It is
   * stretched over hollows, not pressed into them.
   */
  const strap = (b: Bag, way: (t: number) => Stop, n: number, width: number, lift: number, kind: number, thick = 0.003, soft = 3) => {
    const K = [-1, -1, -0.5, 0, 0.5, 1, 1];
    const rows = Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n;
      const { c, d } = way(t);
      const mid = (s: number) => {
        const q = way(Math.min(1, Math.max(0, s)));
        return add(q.c, q.d, reach(q.c, q.d));
      };
      const along = unit(sub(mid(t + 0.02), mid(t - 0.02)));
      const across = unit(cross(along, d));
      const cs = [-1, -0.5, 0, 0.5, 1].map((k) => add(c, across, (k * width) / 2));
      return { cs, d, h: cs.map((q) => reach(q, d)) };
    });
    for (let k = 0; k < soft; k++) {
      const h = rows.map((r) => r.h.slice());
      rows.forEach((r, i) => {
        for (let j = 0; j < 5; j++) {
          const m = (h[Math.max(0, i - 1)][j] + h[Math.min(n, i + 1)][j] + h[i][Math.max(0, j - 1)] + h[i][Math.min(4, j + 1)]) / 4;
          r.h[j] = Math.max(h[i][j], m);
        }
      });
    }
    b.grid(
      6,
      n,
      kind,
      (i, j) => {
        const r = rows[j];
        const at = Math.round((K[i] + 1) * 2);
        const down = i === 0 || i === 6 ? thick + 0.004 : 0;
        return add(r.cs[at], r.d, r.h[at] + lift - down);
      },
      (i, j) => [(K[i] + 1) / 2, j / n],
    );
  };

  // ---------------------------------------------------------------------------------------- the belts of the seat
  const rad = Math.PI / 180;
  /** over a shoulder, from behind it to the front, and down the chest to the buckle */
  const overShoulder = (s: number, from = -82, end = 1, x0 = 0.083): ((t: number) => Stop) => (t0) => {
    const t = t0 * end;
    const over = Math.min(1, t / 0.42);
    const down = Math.max(0, (t - 0.42) / 0.58);
    const a = mix(from, 84, over) * rad;
    const x = mix(mix(x0, 0.092, ease(0, 0.6, over)), 0.026, ease(0, 1, down) * 0.35 + down * 0.65);
    return { c: [s * x, mix(1.4, 1.068, down), -0.004], d: unit([s * 0.1 * (1 - over * 0.6), Math.cos(a) * (1 - down), Math.sin(a)]) };
  };
  const belts = (b: Bag, lift: number) => {
    for (const s of [1, -1]) {
      strap(b, overShoulder(s), 40, 0.046, lift, WORN.strap);
      // the buckles that make them shorter
      const at = overShoulder(s)(0.66);
      const q = add(at.c, at.d, reach(at.c, at.d) + lift + 0.004);
      plate(b, q, at.d, unit([s * 0.14, 1, 0]), 0.03, 0.017, 0.005, WORN.steel);
      // across the lap, round the hips
      strap(b, (t) => ({ c: [0, mix(1.05, 0.985, ease(0.1, 1, t)), -0.004], d: [s * Math.sin(mix(12, 104, t) * rad), 0, Math.cos(mix(12, 104, t) * rad)] }), 16, 0.046, 0.0085, WORN.strap);
      // between the legs
      strap(b, (t) => ({ c: [s * mix(0.02, 0.028, t), mix(1.03, 0.9, t), 0], d: unit([0, -0.25 * t, 1]) }), 8, 0.034, 0.0075, WORN.strap);
    }
    // the buckle they all meet in: a disc with a red lever
    const c: P3 = [0, 1.052, 0];
    const d: P3 = unit([0, 0.06, 1]);
    const z = reach(c, d) + lift * 0.6 + 0.004;
    disc(b, add(c, d, z), d, 0.034, 0.016, WORN.carbon, 24);
    disc(b, add(c, d, z + 0.016), d, 0.026, 0.004, WORN.steel, 24);
    disc(b, add(c, d, z + 0.02), d, 0.013, 0.005, WORN.red, 18);
    plate(b, add(add(c, d, z + 0.022), [0, 1, 0], 0.012), d, [0, 1, 0], 0.009, 0.03, 0.004, WORN.red);
  };
  /** a flat box with soft edges */
  const plate = (b: Bag, at: P3, out: P3, up: P3, w: number, h: number, thick: number, kind: number) => {
    const x = unit(cross(up, out));
    const y = unit(cross(out, x));
    const prof: [number, number][] = [[1, -0.2], [1, 0.75], [0.88, 1], [0, 1]];
    const bones = bonesAt(at);
    const n = 20;
    b.grid(n, prof.length - 1, kind, (i, j) => {
      const a = (i / n) * 2 * Math.PI;
      const sq = (v: number) => Math.sign(v) * Math.abs(v) ** 0.42;
      const [k, z] = prof[j];
      return add(add(add(at, x, (sq(Math.cos(a)) * k * w) / 2), y, (sq(Math.sin(a)) * k * h) / 2), out, z * thick);
    }, undefined, bones, true);
  };
  const disc = (b: Bag, at: P3, out: P3, r: number, h: number, kind: number, n: number) => {
    const x = unit(cross([0, 1, 0], out));
    const y = cross(out, x);
    const prof: [number, number][] = [[1, -0.3], [1, 0.7], [0.93, 0.95], [0.84, 1], [0, 1]];
    const bones = bonesAt(at);
    b.grid(n, prof.length - 1, kind, (i, j) => {
      const a = (i / n) * 2 * Math.PI;
      const [k, z] = prof[j];
      return add(add(add(at, x, Math.cos(a) * k * r), y, Math.sin(a) * k * r), out, z * h);
    }, undefined, bones, true);
  };

  const plain = bag();
  belts(plain, 0.0078);

  // ---- with the support of head and neck under them: two legs on the chest, a collar behind the neck
  const hans = bag();
  belts(hans, 0.0185);
  const chest = bonesAt([0, 1.42, 0.1]);
  for (const s of [1, -1]) {
    strap(hans, (t) => overShoulder(s, -32, 0.56, 0.086)(t), 22, 0.05, 0.0125, WORN.carbon, 0.0095, 5);
  }
  {
    const ring: [number, number][] = [[0.084, 0], [0.0895, 0.5], [0.097, 0.97], [0.101, 1], [0.1055, 0.96], [0.1, 0.5], [0.0985, 0]];
    const n = 34;
    hans.grid(n, ring.length - 1, WORN.carbon, (i, j) => {
      const k = (i / n) * 2 - 1;
      const a = Math.PI + k * 112 * rad;
      const [r, h] = ring[ring.length - 1 - j];
      const high = 0.088 * (1 - 0.62 * ease(0.45, 1, Math.abs(k)));
      const back = (1 - Math.cos(a)) / 2;
      return [Math.sin(a) * r * 1.0, 1.5 + 0.012 * (1 - back) + h * high, Math.cos(a) * (r + 0.004 * back) + 0.012];
    }, undefined, chest);
  }

  // ---------------------------------------------------------------------------------------- a scarf, twice round the neck, its ends down the chest
  const scarf = bag();
  for (const [turn, tilt, r0] of [[0, 0, 0], [1, 0.014, 0.006]] as const) {
    const n = 44;
    const m = 12;
    scarf.grid(
      m,
      n,
      WORN.knit,
      (i, j) => {
        const a = (j / n) * 2 * Math.PI + turn * 0.7;
        const t = -(i / m) * 2 * Math.PI;
        const front = (1 + Math.cos(a)) / 2;
        const fold = 1 + 0.16 * Math.sin(t * 3 + a * 2 + turn * 2) + 0.07 * Math.sin(t * 5 - a * 3);
        const [rx, rz] = [0.087 + r0, mix(0.07, 0.1, front) + r0];
        const thick = 0.0165 * fold;
        const tall = (0.024 + 0.006 * front) * fold;
        const c = Math.cos(t) * thick;
        return [Math.sin(a) * (rx + c), 1.522 - 0.034 * front + tilt * Math.sin(a + turn * 2) * 1.2 + Math.sin(t) * tall + turn * 0.008, 0.022 + Math.cos(a) * (rz + c)];
      },
      (i, j) => [i / m, (j * 3) / n - Math.floor((j * 3) / n)],
      undefined,
      true,
    );
  }
  for (const [x0, x1, end, lift, wave] of [[0.045, 0.072, 1.13, 0.016, 0.4], [-0.012, -0.03, 1.22, 0.012, 2.1]] as const) {
    const n = 26;
    const rows = Array.from({ length: n + 1 }, (_, j) => {
      const t = j / n;
      const y = mix(1.475, end, t);
      const x = mix(x0, x1, t ** 0.8);
      const half = mix(0.026, 0.046, ease(0, 0.35, t));
      return { t, y, x, half, h: [-1, -0.6, -0.2, 0.2, 0.6, 1].map((k) => reach([x + k * half, y, 0], [0, 0, 1])) };
    });
    for (let k = 0; k < 6; k++) {
      const h = rows.map((r) => r.h.slice());
      rows.forEach((r, i) => r.h.forEach((_, j) => (r.h[j] = Math.max(h[i][j], (h[Math.max(0, i - 1)][j] + h[Math.min(n, i + 1)][j] + h[i][Math.max(0, j - 1)] + h[i][Math.min(5, j + 1)]) / 4))));
    }
    const K = [1, 1, 0.6, 0.2, -0.2, -0.6, -1, -1];
    scarf.grid(
      7,
      n,
      WORN.knit,
      (i, j) => {
        const r = rows[j];
        const at = Math.round(((K[i] + 1) / 2) * 5);
        const rim = i === 0 || i === 7;
        const bend = 0.006 * Math.sin(K[i] * 2.4 + wave + r.t * 3) * ease(0, 0.2, r.t);
        return [r.x + K[i] * r.half, r.y, r.h[at] + (rim ? 0.0005 : lift + bend - 0.004 * K[i] ** 4)];
      },
      (i, j) => [(K[i] + 1) / 2, ((j / n) * 2.2) % 1],
    );
  }

  // ---------------------------------------------------------------------------------------- a chain of flat links with a round pendant
  const chain = bag();
  {
    const way = (u: number): P3 => {
      const k = Math.abs(u);
      const x = 0.086 * Math.sin(Math.min(1, k * 1.06) * 1.5) * Math.sign(u);
      const y = 1.318 + 0.188 * (1 - Math.sqrt(Math.max(0, 1 - k ** 1.7)));
      const d = unit([Math.sign(u) * 0.25 * k ** 3, 0.9 * k ** 4, 1]);
      const c: P3 = [x, y - 0.05 * k ** 4, 0];
      return add(c, d, reach(c, d) + 0.0035);
    };
    // evenly along it
    const fine = Array.from({ length: 401 }, (_, i) => way((i / 400) * 1.92 - 0.96));
    const len = [0];
    for (let i = 1; i < fine.length; i++) len.push(len[i - 1] + Math.hypot(...sub(fine[i], fine[i - 1])));
    const at = (s: number) => {
      let i = 1;
      while (i < len.length - 1 && len[i] < s) i++;
      const t = (s - len[i - 1]) / (len[i] - len[i - 1] || 1);
      return add(fine[i - 1], sub(fine[i], fine[i - 1]), t);
    };
    const whole = len[len.length - 1];
    const links = Math.round(whole / 0.0082);
    for (let i = 0; i <= links; i++) {
      const s = (i / links) * whole;
      const q = at(s);
      const along = unit(sub(at(Math.min(whole, s + 0.004)), at(Math.max(0, s - 0.004))));
      const out0: P3 = unit([q[0] * 2, 0.1, 1]);
      const side = unit(cross(along, out0));
      const out = unit(cross(side, along));
      // neighbours lean to opposite sides, as the links of a flattened chain do
      const lean = (i % 2 ? 1 : -1) * 0.62;
      const x = add([along[0], along[1], along[2]], side, 0);
      const y = unit(add([side[0] * Math.cos(lean), side[1] * Math.cos(lean), side[2] * Math.cos(lean)], out, Math.sin(lean)));
      const z = unit(cross(x, y));
      const bones = bonesAt(q);
      chain.grid(8, 4, WORN.gold, (u, v) => {
        const a = (u / 8) * 2 * Math.PI;
        const b = (v / 4) * 2 * Math.PI;
        const r = 0.0017 * Math.cos(b);
        return add(add(add(q, x, Math.cos(a) * (0.0064 + r)), y, Math.sin(a) * (0.0044 + r)), z, 0.0015 * Math.sin(b));
      }, undefined, bones);
    }
    const c: P3 = [0, 1.292, 0];
    const h = reach(c, [0, 0, 1]);
    disc(chain, [0, 1.296, h + 0.003], [0, 0.08, 1], 0.0215, 0.0042, WORN.gold, 32);
    disc(chain, [0, 1.296, h + 0.0062], [0, 0.08, 1], 0.0165, 0.0022, WORN.steel, 32);
  }

  return { belts: plain.done(), hans: hans.done(), scarf: scarf.done(), chain: chain.done() };
}
