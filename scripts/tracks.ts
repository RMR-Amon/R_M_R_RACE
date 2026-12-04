/**
 * Track tool (development only):
 *   npx tsx scripts/tracks.ts [outDir] [--find]
 * Builds every race map, prints its length / tightest corner / closest pass between two parts of
 * the loop, and draws an overview PNG per map (road, apex curbs, launch ramps, shortcuts, the jump).
 * With --find it also searches each map for shortcuts and prints the [leave, rejoin] pairs that go
 * into the map data (src/data/maps.ts → `shortcuts`).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { RACE_MAPS, type MapDef } from '../src/data/maps';
import { CURB_W, Track } from '../src/game/track';

const out = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'track-shots';
const find = process.argv.includes('--find');
fs.mkdirSync(out, { recursive: true });

// ------------------------------------------------------------------ tiny PNG canvas
class Canvas {
  readonly px: Uint8Array;
  constructor(
    readonly w: number,
    readonly h: number,
    bg: [number, number, number],
  ) {
    this.px = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) this.px.set(bg, i * 3);
  }
  dot(x: number, y: number, r: number, c: [number, number, number]) {
    const x0 = Math.max(0, Math.floor(x - r));
    const x1 = Math.min(this.w - 1, Math.ceil(x + r));
    const y0 = Math.max(0, Math.floor(y - r));
    const y1 = Math.min(this.h - 1, Math.ceil(y + r));
    for (let yy = y0; yy <= y1; yy++) for (let xx = x0; xx <= x1; xx++) if ((xx - x) ** 2 + (yy - y) ** 2 <= r * r) this.px.set(c, (yy * this.w + xx) * 3);
  }
  line(ax: number, ay: number, bx: number, by: number, r: number, c: [number, number, number]) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / Math.max(0.5, r * 0.5)));
    for (let i = 0; i <= n; i++) this.dot(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n, r, c);
  }
  png() {
    const raw = Buffer.alloc((this.w * 3 + 1) * this.h);
    for (let y = 0; y < this.h; y++) {
      raw[y * (this.w * 3 + 1)] = 0;
      Buffer.from(this.px.buffer, y * this.w * 3, this.w * 3).copy(raw, y * (this.w * 3 + 1) + 1);
    }
    const crcTable = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const crc = (b: Buffer) => {
      let c = 0xffffffff;
      for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const td = Buffer.concat([Buffer.from(type), data]);
      const c = Buffer.alloc(4);
      c.writeUInt32BE(crc(td));
      return Buffer.concat([len, td, c]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.w, 0);
    ihdr.writeUInt32BE(this.h, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }
}

// ------------------------------------------------------------------ analysis
function analyse(map: MapDef, tr: Track) {
  let minR = Infinity;
  for (const s of tr.samples) if (Math.abs(s.curv) > 1e-6) minR = Math.min(minR, 1 / Math.abs(s.curv));
  // closest approach of two parts of the loop that are far apart along the road
  let closest = Infinity;
  const n = tr.samples.length;
  for (let i = 0; i < n; i += 2) {
    for (let j = i + 2; j < n; j += 2) {
      const along = Math.min(j - i, n - (j - i)) * 2;
      if (along < 160) continue;
      const a = tr.samples[i];
      const b = tr.samples[j];
      closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
    }
  }
  return { id: map.id, length: Math.round(tr.length), minRadius: Math.round(minR), closest: Math.round(closest) };
}

function draw(map: MapDef, tr: Track) {
  const W = 900;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of tr.samples) {
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minZ = Math.min(minZ, s.z);
    maxZ = Math.max(maxZ, s.z);
  }
  const pad = 60;
  const scale = (W - 2 * pad) / Math.max(maxX - minX, maxZ - minZ);
  const H = Math.round((maxZ - minZ) * scale + 2 * pad);
  const cv = new Canvas(W, H, [24, 28, 36]);
  const X = (x: number) => pad + (x - minX) * scale;
  const Y = (z: number) => pad + (z - minZ) * scale;
  const hw = tr.halfWidth;
  // walls (outer), curbs, road
  for (const s of tr.samples) {
    for (const side of [-1, 1]) {
      const lat = side * (hw + CURB_W + tr.extraAt(Math.round(s.d / 2) % tr.samples.length, side));
      cv.dot(X(s.x + s.nx * lat), Y(s.z + s.nz * lat), 1.6, side < 0 ? [250, 204, 21] : [56, 189, 248]);
    }
    cv.dot(X(s.x), Y(s.z), hw * scale, [70, 74, 86]);
  }
  for (const sc of tr.shortcuts) {
    for (const p of sc.pts) cv.dot(X(p.x), Y(p.z), sc.halfWidth * scale, [34, 160, 90]);
    const g = sc.gate;
    cv.line(X(g.x - g.tz * 8), Y(g.z + g.tx * 8), X(g.x + g.tz * 8), Y(g.z - g.tx * 8), 2.5, [255, 80, 80]);
  }
  for (const s of tr.samples) cv.dot(X(s.x), Y(s.z), 0.8, [200, 200, 210]);
  for (const k of tr.kickers) {
    for (let t = 0; t <= k.len; t += 1) {
      const p = tr.pointAt(k.d + t, k.lat);
      cv.dot(X(p.x), Y(p.z), (k.width / 2) * scale * 0.6, [249, 115, 22]);
    }
  }
  if (tr.gap) {
    for (let d = tr.gap.gapStart; d < tr.gap.gapEnd; d += 2) {
      const p = tr.pointAt(d, 0);
      cv.dot(X(p.x), Y(p.z), hw * scale, [10, 10, 14]);
    }
  }
  const s0 = tr.samples[0];
  cv.dot(X(s0.x), Y(s0.z), 6, [255, 255, 255]);
  const s1 = tr.samples[20];
  cv.dot(X(s1.x), Y(s1.z), 4, [255, 0, 255]);
  fs.writeFileSync(path.join(out, `${map.id}.png`), cv.png());
}

for (const map of RACE_MAPS) {
  const t0 = performance.now();
  const tr = new Track(find ? { ...map, shortcuts: [] } : map);
  const ms = performance.now() - t0;
  const info = analyse(map, tr);
  let hints: [number, number][] = [];
  if (find) {
    hints = tr.findShortcuts(2);
    // rebuild with them so the picture shows them
    const with2 = new Track({ ...map, shortcuts: hints });
    draw(map, with2);
    console.log(
      JSON.stringify({ ...info, build: Math.round(ms) }),
      'shortcuts:',
      JSON.stringify(hints),
      with2.shortcuts.map((s) => `saves ${Math.round(s.saves)}m`).join(', '),
    );
  } else {
    draw(map, tr);
    console.log(
      JSON.stringify({ ...info, build: Math.round(ms) }),
      `shortcuts: ${tr.shortcuts.length} (${tr.shortcuts.map((s) => Math.round(s.saves) + 'm').join(', ')}), ramps: ${tr.kickers.length}, apex: ${Math.round(Math.max(...tr.extraL, ...tr.extraR) * 10) / 10}m`,
    );
  }
}
