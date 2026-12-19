/**
 * Everything the race needs to be seen: the road with its shortcuts, ramps and boost strips, the walls, the
 * bridge, the banks of the jump, the tunnels, the start gantry, barricades and gates.
 */
import * as THREE from 'three';
import { pose } from '../pose';
import { canvasTexture } from '../textures';
import { CURB_W, SC_CURB, SC_HALF, SC_NOSE, type Shortcut, type Track } from '../track';
import type { Brush, P3, Reach, Sectors } from './kit';
import { FORMS, MOUTH, ROOF, type Land } from './land';
import type { Lights } from './lights';
import { ROAD } from './roadShader';
import type { WallKind, WorldStyle } from './style';
import { SURF } from './walls';

const WALL_H = 1.3;
/** inner height of a tunnel */
const CEILING = 9;

/** strips of road surface while they are written */
class Surface {
  private readonly pos: number[] = [];
  private readonly road: number[] = [];
  private readonly way: number[] = [];
  private readonly idx: number[] = [];
  n = 0;

  vert(x: number, y: number, z: number, d: number, lat: number, half: number, more: number, tx: number, tz: number, mode: number) {
    this.pos.push(x, y, z);
    this.road.push(d, lat, half, more);
    this.way.push(tx, tz, mode);
    return this.n++;
  }

  /** a is left, b right of the driving direction; c and d the same farther ahead */
  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, b, c, b, d, c);
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('road', new THREE.Float32BufferAttribute(this.road, 4));
    g.setAttribute('way', new THREE.Float32BufferAttribute(this.way, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** four corners of a face that is seen from the side `out` points to */
export function face(b: Brush, p: P3, q: P3, r: P3, s: P3, out: P3, u1 = 1, v1 = 1, u0 = 0, v0 = 0) {
  const a = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
  const c = [s[0] - p[0], s[1] - p[1], s[2] - p[2]];
  const dot = (a[1] * c[2] - a[2] * c[1]) * out[0] + (a[2] * c[0] - a[0] * c[2]) * out[1] + (a[0] * c[1] - a[1] * c[0]) * out[2];
  if (dot >= 0) b.quad(p, q, r, s, u0, v0, u1, v1);
  else b.quad(q, p, s, r, u1, v0, u0, v1);
}

interface WallPoint {
  x: number;
  y: number;
  z: number;
  /** away from the road */
  ox: number;
  oz: number;
  d: number;
}

export interface RoadParts {
  surface: THREE.Mesh;
  /** moved and hidden during the race */
  barriers: THREE.Object3D[];
  gates: THREE.Object3D[];
  dispose(): void;
}

export class RoadBuilder {
  private readonly s = new Surface();
  private readonly edge: number;

  constructor(
    private readonly track: Track,
    private readonly land: Land,
    private readonly kit: Sectors,
    private readonly style: WorldStyle,
    private readonly lights: Lights,
  ) {
    this.edge = track.halfWidth + CURB_W;
  }

  build(): RoadParts {
    const tr = this.track;
    if (tr.oval) this.arena();
    else {
      this.circuit();
      for (const sc of tr.shortcuts) this.shortcut(sc);
      for (const k of tr.kickers) this.kicker(k.d, k.len, k.lat, k.width, k.height);
      this.jump();
      this.bridge();
      for (const t of tr.tunnels) this.tunnel(t.d0, t.d1);
      this.gantry();
    }
    for (const b of tr.boosts) this.pad(b);
    const surface = new THREE.Mesh(this.s.geometry());
    surface.frustumCulled = false;
    return { surface, ...this.obstacles() };
  }

  /** a brush that takes world coordinates */
  private raw(x: number, z: number, foot: number, reach: Reach = 'far') {
    return this.kit.brush.to(this.kit.mesher(x, z, reach), 0, 0, 0, 0).ground(foot);
  }

  // ---------------------------------------------------------------- road

  private circuit() {
    const { track: tr, s } = this;
    const hw = tr.halfWidth;
    const n = tr.samples.length;
    const open = [-1, 1].map((side) =>
      tr.samples.map((sm, i) => {
        const lat = side * (this.edge + tr.extraAt(i, side));
        return !!tr.onShortcut(sm.x + sm.nx * lat, sm.z + sm.nz * lat, 0);
      }),
    );
    for (let i = 0; i <= n; i++) {
      const k = i % n;
      const sm = tr.samples[k];
      const y = tr.heightAt(sm.d) + 0.03;
      const row: [number, number][] = [
        [-this.edge - tr.extraAt(k, -1), open[0][k] ? 0 : 1],
        [-hw, open[0][k] ? 0 : 1],
        [hw, open[1][k] ? 0 : 1],
        [this.edge + tr.extraAt(k, 1), open[1][k] ? 0 : 1],
      ];
      row.forEach(([lat, curb], j) => s.vert(sm.x + sm.nx * lat, y + (j % 3 ? 0 : 0.04), sm.z + sm.nz * lat, i * 2, lat, hw, curb, sm.tx, sm.tz, ROAD.main));
    }
    for (let i = 0; i < n; i++) if (!tr.inGap(tr.samples[i].d + 1)) for (let j = 0; j < 3; j++) s.quad(i * 4 + j, i * 4 + j + 1, i * 4 + j + 4, i * 4 + j + 5);
    // the walls, broken where a shortcut opens and over the river
    [-1, 1].forEach((side, w) => {
      let run: WallPoint[] = [];
      const flush = () => {
        this.wall(run);
        run = [];
      };
      for (let i = 0; i <= n; i++) {
        const k = i % n;
        const sm = tr.samples[k];
        const g = tr.gap;
        if (open[w][k] || (g && sm.d > g.gapStart - 1 && sm.d < g.gapEnd + 1) || tr.tunnelAt(sm.d, -2) >= 0) {
          flush();
          continue;
        }
        const lat = side * (this.edge + tr.extraAt(k, side));
        run.push({ x: sm.x + sm.nx * lat, y: tr.heightAt(sm.d), z: sm.z + sm.nz * lat, ox: sm.nx * side, oz: sm.nz * side, d: i * 2 });
      }
      flush();
    });
  }

  /** a wall along a line of points 2 m apart */
  private wall(run: WallPoint[], kind: WallKind = this.style.wall) {
    const [A, B] = this.style.wallColors;
    for (let i = 0; i + 1 < run.length; i += 2) {
      const p = run[i];
      const q = run[Math.min(run.length - 1, i + 2)];
      const b = this.raw(p.x, p.z, p.y);
      const at = (w: WallPoint, off: number, up: number): P3 => [w.x + w.ox * off, w.y + up, w.z + w.oz * off];
      const out: P3 = [p.ox, 0, p.oz];
      const back: P3 = [-p.ox, 0, -p.oz];
      const strip = (o0: number, h0: number, o1: number, h1: number, dir: P3, v = 1, u = 1) => face(b, at(p, o0, h0), at(q, o0, h0), at(q, o1, h1), at(p, o1, h1), dir, u, v);
      const block = Math.floor(p.d / 8) % 2 === 0;
      if (kind === 'rail') {
        const post = at(p, 0.22, -0.4);
        b.paint('#6d7075');
        b.box(post[0], post[1], post[2], 0.16, 1.5, 0.16, { top: true });
        for (const h of [0.35, 0.82]) {
          b.paint(h < 0.5 ? A : B, SURF.plain, 0, 0.15);
          strip(0.05, h, 0, h + 0.17, [back[0], -0.4, back[2]]);
          strip(0, h + 0.17, 0.06, h + 0.36, [back[0], 0.4, back[2]]);
          strip(0.14, h, 0.14, h + 0.36, out);
          strip(0.06, h + 0.36, 0.14, h + 0.36, [0, 1, 0]);
        }
        continue;
      }
      const stone = kind === 'stone';
      const led = kind === 'led';
      const surf = stone ? SURF.stone : SURF.concrete;
      b.paint(A, surf);
      strip(0, -0.1, stone ? 0 : 0.14, WALL_H, back, stone ? 0.8 : 0.5, stone ? 1.4 : 1);
      strip(0.65, WALL_H, 0.65, -1.6, out, stone ? 1.8 : 1, stone ? 1.4 : 1);
      b.paint(stone ? B : A, surf);
      strip(stone ? -0.06 : 0.14, WALL_H, 0.7, WALL_H, [0, 1, 0], 0.3);
      if (led) {
        b.paint(B, SURF.plain, 0.75);
        strip(0.08, 0.86, 0.1, 1.04, back);
      } else if (!stone) {
        b.paint(block ? B : '#f2efe8');
        strip(0.02, 0.62, 0.08, 1.12, back);
      }
    }
  }

  private shortcut(sc: Shortcut) {
    const { track: tr, s } = this;
    const outside = (i: number, lat: number) => {
      const p = sc.pts[i];
      const m = tr.projectMain(p.x + p.nx * lat, p.z + p.nz * lat);
      return Math.abs(m.lat) - (this.edge + tr.extraAt(m.index, m.lat));
    };
    const base = s.n;
    const lats = [-SC_HALF - SC_CURB, -SC_HALF, SC_HALF, SC_HALF + SC_CURB];
    for (const p of sc.pts) for (const lat of lats) s.vert(p.x + p.nx * lat, p.y + 0.005, p.z + p.nz * lat, p.s, lat, SC_HALF, 1, p.tx, p.tz, ROAD.side);
    for (let i = 0; i + 1 < sc.pts.length; i++)
      for (let j = 0; j < 3; j++) {
        // (under the main road nothing is needed)
        const lim = j === 1 ? -6 : -1;
        const l = [lats[0], 0, lats[3]][j];
        if (outside(i, l) < lim && outside(i + 1, l) < lim) continue;
        const a = base + i * 4 + j;
        s.quad(a, a + 1, a + 4, a + 5);
      }
    for (const side of [-1, 1]) {
      const lat = side * (SC_HALF + SC_CURB);
      let run: WallPoint[] = [];
      sc.pts.forEach((p, i) => {
        if (outside(i, lat) < (tr.noseSide(sc, p.s) === side ? SC_NOSE : 0.2)) {
          this.wall(run);
          run = [];
        } else run.push({ x: p.x + p.nx * lat, y: p.y, z: p.z + p.nz * lat, ox: p.nx * side, oz: p.nz * side, d: p.s });
      });
      this.wall(run);
    }
    // the open tips of the island: hatched ground, and a cushion across the nose
    for (const end of ['out', 'in'] as const) {
      const nose = tr.nose(sc, end);
      if (!nose || nose.rows.length < 2) continue;
      const y = (end === 'out' ? tr.baseAt(sc.dOut) : tr.baseAt(sc.dIn)) + 0.02;
      const from = s.n;
      nose.rows.forEach((r, i) => {
        for (const [k, p] of [r.p, r.q].entries()) s.vert(p.x, y, p.z, i * 2, k * r.off, 99, 0, 0, 1, ROAD.gore);
      });
      for (let i = 0; i + 1 < nose.rows.length; i++) {
        const { p, q } = nose.rows[i];
        const n = nose.rows[i + 1].p;
        const a = from + i * 2;
        const up = (q.z - p.z) * (n.x - p.x) - (q.x - p.x) * (n.z - p.z);
        if (up > 0) s.quad(a, a + 1, a + 2, a + 3);
        else s.quad(a + 1, a, a + 3, a + 2);
      }
      const { p, q } = nose.rows[nose.rows.length - 1];
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      const b = this.kit.at((p.x + q.x) / 2, y, (p.z + q.z) / 2, Math.atan2(-(q.z - p.z), q.x - p.x));
      const cells = Math.max(2, Math.round(len / 1.1));
      for (let i = 0; i < cells; i++) {
        b.paint(i % 2 ? '#1a1c20' : '#f5c21c');
        b.box(-len / 2 + ((i + 0.5) * len) / cells, 0, 0, len / cells, WALL_H + 0.2, 0.9);
      }
    }
  }

  /** points of a strip of the main road; y0: how far above it */
  private strip(d: number, len: number, lat: number, width: number, up: (t: number) => number, mode: number, more: number) {
    const { track: tr, s } = this;
    const n = Math.max(2, Math.ceil(len / 1.5));
    const base = s.n;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      for (const k of [-1, 1]) {
        const p = tr.pointAt(d + t * len, lat + (k * width) / 2);
        s.vert(p.x, tr.heightAt(tr.wrapD(d + t * len)) + up(t), p.z, t * len, (k * width) / 2, width / 2, more, Math.sin(p.heading), Math.cos(p.heading), mode);
      }
      if (i) s.quad(base + i * 2 - 2, base + i * 2 - 1, base + i * 2, base + i * 2 + 1);
    }
  }

  private pad(b: Track['boosts'][number]) {
    if (b.x === undefined) {
      this.strip(b.d, b.len, b.lat, b.width, () => 0.09, ROAD.pad, b.len);
      if (this.style.night) {
        const p = this.track.pointAt(b.d + b.len / 2, b.lat);
        this.lights.lamp(p.x, p.z, b.len, 0.5, '#27c4ff');
      }
      return;
    }
    const sn = Math.sin(b.heading!);
    const cs = Math.cos(b.heading!);
    const v = [0, 1, 2, 3].map((i) => {
      const lat = (i % 2 ? 1 : -1) * (b.width / 2);
      const along = i < 2 ? 0 : b.len;
      const f = along - b.len / 2;
      return this.s.vert(b.x! + sn * f - cs * lat, 0.11, b.z! + cs * f + sn * lat, along, lat, b.width / 2, b.len, sn, cs, ROAD.pad);
    });
    this.s.quad(v[0], v[1], v[2], v[3]);
  }

  private kicker(d: number, len: number, lat: number, width: number, height: number) {
    const tr = this.track;
    const h = (t: number) => height * (t * 0.5 + t * t * 0.5) + 0.06;
    this.strip(d, len, lat, width, h, ROAD.ramp, 0);
    const at = (t: number, side: number, top: boolean): P3 => {
      const p = tr.pointAt(d + t * len, lat + (side * width) / 2);
      return [p.x, tr.baseAt(d + t * len) + (top ? h(t) : -0.1), p.z];
    };
    const mid = tr.sampleAt(d);
    const b = this.raw(mid.x, mid.z, mid.y, 'near');
    b.paint('#3a3d44', SURF.concrete);
    for (const side of [-1, 1]) for (let i = 0; i < 4; i++) face(b, at(i / 4, side, false), at((i + 1) / 4, side, false), at((i + 1) / 4, side, true), at(i / 4, side, true), [mid.nx * side, 0, mid.nz * side]);
    b.paint('#22242a');
    face(b, at(1, -1, false), at(1, 1, false), at(1, 1, true), at(1, -1, true), [mid.tx, 0, mid.tz]);
  }

  // ---------------------------------------------------------------- jump and bridge

  private stoneOf(): [string, number] {
    return this.style.wall === 'stone' || this.style.wall === 'rail' ? [this.style.rock, SURF.stone] : [this.style.pave, SURF.concrete];
  }

  private jump() {
    const { track: tr, land, edge } = this;
    const g = tr.gap!;
    const yaw = (d: number) => tr.pointAt(d, 0);
    const [col, surf] = this.stoneOf();
    const depth = (y: number) => y - land.waterY + 4;
    // both banks: solid blocks under the ends of the road
    for (const [d, len] of [[g.gapStart - 5, 10], [g.gapEnd + 5, 10]]) {
      const p = yaw(d);
      const y = tr.baseAt(d) - 0.02;
      const b = this.kit.at(p.x, y, p.z, p.heading).ground(y - depth(y));
      b.paint(col, surf).box(0, -depth(y), 0, edge * 2 + 3, depth(y), len, { uv: 0.35 });
    }
    // the sides of the ramp and its lip
    const n = 9;
    const pt = (i: number, side: number, up: number): P3 => {
      const d = g.rampStart + ((g.rampEnd - g.rampStart) * i) / n;
      const p = tr.pointAt(d, side * (edge + 0.3));
      return [p.x, up ? tr.heightAt(d) : tr.baseAt(d) - 0.5, p.z];
    };
    const s0 = tr.sampleAt(g.rampEnd);
    const b = this.raw(s0.x, s0.z, s0.y);
    b.paint(col, surf);
    for (const side of [-1, 1]) for (let i = 0; i < n; i++) face(b, pt(i, side, 0), pt(i + 1, side, 0), pt(i + 1, side, 1), pt(i, side, 1), [s0.nx * side, 0, s0.nz * side], 0.7, 0.7);
    b.paint('#24262c', SURF.concrete);
    face(b, pt(n, -1, 0), pt(n, 1, 0), pt(n, 1, 1), pt(n, -1, 1), [s0.tx, 0, s0.tz], 8, 1);
    // striped posts with lights on both banks
    for (const [d, up] of [[g.gapStart - 1, g.rampHeight], [g.gapEnd + 1, 0]])
      for (const side of [-1, 1]) {
        const p = tr.pointAt(d, side * (edge + 1));
        const q = this.kit.at(p.x, tr.baseAt(d) + up, p.z, p.heading);
        for (let i = 0; i < 6; i++) q.paint(i % 2 ? '#f5b81c' : '#16181c').box(0, i * 0.9 - 0.4, 0, 0.8, 0.9, 0.8);
        q.paint('#ff5a2a', 0, 1).ball(0, 5.4, 0, 0.5, 0.5, 0.5, 8, 5);
        if (this.style.lights > 0.3) this.lights.lamp(p.x, p.z, 14, 0.9, '#ff6a30');
      }
    // an arch over the run-up announces it
    this.arch(g.rampStart - 62, '#f5b81c', 'arrow');
  }

  private bridge() {
    const { track: tr, land, edge, style } = this;
    const br = tr.bridge;
    if (!br) return;
    const mid = (br.d0 + br.d1) / 2;
    const [col, surf] = this.stoneOf();
    const at = (d: number, lat: number, dy: number): P3 => {
      const p = tr.pointAt(d, lat);
      return [p.x, tr.baseAt(d) + dy, p.z];
    };
    const W = edge + 1.2;
    const c = tr.sampleAt(mid);
    const b = this.raw(c.x, c.z, land.waterY);
    // the deck
    for (let d = br.d0; d < br.d1; d += 4) {
      for (const side of [-1, 1]) {
        const out: P3 = [c.nx * side, 0, c.nz * side];
        b.paint(col, surf);
        face(b, at(d, side * W, -1.9), at(d + 4, side * W, -1.9), at(d + 4, side * W, 0), at(d, side * W, 0), out);
        face(b, at(d, side * W, 0), at(d + 4, side * W, 0), at(d + 4, side * edge, 0), at(d, side * edge, 0), [0, 1, 0]);
      }
      b.paint('#55565a', SURF.concrete);
      face(b, at(d, -W, -1.9), at(d + 4, -W, -1.9), at(d + 4, W, -1.9), at(d, W, -1.9), [0, -1, 0], 2, 12);
    }
    for (const off of [-20, 20]) {
      const p = tr.pointAt(mid + off, 0);
      const y = tr.baseAt(mid + off) - 1.8;
      const h = y - land.waterY + 4;
      this.kit.at(p.x, y - h, p.z, p.heading).paint(col, surf).box(0, 0, 0, W * 2, h, 9, { uv: 0.35 });
    }
    const place = style.place;
    if (place === 'tokyo' || place === 'miami' || place === 'dubai' || place === 'la' || place === 'snowcity') {
      // pylons and cables
      const color = { tokyo: '#d8402e', miami: '#e8e4f0', dubai: '#e8dcc0', la: '#b8452e', snowcity: '#5a6a80' }[place];
      const H = 26;
      for (const side of [-1, 1]) {
        b.paint(color);
        b.beam(at(mid, side * (W + 1.4), -6), at(mid, side * (W - 1), H), 2.2, 2.2);
        for (let i = 1; i <= 5; i++)
          for (const way of [-1, 1]) {
            b.paint(style.night ? '#ffffff' : color, 0, style.night ? 0.16 : 0);
            b.beam(at(mid, side * (W - 1), H - i * 1.6), at(mid + way * (6 + i * 5.4), side * (W - 0.4), 0.6), 0.2);
          }
      }
      b.paint(color).beam(at(mid, -W + 1, H - 1), at(mid, W - 1, H - 1), 1.8, 1.8);
      b.beam(at(mid, -W + 0.4, 14), at(mid, W - 0.4, 14), 1.2, 1.2);
    } else if (place === 'industrial' || place === 'forest' || place === 'alpine' || place === 'tashkent') {
      // an arch of steel (or timber) on both sides
      const color = { industrial: '#8a5a34', forest: '#7a5636', alpine: '#8c2f2a', tashkent: '#e6dfd0' }[place];
      b.paint(color);
      const up = (d: number) => 1 + 11 * Math.max(0, 1 - ((d - mid) / 32) ** 2);
      for (const side of [-1, 1])
        for (let d = mid - 32; d < mid + 32; d += 8) {
          b.beam(at(d, side * W, up(d)), at(d + 8, side * W, up(d + 8)), 0.9, 1);
          if (d > mid - 32) b.beam(at(d, side * W, 0), at(d, side * W, up(d)), 0.4, 0.4);
          if (d > mid - 32 && d < mid + 24) b.beam(at(d, side * W, 0.2), at(d + 8, side * W, up(d + 8)), 0.28, 0.28);
        }
      for (const d of [mid - 8, mid, mid + 8]) b.beam(at(d, -W, up(d)), at(d, W, up(d)), 0.6, 0.7);
    } else {
      // stone towers at its four corners
      for (const d of [br.d0 + 3, br.d1 - 3])
        for (const side of [-1, 1]) {
          const p = tr.pointAt(d, side * (W + 1.2));
          const q = this.kit.at(p.x, tr.baseAt(d) - 3, p.z, p.heading);
          q.paint(col, SURF.stone).box(0, 0, 0, 3, 9, 3, { uv: 0.6 });
          q.paint(style.wallColors[1], SURF.tiles).hip(0, 9, 0, 3, 2.2, 3, 0, 0.4);
        }
    }
  }

  // ---------------------------------------------------------------- tunnels

  private tunnel(d0: number, d1: number) {
    const { track: tr, land, edge, style } = this;
    const kind = FORMS[style.place].tunnel;
    const at = (d: number, lat: number, dy: number): P3 => {
      const p = tr.pointAt(d, lat);
      return [p.x, tr.baseAt(d) + dy, p.z];
    };
    const W = edge + 0.1;
    const inner = kind === 'hall' ? 14 : CEILING;
    const accent = style.wall === 'led' ? style.wallColors[1] : style.lamp;
    const tile = { rock: '#b9b4a8', box: '#d6d8dc', hall: '#8f8a80' }[kind];
    // the lining: upright walls, a slanted corner with the lights, the ceiling
    const prof: [number, number][] = [[W, -0.2], [W, 1.3], [W, inner - 3.2], [W - 4, inner], [0, inner]];
    const n = Math.round((d1 - d0) / 5);
    const step = (d1 - d0) / n;
    for (let i = 0; i < n; i++) {
      const a = d0 + i * step;
      const e = a + step;
      const m = tr.sampleAt(a + step / 2);
      // (always in the light of the road: never open sky)
      const b = this.raw(m.x, m.z, 1e4);
      for (const side of [-1, 1])
        for (let k = 0; k + 1 < prof.length; k++) {
          const [l0, h0] = prof[k];
          const [l1, h1] = prof[k + 1];
          if (k === 0) b.paint(i % 2 ? style.curbs[0] : style.curbs[1], SURF.concrete);
          else if (k === 1) b.paint(tile, kind === 'hall' ? SURF.metal : SURF.concrete);
          else b.paint(kind === 'hall' ? '#5a5650' : '#8d8b88', SURF.concrete);
          const c = k === 1 ? 2 : 1;
          face(b, at(a, side * l0, h0), at(e, side * l0, h0), at(e, side * l1, h1), at(a, side * l1, h1), [-m.nx * side, k > 1 ? -1 : 0, -m.nz * side], c, c);
        }
      for (const side of [-1, 1]) {
        const strip = (l: number, h: number, w: number, color: string, glow: number) => {
          b.paint(color, 0, glow);
          face(b, at(a + 0.6, side * l, h), at(e - 0.6, side * l, h), at(e - 0.6, side * (l - w), h + 0.02), at(a + 0.6, side * (l - w), h + 0.02), [0, -1, 0]);
        };
        strip(8.5, inner - 0.12, 0.9, '#fff2da', 1);
        b.paint(accent, 0, 0.55);
        face(b, at(a, side * (W - 0.06), 2.2), at(e, side * (W - 0.06), 2.2), at(e, side * (W - 0.06), 2.42), at(a, side * (W - 0.06), 2.42), [-m.nx * side, 0, -m.nz * side]);
      }
      if (i % 2 === 0) for (const side of [-1, 1]) {
        const p = tr.pointAt(a + step / 2, side * 8);
        this.lights.lamp(p.x, p.z, 19, style.night ? 0.5 : Math.min(1, 0.6 / (style.lights || 1)));
      }
    }
    // the mouths
    const high = kind === 'rock' ? ROOF + 2.4 : inner + 2.4;
    const [col, surf] = kind === 'rock' ? this.stoneOf() : ([style.wallColors[0], kind === 'hall' ? SURF.metal : SURF.concrete] as [string, number]);
    for (const [d, way] of [[d0, -1], [d1, 1]]) {
      const p = tr.pointAt(d, 0);
      const y = tr.baseAt(d);
      const b = this.kit.at(p.x, y, p.z, p.heading);
      const deep = kind === 'rock' ? MOUTH + 1 : 2;
      const z = -way * (deep / 2);
      const wing = kind === 'rock' ? 15 : 3;
      b.paint(col, surf);
      for (const side of [-1, 1]) b.box(side * (W + wing / 2), -2, z, wing, high + 2, deep, { uv: 0.3 });
      b.box(0, inner, z, W * 2, high - inner, deep, { uv: 0.3, bottom: true });
      const f = way * 0.02;
      for (const side of [-1, 1]) {
        const q: P3[] = [[side * W, inner - 3.2, f], [side * W, inner, f], [side * (W - 4), inner, f]];
        if (side * way > 0) b.tri3(q[0], q[1], q[2]);
        else b.tri3(q[0], q[2], q[1]);
      }
      // a frame of light and the warning stripes around it
      b.paint(accent, 0, 0.8).box(0, inner + 0.35, way * 0.1, W * 2 - 4, 0.28, 0.3);
      b.paint(style.wallColors[1], surf).box(0, high, z, W * 2 + wing * 2 + 1, 0.8, deep + 0.8, { uv: 0.3, bottom: true });
    }
    if (kind === 'rock') return;
    // a building of its own around the road
    const out = W + 3;
    for (let i = 0; i < n; i++) {
      const a = d0 + i * step;
      const e = a + step;
      const m = tr.sampleAt(a + step / 2);
      const b = this.raw(m.x, m.z, m.y);
      for (const side of [-1, 1]) {
        if (kind === 'hall') b.paint(i % 4 < 2 ? '#8c6a4c' : '#77706a', SURF.metal);
        else b.paint('#ffffff', [SURF.office, SURF.shop][0]);
        face(b, at(a, side * out, -1.5), at(e, side * out, -1.5), at(e, side * out, high), at(a, side * out, high), [m.nx * side, 0, m.nz * side], (i + 1) * 2, 3, i * 2);
        const s = land.form.pave ? '#7d8a52' : '#888888';
        b.paint(kind === 'hall' ? '#5c5852' : s, kind === 'hall' ? SURF.metal : SURF.plain);
        const rise = kind === 'hall' ? 4 : 0.2;
        face(b, at(a, side * out, high), at(e, side * out, high), at(e, 0, high + rise), at(a, 0, high + rise), [0, 1, 0], 1, 3);
        b.paint(style.wallColors[1]);
        if (kind === 'box') face(b, at(a, side * out, high), at(e, side * out, high), at(e, side * out, high + 1), at(a, side * out, high + 1), [m.nx * side, 0, m.nz * side]);
      }
    }
  }

  // ---------------------------------------------------------------- start, arches

  /** a light arch over the road */
  arch(d: number, color: string, look: 'arrow' | 'plain') {
    const { track: tr, edge } = this;
    const p = tr.pointAt(d, 0);
    const b = this.kit.at(p.x, tr.baseAt(d), p.z, p.heading);
    const S = edge + 1.6;
    for (const side of [-1, 1]) {
      b.paint('#2a2d34', 0, 0, 0.1).box(side * S, -0.6, 0, 1, 11.2, 1);
      b.paint(color, 0, 0.7).box(side * (S - 0.56), 0.5, 0, 0.1, 8, 0.3);
    }
    b.paint('#2a2d34').box(0, 9, 0, S * 2 + 1, 1.6, 0.8, { bottom: true });
    if (look === 'arrow')
      for (let i = -4; i <= 4; i++) {
        b.paint(color, 0, 0.9);
        b.tri3([i * 3 + 0.8, 9.3, -0.45], [i * 3 - 0.8, 9.3, -0.45], [i * 3, 10.4, -0.45]);
      }
  }

  private gantry() {
    const { track: tr, edge, style } = this;
    const p = tr.pointAt(0, 0);
    const y = tr.baseAt(0);
    const b = this.kit.at(p.x, y, p.z, p.heading);
    const S = edge + 1.8;
    for (const side of [-1, 1])
      for (const z of [-1.1, 1.1]) {
        b.paint('#2b2f38', 0, 0, 0.12).box(side * S, -0.5, z, 0.5, 11.5, 0.5);
        for (let i = 0; i < 5; i++) b.beam([side * S, i * 2.2, z], [side * S, (i + 1) * 2.2, -z], 0.2);
      }
    b.box(0, 8.6, 0, S * 2 + 0.8, 0.4, 2.7, { bottom: true });
    b.box(0, 11, 0, S * 2 + 0.8, 0.4, 2.7, { bottom: true });
    b.paint('#14181f').box(0, 9, 0, S * 2, 2, 2.2);
    for (let i = 0; i < 5; i++) b.paint('#ff3b30', 0, 0.9).ball((i - 2) * 1.5, 8.1, -1.2, 0.42, 0.42, 0.42, 8, 5);
    if (style.lights > 0.3) this.lights.lamp(p.x, p.z, 30, 0.9);
    this.banner = { x: p.x, y: y + 10, z: p.z, heading: p.heading, w: S * 2 };
  }

  private banner: { x: number; y: number; z: number; heading: number; w: number } | null = null;

  // ---------------------------------------------------------------- barricades and gates

  private obstacles() {
    const { track: tr, style } = this;
    const [a, c] = style.barrier;
    const made: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => {
      made.push(x);
      return x;
    };
    const stripes = canvasTexture(`bar-${a}${c}`, 256, 64, (g, w, h) => {
      g.fillStyle = c;
      g.fillRect(0, 0, w, h);
      g.fillStyle = a;
      for (let x = -h; x < w + h; x += 64) {
        g.beginPath();
        g.moveTo(x, h);
        g.lineTo(x + 32, h);
        g.lineTo(x + 32 + h, 0);
        g.lineTo(x + h, 0);
        g.fill();
      }
    });
    const barMat = keep(new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.55, emissive: '#ffffff', emissiveMap: stripes, emissiveIntensity: style.night ? 0.22 : 0.04 }));
    const lampMat = keep(new THREE.MeshStandardMaterial({ color: '#fbbf24', emissive: '#f59e0b', emissiveIntensity: 1.8 }));
    const lampGeo = keep(new THREE.SphereGeometry(0.22, 8, 6));
    const grade = { gx: 0, gz: 0 };
    const barriers = tr.barriers.map((b) => {
      const g = new THREE.Group();
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.width, 1.6, b.depth), barMat);
      mesh.position.y = 0.8;
      g.add(mesh);
      for (const x of [-b.width / 2 + 0.5, b.width / 2 - 0.5]) {
        const l = new THREE.Mesh(lampGeo, lampMat);
        l.position.set(x, 1.8, 0);
        g.add(l);
      }
      g.position.set(b.x, b.y, b.z);
      pose(g, tr.gradeAt(tr.projectMain(b.x, b.z), grade), Math.atan2(b.tx, b.tz));
      return g;
    });
    const sign = canvasTexture('shortcut-sign', 256, 64, (g, w, h) => {
      g.fillStyle = '#16a34a';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#fff';
      g.lineWidth = 5;
      g.strokeRect(4, 4, w - 8, h - 8);
      g.lineWidth = 11;
      for (let k = 0; k < 3; k++) {
        const x = w / 2 - 52 + k * 40;
        g.beginPath();
        g.moveTo(x, 14);
        g.lineTo(x + 24, h / 2);
        g.lineTo(x, h - 14);
        g.stroke();
      }
    });
    const signMat = keep(new THREE.MeshStandardMaterial({ map: sign, emissive: '#ffffff', emissiveMap: sign, emissiveIntensity: 0.45, roughness: 0.6 }));
    const gates = tr.shortcuts.map(({ gate }) => {
      const g = new THREE.Group();
      const panel = new THREE.Mesh(new THREE.BoxGeometry(gate.width, 1.7, 0.14), barMat);
      panel.position.y = 0.85;
      const s = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.3, 0.12), signMat);
      s.position.y = 2.45;
      g.add(panel, s);
      g.position.set(gate.x, gate.y, gate.z);
      g.rotation.y = Math.atan2(gate.tx, gate.tz);
      return g;
    });
    // the name on the start gantry
    const bn = this.banner;
    if (bn) {
      const tex = canvasTexture('start-banner', 1024, 64, (g, w, h) => {
        g.fillStyle = '#10141c';
        g.fillRect(0, 0, w, h);
        // the name of the game, slanted like the letters of its logo, over a red line
        g.fillStyle = '#e11d48';
        g.fillRect(w / 2 - 128, h - 11, 256, 5);
        g.fillStyle = '#ffffff';
        g.font = 'italic 900 46px "Arial Black", Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('R_M_R', w / 2, h / 2 + 1);
        for (let x = 0; x < 260; x += 16) for (let y = 0; y < h; y += 16) if ((x + y) % 32 === 0) for (const q of [x, w - x - 16]) g.fillRect(q, y, 16, 16);
      });
      const mat = keep(new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.5, roughness: 0.6 }));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(bn.w, 2), mat);
      m.position.set(bn.x - Math.sin(bn.heading) * 1.16, bn.y, bn.z - Math.cos(bn.heading) * 1.16);
      m.rotation.y = bn.heading + Math.PI;
      this.extra.push(m);
    }
    return { barriers, gates, dispose: () => made.forEach((m) => m.dispose()) };
  }

  /** single meshes with their own material */
  readonly extra: THREE.Mesh[] = [];

  // ---------------------------------------------------------------- arena

  private arena() {
    const { track: tr, s } = this;
    const { a, b } = tr.oval!;
    const seg = 160;
    const rings = [0, 0.25, 0.5, 0.75, 1];
    const base = s.n;
    for (const k of rings)
      for (let i = 0; i <= seg; i++) {
        const t = (i / seg) * Math.PI * 2;
        const x = Math.cos(t) * a * k;
        const z = Math.sin(t) * b * k;
        s.vert(x, 0.03, z, z, x, 999, 0, 0, 1, ROAD.arena);
      }
    const w = seg + 1;
    for (let r = 0; r + 1 < rings.length; r++)
      for (let i = 0; i < seg; i++) {
        const q = base + r * w + i;
        s.quad(q, q + 1, q + w, q + w + 1);
      }
    const run: WallPoint[] = [];
    for (let i = 0; i <= 2 * seg; i++) {
      const t = (i / (2 * seg)) * Math.PI * 2;
      const nx = Math.cos(t) / a;
      const nz = Math.sin(t) / b;
      const l = Math.hypot(nx, nz);
      run.push({ x: Math.cos(t) * a, y: 0, z: Math.sin(t) * b, ox: nx / l, oz: nz / l, d: i * 2.7 });
    }
    this.wall(run);
  }
}
