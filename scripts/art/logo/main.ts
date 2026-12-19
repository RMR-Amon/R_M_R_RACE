/**
 * The page of scripts/art/logo.ts: cuts the logo into layers, hands them over as WebP files and says
 * where everything lies (in pixels of the view, 1640 × 712).
 */
import sourceUrl from './source.png';
import { VIEW, bloom, layers, picture, type Layer } from './cut';
import { ARCS, OUTLINES, PLATES, STREAKS, TILES, type Pt } from './shapes';

const QUALITY: Record<string, number> = { r1: 0.9, m: 0.9, r2: 0.9, bloom: 0.8 };

type Box = [number, number, number, number];
export interface LogoMap {
  view: [number, number];
  /** the layers, from the back to the front */
  layers: Record<string, Box>;
  /** the outlines of the letters */
  letters: Record<string, Pt[][]>;
  /** the plates the letters are put together from (the intro brings them one by one) */
  plates: { id: string; letter: string; points: Pt[] }[];
  /** the squares of the flags, the lines of light and the way the light takes along the arcs */
  tiles: { flag: string; points: Pt[] }[];
  streaks: { id: string; from: number; points: Pt[] }[];
  arcs: Pt[][];
}

declare global {
  interface Window {
    logoReady: boolean;
    logo: () => Promise<{ files: { name: string; data: string }[]; map: LogoMap }>;
    logoIcons: () => Promise<{ name: string; data: string }[]>;
    logoLayers: () => Promise<Layer[]>;
  }
}

const webp = (c: HTMLCanvasElement, q: number) =>
  new Promise<string>((done) =>
    c.toBlob(
      (b) => {
        const r = new FileReader();
        r.onload = () => done((r.result as string).split(',')[1]);
        r.readAsDataURL(b!);
      },
      'image/webp',
      q,
    ),
  );

window.logoLayers = async () => {
  const all = layers(await picture(sourceUrl));
  return [bloom(all), ...all];
};

const at = ([x, y]: Pt): Pt => [Math.round((x - VIEW.x) * 10) / 10, Math.round((y - VIEW.y) * 10) / 10];

/** all layers in one picture: where the logo stands small and still, and for the icons */
function whole(all: Layer[], w: number) {
  const k = w / VIEW.w;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = Math.round(VIEW.h * k);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  for (const l of all) g.drawImage(l.canvas, (l.box.x - VIEW.x) * k, (l.box.y - VIEW.y) * k, l.box.w * k, l.box.h * k);
  return c;
}

window.logo = async () => {
  const all = await window.logoLayers();
  const files: { name: string; data: string }[] = [];
  const map: LogoMap = {
    view: [VIEW.w, VIEW.h],
    layers: {},
    letters: Object.fromEntries(Object.entries(OUTLINES).map(([id, polys]) => [id, polys.map((p) => p.map(at))])),
    plates: PLATES.map((p) => ({ id: p.id, letter: p.letter, points: p.points.map(at) })),
    tiles: TILES.map((t) => ({ flag: t.flag, points: t.points.map(at) })),
    streaks: STREAKS.map((s) => ({ id: s.id, from: s.from, points: s.area.map(at) })),
    arcs: ARCS.map((a) => a.spine.map(at)),
  };
  for (const l of all) {
    files.push({ name: `${l.id}.webp`, data: await webp(l.canvas, QUALITY[l.id] ?? 0.86) });
    map.layers[l.id] = [l.box.x - VIEW.x, l.box.y - VIEW.y, l.box.w, l.box.h];
  }
  files.push({ name: 'logo.webp', data: await webp(whole(all, 900), 0.86) });
  return { files, map };
};

// ------------------------------------------------------------------------------------------- icons

/**
 * The logo on the night of the menus, as an icon of `size` pixels. `logo`: its width as a part of the icon.
 * `round`: a tile with round corners and a thin rim (the desktop app, the tab of the browser); without it
 * the picture fills the square. `letter`: only the first R, as large as it goes, on the red of the buttons
 * (a few pixels in the tab of a browser: three letters would melt into a line there).
 */
function icon(all: Layer[], size: number, o: { logo: number; round?: boolean; letter?: boolean }) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  const r = o.round ? size * 0.2 : 0;
  const inset = o.round ? size * 0.03 : 0;
  const tile = () => {
    g.beginPath();
    g.roundRect(inset, inset, size - 2 * inset, size - 2 * inset, r);
  };
  tile();
  g.save();
  g.clip();
  if (o.letter) {
    const hot = g.createLinearGradient(0, 0, size, size);
    hot.addColorStop(0, '#fb923c');
    hot.addColorStop(1, '#e11d48');
    g.fillStyle = hot;
    g.fillRect(0, 0, size, size);
  } else {
    const sky = g.createRadialGradient(size * 0.5, size * 0.3, 0, size * 0.5, size * 0.3, size * 0.85);
    sky.addColorStop(0, '#4c1d95');
    sky.addColorStop(0.5, '#1a0b3d');
    sky.addColorStop(1, '#0b0820');
    g.fillStyle = sky;
    g.fillRect(0, 0, size, size);
    // a red glow where the logo stands
    const glow = g.createRadialGradient(size * 0.5, size * 0.52, 0, size * 0.5, size * 0.52, size * 0.5);
    glow.addColorStop(0, 'rgba(244, 63, 94, 0.28)');
    glow.addColorStop(1, 'rgba(244, 63, 94, 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, size, size);
  }
  const w = Math.round(size * o.logo);
  const logo = o.letter ? first(all, w) : whole(all, w);
  g.drawImage(logo, (size - logo.width) / 2, (size - logo.height) / 2);
  g.restore();
  if (o.round) {
    tile();
    g.lineWidth = Math.max(1, size * 0.012);
    g.strokeStyle = 'rgba(196, 181, 253, 0.45)';
    g.stroke();
  }
  return c.toDataURL('image/png').split(',')[1];
}

/** the first letter alone, its larger side `w` pixels, with a dark rim that keeps it apart from the red */
function first(all: Layer[], w: number) {
  const l = all.find((x) => x.id === 'r1')!;
  const k = w / Math.max(l.box.w, l.box.h);
  const c = document.createElement('canvas');
  c.width = Math.round(l.box.w * k);
  c.height = Math.round(l.box.h * k);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.shadowColor = 'rgba(20, 6, 40, 0.85)';
  g.shadowBlur = Math.max(1, w * 0.05);
  g.drawImage(l.canvas, 0, 0, c.width, c.height);
  g.shadowColor = 'transparent';
  g.drawImage(l.canvas, 0, 0, c.width, c.height);
  return c;
}

window.logoIcons = async () => {
  const all = await window.logoLayers();
  return [
    // the site (public/icons), as an app: the whole logo, large
    { name: 'icons/icon-512.png', data: icon(all, 512, { logo: 0.94 }) },
    { name: 'icons/icon-192.png', data: icon(all, 192, { logo: 0.94 }) },
    // Android cuts a circle or a drop out of this one: the logo keeps within the middle 80 %
    { name: 'icons/icon-maskable-512.png', data: icon(all, 512, { logo: 0.74 }) },
    // (an iPhone rounds the corners itself)
    { name: 'icons/icon-180.png', data: icon(all, 180, { logo: 0.92 }) },
    // the tab of the browser: a few pixels, so the letters alone
    { name: 'icons/favicon.png', data: icon(all, 64, { logo: 0.9, round: true, letter: true }) },
    // the desktop app (electron-builder makes its .ico from it)
    { name: 'desktop/icon.png', data: icon(all, 512, { logo: 0.92, round: true }) },
  ];
};

window.logoReady = true;
