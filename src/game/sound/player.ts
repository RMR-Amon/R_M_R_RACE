import { LOOP_RATE, loadBank, type Bank, type Detail } from './bank';
import { characterOf, type Character } from './character';
import { compressorFlutter, exhaustShot, valveHiss } from './effects';
import { speedGains, type Voice } from './synth';
import { voiceOf } from './voices';
import { madeOnce, type Making, type Once, type Steps } from '../world/steps';

/**
 * One running engine in an audio context: the loops of its voice (bank.ts), turned at the speed of the
 * engine, and around them what else makes the car: turbo, gears, electric motor, shots of the exhaust,
 * nitro. The game uses it live (audio.ts), the films on an offline context (scripts/art/film/sound.ts):
 * every change is given with the moment it belongs to.
 */
export interface EngineState {
  rpm: number;
  /** 0 … 1 */
  throttle: number;
  /** the drive is cut for a gear change */
  shifting: boolean;
  /** road speed, 1 = the top speed of the car */
  speed: number;
  nitro: boolean;
  volume: number;
  /** -1 left … 1 right */
  pan: number;
  /** Doppler: above 1 while the car comes closer */
  pitch: number;
  /** metres from the ear: the air takes the high tones first */
  far: number;
}

export const QUIET: EngineState = { rpm: 0, throttle: 0, shifting: false, speed: 0, nitro: false, volume: 0, pan: 0, pitch: 1, far: 0 };

/** level of the engine loops in the mix */
const ENGINE = 2.1;

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

interface Kit {
  /** shots of the exhaust from small to big, three of each */
  shots: AudioBuffer[][];
  hiss: AudioBuffer;
  flutter: AudioBuffer;
  noise: AudioBuffer;
}
/** the short sounds, one set for all engines (of an audio context with this rate) */
const kits = new Map<number, Once<Kit>>();
function kit(rate: number) {
  let k = kits.get(rate);
  if (!k) kits.set(rate, (k = madeOnce(() => makeKit(rate))));
  return k;
}
const kitOf = (rate: number) => kit(rate).now();
/** made ahead a piece at a time while the player is still in the menu (audio.ts) */
export const prepareKit = (rate: number): Steps => kit(rate).ahead();

function* makeKit(rate: number): Making<Kit> {
  const buf = (d: Float32Array) => {
    const b = new AudioBuffer({ numberOfChannels: 1, length: d.length, sampleRate: rate });
    b.copyToChannel(d, 0);
    return b;
  };
  const noise = new Float32Array(rate * 2);
  let s = 9;
  for (let i = 0; i < noise.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    noise[i] = s / 0x3fffffff - 1;
  }
  yield;
  const shots: AudioBuffer[][] = [];
  for (const [k, size] of [0.1, 0.45, 0.9].entries()) {
    const row: AudioBuffer[] = [];
    for (let i = 0; i < 3; i++) {
      row.push(buf(exhaustShot(rate, k * 10 + i + 1, size)));
      yield;
    }
    shots.push(row);
  }
  const hiss = buf(valveHiss(rate, 1));
  yield;
  return { shots, hiss, flutter: buf(compressorFlutter(rate, 1)), noise: buf(noise) };
}

export class EngineSound {
  readonly id: string;
  /** resolves when the engine can be heard */
  readonly ready: Promise<void>;
  private readonly v: Voice;
  private readonly c: Character;
  private readonly kit: Kit;
  private readonly tone: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly pan: StereoPannerNode | null;
  private readonly extra: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly srcs: AudioScheduledSourceNode[] = [];
  private loops: { src: AudioBufferSourceNode; perCycle: number; on: GainNode[]; off: GainNode[]; rpm: number[] }[] = [];
  private was = new Map<GainNode, number>();
  private whistle: { o: OscillatorNode; g: GainNode } | null = null;
  private whine: { o: OscillatorNode; p: OscillatorNode; g: GainNode } | null = null;
  private motor: { o: OscillatorNode; g: GainNode } | null = null;
  private jet: { f: BiquadFilterNode; g: GainNode } | null = null;
  private boost = 0;
  private open = 0;
  private jitter = 0;
  private wander = 0;
  private last = -1;
  private stopped = false;

  /**
   * @param send where the sound of the surroundings is made (audio.ts), gets the engine after its volume
   */
  constructor(
    private readonly ctx: BaseAudioContext,
    dest: AudioNode,
    id: string,
    private readonly detail: Detail,
    send?: AudioNode,
    private readonly rnd: () => number = Math.random,
  ) {
    this.id = id;
    this.v = voiceOf(id);
    this.c = characterOf(id);
    this.kit = kitOf(ctx.sampleRate);
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.Q.value = 0.4;
    this.tone.frequency.value = 18000;
    this.level = ctx.createGain();
    this.level.gain.value = 0;
    this.extra = ctx.createGain();
    this.extra.connect(this.tone);
    this.tone.connect(this.level);
    this.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const out: AudioNode = this.pan ?? this.level;
    if (this.pan) this.level.connect(this.pan);
    out.connect(dest);
    if (send) out.connect(send);
    this.nodes.push(this.tone, this.level, this.extra, ...(this.pan ? [this.pan] : []));
    this.layers();
    this.ready = loadBank(id, detail).then((b) => this.build(b));
  }

  private gain(to: AudioNode, value = 0) {
    const g = this.ctx.createGain();
    g.gain.value = value;
    g.connect(to);
    this.nodes.push(g);
    return g;
  }

  private tonal(type: OscillatorType, hz: number, to: AudioNode, level = 1) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    if (level === 1) o.connect(to);
    else o.connect(this.gain(to, level));
    o.start();
    this.srcs.push(o);
    return o;
  }

  /** turbo, gears, electric motor and nitro */
  private layers() {
    const { turbo, whine, motor } = this.c;
    const full = this.detail === 'full';
    if (turbo) {
      const g = this.gain(this.extra);
      this.whistle = { g, o: this.tonal('sine', 1000, g) };
    }
    if (whine > 0 && full) {
      const g = this.gain(this.extra);
      // two pairs of gears in mesh: the one of the engine and the one of the axle
      this.whine = { g, o: this.tonal('triangle', 800, g), p: this.tonal('triangle', 500, g, 0.6) };
    }
    if (motor && full) {
      const g = this.gain(this.extra);
      this.motor = { g, o: this.tonal('sawtooth', 900, g) };
    }
    const n = this.ctx.createBufferSource();
    n.buffer = this.kit.noise;
    n.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 500;
    f.Q.value = 0.55;
    const g = this.gain(this.extra);
    n.connect(f);
    f.connect(g);
    n.start();
    this.srcs.push(n);
    this.nodes.push(f);
    this.jet = { f, g };
  }

  private build(bank: Bank) {
    if (this.stopped) return;
    // every loop holds a whole number of engine cycles and starts in the same instant: they stay in step
    const t = this.ctx.currentTime + 0.02;
    this.loops = bank.map((b) => {
      const src = this.ctx.createBufferSource();
      src.buffer = b.buffer;
      src.loop = true;
      src.playbackRate.value = ((this.v.idle / 120) * b.perCycle) / LOOP_RATE;
      const n = b.buffer.numberOfChannels;
      const split = this.ctx.createChannelSplitter(n);
      src.connect(split);
      const gains = Array.from({ length: n }, (_, i) => {
        const g = this.gain(this.tone);
        split.connect(g, i);
        return g;
      });
      this.srcs.push(src);
      this.nodes.push(split);
      return { src, perCycle: b.perCycle, rpm: b.rpm, on: gains.slice(0, b.rpm.length), off: b.closed ? gains.slice(b.rpm.length) : [] };
    });
    for (const l of this.loops) l.src.start(t);
  }

  private fade(g: GainNode, value: number, t: number, tau: number) {
    const had = this.was.get(g) ?? 0;
    if (had === value) return;
    this.was.set(g, value);
    g.gain.setTargetAtTime(value, t, tau);
  }

  set(s: EngineState, t = this.ctx.currentTime) {
    const dt = this.last < 0 ? 1 / 60 : clamp(t - this.last, 0, 0.12);
    this.last = t;
    const { v, c } = this;
    const rpm = clamp(s.rpm || v.idle, v.idle * 0.94, v.red * 1.01);
    const revs = (rpm - v.idle) / (v.red - v.idle);
    const pull = s.shifting ? 0.1 : s.throttle;
    const was = this.open;
    this.open += (pull - this.open) * (1 - Math.exp(-dt / (pull > this.open ? 0.035 : 0.022)));
    // no two turns of a real engine are the same: the speed and the strength wander a little
    this.jitter += (this.rnd() * 2 - 1 - this.jitter) * Math.min(1, dt * 14);
    // and on the move the road works on it: the driven wheels step over bumps and slip a little
    this.wander += ((this.rnd() * 2 - 1) * 5 - this.wander) * Math.min(1, dt * 2.2);
    const turn = rpm * s.pitch * (1 + this.jitter * 0.0035 * (0.4 + v.rough) + this.wander * 0.011 * Math.min(1, s.speed * 1.5));

    // ---- the engine
    if (this.loops.length) {
      const w = speedGains(this.loops, rpm);
      const closed = this.detail === 'full';
      // without its own sound for the closed throttle the engine just becomes quieter
      const on = closed ? this.open : 0.28 + 0.72 * this.open;
      const k = ENGINE * (1 + this.jitter * 0.06 + this.wander * 0.09) * (s.nitro ? 1.2 : 1);
      this.loops.forEach((l, i) => {
        l.src.playbackRate.setTargetAtTime(((turn / 120) * l.perCycle) / LOOP_RATE, t, 0.012);
        for (let n = 0; n < l.rpm.length; n++) {
          const x = w[i][n];
          this.fade(l.on[n], x * on * k, t, 0.014);
          if (l.off[n]) this.fade(l.off[n], x * (1 - this.open) * k, t, 0.014);
        }
      });
    }

    // ---- turbo
    if (this.whistle && c.turbo) {
      const want = clamp((revs - 0.28) / 0.4, 0, 1) * this.open;
      const had = this.boost;
      this.boost += (want - this.boost) * (1 - Math.exp(-dt / (want > this.boost ? c.turbo.spool : 0.14)));
      this.whistle.o.frequency.setTargetAtTime(c.turbo.hz * (0.4 + 0.6 * Math.sqrt(this.boost)) * s.pitch, t, 0.03);
      this.whistle.g.gain.setTargetAtTime(c.turbo.level * 0.045 * this.boost ** 1.6, t, 0.03);
      if (c.lift && was > 0.6 && this.open <= 0.6 && had > 0.45 && !s.shifting) this.one(c.lift === 'valve' ? this.kit.hiss : this.kit.flutter, 0.34 * had * c.turbo.level * 1.6, 0.92 + this.rnd() * 0.16, t);
    }
    // ---- gears and electric motor
    if (this.whine) {
      this.whine.o.frequency.setTargetAtTime((rpm / 60) * 16.5, t, 0.012);
      this.whine.p.frequency.setTargetAtTime(120 + s.speed * 1900, t, 0.02);
      this.whine.g.gain.setTargetAtTime(c.whine * 0.034 * clamp(s.speed * 2.2, 0, 1) * (0.35 + 0.65 * this.open), t, 0.04);
    }
    if (this.motor) {
      this.motor.o.frequency.setTargetAtTime(420 + s.speed * 2900, t, 0.02);
      // it helps out of slow corners and charges the battery under braking
      const work = this.open > 0.5 ? clamp(1.15 - s.speed, 0.15, 1) : clamp(s.speed * 1.6, 0, 1);
      this.motor.g.gain.setTargetAtTime((c.motor ?? 0) * 0.014 * work * clamp(s.speed * 4, 0, 1), t, 0.06);
    }
    if (this.jet) {
      this.jet.g.gain.setTargetAtTime(s.nitro ? 0.5 : 0, t, s.nitro ? 0.05 : 0.14);
      this.jet.f.frequency.setTargetAtTime(s.nitro ? 620 + revs * 420 : 300, t, 0.2);
    }

    // ---- where it is
    this.tone.frequency.setTargetAtTime(clamp(19000 * Math.exp(-s.far / 34), 1500, 18000), t, 0.05);
    this.level.gain.setTargetAtTime(s.volume, t, 0.03);
    this.pan?.pan.setTargetAtTime(clamp(s.pan, -1, 1), t, 0.04);
  }

  /** a shot in the exhaust (see ExhaustPops), strength 0 … 1 */
  pop(strength: number, t = this.ctx.currentTime) {
    const size = clamp(Math.floor(strength * 2.6 + this.rnd() * 0.7), 0, 2);
    const set = this.kit.shots[size];
    this.one(set[Math.floor(this.rnd() * set.length)], 0.22 + 0.62 * strength, 0.86 + this.rnd() * 0.3, t);
  }

  private one(buffer: AudioBuffer, volume: number, rate: number, t: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.extra);
    src.onended = () => g.disconnect();
    src.start(t);
  }

  /** @param fade seconds until it is gone */
  stop(fade = 0.08) {
    if (this.stopped) return;
    this.stopped = true;
    const t = this.ctx.currentTime;
    this.level.gain.setTargetAtTime(0, t, fade / 4);
    for (const s of this.srcs) {
      try {
        s.stop(t + fade + 0.05);
      } catch {
        /* never started */
      }
    }
    setTimeout(() => this.nodes.forEach((n) => n.disconnect()), (fade + 0.2) * 1000);
  }
}
