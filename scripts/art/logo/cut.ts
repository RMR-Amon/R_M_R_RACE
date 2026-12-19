/**
 * Cuts the picture of the logo into layers that lie on top of each other exactly as in the picture, but
 * can move by themselves. The letters keep a black body behind their edges; everything that only glows
 * (the arcs, the lines, the neon around the letters) becomes as transparent as it is dark, so it shines
 * over any background and not only over black.
 */
import { ARCS, INNER, MARKS, OUTLINES, PIC, PLATES, SPELLING, STREAKS, TILES, VIEW, type LetterId, type Pt } from './shapes';

const { w: W, h: H } = PIC;
const N = W * H;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Layer {
  id: string;
  box: Box;
  canvas: HTMLCanvasElement;
}

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

/** how much of every pixel polygons cover (0 … 1), grown by `grow` pixels and softened by `soft` */
export function cover(polys: readonly (readonly Pt[])[], grow = 0, soft = 0): Float32Array {
  const c = canvas(W, H);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  if (soft) g.filter = `blur(${soft}px)`;
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineJoin = 'miter';
  g.miterLimit = 2.2;
  g.lineWidth = grow * 2;
  // drawn in one go, or the softened edges of neighbours would leave a seam
  const path = new Path2D();
  for (const p of polys) {
    p.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    path.closePath();
  }
  if (grow && soft) {
    const solid = canvas(W, H);
    const s = solid.getContext('2d')!;
    s.fillStyle = s.strokeStyle = '#fff';
    s.lineJoin = 'miter';
    s.miterLimit = 2.2;
    s.lineWidth = grow * 2;
    s.fill(path);
    s.stroke(path);
    g.drawImage(solid, 0, 0);
  } else {
    g.fill(path);
    if (grow) g.stroke(path);
  }
  const d = g.getImageData(0, 0, W, H).data;
  const out = new Float32Array(N);
  for (let i = 0; i < N; i++) out[i] = d[i * 4 + 3] / 255;
  return out;
}

/** distance (px, up to `max`) of every pixel from a mask: two passes are exact enough here */
function distance(mask: Float32Array, max: number): Float32Array {
  const d = new Float32Array(N).fill(max);
  for (let i = 0; i < N; i++) if (mask[i] > 0.5) d[i] = 0;
  const S = Math.SQRT2;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let v = d[i];
      if (x) v = Math.min(v, d[i - 1] + 1);
      if (y) v = Math.min(v, d[i - W] + 1);
      if (x && y) v = Math.min(v, d[i - W - 1] + S);
      if (y && x < W - 1) v = Math.min(v, d[i - W + 1] + S);
      d[i] = v;
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let v = d[i];
      if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < H - 1) v = Math.min(v, d[i + W] + 1);
      if (x < W - 1 && y < H - 1) v = Math.min(v, d[i + W + 1] + S);
      if (y < H - 1 && x) v = Math.min(v, d[i + W - 1] + S);
      d[i] = v;
    }
  return d;
}

/** the picture with its spelling mistake corrected (0 … 1 per channel) */
export async function picture(url: string): Promise<Float32Array> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = canvas(W, H);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, W, H).data;
  const pic = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) pic[i * 3 + k] = d[i * 4 + k] / 255;
  // the letters of the right word, without the dark around them
  const [fx, fy, fw, fh] = SPELLING.from;
  const word = new Float32Array(fw * fh * 3);
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) for (let k = 0; k < 3; k++) word[(y * fw + x) * 3 + k] = pic[((fy + y) * W + fx + x) * 3 + k];
  const [cx, cy, cw, ch] = SPELLING.clear;
  heal(pic, cover([[[cx, cy], [cx + cw, cy], [cx + cw, cy + ch], [cx, cy + ch]]]));
  const dx = Math.round(SPELLING.to[0] - fx);
  const dy = Math.round(SPELLING.to[1] - fy);
  for (let y = 0; y < fh; y++)
    for (let x = 0; x < fw; x++) {
      const j = (y * fw + x) * 3;
      const v = Math.max(word[j], word[j + 1], word[j + 2]);
      const a = Math.max(0, Math.min(1, (v - 0.22) / 0.5));
      const i = ((fy + y + dy) * W + fx + x + dx) * 3;
      for (let k = 0; k < 3; k++) pic[i + k] = pic[i + k] * (1 - a) + word[j + k] * a;
    }
  return pic;
}

/** paints over what a mask covers with what surrounds it */
export function heal(pic: Float32Array, mask: Float32Array) {
  const at: number[] = [];
  let x0 = W, x1 = 0, y0 = H, y1 = 0;
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++)
      if (mask[y * W + x] > 0.02) {
        at.push(y * W + x);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
  // first guess: straight lines between the two edges of every row, then smoothed until it settles
  for (const i of at) {
    const y = Math.floor(i / W);
    let l = i; while (mask[l] > 0.02 && l > y * W) l--;
    let r = i; while (mask[r] > 0.02 && r < y * W + W - 1) r++;
    const u = (i - l) / Math.max(1, r - l);
    for (let k = 0; k < 3; k++) pic[i * 3 + k] = pic[l * 3 + k] * (1 - u) + pic[r * 3 + k] * u;
  }
  for (let n = 0; n < 500; n++)
    for (const i of at)
      for (let k = 0; k < 3; k++) pic[i * 3 + k] = (pic[(i - 1) * 3 + k] + pic[(i + 1) * 3 + k] + pic[(i - W) * 3 + k] + pic[(i + W) * 3 + k]) / 4;
  // the grain of the place next to it, so the patch does not look smooth
  const dy = y1 - y0 + 4;
  const from = y0 - dy > 0 ? -dy : dy;
  for (const i of at) {
    const j = i + from * W;
    if (j < W || j > N - W) continue;
    for (let k = 0; k < 3; k++) {
      const soft = (pic[(j - 1) * 3 + k] + pic[(j + 1) * 3 + k] + pic[(j - W) * 3 + k] + pic[(j + W) * 3 + k]) / 4;
      pic[i * 3 + k] = Math.max(0, pic[i * 3 + k] + (pic[j * 3 + k] - soft) * 0.5);
    }
  }
}

/** how much light a pixel gives: the noise of the picture's background gives none, nor (with `bands`) its broad grey shadows */
function light(pic: Float32Array, i: number, bands = false): number {
  const r = pic[i * 3];
  const g = pic[i * 3 + 1];
  const b = pic[i * 3 + 2];
  const top = Math.max(r, g, b);
  const sat = top > 0 ? (top - Math.min(r, g, b)) / top : 0;
  const grey = bands ? Math.max(0, Math.min(1, (0.45 - sat) / 0.2)) : 0;
  const floor = 0.045 + grey * 0.17;
  return Math.max(0, top - floor) / (1 - floor);
}

/** a layer from the light (and the solid part) of the pixels it owns, cut to its size; towards the edge of the view it fades out over `fade` pixels */
function layer(id: string, pic: Float32Array, fade: number, alpha: (i: number, x: number, y: number) => number): Layer {
  const full = new ImageData(W, H);
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  const vx1 = VIEW.x + VIEW.w;
  const vy1 = VIEW.y + VIEW.h;
  for (let y = VIEW.y; y < vy1; y++)
    for (let x = VIEW.x; x < vx1; x++) {
      const i = y * W + x;
      const edge = Math.min(1, (x - VIEW.x) / fade, (vx1 - 1 - x) / fade, (vy1 - 1 - y) / 8);
      const a = alpha(i, x, y) * Math.max(0, edge);
      if (a < 0.008) continue;
      for (let k = 0; k < 3; k++) full.data[i * 4 + k] = Math.round(Math.min(1, pic[i * 3 + k] / Math.max(a, 1e-4)) * 255);
      full.data[i * 4 + 3] = Math.round(a * 255);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  const box = { x: x0 - 2, y: y0 - 2, w: x1 - x0 + 5, h: y1 - y0 + 5 };
  const c = canvas(box.w, box.h);
  c.getContext('2d')!.putImageData(full, -box.x, -box.y);
  return { id, box, canvas: c };
}

/** black body around the plates of a letter (px) */
const BODY = 11;

/** all layers, from the back to the front */
export function layers(pic: Float32Array): Layer[] {
  const ids: LetterId[] = ['r1', 'm', 'r2'];
  const dist = ids.map((l) => distance(cover(OUTLINES[l]), 400));
  const arcs = ARCS.map((a) => cover([a.area]));
  const streaks = cover(STREAKS.map((s) => s.area));
  const flags = (['a', 'b'] as const).map((f) => cover(TILES.filter((t) => t.flag === f).map((t) => t.points), 2.5));
  const tails = cover(STREAKS.filter((s) => s.id.startsWith('flag')).map((s) => s.area));
  const marks = MARKS.map(({ box: [x, y, w, h] }) => cover([[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]]));
  // everything belongs to one layer: the marks first, then the flags, the arcs, the lines, and what is left to the nearest letter
  const taken = (i: number, upTo: number) => {
    if (marks.some((m) => m[i] > 0.5)) return true;
    if (upTo > 0 && flags.some((f) => f[i] > 0.5)) return true;
    if (upTo > 1 && (arcs[0][i] > 0.5 || arcs[1][i] > 0.5)) return true;
    return upTo > 2 && streaks[i] > 0.5;
  };
  const out: Layer[] = [];
  out.push(layer('streaks', pic, 70, (i) => (streaks[i] > 0.5 && tails[i] <= 0.5 && !taken(i, 2) ? light(pic, i, true) : 0)));
  ARCS.forEach((a, n) => out.push(layer(`arc-${a.id}`, pic, 12, (i) => (arcs[n][i] > 0.5 && !taken(i, 1) ? light(pic, i) : 0))));
  (['a', 'b'] as const).forEach((f, n) => {
    const solid = cover(TILES.filter((t) => t.flag === f).map((t) => t.points), 0.6);
    const side = n ? (y: number) => y > 400 : (y: number) => y < 400;
    out.push(layer(`flag-${f}`, pic, 12, (i, _x, y) => (taken(i, 0) ? 0 : flags[n][i] > 0.5 ? Math.max(solid[i], light(pic, i)) : tails[i] > 0.5 && side(y) ? light(pic, i) : 0)));
  });
  for (const l of ['r1', 'r2', 'm'] as const) {
    const n = ids.indexOf(l);
    const body = cover(OUTLINES[l], BODY, 1.6);
    out.push(
      layer(l, pic, 12, (i) => {
        const nearest = dist[n][i] <= Math.min(dist[0][i], dist[1][i], dist[2][i]) + 1e-3;
        // the arcs end behind the letters: their light does not belong to the body
        const glow = nearest && dist[n][i] < 150 && !taken(i, 3) ? light(pic, i, true) : 0;
        return Math.max(glow, nearest || dist[n][i] < 3 ? body[i] : 0);
      }),
    );
  }
  MARKS.forEach((m, n) => out.push(layer(m.id, pic, 12, (i) => (marks[n][i] > 0.5 ? light(pic, i) : 0))));
  return out;
}

/** the red bloom around the letters by itself, small and soft: it breathes */
export function bloom(all: Layer[]): Layer {
  const k = 4;
  const c = canvas(Math.round(VIEW.w / k), Math.round(VIEW.h / k));
  const g = c.getContext('2d')!;
  g.filter = 'blur(9px) saturate(1.6) brightness(1.5)';
  g.globalCompositeOperation = 'lighter';
  for (const l of all) if (['arc-top', 'arc-bottom', 'r1', 'm', 'r2'].includes(l.id)) g.drawImage(l.canvas, (l.box.x - VIEW.x) / k, (l.box.y - VIEW.y) / k, l.box.w / k, l.box.h / k);
  // only red light, as transparent as it is dark
  const d = g.getImageData(0, 0, c.width, c.height);
  for (let i = 0; i < d.data.length; i += 4) {
    const a = d.data[i + 3] / 255;
    const red = Math.max(0, d.data[i] - (d.data[i + 1] + d.data[i + 2]) * 0.5) * a;
    const x = (i / 4) % c.width;
    const y = Math.floor(i / 4 / c.width);
    const edge = Math.min(1, x / 24, (c.width - 1 - x) / 24, y / 14, (c.height - 1 - y) / 14);
    d.data[i] = 255;
    d.data[i + 1] = 24;
    d.data[i + 2] = 22;
    d.data[i + 3] = Math.round(red * 0.8 * edge);
  }
  g.putImageData(d, 0, 0);
  return { id: 'bloom', box: { ...VIEW }, canvas: c };
}

export { ARCS, INNER, OUTLINES, PLATES, TILES, VIEW };
