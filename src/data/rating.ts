/**
 * The rating: which lists there are, how results are compared and what a result is worth. Pure rules, the
 * same for the page, the LAN server and the online server.
 *
 * A board is one list of players, each with their best result in it:
 *   race/<map>/<level>      best lap (ms)
 *   combat/<map>/<level>    most points in one combat race
 *   battle/<min>/<level>    most points in the arena within that time
 *   story/<n>               best time of a level of the story (ms)
 *   story/all               levels of the story that were passed
 *   all                     the points of everything together
 * <level>: how strong the opponents were, 'mp' = other players, 'any' = the best of all of them.
 */
import { RACE_MAPS } from './maps';
import { STORY } from './story';
import type { SeasonId } from './seasons';
import type { Difficulty } from '../game/types';

export type RatedMode = 'race' | 'combat' | 'battle' | 'story';
export type RatedLevel = Difficulty | 'mp';
export const RATED_LEVELS: readonly RatedLevel[] = ['easy', 'medium', 'hard', 'impossible', 'mp'];
/** minutes a score attack can last */
export const BATTLE_MINUTES: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export interface Board {
  mode: RatedMode | 'all';
  /** map of a race, minutes of a score attack, level of the story or 'all' */
  place: string;
  level: RatedLevel | 'any';
}

/** one result as the player's own game keeps it */
export interface Rec {
  /** milliseconds or points */
  v: number;
  /** car, season and laps it was driven with */
  car?: string;
  s?: SeasonId;
  n?: number;
  /** when (ms since 1970) */
  at: number;
}

/** a result on its way to a board */
export interface Run extends Rec {
  b: string;
}

const MAP_IDS = RACE_MAPS.map((m) => m.id);
const isLevel = (v: string): v is RatedLevel | 'any' => v === 'any' || (RATED_LEVELS as readonly string[]).includes(v);

export const boardId = (mode: 'race' | 'combat' | 'battle', place: string | number, level: RatedLevel | 'any') => `${mode}/${place}/${level}`;
export const storyBoard = (n: number | 'all') => `story/${n}`;

export function parseBoard(id: unknown): Board | null {
  if (typeof id !== 'string' || id.length > 40) return null;
  if (id === 'all') return { mode: 'all', place: 'all', level: 'any' };
  const [mode, place, level, more] = id.split('/');
  if (more !== undefined || !place) return null;
  if (mode === 'story') {
    if (level !== undefined) return null;
    return place === 'all' || (/^[1-9]\d{0,2}$/.test(place) && Number(place) <= STORY.length) ? { mode, place, level: 'any' } : null;
  }
  if (level === undefined || !isLevel(level)) return null;
  if (mode === 'race' || mode === 'combat') return MAP_IDS.includes(place) ? { mode, place, level } : null;
  if (mode === 'battle') return BATTLE_MINUTES.includes(Number(place)) && String(Number(place)) === place ? { mode, place, level } : null;
  return null;
}

/** times: the smaller one is better */
export const isTime = (b: Board) => b.mode === 'race' || (b.mode === 'story' && b.place !== 'all');

/** is `a` a better result than `b`? */
export const isBetter = (board: Board, a: number, b: number) => (isTime(board) ? a < b : a > b);

/** the board of all levels together that a result counts for as well; null when it has none */
export const anyLevel = (b: Board): string | null => (b.mode !== 'all' && b.mode !== 'story' && b.level !== 'any' ? `${b.mode}/${b.place}/any` : null);

// ------------------------------------------------------------------------------------------ what a result is worth

/**
 * A lap nobody drives by chance (s): the best of the game's own drivers with the fastest cars, opponents
 * "impossible", in the season the place is known for.
 */
export const PAR_LAP: Readonly<Record<string, number>> = {
  tashkent: 48.8,
  tokyo: 50,
  nature: 56.5,
  miami: 56.6,
  dubai: 49.8,
  alpine: 66.5,
  la: 55.8,
  desert: 65.5,
  forest: 47.5,
  coast: 58,
  industrial: 52.4,
  snowcity: 55.8,
};
/** points of a combat race / points per minute of a score attack that are as hard to reach */
const PAR_COMBAT = 60;
const PAR_BATTLE = 13;
/** a race from a standing start takes this much longer than its laps (s) */
const START = 4;

/** medals and leagues, from the first to the highest */
export const TIERS = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'legend'] as const;
export type Tier = (typeof TIERS)[number];

/** how close a result is to the par of its board: 1 = as good */
export function quality(b: Board, v: number): number {
  if (b.mode === 'race') return (PAR_LAP[b.place] * 1000) / Math.max(1, v);
  if (b.mode === 'combat') return v / PAR_COMBAT;
  if (b.mode === 'battle') return v / (PAR_BATTLE * Number(b.place));
  if (b.mode === 'story' && b.place !== 'all') {
    const l = STORY[Number(b.place) - 1];
    return ((PAR_LAP[l.mapId] * l.laps + START) * 1000) / Math.max(1, v);
  }
  return b.mode === 'story' ? v / STORY.length : 0;
}

/** from which quality on a medal is given (times lie close together, points far apart) */
const TIME_STEPS = [0, 0.66, 0.76, 0.85, 0.93, 1];
const POINT_STEPS = [0, 0.17, 0.34, 0.54, 0.76, 1];

export function tierOf(b: Board, v: number): Tier {
  const q = quality(b, v);
  const steps = isTime(b) ? TIME_STEPS : POINT_STEPS;
  let i = 0;
  while (i < steps.length - 1 && q >= steps[i + 1]) i++;
  return TIERS[i];
}

/** what a medal takes on a board (ms or points); null: any result is enough */
export function goalOf(b: Board, tier: Tier): number | null {
  const q = (isTime(b) ? TIME_STEPS : POINT_STEPS)[TIERS.indexOf(tier)];
  if (!q) return null;
  // quality is proportional to the points, and to one over the time
  const one = quality(b, 1);
  return isTime(b) ? Math.floor(one / q) : Math.ceil(q / one - 1e-9);
}

/** the next better medal and what it takes; null on the top */
export function nextTier(b: Board, v: number): { tier: Tier; v: number } | null {
  const tier = TIERS[TIERS.indexOf(tierOf(b, v)) + 1];
  return tier ? { tier, v: goalOf(b, tier)! } : null;
}

/** stronger opponents make the same result worth more */
const LEVEL_WORTH: Record<RatedLevel, number> = { easy: 0.7, medium: 0.85, hard: 1, impossible: 1.15, mp: 1.1 };
const STORY_WORTH = 25;

/** rating points of one result (only boards of one level count, not "any") */
export function pointsOf(b: Board, v: number): number {
  if (b.mode === 'all' || b.level === 'any') return b.mode === 'story' && b.place === 'all' ? Math.min(STORY.length, v) * STORY_WORTH : 0;
  const q = Math.min(1.25, quality(b, v));
  return Math.round(1000 * (isTime(b) ? q ** 3 : Math.min(1.2, q ** 0.8)) * LEVEL_WORTH[b.level]);
}

/** the points of a player: the best result of every map in every mode, the best score attack, the story */
export function totalPoints(list: Iterable<readonly [string, { v: number }]>): number {
  const best = new Map<string, number>();
  for (const [id, r] of list) {
    const b = parseBoard(id);
    if (!b) continue;
    const key = b.mode === 'battle' || b.mode === 'story' ? b.mode : `${b.mode}/${b.place}`;
    const p = pointsOf(b, r.v);
    if (p > (best.get(key) ?? 0)) best.set(key, p);
  }
  let sum = 0;
  for (const p of best.values()) sum += p;
  return sum;
}

/** points a league starts at */
export const LEAGUES: readonly { id: Tier; from: number }[] = [
  { id: 'bronze', from: 0 },
  { id: 'silver', from: 1500 },
  { id: 'gold', from: 4000 },
  { id: 'platinum', from: 8000 },
  { id: 'diamond', from: 13000 },
  { id: 'legend', from: 20000 },
];
export function leagueOf(points: number): { id: Tier; from: number; next: number | null; progress: number } {
  let i = 0;
  while (i < LEAGUES.length - 1 && points >= LEAGUES[i + 1].from) i++;
  const next = LEAGUES[i + 1]?.from ?? null;
  return { ...LEAGUES[i], next, progress: next === null ? 1 : (points - LEAGUES[i].from) / (next - LEAGUES[i].from) };
}

// ------------------------------------------------------------------------------------------ what can be true

/** no car of the game gets around a map faster than this share of the par */
const MIN_LAP = 0.62;
const MAX_TIME = 30 * 60_000;

/**
 * A result as a server takes it: a known board, a value that can be driven. The race runs in the player's
 * own browser, so this keeps out nonsense, not somebody who takes the trouble to invent a likely time.
 */
export function cleanRun(v: unknown, now: number, carIds: readonly string[]): Run | null {
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  const b = parseBoard(r.b);
  // "any" and the sum are worked out by the server
  if (!b || b.mode === 'all' || (b.level === 'any' && b.mode !== 'story')) return null;
  if (typeof r.v !== 'number' || !Number.isInteger(r.v) || r.v < 1) return null;
  const n = typeof r.n === 'number' && Number.isInteger(r.n) && r.n >= 1 && r.n <= 10 ? r.n : undefined;
  if (b.mode === 'race' && (r.v < PAR_LAP[b.place] * 1000 * MIN_LAP || r.v > MAX_TIME)) return null;
  if (b.mode === 'combat' && r.v > 100 * (n ?? 5)) return null;
  if (b.mode === 'battle' && r.v > 60 * Number(b.place)) return null;
  if (b.mode === 'story') {
    const l = b.place === 'all' ? null : STORY[Number(b.place) - 1];
    if (l ? r.v < PAR_LAP[l.mapId] * 1000 * MIN_LAP * l.laps || r.v > MAX_TIME : r.v > STORY.length) return null;
  }
  const season = r.s === 'winter' || r.s === 'spring' || r.s === 'summer' || r.s === 'autumn' ? (r.s as SeasonId) : undefined;
  return {
    b: r.b as string,
    v: r.v,
    car: typeof r.car === 'string' && carIds.includes(r.car) ? r.car : undefined,
    s: season,
    n,
    at: typeof r.at === 'number' && Number.isFinite(r.at) && r.at > 1.7e12 && r.at < now ? Math.round(r.at) : now,
  };
}

// ------------------------------------------------------------------------------------------ the player's own list

export type Records = Record<string, Rec>;

/** results that beat the ones in `have` (or are the first on their board) */
export function improvements(have: Records, runs: Run[]): { run: Run; old: Rec | null }[] {
  const out: { run: Run; old: Rec | null }[] = [];
  for (const run of runs) {
    const b = parseBoard(run.b);
    if (!b) continue;
    const old = have[run.b] ?? null;
    if (!old || isBetter(b, run.v, old.v)) out.push({ run, old });
  }
  return out;
}

export function withRuns(have: Records, runs: Run[]): Records {
  const better = improvements(have, runs);
  if (!better.length) return have;
  const next = { ...have };
  for (const { run } of better) {
    const { b, ...rec } = run;
    next[b] = rec;
  }
  return next;
}

/** the best of all levels of a map (or of minutes of the arena) */
export function bestOf(have: Records, mode: 'race' | 'combat' | 'battle', place: string | number, level: RatedLevel | 'any'): (Rec & { level: RatedLevel }) | null {
  let best: (Rec & { level: RatedLevel }) | null = null;
  for (const l of level === 'any' ? RATED_LEVELS : [level]) {
    const id = boardId(mode, place, l);
    const r = have[id];
    if (r && (!best || isBetter(parseBoard(id)!, r.v, best.v))) best = { ...r, level: l };
  }
  return best;
}

/** a stored list of any origin as the game uses it */
export function cleanRecords(v: unknown, carIds: readonly string[]): Records {
  const out: Records = {};
  if (typeof v !== 'object' || v === null) return out;
  const now = Date.now() + 1;
  for (const [b, r] of Object.entries(v as Record<string, unknown>)) {
    const run = cleanRun({ ...(r as object), b }, now, carIds);
    if (!run) continue;
    const { b: _b, ...rec } = run;
    out[b] = JSON.parse(JSON.stringify(rec)) as Rec;
  }
  return out;
}

/** 61234 → "1:01.234" */
export function lapText(ms: number): string {
  const m = Math.floor(ms / 60000);
  return `${m}:${((ms % 60000) / 1000).toFixed(3).padStart(6, '0')}`;
}
