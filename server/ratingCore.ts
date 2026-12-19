/**
 * The rating as a server keeps it. The LAN server (ratingFile.ts) and the online service
 * (cloudflare/src/rating.ts) share these rules; they differ in where the lists are stored.
 */
import { RATED_LEVELS, anyLevel, cleanRun, isBetter, parseBoard, totalPoints, type Rec, type RatedLevel } from '../src/data/rating';
import { AVATARS, cleanName, isInt, isObj } from '../src/net/protocol';
import { cleanCardStyle, cleanGlow, cleanNameStyle, isOwnPhoto, isPhotoId } from '../src/data/profileLook';
import { ROWS_MAX, RUNS_PER_MESSAGE, ratingId, type BoardPage, type MinePage, type RatingPerson, type RatingRow, type SubmitReply } from '../src/net/ratingApi';
import { CAR_IDS } from './gameData';

export interface RatingStore {
  person(id: string): RatingPerson | null;
  savePerson(p: RatingPerson, now: number): void;
  get(board: string, id: string): Rec | null;
  put(board: string, id: string, r: Rec): void;
  /** every result of one player */
  mine(id: string): [string, Rec][];
  /** the best of a board, in order */
  top(board: string, n: number): { id: string; rec: Rec }[];
  /** players with a better result (or the same one, earlier), counted up to COUNT_MAX */
  ahead(board: string, r: Rec): number;
  /** players on a board, counted up to COUNT_MAX */
  count(board: string): number;
}

const isKey = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
export const isRatingId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{16}$/.test(v);

function cleanPerson(v: unknown, id: string): RatingPerson | null {
  if (!isObj(v)) return null;
  const name = cleanName(v.name, 16, '');
  if (!name) return null;
  const level = isInt(v.level, 1, 999) ? v.level : 1;
  return {
    id,
    name,
    level,
    avatar: AVATARS.includes(v.avatar as (typeof AVATARS)[number]) ? (v.avatar as string) : AVATARS[0],
    // a photo from the player's own device stays there
    photo: isPhotoId(v.photo) && !isOwnPhoto(v.photo) ? v.photo : undefined,
    nameStyle: cleanNameStyle(v.nameStyle, level),
    cardStyle: cleanCardStyle(v.cardStyle, level),
    glow: cleanGlow(v.glow),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** takes a player's results: each board keeps the best one; says where the player stands now */
export function submit(store: RatingStore, body: unknown, now = Date.now()): SubmitReply | null {
  if (!isObj(body) || !isKey(body.key) || !Array.isArray(body.runs)) return null;
  const id = ratingId(body.key);
  const who = cleanPerson(body.who, id);
  if (!who) return null;
  if (!same(store.person(id), who)) store.savePerson(who, now);
  const places: SubmitReply['places'] = {};
  const boards = new Map<string, number | null>();
  let changed = false;
  const placeOf = (board: string): number | null => {
    const r = store.get(board, id);
    return r ? store.ahead(board, r) + 1 : null;
  };
  for (const raw of body.runs.slice(0, RUNS_PER_MESSAGE)) {
    const run = cleanRun(raw, now, CAR_IDS);
    if (!run) continue;
    const { b, ...rec } = run;
    const board = parseBoard(b)!;
    for (const to of [b, anyLevel(board)]) {
      if (!to) continue;
      const old = store.get(to, id);
      if (!boards.has(to)) boards.set(to, old ? placeOf(to) : null);
      if (old && !isBetter(board, rec.v, old.v)) continue;
      store.put(to, id, rec);
      changed = true;
    }
  }
  if (changed) {
    const points = totalPoints(store.mine(id).map(([b, r]) => [b, r] as const));
    const old = store.get('all', id);
    boards.set('all', old ? placeOf('all') : null);
    if (points > 0 && old?.v !== points) store.put('all', id, { v: points, at: now });
  }
  for (const [b, before] of boards) {
    const place = placeOf(b);
    if (place) places[b] = { place, total: store.count(b), before };
  }
  return { id, places };
}

/** one board; `id`: the player who asks gets their own row even when they are far down */
export function boardPage(store: RatingStore, board: unknown, id: unknown, n: unknown): BoardPage | null {
  if (!parseBoard(board)) return null;
  const b = board as string;
  const limit = Math.max(1, Math.min(ROWS_MAX, Math.floor(Number(n)) || 50));
  const rows: RatingRow[] = [];
  store.top(b, limit).forEach((x, i) => {
    const who = store.person(x.id);
    if (who) rows.push({ ...who, ...x.rec, place: i + 1 });
  });
  let me = isRatingId(id) ? (rows.find((r) => r.id === id) ?? null) : null;
  if (!me && isRatingId(id)) {
    const who = store.person(id);
    const rec = store.get(b, id);
    if (who && rec) me = { ...who, ...rec, place: store.ahead(b, rec) + 1 };
  }
  return { board: b, total: store.count(b), rows, me };
}

/** the places of one player on all boards of a level (the story and the sum always) */
export function minePage(store: RatingStore, id: unknown, level: unknown): MinePage | null {
  if (!isRatingId(id)) return null;
  const want: RatedLevel | 'any' = (RATED_LEVELS as readonly unknown[]).includes(level) ? (level as RatedLevel) : 'any';
  const boards: MinePage['boards'] = {};
  for (const [b, r] of store.mine(id)) {
    const x = parseBoard(b);
    if (!x || (x.mode !== 'all' && x.mode !== 'story' && x.level !== want) || (x.mode === 'story' && x.place !== 'all')) continue;
    boards[b] = { v: r.v, place: store.ahead(b, r) + 1, total: store.count(b) };
  }
  return { id, players: store.count('all'), boards };
}
