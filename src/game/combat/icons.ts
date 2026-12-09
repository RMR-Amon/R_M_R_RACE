/**
 * The pictures of the eight abilities: one vector glyph each (24 × 24 units), drawn white on a
 * badge in the ability's colour. The same data draws the HUD and menu icons (as SVG, see
 * components/AbilityIcon.tsx) and the faces of the pickup blocks on the road (canvas textures), so
 * an ability looks the same everywhere. No emoji and no image files: the glyphs are plain paths,
 * sharp at any size.
 */
import type { AbilityId } from './config';

export interface GlyphPart {
  /** SVG path data in the 24 × 24 glyph box */
  d: string;
  /** filled shape, or a line of `w` units */
  mode: 'fill' | 'stroke';
  w?: number;
  /** drawn in the badge colour: cuts a detail out of the white glyph */
  cut?: boolean;
}

export const ABILITY_GLYPHS: Record<AbilityId, GlyphPart[]> = {
  // a homing rocket climbing to the upper right, with its fins and flame
  shunt: [
    { d: 'M19.92 4.08 Q20.34 8.18 17.66 10.3 L11.86 16.1 L7.9 12.14 L13.7 6.34 Q15.82 3.66 19.92 4.08 Z', mode: 'fill' },
    { d: 'M11.43 8.61 L5.78 9.17 L3.37 11.58 L7.9 12.14 Z', mode: 'fill' },
    { d: 'M15.39 12.57 L14.83 18.22 L12.42 20.63 L11.86 16.1 Z', mode: 'fill' },
    { d: 'M7.62 13.56 L10.44 16.38 L4.5 19.5 Z', mode: 'fill' },
    { d: 'M15.11 7.29 A1.6 1.6 0 1 1 15.1 7.29 Z', mode: 'fill', cut: true },
  ],
  // a volley of three slugs with speed lines
  bolt: [
    { d: 'M8 4.6 H17.5 L22 6.5 L17.5 8.4 H8 A1.9 1.9 0 0 1 8 4.6 Z', mode: 'fill' },
    { d: 'M4.5 10.1 H14 L18.5 12 L14 13.9 H4.5 A1.9 1.9 0 0 1 4.5 10.1 Z', mode: 'fill' },
    { d: 'M8 15.6 H17.5 L22 17.5 L17.5 19.4 H8 A1.9 1.9 0 0 1 8 15.6 Z', mode: 'fill' },
    { d: 'M1.8 6.5 H4.4 M1.8 17.5 H4.4', mode: 'stroke', w: 1.6 },
  ],
  // a shock wave pushing out from the car
  barge: [
    { d: 'M12 8.4 A3.6 3.6 0 1 1 11.99 8.4 Z', mode: 'fill' },
    { d: 'M7 6.6 A7.6 7.6 0 0 0 7 17.4 M17 6.6 A7.6 7.6 0 0 1 17 17.4', mode: 'stroke', w: 2.3 },
    { d: 'M3.4 3.6 A11.6 11.6 0 0 0 3.4 20.4 M20.6 3.6 A11.6 11.6 0 0 1 20.6 20.4', mode: 'stroke', w: 2.3 },
  ],
  // a spiked mine with its lamp
  mine: [
    { d: 'M12 5.4 A6.6 6.6 0 1 1 11.99 5.4 Z', mode: 'fill' },
    { d: 'M12 1.4 V6 M12 18 V22.6 M1.4 12 H6 M18 12 H22.6 M4.5 4.5 L7.6 7.6 M16.4 16.4 L19.5 19.5 M19.5 4.5 L16.4 7.6 M7.6 16.4 L4.5 19.5', mode: 'stroke', w: 2.3 },
    { d: 'M12 9.6 A2.4 2.4 0 1 1 11.99 9.6 Z', mode: 'fill', cut: true },
  ],
  // an electric field: a lightning bolt inside a ring
  shock: [
    { d: 'M12 2.2 A9.8 9.8 0 1 1 11.99 2.2 Z', mode: 'stroke', w: 1.8 },
    { d: 'M13.4 3.8 L7 13.2 H11.4 L10.3 20.4 L17.1 10.6 H12.6 Z', mode: 'fill' },
  ],
  // a nitro flame
  nitro: [
    { d: 'M12 1.6 C13.2 5.6 18.6 8.2 18.6 14.4 A6.6 6.6 0 0 1 5.4 14.4 C5.4 10.6 8 9 8.8 5.8 C10 8.2 10.9 9.2 11.4 10.4 C12.6 7.8 12.7 4.9 12 1.6 Z', mode: 'fill' },
    { d: 'M12 11.6 C13.3 13.8 15.2 14.9 15.2 17.2 A3.2 3.2 0 0 1 8.8 17.2 C8.8 15.4 10.6 14.2 12 11.6 Z', mode: 'fill', cut: true },
  ],
  // a crest shield, shaded on one half
  shield: [
    { d: 'M12 1.8 L20.4 5 V11.2 C20.4 16.6 16.8 20.6 12 22.2 C7.2 20.6 3.6 16.6 3.6 11.2 V5 Z', mode: 'fill' },
    { d: 'M12 5 L17.6 7.1 V11.2 C17.6 15 15.3 18 12 19.3 Z', mode: 'fill', cut: true },
  ],
  // a wrench
  repair: [
    { d: 'M5.4 18.6 L13 11', mode: 'stroke', w: 3.8 },
    { d: 'M15.4 3.4 A5.2 5.2 0 1 1 15.39 3.4 Z', mode: 'fill' },
    { d: 'M16.7 9.9 L14.1 7.3 L19.2 2.2 L21.8 4.8 Z', mode: 'fill', cut: true },
    { d: 'M5.6 17.3 A1.2 1.2 0 1 1 5.59 17.3 Z', mode: 'fill', cut: true },
  ],
};

/** a colour mixed towards black (k = share of black) */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * (1 - k)).toString(16).padStart(2, '0');
  return `#${f((n >> 16) & 255)}${f((n >> 8) & 255)}${f(n & 255)}`;
}

/**
 * Draws an ability badge (48 × 48 units scaled to `size` px, centred on cx, cy) into a 2D canvas:
 * a dark disc in the ability colour, a bright rim and the white glyph with a soft glow.
 */
export function drawAbilityBadge(ctx: CanvasRenderingContext2D, id: AbilityId, color: string, cx: number, cy: number, size: number) {
  const dark = shade(color, 0.55);
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 48, size / 48);
  ctx.beginPath();
  ctx.arc(24, 24, 22.5, 0, Math.PI * 2);
  ctx.fillStyle = dark;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(24, 24, 20.8, 0, Math.PI * 2);
  ctx.stroke();
  // a little gloss on top
  ctx.beginPath();
  ctx.ellipse(24, 14.5, 14, 7, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fill();
  ctx.translate(12, 12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const p of ABILITY_GLYPHS[id]) {
    const path = new Path2D(p.d);
    const col = p.cut ? dark : '#ffffff';
    ctx.shadowColor = p.cut ? 'transparent' : color;
    ctx.shadowBlur = p.cut ? 0 : 3;
    if (p.mode === 'fill') {
      ctx.fillStyle = col;
      ctx.fill(path);
    } else {
      ctx.strokeStyle = col;
      ctx.lineWidth = p.w ?? 2;
      ctx.stroke(path);
    }
  }
  ctx.restore();
}
