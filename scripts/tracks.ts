/**
 * Track tool (development only):
 *   npx tsx scripts/tracks.ts [outDir] [--find]
 * Builds every race map, prints its length / tightest corner / closest pass between two parts of
 * the loop, and draws an overview PNG per map (road, apex curbs, launch ramps, shortcuts, the jump).
 * With --find it also looks for the jump over the river, a bridge with a good course of the river,
 * tunnels and shortcuts that do not get in each other's way, and prints the line that goes into the map
 * data (src/data/maps.ts).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { RACE_MAPS, type MapDef } from '../src/data/maps';
import { CURB_W, Track } from '../src/game/track';
import { insideOf, riverCourse, riverOf, type RiverPoint } from '../src/game/world/river';

const out = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'track-shots';
const find = process.argv.includes('--find');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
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
  const ys = tr.samples.map((s) => s.y);
  const steep = Math.max(...tr.samples.map((s) => Math.abs(s.slope)));
  return { id: map.id, length: Math.round(tr.length), minRadius: Math.round(minR), closest: Math.round(closest), climbs: Math.round(Math.max(...ys) - Math.min(...ys)), steepest: `${(steep * 100).toFixed(1)} %` };
}

// ------------------------------------------------------------------ looking for the places
type Found = Required<Pick<MapDef, 'jump' | 'river' | 'tunnels' | 'shortcuts'>>;

const JUMP_LEN = 190;
const BENDS = [0, 1 / 700, -1 / 700, 1 / 380, -1 / 380, 1 / 240, -1 / 240, 1 / 170, -1 / 170];

/** the sharpest bend between two distances */
const sharpest = (tr: Track, a: number, b: number) => {
  let c = 0;
  for (let d = a; d <= b; d += 4) c = Math.max(c, Math.abs(tr.sampleAt(d).curv));
  return c;
};

/** how close the river comes to the road away from its two crossings (stops looking below `enough`) */
function riverRoom(tr: Track, course: RiverPoint[], crossings: number[], enough: number) {
  let room = Infinity;
  for (let i = 0; i < course.length; i += 3) {
    const p = course[i];
    for (let k = 0; k < tr.samples.length; k += 5) {
      const s = tr.samples[k];
      const q = Math.hypot(p.x - s.x, p.z - s.z) - p.w;
      if (q >= room || crossings.some((c) => Math.min(tr.ahead(c, s.d), tr.ahead(s.d, c)) < 75)) continue;
      room = q;
      if (room < enough) return room;
    }
  }
  return room;
}

function search(map: MapDef, tunnels: number): Found | null {
  const bare: MapDef = { ...map, jump: undefined, river: undefined, tunnels: [], shortcuts: [] };
  const tr = new Track(bare);
  const L = tr.length;
  const need = tr.halfWidth + CURB_W + 4.6 + 14;
  let best: (Found & { score: number }) | null = null;
  const sea = SEA[map.id];
  const inside = insideOf(tr);
  const allCuts = tr.findShortcuts().map(([a, b]) => ({ a, b, sc: tr.buildShortcut(a, b)! }));
  /** 1 = the road has the sea on its outside here */
  const bySea = (d: number) => (sea ? -inside * (tr.sampleAt(d).nx * sea[0] + tr.sampleAt(d).nz * sea[1]) : 0);
  // straights that can take the jump
  const jumps: { d: number; c: number }[] = [];
  for (let d = 260; d < L - 260 - JUMP_LEN + 60; d += 10) {
    const c = sharpest(tr, d, d + JUMP_LEN);
    if (c < 1 / 260) jumps.push({ d, c });
  }
  const spaced: typeof jumps = [];
  for (const j of jumps.sort((a, b) => a.c - b.c)) if (spaced.length < 7 && !spaced.some((o) => Math.abs(o.d - j.d) < 50)) spaced.push(j);
  for (const j of spaced) {
    const t0 = new Track({ ...bare, jump: j.d });
    const mid = (t0.gap!.gapStart + t0.gap!.gapEnd) / 2;
    const courses: { bridge: number; bends: [number, number]; room: number }[] = [];
    for (let b = 220; b < L - 240; b += 20) {
      if (Math.min(t0.ahead(b, mid), t0.ahead(mid, b)) < 320 || sharpest(t0, b - 60, b + 60) > 1 / 150) continue;
      // first the part inside the loop, then the best bend on each side
      const half = (c: RiverPoint[], first: boolean) => {
        // the crossing at the jump and the one at the bridge split the course: before, inside, after
        const at = (d: number) => c.reduce((m, p, i) => (Math.hypot(p.x - t0.sampleAt(d).x, p.z - t0.sampleAt(d).z) < Math.hypot(c[m].x - t0.sampleAt(d).x, c[m].z - t0.sampleAt(d).z) ? i : m), 0);
        return first ? c.slice(0, at(b)) : c.slice(at(b));
      };
      let pick = [0, 0];
      let rooms = [-1, -1];
      for (const [k, first] of [[0, true], [1, false]] as const) {
        for (const v of BENDS) {
          const r = riverRoom(t0, half(riverCourse(t0, b, k ? [0, v] : [v, 0]), first), [mid, b], need);
          if (r >= need && r > rooms[k] + 6) {
            rooms[k] = r;
            pick[k] = v;
          }
        }
        if (rooms[k] < 0) break;
      }
      if (rooms[0] > 0 && rooms[1] > 0) courses.push({ bridge: b, bends: pick as [number, number], room: Math.min(...rooms) });
    }
    courses.sort((a, b) => b.room + 90 * Math.max(0, bySea(b.bridge)) - a.room - 90 * Math.max(0, bySea(a.bridge)));
    for (const c of courses.slice(0, 6)) {
      const river = { bridge: c.bridge, bends: c.bends };
      const course = riverCourse(t0, c.bridge, c.bends);
      // shortcuts that stay clear of the river and the bridge
      const cuts: [number, number][] = [];
      for (const { a, b, sc } of allCuts) {
        if (cuts.length >= 2) break;
        const span = (d: number, m: number) => d > a - m && d < b + m;
        if (span(c.bridge, 110) || span(mid, 130) || cuts.some(([p, q]) => b + 80 > p && a - 80 < q)) continue;
        if (sc.pts.some((p) => course.some((q) => Math.hypot(p.x - q.x, p.z - q.z) < q.w + 24))) continue;
        cuts.push([a, b]);
      }
      const t2 = new Track({ ...bare, jump: j.d, river, shortcuts: cuts });
      // tunnels: not too sharp, away from everything else, nothing close beside them
      const holes: [number, number][] = [];
      const tries: { a: number; b: number; s: number }[] = [];
      for (let len = 230; len >= 120; len -= 10) {
        for (let a = 270; a + len < L - 240; a += 20) {
          const b = a + len;
          if (sharpest(t2, a - 10, b + 10) > 1 / 85) continue;
          const hits = (d0: number, d1: number) => !(b < d0 || a > d1);
          if (hits(t2.gap!.rampStart - 170, t2.gap!.gapEnd + 150) || hits(c.bridge - 95, c.bridge + 95)) continue;
          if (t2.shortcuts.some((sc) => hits(sc.dOut - 110, sc.dIn + 90))) continue;
          let room = Infinity;
          for (let d = a; d <= b; d += 12) {
            const s = t2.sampleAt(d);
            for (const o of t2.samples) if (Math.min(t2.ahead(o.d, d), t2.ahead(d, o.d)) > 190) room = Math.min(room, Math.hypot(o.x - s.x, o.z - s.z));
            for (const q of course) room = Math.min(room, Math.hypot(q.x - s.x, q.z - s.z) - q.w + 10);
          }
          if (room < 88) continue;
          tries.push({ a, b, s: len + Math.min(60, room - 88) * 0.5 });
        }
      }
      tries.sort((x, y) => y.s - x.s);
      for (const x of tries) {
        if (holes.length >= tunnels) break;
        if (holes.some(([a, b]) => !(x.b + 260 < a || x.a - 260 > b))) continue;
        holes.push([x.a, x.b]);
      }
      holes.sort((x, y) => x[0] - y[0]);
      const score = holes.reduce((s, [a, b]) => s + 60 + (b - a) * 0.3, 0) + cuts.length * 70 + Math.min(40, c.room - need) - j.c * 4000 + (Math.max(bySea(mid), bySea(c.bridge)) > 0.8 ? 120 : 0);
      if (!best || score > best.score) best = { jump: j.d, river: { bridge: c.bridge, bends: c.bends.map((v) => Math.round(v * 1e5) / 1e5) as [number, number] }, tunnels: holes, shortcuts: cuts, score };
    }
  }
  if (process.argv.includes('-v')) console.log(`  ${map.id}: ${jumps.length} straights, ${spaced.length} tried`);
  return best;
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
  const top = Math.max(1, ...tr.samples.map((s) => s.y));
  const pad = 60;
  const scale = (W - 2 * pad) / Math.max(maxX - minX, maxZ - minZ);
  const H = Math.round((maxZ - minZ) * scale + 2 * pad);
  const cv = new Canvas(W, H, [24, 28, 36]);
  const X = (x: number) => pad + (x - minX) * scale;
  const Y = (z: number) => pad + (z - minZ) * scale;
  const hw = tr.halfWidth;
  for (const p of riverOf(tr, map.river)) cv.dot(X(p.x), Y(p.z), p.w * scale, [30, 90, 170]);
  for (const t of tr.tunnels) for (let d = t.d0; d <= t.d1; d += 2) cv.dot(X(tr.pointAt(d, 0).x), Y(tr.pointAt(d, 0).z), 40 * scale, [70, 60, 45]);
  // walls (outer), curbs, road (the higher, the lighter)
  for (const s of tr.samples) {
    for (const side of [-1, 1]) {
      const lat = side * (hw + CURB_W + tr.extraAt(Math.round(s.d / 2) % tr.samples.length, side));
      cv.dot(X(s.x + s.nx * lat), Y(s.z + s.nz * lat), 1.6, side < 0 ? [250, 204, 21] : [56, 189, 248]);
    }
    const k = Math.round((s.y / top) * 90);
    cv.dot(X(s.x), Y(s.z), hw * scale, tr.tunnelAt(s.d) >= 0 ? [120, 90, 40] : [60 + k, 64 + k, 76 + k]);
  }
  for (const b of tr.boosts) for (let k = 0; k <= b.len; k += 2) cv.dot(X(tr.pointAt(b.d + k, b.lat).x), Y(tr.pointAt(b.d + k, b.lat).z), (b.width / 2) * scale, [34, 211, 238]);
  for (const b of tr.barriers) cv.dot(X(b.x), Y(b.z), 3, [239, 68, 68]);
  for (const d of tr.itemRows) for (const k of [-0.6, 0, 0.6]) cv.dot(X(tr.pointAt(d, k * hw).x), Y(tr.pointAt(d, k * hw).z), 2, [250, 250, 120]);
  if (tr.bridge) for (let d = tr.bridge.d0; d <= tr.bridge.d1; d += 2) for (const side of [-1, 1]) cv.dot(X(tr.pointAt(d, side * hw).x), Y(tr.pointAt(d, side * hw).z), 3, [255, 255, 255]);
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

/** where the sea is: the river should reach it there */
const SEA: Record<string, [number, number]> = { miami: [1, 0], coast: [1, 0], industrial: [1, 0], dubai: [-1, 0] };

/** how many tunnels a map gets */
const TUNNELS: Record<string, number> = { tokyo: 2, alpine: 2 };

for (const map of RACE_MAPS) {
  if (only && !only.includes(map.id)) continue;
  if (find) {
    const f = search(map, TUNNELS[map.id] ?? 1);
    if (!f) {
      console.log(`${map.id}: nothing fits`);
      draw(map, new Track({ ...map, river: undefined, tunnels: [], shortcuts: [] }));
      continue;
    }
    const full: MapDef = { ...map, jump: f.jump, river: f.river, tunnels: f.tunnels, shortcuts: f.shortcuts };
    const tr = new Track(full);
    draw(full, tr);
    console.log(JSON.stringify(analyse(map, tr)), `ramps ${tr.kickers.length}, rows ${tr.itemRows.length}, pads ${tr.boosts.length}, cuts save ${tr.shortcuts.map((s) => Math.round(s.saves)).join(' / ')} m`);
    console.log(`    ${map.id}: jump: ${f.jump}, river: { bridge: ${f.river.bridge}, bends: [${f.river.bends.join(', ')}] }, tunnels: ${JSON.stringify(f.tunnels).replace(/,/g, ', ')}, shortcuts: ${JSON.stringify(f.shortcuts).replace(/,/g, ', ')},`);
    continue;
  }
  const t0 = performance.now();
  const tr = new Track(map);
  const ms = performance.now() - t0;
  draw(map, tr);
  console.log(
    JSON.stringify({ ...analyse(map, tr), build: Math.round(ms) }),
    `shortcuts: ${tr.shortcuts.length} (${tr.shortcuts.map((s) => Math.round(s.saves) + 'm').join(', ')}), ramps: ${tr.kickers.length}, pads: ${tr.boosts.length}, rows: ${tr.itemRows.length}, tunnels: ${tr.tunnels.map((x) => x.d1 - x.d0 + 'm').join(', ')}, apex: ${Math.round(Math.max(...tr.extraL, ...tr.extraR) * 10) / 10}m`,
  );
}
