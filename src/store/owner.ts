/**
 * The owner's own copy of the game: every car and everything that can be bought is open, the level is
 * 999, the coins never run out, the lobby card and the light around it are the VIP ones. This is so in two places:
 *
 *  - the development server opened on this computer (`npm run dev` → http://localhost:5173);
 *  - the pages of the LAN server (`npm start`) opened on the computer it runs on, when RMR_OWNER=1 stands
 *    in .env.local. Git ignores that file, so it is only so in the owner's copy of the project, and the
 *    server marks the page for its own computer alone (server/static.ts): other devices play as usual.
 *
 * It is only a view over the save: the stored save keeps its real coins, cars and experience, and the
 * garage that travels to another address is the real one. `?guest` shows the game as every player sees
 * it. A browser driven by a program (the tests) counts as a player too, unless it asks for `?owner`.
 */
import { ACCESSORIES } from '../data/cosmetics';
import { CARS } from '../data/cars';
import { xpForLevel } from '../data/progress';
import { GLOWS } from '../data/profileLook';
import type { SaveData } from './save';

/** what the owner chose in this view although the save behind it does not own it */
export interface OwnerPicks {
  car?: string;
  glow?: string;
}

/** the development server of Vite (undefined in the programs that run outside of a page) */
const DEV = !!(import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV;
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export const OWNER: boolean = (() => {
  if (typeof location === 'undefined' || typeof document === 'undefined') return false;
  if (!(DEV ? LOCAL.has(location.hostname) : document.querySelector('meta[name="rmr-owner"]'))) return false;
  const q = new URLSearchParams(location.search);
  if (q.has('guest')) return false;
  return q.has('owner') || !navigator.webdriver;
})();

const ALL_CARS = CARS.map((c) => c.id);

/** the picks of a stored save; ones that no longer exist are dropped */
export function cleanPicks(p: unknown): OwnerPicks {
  const { car, glow } = (p && typeof p === 'object' ? p : {}) as OwnerPicks;
  return { ...(ALL_CARS.includes(car as string) && { car }), ...(GLOWS.some((g) => g.id === glow) && { glow }) };
}

const ALL_ACCESSORIES = ACCESSORIES.map((a) => a.id);
const ALL_GLOWS = GLOWS.filter((g) => g.price > 0).map((g) => g.id);

/** what the owner sees of their save */
export const ownerView = (s: SaveData): SaveData => ({
  ...s,
  coins: Infinity,
  owned: ALL_CARS,
  selectedCar: s.ownerPicks.car ?? s.selectedCar,
  ownedAccessories: ALL_ACCESSORIES,
  ownedGlows: ALL_GLOWS,
  glow: s.ownerPicks.glow ?? (s.glow || 'vip'),
  xp: xpForLevel(999),
  storyDone: 100,
  nameStyle: s.nameStyle || 'vip',
  cardStyle: s.cardStyle || 'vip',
});

/** a change made in that view, written back without the gifts: the save itself only ever drives a car it owns */
export const ownerChange = (real: SaveData, view: SaveData): SaveData => ({
  ...view,
  coins: real.coins,
  owned: real.owned,
  selectedCar: real.owned.includes(view.selectedCar) ? view.selectedCar : real.selectedCar,
  glow: real.ownedGlows.includes(view.glow) ? view.glow : real.glow,
  ownerPicks: {
    ...(!real.owned.includes(view.selectedCar) && { car: view.selectedCar }),
    ...(!real.ownedGlows.includes(view.glow) && { glow: view.glow || 'none' }),
  },
  ownedAccessories: real.ownedAccessories,
  ownedGlows: real.ownedGlows,
  xp: real.xp,
  storyDone: real.storyDone,
});
