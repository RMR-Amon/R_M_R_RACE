/**
 * Two small pictures that repeat without a seam and give every large surface its fine structure:
 *  tDetail  r grain, g blotches, b small things that lie around (leaves, petals, pebbles: 0 = nothing,
 *           otherwise which of two colours), a wide soft noise
 *  tWaves   rg the slope of ripples (0.5 = level), b their height
 */
import * as THREE from 'three';
import { makeRng } from '../rng';
import type { Making, Steps } from './steps';

const N = 512;

/** smooth noise that repeats after `period` steps across the picture, added to `out` */
function addNoise(out: Float32Array, size: number, period: number, amp: number, seed: number) {
  const rng = makeRng(seed);
  const g = new Float32Array(period * period);
  for (let i = 0; i < g.length; i++) g[i] = rng.next() * 2 - 1;
  const col = new Int32Array(size);
  const fx = new Float32Array(size);
  for (let x = 0; x < size; x++) {
    const p = (x / size) * period;
    col[x] = Math.floor(p);
    const f = p - col[x];
    fx[x] = f * f * f * (f * (f * 6 - 15) + 10);
  }
  for (let y = 0; y < size; y++) {
    const r0 = col[y] * period;
    const r1 = ((col[y] + 1) % period) * period;
    const v = fx[y];
    for (let x = 0; x < size; x++) {
      const c0 = col[x];
      const c1 = (c0 + 1) % period;
      const u = fx[x];
      const a = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * u;
      const b = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * u;
      out[y * size + x] += (a + (b - a) * v) * amp;
    }
  }
}

/** stretches the values to 0 … 255 around their middle */
function toBytes(src: Float32Array, out: Uint8Array, channel: number, gain: number) {
  let sum = 0;
  let sq = 0;
  for (const v of src) {
    sum += v;
    sq += v * v;
  }
  const mean = sum / src.length;
  const dev = Math.sqrt(sq / src.length - mean * mean) || 1;
  for (let i = 0; i < src.length; i++) out[i * 4 + channel] = Math.max(0, Math.min(255, 127.5 + ((src[i] - mean) / dev) * gain));
}

const texture = (data: Uint8Array, size: number, anisotropy: number) => {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
};

/** they are the same in every race: worked out once */
let detail: Uint8Array | null = null;
let waves: Uint8Array | null = null;

/** both are worked out ahead of the race, while the player is in the menu */
export function* prepareDetail(): Steps {
  detail ??= yield* detailBytes();
  yield;
  waves ??= wavesBytes();
}

export function* detailTexture(anisotropy: number): Making<THREE.DataTexture> {
  detail ??= yield* detailBytes();
  return texture(detail, N, anisotropy);
}

function* detailBytes(): Making<Uint8Array> {
  const data = new Uint8Array(N * N * 4);
  // grain: single stones in front of a slightly uneven surface
  const a = new Float32Array(N * N);
  for (const [p, k, seed] of [[256, 0.9, 11], [128, 0.55, 12], [64, 0.3, 13]]) {
    addNoise(a, N, p, k, seed);
    yield;
  }
  const rng = makeRng(99);
  for (let i = 0; i < a.length; i++) a[i] += (rng.next() - 0.5) * 0.9;
  for (let i = 0; i < 5200; i++) {
    const x = rng.int(0, N - 1);
    const y = rng.int(0, N - 1);
    const v = rng.chance(0.7) ? rng.range(0.8, 2.2) : -rng.range(0.8, 1.8);
    for (const [dx, dy, k] of [[0, 0, 1], [1, 0, 0.6], [0, 1, 0.6], [1, 1, 0.4]]) a[((y + dy) % N) * N + ((x + dx) % N)] += v * k;
  }
  toBytes(a, data, 0, 42);
  yield;
  const g = new Float32Array(N * N);
  for (const [p, k] of [[8, 1], [16, 0.75], [32, 0.5], [64, 0.36], [128, 0.2]]) {
    addNoise(g, N, p, k, 20 + p);
    yield;
  }
  toBytes(g, data, 1, 52);
  yield;
  const w = new Float32Array(N * N);
  for (const [p, k] of [[4, 1], [8, 0.5], [16, 0.22]]) {
    addNoise(w, N, p, k, 40 + p);
    yield;
  }
  toBytes(w, data, 3, 54);
  yield;
  // leaves and petals: what hangs over an edge goes on at the opposite one
  for (let i = 0; i < 1150; i++) {
    const x = rng.range(0, N);
    const y = rng.range(0, N);
    const r = rng.range(2.2, 5.2);
    const t = rng.range(0, Math.PI);
    const v = Math.round(rng.range(90, 255));
    const c = Math.cos(t);
    const s = Math.sin(t);
    for (let py = Math.floor(y - r) - 1; py <= y + r + 1; py++)
      for (let px = Math.floor(x - r) - 1; px <= x + r + 1; px++) {
        const ax = px + 0.5 - x;
        const ay = py + 0.5 - y;
        const along = (ax * c + ay * s) / r;
        const across = (ay * c - ax * s) / (r * 0.52);
        const q = Math.hypot(along, across);
        // how far inside the edge, in pixels: soft over one of them
        const inside = q < 0.2 ? 1 : ((1 - q) * q) / Math.hypot(along / r, across / (r * 0.52));
        const cover = Math.max(0, Math.min(1, inside + 0.5));
        const at = (((py + N) % N) * N + ((px + N) % N)) * 4 + 2;
        data[at] += (v - data[at]) * cover;
      }
  }
  return data;
}

const WAVES = 256;

export const wavesTexture = () => texture((waves ??= wavesBytes()), WAVES, 4);

function wavesBytes() {
  const size = WAVES;
  const h = new Float32Array(size * size);
  for (const [p, k] of [[6, 1], [12, 0.8], [24, 0.55], [48, 0.3]]) addNoise(h, size, p, k, 70 + p);
  // sharper crests
  for (let i = 0; i < h.length; i++) h[i] = 1 - Math.abs(h[i]) * 0.9;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = h[y * size + ((x + 1) % size)] - h[y * size + ((x + size - 1) % size)];
      const dy = h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x];
      data[i * 4] = Math.max(0, Math.min(255, 127.5 - dx * 700));
      data[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 - dy * 700));
      data[i * 4 + 2] = Math.max(0, Math.min(255, h[i] * 200));
      data[i * 4 + 3] = 255;
    }
  return data;
}
