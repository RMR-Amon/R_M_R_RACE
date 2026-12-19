/**
 * Two small pictures that repeat without a seam and give every large surface its fine structure:
 *  tDetail  r grain, g blotches, b small things that lie around (leaves, petals, pebbles: 0 = nothing,
 *           otherwise which of two colours), a wide soft noise
 *  tWaves   rg the slope of ripples (0.5 = level), b their height
 * and a short film of the rings that rain leaves on water.
 */
import * as THREE from 'three';
import { makeRng } from '../rng';
import type { Making, Steps } from './steps';

const N = 512;

/** puddles stand where the wide noise of the road is above the first value, and are full above the second */
export const PUDDLE = { from: 0.5, full: 0.62, scale: 0.023 } as const;

/** values worked out between two pauses: a few milliseconds on a weak device */
const PIECE = 1 << 14;

/** smooth noise that repeats after `period` steps across the picture, added to `out`; a few rows at a time */
function* addNoise(out: Float32Array, size: number, period: number, amp: number, seed: number): Steps {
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
  const rows = Math.max(1, Math.floor(PIECE / size));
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
    if (y % rows === rows - 1) yield;
  }
}

/** `each` for every index of n, a piece at a time */
function* inParts(n: number, each: (i: number) => void): Steps {
  for (let from = 0; from < n; from += PIECE) {
    const to = Math.min(n, from + PIECE);
    for (let i = from; i < to; i++) each(i);
    yield;
  }
}

/** stretches the values to 0 … 255 around their middle */
function* toBytes(src: Float32Array, out: Uint8Array, channel: number, gain: number): Steps {
  let sum = 0;
  let sq = 0;
  yield* inParts(src.length, (i) => {
    const v = src[i];
    sum += v;
    sq += v * v;
  });
  const mean = sum / src.length;
  const dev = Math.sqrt(sq / src.length - mean * mean) || 1;
  yield* inParts(src.length, (i) => (out[i * 4 + channel] = Math.max(0, Math.min(255, 127.5 + ((src[i] - mean) / dev) * gain))));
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
  waves ??= yield* wavesBytes();
}

/** how deep the road is under water at a place (0 … 1), as the road shader draws it */
export function puddleAt(x: number, z: number): number {
  if (!detail) return 0;
  const at = (v: number) => Math.floor((v * PUDDLE.scale - Math.floor(v * PUDDLE.scale)) * N) % N;
  const i = (at(z) * N + at(x)) * 4;
  const v = detail[i + 3] / 255 + (detail[i + 1] / 255 - 0.5) * 0.25;
  const k = Math.max(0, Math.min(1, (v - PUDDLE.from) / (PUDDLE.full - PUDDLE.from)));
  return k * k * (3 - 2 * k);
}

export function* detailTexture(anisotropy: number): Making<THREE.DataTexture> {
  detail ??= yield* detailBytes();
  return texture(detail, N, anisotropy);
}

function* detailBytes(): Making<Uint8Array> {
  const data = new Uint8Array(N * N * 4);
  // grain: single stones in front of a slightly uneven surface
  const a = new Float32Array(N * N);
  for (const [p, k, seed] of [[256, 0.9, 11], [128, 0.55, 12], [64, 0.3, 13]]) yield* addNoise(a, N, p, k, seed);
  const rng = makeRng(99);
  yield* inParts(a.length, (i) => (a[i] += (rng.next() - 0.5) * 0.9));
  // (to the right, down, how much)
  const stone = [0, 0, 1, 1, 0, 0.6, 0, 1, 0.6, 1, 1, 0.4];
  for (let i = 0; i < 5200; i++) {
    const x = rng.int(0, N - 1);
    const y = rng.int(0, N - 1);
    const v = rng.chance(0.7) ? rng.range(0.8, 2.2) : -rng.range(0.8, 1.8);
    for (let j = 0; j < stone.length; j += 3) a[((y + stone[j + 1]) % N) * N + ((x + stone[j]) % N)] += v * stone[j + 2];
    if (i % 1300 === 1299) yield;
  }
  yield;
  yield* toBytes(a, data, 0, 42);
  const g = new Float32Array(N * N);
  for (const [p, k] of [[8, 1], [16, 0.75], [32, 0.5], [64, 0.36], [128, 0.2]]) yield* addNoise(g, N, p, k, 20 + p);
  yield* toBytes(g, data, 1, 52);
  const w = new Float32Array(N * N);
  for (const [p, k] of [[4, 1], [8, 0.5], [16, 0.22]]) yield* addNoise(w, N, p, k, 40 + p);
  yield* toBytes(w, data, 3, 54);
  // leaves and petals: what hangs over an edge goes on at the opposite one
  for (let i = 0; i < 1150; i++) {
    if (i % 64 === 63) yield;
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

/** the film of the rings: metres it covers, seconds until it starts again; 128 / 255 = level water, 4 = steepness of a full step */
export const RINGS = { size: 3.2, loop: 1.2 } as const;
const RING_N = 256;
const RING_T = 24;
let film: Uint8Array | null = null;

/** rings that drops leave on water, every one opens and fades within half of the film; it repeats in every direction */
export function* ringsTexture(): Making<THREE.Data3DTexture> {
  film ??= yield* ringBytes();
  const t = new THREE.Data3DTexture(film, RING_N, RING_N, RING_T);
  t.format = THREE.RGFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapNearestFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

function* ringBytes(): Making<Uint8Array> {
  const n = RING_N;
  const data = new Uint8Array(n * n * RING_T * 2).fill(128);
  const life = RING_T / 2;
  // texels of a ring's own measure (0.43 m); the waves run outwards and fade, worked out once along the radius
  const unit = (0.43 / RINGS.size) * n;
  const reach = Math.ceil(unit * 0.49);
  const fine = 8;
  const wave = Array.from({ length: life }, (_, a) => {
    const t = (a + 0.5) / life;
    return Float32Array.from({ length: (reach * 1.5 + 2) * fine }, (_, i) => {
      const w = (i / fine / unit - 0.02 - t * 0.28) * 34;
      return Math.abs(w) > 6.2832 ? 0 : Math.sin(w) * Math.exp(-w * w * 0.09) * (1 - t) ** 2 * 64;
    });
  });
  const rng = makeRng(321);
  for (let i = 0; i < 130; i++) {
    const x = rng.range(0, n);
    const y = rng.range(0, n);
    const from = rng.int(0, RING_T - 1);
    const strong = rng.range(0.45, 1);
    for (let a = 0; a < life; a++) {
      const page = ((from + a) % RING_T) * n * n;
      const wide = Math.min(reach, Math.ceil(unit * (0.02 + 0.28 * ((a + 0.5) / life) + 0.185)));
      for (let dy = -wide; dy <= wide; dy++)
        for (let dx = -wide; dx <= wide; dx++) {
          const ax = Math.floor(x) + dx + 0.5 - x;
          const ay = Math.floor(y) + dy + 0.5 - y;
          const r = Math.sqrt(ax * ax + ay * ay);
          const v = (wave[a][(r * fine) | 0] * strong) / Math.max(r, 0.5);
          if (!v) continue;
          const at = (page + ((Math.floor(y) + dy + n) % n) * n + ((Math.floor(x) + dx + n) % n)) * 2;
          data[at] = Math.max(0, Math.min(255, data[at] + v * ax));
          data[at + 1] = Math.max(0, Math.min(255, data[at + 1] + v * ay));
        }
    }
    if (i % 6 === 5) yield;
  }
  return data;
}

const WAVES = 256;

export function* wavesTexture(): Making<THREE.DataTexture> {
  waves ??= yield* wavesBytes();
  return texture(waves, WAVES, 4);
}

function* wavesBytes(): Making<Uint8Array> {
  const size = WAVES;
  const h = new Float32Array(size * size);
  for (const [p, k] of [[6, 1], [12, 0.8], [24, 0.55], [48, 0.3]]) yield* addNoise(h, size, p, k, 70 + p);
  // sharper crests
  yield* inParts(h.length, (i) => (h[i] = 1 - Math.abs(h[i]) * 0.9));
  const data = new Uint8Array(size * size * 4);
  yield* inParts(h.length, (i) => {
    const x = i % size;
    const y = (i - x) / size;
    const dx = h[y * size + ((x + 1) % size)] - h[y * size + ((x + size - 1) % size)];
    const dy = h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x];
    data[i * 4] = Math.max(0, Math.min(255, 127.5 - dx * 700));
    data[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 - dy * 700));
    data[i * 4 + 2] = Math.max(0, Math.min(255, h[i] * 200));
    data[i * 4 + 3] = 255;
  });
  return data;
}
