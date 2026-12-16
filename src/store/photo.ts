/**
 * The player's own photo (a small square picture as a data address). It is kept beside the save, not in
 * it, so that the save stays small; the save only names it (`photo`: "c…", data/profileLook.ts).
 */
import { isPhotoData } from '../data/profileLook';
import { secureGet, secureSet } from './secure';

const NAME = 'photo';
let cache: string | null | undefined;

export function ownPhoto(): string | null {
  if (cache === undefined) {
    let v: unknown = null;
    try {
      v = secureGet<string>(NAME);
    } catch {
      /* storage blocked */
    }
    cache = isPhotoData(v) ? v : null;
  }
  return cache;
}

/** keeps a new photo; false when it is none */
export function setOwnPhoto(data: string): boolean {
  if (!isPhotoData(data)) return false;
  cache = data;
  secureSet(NAME, data);
  return true;
}
