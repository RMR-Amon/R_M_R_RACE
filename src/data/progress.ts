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

/** experience for one race: a share of the score, a bonus by place, something for finishing */
export function xpForRace(o: { score: number; place: number; total: number; finished: boolean }): number {
  const placeBonus = Math.max(0, o.total - o.place) * 20 + (o.place === 1 ? 60 : 0);
  return Math.max(10, Math.round(o.score / 10 + placeBonus + (o.finished ? 40 : 0)));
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
