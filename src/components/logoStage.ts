/**
 * The stage the logo stands on (Logo.tsx, drawn by logoGL.ts, living and in the intro flying together):
 * the layers of the picture (scripts/art/logo.ts), where they lie and how deep.
 */
import MAP from '../assets/logo/layers.json';

export { MAP };

export const SRC = {
  bloom: new URL('../assets/logo/bloom.webp', import.meta.url).href,
  streaks: new URL('../assets/logo/streaks.webp', import.meta.url).href,
  'arc-top': new URL('../assets/logo/arc-top.webp', import.meta.url).href,
  'arc-bottom': new URL('../assets/logo/arc-bottom.webp', import.meta.url).href,
  'flag-a': new URL('../assets/logo/flag-a.webp', import.meta.url).href,
  'flag-b': new URL('../assets/logo/flag-b.webp', import.meta.url).href,
  r1: new URL('../assets/logo/r1.webp', import.meta.url).href,
  m: new URL('../assets/logo/m.webp', import.meta.url).href,
  r2: new URL('../assets/logo/r2.webp', import.meta.url).href,
  f1: new URL('../assets/logo/f1.webp', import.meta.url).href,
  audi: new URL('../assets/logo/audi.webp', import.meta.url).href,
  mitsubishi: new URL('../assets/logo/mitsubishi.webp', import.meta.url).href,
};
export type LayerId = keyof typeof SRC;

export const [W, H] = MAP.view;
/** distance of the eye from the stage (px of the stage): layers in the depth are drawn that much larger, so that at rest the logo is exactly its picture */
export const EYE = 1900;

export type P = number[];
export const box = (pts: P[]) => {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
};
export const layerOf = (id: LayerId) => MAP.layers[id] as [number, number, number, number];

/** how deep the letters stand */
export const LETTER_Z = { r1: 16, r2: 16, m: 46 } as const;
/** slices behind every letter: its thickness */
export const SLICES = [-7, -14, -21, -28, -35];
/** how deep the flags and the marks stand */
export const FLAG_Z = { a: 30, b: 64 } as const;
export const MARK_Z = { f1: 58, audi: 52, mitsubishi: 58 } as const;
