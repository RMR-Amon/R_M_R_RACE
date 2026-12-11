/**
 * Keeps the game at 60 pictures per second
 * ----------------------------------------
 * The time the graphics chip needs for a picture is measured (where the browser offers that, otherwise
 * the time between two pictures is used) and what is drawn is adjusted to it. In this order, because the
 * first step is the least visible: fewer samples per pixel (edges are then smoothed by the last pass,
 * see post.ts), then a smaller scene. It never goes below a size at which pixels would show.
 *
 * What fits is remembered for this graphics chip, so the next race starts with it. More samples need new
 * textures, which would stall the race: that step up waits for the next one.
 */
import type { Quality } from './types';

/** time for one picture at 60 per second (ms) */
const FRAME = 1000 / 60;
/** what the chip may use of it: a step down above HIGH, a step up below LOW, both aim at AIM */
const HIGH = 0.85;
const AIM = 0.74;
const LOW = 0.58;
/** cost of 4 / 2 / 1 samples per pixel (measured on an Intel UHD at 1920 x 912) */
const SAMPLE_COST: Record<number, number> = { 4: 1.65, 2: 1.4, 0: 1 };
/** share of the time that does not depend on the size of the picture */
const FIXED = 0.35;
/** pictures are judged in groups of this many ms */
const WINDOW = 700;
/** a size that turned out too large is not tried again for this long (ms) */
const REMEMBER = 45000;
const STORE = 'rmr-graphics';

export interface Level {
  samples: number;
  /** size of the scene as a share of the canvas */
  scale: number;
}

interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

const readStore = (): Record<string, Level> => {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, Level>;
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
};

/** the name of the graphics chip ('' when the browser hides it) */
export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  } catch {
    return '';
  }
}

/** graphics built into the processor (or none at all): shares the memory and has few cores */
export const isWeakGpu = (name: string) => /intel(?!.*\barc\b)|swiftshader|llvmpipe|basic render|radeon(\(tm\))? (vega \d+ )?graphics/i.test(name);

const cost = (l: Level) => SAMPLE_COST[l.samples] * l.scale * l.scale;

export class Governor {
  readonly level: Level;
  readonly gpu: string;
  /** the last measurements (ms), for the tests and ?debug */
  readonly seen = { frame: FRAME, gpu: 0, cpu: 0 };
  /** below 60 even on the lowest level: the engine saves elsewhere (mirrors) */
  strained = false;
  /** off: nothing is adjusted (tests) */
  enabled = true;
  private readonly best: number;
  private minScale = 0.75;
  private readonly key: string;
  private timer: TimerExt | null = null;
  /** queries on their way through the chip, oldest first */
  private readonly running: WebGLQuery[] = [];
  private readonly free: WebGLQuery[] = [];
  private open = false;
  private sumFrame = 0;
  private sumCpu = 0;
  private count = 0;
  private sumGpu = 0;
  private gpuCount = 0;
  /** ms until the next change is allowed */
  private rest = 1500;
  private calm = 0;
  private tooBig = Infinity;
  private tooBigFor = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly quality: Quality,
    private readonly mobile: boolean,
    /** phones that smooth edges almost for free while they draw: the samples stay */
    private readonly keepSamples: boolean,
  ) {
    this.best = quality === 'high' ? 4 : 2;
    this.gpu = gpuName(gl);
    this.key = `${quality}|${this.gpu}`;
    const saved = readStore()[this.key];
    if (saved && [0, 2, 4].includes(saved.samples) && saved.scale > 0.3 && saved.scale <= 1) this.level = { samples: Math.min(saved.samples, this.best), scale: saved.scale };
    else this.level = { samples: isWeakGpu(this.gpu) ? 0 : this.best, scale: 1 };
    if (keepSamples) this.level.samples = this.best;
    this.restart();
  }

  /** at the start, and after the browser gave the chip back to the page: old queries are gone */
  restart() {
    this.running.length = this.free.length = 0;
    this.open = false;
    this.rest = 1500;
    try {
      this.timer = this.gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
    } catch {
      this.timer = null;
    }
  }

  /** the canvas changed: pixels must not show, so the scene keeps at least this many of them (`soft`: rain blurs the picture anyway) */
  setCanvas(w: number, h: number, soft = false) {
    const least = (this.quality === 'low' ? 0.6e6 : this.mobile ? 0.75e6 : 1.05e6) * (soft ? 0.8 : 1);
    this.minScale = Math.min(1, Math.max(0.5, Math.sqrt(least / (w * h))));
    this.level.scale = Math.max(this.minScale, this.level.scale);
  }

  /** begin / end: around everything the chip draws for one picture */
  begin() {
    if (!this.timer || this.running.length > 5) return;
    const q = this.free.pop() ?? this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q);
    this.running.push(q);
    this.open = true;
  }

  end() {
    if (this.timer && this.open) this.gl.endQuery(this.timer.TIME_ELAPSED_EXT);
    this.open = false;
  }

  private collect() {
    const gl = this.gl;
    if (!this.timer) return;
    while (this.running.length && gl.getQueryParameter(this.running[0], gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.running.shift()!;
      this.free.push(q);
      const ms = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6;
      if (gl.getParameter(this.timer.GPU_DISJOINT_EXT) || !(ms > 0) || ms > 500) continue;
      this.sumGpu += ms;
      this.gpuCount++;
    }
  }

  /**
   * Once per picture: the time since the last one and the time this page worked on it (ms).
   * True: the level changed.
   */
  tick(frame: number, cpu: number): boolean {
    this.collect();
    // a hidden page, a loading pause: no measurement
    if (frame > 250) return false;
    this.sumFrame += frame;
    this.sumCpu += cpu;
    this.count++;
    this.rest -= frame;
    this.tooBigFor -= frame;
    if (this.tooBigFor <= 0) this.tooBig = Infinity;
    if (this.sumFrame < WINDOW) return false;
    const avg = this.sumFrame / this.count;
    const work = this.sumCpu / this.count;
    const gpu = this.gpuCount >= 4 ? this.sumGpu / this.gpuCount : 0;
    this.seen.frame = avg;
    this.seen.cpu = work;
    this.seen.gpu = gpu;
    this.sumFrame = this.sumCpu = this.sumGpu = 0;
    this.count = this.gpuCount = 0;
    if (!this.enabled || this.rest > 0) return false;

    const slow = avg > FRAME * 1.12;
    this.strained = slow && this.level.scale < this.minScale + 0.02;
    // a timer that says "idle" while pictures come late and the page itself is not busy cannot be trusted
    const timed = gpu > 0 && !(slow && gpu < FRAME * 0.5 && work < FRAME * 0.6);
    const down = timed ? gpu > FRAME * HIGH : slow && work < avg * 0.75;
    const up = timed ? gpu < FRAME * LOW && !slow : !slow;
    this.calm = up ? this.calm + WINDOW : 0;
    if (down) {
      this.tooBig = Math.min(this.tooBig, cost(this.level));
      this.tooBigFor = REMEMBER;
      return this.change(this.fit(timed ? (FRAME * AIM) / gpu : 0.85));
    }
    // a step up only after a while: the next corner may show more
    if (this.calm < (timed ? 2500 : 6000)) return false;
    this.calm = 0;
    const next = this.fit(timed ? Math.min(1.5, (FRAME * AIM) / gpu) : 1.1);
    if (cost(next) >= this.tooBig) return false;
    if (next.samples > this.level.samples) {
      this.save(next);
      next.samples = this.level.samples;
      next.scale = 1;
    }
    return this.change(next);
  }

  private change(next: Level) {
    const l = this.level;
    if (next.samples === l.samples && Math.abs(next.scale - l.scale) < 0.015) return false;
    // new textures stall the picture for a moment: let that pass before the next measurement
    this.rest = next.samples !== l.samples ? 2000 : 400;
    l.samples = next.samples;
    l.scale = next.scale;
    this.save(l);
    return true;
  }

  /** the best level that costs at most `k` times what the present one does */
  private fit(k: number): Level {
    const now = this.level;
    // only a part of the time grows with the number of pixels
    const want = cost(now) * Math.max(0.15, (k - FIXED) / (1 - FIXED));
    const scale = (v: number) => Math.max(this.minScale, Math.min(1, Math.round(v * 50) / 50));
    if (this.keepSamples) return { samples: now.samples, scale: scale(Math.sqrt(want / SAMPLE_COST[now.samples])) };
    for (const samples of [4, 2, 0]) if (samples <= this.best && SAMPLE_COST[samples] <= want * 1.02) return { samples, scale: 1 };
    return { samples: 0, scale: scale(Math.sqrt(want)) };
  }

  private save(l: Level) {
    try {
      const all = readStore();
      all[this.key] = { samples: l.samples, scale: Math.round(l.scale * 100) / 100 };
      localStorage.setItem(STORE, JSON.stringify(all));
    } catch {
      // private mode: the next race measures again
    }
  }

  dispose() {
    this.end();
    for (const q of [...this.running, ...this.free]) this.gl.deleteQuery(q);
    this.running.length = this.free.length = 0;
  }
}
