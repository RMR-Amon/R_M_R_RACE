import { openAir, rainLoop, thunder } from './sound/effects';
import { atOnce, type Steps } from './world/steps';
import { EngineSound, QUIET, prepareKit, type EngineState } from './sound/player';

export { Gearbox, ExhaustPops, characterOf } from './sound/character';

/** the engine of another car, as the player hears it */
export interface OtherEngine extends Omit<EngineState, 'volume' | 'far' | 'nitro'> {
  /** racer id: the same car keeps the same sound */
  key: number;
  car: string;
  /** metres from the player */
  dist: number;
}

/** overall output level */
const MASTER = 0.6;
/** other cars are heard up to here (metres) */
export const EARSHOT = 95;
/** engines of other cars sounding at the same time: phones and weak computers get fewer */
export const OTHERS = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4 ? 2 : 3;

/**
 * The sound of the game. The engines are played from loops computed out of measurements of the real ones
 * (game/sound); everything else is made here on the spot. There are no audio files.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  /** effects, through a soft filter */
  private master: GainNode | null = null;
  /** engines, tyres and wind */
  private bus: GainNode | null = null;
  private out: GainNode | null = null;
  /** what comes back from the surroundings: the open road, the tube of a tunnel */
  private road: GainNode | null = null;
  private tube: GainNode | null = null;
  private send: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private player: EngineSound | null = null;
  private others = new Map<number, { s: EngineSound; gone: number }>();
  private tyre: { g: GainNode; f: BiquadFilterNode; src: AudioBufferSourceNode } | null = null;
  private wind: { g: GainNode; src: AudioBufferSourceNode } | null = null;
  /** rain: the drops, dull inside a tunnel, and the tyres on the wet road */
  private rain: { g: GainNode; f: BiquadFilterNode; src: AudioBufferSourceNode; wet: { g: GainNode; f: BiquadFilterNode; src: AudioBufferSourceNode } } | null = null;
  private rainBuf: AudioBuffer | null = null;
  private readonly thunders: AudioBuffer[] = [];
  private inTunnel = 0;
  muted = false;
  /** a race has been started: from then on the sound follows the window */
  private on = false;
  private todo: Steps | null = null;

  /** a race begins. Call it from a click: without one the browser keeps the sound off */
  init() {
    this.on = true;
    atOnce(this.prepare());
    this.syncFocus();
  }

  /**
   * Everything for the sound but the sound itself, in pieces. Opening the sound device can hold up the page
   * for most of a second, so it is done ahead of the race, while nobody waits for anything.
   */
  prepare(): Steps {
    return (this.todo ??= this.build());
  }

  private *build(): Steps {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    yield;
    // the last stage: a compressor holds the mix together when a pack of cars, shots and crashes meet
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -15;
    comp.knee.value = 14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    this.out = c.createGain();
    this.out.gain.value = this.muted ? 0 : MASTER;
    comp.connect(this.out);
    this.out.connect(c.destination);
    // effects: tame the harsh top end
    this.master = c.createGain();
    this.master.gain.value = 0.8;
    const shelf = c.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 3200;
    shelf.gain.value = -7;
    const top = c.createBiquadFilter();
    top.type = 'lowpass';
    top.frequency.value = 9000;
    top.Q.value = 0.5;
    this.master.connect(shelf);
    shelf.connect(top);
    top.connect(comp);
    // engines: untouched, only the rumble below hearing is cut
    this.bus = c.createGain();
    const low = c.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 32;
    low.Q.value = 0.6;
    this.bus.connect(low);
    low.connect(comp);
    // the surroundings
    this.send = c.createGain();
    const echo = (ir: Float32Array[], tunnel: boolean) => {
      const b = c.createBuffer(2, ir[0].length, c.sampleRate);
      ir.forEach((d, i) => b.copyToChannel(d, i));
      const conv = c.createConvolver();
      conv.normalize = false;
      conv.buffer = b;
      const g = c.createGain();
      g.gain.value = tunnel ? 0 : 0.5;
      this.send!.connect(g);
      g.connect(conv);
      conv.connect(comp);
      return g;
    };
    this.road = echo(yield* openAir(c.sampleRate, false), false);
    yield;
    this.tube = echo(yield* openAir(c.sampleRate, true), true);
    yield;
    const len = c.sampleRate;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    yield;
    // the shots of the exhausts and the like, for the first engine of the race
    yield* prepareKit(c.sampleRate);
    // sound only plays while the game window is open and focused
    document.addEventListener('visibilitychange', this.syncFocus);
    window.addEventListener('blur', this.syncFocus);
    window.addEventListener('focus', this.syncFocus);
    // (a match over the network begins without a click: Safari then lets the sound in at the first touch)
    for (const e of ['touchend', 'pointerup', 'keydown']) window.addEventListener(e, this.syncFocus, { capture: true, passive: true });
  }

  private syncFocus = () => {
    if (!this.ctx || !this.on) return;
    const active = !document.hidden && document.hasFocus();
    if (active && this.ctx.state === 'suspended') void this.ctx.resume();
    else if (!active && this.ctx.state === 'running') void this.ctx.suspend();
  };

  setMuted(m: boolean) {
    this.muted = m;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(m ? 0 : MASTER, this.ctx.currentTime, 0.05);
  }

  /** a looping piece of noise through a filter, silent until its gain is raised */
  private hush(type: BiquadFilterType, hz: number, q: number, rate = 1) {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = rate;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(f);
    f.connect(g);
    g.connect(this.bus!);
    src.start();
    return { g, f, src };
  }

  /** the race begins: the player's car */
  startEngine(car: string) {
    if (!this.ctx || !this.bus || this.player) return;
    this.player = new EngineSound(this.ctx, this.bus, car, 'full', this.send ?? undefined);
    // tyre slide: a soft, low hiss instead of a sharp squeal
    this.tyre = this.hush('bandpass', 750, 1.1);
    // wind rush at speed, far below the engine
    this.wind = this.hush('lowpass', 420, 0.7, 0.5);
    this.inTunnel = -1;
    this.setTunnel(0);
  }

  /** the player's engine in this frame; `pop` = strength of a shot in the exhaust */
  updateEngine(s: Omit<EngineState, 'volume' | 'pan' | 'pitch' | 'far'>, pop = 0) {
    if (!this.player) return;
    this.player.set({ ...s, volume: 1, pan: 0, pitch: 1, far: 0 });
    if (pop > 0) this.player.pop(pop);
  }

  /** the nearest other cars (at most OTHERS of them) */
  updateOthers(list: OtherEngine[]) {
    if (!this.ctx || !this.bus) return;
    const now = this.ctx.currentTime;
    for (const o of list) {
      let x = this.others.get(o.key);
      if (x && x.s.id !== o.car) {
        x.s.stop();
        x = undefined;
      }
      if (!x) {
        x = { s: new EngineSound(this.ctx, this.bus, o.car, 'near', this.send ?? undefined), gone: 0 };
        this.others.set(o.key, x);
      }
      x.gone = 0;
      // half as loud at every doubling of the distance, nothing at the end of earshot
      const edge = Math.max(0, 1 - o.dist / EARSHOT);
      const volume = (0.62 * Math.sqrt(edge)) / Math.sqrt(1 + (o.dist / 6.5) ** 2);
      x.s.set({ rpm: o.rpm, throttle: o.throttle, shifting: o.shifting, speed: o.speed, nitro: false, pan: o.pan, pitch: o.pitch, volume, far: o.dist });
    }
    for (const [key, x] of this.others) {
      if (list.some((o) => o.key === key)) continue;
      if (!x.gone) {
        x.gone = now;
        x.s.set({ ...QUIET });
      } else if (now - x.gone > 1.5) {
        x.s.stop();
        this.others.delete(key);
      }
    }
  }

  /** a shot in the exhaust of another car that can be heard */
  popOther(key: number, strength: number) {
    this.others.get(key)?.s.pop(strength);
  }

  /** skid: 0..1 slide amount, speed: 0..1 */
  updateTyres(skid: number, speed: number) {
    if (!this.ctx || !this.tyre || !this.wind) return;
    const t = this.ctx.currentTime;
    this.tyre.g.gain.setTargetAtTime(Math.min(1, skid) * 0.1 * Math.min(1, speed * 1.5), t, 0.08);
    this.tyre.f.frequency.setTargetAtTime(700 + skid * 250, t, 0.12);
    this.wind.g.gain.setTargetAtTime(speed * speed * 0.035, t, 0.25);
  }

  /** 1 = inside a tunnel: the walls throw the sound back */
  setTunnel(k: number) {
    if (!this.ctx || !this.road || !this.tube || k === this.inTunnel) return;
    this.inTunnel = k;
    this.road.gain.setTargetAtTime(0.5 * (1 - k), this.ctx.currentTime, 0.12);
    this.tube.gain.setTargetAtTime(0.85 * k, this.ctx.currentTime, 0.12);
  }

  /** a race in the rain begins: its sounds are worked out at the first one */
  *startRain(): Steps {
    const c = this.ctx;
    if (!c || !this.bus || this.rain) return;
    if (!this.rainBuf) {
      const b = c.createBuffer(2, Math.floor(c.sampleRate * 3.6), c.sampleRate);
      for (const ch of [0, 1]) b.copyToChannel(yield* rainLoop(c.sampleRate, b.length / c.sampleRate, ch), ch);
      for (const [seed, close] of [[1, 0.9], [2, 0.35], [3, 0.1]]) {
        const d = yield* thunder(c.sampleRate, seed, close);
        const x = c.createBuffer(1, d.length, c.sampleRate);
        x.copyToChannel(d, 0);
        this.thunders.push(x);
      }
      this.rainBuf = b;
    }
    const src = c.createBufferSource();
    src.buffer = this.rainBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 14000;
    f.Q.value = 0.4;
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(f);
    f.connect(g);
    g.connect(this.bus!);
    src.start();
    this.rain = { g, f, src, wet: this.hush('bandpass', 2400, 0.45) };
  }

  /** `open`: how much of the sky is open above the car; `speed` 0..1; `air`: the tyres do not touch the road */
  updateRain(open: number, speed: number, air: boolean) {
    if (!this.ctx || !this.rain) return;
    const t = this.ctx.currentTime;
    const { g, f, wet } = this.rain;
    g.gain.setTargetAtTime(0.05 + 0.5 * open, t, 0.2);
    f.frequency.setTargetAtTime(700 + 13000 * open * open, t, 0.15);
    wet.g.gain.setTargetAtTime(air ? 0 : 0.16 * speed ** 1.3 * (0.3 + 0.7 * open), t, 0.12);
    wet.f.frequency.setTargetAtTime(1500 + 1900 * speed, t, 0.2);
  }

  /** lightning struck `km` away */
  thunder(km: number) {
    if (!this.ctx || !this.bus || !this.thunders.length) return;
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.thunders[km < 0.8 ? 0 : km < 1.2 ? 1 : 2];
    src.playbackRate.value = 0.85 + Math.random() * 0.25;
    const g = c.createGain();
    g.gain.value = 0.75 / (0.5 + km);
    src.connect(g);
    g.connect(this.bus);
    if (this.send) g.connect(this.send);
    src.onended = () => g.disconnect();
    src.start(c.currentTime + km * 2.1);
  }

  /** silence all continuous sounds (pause / race end) */
  quiet() {
    if (this.ctx && this.rain) for (const x of [this.rain.g, this.rain.wet.g]) x.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    this.player?.set({ ...QUIET });
    this.others.forEach((x) => x.s.set({ ...QUIET }));
    this.updateTyres(0, 0);
  }

  stopEngine() {
    this.player?.stop();
    this.others.forEach((x) => x.s.stop());
    this.others.clear();
    this.player = null;
    for (const x of [this.tyre, this.wind, this.rain, this.rain?.wet]) {
      try {
        x?.src.stop();
      } catch {
        /* already stopped */
      }
      x?.g.disconnect();
    }
    this.tyre = this.wind = this.rain = null;
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'square', vol = 0.15, slideTo?: number, delay = 0) {
    if (!this.ctx || !this.master) return;
    const c = this.ctx;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number, type: BiquadFilterType = 'lowpass', slideTo?: number, delay = 0) {
    if (!this.ctx || !this.master || !this.noiseBuf) return;
    const c = this.ctx;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (slideTo) f.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + dur);
  }

  countdown(go: boolean) {
    this.tone(go ? 784 : 523, go ? 0.55 : 0.22, 'triangle', 0.11);
  }
  pickup() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.12, 'sine', 0.08, undefined, i * 0.05));
  }
  boost() {
    this.noise(0.7, 0.16, 260, 'bandpass', 1800);
  }
  shoot() {
    this.tone(700, 0.25, 'triangle', 0.07, 180);
    this.noise(0.3, 0.08, 1400, 'bandpass', 400);
  }
  ice() {
    this.tone(1320, 0.3, 'sine', 0.06, 1760);
    this.tone(1760, 0.2, 'sine', 0.035, 1100, 0.05);
  }
  explosion() {
    this.noise(1.0, 0.38, 700, 'lowpass', 60);
    this.tone(110, 0.6, 'sine', 0.24, 30);
  }
  crash() {
    this.noise(0.35, 0.28, 900, 'lowpass', 150);
    this.tone(85, 0.25, 'sine', 0.12, 40);
  }
  shield() {
    this.tone(392, 0.4, 'sine', 0.08, 784);
  }
  splat() {
    this.noise(0.4, 0.16, 450, 'lowpass', 100);
  }
  drop() {
    this.tone(300, 0.15, 'sine', 0.09, 150);
  }
  fall() {
    this.tone(520, 1.0, 'sine', 0.08, 90);
  }
  land() {
    this.noise(0.2, 0.18, 350, 'lowpass');
  }
  lap() {
    [659, 880].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.07, undefined, i * 0.12));
  }
  finish() {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.08, undefined, i * 0.12));
  }
  hit() {
    this.tone(196, 0.3, 'sine', 0.12, 80);
  }
  /** cheering crowd for the intro */
  crowd() {
    for (let i = 0; i < 6; i++) this.noise(1.4, 0.045, 800 + i * 200, 'bandpass', 650 + i * 160, i * 0.25);
  }
  /** soft radar ping: a missile is locked on the player */
  warn(urgent: boolean) {
    this.tone(urgent ? 988 : 784, 0.09, 'sine', 0.05);
  }
  /** barricade smashed into pieces */
  smash() {
    this.noise(0.5, 0.3, 1800, 'bandpass', 300);
    this.tone(150, 0.2, 'sine', 0.13, 60);
  }
  rebuild() {
    this.tone(523, 0.12, 'sine', 0.04, 784);
  }
  takeoff() {
    this.noise(1.2, 0.16, 200, 'bandpass', 1600);
    this.tone(300, 0.8, 'triangle', 0.04, 700);
  }
  dodge() {
    this.noise(0.4, 0.14, 700, 'bandpass', 2500);
  }
  // ---- combat
  /** a burst of bolts: three short zaps */
  bolt() {
    for (let i = 0; i < 3; i++) this.tone(1500, 0.07, 'sawtooth', 0.045, 600, i * 0.12);
  }
  /** the barge shock wave */
  barge() {
    this.noise(0.45, 0.3, 300, 'lowpass', 60);
    this.tone(70, 0.4, 'sine', 0.22, 35);
  }
  /** a shock field goes live / a car crosses one */
  shock() {
    for (let i = 0; i < 4; i++) this.noise(0.06, 0.09, 3000 + i * 500, 'highpass', undefined, i * 0.05);
    this.tone(220, 0.25, 'square', 0.03, 110);
  }
  repair() {
    [440, 554, 659, 880].forEach((f, i) => this.tone(f, 0.16, 'sine', 0.06, undefined, i * 0.06));
  }
  /** a request the host refused (empty slot, cooldown, no target) */
  deny() {
    this.tone(180, 0.12, 'square', 0.04, 150);
  }
  /** the backward nitro: an air brake */
  airBrake() {
    this.noise(0.5, 0.18, 2200, 'bandpass', 500);
  }
  /** the car is disabled (0 health) */
  disabled() {
    this.noise(0.8, 0.3, 500, 'lowpass', 80);
    this.tone(160, 0.7, 'sawtooth', 0.06, 50);
  }
}

export const audio = new AudioEngine();
