/** Collects everything that shines while the world is built: for the baked light and for the mirror images on a wet road. */
import * as THREE from 'three';
import type { Track } from '../track';
import { SIDE_HEIGHT } from './roadShader';

export interface Lamp {
  x: number;
  z: number;
  /** radius of the lit patch (m) and its brightness */
  r: number;
  power: number;
  /** a colour: light of a sign; without one the white light of a lamp */
  color?: string;
}

const W = 4096;
const ROWS = 64;

export class Lights {
  readonly lamps: Lamp[] = [];
  private readonly ctx: CanvasRenderingContext2D | null;

  /** `mirrored`: the road is wet or icy, it shows what stands beside it */
  constructor(
    private readonly track: Track,
    mirrored: boolean,
  ) {
    this.ctx = null;
    if (!mirrored || track.oval) return;
    const el = document.createElement('canvas');
    el.width = W;
    el.height = ROWS * 2;
    this.ctx = el.getContext('2d');
  }

  lamp(x: number, z: number, r: number, power = 1, color?: string) {
    this.lamps.push({ x, z, r, power, color });
  }

  /** something beside the road between two heights above it, `w` metres wide */
  beside(x: number, z: number, w: number, h0: number, h1: number, color: string, alpha = 1) {
    const c = this.ctx;
    if (!c) return;
    const p = this.track.projectMain(x, z);
    const off = Math.abs(p.lat) - this.track.halfWidth;
    if (off > 70) return;
    // farther things appear lower in the mirror
    const k = Math.min(1, 24 / Math.max(6, off + 10));
    const row = (h: number) => Math.sqrt(Math.max(0, Math.min(1, (h * k) / SIDE_HEIGHT))) * (ROWS - 2) + 1;
    const top = p.lat > 0 ? ROWS : 0;
    const len = (w / this.track.length) * W;
    const u = (p.d / this.track.length) * W;
    c.globalAlpha = alpha;
    c.fillStyle = color;
    for (const o of [-W, 0, W]) c.fillRect(u - len / 2 + o, top + row(h0), Math.max(1, len), Math.max(1, row(h1) - row(h0)));
    c.globalAlpha = 1;
  }

  sides(): THREE.Texture | null {
    if (!this.ctx) return null;
    const t = new THREE.CanvasTexture(this.ctx.canvas);
    t.flipY = false;
    t.wrapS = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  }
}
