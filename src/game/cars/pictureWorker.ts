import type { CarDef } from '../types';
import { pictureOf } from './picture';

/** draws the pictures of repainted cars beside the page (see components/carThumbs.ts) */
export interface PictureOrder {
  key: string;
  def: CarDef;
}
export interface PictureDelivery {
  key: string;
  /** null: this browser cannot draw in the background */
  blob: Blob | null;
}

const scope = self as unknown as { postMessage(m: PictureDelivery): void; fonts?: FontFaceSet };

/** the race numbers are written in the game's own font (Arial, should it be missing) */
const font = (async () => {
  try {
    const f = new FontFace('Russo One', `url(${new URL('/fonts/russo-one-latin.woff2', self.location.href).href})`);
    scope.fonts?.add(await f.load());
  } catch {
    /* the numbers are still readable */
  }
})();

let turn: Promise<void> = font;
self.onmessage = (e: MessageEvent<PictureOrder>) => {
  const { key, def } = e.data;
  // one after the other: they share one canvas
  turn = turn.then(async () => {
    let blob: Blob | null = null;
    try {
      blob = await pictureOf(def);
    } catch {
      /* the page draws it itself */
    }
    scope.postMessage({ key, blob });
  });
};
