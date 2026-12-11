/** The building site: who stands where, and the things every place has (houses, lamps, stands, signs). */
import { CURB_W, type Track } from '../track';
import { makeRng, type Rng } from '../rng';
import type { Flora, Species } from './flora';
import { bytes, type Brush, type Reach, type Sectors } from './kit';
import { CELL, HALF, type Land } from './land';
import type { Lights } from './lights';
import type { WorldStyle } from './style';
import { SURF, type SignDef, type SignSpot } from './walls';

const G = 8;
const M = (HALF * 2) / G;

export interface Spot {
  x: number;
  z: number;
  /** towards the road */
  yaw: number;
}

export interface HouseLook {
  surf: number;
  color: string;
  roof?: 'flat' | 'gable' | 'hip' | 'crown';
  roofColor?: string;
  shop?: boolean;
  sign?: number;
  floor?: number;
}

export class Site {
  readonly rng: Rng;
  readonly edge: number;
  private readonly used = new Uint8Array(M * M);

  constructor(
    readonly track: Track,
    readonly land: Land,
    readonly kit: Sectors,
    readonly flora: Flora,
    readonly lights: Lights,
    readonly style: WorldStyle,
    readonly signs: SignSpot[],
    readonly signDefs: SignDef[],
    seed: number,
    /** 1 = everything, less on weaker settings */
    readonly amount: number,
  ) {
    this.rng = makeRng(seed * 101 + 3);
    this.edge = track.halfWidth + CURB_W;
  }

  // ---------------------------------------------------------------- room

  private cells(x: number, z: number, r: number, fn: (i: number) => void) {
    const a = (v: number) => Math.max(0, Math.min(M - 1, Math.floor((v + HALF) / G)));
    for (let k = a(z - r); k <= a(z + r); k++) for (let i = a(x - r); i <= a(x + r); i++) fn(k * M + i);
  }

  free(x: number, z: number, r: number, gap = 2) {
    const inside = Math.max(Math.abs(x), Math.abs(z)) < HALF - r;
    if (inside) {
      // (the distance is kept every 4 m: the corners of a house count)
      if (this.land.roadDist(x, z) < r + gap + CELL / 2) return false;
      let ok = true;
      this.cells(x, z, r - 1, (i) => (ok &&= !this.used[i]));
      if (!ok) return false;
    }
    return this.land.shoreDist(x, z) > r + 2;
  }

  take(x: number, z: number, r: number) {
    if (Math.max(Math.abs(x), Math.abs(z)) < HALF) this.cells(x, z, r - 1, (i) => (this.used[i] = 1));
  }

  /** places behind the walls on both sides, every `step` metres; `off`: from the wall */
  along(step: number, off: number, fn: (s: Spot & { d: number; side: number }) => void, from = 0) {
    const tr = this.track;
    if (tr.oval) {
      const n = Math.round(840 / step);
      for (let i = 0; i < n; i++) {
        const a = ((i + from / step) / n) * Math.PI * 2;
        const x = Math.cos(a) * (tr.oval.a + off);
        const z = Math.sin(a) * (tr.oval.b + off);
        fn({ x, z, yaw: Math.atan2(-Math.cos(a) / tr.oval.a, -Math.sin(a) / tr.oval.b), d: i * step, side: 1 });
      }
      return;
    }
    for (let d = from; d < tr.length - step / 2; d += step)
      for (const side of [-1, 1]) {
        const i = Math.round(d / 2) % tr.samples.length;
        const s = tr.samples[i];
        const lat = side * (this.edge + tr.extraAt(i, side) + off);
        fn({ x: s.x + s.nx * lat, z: s.z + s.nz * lat, yaw: Math.atan2(-s.nx * side, -s.nz * side), d, side });
      }
  }

  /** a free place for something large with a view from the road */
  spot(r: number, near = 6, far = 130): Spot | null {
    let best: Spot | null = null;
    let bd = Infinity;
    for (let i = 0; i < 500; i++) {
      const x = this.rng.range(-HALF + r + 20, HALF - r - 20);
      const z = this.rng.range(-HALF + r + 20, HALF - r - 20);
      const d = this.land.roadDist(x, z);
      if (d < r + near || d >= bd || !this.free(x, z, r, near)) continue;
      const { lo, hi } = this.land.uneven(x, z, r * 0.8);
      if (hi - lo > 4 + r * 0.22) continue;
      bd = d;
      best = { x, z, yaw: this.towards(x, z) };
      if (d < r + far * 0.3) break;
    }
    if (best && bd < r + far) {
      this.take(best.x, best.z, r);
      return best;
    }
    return null;
  }

  towards(x: number, z: number) {
    if (this.track.oval) return Math.atan2(-x, -z);
    const s = this.track.samples[this.track.projectMain(x, z).index];
    return Math.atan2(s.x - x, s.z - z);
  }

  /** a brush at a place, standing on its lowest ground; `sink`: the foundation reaches down to it */
  at(x: number, z: number, yaw: number, reach: Reach = 'far', r = 0): Brush {
    const y = r ? this.land.uneven(x, z, r).hi : this.land.height(x, z);
    return this.kit.at(x, y, z, yaw, reach);
  }

  // ---------------------------------------------------------------- plants

  plant(s: Species, x: number, z: number, size: number, colors: string[], wide = 1) {
    const r = this.rng;
    const c = bytes(r.pick(colors));
    const l = r.range(0.86, 1.14);
    this.flora.add(s, x, this.land.height(x, z) - 0.1, z, size * r.range(0.8, 1.25), r.range(0, 6.28), r.next(), [c[0] * l, c[1] * l, c[2] * l].map((v) => Math.min(255, v)) as [number, number, number], wide);
  }

  // ---------------------------------------------------------------- houses

  /** a house of several floors; returns its height */
  house(x: number, z: number, yaw: number, w: number, d: number, h: number, o: HouseLook) {
    const r = this.rng;
    const { lights, style } = this;
    const { lo, hi } = this.land.uneven(x, z, Math.max(w, d) * 0.42);
    const b = this.kit.at(x, hi, z, yaw);
    const floor = o.floor ?? 3.4;
    b.seed(r.int(1, 255));
    const deep = hi - lo + 0.6;
    b.paint(style.pave, SURF.concrete).box(0, -deep, 0, w + 0.6, deep + 0.15, d + 0.6, { uv: 0.4 });
    let y = 0.15;
    const cols = Math.max(2, Math.round(Math.max(w, d) / 3.4));
    if (o.shop) {
      b.paint(r.pick(['#c8473c', '#2f7fa8', '#3c8a5c', '#d89a2c', '#8a4a8c', '#e8e2d6']), SURF.shop).box(0, y, 0, w, 4.6, d, { cols, rows: 1 });
      y += 4.6;
      if (style.night) {
        const p = b.world(0, 0, d / 2 + 4);
        lights.lamp(p[0], p[2], w * 0.75, 0.34, '#ffb46a');
      }
    }
    const rows = Math.max(1, Math.round((h - y) / floor));
    const top = rows * floor;
    b.paint(o.color, o.surf).box(0, y, 0, w, top, d, { cols, rows, du: r.int(0, 3), dv: r.int(0, 3), top: false });
    y += top;
    const rc = o.roofColor ?? '#8d8a86';
    if (o.roof === 'gable') {
      b.paint(rc, SURF.tiles).gable(0, y, 0, w, w * 0.36, d, 0.7);
      b.paint(o.color, SURF.concrete).gableEnds(0, y, 0, w, w * 0.36, d);
    } else if (o.roof === 'hip') b.paint(rc, SURF.tiles).hip(0, y, 0, w, Math.min(w, d) * 0.32, d, Math.max(0, d - w), 0.7);
    else {
      b.paint(rc, SURF.concrete).box(0, y, 0, w, 0.1, d, { sides: false, uv: 0.3 });
      b.paint(o.color, SURF.concrete);
      for (const s of [-1, 1]) {
        b.box((s * (w - 0.4)) / 2, y, 0, 0.5, 0.9, d + 0.1);
        b.box(0, y, (s * (d - 0.4)) / 2, w, 0.9, 0.5);
      }
      if (o.roof === 'crown') {
        b.paint(o.color, o.surf).box(0, y, 0, w * 0.66, 7, d * 0.66, { cols: Math.ceil(cols * 0.66), rows: 2 });
        b.paint('#8f959c').cyl(0, y + 7, 0, 0.4, 0.1, 11, 5);
        if (style.night) b.paint('#ff4030', 0, 1).ball(0, y + 18, 0, 0.5, 0.5, 0.5, 6, 4);
      } else {
        b.paint('#b4b6b8', SURF.metal);
        for (let i = r.int(1, 3); i > 0; i--) b.box(r.range(-0.3, 0.3) * w, y, r.range(-0.3, 0.3) * d, r.range(1.5, 3.5), r.range(1, 2.6), r.range(1.5, 3), { uv: 0.4 });
      }
    }
    if (style.lights > 0.3 || style.wet) lights.beside(x, z, Math.max(w, d), 0, y, style.night ? '#15151f' : '#5a5f66', 0.9);
    if (style.night) for (let i = 0; i < 6; i++) lights.beside(x + r.range(-w, w) / 2.4, z + r.range(-d, d) / 2.4, 2, i * 3 + 3, i * 3 + 5, '#8a6a3c', 0.7);
    if (o.sign) this.facadeSigns(b, x, z, w, d, y, o.sign);
    return y;
  }

  /** shining signs on the side of a house towards the road */
  private facadeSigns(b: Brush, x: number, z: number, w: number, d: number, h: number, n: number) {
    const r = this.rng;
    for (let i = 0; i < n; i++) {
      const k = r.int(0, this.signs.length - 1);
      const s = this.signs[k];
      const def = this.signDefs[k];
      if (!s) return;
      const glow = this.style.night ? 0.8 : 0.3;
      let cx: number, cy: number, sw: number, sh: number;
      b.paint('#ffffff', s.layer, glow);
      if (def.tall) {
        // upright, standing out from the wall: read from both directions
        sh = Math.min(h * 0.7, r.range(8, 15));
        sw = sh / 4;
        cx = (w / 2 - 0.4) * (i % 2 ? 1 : -1);
        cy = r.range(5, Math.max(5.5, h - sh));
        const z0 = d / 2 + 0.3;
        for (const f of [-1, 1]) {
          // (the picture lies on its side)
          const xx = cx + f * 0.2;
          const i0 = b.m.nv;
          b.m.roomV(4);
          const za = f > 0 ? z0 + sw : z0;
          const zb = f > 0 ? z0 : z0 + sw;
          b.vert(xx, cy, za, f, 0, 0, s.u1, s.v0);
          b.vert(xx, cy, zb, f, 0, 0, s.u1, s.v1);
          b.vert(xx, cy + sh, zb, f, 0, 0, s.u0, s.v1);
          b.vert(xx, cy + sh, za, f, 0, 0, s.u0, s.v0);
          b.tri(i0, i0 + 1, i0 + 2);
          b.tri(i0, i0 + 2, i0 + 3);
        }
        b.paint('#22242c').box(cx, cy - 0.1, z0 + sw / 2, 0.36, sh + 0.2, sw + 0.2);
      } else {
        sw = Math.min(w * 0.85, r.range(7, 14));
        sh = sw * 0.46;
        cx = r.range(-1, 1) * (w - sw) * 0.45;
        cy = i ? r.range(6, Math.max(6.5, h - sh - 1)) : Math.min(h - sh * 0.4, r.range(5.5, 16));
        const z0 = d / 2 + 0.35;
        b.quad([cx - sw / 2, cy, z0], [cx + sw / 2, cy, z0], [cx + sw / 2, cy + sh, z0], [cx - sw / 2, cy + sh, z0], s.u0, s.v0, s.u1, s.v1);
        b.paint('#22242c').box(cx, cy - 0.1, z0 - 0.2, sw + 0.3, sh + 0.2, 0.3);
      }
      if (this.style.night) {
        const p = b.world(cx, 0, d / 2 + 7);
        const color = def.neon ? def.fg : def.bg;
        this.lights.lamp(p[0], p[2], 17, 0.5, color);
        this.lights.beside(x, z, def.tall ? 2.5 : sw, cy, cy + sh, color);
      }
    }
  }

  // ---------------------------------------------------------------- beside the road

  /** street lamps in pairs; their light is baked onto the ground */
  lamps(kind: 'mast' | 'lantern' | 'flood', step: number) {
    const on = this.style.lights > 0.3;
    this.along(step, 2.2, ({ x, z, yaw, d }) => {
      if (this.blocked(d, x, z)) return;
      const b = this.at(x, z, yaw, 'near');
      const glow = on ? 1 : 0;
      let reach = 5;
      if (kind === 'lantern') {
        b.paint('#2c3038').cyl(0, -0.5, 0, 0.16, 0.1, 5.2, 6);
        b.beam([0, 4.6, 0], [0, 4.9, 1.3], 0.12);
        b.paint('#ffe2b0', 0, glow).lathe(0, 3.9, 1.3, [[0.16, 0], [0.34, 0.6], [0.05, 0.9]], 6);
        reach = 3;
      } else {
        const h = kind === 'flood' ? 14 : 10;
        b.paint('#8d939b', 0, 0, 0.1).cyl(0, -0.5, 0, 0.22, 0.12, h + 0.5, 6);
        b.beam([0, h - 0.1, 0], [0, h + 0.7, 4], 0.16);
        b.paint('#fff0d0', 0, glow).box(0, h + 0.52, 4.2, kind === 'flood' ? 1.6 : 0.6, 0.16, 1.5, { bottom: true });
      }
      if (!on) return;
      const p = b.world(0, 0, reach + 2);
      this.lights.lamp(p[0], p[2], kind === 'lantern' ? 14 : 21, this.style.night ? 0.62 : 0.3);
      this.lights.beside(x, z, 2.4, kind === 'lantern' ? 3.9 : 10, kind === 'lantern' ? 4.8 : 11.4, '#fff0cf');
    });
  }

  /** nothing may stand here: an opening of a shortcut, the river, a tunnel */
  blocked(d: number, x: number, z: number, margin = 3) {
    const tr = this.track;
    if (tr.oval) return false;
    if (tr.tunnelAt(d, margin) >= 0 || (tr.gap && d > tr.gap.rampStart - 6 && d < tr.gap.gapEnd + 8) || (tr.bridge && d > tr.bridge.d0 && d < tr.bridge.d1)) return true;
    return tr.shortcuts.length > 0 && !!tr.onShortcut(x, z, 3);
  }

  /** advertising boards just behind the walls */
  boards(step: number) {
    this.along(step, 3, ({ x, z, yaw, d }) => {
      if (this.blocked(d, x, z, 8) || !this.signs.length || !this.rng.chance(0.75)) return;
      const s = this.rng.pick(this.signs.filter((_, i) => !this.signDefs[i].tall));
      const b = this.at(x, z, yaw, 'near');
      b.paint('#3a3e46').box(-2.6, -0.5, -0.2, 0.2, 2.2, 0.2).box(2.6, -0.5, -0.2, 0.2, 2.2, 0.2).box(0, 1.5, -0.12, 6.8, 2.9, 0.2);
      b.paint('#ffffff', s.layer, this.style.night ? 0.7 : 0.2).quad([-3.3, 1.6, 0], [3.3, 1.6, 0], [3.3, 4.3, 0], [-3.3, 4.3, 0], s.u0, s.v0, s.u1, s.v1);
      if (this.style.night) this.lights.lamp(...this.in2(b, 0, 5), 10, 0.3, '#c8d4ff');
    }, 37);
  }

  private in2(b: Brush, x: number, z: number): [number, number] {
    const p = b.world(x, 0, z);
    return [p[0], p[2]];
  }

  /** stands with people along the start, smaller groups behind the walls elsewhere */
  crowd() {
    const r = this.rng;
    const coats = ['#d8402e', '#2f6fc0', '#f0b428', '#3c9a5c', '#e8e4dc', '#8a4a9c', '#e8762c', '#30343c', '#4ab4c8', '#d86a9c'];
    const person = (x: number, y: number, z: number, yaw: number) => {
      if (r.next() > this.amount) return;
      this.flora.add('person', x, y, z, r.range(1.15, 1.35), yaw + r.range(-0.4, 0.4), r.next(), bytes(r.pick(coats)));
    };
    this.along(30, 9, ({ x, z, yaw, d }) => {
      const start = this.track.oval ? d % 120 < 60 : d < 90 || d > this.track.length - 130;
      if (!start || !this.free(x, z, 7, -1) || this.blocked(d, x, z, 12)) return;
      this.take(x, z, 14);
      const b = this.at(x, z, yaw);
      const rows = 7;
      for (let i = 0; i < rows; i++) {
        b.paint(i % 2 ? '#b8bcc4' : '#a2a6ae', SURF.concrete).box(0, -1, 3.4 - i * 1.3, 27, 1.8 + i * 0.75, 1.3, { uv: 0.3 });
        for (let k = 0; k < 17; k++) {
          const p = b.world(-12.4 + k * 1.55, 0.8 + i * 0.75, 3.4 - i * 1.3);
          if (r.chance(0.72)) person(p[0], p[1], p[2], yaw);
        }
      }
      b.paint(this.style.curbs[0], SURF.metal).quad([-14, 9.8, 5], [14, 9.8, 5], [14, 8.6, -6.4], [-14, 8.6, -6.4], 0, 0, 12, 4);
      b.quad([-14, 8.4, -6.4], [14, 8.4, -6.4], [14, 9.6, 5], [-14, 9.6, 5], 0, 0, 12, 4);
      b.paint('#5a5e66');
      for (const s of [-13.4, 0, 13.4]) b.box(s, -1, -6, 0.35, 9.8, 0.35);
    });
    this.along(26, 2.6, ({ x, z, yaw, d }) => {
      if (this.blocked(d, x, z) || !r.chance(0.3) || !this.free(x, z, 2, -2)) return;
      for (let i = r.int(3, 7); i > 0; i--) {
        const a = r.range(-5, 5);
        const px = x + Math.cos(yaw) * a;
        const pz = z - Math.sin(yaw) * a;
        person(px, this.land.height(px, pz), pz, yaw);
      }
    }, 13);
  }
}
