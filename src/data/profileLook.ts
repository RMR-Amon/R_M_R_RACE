/**
 * How a player looks to the others outside of the race: the style of the name, the style of the card in
 * the lobby, the light around it and the photo. Pure data without pictures (the LAN and online servers check profiles with
 * it); the looks themselves are CSS (index.css: name-*, card-*; glow.css), the photos are in
 * components/profilePhotos.ts.
 */

export interface StyleDef {
  id: string;
  /** the level that opens it */
  level: number;
}

/** the name in the lobby, the profile and the results */
export const NAME_STYLES: readonly StyleDef[] = [
  { id: 'plain', level: 1 },
  { id: 'ice', level: 1 },
  { id: 'fire', level: 1 },
  { id: 'toxic', level: 1 },
  { id: 'neon', level: 3 },
  { id: 'chrome', level: 6 },
  { id: 'gold', level: 10 },
  { id: 'rainbow', level: 20 },
  { id: 'vip', level: 100 },
];

/** the card a player stands on in the lobby */
export const CARD_STYLES: readonly StyleDef[] = [
  { id: 'classic', level: 1 },
  { id: 'carbon', level: 1 },
  { id: 'ocean', level: 1 },
  { id: 'sunset', level: 2 },
  { id: 'forest', level: 4 },
  { id: 'neon', level: 7 },
  { id: 'lava', level: 12 },
  { id: 'gold', level: 20 },
  { id: 'galaxy', level: 35 },
  { id: 'vip', level: 100 },
];

/** the light around the player's card and photo: the one look that is bought with coins */
export interface GlowDef {
  id: string;
  price: number;
}
export const GLOWS: readonly GlowDef[] = [
  { id: 'none', price: 0 },
  { id: 'red', price: 1500 },
  { id: 'blue', price: 1500 },
  { id: 'green', price: 2500 },
  { id: 'violet', price: 2500 },
  { id: 'amber', price: 4000 },
  { id: 'ice', price: 8000 },
  { id: 'sunset', price: 12000 },
  { id: 'fire', price: 20000 },
  { id: 'plasma', price: 30000 },
  { id: 'rainbow', price: 50000 },
  { id: 'vip', price: 100000 },
];
/** a glow of the game, 'none' for everything else */
export const cleanGlow = (v: unknown): string => GLOWS.find((g) => g.id === v)?.id ?? 'none';

/** photos everybody has: drivers and cars of the game */
export const PHOTO_IDS = ['driver1', 'driver2', 'driver3', 'driver4', 'driver5', 'driver6', 'car1', 'car2', 'car3', 'car4', 'car5', 'car6'] as const;
export type PhotoId = (typeof PHOTO_IDS)[number];

const pick = (list: readonly StyleDef[], v: unknown, level: number): string => {
  const s = list.find((x) => x.id === v);
  return s && s.level <= level ? s.id : list[0].id;
};
export const cleanNameStyle = (v: unknown, level: number) => pick(NAME_STYLES, v, level);
export const cleanCardStyle = (v: unknown, level: number) => pick(CARD_STYLES, v, level);

// ------------------------------------------------------------------------------ the player's own photo
/*
 * A photo from the device is cut to a square, made small (PHOTO_PX) and kept on the device. Other
 * players of a LAN room get it from the room's host; its id is made from its contents, so everybody
 * knows whether they already have the right one. It never goes to the online service.
 */
export const PHOTO_PX = 192;
/** longest data address of a photo (characters) */
export const PHOTO_MAX = 24000;
/** it travels in pieces that fit into the messages of the LAN protocol */
export const PHOTO_PIECE = 3000;
export const PHOTO_PIECES = Math.ceil(PHOTO_MAX / PHOTO_PIECE);

const DATA = /^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/]{40,}={0,2})$/;
/** the first characters every file of that kind has in base64 */
const MAGIC: Record<string, RegExp> = { webp: /^UklGR/, jpeg: /^\/9j\//, png: /^iVBORw0KGgo/ };

export function isPhotoData(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > PHOTO_MAX) return false;
  const m = DATA.exec(v);
  return !!m && MAGIC[m[1]].test(m[2]);
}

/** id of a photo made by the player: "c" and 12 hexadecimal digits of its contents */
export function photoIdOf(data: string): string {
  let a = 0x811c9dc5;
  let b = 0x1b873593;
  for (let i = 0; i < data.length; i++) {
    const c = data.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 13;
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  return `c${(hex(a) + hex(b)).slice(0, 12)}`;
}

export const isOwnPhoto = (id: unknown): id is string => typeof id === 'string' && /^c[0-9a-f]{12}$/.test(id);
export const isPhotoId = (id: unknown): id is string => isOwnPhoto(id) || (PHOTO_IDS as readonly unknown[]).includes(id);

/** numbers shown when somebody looks at a player in the lobby */
export interface PlayerStats {
  races: number;
  wins: number;
  hits: number;
  /** kilometres */
  km: number;
  /** story levels completed */
  story: number;
}

const whole = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0);

export function cleanStats(v: unknown): PlayerStats | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const s = v as Record<string, unknown>;
  const races = whole(s.races, 1e6);
  return { races, wins: Math.min(races, whole(s.wins, 1e6)), hits: whole(s.hits, 1e7), km: whole(s.km, 1e7), story: whole(s.story, 100) };
}
