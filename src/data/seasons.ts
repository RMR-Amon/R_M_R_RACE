/**
 * The four seasons. A season is chosen apart from the map (every map lists the ones that make sense
 * there, see maps.ts) and changes the driving, not only the picture: host and players compute the same
 * numbers, so the rules below are part of the game-data fingerprint (net/compat.ts). What a season looks
 * like is in game/world/style.ts.
 */
import type { CarParams } from '../game/types';
import { t, type TKey } from '../i18n';

export type SeasonId = 'summer' | 'autumn' | 'winter' | 'spring';

export const SEASON_IDS: readonly SeasonId[] = ['summer', 'autumn', 'winter', 'spring'];

export interface SeasonRules {
  /** how fast the car follows its nose (share of a dry road): lower means longer slides */
  grip: number;
  /** how well it brakes, pulls away and turns in */
  brake: number;
  accel: number;
  steer: number;
  /** side wind: how fast the strongest gust carries a car along (m/s) */
  wind: number;
}

export const SEASON_RULES: Record<SeasonId, SeasonRules> = {
  /** dry road: nothing but driving */
  summer: { grip: 1, brake: 1, accel: 1, steer: 1, wind: 0 },
  /** rain: a wet road and puddles */
  autumn: { grip: 0.7, brake: 0.78, accel: 0.96, steer: 0.95, wind: 0 },
  /** ice under the snow: long slides, long braking distances */
  winter: { grip: 0.46, brake: 0.58, accel: 0.88, steer: 0.9, wind: 0 },
  /** dry road, but gusts of wind push the cars sideways */
  spring: { grip: 1, brake: 1, accel: 1, steer: 1, wind: 2.6 },
};

/** a car on the road of a season */
export const onSeason = (p: CarParams, s: SeasonRules): CarParams => ({ ...p, grip: p.grip * s.grip, brake: p.brake * s.brake, accel: p.accel * s.accel, turnRate: p.turnRate * s.steer });

/** a gust comes about this often (s) */
const GUST_EVERY = 7;

/**
 * The wind at a moment of the race: where it blows to (unit vector) and how strongly (0..1). The same
 * for every player of a match: it only depends on the map and on the race clock.
 */
export function windAt(seed: number, time: number): { x: number; z: number; force: number } {
  const turn = seed * 2.399 + Math.sin(time * 0.05 + seed) * 0.7;
  const k = time / GUST_EVERY;
  const n = Math.floor(k);
  const f = k - n;
  // every gust has its own strength; it swells for a second and dies down again
  const s = Math.abs(Math.sin(n * 12.9898 + seed * 78.233)) * 0.55 + 0.45;
  const swell = f < 0.5 ? Math.sin(f * 2 * Math.PI) ** 2 : 0;
  return { x: Math.sin(turn), z: Math.cos(turn), force: 0.12 + 0.88 * s * swell };
}

export const isSeason = (v: unknown): v is SeasonId => typeof v === 'string' && (SEASON_IDS as readonly string[]).includes(v);

export const SEASON_INFO: Record<SeasonId, { emoji: string; gradient: string; accent: string }> = {
  summer: { emoji: '☀️', gradient: 'from-amber-300 via-orange-400 to-emerald-500', accent: '#fbbf24' },
  autumn: { emoji: '🍂', gradient: 'from-amber-500 via-orange-700 to-slate-700', accent: '#f97316' },
  winter: { emoji: '❄️', gradient: 'from-sky-100 via-sky-400 to-indigo-600', accent: '#7dd3fc' },
  spring: { emoji: '🌸', gradient: 'from-pink-200 via-pink-400 to-lime-400', accent: '#f9a8d4' },
};

export const seasonName = (id: SeasonId) => t(`season.${id}` as TKey);
/** what the season does to the driving, in one line */
export const seasonDesc = (id: SeasonId) => t(`season.${id}.desc` as TKey);
