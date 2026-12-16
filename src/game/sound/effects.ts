/**
 * Short sounds around the engine, computed once per audio context: shots of the exhaust, the boost
 * leaving a turbo, the open air behind a car. Pure maths, repeatable.
 */

/** repeatable noise -1 … 1 */
function noise(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

/** one-pole low pass with a cut-off that may move */
const pole = (hz: number, rate: number) => 1 - Math.exp((-2 * Math.PI * hz) / rate);

/**
 * A shot in the exhaust: the pressure wave (a sharp rise and the under-pressure behind it), the pipe
 * ringing after it, and torn gas. `size` 0 = a dry crackle, 1 = the bang of a rally car's anti-lag.
 */
export function exhaustShot(rate: number, seed: number, size: number): Float32Array {
  const r = noise(seed * 7919 + 13);
  const u = () => (r() + 1) / 2;
  const len = Math.floor(rate * (0.07 + 0.16 * size));
  const out = new Float32Array(len);
  const pipe = 95 + u() * 70 - size * 25;
  const ring = 330 + u() * 260;
  const wave = 0.0016 + 0.0016 * size + u() * 0.0008;
  let lp = 0;
  let hp = 0;
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    // N-shaped pressure wave
    const n = t < wave ? 1 - (2 * t) / wave : 0;
    const x = r();
    lp += (x - lp) * pole(900 + 5200 * Math.exp(-t * (90 - 45 * size)), rate);
    hp += (lp - hp) * pole(180, rate);
    const gas = (lp - hp) * Math.exp(-t * (75 - 42 * size));
    const body = Math.sin(2 * Math.PI * pipe * t * (1 - 0.8 * t)) * Math.exp(-t * (46 - 22 * size)) * (0.35 + 0.5 * size);
    const tube = Math.sin(2 * Math.PI * ring * t) * Math.exp(-t * 85) * 0.35;
    out[i] = n * 0.9 + gas * 1.7 + body + tube;
  }
  return finish(out, rate, 1);
}

/** the boost leaves through the relief valve: a hiss that falls in pitch */
export function valveHiss(rate: number, seed: number): Float32Array {
  const r = noise(seed * 104729 + 5);
  const len = Math.floor(rate * 0.42);
  const out = new Float32Array(len);
  let a = 0;
  let b = 0;
  let c = 0;
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    const hz = 2600 + 4600 * Math.exp(-t * 9);
    const x = r();
    a += (x - a) * pole(hz, rate);
    b += (a - b) * pole(hz, rate);
    c += (b - c) * pole(hz * 0.35, rate);
    out[i] = (b - c) * Math.min(1, t / 0.006) * Math.exp(-t * 8.5);
  }
  return finish(out, rate, 0.7);
}

/** no valve: the boost beats back through the compressor blades, slower and slower */
export function compressorFlutter(rate: number, seed: number): Float32Array {
  const r = noise(seed * 15485863 + 3);
  const len = Math.floor(rate * 0.62);
  const out = new Float32Array(len);
  let a = 0;
  let b = 0;
  let phase = 0;
  for (let i = 0; i < len; i++) {
    const t = i / rate;
    phase += (34 - 26 * t) / rate;
    const u = phase % 1;
    const beat = Math.exp(-u * 5.5) * Math.min(1, u / 0.06);
    const x = r();
    const hz = 1500 + 1900 * beat * Math.exp(-t * 2);
    a += (x - a) * pole(hz, rate);
    b += (a - b) * pole(420, rate);
    out[i] = (a - b) * beat * Math.exp(-t * 4.6);
  }
  return finish(out, rate, 0.8);
}

/**
 * The road behind the car: a few early reflections (ground, walls, trees) and a short soft tail; with
 * `tunnel` the long hard one of a concrete tube. Two channels.
 */
export function openAir(rate: number, tunnel: boolean): Float32Array[] {
  const len = Math.floor(rate * (tunnel ? 1.5 : 0.55));
  return [0, 1].map((ch) => {
    const r = noise(tunnel ? 91 + ch * 57 : 17 + ch * 31);
    const u = () => (r() + 1) / 2;
    const out = new Float32Array(len);
    const n = tunnel ? 26 : 9;
    for (let k = 0; k < n; k++) {
      const t = tunnel ? 0.008 + 0.16 * (k / n) ** 1.3 + u() * 0.012 : 0.011 + 0.15 * (k / n) ** 1.4 + u() * 0.016;
      const i = Math.floor(t * rate);
      const g = (tunnel ? 0.42 * Math.exp(-t * 5) : 0.3 * Math.exp(-t * 13)) * (r() > 0 ? 1 : -1);
      // a wall is no mirror: each reflection is smeared over a fraction of a millisecond
      for (let q = 0; q < 24 && i + q < len; q++) out[i + q] += (g * Math.exp(-q / 6)) / 4;
    }
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / rate;
      lp += (r() - lp) * pole((tunnel ? 5200 : 3400) * Math.exp(-t * (tunnel ? 1.6 : 4)) + 250, rate);
      out[i] += lp * (tunnel ? 0.075 * Math.exp(-t * 3.4) : 0.04 * Math.exp(-t * 11)) * Math.min(1, t / 0.02);
    }
    return out;
  });
}

/** removes the constant part, fades the last bit and brings the peak to `peak` */
function finish(out: Float32Array, rate: number, peak: number): Float32Array {
  let m = 0;
  for (const v of out) m = Math.max(m, Math.abs(v));
  const fade = Math.floor(rate * 0.012);
  for (let i = 0; i < out.length; i++) out[i] *= (peak / (m || 1)) * Math.min(1, (out.length - i) / fade);
  return out;
}
