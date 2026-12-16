/**
 * Photos for the profile: the ones that come with the game (made from its own drivers and cars,
 * scripts/art/photos.ts) and the player's own (store/photo.ts; other players' arrive through the LAN
 * room, net/session.ts).
 */
import { isOwnPhoto, type PhotoId } from '../data/profileLook';
import type { PhotoInfo } from '../net/protocol';
import { ownPhoto } from '../store/photo';

export const GAME_PHOTOS: Record<PhotoId, string> = {
  driver1: new URL('../assets/profile/driver1.webp', import.meta.url).href,
  driver2: new URL('../assets/profile/driver2.webp', import.meta.url).href,
  driver3: new URL('../assets/profile/driver3.webp', import.meta.url).href,
  driver4: new URL('../assets/profile/driver4.webp', import.meta.url).href,
  driver5: new URL('../assets/profile/driver5.webp', import.meta.url).href,
  driver6: new URL('../assets/profile/driver6.webp', import.meta.url).href,
  car1: new URL('../assets/profile/car1.webp', import.meta.url).href,
  car2: new URL('../assets/profile/car2.webp', import.meta.url).href,
  car3: new URL('../assets/profile/car3.webp', import.meta.url).href,
  car4: new URL('../assets/profile/car4.webp', import.meta.url).href,
  car5: new URL('../assets/profile/car5.webp', import.meta.url).href,
  car6: new URL('../assets/profile/car6.webp', import.meta.url).href,
};

/** address of a profile photo; null when there is none (or an own photo has not arrived): the avatar stands in */
export function photoSrc(id: string | undefined, own?: PhotoInfo | null): string | null {
  if (!id) return null;
  if (isOwnPhoto(id)) return own && own.id === id ? own.data : null;
  return GAME_PHOTOS[id as PhotoId] ?? null;
}

/** the photo of this device's player */
export function myPhotoSrc(id: string): string | null {
  const data = isOwnPhoto(id) ? ownPhoto() : null;
  return photoSrc(id, data ? { id, data } : null);
}
