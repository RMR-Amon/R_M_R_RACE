import { voiceOf, VOICES } from './voices';

/**
 * Everything about the sound and the exhaust of a car that is not in its engine voice: gears, how fast
 * it changes them, turbo, hybrid motor, straight-cut gears, and how the exhaust spits when the driver
 * lifts. One entry per car, after the real one.
 */
export interface Character {
  /** forward gears of the real car */
  gears: number;
  /** seconds without drive while a gear changes: a lever (0.3) … a seamless Formula 1 box (0.02) */
  shift: number;
  /** bang in the exhaust with every change up, 0 … 1 */
  bang: number;
  /** the turbo: how loud it whistles (0 … 1), how high (Hz) at full boost, seconds to build it */
  turbo?: { level: number; hz: number; spool: number };
  /** what the boost does when the throttle shuts: leaves through a valve, or beats back through the compressor */
  lift?: 'valve' | 'flutter';
  /** burnt fuel in the pipes with the throttle shut: pops per second right after lifting, strength 0 … 1 */
  pops: [number, number];
  /** whine of straight-cut gears, 0 … 1 */
  whine: number;
  /** electric motor of a hybrid, 0 … 1 */
  motor?: number;
}

const CHARACTER: Record<string, Character> = {
  // rally: anti-lag keeps the turbo spinning with explosions in the manifold
  polo: { gears: 6, shift: 0.07, bang: 0.7, turbo: { level: 0.55, hz: 5200, spool: 0.25 }, lift: 'valve', pops: [15, 0.9], whine: 0.5 },
  impreza: { gears: 6, shift: 0.1, bang: 0.5, turbo: { level: 0.5, hz: 4600, spool: 0.35 }, lift: 'flutter', pops: [12, 0.8], whine: 0.4 },
  t16: { gears: 5, shift: 0.26, bang: 0.35, turbo: { level: 0.6, hz: 3700, spool: 0.6 }, lift: 'flutter', pops: [8, 0.85], whine: 0.5 },
  delta: { gears: 6, shift: 0.2, bang: 0.3, turbo: { level: 0.5, hz: 4100, spool: 0.45 }, lift: 'valve', pops: [8, 0.65], whine: 0.4 },
  lancer: { gears: 6, shift: 0.12, bang: 0.45, turbo: { level: 0.55, hz: 4900, spool: 0.35 }, lift: 'valve', pops: [14, 0.8], whine: 0.4 },
  quattro: { gears: 6, shift: 0.24, bang: 0.45, turbo: { level: 0.6, hz: 3300, spool: 0.6 }, lift: 'flutter', pops: [10, 1], whine: 0.45 },
  // GT
  gtrgt3: { gears: 6, shift: 0.06, bang: 0.65, turbo: { level: 0.4, hz: 4700, spool: 0.4 }, lift: 'valve', pops: [7, 0.55], whine: 0.35 },
  vantage: { gears: 6, shift: 0.06, bang: 0.75, turbo: { level: 0.25, hz: 4300, spool: 0.4 }, pops: [9, 0.75], whine: 0.3 },
  r8lms: { gears: 6, shift: 0.05, bang: 0.8, pops: [8, 0.65], whine: 0.35 },
  gt40: { gears: 5, shift: 0.32, bang: 0.1, pops: [6, 0.45], whine: 0.2 },
  p962c: { gears: 5, shift: 0.26, bang: 0.25, turbo: { level: 0.5, hz: 3600, spool: 0.5 }, lift: 'valve', pops: [6, 0.75], whine: 0.4 },
  f1gtr: { gears: 6, shift: 0.22, bang: 0.2, pops: [7, 0.55], whine: 0.45 },
  gt1: { gears: 6, shift: 0.14, bang: 0.3, turbo: { level: 0.45, hz: 3900, spool: 0.45 }, lift: 'valve', pops: [7, 0.6], whine: 0.35 },
  clkgtr: { gears: 6, shift: 0.1, bang: 0.4, pops: [7, 0.55], whine: 0.35 },
  // track specials
  fxxk: { gears: 7, shift: 0.05, bang: 0.9, pops: [10, 0.8], whine: 0.2, motor: 0.2 },
  essenza: { gears: 6, shift: 0.06, bang: 1, pops: [11, 0.9], whine: 0.35 },
  sennagtr: { gears: 7, shift: 0.05, bang: 0.75, turbo: { level: 0.35, hz: 4800, spool: 0.35 }, lift: 'valve', pops: [9, 0.75], whine: 0.2 },
  amgone: { gears: 7, shift: 0.08, bang: 0.5, turbo: { level: 0.3, hz: 5600, spool: 0.2 }, pops: [7, 0.55], whine: 0.3, motor: 0.45 },
  valkyrie: { gears: 7, shift: 0.05, bang: 0.7, pops: [9, 0.7], whine: 0.5 },
  // Le Mans
  r18: { gears: 7, shift: 0.05, bang: 0.1, turbo: { level: 0.5, hz: 3400, spool: 0.4 }, pops: [0, 0], whine: 0.5, motor: 0.35 },
  p919: { gears: 7, shift: 0.04, bang: 0.45, turbo: { level: 0.35, hz: 5000, spool: 0.25 }, pops: [4, 0.4], whine: 0.35, motor: 0.5 },
  gr010: { gears: 7, shift: 0.05, bang: 0.45, turbo: { level: 0.3, hz: 4600, spool: 0.3 }, pops: [5, 0.45], whine: 0.35, motor: 0.35 },
  p963: { gears: 7, shift: 0.05, bang: 0.5, turbo: { level: 0.3, hz: 4400, spool: 0.3 }, pops: [6, 0.5], whine: 0.35, motor: 0.2 },
  f499p: { gears: 7, shift: 0.05, bang: 0.55, turbo: { level: 0.35, hz: 4900, spool: 0.3 }, pops: [6, 0.5], whine: 0.35, motor: 0.3 },
  // Formula 1
  mp44: { gears: 6, shift: 0.2, bang: 0.3, turbo: { level: 0.5, hz: 4300, spool: 0.4 }, lift: 'valve', pops: [7, 0.7], whine: 0.35 },
  fw14b: { gears: 6, shift: 0.09, bang: 0.45, pops: [7, 0.55], whine: 0.3 },
  f2002: { gears: 7, shift: 0.035, bang: 0.6, pops: [9, 0.6], whine: 0.25 },
  f2004: { gears: 7, shift: 0.03, bang: 0.65, pops: [9, 0.65], whine: 0.25 },
  w11: { gears: 8, shift: 0.02, bang: 0.35, turbo: { level: 0.35, hz: 5400, spool: 0.15 }, pops: [4, 0.4], whine: 0.3, motor: 0.35 },
  rb19: { gears: 8, shift: 0.02, bang: 0.45, turbo: { level: 0.35, hz: 5800, spool: 0.15 }, pops: [6, 0.5], whine: 0.3, motor: 0.3 },
};

export const characterOf = (id: string): Character => CHARACTER[id] ?? CHARACTER.r8lms;

/** ids with their own voice and character (the test compares them with the list of cars) */
export const VOICED = Object.keys(VOICES).filter((id) => CHARACTER[id]);

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/**
 * Automatic gearbox: turns the road speed into the speed of the engine. In a gear the two are tied
 * together as in a real car, so after a change up the revs fall by the step between the two gears.
 */
export class Gearbox {
  gear = 1;
  rpm: number;
  /** > 0 while the drive is cut for a gear change */
  shiftT = 0;
  /** +1 / -1 in the frame of a change up / down, else 0 */
  shifted = 0;
  readonly idle: number;
  readonly redline: number;
  private readonly shift: number;
  private readonly gears: number;
  private readonly cut: number;

  constructor(car: string) {
    const v = voiceOf(car);
    const c = characterOf(car);
    this.idle = v.idle;
    this.shift = v.shift;
    this.redline = v.red;
    this.gears = c.gears;
    this.cut = c.shift;
    this.rpm = v.idle;
  }

  /** the speed at which a gear reaches the change-up revs */
  private top(g: number, maxSpeed: number) {
    return maxSpeed * 1.03 * Math.pow(g / this.gears, 0.78);
  }

  /** @param free the driven wheels turn without load (the car flies): the engine runs away */
  update(speed: number, maxSpeed: number, throttle: number, dt: number, free = false) {
    const v = Math.abs(speed);
    this.shifted = 0;
    this.shiftT = Math.max(0, this.shiftT - dt);
    if (!free && this.shiftT <= 0) {
      if (this.gear < this.gears && v > this.top(this.gear, maxSpeed)) {
        this.gear++;
        this.shifted = 1;
        this.shiftT = this.cut;
      } else {
        // down again with some room, so that it never hops between two gears
        const room = throttle > 0 ? 0.9 : 0.8;
        let down = this.gear;
        while (down > 1 && v < this.top(down - 1, maxSpeed) * room) down--;
        if (down !== this.gear) {
          this.gear = down;
          this.shifted = -1;
        }
      }
    }
    let x = v / this.top(this.gear, maxSpeed);
    // faster than the top gear was made for (nitro, downhill): towards the limiter, never past it
    if (x > 1) x = 1 + (this.redline / this.shift - 1) * (1 - Math.exp(-4 * (x - 1)));
    let target = this.shift * x;
    // pulling away: the clutch slips
    if (this.gear === 1) target = Math.max(target, this.idle + (this.shift - this.idle) * (0.12 + 0.4 * throttle) * clamp(v / 4, 0, 1));
    if (free && throttle > 0) target = this.redline * 0.98;
    target = clamp(target, this.idle, this.redline);
    // the crankshaft has to lose or gain speed: quick with the clutch open, tied to the road otherwise
    const rate = this.shiftT > 0 ? Math.max(14, 2.2 / this.cut) : free ? 6 : 22;
    this.rpm += (target - this.rpm) * (1 - Math.exp(-rate * dt));
    return this.rpm;
  }

  /** standing on the grid: the engine follows the throttle foot */
  rev(throttle: number, dt: number) {
    const target = this.idle + (this.shift - this.idle) * 0.78 * throttle;
    this.gear = 1;
    this.shifted = 0;
    this.rpm += (target - this.rpm) * (1 - Math.exp(-(throttle > 0 ? 6 : 3.2) * dt));
    return this.rpm;
  }
}

/**
 * When the exhaust of a car spits fire: with every change up, and in a burst after the driver lifts at
 * high revs (unburnt fuel meets the hot pipes). The sound and the flames at the pipes both follow it.
 */
export class ExhaustPops {
  private left = 0;
  private open = 0;
  private wait = 0;

  constructor(
    private readonly c: Character,
    private readonly rnd: () => number = Math.random,
  ) {}

  /** strength of a pop in this frame, 0 = none */
  update(dt: number, s: { revs: number; throttle: number; shifted: number }): number {
    const [rate, power] = this.c.pops;
    let pop = 0;
    if (s.shifted > 0 && s.throttle > 0 && this.c.bang > 0) pop = this.c.bang * (0.75 + 0.35 * this.rnd());
    // how long the engine has been pulling decides how much fuel is left to burn
    if (s.throttle > 0) {
      this.open = Math.min(1, this.open + dt * 1.6);
      this.left = 0;
    } else if (this.open > 0) {
      this.left = s.revs > 0.5 ? 0.35 + 0.75 * this.open * power : 0;
      this.open = 0;
      this.wait = 0.02 + this.rnd() * 0.06;
    }
    if (this.left > 0 && rate > 0) {
      this.left -= dt;
      this.wait -= dt;
      if (this.wait <= 0) {
        pop = Math.max(pop, power * (0.45 + 0.55 * this.rnd()) * clamp(0.4 + this.left, 0, 1));
        // irregular, as in the real thing: now a pair, then a gap
        this.wait = (-Math.log(1 - this.rnd()) * 0.8 + 0.25) / rate;
      }
    }
    return pop;
  }
}
