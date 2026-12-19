/** what the page and a rating server say to each other: GET/POST …/rating (the online service), …/api/rating (a LAN server) */
import type { Rec, Run } from '../data/rating';
import { sha256 } from '../store/sha256';

/** a player's public id; the secret key itself is never shown to anybody */
export const ratingId = (key: string) => sha256(`rmr-rating:${key}`).slice(0, 16);

/** names can be the same: a short piece of the id stands behind them */
export const ratingTag = (id: string) => `#${id.slice(0, 4).toUpperCase()}`;

/** a player as the rating shows them; the name and the looks come from the player's profile */
export interface RatingPerson {
  /** public id: made from the player's secret key, so nobody else can send results for them */
  id: string;
  name: string;
  level: number;
  avatar: string;
  photo?: string;
  nameStyle?: string;
  cardStyle?: string;
  glow?: string;
}

export interface RatingRow extends RatingPerson, Rec {
  place: number;
}

/** one board: its best players, and the one who asks */
export interface BoardPage {
  board: string;
  /** players on it */
  total: number;
  rows: RatingRow[];
  me: RatingRow | null;
}

/** where a player stands on every board of a level */
export interface MinePage {
  id: string;
  /** players in the whole rating */
  players: number;
  boards: Record<string, { v: number; place: number; total: number }>;
}

export interface SubmitBody {
  /** the player's secret: 32 hexadecimal digits */
  key: string;
  who: Omit<RatingPerson, 'id'>;
  runs: Run[];
}

/** where the results put the player: `before` is the place they had, null on their first result */
export interface SubmitReply {
  id: string;
  places: Record<string, { place: number; total: number; before: number | null }>;
}

/** results in one message (more are sent one message after another) */
export const RUNS_PER_MESSAGE = 60;
/** rows of a board in one answer */
export const ROWS_MAX = 100;
/** places are counted up to here: "1000+" */
export const COUNT_MAX = 1000;
