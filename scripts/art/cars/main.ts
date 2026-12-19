/** The page scripts/art/cars.ts opens: draws the cars three times too large and shrinks them, which smooths every edge. */
import '../../../src/index.css';
import { getCar } from '../../../src/data/cars';
import { PICTURE_H, PICTURE_W, drawCar } from '../../../src/game/cars/picture';

declare global {
  interface Window {
    carsReady?: boolean;
    cars(ids: string[]): Promise<Record<string, number>>;
  }
}

async function shrink(from: HTMLCanvasElement): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = PICTURE_W;
  c.height = PICTURE_H;
  const x = c.getContext('2d')!;
  x.imageSmoothingQuality = 'high';
  x.drawImage(from, 0, 0, PICTURE_W, PICTURE_H);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/webp', 0.86));
}

window.cars = async (ids) => {
  // the race numbers are written in this font
  await document.fonts.load('900 66px "Russo One"', '0123456789');
  const sizes: Record<string, number> = {};
  for (const id of ids) {
    const b = await shrink(await drawCar(getCar(id), 3));
    await fetch(`/__car/save?id=${id}`, { method: 'POST', body: b });
    sizes[id] = b.size;
  }
  return sizes;
};
window.carsReady = true;
