/**
 * Rating — one Durable Object with the best results of all players (server/ratingCore.ts has the rules,
 * shared with the LAN server; here they are kept in SQLite).
 *
 * The Worker asks it over RPC for a plain HTTP request; nothing stays connected and nothing runs by itself.
 */
import { DurableObject } from 'cloudflare:workers';
import { isTime, parseBoard, type Rec } from '../../src/data/rating';
import { COUNT_MAX, type BoardPage, type MinePage, type RatingPerson, type SubmitReply } from '../../src/net/ratingApi';
import { boardPage, minePage, submit, type RatingStore } from '../../server/ratingCore';
import { Limiter, type Env } from './env';

/** the index sorts upwards: points are kept negative, so the first row is the best one on every board */
const sortKey = (board: string, v: number) => (isTime(parseBoard(board)!) ? v : -v);

export class Rating extends DurableObject<Env> implements RatingStore {
  private readonly sql: SqlStorage;
  /** results per address: a whole LAN party behind one router races on */
  private sent = new Limiter(120, 300_000);
  private asked = new Limiter(240, 60_000);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY, v TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS records (board TEXT NOT NULL, id TEXT NOT NULL, k INTEGER NOT NULL, at INTEGER NOT NULL, v TEXT NOT NULL, PRIMARY KEY (board, id)) WITHOUT ROWID`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS records_best ON records (board, k, at)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS records_mine ON records (id)`);
  }

  // ------------------------------------------------------------------------------------------ asked by the Worker

  async send(ip: string, body: unknown): Promise<SubmitReply | 'rateLimit' | null> {
    if (!this.sent.allow(ip)) return 'rateLimit';
    return submit(this, body);
  }

  async board(ip: string, board: string | null, id: string | null, n: string | null): Promise<BoardPage | 'rateLimit' | null> {
    if (!this.asked.allow(ip)) return 'rateLimit';
    return boardPage(this, board, id, n);
  }

  async standing(ip: string, id: string | null, level: string | null): Promise<MinePage | 'rateLimit' | null> {
    if (!this.asked.allow(ip)) return 'rateLimit';
    return minePage(this, id, level);
  }

  // ------------------------------------------------------------------------------------------ the lists

  person(id: string) {
    const r = [...this.sql.exec<{ v: string }>(`SELECT v FROM people WHERE id = ?`, id)][0];
    return r ? (JSON.parse(r.v) as RatingPerson) : null;
  }

  savePerson(p: RatingPerson, now: number) {
    this.sql.exec(`INSERT INTO people (id, v, at) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET v = excluded.v, at = excluded.at`, p.id, JSON.stringify(p), now);
  }

  get(board: string, id: string) {
    const r = [...this.sql.exec<{ v: string }>(`SELECT v FROM records WHERE board = ? AND id = ?`, board, id)][0];
    return r ? (JSON.parse(r.v) as Rec) : null;
  }

  put(board: string, id: string, r: Rec) {
    this.sql.exec(
      `INSERT INTO records (board, id, k, at, v) VALUES (?, ?, ?, ?, ?) ON CONFLICT (board, id) DO UPDATE SET k = excluded.k, at = excluded.at, v = excluded.v`,
      board,
      id,
      sortKey(board, r.v),
      r.at,
      JSON.stringify(r),
    );
  }

  mine(id: string): [string, Rec][] {
    return [...this.sql.exec<{ board: string; v: string }>(`SELECT board, v FROM records WHERE id = ?`, id)].map((r) => [r.board, JSON.parse(r.v) as Rec]);
  }

  top(board: string, n: number) {
    return [...this.sql.exec<{ id: string; v: string }>(`SELECT id, v FROM records WHERE board = ? ORDER BY k, at LIMIT ?`, board, n)].map((r) => ({ id: r.id, rec: JSON.parse(r.v) as Rec }));
  }

  ahead(board: string, r: Rec) {
    return this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM records WHERE board = ? AND (k, at) < (?, ?) LIMIT ?)`, board, sortKey(board, r.v), r.at, COUNT_MAX).one().n;
  }

  count(board: string) {
    return this.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM records WHERE board = ? LIMIT ?)`, board, COUNT_MAX).one().n;
  }
}
