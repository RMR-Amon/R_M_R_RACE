/**
 * The pictures of the eight abilities: neon icons (src/assets/abilities, cut out of the sheet
 * scripts/art/ability-icons.png by scripts/art/ability-icons.ts). The HUD and the menus show them
 * as images (components/AbilityIcon.tsx), the pickup blocks on the road carry them on every side,
 * so an ability looks the same everywhere.
 */
import type { AbilityId } from './config';

export const ABILITY_ICON: Record<AbilityId, string> = {
  shunt: new URL('../../assets/abilities/shunt.webp', import.meta.url).href,
  bolt: new URL('../../assets/abilities/bolt.webp', import.meta.url).href,
  barge: new URL('../../assets/abilities/barge.webp', import.meta.url).href,
  mine: new URL('../../assets/abilities/mine.webp', import.meta.url).href,
  shock: new URL('../../assets/abilities/shock.webp', import.meta.url).href,
  nitro: new URL('../../assets/abilities/nitro.webp', import.meta.url).href,
  shield: new URL('../../assets/abilities/shield.webp', import.meta.url).href,
  repair: new URL('../../assets/abilities/repair.webp', import.meta.url).href,
};

/** share of the picture that is only the glow around the icon's frame (on every side) */
const GLOW = 0.042;

const images = new Map<AbilityId, HTMLImageElement>();

function iconImage(id: AbilityId): HTMLImageElement {
  let img = images.get(id);
  if (!img) {
    img = new Image();
    img.src = ABILITY_ICON[id];
    images.set(id, img);
  }
  return img;
}

/** fetches the pictures early, so they are there when the first race is built */
export function preloadAbilityIcons() {
  for (const id of Object.keys(ABILITY_ICON) as AbilityId[]) iconImage(id);
}

/** calls `draw` with the picture of `id`: at once when it is loaded, otherwise as soon as it is */
export function withAbilityIcon(id: AbilityId, draw: (img: HTMLImageElement) => void) {
  const img = iconImage(id);
  if (img.complete && img.naturalWidth) draw(img);
  else img.addEventListener('load', () => draw(img), { once: true });
}

/** fills a square of a 2D canvas with the icon: its frame reaches the edges, the outer glow is cut off */
export function drawAbilityIcon(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, size: number) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, w * GLOW, h * GLOW, w * (1 - 2 * GLOW), h * (1 - 2 * GLOW), x, y, size, size);
}

/** a colour mixed towards black (k = share of black) */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * (1 - k)).toString(16).padStart(2, '0');
  return `#${f((n >> 16) & 255)}${f((n >> 8) & 255)}${f(n & 255)}`;
}
