/**
 * The sound of the intro, made to the picture with the browser's own synthesizer (an OfflineAudioContext):
 *
 *  - the engines of the two cars from where they are in every frame: loud when near the camera, higher
 *    while they come closer and lower once they pass (Doppler), left or right as in the picture, an
 *    octave down and muffled in slow motion;
 *  - the wind of the moving cameras;
 *  - a score on the times of INTRO_FILM: a driving pulse with hits on the cuts, a riser into the jump,
 *    a slow-motion drop over the river, a moment of silence, and the big chord under the title.
 */
import { INTRO_FILM } from '../../../src/data/introFilm';
import type { ShotKind } from './edit';

export interface CarSample {
  /** metres from the camera */
  dist: number;
  /** left (-1) to right (1) in the picture */
  x: number;
  /** of the top speed */
  speed: number;
  air: boolean;
}

export interface FrameSample {
  /** film seconds */
  t: number;
  /** race seconds per film second */
  pace: number;
  shot: ShotKind | null;
  /** the first frame of a shot */
  cut: boolean;
  /** 0 black .. 1 */
  fade: number;
  cars: [CarSample, CarSample] | null;
  engines: [string, string] | null;
}

const RATE = 48000;
const FRAME = 1 / 30;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** a note name (A4 = 440) in Hz */
function hz(name: string) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error(name);
  const base = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }[m[1] as 'C'];
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return 440 * 2 ** ((base + acc + (Number(m[3]) - 4) * 12) / 12);
}

/** deterministic noise */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

class Desk {
  readonly ctx: OfflineAudioContext;
  /** everything ends here (through the compressor) */
  readonly master: GainNode;
  readonly verb: GainNode;
  /** the engines go through a filter that closes in slow motion */
  readonly engines: GainNode;
  readonly engineTone: BiquadFilterNode;
  readonly fx: GainNode;
  readonly music: GainNode;
  readonly noise: AudioBuffer;

  constructor(ctx: OfflineAudioContext) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 8;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    comp.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(comp);

    // the room: a long dark tail made of decaying noise
    const conv = ctx.createConvolver();
    conv.buffer = this.impulse(3.2);
    this.verb = ctx.createGain();
    this.verb.gain.value = 1;
    this.verb.connect(conv);
    const back = ctx.createGain();
    back.gain.value = 0.55;
    conv.connect(back).connect(this.master);

    this.engineTone = ctx.createBiquadFilter();
    this.engineTone.type = 'lowpass';
    this.engineTone.frequency.value = 16000;
    this.engineTone.Q.value = 0.5;
    this.engines = ctx.createGain();
    this.engines.gain.value = 0.4;
    this.engines.connect(this.engineTone).connect(this.master);
    const engSend = ctx.createGain();
    engSend.gain.value = 0.12;
    this.engineTone.connect(engSend).connect(this.verb);

    this.fx = ctx.createGain();
    this.fx.connect(this.master);
    const fxSend = ctx.createGain();
    fxSend.gain.value = 0.35;
    this.fx.connect(fxSend).connect(this.verb);

    this.music = ctx.createGain();
    this.music.connect(this.master);
    const muSend = ctx.createGain();
    muSend.gain.value = 0.3;
    this.music.connect(muSend).connect(this.verb);

    const r = rng(7);
    this.noise = ctx.createBuffer(2, RATE * 4, RATE);
    for (let c = 0; c < 2; c++) {
      const d = this.noise.getChannelData(c);
      for (let i = 0; i < d.length; i++) d[i] = r();
    }
  }

  private impulse(seconds: number) {
    const ctx = this.ctx;
    const n = Math.floor(seconds * RATE);
    const b = ctx.createBuffer(2, n, RATE);
    for (let c = 0; c < 2; c++) {
      const r = rng(11 + c * 31);
      const d = b.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / RATE;
        // darker as it fades: a one-pole low pass that closes over the tail
        const k = 0.6 - 0.45 * Math.min(1, t / seconds);
        lp += (r() - lp) * k;
        d[i] = t < 0.012 ? 0 : lp * Math.exp(-t * 2.4) * 0.9;
      }
    }
    return b;
  }

  /** looping noise from `t0` to `t1` */
  noiseSource(t0: number, t1: number, offset = 0) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.start(t0, offset % 4);
    s.stop(t1);
    return s;
  }

  /** an oscillator from `t0` to `t1` */
  osc(type: OscillatorType, f: number, t0: number, t1: number, detune = 0) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.start(t0);
    o.stop(t1);
    return o;
  }

  gain(v = 1) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    return g;
  }

  filter(type: BiquadFilterType, f: number, q = 0.7) {
    const b = this.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }

  pan(v: number) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = v;
    return p;
  }
}

/** an envelope: [time, value] points, linear between them (exponential where `exp`) */
function env(p: AudioParam, points: [number, number][], exp = false) {
  // an exponential ramp cannot start or end at zero
  const at = (v: number) => (exp ? Math.max(1e-4, v) : v);
  p.cancelScheduledValues(0);
  p.setValueAtTime(at(points[0][1]), points[0][0]);
  for (let i = 1; i < points.length; i++) {
    const [t, v] = points[i];
    if (exp) p.exponentialRampToValueAtTime(at(v), t);
    else p.linearRampToValueAtTime(v, t);
  }
}

// ------------------------------------------------------------------------------------------- engines

/** cylinders, red line, gears */
const ENGINES: Record<string, [number, number, number]> = {
  v12: [12, 9200, 7],
  v10: [10, 8700, 7],
  v8: [8, 8400, 6],
  v6: [6, 8000, 6],
  f1h: [6, 11000, 8],
  boxer: [6, 8200, 5],
  i5: [5, 7800, 5],
  i4: [4, 7600, 5],
  diesel: [6, 5200, 6],
};

function engineVoices(desk: Desk, frames: FrameSample[]) {
  let i = 0;
  while (i < frames.length) {
    const f = frames[i];
    if (!f.cars || !f.engines) {
      i++;
      continue;
    }
    const key = f.engines.join();
    let j = i;
    while (j < frames.length && frames[j].cars && frames[j].engines?.join() === key) j++;
    if (j - i >= 3) for (const c of [0, 1] as const) voice(desk, frames.slice(i, j), c, f.engines[c]);
    i = j;
  }
}

function voice(desk: Desk, seg: FrameSample[], c: 0 | 1, engine: string) {
  const ctx = desk.ctx;
  const [cyl, red, gears] = ENGINES[engine] ?? ENGINES.v8;
  const n = seg.length;
  const t0 = seg[0].t;
  const len = n * FRAME;
  const fCurve = new Float32Array(n);
  const gCurve = new Float32Array(n);
  const pCurve = new Float32Array(n);
  const cutCurve = new Float32Array(n);
  let gear = 0;
  let prev = seg[0].cars![c].dist;
  for (let k = 0; k < n; k++) {
    const fr = seg[k];
    const s = fr.cars![c];
    // the gearbox: up near the red line, down again with some room (no flutter between two gears)
    const x = clamp(s.speed, 0.05, 1.02) * gears;
    if (gear === 0) gear = Math.max(1, Math.floor(x));
    if (x > gear + 1.03) gear++;
    else if (x < gear - 0.05) gear--;
    gear = clamp(gear, 1, gears);
    const inGear = clamp(x - gear, 0, 1);
    const rpm = red * (0.6 + 0.38 * inGear);
    // Doppler from how fast the distance changes in race time (a cut is no movement)
    const d = fr.cut ? s.dist : prev;
    const vr = clamp((s.dist - d) / FRAME / Math.max(0.08, fr.pace), -160, 160);
    prev = s.dist;
    const doppler = 343 / (343 + vr);
    const slow = fr.pace ** 0.55;
    fCurve[k] = (rpm / 60) * (cyl / 2) * doppler * slow;
    gCurve[k] = fr.fade * (1 / (1 + (s.dist / 7) ** 1.3)) * (c === 0 ? 1 : 0.85);
    pCurve[k] = clamp(s.x * 0.8, -0.95, 0.95);
    cutCurve[k] = clamp(fCurve[k] * 5, 900, 9000);
  }
  // the voice: firing note, half and crank orders, a rasp on top, all a little overdriven
  const sum = desk.gain(1);
  const parts: [OscillatorType, number, number, number][] = [
    ['sawtooth', 1, 0.5, 0],
    ['square', 0.5, 0.3, 4],
    ['sawtooth', 1.5, 0.12, -6],
    ['triangle', 2 / cyl, 0.35, 0],
    ['sawtooth', 2, 0.08, 9],
  ];
  for (const [type, mult, level, det] of parts) {
    const o = desk.osc(type, 100, t0, t0 + len + 0.05, det);
    const scaled = new Float32Array(n);
    for (let k = 0; k < n; k++) scaled[k] = Math.max(10, fCurve[k] * mult);
    o.frequency.setValueCurveAtTime(scaled, t0, len);
    o.connect(desk.gain(level)).connect(sum);
  }
  const shaper = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * 2.2) / Math.tanh(2.2);
  }
  shaper.curve = curve;
  const lp = desk.filter('lowpass', 3000, 0.9);
  lp.frequency.setValueCurveAtTime(cutCurve, t0, len);
  // intake and exhaust hiss
  const hiss = desk.noiseSource(t0, t0 + len + 0.05, c * 1.3);
  const bp = desk.filter('bandpass', 2000, 1.2);
  const hissCurve = new Float32Array(n);
  for (let k = 0; k < n; k++) hissCurve[k] = clamp(fCurve[k] * 3, 400, 8000);
  bp.frequency.setValueCurveAtTime(hissCurve, t0, len);
  hiss.connect(bp).connect(desk.gain(0.06)).connect(sum);

  const level = desk.gain(0);
  level.gain.setValueCurveAtTime(gCurve, t0, len);
  const edge = desk.gain(0);
  env(edge.gain, [
    [t0, 0],
    [t0 + 0.006, 1],
    [t0 + len - 0.01, 1],
    [t0 + len, 0],
  ]);
  const pan = desk.pan(0);
  pan.pan.setValueCurveAtTime(pCurve, t0, len);
  sum.connect(shaper).connect(lp).connect(level).connect(edge).connect(pan).connect(desk.engines);
}

/** slow motion closes the engines' filter (they sound far away and under water) */
function slowTone(desk: Desk, frames: FrameSample[]) {
  const n = frames.length;
  const curve = new Float32Array(n);
  for (let k = 0; k < n; k++) curve[k] = 700 + 15000 * clamp((frames[k].pace - 0.3) / 0.7, 0, 1) ** 2;
  desk.engineTone.frequency.setValueCurveAtTime(curve, frames[0].t, n * FRAME);
}

/** the wind of the moving cameras */
function wind(desk: Desk, frames: FrameSample[]) {
  const LEVEL: Partial<Record<ShotKind, number>> = { wheel: 0.5, bumper: 0.5, chase: 0.32, front: 0.26, side: 0.16, heli: 0.24, orbit: 0.22, roadside: 0.08, jump: 0.12 };
  const n = frames.length;
  const g = new Float32Array(n);
  const f = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const fr = frames[k];
    const sp = fr.cars ? fr.cars[0].speed : 0;
    g[k] = fr.shot ? (LEVEL[fr.shot] ?? 0.1) * fr.fade * sp * fr.pace ** 0.8 : 0;
    f[k] = 500 + 1800 * sp * fr.pace;
  }
  const src = desk.noiseSource(0, n * FRAME + 0.1, 2.1);
  const lp = desk.filter('lowpass', 1000, 0.4);
  lp.frequency.setValueCurveAtTime(f, 0, n * FRAME);
  const hp = desk.filter('highpass', 120, 0.5);
  const lv = desk.gain(0);
  lv.gain.setValueCurveAtTime(g, 0, n * FRAME);
  src.connect(hp).connect(lp).connect(lv).connect(desk.fx);
}

// ------------------------------------------------------------------------------------------- the score

/** a cinematic hit: a falling sub, a crack and a boom in the room */
function hit(desk: Desk, t: number, size: number, pan = 0) {
  const sub = desk.osc('sine', 150, t, t + 1.6);
  env(sub.frequency, [
    [t, 150],
    [t + 0.12, 52],
    [t + 1.2, 34],
  ], true);
  const sg = desk.gain(0);
  env(sg.gain, [
    [t, 0],
    [t + 0.005, 0.9 * size],
    [t + 1.5, 0.001],
  ], true);
  sub.connect(sg).connect(desk.fx);
  const crack = desk.noiseSource(t, t + 0.35, t * 3.1);
  const bp = desk.filter('bandpass', 1800, 0.8);
  const cg = desk.gain(0);
  env(cg.gain, [
    [t, 0],
    [t + 0.002, 0.55 * size],
    [t + 0.25, 0.001],
  ], true);
  crack.connect(bp).connect(cg).connect(desk.pan(pan)).connect(desk.fx);
  const boom = desk.noiseSource(t, t + 1.4, t * 5.3);
  const lp = desk.filter('lowpass', 260, 1.2);
  const bg = desk.gain(0);
  env(bg.gain, [
    [t, 0],
    [t + 0.01, 0.8 * size],
    [t + 1.3, 0.001],
  ], true);
  boom.connect(lp).connect(bg).connect(desk.fx);
}

/** air rushing into a cut */
function whoosh(desk: Desk, at: number, len: number, from: number, to: number, size = 1) {
  const t = at - len;
  const src = desk.noiseSource(t, at + 0.2, at * 7.7);
  const bp = desk.filter('bandpass', 500, 1.6);
  env(bp.frequency, [
    [t, 300],
    [at, 3200],
    [at + 0.15, 1200],
  ], true);
  const g = desk.gain(0);
  env(g.gain, [
    [t, 0.0001],
    [at - 0.03, 0.32 * size],
    [at + 0.15, 0.0001],
  ], true);
  const p = desk.pan(from);
  env(p.pan, [
    [t, from],
    [at + 0.1, to],
  ]);
  src.connect(bp).connect(g).connect(p).connect(desk.fx);
}

/** one bass note of the pulse */
function bass(desk: Desk, t: number, f: number, open: number, len = 0.19) {
  const g = desk.gain(0);
  env(g.gain, [
    [t, 0],
    [t + 0.004, 0.22],
    [t + len, 0.0001],
  ], true);
  const lp = desk.filter('lowpass', 300, 5);
  env(lp.frequency, [
    [t, 260 + 2400 * open],
    [t + len, 140],
  ], true);
  for (const det of [-9, 9]) desk.osc('sawtooth', f, t, t + len + 0.02, det).connect(lp);
  desk.osc('sine', f / 2, t, t + len + 0.02).connect(desk.gain(0.6)).connect(g);
  lp.connect(g).connect(desk.music);
}

/** a short hat */
function hat(desk: Desk, t: number, v: number) {
  const s = desk.noiseSource(t, t + 0.06, t * 13.7);
  const hp = desk.filter('highpass', 7500, 0.8);
  const g = desk.gain(0);
  env(g.gain, [
    [t, 0],
    [t + 0.001, v],
    [t + 0.045, 0.0001],
  ], true);
  s.connect(hp).connect(g).connect(desk.pan(Math.sin(t * 9) * 0.3)).connect(desk.music);
}

/** a held chord of detuned saws */
function pad(desk: Desk, t0: number, t1: number, notes: string[], level: number, cutoff = 1400) {
  const g = desk.gain(0);
  env(g.gain, [
    [t0, 0],
    [t0 + Math.min(0.8, (t1 - t0) * 0.4), level],
    [t1 - Math.min(0.8, (t1 - t0) * 0.4), level],
    [t1, 0],
  ]);
  const lp = desk.filter('lowpass', cutoff, 0.6);
  for (const name of notes) for (const det of [-11, 0, 12]) desk.osc('sawtooth', hz(name), t0, t1 + 0.05, det).connect(lp);
  lp.connect(g).connect(desk.music);
}

/** the big chord under the title */
function braam(desk: Desk, t: number) {
  const notes = ['D1', 'D2', 'A2', 'D3', 'F3', 'A3'];
  const lp = desk.filter('lowpass', 200, 1.4);
  env(lp.frequency, [
    [t, 180],
    [t + 0.05, 2600],
    [t + 0.6, 1100],
    [t + 4.5, 260],
  ], true);
  const g = desk.gain(0);
  env(g.gain, [
    [t, 0],
    [t + 0.02, 0.5],
    [t + 0.5, 0.36],
    [t + 4.8, 0.0001],
  ], true);
  for (const name of notes) for (const det of [-14, -4, 6, 15]) desk.osc('sawtooth', hz(name), t, t + 5, det).connect(lp);
  const shaper = desk.ctx.createWaveShaper();
  const curve = new Float32Array(512);
  for (let i = 0; i < 512; i++) curve[i] = Math.tanh(((i / 511) * 2 - 1) * 1.6);
  shaper.curve = curve;
  lp.connect(shaper).connect(g).connect(desk.music);
  hit(desk, t, 1.4);
  // a metal ring in the hit
  for (const [f, q] of [
    [523, 30],
    [1187, 40],
    [2093, 50],
  ]) {
    const s = desk.noiseSource(t, t + 2.5, f);
    const bp = desk.filter('bandpass', f, q);
    const mg = desk.gain(0);
    env(mg.gain, [
      [t, 0],
      [t + 0.003, 0.9],
      [t + 2.4, 0.0001],
    ], true);
    s.connect(bp).connect(mg).connect(desk.fx);
  }
}

/** glitter over the light sweep of the title */
function shimmer(desk: Desk, t0: number, t1: number) {
  for (const [name, p] of [
    ['D6', -0.4],
    ['A6', 0.35],
    ['E7', 0],
  ] as const) {
    const o = desk.osc('sine', hz(name), t0, t1);
    // a tremolo around 0.6 ± 0.4, under the envelope
    const trem = desk.osc('sine', 7 + p * 3, t0, t1);
    const wobble = desk.gain(0.6);
    trem.connect(desk.gain(0.4)).connect(wobble.gain);
    const g = desk.gain(0);
    env(g.gain, [
      [t0, 0],
      [t0 + 0.25, 0.05],
      [t1, 0],
    ]);
    o.connect(wobble).connect(g).connect(desk.pan(p)).connect(desk.music);
  }
}

/** a noise swell that grows into `at` (a cymbal played backwards) */
function reverseSwell(desk: Desk, t: number, at: number, size: number) {
  const s = desk.noiseSource(t, at + 0.02, at * 2.3);
  const hp = desk.filter('highpass', 2500, 0.5);
  const lp = desk.filter('lowpass', 2000, 0.5);
  env(lp.frequency, [
    [t, 1500],
    [at, 14000],
  ], true);
  const g = desk.gain(0);
  env(g.gain, [
    [t, 0.0001],
    [at - 0.01, 0.4 * size],
    [at, 0.0001],
  ], true);
  s.connect(hp).connect(lp).connect(g).connect(desk.fx);
}

function score(desk: Desk) {
  const F = INTRO_FILM;
  const [c1, c2, c3, c4, c5, c6] = F.cuts;
  const beat = 0.4;
  const eighth = beat / 2;

  // a low drone under the opening
  const drone = desk.gain(0);
  env(drone.gain, [
    [0, 0],
    [F.firstShot + 0.4, 0.18],
    [c5 - 0.2, 0.26],
    [c5, 0],
  ]);
  for (const [f, v] of [
    [hz('D1'), 1],
    [hz('A1'), 0.5],
  ]) desk.osc('sine', f, 0, c5 + 0.1).connect(desk.gain(v)).connect(drone);
  drone.connect(desk.music);

  // the pulse: eighths from the first picture to the jump; D, Bb, C, A, a bar each; the filter opens
  const roots = ['D2', 'Bb1', 'C2', 'A1'];
  for (let t = F.firstShot, i = 0; t < c5 - 0.01; t += eighth, i++) {
    const bar = Math.min(3, Math.floor((t - F.firstShot) / (beat * 4)));
    const open = clamp((t - F.firstShot) / (c5 - F.firstShot), 0, 1);
    const f = hz(roots[bar]) * (i % 2 ? 2 : 1);
    bass(desk, t, f, 0.15 + open * 0.75);
    if (t >= c1 - 0.01) {
      hat(desk, t, i % 2 ? 0.05 : 0.09);
      hat(desk, t + eighth / 2, 0.03);
    }
  }
  pad(desk, c1, c5, ['D3', 'A3', 'F4'], 0.022, 900);

  // the cuts
  hit(desk, c1, 0.75, -0.2);
  hit(desk, c2, 0.55, 0.25);
  hit(desk, c3, 0.8, 0);
  hit(desk, c4, 0.6, -0.25);
  whoosh(desk, c1, 0.4, -0.6, 0.6, 0.8);
  whoosh(desk, c2, 0.3, 0.6, -0.4, 0.6);
  whoosh(desk, c3, 0.45, -0.5, 0.5, 1);
  whoosh(desk, c4, 0.35, 0.5, -0.5, 0.7);

  // the riser into the jump
  {
    const t0 = c3;
    const o = desk.osc('sawtooth', hz('D3'), t0, c5);
    env(o.frequency, [
      [t0, hz('D3')],
      [c5, hz('D5')],
    ], true);
    const lp = desk.filter('lowpass', 600, 3);
    env(lp.frequency, [
      [t0, 500],
      [c5, 5000],
    ], true);
    const g = desk.gain(0);
    env(g.gain, [
      [t0, 0.0001],
      [c5 - 0.02, 0.09],
      [c5, 0.0001],
    ], true);
    o.connect(lp).connect(g).connect(desk.music);
    reverseSwell(desk, c5 - 1.2, c5, 0.9);
  }

  // the jump: a huge hit, then everything slows down
  hit(desk, c5, 1.3);
  {
    const t = c5;
    const o = desk.osc('sawtooth', 110, t, c6);
    env(o.frequency, [
      [t, 110],
      [t + 1.8, 41],
    ], true);
    const lp = desk.filter('lowpass', 700, 2);
    env(lp.frequency, [
      [t, 900],
      [t + 2, 160],
    ], true);
    const g = desk.gain(0);
    env(g.gain, [
      [t, 0.0001],
      [t + 0.05, 0.22],
      [c6, 0.0001],
    ], true);
    o.connect(lp).connect(g).connect(desk.music);
    // a heart beats twice
    for (const b of [t + 0.75, t + 1.7]) {
      for (const [dt, v] of [
        [0, 0.45],
        [0.2, 0.3],
      ]) {
        const k = desk.osc('sine', 70, b + dt, b + dt + 0.4);
        env(k.frequency, [
          [b + dt, 70],
          [b + dt + 0.3, 38],
        ], true);
        const kg = desk.gain(0);
        env(kg.gain, [
          [b + dt, 0],
          [b + dt + 0.01, v],
          [b + dt + 0.35, 0.0001],
        ], true);
        k.connect(kg).connect(desk.fx);
      }
    }
    // a thin high note holds the breath
    pad(desk, t + 0.1, c6, ['D5', 'A5'], 0.012, 6000);
  }

  // black, silence, then the title
  reverseSwell(desk, F.logoShot - 0.15, F.logo, 1.2);
  braam(desk, F.logo);
  shimmer(desk, F.logo + 0.05, F.logo + 1.6);

  // the theme under the slow last shot: a soft pulse and a chord that rises
  const t2 = F.logo + 1.6;
  for (let t = t2, i = 0; t < F.end - 0.9; t += eighth, i++) {
    const bar = Math.floor((t - t2) / (beat * 4));
    const root = ['D2', 'Bb1', 'F2', 'C2'][bar % 4];
    bass(desk, t, hz(root) * (i % 2 ? 2 : 1), 0.25, 0.16);
  }
  pad(desk, F.logo + 0.8, F.end - 0.15, ['D3', 'F3', 'A3', 'E4'], 0.03, 1800);
  hit(desk, F.end - 2.3, 0.5);
}

function normalize(buf: AudioBuffer, db: number) {
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  }
  if (peak <= 0) return;
  const k = 10 ** (db / 20) / peak;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] *= k;
    // no click at the very end
    const tail = Math.min(d.length, Math.round(RATE * 0.05));
    for (let i = 0; i < tail; i++) d[d.length - 1 - i] *= i / tail;
  }
}

export async function renderSound(frames: FrameSample[], seconds: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil(seconds * RATE), sampleRate: RATE });
  const desk = new Desk(ctx);
  engineVoices(desk, frames);
  slowTone(desk, frames);
  wind(desk, frames);
  score(desk);
  const buf = await ctx.startRendering();
  normalize(buf, -1);
  return buf;
}
