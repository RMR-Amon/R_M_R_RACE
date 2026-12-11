import { makeRng } from '../rng';

/** smooth random values over the plane: the same landscape on every start */
export class Noise {
  private readonly perm = new Uint8Array(512);
  private readonly val = new Float32Array(256);

  constructor(seed: number) {
    const rng = makeRng(seed * 7919 + 17);
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
    for (let i = 0; i < 256; i++) this.val[i] = rng.next() * 2 - 1;
  }

  /** -1 … 1, changes over about one unit */
  at(x: number, z: number) {
    const xi = Math.floor(x);
    const zi = Math.floor(z);
    const fx = x - xi;
    const fz = z - zi;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const w = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const { perm, val } = this;
    const a = perm[xi & 255];
    const b = perm[(xi + 1) & 255];
    const z0 = zi & 255;
    const z1 = (zi + 1) & 255;
    const v00 = val[perm[a + z0]];
    const v10 = val[perm[b + z0]];
    const v01 = val[perm[a + z1]];
    const v11 = val[perm[b + z1]];
    const p = v00 + (v10 - v00) * u;
    const q = v01 + (v11 - v01) * u;
    return p + (q - p) * w;
  }

  /** several sizes of hills on top of each other, about -1 … 1 */
  fbm(x: number, z: number, octaves = 4, gain = 0.5) {
    let v = 0;
    let a = 1;
    let sum = 0;
    for (let i = 0; i < octaves; i++) {
      v += this.at(x, z) * a;
      sum += a;
      a *= gain;
      // (turned a little from size to size: no grid shows through)
      const nx = x * 1.62 + z * 1.18 + 13.7;
      z = z * 1.62 - x * 1.18 + 5.3;
      x = nx;
    }
    return v / sum;
  }

  /** sharp crests, 0 … 1 */
  ridge(x: number, z: number, octaves = 4) {
    let v = 0;
    let a = 1;
    let sum = 0;
    let prev = 1;
    for (let i = 0; i < octaves; i++) {
      const r = 1 - Math.abs(this.at(x, z));
      const s = r * r * prev;
      v += s * a;
      sum += a;
      prev = r;
      a *= 0.5;
      const nx = x * 1.6 + z * 1.2 + 7.1;
      z = z * 1.6 - x * 1.2 + 3.9;
      x = nx;
    }
    return v / sum;
  }
}

export const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
