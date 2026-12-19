/**
 * Makes the pictures of the driver, opened by scripts/art/driver.ts: pieces of MakeHuman's textures, put
 * together as scripts/art/driver/atlas.ts says. The sources come from /__driver/ of that tool.
 */
import { FACE, FACE_SIZE, HAIR, HAIR_SIZE, type Tile } from './atlas';

const load = (name: string) =>
  new Promise<HTMLImageElement>((on, off) => {
    const i = new Image();
    i.onload = () => on(i);
    i.onerror = () => off(new Error(`no picture ${name}`));
    i.src = `/__driver/${name}`;
  });

function draw(g: CanvasRenderingContext2D, img: HTMLImageElement, t: Tile) {
  const [u0, v0, u1, v1] = t.from;
  const { width: w, height: h } = img;
  g.drawImage(img, u0 * w, (1 - v1) * h, (u1 - u0) * w, (v1 - v0) * h, ...t.to);
}

function canvas(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  return { c, g };
}

async function file(c: HTMLCanvasElement, quality: number) {
  const blob = await new Promise<Blob>((on) => c.toBlob((b) => on(b!), 'image/webp', quality));
  const b = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
}

const SYS = 'makehuman_system_assets_cc0';

async function pictures() {
  const out: { name: string; data: string }[] = [];
  const [brows, lashes] = await Promise.all([`${SYS}/eyebrows/eyebrow012/eyebrow012.png`, `${SYS}/eyelashes/eyelashes01/eyelashes01.png`].map(load));
  for (const [name, skin] of [
    ['face-light', `${SYS}/skins/young_caucasian_male/young_lightskinned_male_diffuse.png`],
    ['face-dark', `${SYS}/skins/young_african_male/young_darkskinned_male_diffuse.png`],
  ]) {
    const img = await load(skin);
    const { c, g } = canvas(FACE_SIZE);
    draw(g, img, FACE.head);
    draw(g, img, FACE.neck);
    draw(g, brows, FACE.brows);
    draw(g, lashes, FACE.lashes);
    out.push({ name: `${name}.webp`, data: await file(c, 0.88) });
  }
  for (const [name, t] of Object.entries(HAIR)) {
    const img = await load(`${SYS}/hair/${name}/${name}_diffuse.png`);
    const { c, g } = canvas(HAIR_SIZE);
    draw(g, img, t);
    out.push({ name: `hair-${name}.webp`, data: await file(c, 0.8) });
  }
  return out;
}

declare global {
  interface Window {
    pictures: typeof pictures;
    picturesReady: boolean;
  }
}
window.pictures = pictures;
window.picturesReady = true;
