/** What the driver's figure is made with: normals, soft shadows in the folds, fewer triangles */

export type Tris = Uint32Array;

/** normals of the vertices, weighted by the triangles' angles there */
export function normals(p: Float32Array, idx: ArrayLike<number>) {
  const n = new Float32Array(p.length);
  const e = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) e[j * 3 + k] = p[v[(j + 1) % 3] + k] - p[v[j] + k];
    const x = e[1] * e[5] - e[2] * e[4];
    const y = e[2] * e[3] - e[0] * e[5];
    const z = e[0] * e[4] - e[1] * e[3];
    const l = Math.hypot(x, y, z);
    if (l < 1e-14) continue;
    for (let j = 0; j < 3; j++) {
      const a = j * 3;
      const b = ((j + 2) % 3) * 3;
      const cos = -(e[a] * e[b] + e[a + 1] * e[b + 1] + e[a + 2] * e[b + 2]) / (Math.hypot(e[a], e[a + 1], e[a + 2]) * Math.hypot(e[b], e[b + 1], e[b + 2]) || 1);
      const w = Math.acos(Math.min(1, Math.max(-1, cos))) / l;
      n[v[j]] += x * w;
      n[v[j] + 1] += y * w;
      n[v[j] + 2] += z * w;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    for (let k = 0; k < 3; k++) n[i + k] /= l;
  }
  return n;
}

/** irons a surface: every point goes towards the middle of its neighbours, as much as `much` says (0..1) */
export function iron(p: Float32Array, idx: ArrayLike<number>, much: (v: number) => number, times: number) {
  const nv = p.length / 3;
  const next: Set<number>[] = Array.from({ length: nv }, () => new Set());
  for (let t = 0; t < idx.length; t += 3)
    for (let c = 0; c < 3; c++) {
      next[idx[t + c]].add(idx[t + ((c + 1) % 3)]);
      next[idx[t + c]].add(idx[t + ((c + 2) % 3)]);
    }
  const w = Float32Array.from({ length: nv }, (_, v) => much(v));
  for (let k = 0; k < times; k++) {
    const q = p.slice();
    for (let v = 0; v < nv; v++) {
      if (!w[v] || !next[v].size) continue;
      for (let c = 0; c < 3; c++) {
        let m = 0;
        for (const u of next[v]) m += q[u * 3 + c];
        p[v * 3 + c] += (m / next[v].size - q[v * 3 + c]) * w[v];
      }
    }
  }
}

// ---------------------------------------------------------------------------------------- soft shadows

/** triangles sorted into boxes: finds what a ray hits first */
export class Rays {
  private readonly box: Float32Array;
  /** per node: first triangle, how many (0: two nodes instead, the first of them at `first`) */
  private readonly node: Int32Array;
  private readonly order: Uint32Array;
  constructor(
    private readonly p: Float32Array,
    private readonly idx: ArrayLike<number>,
  ) {
    const n = idx.length / 3;
    const mid = new Float32Array(n * 3);
    for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) mid[t * 3 + k] = (p[idx[t * 3] * 3 + k] + p[idx[t * 3 + 1] * 3 + k] + p[idx[t * 3 + 2] * 3 + k]) / 3;
    this.order = Uint32Array.from({ length: n }, (_, i) => i);
    this.box = new Float32Array(n * 4 * 6);
    this.node = new Int32Array(n * 4 * 2);
    let used = 1;
    const todo: [number, number, number][] = [[0, 0, n]];
    while (todo.length) {
      const [i, a, b] = todo.pop()!;
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let q = a; q < b; q++)
        for (let c = 0; c < 3; c++)
          for (let k = 0; k < 3; k++) {
            const x = p[idx[this.order[q] * 3 + c] * 3 + k];
            lo[k] = Math.min(lo[k], x);
            hi[k] = Math.max(hi[k], x);
          }
      this.box.set([...lo, ...hi], i * 6);
      if (b - a <= 4) {
        this.node.set([a, b - a], i * 2);
        continue;
      }
      const axis = hi[0] - lo[0] > hi[1] - lo[1] ? (hi[0] - lo[0] > hi[2] - lo[2] ? 0 : 2) : hi[1] - lo[1] > hi[2] - lo[2] ? 1 : 2;
      this.order.subarray(a, b).sort((x, y) => mid[x * 3 + axis] - mid[y * 3 + axis]);
      const m = (a + b) >> 1;
      this.node.set([used, 0], i * 2);
      todo.push([used, a, m], [used + 1, m, b]);
      used += 2;
    }
  }

  /** distance to the first triangle along a ray, at most `far` */
  hit(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, far: number) {
    const { p, idx, box, node, order } = this;
    const stack = [0];
    const ix = 1 / dx;
    const iy = 1 / dy;
    const iz = 1 / dz;
    while (stack.length) {
      const i = stack.pop()!;
      const b = i * 6;
      const x0 = (box[b] - ox) * ix;
      const x1 = (box[b + 3] - ox) * ix;
      const y0 = (box[b + 1] - oy) * iy;
      const y1 = (box[b + 4] - oy) * iy;
      const z0 = (box[b + 2] - oz) * iz;
      const z1 = (box[b + 5] - oz) * iz;
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), 0);
      if (near > Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1), far)) continue;
      const first = node[i * 2];
      const n = node[i * 2 + 1];
      if (!n) {
        stack.push(first, first + 1);
        continue;
      }
      for (let q = first; q < first + n; q++) {
        const t = order[q] * 3;
        const a = idx[t] * 3;
        const c = idx[t + 1] * 3;
        const d = idx[t + 2] * 3;
        const e1x = p[c] - p[a];
        const e1y = p[c + 1] - p[a + 1];
        const e1z = p[c + 2] - p[a + 2];
        const e2x = p[d] - p[a];
        const e2y = p[d + 1] - p[a + 1];
        const e2z = p[d + 2] - p[a + 2];
        const px = dy * e2z - dz * e2y;
        const py = dz * e2x - dx * e2z;
        const pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-14) continue;
        const tx = ox - p[a];
        const ty = oy - p[a + 1];
        const tz = oz - p[a + 2];
        const u = (tx * px + ty * py + tz * pz) / det;
        if (u < 0 || u > 1) continue;
        const qx = ty * e1z - tz * e1y;
        const qy = tz * e1x - tx * e1z;
        const qz = tx * e1y - ty * e1x;
        const v = (dx * qx + dy * qy + dz * qz) / det;
        if (v < 0 || u + v > 1) continue;
        const s = (e2x * qx + e2y * qy + e2z * qz) / det;
        if (s > 0 && s < far) far = s;
      }
    }
    return far;
  }
}

/** how much of the sky every point sees (0..1): what is closer than `far` takes light away, the nearer the more */
export function openness(p: Float32Array, n: Float32Array, around: Rays, far: number, rays = 96) {
  const out = new Float32Array(p.length / 3);
  const dirs: [number, number, number][] = [];
  for (let i = 0; i < rays; i++) {
    const r = Math.sqrt((i + 0.5) / rays);
    const a = i * 2.399963;
    dirs.push([r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]);
  }
  for (let i = 0; i < out.length; i++) {
    const nx = n[i * 3];
    const ny = n[i * 3 + 1];
    const nz = n[i * 3 + 2];
    // two directions across the normal
    const [hx, hy, hz] = Math.abs(nx) < 0.7 ? [1, 0, 0] : [0, 1, 0];
    let ux = hy * nz - hz * ny;
    let uy = hz * nx - hx * nz;
    let uz = hx * ny - hy * nx;
    const l = Math.hypot(ux, uy, uz) || 1;
    ux /= l;
    uy /= l;
    uz /= l;
    const vx = ny * uz - nz * uy;
    const vy = nz * ux - nx * uz;
    const vz = nx * uy - ny * ux;
    let open = 0;
    for (const [a, b, c] of dirs) {
      const d = around.hit(p[i * 3] + nx * 8e-4, p[i * 3 + 1] + ny * 8e-4, p[i * 3 + 2] + nz * 8e-4, ux * a + vx * b + nx * c, uy * a + vy * b + ny * c, uz * a + vz * b + nz * c, far);
      open += d / far;
    }
    out[i] = open / rays;
  }
  return out;
}

// ---------------------------------------------------------------------------------------- fewer triangles

/** a sum of squared distances to planes */
const PLANE = 10;
function addPlane(q: Float64Array, i: number, a: number, b: number, c: number, d: number, w: number) {
  const k = i * PLANE;
  q[k] += w * a * a;
  q[k + 1] += w * a * b;
  q[k + 2] += w * a * c;
  q[k + 3] += w * a * d;
  q[k + 4] += w * b * b;
  q[k + 5] += w * b * c;
  q[k + 6] += w * b * d;
  q[k + 7] += w * c * c;
  q[k + 8] += w * c * d;
  q[k + 9] += w * d * d;
}
function costAt(q: Float64Array, i: number, j: number, x: number, y: number, z: number) {
  const a = i * PLANE;
  const b = j * PLANE;
  const s = (k: number) => q[a + k] + q[b + k];
  return s(0) * x * x + 2 * s(1) * x * y + 2 * s(2) * x * z + 2 * s(3) * x + s(4) * y * y + 2 * s(5) * y * z + 2 * s(6) * y + s(7) * z * z + 2 * s(8) * z + s(9);
}

/**
 * Takes triangles away where they are missed least: an edge is closed by moving one of its ends onto the
 * other, so every vertex that stays keeps its place, its normal and its bones. `fixed` vertices stay.
 * Returns the triangles left at each of the `targets` (their numbers, falling).
 */
export function simplify(p: Float32Array, triangles: ArrayLike<number>, targets: number[], fixed?: (v: number) => boolean, weight?: (v: number) => number): Tris[] {
  const nv = p.length / 3;
  const idx = Uint32Array.from(triangles);
  const alive = new Uint8Array(idx.length / 3).fill(1);
  let left = idx.length / 3;
  const at: Set<number>[] = Array.from({ length: nv }, () => new Set());
  for (let t = 0; t < alive.length; t++) {
    if (idx[t * 3] === idx[t * 3 + 1] || idx[t * 3 + 1] === idx[t * 3 + 2] || idx[t * 3] === idx[t * 3 + 2]) {
      alive[t] = 0;
      left--;
    } else for (let c = 0; c < 3; c++) at[idx[t * 3 + c]].add(t);
  }
  const q = new Float64Array(nv * PLANE);
  const normal = (a: number, b: number, c: number, out: number[]) => {
    const e1x = p[b * 3] - p[a * 3];
    const e1y = p[b * 3 + 1] - p[a * 3 + 1];
    const e1z = p[b * 3 + 2] - p[a * 3 + 2];
    const e2x = p[c * 3] - p[a * 3];
    const e2y = p[c * 3 + 1] - p[a * 3 + 1];
    const e2z = p[c * 3 + 2] - p[a * 3 + 2];
    out[0] = e1y * e2z - e1z * e2y;
    out[1] = e1z * e2x - e1x * e2z;
    out[2] = e1x * e2y - e1y * e2x;
    const l = Math.hypot(out[0], out[1], out[2]);
    for (let k = 0; k < 3; k++) out[k] /= l || 1;
    return l / 2;
  };
  const n: number[] = [0, 0, 0];
  const edges = new Map<number, number>();
  const key = (a: number, b: number) => (a < b ? a * nv + b : b * nv + a);
  for (let t = 0; t < alive.length; t++) {
    if (!alive[t]) continue;
    const v = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
    const area = normal(v[0], v[1], v[2], n);
    const d = -(n[0] * p[v[0] * 3] + n[1] * p[v[0] * 3 + 1] + n[2] * p[v[0] * 3 + 2]);
    for (const i of v) addPlane(q, i, n[0], n[1], n[2], d, area * (weight?.(i) ?? 1));
    for (let c = 0; c < 3; c++) edges.set(key(v[c], v[(c + 1) % 3]), (edges.get(key(v[c], v[(c + 1) % 3])) ?? 0) + 1);
  }
  // open edges stay where they are: walls standing on them
  const rim = new Uint8Array(nv);
  for (let t = 0; t < alive.length; t++) {
    if (!alive[t]) continue;
    for (let c = 0; c < 3; c++) {
      const a = idx[t * 3 + c];
      const b = idx[t * 3 + ((c + 1) % 3)];
      if (edges.get(key(a, b)) !== 1) continue;
      rim[a] = rim[b] = 1;
      normal(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2], n);
      const ex = p[b * 3] - p[a * 3];
      const ey = p[b * 3 + 1] - p[a * 3 + 1];
      const ez = p[b * 3 + 2] - p[a * 3 + 2];
      const wx = ey * n[2] - ez * n[1];
      const wy = ez * n[0] - ex * n[2];
      const wz = ex * n[1] - ey * n[0];
      const l = Math.hypot(wx, wy, wz) || 1;
      const d = -(wx * p[a * 3] + wy * p[a * 3 + 1] + wz * p[a * 3 + 2]) / l;
      for (const i of [a, b]) addPlane(q, i, wx / l, wy / l, wz / l, d, l * l * 8);
    }
  }
  // a heap of the edges that cost least, with out-of-date entries skipped
  const age = new Uint32Array(nv);
  const heap: { c: number; a: number; b: number; s: number }[] = [];
  const push = (e: (typeof heap)[0]) => {
    let i = heap.push(e) - 1;
    while (i > 0) {
      const u = (i - 1) >> 1;
      if (heap[u].c <= heap[i].c) break;
      [heap[u], heap[i]] = [heap[i], heap[u]];
      i = u;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let m = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c].c < heap[m].c) m = c;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const open = (a: number, b: number) => {
    let k = 0;
    for (const t of at[a]) if (at[b].has(t)) k++;
    return k === 1;
  };
  /** a goes onto b */
  const offer = (a: number, b: number) => {
    if (fixed?.(a)) return;
    // an open edge only slides along itself
    if (rim[a] && !(rim[b] && open(a, b))) return;
    const x = p[b * 3];
    const y = p[b * 3 + 1];
    const z = p[b * 3 + 2];
    const far = (p[a * 3] - x) ** 2 + (p[a * 3 + 1] - y) ** 2 + (p[a * 3 + 2] - z) ** 2;
    push({ c: Math.max(0, costAt(q, a, b, x, y, z)) + far * 1e-9, a, b, s: age[a] + age[b] });
  };
  for (const k of edges.keys()) {
    const a = Math.floor(k / nv);
    const b = k % nv;
    offer(a, b);
    offer(b, a);
  }
  const m: number[] = [0, 0, 0];
  const around = (v: number) => {
    const s = new Set<number>();
    for (const t of at[v]) for (let c = 0; c < 3; c++) if (idx[t * 3 + c] !== v) s.add(idx[t * 3 + c]);
    return s;
  };
  const fits = (a: number, b: number) => {
    const nb = around(b);
    let shared = 0;
    for (const v of around(a)) if (nb.has(v)) shared++;
    let common = 0;
    for (const t of at[a]) if (at[b].has(t)) common++;
    if (!common || shared !== common) return false;
    for (const t of at[a]) {
      if (at[b].has(t)) continue;
      const v = [idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]];
      normal(v[0], v[1], v[2], n);
      const w = v.map((x) => (x === a ? b : x));
      const area = normal(w[0], w[1], w[2], m);
      if (area < 1e-10 || n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0.35) return false;
    }
    return true;
  };
  const out: Tris[] = [];
  for (const target of targets) {
    while (left > target && heap.length) {
      const e = pop();
      const { a, b } = e;
      if (e.s !== age[a] + age[b] || !at[a].size || !at[b].size || !fits(a, b)) continue;
      for (const t of [...at[a]]) {
        if (at[b].has(t)) {
          alive[t] = 0;
          left--;
          for (let c = 0; c < 3; c++) at[idx[t * 3 + c]].delete(t);
        } else {
          for (let c = 0; c < 3; c++) if (idx[t * 3 + c] === a) idx[t * 3 + c] = b;
          at[b].add(t);
        }
      }
      at[a].clear();
      for (let k = 0; k < PLANE; k++) q[b * PLANE + k] += q[a * PLANE + k];
      age[b] += 1 + age[a];
      for (const v of around(b)) {
        age[v]++;
      }
      for (const v of around(b)) {
        offer(v, b);
        offer(b, v);
        for (const u of around(v)) if (u !== b) {
          offer(v, u);
          offer(u, v);
        }
      }
    }
    const r: number[] = [];
    for (let t = 0; t < alive.length; t++) if (alive[t]) r.push(idx[t * 3], idx[t * 3 + 1], idx[t * 3 + 2]);
    out.push(Uint32Array.from(r));
  }
  return out;
}
