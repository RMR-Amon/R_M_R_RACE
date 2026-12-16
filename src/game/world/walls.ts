/**
 * The surfaces of houses and things: one picture with many layers, drawn at the start. The colour of an
 * object is multiplied into its layer, so walls are drawn nearly white. In the layers of facades the
 * fourth channel marks the glass of the windows (it reflects the sky and can be lit at night); in the
 * layers of signs it marks what shines.
 */
import * as THREE from 'three';
import { makeRng, type Rng } from '../rng';
import type { Steps } from './steps';

const SIZE = 256;
/** windows per side of a facade layer */
export const CELLS = 4;

/** facades first: up to LAST_FACADE the fourth channel is glass */
export const SURF = {
  plain: 0,
  plaster: 1,
  glass: 2,
  panel: 3,
  brick: 4,
  office: 5,
  deco: 6,
  tokyo: 7,
  shop: 8,
  villa: 9,
  LAST_FACADE: 9,
  concrete: 10,
  planks: 11,
  tiles: 12,
  metal: 13,
  stone: 14,
  ornament: 15,
  bark: 16,
  lattice: 17,
  signs: 18,
} as const;

export const SIGN_LAYERS = 4;
const LAYERS = SURF.signs + SIGN_LAYERS;

/** signs sit in a grid of 2 × 8 wide ones per layer */
export interface SignSpot {
  layer: number;
  /** corners in texture units of the kit (0 … CELLS) */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

type Ctx = CanvasRenderingContext2D;

const grain = (c: Ctx, rng: Rng, n: number, a: number, s = 3) => {
  for (let i = 0; i < n; i++) {
    const v = rng.chance(0.5) ? 255 : 0;
    c.fillStyle = `rgba(${v},${v},${v},${rng.range(0, a)})`;
    c.fillRect(rng.range(0, SIZE), rng.range(0, SIZE), rng.range(1, s), rng.range(1, s));
  }
};

const fill = (c: Ctx, color: string) => {
  c.fillStyle = color;
  c.fillRect(0, 0, SIZE, SIZE);
};

/** a wall with windows: `draw` gets the corner of every window cell */
function facade(c: Ctx, glass: Ctx, rng: Rng, wall: string, draw: (c: Ctx, g: Ctx, x: number, y: number, s: number, i: number, k: number) => void) {
  fill(c, wall);
  grain(c, rng, 1800, 0.05);
  const s = SIZE / CELLS;
  for (let k = 0; k < CELLS; k++) for (let i = 0; i < CELLS; i++) draw(c, glass, i * s, k * s, s, i, k);
}

const pane = (c: Ctx, g: Ctx, x: number, y: number, w: number, h: number, dark = '#39434f') => {
  c.fillStyle = dark;
  c.fillRect(x, y, w, h);
  g.fillStyle = '#fff';
  g.fillRect(x, y, w, h);
};

const FACADES: Record<number, (c: Ctx, g: Ctx, rng: Rng) => void> = {
  [SURF.plaster]: (c, g, rng) =>
    facade(c, g, rng, '#f0ede6', (_, __, x, y, s) => {
      c.fillStyle = 'rgba(0,0,0,0.1)';
      c.fillRect(x, y + s - 5, s, 2);
      c.fillStyle = '#ffffff';
      c.fillRect(x + 15, y + 10, 34, 42);
      pane(c, g, x + 18, y + 13, 13, 36);
      pane(c, g, x + 33, y + 13, 13, 36);
      c.fillStyle = 'rgba(0,0,0,0.22)';
      c.fillRect(x + 13, y + 52, 38, 3);
    }),
  [SURF.glass]: (c, g, rng) =>
    facade(c, g, rng, '#8b97a4', (_, __, x, y, s, i, k) => {
      const v = (i * 7 + k * 3) % 5;
      pane(c, g, x + 1.5, y + 1.5, s - 3, s - 12, ['#4a5c6e', '#52657a', '#465668', '#566a7e', '#4c6074'][v]);
      c.fillStyle = '#75828f';
      c.fillRect(x, y + s - 10, s, 9);
    }),
  [SURF.panel]: (c, g, rng) =>
    facade(c, g, rng, '#ece6d8', (_, __, x, y, s, i) => {
      c.fillStyle = 'rgba(60,50,40,0.28)';
      c.fillRect(x, y, s, 1.6);
      c.fillRect(x, y, 1.6, s);
      if (i % 2) {
        // a balcony with a patterned front
        pane(c, g, x + 9, y + 9, 46, 26, '#3c434b');
        c.fillStyle = '#d9cfba';
        c.fillRect(x + 5, y + 35, 54, 19);
        c.strokeStyle = 'rgba(120,96,64,0.55)';
        c.lineWidth = 1.6;
        for (let q = 0; q < 4; q++) {
          c.beginPath();
          c.arc(x + 12 + q * 13.4, y + 44.5, 5.2, 0, Math.PI * 2);
          c.stroke();
        }
      } else {
        c.fillStyle = '#ffffff';
        c.fillRect(x + 12, y + 12, 40, 34);
        pane(c, g, x + 15, y + 15, 16, 28);
        pane(c, g, x + 33, y + 15, 16, 28);
      }
    }),
  [SURF.brick]: (c, g, rng) =>
    facade(c, g, rng, '#e6dcd4', (_, __, x, y, s, i, k) => {
      if (!i && !k) {
        for (let r = 0; r < SIZE / 8; r++)
          for (let q = -1; q < SIZE / 16; q++) {
            const l = 200 + rng.range(-34, 30);
            c.fillStyle = `rgb(${l},${l * 0.95},${l * 0.92})`;
            c.fillRect(q * 16 + (r % 2 ? 8 : 0) + 0.8, r * 8 + 0.8, 14.6, 6.6);
          }
      }
      c.fillStyle = '#f4f0ea';
      c.fillRect(x + 16, y + 9, 32, 44);
      pane(c, g, x + 19, y + 12, 26, 18);
      pane(c, g, x + 19, y + 32, 26, 18);
      c.fillRect(x + 13, y + 52, 38, 4);
      void s;
    }),
  [SURF.office]: (c, g, rng) =>
    facade(c, g, rng, '#e4e4e2', (_, __, x, y, s) => {
      pane(c, g, x, y + 12, s, 34, '#3f4b58');
      c.fillStyle = 'rgba(225,228,230,0.9)';
      c.fillRect(x, y + 12, 2.5, 34);
      c.fillRect(x + s / 2, y + 12, 1.5, 34);
      c.fillStyle = 'rgba(0,0,0,0.16)';
      c.fillRect(x, y + 46, s, 3);
    }),
  [SURF.deco]: (c, g, rng) =>
    facade(c, g, rng, '#fbf6f2', (_, __, x, y, s, i) => {
      // long bands over the windows, white frames
      c.fillStyle = 'rgba(255,255,255,0.95)';
      c.fillRect(x, y + 6, s, 5);
      c.fillStyle = 'rgba(70,40,70,0.2)';
      c.fillRect(x, y + 11, s, 3);
      if (i % 4 === 3) {
        // round windows
        for (const [ctx, col] of [[c, '#ffffff'], [c, '#3d4757'], [g, '#ffffff']] as const) {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(x + 32, y + 35, col === '#ffffff' && ctx === c ? 15 : 12, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        c.fillStyle = '#ffffff';
        c.fillRect(x + 11, y + 18, 42, 34);
        pane(c, g, x + 14, y + 21, 36, 28, '#3d4757');
        c.fillStyle = '#ffffff';
        c.fillRect(x + 31, y + 21, 2.4, 28);
        c.fillRect(x + 14, y + 34, 36, 2);
      }
    }),
  [SURF.tokyo]: (c, g, rng) =>
    facade(c, g, rng, '#dcdad8', (_, __, x, y, s, i, k) => {
      c.fillStyle = 'rgba(40,40,50,0.18)';
      for (let q = 0; q < s; q += 8) c.fillRect(x, y + q, s, 0.8);
      pane(c, g, x + 7, y + 9, 50, 27, '#333c49');
      c.fillStyle = '#c9ccd2';
      c.fillRect(x + 31, y + 9, 2, 27);
      // the railing of a balcony, an air conditioner here and there
      c.fillStyle = '#aab0ba';
      c.fillRect(x + 3, y + 38, 58, 3);
      for (let q = 5; q < 60; q += 5) c.fillRect(x + q, y + 40, 1.4, 14);
      if ((i + k * 2) % 3 === 0) {
        c.fillStyle = '#f2f2f0';
        c.fillRect(x + 38, y + 42, 17, 13);
        c.fillStyle = '#777d86';
        c.beginPath();
        c.arc(x + 44, y + 48.5, 4.6, 0, Math.PI * 2);
        c.fill();
      }
    }),
  [SURF.shop]: (c, g, rng) =>
    facade(c, g, rng, '#dcdcdc', (_, __, x, y, s, i) => {
      // display windows under an awning
      pane(c, g, x + 3, y + 18, s - 6, 42, '#4a4640');
      c.fillStyle = '#eeeeee';
      c.fillRect(x, y, s, 14);
      for (let q = 0; q < s; q += 16) {
        c.fillStyle = (q / 16) % 2 ? '#ffffff' : ['#d8d8d8', '#c6c6c6'][i % 2];
        c.fillRect(x + q, y + 6, 16, 12);
      }
      c.fillStyle = '#8a8680';
      c.fillRect(x, y + 60, s, 4);
      if (i % 2) c.fillRect(x + 28, y + 18, 3, 42);
    }),
  [SURF.villa]: (c, g, rng) =>
    facade(c, g, rng, '#f4eee2', (_, __, x, y, s, i) => {
      c.fillStyle = '#8c6a4a';
      c.fillRect(x + 15, y + 14, 8, 36);
      c.fillRect(x + 42, y + 14, 8, 36);
      c.fillStyle = '#ffffff';
      c.fillRect(x + 23, y + 12, 19, 40);
      pane(c, g, x + 25, y + 14, 15, 17, '#46494a');
      pane(c, g, x + 25, y + 33, 15, 17, '#46494a');
      if (i % 2) {
        // flower boxes
        c.fillStyle = '#a8503c';
        c.fillRect(x + 18, y + 51, 28, 4);
        for (let q = 0; q < 14; q++) {
          c.fillStyle = rng.pick(['#e0506a', '#f2f0e8', '#5c8a3c', '#d8382e']);
          c.fillRect(x + 18 + rng.range(0, 26), y + 47 + rng.range(0, 4), 3, 3);
        }
      }
      void s;
    }),
};

const PLAIN: Record<number, (c: Ctx, rng: Rng) => void> = {
  [SURF.plain]: (c) => fill(c, '#ffffff'),
  [SURF.concrete]: (c, rng) => {
    fill(c, '#e9e7e3');
    grain(c, rng, 5200, 0.09, 4);
    for (let i = 0; i < 26; i++) {
      c.fillStyle = `rgba(60,56,50,${rng.range(0.03, 0.09)})`;
      const x = rng.range(0, SIZE);
      c.fillRect(x, 0, rng.range(2, 12), rng.range(40, SIZE));
    }
    c.fillStyle = 'rgba(40,38,36,0.32)';
    for (const p of [0, 128]) {
      c.fillRect(p, 0, 2, SIZE);
      c.fillRect(0, p, SIZE, 2);
    }
  },
  [SURF.planks]: (c, rng) => {
    fill(c, '#e8e2da');
    for (let i = 0; i < 16; i++) {
      const l = 205 + rng.range(-32, 32);
      c.fillStyle = `rgb(${l},${l * 0.97},${l * 0.93})`;
      c.fillRect(0, i * 16, SIZE, 15);
      for (let k = 0; k < 14; k++) {
        c.fillStyle = `rgba(60,40,20,${rng.range(0.04, 0.16)})`;
        c.fillRect(rng.range(0, SIZE), i * 16 + rng.range(1, 13), rng.range(20, 120), 1);
      }
      c.fillStyle = 'rgba(30,20,10,0.5)';
      c.fillRect(0, i * 16 + 15, SIZE, 1.4);
    }
  },
  [SURF.tiles]: (c, rng) => {
    fill(c, '#cfcac6');
    for (let r = 0; r < 16; r++)
      for (let q = -1; q < 16; q++) {
        const l = 214 + rng.range(-34, 30);
        const x = q * 16 + (r % 2 ? 8 : 0);
        c.fillStyle = `rgb(${l},${l},${l})`;
        c.beginPath();
        c.arc(x + 8, r * 16 + 8, 8, 0, Math.PI);
        c.rect(x + 0.5, r * 16, 15, 8);
        c.fill();
        c.fillStyle = 'rgba(30,20,20,0.34)';
        c.fillRect(x, r * 16, 1.4, 12);
      }
    c.fillStyle = 'rgba(20,14,12,0.28)';
    for (let r = 0; r < 16; r++) c.fillRect(0, r * 16, SIZE, 2);
  },
  [SURF.metal]: (c, rng) => {
    for (let x = 0; x < SIZE; x += 16) {
      const g = c.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, '#b4b4b4');
      g.addColorStop(0.3, '#ffffff');
      g.addColorStop(0.55, '#f2f2f2');
      g.addColorStop(0.8, '#a6a6a6');
      g.addColorStop(1, '#b4b4b4');
      c.fillStyle = g;
      c.fillRect(x, 0, 16, SIZE);
    }
    for (let i = 0; i < 40; i++) {
      c.fillStyle = `rgba(110,60,30,${rng.range(0.02, 0.1)})`;
      c.fillRect(rng.range(0, SIZE), rng.range(0, SIZE), rng.range(2, 8), rng.range(10, 70));
    }
  },
  [SURF.stone]: (c, rng) => {
    fill(c, '#8e8a84');
    for (let r = 0; r < 8; r++) {
      let x = -rng.range(0, 30);
      while (x < SIZE) {
        const w = rng.range(26, 54);
        const l = 208 + rng.range(-44, 34);
        c.fillStyle = `rgb(${l},${l * 0.985},${l * 0.96})`;
        c.beginPath();
        c.roundRect(x + 1.5, r * 32 + 1.5, w - 3, 29, 6);
        c.fill();
        x += w;
      }
    }
    grain(c, rng, 3000, 0.1, 4);
  },
  [SURF.ornament]: (c) => {
    // stars and crosses: the tiles of an oriental building
    fill(c, '#ffffff');
    const s = 64;
    for (let k = 0; k < 4; k++)
      for (let i = 0; i < 4; i++) {
        const x = i * s + s / 2;
        const y = k * s + s / 2;
        c.fillStyle = '#7fb4c8';
        for (const t of [0, Math.PI / 4]) {
          c.save();
          c.translate(x, y);
          c.rotate(t);
          c.fillRect(-19, -19, 38, 38);
          c.restore();
        }
        c.fillStyle = '#2f6f9a';
        for (const t of [0, Math.PI / 4]) {
          c.save();
          c.translate(x, y);
          c.rotate(t);
          c.fillRect(-12, -12, 24, 24);
          c.restore();
        }
        c.fillStyle = '#f2d489';
        c.beginPath();
        c.arc(x, y, 6, 0, Math.PI * 2);
        c.fill();
        c.strokeStyle = '#4a94b4';
        c.lineWidth = 3;
        c.strokeRect(i * s, k * s, s, s);
      }
  },
  [SURF.bark]: (c, rng) => {
    fill(c, '#cfc6bc');
    for (let i = 0; i < 420; i++) {
      c.fillStyle = rng.chance(0.6) ? `rgba(50,36,24,${rng.range(0.08, 0.34)})` : `rgba(255,250,240,${rng.range(0.05, 0.25)})`;
      c.fillRect(rng.range(0, SIZE), rng.range(-20, SIZE), rng.range(1, 5), rng.range(12, 70));
    }
  },
  [SURF.lattice]: (c) => {
    fill(c, '#ffffff');
    c.strokeStyle = 'rgba(20,20,24,0.55)';
    c.lineWidth = 7;
    for (let i = -4; i < 8; i++) {
      c.beginPath();
      c.moveTo(i * 64, 0);
      c.lineTo(i * 64 + SIZE, SIZE);
      c.moveTo(i * 64 + SIZE, 0);
      c.lineTo(i * 64, SIZE);
      c.stroke();
    }
  },
};

export interface SignDef {
  text: string;
  bg: string;
  fg: string;
  /** the letters shine by themselves (neon) instead of the whole board */
  neon?: boolean;
  /** letters one under the other, for an upright sign */
  tall?: boolean;
}

export class WallTextures {
  texture!: THREE.DataArrayTexture;
  readonly signs: SignSpot[] = [];

  constructor(
    private readonly defs: SignDef[],
    private readonly seed: number,
  ) {}

  /** draws all walls and boards: `texture` and `signs` are there afterwards */
  *paint(): Steps {
    const { defs, seed } = this;
    const bytes = SIZE * SIZE * 4;
    const data = new Uint8Array(bytes * LAYERS);
    const canvas = () => {
      const el = document.createElement('canvas');
      el.width = el.height = SIZE;
      return el.getContext('2d', { willReadFrequently: true })!;
    };
    const c = canvas();
    const g = canvas();
    const put = (layer: number, masked: boolean) => {
      const px = c.getImageData(0, 0, SIZE, SIZE).data;
      const mask = masked ? g.getImageData(0, 0, SIZE, SIZE).data : null;
      const at = layer * bytes;
      // rows upside down: v runs up the wall
      for (let y = 0; y < SIZE; y++) {
        const from = y * SIZE * 4;
        const to = at + (SIZE - 1 - y) * SIZE * 4;
        for (let i = 0; i < SIZE * 4; i += 4) {
          data[to + i] = px[from + i];
          data[to + i + 1] = px[from + i + 1];
          data[to + i + 2] = px[from + i + 2];
          data[to + i + 3] = mask ? mask[from + i] : 0;
        }
      }
    };
    const clearMask = () => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, SIZE, SIZE);
    };
    for (let l = 0; l < SURF.signs; l++) {
      const rng = makeRng(seed + l * 31);
      if (FACADES[l]) {
        clearMask();
        FACADES[l](c, g, rng);
        put(l, true);
      } else {
        PLAIN[l](c, rng);
        put(l, false);
      }
      yield;
    }
    // ---- signs: 8 boards per layer, each 128 × 64 (upright ones: 64 × 128)
    const W = 128;
    const H = 64;
    for (let layer = 0; layer < SIGN_LAYERS; layer++) {
      fill(c, '#222222');
      clearMask();
      for (let k = 0; k < 8; k++) {
        const def = defs[layer * 8 + k];
        if (!def) break;
        const x = (k % 2) * W;
        const y = Math.floor(k / 2) * H;
        this.drawSign(c, g, def, x, y, W, H);
        const m = 1.5;
        const u = (p: number) => (p / SIZE) * CELLS;
        this.signs.push({ layer: SURF.signs + layer, u0: u(x + m), u1: u(x + W - m), v0: u(SIZE - (y + H - m)), v1: u(SIZE - (y + m)) });
      }
      put(SURF.signs + layer, true);
      yield;
    }
    this.texture = new THREE.DataArrayTexture(data, SIZE, SIZE, LAYERS);
    this.texture.format = THREE.RGBAFormat;
    this.texture.type = THREE.UnsignedByteType;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.wrapS = this.texture.wrapT = THREE.RepeatWrapping;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.anisotropy = 4;
    this.texture.needsUpdate = true;
  }

  private drawSign(c: Ctx, g: Ctx, d: SignDef, x: number, y: number, w: number, h: number) {
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.fillStyle = d.bg;
    c.fillRect(x, y, w, h);
    g.fillStyle = d.neon ? '#202020' : '#b0b0b0';
    g.fillRect(x, y, w, h);
    const both = [c, g];
    for (const t of both) {
      t.textAlign = 'center';
      t.textBaseline = 'middle';
      t.save();
      t.translate(x + w / 2, y + h / 2);
      // an upright sign lies on its side in the picture
      if (d.tall) t.rotate(-Math.PI / 2);
      t.restore();
    }
    if (d.neon) {
      for (const t of both) {
        t.strokeStyle = t === c ? d.fg : '#ffffff';
        t.lineWidth = 3.5;
        t.strokeRect(x + 6, y + 6, w - 12, h - 12);
      }
    }
    const letters = [...d.text];
    if (d.tall) {
      // turned by a quarter: the kit draws it upright
      const step = (w - 18) / letters.length;
      const size = Math.min(46, step * 1.06);
      letters.forEach((ch, i) => {
        for (const t of both) {
          t.save();
          t.translate(x + 9 + step * (i + 0.5), y + h / 2);
          t.rotate(-Math.PI / 2);
          t.font = `900 ${size}px "Arial Black", "Yu Gothic UI", "Noto Sans JP", "Meiryo", Arial, sans-serif`;
          t.fillStyle = t === c ? d.fg : '#ffffff';
          t.fillText(ch, 0, 2);
          t.restore();
        }
      });
    } else {
      let size = 46;
      const font = (s: number) => `900 ${s}px "Arial Black", "Yu Gothic UI", "Noto Sans JP", "Meiryo", Arial, sans-serif`;
      c.font = font(size);
      const wide = c.measureText(d.text).width;
      if (wide > w - 22) size *= (w - 22) / wide;
      for (const t of both) {
        t.font = font(size);
        t.fillStyle = t === c ? d.fg : '#ffffff';
        t.fillText(d.text, x + w / 2, y + h / 2 + 2);
      }
    }
    c.restore();
  }

  dispose() {
    // (missing when the race was left before everything was drawn)
    (this.texture as THREE.DataArrayTexture | undefined)?.dispose();
  }
}
