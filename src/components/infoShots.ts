/** Pictures of the game for the information page, taken from the game itself (scripts/art/shots.ts). */
export const SHOTS = {
  story: new URL('../assets/info/story.webp', import.meta.url).href,
  race: new URL('../assets/info/race.webp', import.meta.url).href,
  combat: new URL('../assets/info/combat.webp', import.meta.url).href,
  battle: new URL('../assets/info/battle.webp', import.meta.url).href,
  online: new URL('../assets/info/online.webp', import.meta.url).href,
  lan: new URL('../assets/info/lan.webp', import.meta.url).href,
  boost: new URL('../assets/info/boost.webp', import.meta.url).href,
  jump: new URL('../assets/info/jump.webp', import.meta.url).href,
  cut: new URL('../assets/info/cut.webp', import.meta.url).href,
  tunnel: new URL('../assets/info/tunnel.webp', import.meta.url).href,
  wall: new URL('../assets/info/wall.webp', import.meta.url).href,
  drift: new URL('../assets/info/drift.webp', import.meta.url).href,
  phone: new URL('../assets/info/phone.webp', import.meta.url).href,
} as const;
export type ShotId = keyof typeof SHOTS;
