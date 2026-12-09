/**
 * Name tags over the cars: avatar, the player's name and a thin health bar (with the shield on
 * top). A tag keeps a readable size at any distance, fades out far away and hides when the car is
 * right in front of the camera (where it would cover the road). The canvas is redrawn only when the
 * shown health changes by a step, never every frame.
 */
import * as THREE from 'three';

const W = 256;
const H = 80;

export class NameTag {
  readonly sprite: THREE.Sprite;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly tex: THREE.CanvasTexture;
  private readonly mat: THREE.SpriteMaterial;
  private shown = '';
  /** world size of the tag at the reference distance */
  private readonly baseW: number;
  private readonly baseH: number;

  constructor(
    private readonly name: string,
    private readonly color: string,
    private readonly avatar: string,
    /** the tags hang on a car root that is scaled up: divide by that scale */
    carScale: number,
  ) {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.ctx = c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mat = new THREE.SpriteMaterial({ map: this.tex, depthTest: true, transparent: true });
    this.sprite = new THREE.Sprite(this.mat);
    this.baseW = 3.4 / carScale;
    this.baseH = (3.4 * H) / W / carScale;
    this.sprite.scale.set(this.baseW, this.baseH, 1);
    this.sprite.position.y = 2.85;
    this.draw(1, 0, false);
  }

  /** health and shield as fractions of the maximum health; redrawn only when the picture changes */
  setHealth(hp: number, shield: number, disabled: boolean) {
    this.draw(hp, shield, disabled);
  }

  private draw(hp: number, shield: number, disabled: boolean) {
    const h = Math.round(Math.max(0, Math.min(1, hp)) * 40);
    const s = Math.round(Math.max(0, Math.min(1, shield)) * 40);
    const key = `${h},${s},${disabled ? 1 : 0}`;
    if (key === this.shown) return;
    this.shown = key;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(0,0,0,0.58)';
    ctx.beginPath();
    ctx.roundRect(6, 4, W - 12, 52, 24);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = this.color;
    ctx.stroke();
    ctx.font = '30px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(this.avatar || '🏎️', 34, 32);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 27px Nunito, Arial, sans-serif';
    let name = this.name;
    while (name.length > 3 && ctx.measureText(name).width > W - 76) name = name.slice(0, -2) + '…';
    ctx.fillText(name, 58, 32);
    // health bar under the name
    const x = 24;
    const y = 62;
    const w = W - 48;
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.beginPath();
    ctx.roundRect(x - 3, y - 3, w + 6, 16, 8);
    ctx.fill();
    const k = h / 40;
    ctx.fillStyle = disabled ? '#6b7280' : k > 0.5 ? '#22c55e' : k > 0.25 ? '#facc15' : '#ef4444';
    if (k > 0) {
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(6, w * k), 10, 5);
      ctx.fill();
    }
    if (s > 0) {
      ctx.fillStyle = 'rgba(56,189,248,0.9)';
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(6, (w * s) / 40), 4, 2);
      ctx.fill();
    }
    this.tex.needsUpdate = true;
  }

  /**
   * Size and visibility for the camera distance (m): readable far away, out of the way up close,
   * faded out beyond FAR.
   */
  place(dist: number) {
    const NEAR = 14;
    const FAR = 150;
    if (dist < NEAR || dist > FAR) {
      this.sprite.visible = false;
      return;
    }
    this.sprite.visible = true;
    // grows with distance so it keeps roughly the same size on screen (from 30 m on), and rises
    // with its size so it never covers the car
    const grow = Math.min(2.6, Math.max(1, dist / 30));
    this.sprite.scale.set(this.baseW * grow, this.baseH * grow, 1);
    this.sprite.position.y = 2.85 + (grow - 1) * this.baseH * 0.5;
    this.mat.opacity = dist > FAR - 35 ? (FAR - dist) / 35 : dist < NEAR + 6 ? (dist - NEAR) / 6 : 1;
  }

  dispose() {
    this.sprite.removeFromParent();
    this.tex.dispose();
    this.mat.dispose();
  }
}

/** a small text badge (the "locked on" marker over bots); `draw` repaints only when the text changes */
export function makeLabel(w = 160, h = 64) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sprite.renderOrder = 10;
  let last = '';
  const draw = (text: string, bg: string, fg = '#ffffff') => {
    if (text === last) return;
    last = text;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(4, 4, w - 8, h - 8, 18);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke();
    ctx.fillStyle = fg;
    ctx.font = '900 34px Nunito, "Segoe UI Emoji", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, w / 2, h / 2 + 2);
    tex.needsUpdate = true;
  };
  return { sprite, draw };
}
