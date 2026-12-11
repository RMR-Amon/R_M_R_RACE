/** The buildings a place is known by, and the larger things that only stand in one kind of place. */
import type { Brush, P2, P3 } from './kit';
import type { Site } from './site';
import { SURF } from './walls';

export type Landmark = {
  /** room it needs (radius, m) */
  r: number;
  /** at most this far behind the walls */
  far?: number;
  draw: (b: Brush, s: Site) => void;
};

const circle = (n: number, r: number, turn = 0): P2[] => Array.from({ length: n }, (_, i) => [Math.sin(turn + (i / n) * Math.PI * 2) * r, Math.cos(turn + (i / n) * Math.PI * 2) * r]);

/** a mast of four legs that meet, with cross-braces */
function lattice(b: Brush, w0: number, w1: number, y0: number, y1: number, n: number, t: number) {
  const at = (i: number, sx: number, sz: number): P3 => {
    const k = i / n;
    const w = w1 + (w0 - w1) * (1 - k) ** 1.7;
    return [sx * w, y0 + (y1 - y0) * k, sz * w];
  };
  for (let i = 0; i < n; i++)
    for (const [a, c, e, f] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
      b.beam(at(i, a, c), at(i + 1, a, c), t);
      b.beam(at(i, a, c), at(i + 1, e, f), t * 0.5);
      b.beam(at(i, e, f), at(i + 1, a, c), t * 0.5);
      b.beam(at(i + 1, a, c), at(i + 1, e, f), t * 0.6);
    }
}

const dome = (b: Brush, x: number, y: number, z: number, r: number, h: number, seg = 20) =>
  b.lathe(x, y, z, [0, 0.2, 0.4, 0.6, 0.78, 0.92, 1].map((t) => [r * Math.cos((t * Math.PI) / 2) ** 0.8 + 0.02, Math.sin((t * Math.PI) / 2) * h] as P2), seg, { cols: 24, rows: 6 });

const shine = (s: Site) => (s.style.lights > 0.3 ? 1 : 0);

export const LANDMARKS: Record<string, Landmark> = {
  // ---- Tashkent
  tvTower: {
    r: 24,
    draw: (b, s) => {
      b.paint('#d8dade', SURF.concrete);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        b.beam([Math.sin(a) * 21, 0, Math.cos(a) * 21], [Math.sin(a) * 2.4, 52, Math.cos(a) * 2.4], 2.2, 2.2);
      }
      b.lathe(0, 0, 0, [[6, 0], [4.6, 20], [3.8, 60], [3.2, 96]], 12);
      b.paint('#4a86a8', SURF.office).lathe(0, 56, 0, [[3.8, 0], [10, 4], [10.5, 8], [7, 11], [3.6, 12]], 18, { cols: 20, rows: 3 });
      b.paint('#e8eaee').lathe(0, 96, 0, [[4.4, 0], [4.4, 4], [1.8, 6], [1.4, 34], [0.5, 36], [0.3, 66]], 8);
      for (const y of [102, 118, 134]) b.paint('#e03a30', 0, 0.3 + 0.5 * shine(s)).cyl(0, y, 0, 1.9, 1.8, 3, 8);
    },
  },
  chorsu: {
    r: 32,
    draw: (b) => {
      b.paint('#e6dcc4', SURF.stone).cyl(0, -1, 0, 30, 30, 8, 24, { cols: 50, rows: 2 });
      b.paint('#ffffff', SURF.ornament).cyl(0, 7, 0, 30.4, 30.4, 2.6, 24, { cols: 60, rows: 1, top: false });
      b.paint('#3fb0c8', SURF.ornament);
      dome(b, 0, 9.4, 0, 29, 16, 28);
      b.paint('#e8c65a', 0, 0, 0.3).lathe(0, 25, 0, [[2.4, 0], [1.6, 1.6], [0.3, 4]], 10);
      for (const a of [0, 1.57, 3.14, 4.71]) {
        const x = Math.sin(a) * 29, z = Math.cos(a) * 29;
        b.paint('#e6dcc4', SURF.stone).box(x, -1, z, 9, 12, 9, { uv: 0.4 });
        b.paint('#3fb0c8', SURF.ornament);
        dome(b, x, 11, z, 4.4, 4.4, 12);
      }
    },
  },
  minor: {
    r: 34,
    draw: (b) => {
      b.paint('#f4f2ec', SURF.concrete).box(0, -1, 0, 44, 13, 30, { uv: 0.2 });
      b.paint('#ffffff', SURF.ornament).box(0, 0, 15.6, 15, 18, 2, { cols: 20, rows: 16 });
      b.paint('#24506e').box(0, 0, 16.7, 8, 11, 0.4);
      b.paint('#f4f2ec').cyl(0, 12, 0, 10, 10, 5, 20);
      b.paint('#46b4d0', SURF.ornament);
      dome(b, 0, 17, 0, 10.4, 13);
      for (const x of [-25, 25]) {
        b.paint('#f4f2ec', SURF.concrete).cyl(x, -1, 13, 2, 1.4, 38, 12);
        b.paint('#46b4d0', SURF.ornament).cyl(x, 30, 13, 2.2, 2.2, 1.6, 12);
        dome(b, x, 37, 13, 1.7, 3, 10);
      }
      for (let i = -3; i <= 3; i++) if (i) b.paint('#d8d2c4').box(i * 6, 0, 15.4, 2.6, 9, 0.8);
    },
  },
  hotel: {
    r: 34,
    draw: (b) => {
      // an open book of concrete lace
      for (const s of [-1, 1]) {
        const a: P2 = [0, 6], c: P2 = [s * 34, -6];
        const pts: P2[] = s > 0 ? [a, c, [c[0], c[1] - 12], [0, -7]] : [a, [0, -7], [c[0], c[1] - 12], c];
        b.paint('#e2d4b4', SURF.panel).prism(pts, 5, 52, { cols: 44, rows: 15 });
      }
      b.paint('#b8a888', SURF.shop).box(0, -0.5, 4, 48, 5.6, 22, { cols: 14, rows: 1 });
    },
  },
  // ---- Tokyo
  tokyoTower: {
    r: 27,
    draw: (b, s) => {
      b.paint('#f04a28', 0, 0.16 * shine(s));
      lattice(b, 23, 5, 0, 60, 5, 1.6);
      b.paint('#f2f2f0', SURF.office, 0.1).box(0, 58, 0, 17, 7, 17, { cols: 8, rows: 2, bottom: true });
      b.paint('#f04a28', 0, 0.16 * shine(s));
      lattice(b, 5, 1.4, 65, 108, 5, 0.9);
      b.paint('#f2f2f0', 0, 0.3 * shine(s)).cyl(0, 100, 0, 4, 4, 4, 10);
      b.paint('#f04a28', 0, 0.3 * shine(s)).cyl(0, 104, 0, 0.9, 0.3, 34, 6);
      for (const [x, z] of [[14, 14], [-14, 14], [14, -14], [-14, -14]]) s.lights.lamp(...flat(b, x, z), 34, 0.5, '#ff6a3a');
    },
  },
  pagoda: {
    r: 14,
    draw: (b, s) => {
      b.paint('#8d8a84', SURF.stone).box(0, -1, 0, 17, 2.4, 17, { uv: 0.4 });
      let y = 1.4;
      for (let i = 0; i < 5; i++) {
        const w = 11 - i * 1.5;
        b.paint('#b8352a', SURF.planks).box(0, y, 0, w, 3.4, w, { uv: 0.4 });
        b.paint('#ffdca0', 0, 0.5 * shine(s)).box(0, y + 0.8, 0, w + 0.06, 1.6, w * 0.5, { top: false }).box(0, y + 0.8, 0, w * 0.5, 1.6, w + 0.06, { top: false });
        y += 3.4;
        b.paint('#3c4650', SURF.tiles).hip(0, y - 0.3, 0, w, 2.5, w, 0, 2.5, 0.5);
        y += 1.4;
      }
      b.paint('#d8a83c', 0, 0, 0.3).cyl(0, y, 0, 0.3, 0.08, 8, 6);
    },
  },
  shrine: {
    r: 13,
    draw: (b) => {
      b.paint('#d83a28');
      for (const s of [-1, 1]) b.cyl(s * 7, -0.5, 0, 0.8, 0.65, 13, 10);
      b.box(0, 9.4, 0, 15, 0.9, 0.8, { bottom: true });
      b.beam([-9.4, 13.4, 0], [0, 12.6, 0], 1.4, 1).beam([0, 12.6, 0], [9.4, 13.4, 0], 1.4, 1);
      b.paint('#22242a').beam([-9.9, 14.3, 0], [0, 13.4, 0], 1.8, 0.6).beam([0, 13.4, 0], [9.9, 14.3, 0], 1.8, 0.6);
    },
  },
  // ---- Dubai
  needle: {
    r: 34,
    far: 220,
    draw: (b) => {
      let y = 0;
      for (let i = 0; i < 15; i++) {
        const w = 13 - i * 0.72;
        for (let k = 0; k < 3; k++) {
          // the three wings end one after the other
          const reach = Math.max(0, 25 - Math.floor((i + k / 3) * 2.1));
          const a = (k / 3) * Math.PI * 2;
          if (reach < 2) continue;
          const c = Math.cos(a), n = Math.sin(a);
          const q = (u: number, v: number): P2 => [n * v + c * u, c * v - n * u];
          b.paint('#c8d4de', SURF.glass, 0, 0.15).prism([q(-w / 2, 0), q(w / 2, 0), q(w * 0.36, reach), q(-w * 0.36, reach)], y, 18, { cols: 24, rows: 5 });
        }
        b.paint('#dfe6ec', SURF.glass, 0, 0.15).cyl(0, y, 0, w * 0.55, w * 0.53, 18, 12, { cols: 14, rows: 5 });
        y += 18;
      }
      b.paint('#e6ecf0', 0, 0, 0.4).cyl(0, y, 0, 1.8, 0.2, 74, 8);
    },
  },
  sail: {
    r: 26,
    draw: (b) => {
      const n = 14;
      const H = 92;
      const bow = (t: number) => 20 * Math.sin(Math.min(1, t * 0.92 + 0.14) * Math.PI) ** 0.8 * (1 - t * 0.35) + 1.5;
      for (let i = 0; i < n; i++) {
        const t = i / n, u = (i + 1) / n;
        const y0 = t * H, y1 = u * H;
        const a = bow(t), c = bow(u);
        b.paint('#ffffff');
        b.quad([-11, y0, 0], [0, y0, a], [0, y1, c], [-11, y1, 0]).quad([0, y0, a], [11, y0, 0], [11, y1, 0], [0, y1, c]);
        b.paint('#8fb4cc', SURF.glass, 0, 0.1).quad([11, y0, 0], [0, y0, -12], [0, y1, -12], [11, y1, 0], 0, t * 24, 6, u * 24).quad([0, y0, -12], [-11, y0, 0], [-11, y1, 0], [0, y1, -12], 0, t * 24, 6, u * 24);
      }
      b.paint('#e8eef2').beam([0, 0, 21], [0, H + 6, 1], 1.2).beam([0, H, 0], [0, H + 24, -1], 0.8);
      b.paint('#e8eef2').cyl(0, H - 12, -15, 7, 8, 1.2, 16, { bottom: true });
    },
  },
  frame: {
    r: 26,
    draw: (b) => {
      b.paint('#d8ac48', SURF.lattice, 0, 0.2);
      for (const s of [-1, 1]) b.box(s * 21, 0, 0, 8, 66, 7, { uv: 0.4 });
      b.box(0, 66, 0, 50, 8, 7, { uv: 0.4, bottom: true }).box(0, 0, 0, 50, 7, 7, { uv: 0.4 });
    },
  },
  twist: {
    r: 16,
    draw: (b) => {
      for (let i = 0; i < 20; i++) b.paint(i % 2 ? '#cfd8de' : '#bcc8d0', SURF.office).prism(circle(4, 13, i * 0.08), i * 4.6, 4.6, { cols: 20, rows: 1 });
    },
  },
  // ---- mountains and countryside
  chalet: {
    r: 10,
    far: 60,
    draw: (b, s) => {
      b.paint('#d8cfc0', SURF.stone).box(0, -2.5, 0, 12, 5, 11, { uv: 0.4 });
      b.paint('#9a6a42', SURF.villa).box(0, 2.5, 0, 12, 5.6, 11, { cols: 4, rows: 2, top: false });
      b.paint('#6a4a30', SURF.planks).gableEnds(0, 8.1, 0, 12, 4.4, 11).box(0, 2.6, 6.3, 12.6, 0.3, 1.9, { bottom: true, uv: 0.3 }).box(0, 3.6, 7.2, 12.6, 0.2, 0.2);
      b.paint('#4a3426', SURF.planks).gable(0, 8.1, 0, 12, 4.4, 11, 1.7, 0.25);
      b.paint('#8d8a84', SURF.stone).box(3, 9, -2, 1.3, 4.6, 1.3, { uv: 0.5 });
      if (shine(s)) s.lights.lamp(...flat(b, 0, 9), 14, 0.4, '#ffb060');
    },
  },
  cableCar: {
    r: 8,
    draw: (b) => {
      b.paint('#7c828a');
      lattice(b, 3.4, 1.4, -1, 24, 4, 0.5);
      b.box(0, 24, 0, 9, 0.8, 1.4, { bottom: true });
      for (const s of [-1, 1]) {
        b.paint('#22242a').beam([s * 4, 24.6, -170], [s * 4, 24.6, 170], 0.14);
        for (const z of [-110, -40, 45, 120]) {
          const q = z + s * 18;
          b.paint('#4a4e56').box(s * 4, 21.6, q, 0.16, 3, 0.16);
          b.paint(s > 0 ? '#d8382e' : '#2f6fc0', 0, 0, 0.12).box(s * 4, 18.8, q, 2.6, 2.8, 3.6, { bottom: true });
          b.paint('#24303c', 0, 0, 0.5).box(s * 4, 19.9, q, 2.66, 1.2, 3.66, { top: false });
        }
      }
    },
  },
  barn: {
    r: 12,
    draw: (b) => {
      b.paint('#b03a2e', SURF.planks).box(0, -2, 0, 12, 7.6, 18, { uv: 0.3 }).gableEnds(0, 5.6, 0, 12, 4.6, 18);
      b.paint('#e8e4da').box(0, 0, 9.1, 4.6, 4.4, 0.2);
      b.paint('#5c6068', SURF.metal).gable(0, 5.6, 0, 12, 4.6, 18, 0.8);
      b.paint('#c4c8ce', SURF.metal).cyl(10, -2, -4, 2.8, 2.8, 13, 12, { cols: 10 });
      dome(b, 10, 11, -4, 2.8, 1.8, 12);
    },
  },
  windmill: {
    r: 12,
    draw: (b) => {
      b.paint('#eef0f2').cyl(0, -2, 0, 1.6, 0.8, 50, 10).box(0, 47, 0.8, 1.8, 2, 5);
      for (let i = 0; i < 3; i++) {
        const a = i * 2.094 + 0.4;
        b.beam([0, 48, 3.6], [Math.sin(a) * 25, 48 + Math.cos(a) * 25, 3.6], 1.5, 0.3);
      }
    },
  },
  balloon: {
    r: 9,
    far: 260,
    draw: (b, s) => {
      const h = s.rng.range(34, 75);
      const c = s.rng.pick([['#e8482e', '#f8c23c'], ['#2f7fd0', '#f2f2ee'], ['#8a4ab4', '#f48cb4'], ['#2fa06a', '#f4e04c']]);
      const prof: P2[] = [[1.4, 0], [4.6, 5], [7, 10], [7.4, 14], [5.4, 18], [2.4, 19.8], [0.1, 20.2]];
      const seg = 12;
      for (let k = 0; k + 1 < prof.length; k++)
        for (let i = 0; i < seg; i++) {
          const p = (q: number, [r, y]: P2): P3 => [Math.sin((q / seg) * Math.PI * 2) * r, h + y, Math.cos((q / seg) * Math.PI * 2) * r];
          b.paint(c[i % 2], 0, 0.08).quad(p(i, prof[k]), p(i + 1, prof[k]), p(i + 1, prof[k + 1]), p(i, prof[k + 1]));
        }
      b.paint('#8a5c34', SURF.planks).box(0, h - 4.4, 0, 2, 1.6, 2, { bottom: true, uv: 0.8 });
      for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) b.beam([x, h - 2.8, z], [x * 1.1, h + 0.2, z * 1.1], 0.08);
    },
  },
  logs: {
    r: 8,
    far: 40,
    draw: (b) => {
      for (let r = 0; r < 4; r++)
        for (let i = 0; i < 6 - r; i++) {
          const x = (i - (5 - r) / 2) * 1.5, y = 0.6 + r * 1.28;
          b.paint('#7a5c40', SURF.bark);
          b.beam([x, y, -6], [x, y, 6], 1.3, 1.3);
          b.paint('#d8b484').box(x, y - 0.5, 0, 1, 1, 12.1, { top: false });
        }
    },
  },
  cabin: {
    r: 8,
    far: 60,
    draw: (b, s) => {
      b.paint('#8a6444', SURF.planks).box(0, -2, 0, 9, 5.4, 7.6, { uv: 0.35 }).gableEnds(0, 3.4, 0, 9, 3.4, 7.6);
      b.paint('#ffd890', SURF.plain, 0.3 + 0.5 * shine(s)).box(-2.4, 1, 3.9, 1.4, 1.2, 0.1).box(2.4, 1, 3.9, 1.4, 1.2, 0.1);
      b.paint('#4a3224').box(0, 0, 3.9, 1.3, 2.3, 0.12);
      b.paint('#4c5a3c', SURF.tiles).gable(0, 3.4, 0, 9, 3.4, 7.6, 1);
      b.paint('#8d8a84', SURF.stone).box(3, 4, -1, 1.1, 4, 1.1, { uv: 0.6 });
    },
  },
  // ---- desert
  arch: {
    r: 30,
    draw: (b, s) => {
      const n = 15;
      b.paint(s.style.rock, SURF.stone);
      for (let i = 0; i < n; i++) {
        const at = (k: number): P3 => [Math.cos((k / n) * Math.PI) * 22, Math.sin((k / n) * Math.PI) * 25 - 3, Math.sin(k * 1.7) * 1.4];
        const w = 11 - 4.5 * Math.sin((i / n) * Math.PI);
        b.beam(at(i), at(i + 1.15), w, w * 0.8, 0.3);
      }
    },
  },
  station: {
    r: 17,
    far: 50,
    draw: (b, s) => {
      b.paint('#e8dcc4', SURF.shop).box(0, -0.6, -9, 18, 4.8, 8, { cols: 5, rows: 1 });
      b.paint('#c8402e').box(0, 4.2, -9, 18.6, 1.1, 8.6);
      b.paint('#f2ece0').box(0, 5.2, 4, 20, 0.9, 10, { bottom: true });
      b.paint('#c8402e', 0, 0.25).box(0, 5.5, 4, 20.2, 0.34, 10.2);
      for (const x of [-7, 7]) {
        b.paint('#d8d4cc').box(x, -0.5, 4, 0.5, 5.8, 0.5);
        for (const z of [2, 6]) b.paint('#c8402e').box(x, 0, z, 1, 2, 0.8).paint('#22262c', 0, 0.1).box(x, 1.2, z, 1.04, 0.5, 0.84);
      }
      b.paint('#d8d4cc').cyl(13, -0.5, 9, 0.3, 0.3, 14, 8);
      b.paint('#f4c23c', 0, 0.5).cyl(13, 13, 9, 3, 3, 0.9, 16, { bottom: true });
      if (shine(s)) s.lights.lamp(...flat(b, 0, 4), 18, 0.8);
    },
  },
  waterTower: {
    r: 7,
    draw: (b) => {
      b.paint('#7c5c40');
      lattice(b, 3.2, 2.6, -1, 11, 2, 0.4);
      b.paint('#a8805a', SURF.planks).cyl(0, 11, 0, 3.8, 3.8, 5.4, 14, { cols: 8, rows: 2, bottom: true });
      b.paint('#6a5a4c', SURF.metal).cyl(0, 16.4, 0, 4.3, 0.1, 2.4, 14, { cols: 8 });
    },
  },
  // ---- coast, Los Angeles, Miami
  lighthouse: {
    r: 9,
    far: 200,
    draw: (b, s) => {
      for (let i = 0; i < 6; i++) b.paint(i % 2 ? '#d8382e' : '#f4f2ec').cyl(0, i * 5 - 2, 0, 4 - i * 0.34, 3.66 - i * 0.34, i ? 5 : 5, 16, { top: false });
      b.paint('#2c3038').cyl(0, 28, 0, 3, 3, 0.6, 16, { bottom: true });
      b.paint('#ffe9a8', 0, 1).cyl(0, 28.6, 0, 1.5, 1.5, 2.8, 12);
      b.paint('#d8382e').cyl(0, 31.4, 0, 2.2, 0.1, 2.2, 14);
      b.paint('#f4f2ec', SURF.villa).box(8, -2, 0, 8, 5.4, 7, { cols: 3, rows: 1 }).paint('#b8503c', SURF.tiles).hip(8, 3.4, 0, 8, 2.6, 7, 2, 0.6);
      if (shine(s)) s.lights.lamp(...flat(b, 0, 8), 24, 0.7, '#ffe0a0');
    },
  },
  wheel: {
    r: 23,
    far: 170,
    draw: (b, s) => {
      const R = 20, y = 24, n = 18;
      const at = (i: number, r: number, z: number): P3 => [Math.sin((i / n) * Math.PI * 2) * r, y + Math.cos((i / n) * Math.PI * 2) * r, z];
      const glow = 0.15 + 0.6 * shine(s);
      for (let i = 0; i < n; i++) {
        for (const z of [-1.4, 1.4]) {
          b.paint(i % 2 ? '#ff5a8c' : '#5ad0f4', 0, glow).beam(at(i, R, z), at(i + 1, R, z), 0.4);
          b.paint('#f0f2f6', 0, glow * 0.3).beam([0, y, z], at(i, R, z), 0.2);
        }
        const c = at(i, R + 1.6, 0);
        b.paint(['#e8482e', '#f4c23c', '#3aa8d8', '#5cb85c'][i % 4], 0, 0.1).box(c[0], c[1] - 1.4, 0, 2, 2, 2, { bottom: true });
      }
      b.paint('#e8eaee');
      for (const s1 of [-1, 1]) for (const z of [-3, 3]) b.beam([s1 * 11, -1, z * 1.6], [0, y, z], 0.9);
      if (shine(s)) s.lights.lamp(...flat(b, 0, 8), 34, 0.5, '#ff7ab0');
    },
  },
  letters: {
    r: 34,
    far: 320,
    draw: (b) => {
      // R _ M _ R in white boards
      b.paint('#f8f6f0', 0, 0.12);
      const H = 15;
      const bar = (x0: number, y0: number, x1: number, y1: number) => b.beam([x0, y0 * H + 2, 0], [x1, y1 * H + 2, 0], 2.3, 2.3);
      const R = (x: number) => {
        bar(x, 0, x, 1);
        bar(x, 0.93, x + 7, 0.93);
        bar(x + 7, 0.95, x + 7, 0.5);
        bar(x, 0.5, x + 7, 0.5);
        bar(x + 2.4, 0.5, x + 7.6, 0);
      };
      R(23 - 8);
      bar(8, 0, 12, 0);
      bar(-6, 0, -6, 1);
      bar(6, 0, 6, 1);
      bar(-6, 1, 0, 0.4);
      bar(0, 0.4, 6, 1);
      bar(-12, 0, -8, 0);
      R(-23);
      for (const x of [-20, -5, 5, 18]) b.paint('#6a6a66').beam([x, -6, -5], [x, 8, -0.8], 0.5);
    },
  },
  yacht: {
    r: 12,
    far: 400,
    draw: (b) => {
      b.paint('#f6f7f9', 0, 0, 0.1).prism([[-3.4, -10], [-3.4, 5], [0, 13], [3.4, 5], [3.4, -10]].reverse() as P2[], -1, 3.4);
      b.paint('#24303e', 0, 0, 0.5).box(0, 2.4, -2, 5, 1.5, 11).paint('#f6f7f9').box(0, 3.9, -2.6, 5.6, 0.4, 12).box(0, 4.3, -3, 4, 1.7, 7);
      b.paint('#d8dce2').cyl(0, 6, -3, 0.15, 0.1, 6, 5);
    },
  },
  // ---- port
  crane: {
    r: 20,
    far: 160,
    draw: (b, s) => {
      const c = s.rng.pick(['#e8842c', '#3a7fc0', '#d8402e']);
      b.paint(c);
      for (const x of [-8, 8]) for (const z of [-9, 9]) b.box(x, -1, z, 1.7, 37, 1.7);
      for (const x of [-8, 8]) b.box(x, 12, 0, 1.3, 1.6, 18, { bottom: true }).beam([x, 13, -9], [x, 34, 9], 0.8);
      b.box(-2, 36, 0, 3.4, 2.6, 66, { bottom: true }).box(2, 36, 0, 1.2, 2.6, 66, { bottom: true });
      b.box(0, 38, -3, 1.6, 16, 1.6).beam([0, 53, -3], [0, 38.6, 31], 0.5).beam([0, 53, -3], [0, 38.6, -31], 0.5);
      b.paint('#e8e8e4', SURF.office).box(0, 38.6, -15, 6, 4.4, 9, { cols: 3, rows: 1 });
      b.paint('#ff4030', 0, 1).ball(0, 54.6, -3, 0.6, 0.6, 0.6, 6, 4).ball(0, 39.6, 32, 0.5, 0.5, 0.5, 6, 4);
      for (const z of [-20, 0, 20]) {
        b.paint('#fff0d0', 0, 1).box(0, 35.7, z, 2.4, 0.3, 0.8, { bottom: true });
        s.lights.lamp(...flat(b, 0, z), 24, 0.6);
      }
    },
  },
  containers: {
    r: 15,
    far: 70,
    draw: (b, s) => {
      const r = s.rng;
      for (let x = -1; x <= 1; x++)
        for (let z = -1; z <= 1; z += 2)
          for (let y = 0, n = r.int(1, 4); y < n; y++) {
            b.paint(r.pick(['#b8402e', '#2f6a9c', '#3c8a5c', '#d89a2c', '#7c828a', '#8a4a34', '#e4e2dc']), SURF.metal);
            b.box(z * 6.6, y * 2.8 - 0.2, x * 6, 12.2, 2.75, 2.6, { uv: 0.55 }).box(z * 6.6, y * 2.8 - 0.2, x * 6 + 2.7, 12.2, 2.75, 2.6, { uv: 0.55 });
          }
    },
  },
  refinery: {
    r: 26,
    far: 160,
    draw: (b, s) => {
      const r = s.rng;
      for (let i = 0; i < 7; i++) {
        const x = (i % 4) * 11 - 17, z = i < 4 ? -8 : 9;
        const h = r.range(17, 40);
        b.paint(r.pick(['#b8bcc2', '#a89c8c', '#8d949c']), SURF.metal).cyl(x, -1, z, 2.1, 2.1, h, 10, { cols: 5, rows: 8 });
        dome(b, x, h - 1, z, 2.1, 1.6, 10);
        for (let y = 5; y < h; y += 6) {
          b.paint('#4c5058').cyl(x, y, z, 3, 3, 0.25, 10, { bottom: true });
          b.paint('#ffdca0', 0, 1).box(x + 2.8, y + 1, z, 0.35, 0.35, 0.35).box(x, y + 1, z + 2.8, 0.35, 0.35, 0.35);
        }
        if (i) b.paint('#7c6a54').beam([x, 5 + (i % 3) * 3, z], [x - 11, 5 + (i % 3) * 3, z], 0.7);
      }
      b.paint('#8d8a86', SURF.concrete).cyl(22, -1, 4, 2.6, 1.6, 62, 12, { cols: 3, rows: 8 });
      for (const y of [44, 54]) b.paint('#d8402e').cyl(22, y, 4, 2.06, 1.94, 4, 12);
      b.paint('#ff9a3c', 0, 1).lathe(22, 61, 4, [[0.9, 0], [1.9, 2.4], [1.1, 5], [0.1, 7.6]], 8);
      s.lights.lamp(...flat(b, 0, 14), 42, 0.6, '#ff9a4a');
      s.lights.lamp(...flat(b, 0, 0), 30, 0.5);
    },
  },
  tanks: {
    r: 19,
    far: 120,
    draw: (b, s) => {
      for (const [x, z] of [[-9, -7], [9, -7], [0, 9]]) {
        b.paint('#d8d6d0', SURF.metal).cyl(x, -1, z, 7.6, 7.6, 11, 20, { cols: 16, rows: 4, top: false });
        b.paint('#c4c2bc').cyl(x, 10, z, 7.8, 0.4, 1.6, 20);
        b.paint(s.style.wallColors[1]).cyl(x, 7, z, 7.66, 7.66, 1.2, 20, { top: false });
      }
    },
  },
  ship: {
    r: 45,
    far: 400,
    draw: (b, s) => {
      b.paint('#9c3428').prism([[-8, -40], [-8, 26], [0, 42], [8, 26], [8, -40]].reverse() as P2[], -2, 4);
      b.paint('#24405c').prism([[-8, -40], [-8, 26], [0, 43], [8, 26], [8, -40]].reverse() as P2[], 2, 6);
      b.paint('#eceae4', SURF.office).box(0, 8, -33, 14, 15, 8, { cols: 5, rows: 5 });
      for (let z = -24; z < 22; z += 6.6) for (let x = -1; x <= 1; x++) for (let y = 0, n = s.rng.int(1, 4); y < n; y++) b.paint(s.rng.pick(['#b8402e', '#2f6a9c', '#3c8a5c', '#d89a2c', '#e4e2dc']), SURF.metal).box(x * 5, 8 + y * 2.7, z, 4.8, 2.6, 6.2, { uv: 0.5 });
      if (shine(s)) s.lights.lamp(...flat(b, 0, 0), 50, 0.35);
    },
  },
  // ---- Snow City
  christmas: {
    r: 12,
    far: 60,
    draw: (b, s) => {
      for (let i = 0; i < 7; i++) b.paint(i % 2 ? '#1f5c38' : '#256a42').cyl(0, 2 + i * 3.4, 0, 8.4 - i * 1.15, 1.2 + (6 - i) * 0.5, 4.8, 14, { bottom: true });
      b.paint('#6a4a30').cyl(0, -1, 0, 1, 1, 4, 8);
      for (let i = 0; i < 90; i++) {
        const t = i / 90, a = i * 0.72, r = 8.2 * (1 - t) + 0.5;
        b.paint(['#ff4a3c', '#ffd24a', '#4ab8ff', '#6cf08c', '#ff7ad0'][i % 5], 0, 1).box(Math.sin(a) * r, 2.6 + t * 23.6, Math.cos(a) * r, 0.46, 0.46, 0.46);
      }
      b.paint('#ffe07a', 0, 1).ball(0, 27.6, 0, 1.2, 1.2, 1.2, 5, 3);
      s.lights.lamp(...flat(b, 0, 0), 32, 0.9, '#ffc070');
    },
  },
  church: {
    r: 18,
    draw: (b) => {
      b.paint('#e8d8b8', SURF.villa).box(0, -1, -4, 14, 12, 24, { cols: 7, rows: 2 });
      b.paint('#5a6470', SURF.tiles).gable(0, 11, -4, 14, 7, 24, 0.6);
      b.paint('#e8d8b8', SURF.stone).gableEnds(0, 11, -4, 14, 7, 24).box(0, -1, 10, 8, 26, 8, { uv: 0.3 });
      b.paint('#3c8a7c', 0, 0, 0.1).cyl(0, 25, 10, 5.6, 0.1, 17, 4, { turn: Math.PI / 4 });
      b.paint('#ffe6a0', 0, 0.9).cyl(0, 19, 14.1, 1.6, 1.6, 0.1, 12);
    },
  },
};

function flat(b: Brush, x: number, z: number): [number, number] {
  const p = b.world(x, 0, z);
  return [p[0], p[2]];
}
