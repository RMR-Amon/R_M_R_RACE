/**
 * The engine sound generator. A voice (voices.ts) holds what was measured on recordings of the real
 * car: how strong every half-order of the crankshaft is, how the exhaust colours the sound over the
 * frequency range and how much flow noise lies between the lines, with the throttle open and closed.
 * From these tables this file computes the sound of the engine at a number of fixed speeds. Every
 * cylinder fires its own pulse (with its own header length and strength, as the real ones have), the
 * flow noise swells with the pulses, and the result is brought exactly to the measured levels.
 *
 * All speeds are stored "per engine cycle": a loop holds the same number of samples per cycle at every
 * speed, so all of them can be played by one looping player whose rate is the engine speed, and they
 * always stay in step (see bank.ts and audio.ts). Pure maths without any browser API: the worker of the
 * game, the films (scripts/art/film/sound.ts) and the tests use the same code.
 */

/** measured levels (dB) for one throttle position */
export interface Load {
  /** half-orders 1, 2, 3 … of the crankshaft relative to the firing orders */
  e: number[];
  /** exhaust colour in the bands of BAND_HZ */
  f: number[];
  /** noise between the lines in the same bands */
  n: number[];
}

export interface Voice {
  cyl: number;
  /** moments at which the cylinders fire within an engine cycle (0 … 1); without them: evenly */
  fire?: number[];
  /** engine speeds (rpm): idle, where the driver changes up, the limiter */
  idle: number;
  shift: number;
  red: number;
  on: Load;
  off: Load;
  /** unevenness of the cylinders, 0 (a Formula 1 V10) … 1 (an old rally engine) */
  rough: number;
  /** overall loudness against the other cars (dB) */
  gain: number;
}

/** the bands of the tables: 40 Hz … 15 kHz, 3.5 per octave */
export const BANDS = 31;
export const BAND_HZ = Array.from({ length: BANDS }, (_, i) => 40 * 2 ** (i / 3.5));

/** power per hertz of the noise levels in the tables (they were read off 8192-point spectra at 44.1 kHz) */
const NOISE_HZ = 8192 / (3 * 44100);

const dB = (v: number) => Math.pow(10, v / 20);

/** a table value between two bands; the sound falls off outside of the measured range */
function band(tab: ArrayLike<number>, f: number): number {
  const b = 3.5 * Math.log2(Math.max(f, 1) / 40);
  if (b <= 0) return tab[0] + b * 3.4;
  if (b >= BANDS - 1) return tab[BANDS - 1] - (b - BANDS + 1) * 6;
  const k = Math.floor(b);
  return tab[k] + (tab[k + 1] - tab[k]) * (b - k);
}

// ------------------------------------------------------------------------------------------------ FFT
const twiddles = new Map<number, { c: Float64Array; s: Float64Array }>();

/** in-place complex FFT (power of two); `inverse` without scaling */
export function fft(re: Float64Array, im: Float64Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = re[i];
      re[i] = re[j];
      re[j] = a;
      const b = im[i];
      im[i] = im[j];
      im[j] = b;
    }
  }
  let t = twiddles.get(n);
  if (!t) {
    t = { c: new Float64Array(n / 2), s: new Float64Array(n / 2) };
    for (let i = 0; i < n / 2; i++) {
      t.c[i] = Math.cos((2 * Math.PI * i) / n);
      t.s[i] = -Math.sin((2 * Math.PI * i) / n);
    }
    twiddles.set(n, t);
  }
  const { c, s } = t;
  const sign = inverse ? -1 : 1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0, w = 0; k < half; k++, w += step) {
        const wr = c[w];
        const wi = s[w] * sign;
        const a = i + k;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

/** small repeatable random generator: a car sounds the same in every game */
function random(seed: number) {
  let a = seed >>> 0 || 1;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, gauss: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()) };
}

const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};

/**
 * Phase of a filter that rings after each pulse and never before it (minimum phase) for a colour
 * table, on an even grid up to GRID_HZ.
 */
const GRID = 4096;
const GRID_HZ = 24000;
function ringing(f: ArrayLike<number>): Float64Array {
  const n = GRID * 2;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let k = 0; k <= GRID; k++) {
    const v = (Math.max(-90, band(f, (k * GRID_HZ) / GRID)) * Math.LN10) / 20;
    re[k] = v;
    if (k && k < GRID) re[n - k] = v;
  }
  fft(re, im, true);
  // the cepstrum folded onto positive times
  for (let i = 0; i < n; i++) {
    const w = i === 0 || i === GRID ? 1 : i < GRID ? 2 : 0;
    re[i] = (re[i] / n) * w;
    im[i] = 0;
  }
  fft(re, im);
  return im.slice(0, GRID + 1);
}

// ------------------------------------------------------------------------------------------------ voice
/** one looping player: all its channels hold `cycles` engine cycles in `size` samples */
export interface LoopGroup {
  /** samples per engine cycle: playing rate = rpm / 120 · perCycle / sample rate */
  perCycle: number;
  /** engine speed of each channel, rising; the same list for both throttle positions */
  rpm: number[];
  on: Float32Array[];
  /** throttle closed; empty when the player does not need it (other cars) */
  off: Float32Array[];
}

export interface RenderOptions {
  /** samples in a loop (power of two) */
  size?: number;
  /** speeds per octave */
  density?: number;
  /** also the closed-throttle sound */
  overrun?: boolean;
  /** highest frequency worth computing */
  top?: number;
}

/** what a voice needs once for all its speeds */
export function prepare(id: string, v: Voice) {
  const rnd = random(hash(id));
  // headers of different lengths, cylinders of different strength
  const cyl = Array.from({ length: v.cyl }, (_, c) => ({
    at: v.fire ? v.fire[c] : c / v.cyl,
    late: rnd.gauss() * 0.00012 * (0.4 + v.rough),
    gain: 1 + rnd.gauss() * 0.09 * (0.4 + v.rough),
  }));
  return { cyl, phase: { on: ringing(v.on.f), off: ringing(v.off.f) } };
}
type Prepared = ReturnType<typeof prepare>;

/** level of half-order j: measured, and the same pattern going on above the measured ones */
export function orderLevel(load: Load, cyl: number, j: number): number {
  const e = load.e;
  if (j <= e.length) return e[j - 1];
  const turns = Math.floor(e.length / cyl);
  const last = (turns - 1) * cyl + ((j - 1) % cyl);
  return (e[last] + (e[last - cyl] ?? e[last])) / 2;
}

/** loudness over the engine speed, before the overall level: a shut engine is much quieter */
export function loudness(v: Voice, rpm: number, open: boolean): number {
  const k = Math.max(0, Math.min(1.05, (rpm - v.idle) / (v.red - v.idle)));
  return open ? -15 + 15 * Math.pow(k, 0.55) : -21 + 12 * Math.pow(k, 0.8);
}

/** flow noise that swells with every exhaust pulse, as a spectrum over `size` samples */
function pulsedNoise(v: Voice, p: Prepared, size: number, cycles: number, seed: number) {
  const rnd = random(seed);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const per = size / cycles;
  // strength of each pulse, changing from cycle to cycle
  const n = v.cyl;
  const power = new Float64Array(cycles * n);
  let drift = 0;
  for (let i = 0; i < power.length; i++) {
    drift = drift * 0.9 + rnd.gauss() * 0.12;
    power[i] = Math.max(0.15, p.cyl[i % n].gain + drift * 0.5 + rnd.gauss() * 0.16 * (0.5 + v.rough));
  }
  for (let i = 0, k = 0; i < size; i++) {
    // the last cylinder that fired, and how long ago (1 = the mean time between two of them)
    const x = i / per;
    while (k + 1 < power.length && x >= Math.floor((k + 1) / n) + p.cyl[(k + 1) % n].at) k++;
    const u = (x - Math.floor(k / n) - p.cyl[k % n].at) * n;
    // a fast rise and a slower fall after each opening of an exhaust valve
    const shape = u < 0.12 ? u / 0.12 : Math.exp(-(u - 0.12) * 2.6);
    re[i] = rnd.gauss() * (0.42 + shape * power[k]);
  }
  fft(re, im);
  let e = 0;
  for (let k = 1; k < size / 2; k++) e += re[k] * re[k] + im[k] * im[k];
  const norm = Math.sqrt(size / 2 / e);
  for (let k = 0; k < size; k++) {
    re[k] *= norm;
    im[k] *= norm;
  }
  return { re, im };
}

/** how exactly the pulses come (seconds): the gas arrives a little early or late, which only the high tones notice */
const JITTER = 44e-6;

/**
 * The pulses of all cylinders over one loop, as a spectrum. In the deep tones they line up into the
 * orders of the engine; the higher the tone, the more the small differences from pulse to pulse blur
 * the lines into a hiss that beats with the engine. That is what tells an engine from an organ.
 */
function pulses(v: Voice, p: Prepared, size: number, cycles: number, rpm: number, seed: number) {
  const rnd = random(seed);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const per = size / cycles;
  const rate = (per * rpm) / 120;
  const rough = 0.6 + 0.55 * v.rough;
  // the crankshaft never turns quite evenly: slow waves that close at the end of the loop
  const waves = [2, 3, 5, 8].map((m) => ({ m, a: rnd.gauss() * 34e-6 * rough, b: rnd.next() * 2 * Math.PI }));
  for (let q = 0; q < cycles; q++) {
    for (const c of p.cyl) {
      const t = q + c.at;
      let late = c.late + rnd.gauss() * JITTER * rough;
      for (const w of waves) late += w.a * Math.sin((2 * Math.PI * w.m * t) / cycles + w.b);
      const x = t * per + late * rate + size;
      const k = Math.floor(x);
      const a = c.gain * (1 + rnd.gauss() * 0.07 * rough);
      re[k % size] += a * (1 - x + k);
      re[(k + 1) % size] += a * (x - k);
    }
  }
  fft(re, im);
  return { re, im };
}

/** one loop: the engine at a steady speed */
function renderLoop(
  v: Voice,
  p: Prepared,
  noise: { re: Float64Array; im: Float64Array },
  pulse: { re: Float64Array; im: Float64Array },
  size: number,
  cycles: number,
  rpm: number,
  open: boolean,
  top: number,
): Float32Array {
  const load = open ? v.on : v.off;
  const phase = open ? p.phase.on : p.phase.off;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const fc = rpm / 120;
  const level = loudness(v, rpm, open) + v.gain;
  // ---- the noise between the lines: power per hertz measured, spread over the bins of this loop
  const df = fc / cycles;
  const last = Math.min(size / 2 - 1, Math.floor(top / df));
  const density = Math.sqrt(2 * NOISE_HZ * df);
  // the level only changes slowly with the frequency: computed every few bins
  const hop = 16;
  let a0 = dB(band(load.n, df) + level) * density;
  for (let k = 0; k < last; k += hop) {
    const a1 = dB(band(load.n, (k + hop) * df) + level) * density;
    for (let i = 0; i < hop && k + i < last; i++) {
      const g = a0 + ((a1 - a0) * i) / hop;
      re[k + i] = noise.re[k + i] * g;
      im[k + i] = noise.im[k + i] * g;
    }
    a0 = a1;
  }
  re[0] = im[0] = 0;
  // ---- the orders: what the pulses add up to around each of them, brought to the measured level
  const n = v.cyl;
  const e = load.e;
  let even = 0;
  for (let i = e.length - n; i < e.length; i++) even += Math.pow(10, e[i] / 10) / n;
  even = 10 * Math.log10(even);
  const blur = 2 * Math.PI * JITTER * (0.6 + 0.55 * v.rough);
  const half = cycles >> 1;
  for (let j = 1; j * cycles + half < last; j++) {
    const f = j * fc;
    if (f < 18) continue;
    const a = j * cycles - half;
    let power = 0;
    for (let k = a; k < a + cycles; k++) power += pulse.re[k] * pulse.re[k] + pulse.im[k] * pulse.im[k];
    // where the lines are blurred the orders no longer differ in strength
    const sharp = Math.exp(-((blur * f) ** 2));
    const want = dB(orderLevel(load, n, j) * sharp + even * (1 - sharp) + band(load.f, f) + level);
    const g = want / Math.sqrt(power || 1);
    for (let k = a; k < a + cycles; k++) {
      const x = Math.min(GRID - 1.001, ((k * df) / GRID_HZ) * GRID);
      const i = Math.floor(x);
      const w = phase[i] + (phase[i + 1] - phase[i]) * (x - i);
      const c = Math.cos(w) * g;
      const s = Math.sin(w) * g;
      re[k] += pulse.re[k] * c - pulse.im[k] * s;
      im[k] += pulse.re[k] * s + pulse.im[k] * c;
    }
  }
  // the real part of the inverse transform of a one-sided spectrum
  fft(re, im, true);
  const out = new Float32Array(size);
  for (let i = 0; i < size; i++) out[i] = re[i];
  return out;
}

/** the speeds of a voice, closer together where the ear hears the engine pull */
export function speeds(v: Voice, density: number): number[] {
  const lo = v.idle * 0.94;
  const hi = v.red * 1.01;
  const n = Math.max(3, Math.round(Math.log2(hi / lo) * density) + 1);
  return Array.from({ length: n }, (_, i) => lo * Math.pow(hi / lo, i / (n - 1)));
}

/**
 * Renders a voice: one group of loops per range of engine speed. `onGroup` gets each group as soon as
 * it is ready.
 */
export function renderVoice(id: string, v: Voice, o: RenderOptions = {}, onGroup?: (g: LoopGroup) => void): LoopGroup[] {
  const { size = 65536, density = 5, overrun = true, top = 15500 } = o;
  const p = prepare(id, v);
  const all = speeds(v, density);
  const groups: LoopGroup[] = [];
  for (let i = 0; i < all.length; ) {
    // enough samples per cycle for the whole range of frequencies at the slowest speed of the group
    const perCycle = Math.min(size / 4, 2 ** Math.ceil(Math.log2((Math.min(top, 15500) * 2.1 * 120) / all[i])));
    const rpm: number[] = [];
    // neighbouring groups share a speed, so that the sound can pass from one to the other
    let k = i;
    while (k < all.length && all[k] <= all[i] * 2.3) rpm.push(all[k++]);
    const cycles = size / perCycle;
    const noise = pulsedNoise(v, p, size, cycles, hash(id) + i);
    const g: LoopGroup = { perCycle, rpm, on: [], off: [] };
    for (const r of rpm) {
      const pulse = pulses(v, p, size, cycles, r, hash(id) + i * 31 + 7);
      g.on.push(renderLoop(v, p, noise, pulse, size, cycles, r, true, top));
      if (overrun) g.off.push(renderLoop(v, p, noise, pulse, size, cycles, r, false, top));
    }
    groups.push(g);
    onGroup?.(g);
    if (k >= all.length) break;
    i = k - 1;
  }
  return groups;
}

/** gain of every speed of a group for an engine speed: the two neighbours share the sound */
export function speedGains(groups: { rpm: number[] }[], rpm: number): number[][] {
  const flat: { g: number; i: number; rpm: number }[] = [];
  groups.forEach((x, g) =>
    x.rpm.forEach((r, i) => {
      // the speed two groups share belongs to the upper one
      if (g < groups.length - 1 && i === x.rpm.length - 1) return;
      flat.push({ g, i, rpm: r });
    }),
  );
  const out = groups.map((x) => x.rpm.map(() => 0));
  const r = Math.max(flat[0].rpm, Math.min(flat[flat.length - 1].rpm, rpm));
  let k = 0;
  while (k < flat.length - 2 && flat[k + 1].rpm <= r) k++;
  const a = flat[k];
  const b = flat[k + 1];
  const u = Math.log(r / a.rpm) / Math.log(b.rpm / a.rpm);
  // between two groups the shared speed is played by the lower group up to its edge, then by the upper
  if (a.g !== b.g) {
    const low = groups[a.g];
    out[a.g][a.i] = 1 - u;
    out[a.g][low.rpm.length - 1] = u;
    return out;
  }
  out[a.g][a.i] += 1 - u;
  out[b.g][b.i] += u;
  return out;
}
