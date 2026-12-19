/**
 * The rating of a LAN server: kept in memory, written to one JSON file shortly after a change (through a
 * temporary file, so a crash never leaves half of it). Without a file name it lives as long as the server.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isBetter, parseBoard, type Rec } from '../src/data/rating';
import { COUNT_MAX, type RatingPerson } from '../src/net/ratingApi';
import { log } from './log';
import type { RatingStore } from './ratingCore';

const SAVE_AFTER_MS = 1000;

export class RatingFile implements RatingStore {
  private people = new Map<string, RatingPerson>();
  private boards = new Map<string, Map<string, Rec>>();
  /** boards in order, worked out when asked for and dropped when the board changes */
  private order = new Map<string, { id: string; rec: Rec }[]>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly file?: string) {
    if (!file || !fs.existsSync(file)) return;
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8')) as { people: [string, RatingPerson][]; boards: [string, [string, Rec][]][] };
      this.people = new Map(d.people);
      this.boards = new Map(d.boards.filter(([b]) => parseBoard(b)).map(([b, l]) => [b, new Map(l)]));
    } catch (e) {
      // never write over a file that could not be read
      const aside = `${file}.damaged-${Date.now()}`;
      fs.renameSync(file, aside);
      this.people.clear();
      this.boards.clear();
      log.warn(`the rating could not be read (${(e as Error).message}); it was put aside as ${path.basename(aside)}`);
    }
  }

  person(id: string) {
    return this.people.get(id) ?? null;
  }

  savePerson(p: RatingPerson) {
    this.people.set(p.id, p);
    this.later();
  }

  get(board: string, id: string) {
    return this.boards.get(board)?.get(id) ?? null;
  }

  put(board: string, id: string, r: Rec) {
    let b = this.boards.get(board);
    if (!b) this.boards.set(board, (b = new Map()));
    b.set(id, r);
    this.order.delete(board);
    this.later();
  }

  mine(id: string): [string, Rec][] {
    const out: [string, Rec][] = [];
    for (const [b, l] of this.boards) {
      const r = l.get(id);
      if (r) out.push([b, r]);
    }
    return out;
  }

  private sorted(board: string) {
    let l = this.order.get(board);
    if (!l) {
      const b = parseBoard(board)!;
      l = [...(this.boards.get(board) ?? [])].map(([id, rec]) => ({ id, rec }));
      l.sort((x, y) => (x.rec.v === y.rec.v ? x.rec.at - y.rec.at : isBetter(b, x.rec.v, y.rec.v) ? -1 : 1));
      this.order.set(board, l);
    }
    return l;
  }

  top(board: string, n: number) {
    return this.sorted(board).slice(0, n);
  }

  ahead(board: string, r: Rec) {
    const b = parseBoard(board)!;
    const i = this.sorted(board).findIndex((x) => !isBetter(b, x.rec.v, r.v) && !(x.rec.v === r.v && x.rec.at < r.at));
    return Math.min(COUNT_MAX, i < 0 ? this.sorted(board).length : i);
  }

  count(board: string) {
    return Math.min(COUNT_MAX, this.boards.get(board)?.size ?? 0);
  }

  private later() {
    if (this.file) this.timer ??= setTimeout(() => this.flush(), SAVE_AFTER_MS);
  }

  /** writes what has changed right now (also when the server stops) */
  flush() {
    if (!this.timer || !this.file) return;
    clearTimeout(this.timer);
    this.timer = null;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const part = `${this.file}.part`;
      fs.writeFileSync(part, JSON.stringify({ people: [...this.people], boards: [...this.boards].map(([b, l]) => [b, [...l]]) }));
      fs.renameSync(part, this.file);
    } catch (e) {
      log.warn(`the rating could not be saved: ${(e as Error).message}`);
    }
  }
}
