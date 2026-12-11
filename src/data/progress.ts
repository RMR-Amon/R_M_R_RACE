/**
 * Player progression: experience, levels and the per-match record kept in the profile.
 * Experience comes from what a player did in a race (score, place, finishing), never from time
 * spent in menus; the level is a pure function of the experience.
 */

/** experience needed for each level: 0, 300, 700, 1200 … (grows a little every level) */
export function xpForLevel(level: number): number {
  const n = Math.max(0, level - 1);
  return Math.round(n * 250 + n * n * 50);
}

export function levelOf(xp: number): number {
  let lv = 1;
  while (lv < 999 && xpForLevel(lv + 1) <= xp) lv++;
  return lv;
}

/** progress inside the current level, 0..1 */
export function levelProgress(xp: number): number {
  const lv = levelOf(xp);
  const a = xpForLevel(lv);
  const b = xpForLevel(lv + 1);
  return b > a ? Math.min(1, Math.max(0, (xp - a) / (b - a))) : 1;
}

/** coins by place */
const PLACE_REWARD = [500, 350, 250, 160, 110, 70, 50, 40, 35, 30, 26, 22, 18, 15, 12, 11, 10, 9, 8, 7];
/** the combat modes count single points (hit 1, kill 3), a race counts hundreds: what one point is worth */
const HIT_COINS = 14;
const HIT_XP = 12;

export interface RaceOutcome {
  mode: 'race' | 'combat' | 'battle';
  place: number;
  points: number;
  /** crossed the line (the arena: always) */
  finished: boolean;
}

/**
 * Coins for one match: the place and the points both pay, points alone are worth less than winning.
 * The same for single player and the LAN / online hosts (single player multiplies it by difficulty).
 */
export function raceCoins(o: RaceOutcome & { laps: number; duration: number }): number {
  const base = PLACE_REWARD[o.place - 1] ?? 7;
  const points = o.mode === 'race' ? o.points / 25 : o.points * HIT_COINS;
  if (o.mode === 'battle') return points + base * 0.6 * (o.duration / 120);
  return (o.finished ? base * (0.5 + o.laps * 0.25) : base * 0.4) + points;
}

/** experience for one race: a share of the score, a bonus by place, something for finishing */
export function xpForRace(o: RaceOutcome & { total: number }): number {
  const placeBonus = Math.max(0, o.total - o.place) * 20 + (o.place === 1 ? 60 : 0);
  const points = o.mode === 'race' ? o.points / 10 : o.points * HIT_XP;
  return Math.max(10, Math.round(points + placeBonus + (o.finished ? 40 : 0)));
}

/** one match in the player's history */
export interface MatchRecord {
  /** when it ended (ms since 1970) */
  at: number;
  mode: 'race' | 'combat' | 'battle';
  map: string;
  place: number;
  total: number;
  score: number;
  hits: number;
  xp: number;
  online: boolean;
}

export const HISTORY_MAX = 20;
