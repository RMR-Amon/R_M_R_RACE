/**
 * The logo, drawn by the graphics chip into one canvas (Logo.tsx)
 * ---------------------------------------------------------------
 * The layers of the picture (logoStage.ts) stand one behind the other with real depth. Living, the stage
 * sways slowly and follows the mouse a little, the neon breathes, lines of light rush by, comets race along
 * the two arcs, a light runs over the letters, the squares of the flags turn over, the headlights blink and
 * embers rise.
 *
 * In the intro it first flies together over the last shot of the film, on the film's clock (INTRO_FILM:
 * build, lands, logo): the plates of the letters come from every side and depth and strike into R, M and R
 * on the beats of the music, the arcs draw themselves behind a comet, the squares of the flags turn into
 * place one after the other and the marks spin in. A letter that is whole stands exactly as the living
 * logo has it, and the flight ends in the very pose the living logo starts in: when the title hits, it
 * simply lives on.
 *
 * Built of elements of the page, some seventy of them cut out along a polygon, the stage took an integrated
 * graphics chip nearly all of its time behind the menu film: the browser composed every layer anew for every
 * picture of the film. Here the pieces are cut out once, and every picture is some eighty draws into one
 * canvas, of the parts of every layer where there is anything at all. The letters go into the depth first:
 * what they cover (their own thickness behind them, most of it) is never drawn.
 *
 * The times and keyframes are those the stage had in CSS, so the logo moves as it did; only the tails of
 * the comets now keep to their arc (in CSS their `scale` scaled their place on the path as well).
 */
import { INTRO_FILM as F } from '../data/introFilm';
import { EYE, FLAG_Z, H, LETTER_Z, MAP, MARK_Z, SLICES, SRC, W, box, layerOf, type LayerId, type P } from './logoStage';

// ------------------------------------------------------------------------------------------- timing

type Ease = (x: number) => number;

/** the CSS cubic-bezier() timing function */
function bezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x;
      if (Math.abs(e) < 1e-6) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 40 && Math.abs(sx(t) - x) > 1e-6; i++) {
      if (sx(t) < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}

const EASE_IN_OUT = bezier(0.42, 0, 0.58, 1);
const LINEAR: Ease = (x) => x;
const RUSH = bezier(0.3, 0, 0.4, 1);
const COMET = bezier(0.5, 0.05, 0.4, 1);
const SHINE = bezier(0.45, 0, 0.4, 1);
const TILE = bezier(0.4, 0, 0.3, 1);
const TILT = bezier(0.2, 0.7, 0.2, 1);

type Frames = readonly (readonly [number, number])[];

/** keyframes [share of the cycle, value] at the share f, every interval eased on its own, as in CSS */
function keyed(f: number, frames: Frames, ease: Ease): number {
  for (let i = 1; i < frames.length; i++) {
    const [b, vb] = frames[i];
    if (f <= b) {
      const [a, va] = frames[i - 1];
      return b > a ? va + (vb - va) * ease((f - a) / (b - a)) : vb;
    }
  }
  return frames[frames.length - 1][1];
}

/** where an endless animation is in its cycle (0 … 1) at the time t; null while it waits for its delay */
const cycle = (t: number, secs: number, delay = 0) => {
  const l = t - delay;
  return l < 0 ? null : (l % secs) / secs;
};

const SWAY_SECS = 13;
const SWAY_Y: Frames = [[0, -9], [0.25, -1], [0.5, 9], [0.75, 1], [1, -9]];
const SWAY_X: Frames = [[0, 3.2], [0.25, -2.4], [0.5, 2.6], [0.75, -2.8], [1, 3.2]];
const SWAY_LIFT: Frames = [[0, 0], [0.25, -6], [0.5, 0], [0.75, 6], [1, 0]];
const BLOOM: Frames = [[0, 0.4], [0.42, 1], [0.5, 0.86], [0.58, 1], [1, 0.4]];
const RUSH_GO: Frames = [[0, -150], [0.46, 0], [1, 70]];
const RUSH_SEEN: Frames = [[0, 0], [0.22, 1], [0.7, 1], [1, 0]];
const COMET_WAY: Frames = [[0, 0], [0.29, 1], [1, 1]];
const COMET_SEEN: Frames = [[0, 0], [0.04, 1], [0.24, 1], [0.29, 0], [1, 0]];
const SHINE_GO: Frames = [[0, 0], [0.24, 2100], [1, 2100]];
const TILE_TURN: Frames = [[0, 0], [0.09, 360], [1, 360]];
const LAMP: Frames = [[0, 0], [0.008, 1], [0.015, 1], [0.022, 0], [0.032, 0], [0.04, 1], [0.05, 1], [0.07, 0], [1, 0]];
const EMBER_SEEN: Frames = [[0, 0], [0.12, 1], [0.7, 0.8], [1, 0]];

/** headlights: the Porsche's two and the AMG's, in pixels of the stage */
const LAMPS = [
  { x: 370, y: 333, s: 1, car: 0 },
  { x: 219, y: 338, s: 0.62, car: 0 },
  { x: 1203, y: 357, s: 0.95, car: 1 },
  { x: 1363, y: 356, s: 0.5, car: 1 },
];
/** embers: x, y, way up, seconds, delay */
const EMBERS = [
  [90, 560, 190, 5.2, 0],
  [250, 640, 260, 6.4, 1.7],
  [430, 520, 210, 5.8, 3.1],
  [640, 600, 280, 7, 0.9],
  [870, 540, 230, 6, 4.2],
  [1010, 610, 250, 6.8, 2.3],
  [1240, 560, 220, 5.4, 5],
  [1420, 520, 260, 6.6, 1.2],
  [1560, 420, 210, 5.9, 3.7],
];
const COMETS = 7;
/** an ember is 7 px; its glow (a shadow 12 px soft and 4 px wide) is all but gone this far from its middle */
const EMBER_REACH = 22;

/** room around the picture for what leaves it: the lines of light, the stage turned towards the eye */
export const MARGIN_X = 200;
export const MARGIN_Y = 120;
const CX = W / 2;
const CY = H / 2;
const HW = W / 2 + MARGIN_X;
const HH = H / 2 + MARGIN_Y;
const TAN_SKEW = Math.tan((28 * Math.PI) / 180);
/** transparent border around every cut-out, so that its edge is soft wherever the stage turns it */
const PAD = 3;
/** the depth kept, this far towards the eye and away from the stage (px of the stage): the intro's plates come from far */
const NEAR_Z = 1500;
const FAR_Z = 3600;
const DEPTH_B = 2 / (EYE / (EYE - NEAR_Z) - EYE / (EYE + FAR_Z));
const DEPTH_A = 1 + (DEPTH_B * EYE) / (EYE + FAR_Z);

// ------------------------------------------------------------------------------------------- the cut

/** a texture, where it lies in the stage (px of the stage, a texel each) and its rectangles that hold anything */
interface Cut {
  bmp: ImageBitmap;
  x: number;
  y: number;
  w: number;
  h: number;
  /** x0, y0, x1, y1 in texels, four by four */
  runs: number[];
}

/** the outline of a clip as the CSS polygon() of the stage drew it: several polygons joined by lines without width */
function outline(g: CanvasRenderingContext2D, polys: P[][], x: number, y: number) {
  const pts = polys.flatMap((p) => [...p, p[0]]).concat(polys.length > 1 ? [polys[0][0]] : []);
  g.beginPath();
  pts.forEach((q, i) => (i ? g.lineTo(q[0] - x, q[1] - y) : g.moveTo(q[0] - x, q[1] - y)));
  g.closePath();
}

function canvas2d(w: number, h: number, read = false) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return { c, g: c.getContext('2d', { willReadFrequently: read })! };
}

const bitmap = (src: ImageBitmapSource) => createImageBitmap(src, { premultiplyAlpha: 'premultiply' });

/** cells this large (texels) are drawn or not; one that holds nothing within a block of its edge is not */
const CELL = 32;
const BLOCK = 8;

/** the rectangles of a texture that hold anything: rows of cells, joined along a row and down the rows */
function runsOf(data: Uint8ClampedArray, w: number, h: number): number[] {
  const bw = Math.ceil(w / BLOCK);
  const bh = Math.ceil(h / BLOCK);
  const block = new Uint8Array(bw * bh);
  for (let y = 0; y < h; y++) {
    const row = y * w * 4 + 3;
    const at = ((y / BLOCK) | 0) * bw;
    for (let x = 0; x < w; x++) if (data[row + x * 4] > 1) block[at + ((x / BLOCK) | 0)] = 1;
  }
  const k = CELL / BLOCK;
  const cw = Math.ceil(bw / k);
  const ch = Math.ceil(bh / k);
  const holds = (cx: number, cy: number) => {
    for (let by = Math.max(0, cy * k - 1); by <= Math.min(bh - 1, cy * k + k); by++)
      for (let bx = Math.max(0, cx * k - 1); bx <= Math.min(bw - 1, cx * k + k); bx++) if (block[by * bw + bx]) return true;
    return false;
  };
  const rects: number[][] = [];
  /** the rectangle a run of the row above ended in, by its ends */
  let above = new Map<string, number[]>();
  for (let cy = 0; cy < ch; cy++) {
    const here = new Map<string, number[]>();
    let start = -1;
    for (let cx = 0; cx <= cw; cx++) {
      const keep = cx < cw && holds(cx, cy);
      if (keep && start < 0) start = cx;
      if (!keep && start >= 0) {
        const [x0, x1] = [start * CELL, Math.min(w, cx * CELL)];
        const key = `${x0},${x1}`;
        const y1 = Math.min(h, (cy + 1) * CELL);
        let r = above.get(key);
        if (r) r[3] = y1;
        else rects.push((r = [x0, cy * CELL, x1, y1]));
        here.set(key, r);
        start = -1;
      }
    }
    above = here;
  }
  return rects.flat();
}

async function finish(c: HTMLCanvasElement, g: CanvasRenderingContext2D, x: number, y: number): Promise<Cut> {
  const runs = runsOf(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  return { bmp: await bitmap(c), x, y, w: c.width, h: c.height, runs };
}

/** a layer, or a part of it cut out along its polygons, with a transparent border */
function cutOut(img: ImageBitmap, id: LayerId, polys: P[][] | null, b: { x: number; y: number; w: number; h: number }): Promise<Cut> {
  const [lx, ly, lw, lh] = layerOf(id);
  const [x, y] = [b.x - PAD, b.y - PAD];
  const { c, g } = canvas2d(b.w + 2 * PAD, b.h + 2 * PAD, true);
  if (polys) {
    outline(g, polys, x, y);
    g.clip();
  }
  g.drawImage(img, lx - x, ly - y, lw, lh);
  return finish(c, g, x, y);
}

/**
 * The colour of a thickness filling its outline: of a letter, or of a plate the intro flies it together from
 * (its alpha is the outline: the light over the letters uses it too)
 */
function sliceOf(polys: P[][], b: { x: number; y: number; w: number; h: number }): Promise<Cut> {
  const [x, y] = [b.x - PAD, b.y - PAD];
  const { c, g } = canvas2d(b.w + 2 * PAD, b.h + 2 * PAD, true);
  // linear-gradient(100deg, …) over the box
  const a = (100 * Math.PI) / 180;
  const [dx, dy] = [Math.sin(a), -Math.cos(a)];
  const len = Math.abs(b.w * dx) + Math.abs(b.h * dy);
  const [mx, my] = [PAD + b.w / 2, PAD + b.h / 2];
  const grad = g.createLinearGradient(mx - (dx * len) / 2, my - (dy * len) / 2, mx + (dx * len) / 2, my + (dy * len) / 2);
  ([[0, '#5d0d14'], [0.3, '#b3202b'], [0.55, '#3c070d'], [0.8, '#90161f'], [1, '#2a0408']] as const).forEach(([o, col]) => grad.addColorStop(o, col));
  outline(g, polys, x, y);
  g.fillStyle = grad;
  g.fill();
  return finish(c, g, x, y);
}

const boxOf = (id: LayerId) => {
  const [x, y, w, h] = layerOf(id);
  return { x, y, w, h };
};

/** a round light: radial-gradient(closest-side, …), stretched over its rectangle */
function glowOf(stops: readonly (readonly [number, string])[]) {
  const { c, g } = canvas2d(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => grad.addColorStop(o, col));
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return bitmap(c);
}

/** the line of a headlight: a horizontal gradient in an ellipse (512 × 16 of its 528 × 24) */
function lampLine() {
  const { c, g } = canvas2d(528, 24);
  const grad = g.createLinearGradient(8, 0, 520, 0);
  ([[0, 'rgba(150,195,255,0)'], [0.35, 'rgba(150,195,255,0.85)'], [0.5, '#fff'], [0.65, 'rgba(150,195,255,0.85)'], [1, 'rgba(150,195,255,0)']] as const).forEach(([o, col]) => grad.addColorStop(o, col));
  g.beginPath();
  g.ellipse(264, 12, 256, 8, 0, 0, Math.PI * 2);
  g.fillStyle = grad;
  g.fill();
  return bitmap(c);
}
const LINE_W = 560 * (528 / 512);
const LINE_H = 10 * (24 / 16);

/** an ember: a small disc and its glow (box-shadow 0 0 12px 4px) */
function emberOf() {
  const px = 64 / (2 * EMBER_REACH);
  const { c, g } = canvas2d(64, 64);
  g.shadowColor = 'rgba(255,60,30,0.75)';
  g.shadowBlur = 12 * px;
  g.shadowOffsetX = 1000;
  g.beginPath();
  g.arc(32 - 1000, 32, 7.5 * px, 0, Math.PI * 2);
  g.fill();
  g.shadowColor = 'rgba(0,0,0,0)';
  g.beginPath();
  g.arc(32, 32, 3.5 * px, 0, Math.PI * 2);
  g.fillStyle = '#ffb27a';
  g.fill();
  return bitmap(c);
}

/**
 * The smooth line through the points of an arc (every stretch a cubic Bézier curve, its handles a sixth of the
 * way to the neighbours: the path the stage had in CSS), measured: a point and its direction at a share of its length
 */
function trackOf(pts: P[]) {
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b, c, e] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    const p1 = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6];
    const p2 = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    for (let k = i ? 1 : 0; k <= 32; k++) {
      const t = k / 32;
      const u = 1 - t;
      xs.push(u * u * u * b[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * c[0]);
      ys.push(u * u * u * b[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * c[1]);
    }
  }
  const at = [0];
  for (let i = 1; i < xs.length; i++) at.push(at[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
  const len = at[at.length - 1];
  return (share: number) => {
    const d = Math.min(Math.max(share, 0), 1) * len;
    let lo = 1;
    let hi = at.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (at[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    const k = at[lo] > at[lo - 1] ? (d - at[lo - 1]) / (at[lo] - at[lo - 1]) : 0;
    return { x: xs[lo - 1] + (xs[lo] - xs[lo - 1]) * k, y: ys[lo - 1] + (ys[lo] - ys[lo - 1]) * k, a: Math.atan2(ys[lo] - ys[lo - 1], xs[lo] - xs[lo - 1]) };
  };
}

interface Baked {
  cuts: Map<string, Cut>;
  sprites: Map<string, ImageBitmap>;
  tracks: ReturnType<typeof trackOf>[];
}

let baked: Promise<Baked> | null = null;

/** lets the page draw a picture between two pieces of work */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

type LetterId = 'r1' | 'r2' | 'm';
const LETTERS: readonly LetterId[] = ['r1', 'r2', 'm'];

/** a layer of the picture, loaded */
async function layer(id: LayerId): Promise<ImageBitmap> {
  const img = new Image();
  img.src = SRC[id];
  await img.decode();
  return createImageBitmap(img);
}

/** the jobs, a few at a time, with a picture of the page in between */
async function cutAll(jobs: [string, () => Promise<Cut>][]): Promise<Map<string, Cut>> {
  const cuts = new Map<string, Cut>();
  let t0 = performance.now();
  for (const [key, job] of jobs) {
    cuts.set(key, await job());
    if (performance.now() - t0 > 5) {
      await breathe();
      t0 = performance.now();
    }
  }
  return cuts;
}

/** the layers loaded and the pieces cut out: once for every logo of the page, a little at a time */
function bake(): Promise<Baked> {
  baked ??= (async () => {
    const ids = Object.keys(SRC) as LayerId[];
    const layers = new Map(await Promise.all(ids.map(async (id) => [id, await layer(id)] as const)));
    const jobs: [string, () => Promise<Cut>][] = [];
    const whole = (id: LayerId) => jobs.push([id, () => cutOut(layers.get(id)!, id, null, boxOf(id))]);
    whole('bloom');
    MAP.streaks.forEach((s) => {
      const src: LayerId = s.id === 'flag-low' ? 'flag-b' : s.id === 'flag-high' ? 'flag-a' : 'streaks';
      jobs.push([`streak:${s.id}`, () => cutOut(layers.get(src)!, src, [s.points], box(s.points))]);
    });
    whole('arc-top');
    whole('arc-bottom');
    for (const id of LETTERS) {
      whole(id);
      jobs.push([`slice:${id}`, () => sliceOf(MAP.letters[id], boxOf(id))]);
    }
    MAP.tiles.forEach((t, i) => {
      const src: LayerId = t.flag === 'a' ? 'flag-a' : 'flag-b';
      jobs.push([`tile:${i}`, () => cutOut(layers.get(src)!, src, [t.points], box(t.points))]);
    });
    (['f1', 'audi', 'mitsubishi'] as const).forEach(whole);
    const cuts = await cutAll(jobs);
    layers.forEach((b) => b.close());
    const sprites = new Map<string, ImageBitmap>([
      ['comet', await glowOf([[0, '#fff'], [0.22, 'rgba(255,190,170,0.9)'], [0.52, 'rgba(255,40,30,0.55)'], [1, 'rgba(255,40,30,0)']])],
      ['lampBall', await glowOf([[0, '#fff'], [0.18, 'rgba(190,220,255,0.75)'], [0.48, 'rgba(80,140,255,0.28)'], [1, 'rgba(80,140,255,0)']])],
      ['lampLine', await lampLine()],
      ['ember', await emberOf()],
    ]);
    return { cuts, sprites, tracks: MAP.arcs.map(trackOf) };
  })();
  baked.catch(() => (baked = null));
  return baked;
}

let plated: Promise<Map<string, Cut>> | null = null;

/** the plates the intro flies the letters together from: each a part of its letter, and its thickness */
function bakePlates(): Promise<Map<string, Cut>> {
  plated ??= (async () => {
    const layers = new Map(await Promise.all(LETTERS.map(async (id) => [id, await layer(id)] as const)));
    const jobs: [string, () => Promise<Cut>][] = [];
    for (const plate of MAP.plates) {
      const id = plate.letter as LetterId;
      const b = box(plate.points);
      jobs.push([`plate:${plate.id}`, () => cutOut(layers.get(id)!, id, [plate.points], b)]);
      jobs.push([`pslice:${plate.id}`, () => sliceOf([plate.points], b)]);
    }
    const cuts = await cutAll(jobs);
    layers.forEach((b) => b.close());
    return cuts;
  })();
  plated.catch(() => (plated = null));
  return plated;
}

// ------------------------------------------------------------------------------------------- the stage

/**
 * One thing of the stage, in a plane parallel to the picture at the depth `z` (towards the eye). Its
 * corners are in pixels of the stage before the depth scales them by `s` about the middle of the stage
 * (so that at rest a layer in the depth shows exactly as large as in the picture).
 */
interface Item {
  z: number;
  s: number;
  tex: string;
  /** its opacity at the time t */
  seen(t: number): number;
  /** a layer, or a cut-out: drawn from the parts of its texture that hold anything (texture key), moved along x by `shift` */
  mesh?: string;
  shift?: (t: number) => number;
  /** something that moves within the stage: writes its four corners (x, y, u, v, q) for the time t */
  corners?: (t: number, c: Float32Array) => void;
  /** a light over a letter, drawn by the light's program: the box of the letter's slice, and where the letter lies across */
  shine?: { box: [number, number, number, number]; from: number; to: number };
  /** a letter: drawn into the depth first, so that what it covers is not drawn */
  cover?: boolean;
}

const CORNERS = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [-0.5, 0.5, 0, 1], [0.5, 0.5, 1, 1]];

/** a rectangle w × h about its middle (mx, my), turned by a and scaled by k */
function sprite(c: Float32Array, mx: number, my: number, w: number, h: number, a: number, k: number) {
  const cs = Math.cos(a) * k;
  const sn = Math.sin(a) * k;
  for (let i = 0; i < 4; i++) {
    const [px, py, u, v] = CORNERS[i];
    const x = px * w;
    const y = py * h;
    c[i * 5] = mx + cs * x - sn * y;
    c[i * 5 + 1] = my + sn * x + cs * y;
    c[i * 5 + 2] = u;
    c[i * 5 + 3] = v;
    c[i * 5 + 4] = 1;
  }
}

const depthScale = (z: number) => (EYE - z) / EYE;
const always = () => 1;

function stage(b: Baked): Item[] {
  const items: Item[] = [];
  const plane = (key: string, z: number, s = depthScale(z), seen: (t: number) => number = always, more: Partial<Item> = {}) =>
    items.push({ z, s, tex: key, seen, mesh: key, ...more });

  plane('bloom', -110, undefined, (t) => keyed(cycle(t, 3.2)!, BLOOM, EASE_IN_OUT));
  MAP.streaks
    .filter((s) => !s.id.startsWith('flag'))
    .forEach((s, i) => {
      const secs = 3.1 + (i % 3) * 0.7;
      const way = s.from < 0 ? 1 : -1;
      plane(`streak:${s.id}`, -70, undefined, (t) => keyed(cycle(t, secs, -i * 1.37)!, RUSH_SEEN, RUSH), {
        shift: (t) => way * keyed(cycle(t, secs, -i * 1.37)!, RUSH_GO, RUSH),
      });
    });
  plane('arc-top', -34);
  plane('arc-bottom', -24);
  b.tracks.forEach((track, n) => {
    for (let k = 0; k < COMETS; k++) {
      const scale = 1 - k * 0.11;
      const at = (t: number) => cycle(t, 5.8, 0.9 + n * 2.9 + k * 0.032);
      items.push({
        z: -26,
        s: depthScale(-26),
        tex: 'comet',
        seen: (t) => {
          const f = at(t);
          return f === null ? 0 : keyed(f, COMET_SEEN, COMET);
        },
        corners: (t, c) => {
          const p = track(keyed(at(t)!, COMET_WAY, COMET));
          sprite(c, p.x, p.y, 150, 46, p.a, scale);
        },
      });
    }
  });
  for (const id of LETTERS) {
    const z = LETTER_Z[id];
    const s = depthScale(z);
    // the slices stand at the letter's own scale: they are its thickness
    SLICES.forEach((d, i) => plane(`slice:${id}`, z + d, s, () => 1 - i * 0.1));
    plane(id, z, s, always, { cover: true });
    const sl = b.cuts.get(`slice:${id}`)!;
    const [lx, , lw] = layerOf(id);
    plane(`slice:${id}`, z + 1, s, always, { shine: { box: [sl.x, sl.y, sl.w, sl.h], from: lx, to: lx + lw } });
  }
  MAP.tiles.forEach((tile, i) => {
    const { x, y, w, h } = b.cuts.get(`tile:${i}`)!;
    const delay = 2 + (i % 7) * 0.09 + (tile.flag === 'b' ? 0.6 : 0);
    const z = FLAG_Z[tile.flag === 'a' ? 'a' : 'b'];
    const [mx, my] = [x + w / 2, y + h / 2];
    items.push({
      z,
      s: depthScale(z),
      tex: `tile:${i}`,
      seen: always,
      corners: (t, c) => {
        const f = cycle(t, 8.6, delay);
        const turn = f === null ? 0 : (keyed(f, TILE_TURN, TILE) * Math.PI) / 180;
        // perspective(500px) rotateX(): the square turns over in a picture of its own
        const cs = Math.cos(turn);
        const sn = Math.sin(turn);
        for (let k = 0; k < 4; k++) {
          const [px, py, u, v] = CORNERS[k];
          const d = 1 - (py * h * sn) / 500;
          c[k * 5] = mx + (px * w) / d;
          c[k * 5 + 1] = my + (py * h * cs) / d;
          c[k * 5 + 2] = u / d;
          c[k * 5 + 3] = v / d;
          c[k * 5 + 4] = 1 / d;
        }
      },
    });
  });
  MAP.streaks.filter((s) => s.id.startsWith('flag')).forEach((s) => plane(`streak:${s.id}`, s.id === 'flag-low' ? FLAG_Z.b : FLAG_Z.a));
  plane('f1', MARK_Z.f1);
  plane('audi', MARK_Z.audi);
  plane('mitsubishi', MARK_Z.mitsubishi);
  LAMPS.forEach((l) => {
    const seen = (t: number) => {
      const f = cycle(t, 9.4, l.car ? 4.1 : 3);
      return f === null ? 0 : keyed(f, LAMP, LINEAR);
    };
    items.push({ z: 20, s: depthScale(20), tex: 'lampBall', seen, corners: (_, c) => sprite(c, l.x, l.y, 190, 190, 0, l.s) });
    items.push({ z: 20, s: depthScale(20), tex: 'lampLine', seen, corners: (_, c) => sprite(c, l.x, l.y, LINE_W, LINE_H, 0, l.s) });
  });
  EMBERS.forEach(([x, y, up, secs, delay], i) => {
    const side = (i % 2 ? -1 : 1) * (20 + i * 5);
    items.push({
      z: 90,
      s: depthScale(90),
      tex: 'ember',
      seen: (t) => {
        const f = cycle(t, secs, delay);
        return f === null ? 0 : keyed(f, EMBER_SEEN, LINEAR);
      },
      corners: (t, c) => {
        const f = cycle(t, secs, delay)!;
        sprite(c, x + 3.5 + side * f, y + 3.5 - up * f, 2 * EMBER_REACH, 2 * EMBER_REACH, 0, 1 - 0.7 * f);
      },
    });
  });
  // as the browser stacked the planes of the stage: the deeper first, in the order of the page within a plane
  return items
    .map((it, i) => ({ it, i }))
    .sort((p, q) => p.it.z - q.it.z || p.i - q.i)
    .map((p) => p.it);
}

// ------------------------------------------------------------------------------------------- the intro

type V3 = readonly [number, number, number];
/** where something comes from: offset (px of the stage, z towards the eye), turn (degrees about x, y, z), seconds of flight */
interface Fly {
  d: V3;
  r: V3;
  len: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ramp = (x: number, a: number, d: number) => clamp01((x - a) / d);
const smoothstep = (k: number) => k * k * (3 - 2 * k);

/** every plate from somewhere else: the left R from the left, the M from above and the depth, the right R from the right */
const PLATE_FLY: Record<string, Fly> = {
  'r1-top': { d: [-1150, -620, -700], r: [70, -115, -35], len: 0.55 },
  'r1-stem': { d: [-950, 700, 650], r: [-60, 80, 40], len: 0.5 },
  'r1-leg': { d: [-150, 1050, -250], r: [140, 25, 60], len: 0.48 },
  'm-left': { d: [-380, -1000, -600], r: [-150, 30, -20], len: 0.6 },
  'm-right': { d: [420, -1050, -700], r: [-120, -60, 30], len: 0.62 },
  'm-foot': { d: [-450, 250, -2600], r: [0, 0, 270], len: 0.66 },
  'm-leg': { d: [250, 1000, 500], r: [100, -30, -40], len: 0.55 },
  'r2-top': { d: [1150, -620, -700], r: [70, 115, 35], len: 0.62 },
  'r2-stem': { d: [1350, 120, -400], r: [20, -140, -20], len: 0.68 },
  'r2-leg': { d: [950, 700, 650], r: [-60, -80, -40], len: 0.58 },
};
const TILE_FLY: Fly = { d: [0, -150, 260], r: [-200, 0, 0], len: 0.34 };
const MARK_FLY: Record<'f1' | 'audi' | 'mitsubishi', Fly & { lag: number }> = {
  f1: { d: [0, -60, -900], r: [0, 540, 0], len: 0.45, lag: 0.08 },
  audi: { d: [-260, 80, -700], r: [0, -540, 0], len: 0.45, lag: 0 },
  mitsubishi: { d: [260, 80, -700], r: [0, 540, 0], len: 0.45, lag: 0 },
};
/** the arcs draw themselves while the letters land: from, to */
const ARC_TIME = [
  [F.lands.r1 + 0.05, F.lands.r2 + 0.15],
  [F.lands.m, F.lands.flags + 0.1],
] as const;
/** the stage shakes a little when something strikes: when, how hard (px of the stage) */
const STRIKES = [
  [F.lands.r1, 7],
  [F.lands.m, 8],
  [F.lands.r2, 7],
  [F.lands.flags, 3],
  [F.lands.marks, 3],
] as const;

/** a flight at t: false before it sets off. It goes faster and faster and strikes; the turn is over just before. */
const flown = { e: 0, q: 0, o: 0 };
function flight(t: number, land: number, len: number): boolean {
  const k = (t - land + len) / len;
  if (k < 0) return false;
  if (k >= 1) {
    flown.e = 1;
    flown.q = 0;
    flown.o = 1;
  } else {
    flown.e = k ** 2.2;
    flown.q = (1 - k) ** 3;
    flown.o = ramp(k, 0, 0.22);
  }
  return true;
}

/** the line of points an arc lies along, measured */
const SPINES = MAP.arcs.map((pts) => {
  const len = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  return { pts, len, total: len.reduce((a, b) => a + b, 0) };
});

/** x of the point at a share of the length of the line */
function alongX(s: (typeof SPINES)[number], k: number): number {
  let left = k * s.total;
  for (let i = 0; i < s.len.length; i++) {
    if (left <= s.len[i]) return s.pts[i][0] + (s.pts[i + 1][0] - s.pts[i][0]) * (s.len[i] ? left / s.len[i] : 0);
    left -= s.len[i];
  }
  return s.pts[s.pts.length - 1][0];
}

/** the squares of the flags, left to right: they land one after the other, the last one on the beat */
const TILES = MAP.tiles
  .map((tile, i) => ({ ...tile, i, x: box(tile.points).x }))
  .sort((a, b) => a.x - b.x)
  .map((tile, n, all) => ({ ...tile, land: F.lands.flags - (all.length - 1 - n) * 0.045 }));
/** the tails of the flags come in from their side with their last square */
const TAILS = MAP.streaks
  .filter((s) => s.id.startsWith('flag'))
  .map((s) => {
    const flag = s.id === 'flag-low' ? 'b' : 'a';
    return { ...s, z: FLAG_Z[flag], land: Math.max(...TILES.filter((x) => (x.flag === 'a' ? 'a' : 'b') === flag).map((x) => x.land)) };
  });

/** the shake of the stage at t: calm again when the title hits */
function shake(t: number, out: Float64Array) {
  let x = 0;
  let y = 0;
  for (const [at, a] of STRIKES) {
    const u = t - at;
    if (u < 0 || u > 0.4) continue;
    const k = a * Math.exp(-u * 16);
    x += k * Math.sin(u * 2 * Math.PI * 13);
    y += k * Math.cos(u * 2 * Math.PI * 17);
  }
  const calm = ramp(F.logo - t, 0, 0.08);
  out[0] = x * calm;
  out[1] = y * calm;
}

/** 3 × 3 matrices by rows */
const ROT_A = new Float64Array(9);
const ROT_C = new Float64Array(9);
/** a = b · c (a may be b) */
function mul3(a: Float64Array, b: Float64Array, c: Float64Array) {
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) ROT_C[i * 3 + j] = b[i * 3] * c[j] + b[i * 3 + 1] * c[3 + j] + b[i * 3 + 2] * c[6 + j];
  a.set(ROT_C);
}
/** CSS's rotateX(), rotateY() or rotateZ() (x right, y down, z towards the eye) */
function axis(out: Float64Array, which: 0 | 1 | 2, deg: number) {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  out.fill(0);
  if (which === 0) out.set([1, 0, 0, 0, c, -s, 0, s, c]);
  else if (which === 1) out.set([c, 0, s, 0, 1, 0, -s, 0, c]);
  else out.set([c, -s, 0, s, c, 0, 0, 0, 1]);
}
/** rotateX(x) rotateY(y) rotateZ(z) */
function turned(out: Float64Array, x: number, y: number, z: number) {
  axis(out, 0, x);
  axis(ROT_A, 1, y);
  mul3(out, out, ROT_A);
  axis(ROT_A, 2, z);
  mul3(out, out, ROT_A);
}
/** the stage's turn: rotateY(ty) rotateX(tx) of the mouse after rotateY(sy) rotateX(sx) of its sway or of the intro's camera */
function cameraTurn(out: Float64Array, ty: number, tx: number, sy: number, sx: number) {
  axis(out, 1, ty);
  axis(ROT_A, 0, tx);
  mul3(out, out, ROT_A);
  axis(ROT_A, 1, sy);
  mul3(out, out, ROT_A);
  axis(ROT_A, 0, sx);
  mul3(out, out, ROT_A);
}

/** where a piece of the intro's stage is at a time, and how it shows (alpha 0: not at all) */
interface Pose {
  /** its turn about its middle (px, py) after it is lifted z0 off its plane (its thickness) */
  r: Float64Array;
  px: number;
  py: number;
  z0: number;
  /** where its middle goes (px of the stage), its scale about the middle of the stage, and how far it is moved then (z: its depth) */
  qx: number;
  qy: number;
  s: number;
  dx: number;
  dy: number;
  dz: number;
  alpha: number;
  bright: number;
  /** what of it shows along x (px of the stage) */
  clip0: number;
  clip1: number;
}

function rest(p: Pose) {
  axis(p.r, 0, 0);
  p.px = p.qx = CX;
  p.py = p.qy = CY;
  p.z0 = p.dx = p.dy = p.dz = 0;
  p.s = 1;
  p.alpha = 0;
  p.bright = 1;
  p.clip0 = -1e6;
  p.clip1 = 1e6;
}

/** a piece of the intro's stage: a texture, the parts of it that hold anything, where it stands at a time */
interface Piece {
  tex: string;
  mesh: string;
  /** its depth once it has landed (the first picture, unseen, draws it there) */
  z: number;
  /** a letter that has landed: into the depth first */
  cover?: boolean;
  pose(t: number, p: Pose): void;
}

const COMET_MESH = 'quad:comet';

/** the intro's stage, in the order the page had its pieces (where they stand as deep, the later one is on top) */
function flightStage(b: Baked): Piece[] {
  const pieces: Piece[] = [];
  // the arcs, each with its comet: uncovered up to where the comet has been (the top one to the right, the bottom one to the left)
  for (const n of [0, 1] as const) {
    const id = n ? 'arc-bottom' : 'arc-top';
    const z = -34 + n * 10;
    const [t0, t1] = ARC_TIME[n];
    const spine = SPINES[n];
    pieces.push({
      tex: id,
      mesh: id,
      z,
      pose(t, p) {
        const k = ramp(t, t0, t1 - t0);
        if (k <= 0) return;
        const e = smoothstep(k);
        p.s = depthScale(z);
        p.dz = z;
        p.alpha = 1;
        if (e >= 1) return;
        let reach = n ? Infinity : -Infinity;
        for (let i = 0; i <= 12; i++) {
          const x = alongX(spine, (e * i) / 12);
          reach = n ? Math.min(reach, x) : Math.max(reach, x);
        }
        if (n) p.clip0 = reach - 40;
        else p.clip1 = reach + 40;
      },
    });
    const track = b.tracks[n];
    pieces.push({
      tex: 'comet',
      mesh: COMET_MESH,
      z: -26,
      pose(t, p) {
        const k = ramp(t, t0, t1 - t0);
        if (k <= 0 || k >= 1) return;
        const at = track(smoothstep(k));
        // scaled about its middle, turned along the arc
        axis(p.r, 2, (at.a * 180) / Math.PI);
        for (let i = 0; i < 9; i++) p.r[i] *= 1.25;
        p.px = p.py = 0;
        p.qx = at.x;
        p.qy = at.y;
        p.s = depthScale(-26);
        p.dz = -26;
        p.alpha = Math.sin(Math.PI * Math.min(1, k * 1.15));
      },
    });
  }
  // the letters: their plates on the way, then the letter as the living logo has it (it gives a little in the depth and flashes)
  for (const id of Object.keys(LETTER_Z) as LetterId[]) {
    const land = F.lands[id];
    const z = LETTER_Z[id];
    const s = depthScale(z);
    for (const plate of MAP.plates.filter((x) => x.letter === id)) {
      const f = PLATE_FLY[plate.id];
      const { x, y, w, h } = box(plate.points);
      const [cx, cy] = [x + w / 2, y + h / 2];
      const part = (tex: string, z0: number, fade: number): Piece => ({
        tex,
        mesh: tex,
        z: z + z0,
        pose(t, p) {
          if (t >= land || !flight(t, land, f.len)) return;
          const { e, q, o } = flown;
          turned(p.r, f.r[0] * q, f.r[1] * q, f.r[2] * q);
          p.px = p.qx = cx;
          p.py = p.qy = cy;
          p.z0 = z0;
          p.s = s;
          p.dx = f.d[0] * (1 - e);
          p.dy = f.d[1] * (1 - e);
          p.dz = f.d[2] * (1 - e) + z;
          // (each part fades on its own: a whole that is not opaque would lose its depth)
          p.alpha = o * fade;
        },
      });
      SLICES.forEach((d, i) => pieces.push(part(`pslice:${plate.id}`, d, 1 - i * 0.1)));
      pieces.push(part(`plate:${plate.id}`, 0, 1));
    }
    const letter = (tex: string, z0: number, fade: number, face: boolean): Piece => ({
      tex,
      mesh: tex,
      z: z + z0,
      cover: face,
      pose(t, p) {
        const u = (t - land) / 0.3;
        if (u < 0) return;
        p.z0 = z0;
        p.s = s;
        p.dz = z - (u < 1 ? Math.sin(Math.PI * u) * (1 - u) * 34 : 0);
        p.alpha = fade;
        if (face && u < 1) p.bright = 1 + 1.3 * (1 - u) ** 2;
      },
    });
    SLICES.forEach((d, i) => pieces.push(letter(`slice:${id}`, d, 1 - i * 0.1, false)));
    pieces.push(letter(id, 0, 1, true));
  }
  for (const tile of TILES) {
    const z = FLAG_Z[tile.flag === 'a' ? 'a' : 'b'];
    const { x, y, w, h } = box(tile.points);
    const [cx, cy] = [x + w / 2, y + h / 2];
    const tex = `tile:${tile.i}`;
    pieces.push({
      tex,
      mesh: tex,
      z,
      pose(t, p) {
        if (!flight(t, tile.land, TILE_FLY.len)) return;
        const { e, q, o } = flown;
        turned(p.r, TILE_FLY.r[0] * q, 0, 0);
        p.px = p.qx = cx;
        p.py = p.qy = cy;
        p.s = depthScale(z);
        p.dy = TILE_FLY.d[1] * (1 - e);
        p.dz = TILE_FLY.d[2] * (1 - e) + z;
        p.alpha = o;
      },
    });
  }
  for (const tail of TAILS) {
    const tex = `streak:${tail.id}`;
    pieces.push({
      tex,
      mesh: tex,
      z: tail.z,
      pose(t, p) {
        if (!flight(t, tail.land, 0.3)) return;
        p.s = depthScale(tail.z);
        p.dx = tail.from * 320 * (1 - flown.e);
        p.dz = tail.z;
        p.alpha = flown.o;
      },
    });
  }
  for (const id of ['f1', 'audi', 'mitsubishi'] as const) {
    const m = MARK_FLY[id];
    const z = MARK_Z[id];
    const [x, y, w, h] = layerOf(id);
    const [cx, cy] = [x + w / 2, y + h / 2];
    pieces.push({
      tex: id,
      mesh: id,
      z,
      pose(t, p) {
        if (!flight(t, F.lands.marks - m.lag, m.len)) return;
        const { e, q, o } = flown;
        turned(p.r, m.r[0] * q, m.r[1] * q, m.r[2] * q);
        p.px = p.qx = cx;
        p.py = p.qy = cy;
        p.s = depthScale(z);
        p.dx = m.d[0] * (1 - e);
        p.dy = m.d[1] * (1 - e);
        p.dz = m.d[2] * (1 - e) + z;
        p.alpha = o;
      },
    });
  }
  return pieces;
}

// ------------------------------------------------------------------------------------------- drawing

/**
 * The eye's perspective, as CSS has it. `uMV`: from px of the stage to the space of the eye (the stage's middle
 * in the middle; the thing's depth, its turn and the stage's are in it). `uView`: where the stage's middle is
 * in the canvas and how large a px of the stage is there (the intro's canvas covers the screen).
 */
const VERT = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec3 aUv;
uniform mat4 uMV;
uniform vec4 uView;
out vec3 vUv;
out highp float vX;
invariant gl_Position;
void main() {
  vec3 p = (uMV * vec4(aPos, 0.0, 1.0)).xyz;
  float w = (${EYE.toFixed(1)} - p.z) / ${EYE.toFixed(1)};
  gl_Position = vec4(p.x * uView.z + uView.x * w, -p.y * uView.w + uView.y * w, ${DEPTH_A.toFixed(6)} * w - ${DEPTH_B.toFixed(6)}, w);
  vUv = aUv;
  vX = aPos.x;
}`;

const FRAG = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform float uAlpha;
in vec3 vUv;
out vec4 o;
void main() { o = texture(uTex, vUv.xy / vUv.z) * uAlpha; }`;

/** a letter into the depth, where it is opaque */
const FRAG_COVER = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
in vec3 vUv;
out vec4 o;
void main() {
  if (texture(uTex, vUv.xy / vUv.z).a < 0.996) discard;
  o = vec4(0.0);
}`;

/** the light over a letter: a band 230 px wide slanted by 28°, inside the letter (the alpha of its slice) */
const FRAG_SHINE = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uBox;
uniform float uBand;
in vec3 vUv;
out vec4 o;
void main() {
  vec2 uv = vUv.xy / vUv.z;
  vec2 s = uBox.xy + uv * uBox.zw;
  float g = (s.x - uBand + ${TAN_SKEW.toFixed(6)} * (s.y - uBox.y - 0.5 * uBox.w)) / 230.0 + 0.5;
  float a = g <= 0.0 || g >= 1.0 ? 0.0 : g < 0.25 ? 0.4 * g : g < 0.5 ? mix(0.1, 0.72, 4.0 * g - 1.0) : g < 0.75 ? mix(0.72, 0.1, 4.0 * g - 2.0) : 0.4 * (1.0 - g);
  o = vec4(a * texture(uTex, uv).a);
}`;

/** a piece of the intro: as bright as it flashes (brightness() of CSS), and only where it is uncovered along x */
const FRAG_FLIGHT = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform float uAlpha;
uniform float uBright;
uniform highp vec2 uClip;
in vec3 vUv;
in highp float vX;
out vec4 o;
void main() {
  if (vX < uClip.x || vX > uClip.y) discard;
  vec4 c = texture(uTex, vUv.xy / vUv.z);
  o = vec4(min(c.rgb * uBright, vec3(c.a)), c.a) * uAlpha;
}`;

interface Program {
  p: WebGLProgram;
  uMV: WebGLUniformLocation | null;
  uView: WebGLUniformLocation | null;
  uAlpha: WebGLUniformLocation | null;
  uBox: WebGLUniformLocation | null;
  uBand: WebGLUniformLocation | null;
  uBright: WebGLUniformLocation | null;
  uClip: WebGLUniformLocation | null;
}

/** the driver of the graphics chip compiles and links in the background: nothing is asked about the program yet */
function begin(gl: WebGL2RenderingContext, frag: string): WebGLProgram {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  return p;
}

/** a question about a program waits until it is finished: asked when the driver says it is */
function linked(gl: WebGL2RenderingContext, p: WebGLProgram): Program {
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`logo: ${gl.getProgramInfoLog(p)}`);
  gl.useProgram(p);
  gl.uniform1i(gl.getUniformLocation(p, 'uTex'), 0);
  const u = (name: string) => gl.getUniformLocation(p, name);
  return { p, uMV: u('uMV'), uView: u('uView'), uAlpha: u('uAlpha'), uBox: u('uBox'), uBand: u('uBand'), uBright: u('uBright'), uClip: u('uClip') };
}

/** floats per corner: x, y (px of the stage), then u, v, q */
const STRIDE = 5;
/** the two triangles of a rectangle, from its corners */
const STRIP = [0, 1, 2, 2, 1, 3];

/** a matrix for every thing drawn: 16 floats */
const MAT = 16;
/** a 3 × 3 matrix by rows, for the moment */
const LIN = new Float64Array(9);
/** what the intro shows of a piece, four floats: alpha, brightness, the stretch of x that shows */
const LOOK = 4;

export class LogoRenderer {
  private readonly gl: WebGL2RenderingContext;
  private items: Item[] = [];
  private alpha = new Float32Array(0);
  /** where every item's corners lie in the buffer of moving things (in corners), or where its mesh lies in the still one */
  private first = new Int32Array(0);
  private count = new Int32Array(0);
  /** every item's matrix for the picture being drawn */
  private mvs = new Float32Array(0);
  private readonly tex = new Map<string, WebGLTexture>();
  /** the programs, until they are finished */
  private readonly linking: WebGLProgram[];
  private readonly parallel: KHR_parallel_shader_compile | null;
  private plain!: Program;
  private cover!: Program;
  private shine!: Program;
  private flight: Program | null = null;
  private readonly still: WebGLVertexArrayObject;
  private readonly moving: WebGLVertexArrayObject;
  private readonly stillBuf: WebGLBuffer;
  private readonly movingBuf: WebGLBuffer;
  private data = new Float32Array(0);
  private readonly corner = new Float32Array(20);
  /** the stage's turn (3 × 3 by rows), and how far the stage is moved before it is turned */
  private readonly cam = new Float64Array(9);
  private readonly move = new Float64Array(3);
  /** where the stage's middle is in the canvas (-1 … 1) and how large a px of the stage is there */
  private readonly view = new Float32Array([0, 0, 1 / HW, 1 / HH]);
  // the intro's: its pieces, where their meshes lie, and for the picture being drawn their matrices and looks
  private pieces: Piece[] = [];
  private pFirst = new Int32Array(0);
  private pCount = new Int32Array(0);
  private pmvs = new Float32Array(0);
  private looks = new Float32Array(0);
  private keys = new Float64Array(0);
  private readonly order: number[] = [];
  private readonly pose: Pose = { r: new Float64Array(9), px: 0, py: 0, z0: 0, qx: 0, qy: 0, s: 1, dx: 0, dy: 0, dz: 0, alpha: 0, bright: 1, clip0: 0, clip1: 0 };
  /** the first picture of the intro's readies everything; then it shows nothing until a moment before the flight */
  private warmed = false;
  private blank = false;
  /** the film's time last drawn, and whether something else asks for a new picture */
  private drawn = NaN;
  private dirty = true;
  /** past the title's hit: the living logo goes on from there on its own clock */
  private lived = false;
  private ready = false;
  private gone = false;
  private raf = 0;
  /** when the animation started */
  private start = performance.now();
  /** a fixed time to show (for comparing pictures), or null */
  private fixed: number | null = null;
  private seen = true;
  private readonly io: IntersectionObserver;
  private readonly ro: ResizeObserver;
  /** the mouse: angles turned from, angles turning to (the CSS transition of half a second) */
  private tilt = { y0: 0, x0: 0, y1: 0, x1: 0, since: -1e9 };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly fail: () => void,
    /** the intro's: the film's clock (seconds). Until the title hits, the logo flies together on it. */
    private readonly film: (() => number) | null = null,
  ) {
    // (drawn by software, the logo would cost the processor more than a race: the flat picture does then)
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: true, stencil: false, failIfMajorPerformanceCaveat: true });
    if (!gl) throw new Error('logo: no WebGL 2');
    this.gl = gl;
    this.parallel = gl.getExtension('KHR_parallel_shader_compile');
    this.linking = [FRAG, FRAG_COVER, FRAG_SHINE, ...(film ? [FRAG_FLIGHT] : [])].map((f) => begin(gl, f));
    const vao = (buf: WebGLBuffer) => {
      const v = gl.createVertexArray()!;
      gl.bindVertexArray(v);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE * 4, 0);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE * 4, 8);
      return v;
    };
    this.stillBuf = gl.createBuffer()!;
    this.movingBuf = gl.createBuffer()!;
    this.still = vao(this.stillBuf);
    this.moving = vao(this.movingBuf);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0);
    canvas.addEventListener('webglcontextlost', this.lost);

    this.ro = new ResizeObserver((es) => this.fit(es[es.length - 1]));
    try {
      this.ro.observe(canvas, { box: 'device-pixel-content-box' });
    } catch {
      this.ro.observe(canvas);
    }
    this.io = new IntersectionObserver((es) => {
      this.seen = es[es.length - 1].isIntersecting;
      this.wake();
    });
    this.io.observe(canvas);
    document.addEventListener('visibilitychange', this.wake);
    if (location.search.includes('debug')) (canvas as unknown as { logo: LogoRenderer }).logo = this;

    Promise.all([bake(), film ? bakePlates() : null])
      .then(([b, plates]) => this.upload(b, plates))
      .catch((e) => {
        console.warn('logo: the flat picture instead', e);
        this.lost();
      });
  }

  /** shows the stage at the time t (seconds), or runs again (null): for comparing pictures */
  freeze(t: number | null) {
    this.fixed = t;
    if (t === null) this.start = performance.now();
    this.wake();
  }

  /** the mouse, from -1 to 1 over the window: the stage turns a little towards it */
  look(x: number, y: number) {
    const now = performance.now();
    const [ty, tx] = this.turn(now);
    this.tilt = { y0: ty, x0: tx, y1: x * 7, x1: -y * 4, since: now };
    this.wake();
  }

  /**
   * Where the stage's middle is in the canvas (-1 … 1, y up) and how much of the canvas a px of the stage is
   * (x, y): for a canvas that is not the stage's own (the intro's covers the window).
   */
  aim(x: number, y: number, kx: number, ky: number) {
    this.view.set([x, y, kx, ky]);
    this.dirty = true;
    this.wake();
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.io.disconnect();
    this.ro.disconnect();
    document.removeEventListener('visibilitychange', this.wake);
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    // the textures go with the context: let the browser drop it now rather than when it collects
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private readonly lost = () => {
    if (this.gone) return;
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.fail();
  };

  /** the meshes go up at once, the textures a few at a time, so that no picture of the film waits for them */
  private upload(b: Baked, plates: Map<string, Cut> | null) {
    if (this.gone) return;
    const gl = this.gl;
    const items = stage(b);
    const pieces = plates ? flightStage(b) : [];
    // the parts of every cut-out that hold anything, as rectangles in pixels of the stage
    const meshes = new Map<string, [number, number]>();
    const verts: number[] = [];
    const runs = (key: string, cut: Cut) => {
      const at = verts.length / STRIDE;
      for (let i = 0; i < cut.runs.length; i += 4) {
        const [x0, y0, x1, y1] = cut.runs.slice(i, i + 4);
        const q = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]];
        for (const k of STRIP) verts.push(cut.x + q[k][0], cut.y + q[k][1], q[k][0] / cut.w, q[k][1] / cut.h, 1);
      }
      meshes.set(key, [at, verts.length / STRIDE - at]);
    };
    b.cuts.forEach((cut, key) => runs(key, cut));
    plates?.forEach((cut, key) => runs(key, cut));
    if (plates) {
      // the intro's comet: a rectangle about its middle, put on its arc by its matrix
      const at = verts.length / STRIDE;
      for (const k of STRIP) verts.push(CORNERS[k][0] * 150, CORNERS[k][1] * 46, CORNERS[k][2], CORNERS[k][3], 1);
      meshes.set(COMET_MESH, [at, STRIP.length]);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.stillBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    this.first = new Int32Array(items.length);
    this.count = new Int32Array(items.length);
    let moving = 0;
    items.forEach((it, i) => {
      if (it.mesh) [this.first[i], this.count[i]] = meshes.get(it.mesh)!;
      else {
        this.first[i] = moving;
        this.count[i] = STRIP.length;
        moving += STRIP.length;
      }
    });
    this.pFirst = new Int32Array(pieces.length);
    this.pCount = new Int32Array(pieces.length);
    pieces.forEach((p, i) => ([this.pFirst[i], this.pCount[i]] = meshes.get(p.mesh)!));
    this.data = new Float32Array(moving * STRIDE);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.movingBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);

    const keys = [...new Set([...items.map((it) => it.tex), ...pieces.map((p) => p.tex)])];
    const next = () => {
      if (this.gone) return;
      const t0 = performance.now();
      while (keys.length && performance.now() - t0 < 4) {
        const k = keys.shift()!;
        const t = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b.cuts.get(k)?.bmp ?? plates?.get(k)?.bmp ?? b.sprites.get(k)!);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this.tex.set(k, t);
      }
      const done = !this.parallel || this.linking.every((p) => gl.getProgramParameter(p, this.parallel!.COMPLETION_STATUS_KHR));
      if (keys.length || !done) {
        this.raf = requestAnimationFrame(next);
        return;
      }
      try {
        const [plain, cover, shine, flight] = this.linking.map((p) => linked(gl, p));
        [this.plain, this.cover, this.shine, this.flight] = [plain, cover, shine, flight ?? null];
      } catch (e) {
        console.warn('logo: the flat picture instead', e);
        this.lost();
        return;
      }
      this.items = items;
      this.alpha = new Float32Array(items.length);
      this.mvs = new Float32Array(items.length * MAT);
      this.pieces = pieces;
      this.pmvs = new Float32Array(pieces.length * MAT);
      this.looks = new Float32Array(pieces.length * LOOK);
      this.keys = new Float64Array(pieces.length);
      this.ready = true;
      this.wake();
    };
    next();
  }

  private fit(e: ResizeObserverEntry) {
    const k = window.devicePixelRatio || 1;
    const px = e.devicePixelContentBoxSize?.[0];
    // (sharper than twice the pixels of the page is not seen, and costs)
    const w = Math.max(1, Math.round(px ? px.inlineSize * Math.min(1, 2 / k) : e.contentRect.width * Math.min(k, 2)));
    const h = Math.max(1, Math.round(px ? px.blockSize * Math.min(1, 2 / k) : e.contentRect.height * Math.min(k, 2)));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.dirty = true;
    this.wake();
  }

  private readonly wake = () => {
    if (this.gone || !this.ready) return;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (document.hidden || !this.seen) return;
    this.raf = requestAnimationFrame(this.frame);
  };

  /** the angles of the mouse's turn at the time now (degrees: about y, about x) */
  private turn(now: number): [number, number] {
    const p = TILT(Math.min(1, (now - this.tilt.since) / 500));
    return [this.tilt.y0 + (this.tilt.y1 - this.tilt.y0) * p, this.tilt.x0 + (this.tilt.x1 - this.tilt.x0) * p];
  }

  private readonly frame = (now: number) => {
    this.raf = 0;
    if (this.gone || document.hidden || !this.seen) return;
    const ft = this.film ? this.film() : null;
    const flying = ft !== null && ft < F.logo;
    const turning = now - this.tilt.since < 520;
    if (flying) {
      this.lived = false;
      // (a film that waits for the network, or stands still, is not drawn again and again)
      if (ft !== this.drawn || turning || this.dirty) this.drawFlight(ft, now);
      this.drawn = ft;
    } else {
      if (ft !== null && !this.lived) {
        this.lived = true;
        this.start = now - (ft - F.logo) * 1000;
      }
      this.draw(this.fixed ?? (now - this.start) / 1000, now);
      this.drawn = NaN;
    }
    this.dirty = false;
    if (this.canvas.style.opacity !== '1') this.canvas.style.opacity = '1';
    // fixed, it only moves while the mouse turns it; flying, it keeps to the film's clock
    if (flying || this.fixed === null || turning) this.raf = requestAnimationFrame(this.frame);
  };

  /** a new picture: all of the canvas, cleared */
  private clear() {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  /** the matrix of something of the stage: the turn and scale `l` (by rows) and the move t, then the stage's own */
  private toEye(l: Float64Array, tx: number, ty: number, tz: number, out: Float32Array, at: number) {
    const c = this.cam;
    const x = tx + this.move[0];
    const y = ty + this.move[1];
    const z = tz + this.move[2];
    for (let i = 0; i < 3; i++) {
      const [c0, c1, c2] = [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]];
      out[at + i] = c0 * l[0] + c1 * l[3] + c2 * l[6];
      out[at + 4 + i] = c0 * l[1] + c1 * l[4] + c2 * l[7];
      out[at + 8 + i] = c0 * l[2] + c1 * l[5] + c2 * l[8];
      out[at + 12 + i] = c0 * x + c1 * y + c2 * z;
    }
    out[at + 3] = out[at + 7] = out[at + 11] = 0;
    out[at + 15] = 1;
  }

  /** a plane of the stage at the depth z, scaled by s about the stage's middle and moved along x by dx */
  private plane(z: number, s: number, dx: number, out: Float32Array, at: number) {
    LIN.fill(0);
    LIN[0] = LIN[4] = s;
    LIN[8] = 1;
    this.toEye(LIN, s * (dx - CX), -s * CY, z, out, at);
  }

  /** a piece of the intro, posed: lifted off its plane, turned about its middle, put in its place, scaled about the stage's middle, moved */
  private posed(p: Pose, out: Float32Array, at: number) {
    const r = p.r;
    const s = p.s;
    const l = LIN;
    for (let i = 0; i < 6; i++) l[i] = s * r[i];
    l[6] = r[6];
    l[7] = r[7];
    l[8] = r[8];
    const tx = p.z0 * l[2] - (l[0] * p.px + l[1] * p.py) + s * (p.qx - CX) + p.dx;
    const ty = p.z0 * l[5] - (l[3] * p.px + l[4] * p.py) + s * (p.qy - CY) + p.dy;
    const tz = p.z0 * l[8] - (l[6] * p.px + l[7] * p.py) + p.dz;
    this.toEye(l, tx, ty, tz, out, at);
  }

  private draw(t: number, now: number) {
    const gl = this.gl;
    // the stage: its sway (with a little lift), then the mouse: as rotateY() and rotateX() of CSS
    const f = cycle(t, SWAY_SECS)!;
    const [ty, tx] = this.turn(now);
    cameraTurn(this.cam, ty, tx, keyed(f, SWAY_Y, EASE_IN_OUT), keyed(f, SWAY_X, EASE_IN_OUT));
    this.move[0] = this.move[2] = 0;
    this.move[1] = keyed(f, SWAY_LIFT, EASE_IN_OUT);
    const band = -145 + keyed(cycle(t, 7.2, 1.4) ?? 0, SHINE_GO, SHINE);

    const c = this.corner;
    const d = this.data;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      let a = it.seen(t);
      // a light on its way to its letter, or past it (half its band and the slant of a letter's height)
      if (it.shine && (band + 300 < it.shine.from || band - 300 > it.shine.to)) a = 0;
      this.alpha[i] = a;
      if (a <= 0.002 && !it.cover) continue;
      this.plane(it.z, it.s, it.shift ? it.shift(t) : 0, this.mvs, i * MAT);
      if (a <= 0.002 || !it.corners) continue;
      it.corners(t, c);
      let o = this.first[i] * STRIDE;
      for (const k of STRIP) for (let j = 0; j < STRIDE; j++) d[o++] = c[k * 5 + j];
    }

    this.clear();
    for (const p of [this.plain, this.cover, this.shine]) {
      gl.useProgram(p.p);
      gl.uniform4fv(p.uView, this.view);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.movingBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d);

    // the letters into the depth where they are opaque: what they cover is not drawn at all
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    gl.colorMask(false, false, false, false);
    gl.useProgram(this.cover.p);
    gl.bindVertexArray(this.still);
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      if (!it.cover) continue;
      gl.uniformMatrix4fv(this.cover.uMV, false, this.mvs, i * MAT, MAT);
      gl.bindTexture(gl.TEXTURE_2D, this.tex.get(it.tex)!);
      gl.drawArrays(gl.TRIANGLES, this.first[i], this.count[i]);
    }

    // then everything, the deeper first
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    let used: Program | null = null;
    let vao: WebGLVertexArrayObject | null = this.still;
    for (let i = 0; i < this.items.length; i++) {
      const a = this.alpha[i];
      if (a <= 0.002) continue;
      const it = this.items[i];
      const p = it.shine ? this.shine : this.plain;
      if (p !== used) gl.useProgram((used = p).p);
      const v = it.corners ? this.moving : this.still;
      if (v !== vao) gl.bindVertexArray((vao = v));
      gl.uniformMatrix4fv(p.uMV, false, this.mvs, i * MAT, MAT);
      if (it.shine) {
        const [x, y, w, h] = it.shine.box;
        gl.uniform4f(p.uBox, x, y, w, h);
        gl.uniform1f(p.uBand, band);
      } else gl.uniform1f(p.uAlpha, a);
      gl.bindTexture(gl.TEXTURE_2D, this.tex.get(it.tex)!);
      gl.drawArrays(gl.TRIANGLES, this.first[i], this.count[i]);
    }
    gl.bindVertexArray(null);
  }

  /** the intro's pieces that show, in the order they are drawn: the deeper first, in the order of the page within a depth */
  private readonly byDepth = (a: number, b: number) => this.keys[a] - this.keys[b] || a - b;

  /** the logo of the intro flying together at the film's time t */
  private drawFlight(t: number, now: number) {
    if (!this.warmed) this.warm(now);
    // until a moment before it sets off, nothing shows
    if (t < F.build - 0.2) {
      if (!this.blank) this.clear();
      this.blank = true;
      return;
    }
    this.blank = false;
    // the camera comes round to the pose the living logo starts in (its sway at 0 %)
    const c = smoothstep(ramp(t, F.build, F.logo - F.build));
    const [ty, tx] = this.turn(now);
    cameraTurn(this.cam, ty, tx, -30 + 21 * c, 16 - 12.8 * c);
    shake(t, this.move);
    this.move[2] = -380 * (1 - c);
    const p = this.pose;
    this.order.length = 0;
    for (let i = 0; i < this.pieces.length; i++) {
      rest(p);
      this.pieces[i].pose(t, p);
      if (p.alpha <= 0.002) continue;
      this.posed(p, this.pmvs, i * MAT);
      this.keys[i] = p.z0 * p.r[8] + p.dz;
      this.looks.set([p.alpha, p.bright, p.clip0, p.clip1], i * LOOK);
      this.order.push(i);
    }
    this.order.sort(this.byDepth);
    this.paint();
  }

  /** the pieces of the order, as their matrices and looks have them */
  private paint() {
    const gl = this.gl;
    const flight = this.flight!;
    this.clear();
    for (const p of [this.cover, flight]) {
      gl.useProgram(p.p);
      gl.uniform4fv(p.uView, this.view);
    }
    gl.bindVertexArray(this.still);
    // the letters that have landed into the depth first, as the living logo has them
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.disable(gl.BLEND);
    gl.colorMask(false, false, false, false);
    gl.useProgram(this.cover.p);
    for (const i of this.order) {
      if (!this.pieces[i].cover) continue;
      gl.uniformMatrix4fv(this.cover.uMV, false, this.pmvs, i * MAT, MAT);
      gl.bindTexture(gl.TEXTURE_2D, this.tex.get(this.pieces[i].tex)!);
      gl.drawArrays(gl.TRIANGLES, this.pFirst[i], this.pCount[i]);
    }
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.BLEND);
    gl.useProgram(flight.p);
    for (const i of this.order) {
      const l = i * LOOK;
      gl.uniformMatrix4fv(flight.uMV, false, this.pmvs, i * MAT, MAT);
      gl.uniform1f(flight.uAlpha, this.looks[l]);
      gl.uniform1f(flight.uBright, this.looks[l + 1]);
      gl.uniform2f(flight.uClip, this.looks[l + 2], this.looks[l + 3]);
      gl.bindTexture(gl.TEXTURE_2D, this.tex.get(this.pieces[i].tex)!);
      gl.drawArrays(gl.TRIANGLES, this.pFirst[i], this.pCount[i]);
    }
    gl.bindVertexArray(null);
  }

  /**
   * Everything drawn once, into one pixel of the canvas, and cleared: the driver finishes the programs and the
   * textures on their first use, and that is a picture of the film long before the logo shows.
   */
  private warm(now: number) {
    const gl = this.gl;
    this.warmed = true;
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, 0, 1, 1);
    this.draw(0, now);
    const p = this.pose;
    this.order.length = 0;
    for (let i = 0; i < this.pieces.length; i++) {
      rest(p);
      p.s = depthScale(this.pieces[i].z);
      p.dz = this.pieces[i].z;
      this.posed(p, this.pmvs, i * MAT);
      this.looks.set([1, 1, p.clip0, p.clip1], i * LOOK);
      this.order.push(i);
    }
    this.paint();
    gl.disable(gl.SCISSOR_TEST);
    this.clear();
    this.blank = true;
  }
}
