/**
 * The rating as the page talks to it. There are two: the world rating (the online service) and the one of
 * a LAN server, for the pages that come from it. The player's results live in the save; from here they go
 * to every rating that can be reached, and the lists come back.
 *
 * What a rating already knows is remembered value by value, so results made without a connection, or
 * before the player had a name, go out as soon as it is possible.
 */
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Records, Run } from '../data/rating';
import { isOwnPhoto } from '../data/profileLook';
import { levelOf } from '../data/progress';
import type { SaveData } from '../store/save';
import { serviceHost } from './lanService';
import { onlineAvailable, onlineHttpBase } from './online';
import { RUNS_PER_MESSAGE, ratingId, type BoardPage, type MinePage, type SubmitBody, type SubmitReply } from './ratingApi';

export type RatingHome = 'world' | 'lan';
/** 'old': this server does not keep a rating yet */
export type HomeState = 'ok' | 'offline' | 'old';

const urlOf = (h: RatingHome): string | null => {
  if (h === 'world') return onlineAvailable() && onlineHttpBase() ? `${onlineHttpBase()}/rating` : null;
  const host = serviceHost();
  return host ? `http://${host}/api/rating` : null;
};
export const ratingHomes = (): RatingHome[] => (['world', 'lan'] as const).filter((h) => urlOf(h));

/** the results of a browser that a program drives (the tests) stay out of the world rating */
const DEV = !!(import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV;
const mayTell = (h: RatingHome) => h === 'lan' || !(DEV && navigator.webdriver);

class Unreachable extends Error {
  constructor(readonly state: 'offline' | 'old') {
    super(state);
  }
}

async function ask<T>(h: RatingHome, path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(urlOf(h) + path, { cache: 'no-store', signal: AbortSignal.timeout(7000), ...init });
  } catch {
    throw new Unreachable('offline');
  }
  if (res.status === 404) throw new Unreachable('old');
  if (!res.ok) throw new Unreachable('offline');
  return (await res.json()) as T;
}

// ------------------------------------------------------------------------------------------ what was sent

const SENT_KEY = 'rmr-rating';
interface Sent {
  who: string;
  /** board → the value the rating has */
  runs: Record<string, number>;
}
function readSent(): Record<string, Sent> {
  try {
    return (JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}') as Record<string, Sent> | null) ?? {};
  } catch {
    return {};
  }
}
function writeSent(url: string, s: Sent | null) {
  try {
    const all = readSent();
    if (s) all[url] = s;
    else delete all[url];
    localStorage.setItem(SENT_KEY, JSON.stringify(all));
  } catch {
    /* storage blocked: everything is sent again next time, which does no harm */
  }
}

type Me = Pick<SaveData, 'records' | 'ratingKey' | 'netName' | 'xp' | 'avatar' | 'photo' | 'nameStyle' | 'cardStyle' | 'glow'>;

const personOf = (s: Me): SubmitBody['who'] => ({
  name: s.netName.trim(),
  level: levelOf(s.xp),
  avatar: s.avatar,
  // the player's own photo stays on their device
  photo: s.photo && !isOwnPhoto(s.photo) ? s.photo : undefined,
  nameStyle: s.nameStyle,
  cardStyle: s.cardStyle,
  glow: s.glow,
});

export interface RatingView {
  state: Partial<Record<RatingHome, HomeState>>;
  /** where the last results put the player, per rating and board */
  places: Partial<Record<RatingHome, SubmitReply['places']>>;
  /** grows when a rating got something new: the lists on the screen are fetched again */
  version: number;
}

class RatingService {
  private v: RatingView = { state: {}, places: {}, version: 0 };
  private listeners = new Set<() => void>();
  private me: Me | null = null;
  private timer = 0;
  private busy = false;
  private again = false;

  get view() {
    return this.v;
  }
  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => {
      this.listeners.delete(f);
    };
  };
  private set(p: Partial<RatingView>) {
    this.v = { ...this.v, ...p };
    this.listeners.forEach((f) => f());
  }
  note(h: RatingHome, state: HomeState) {
    if (this.v.state[h] !== state) this.set({ state: { ...this.v.state, [h]: state } });
  }

  /** the save has changed (or it is time to try again): what a rating does not know yet is sent */
  sync(me: Me | null = this.me, wait = 400) {
    this.me = me;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.push(), wait);
  }

  /** the places the last race changed are no longer news */
  forgetPlaces() {
    if (Object.keys(this.v.places).length) this.set({ places: {} });
  }

  /** this rating has lost what it was sent (a LAN server that was set up again) */
  resend(h: RatingHome) {
    const url = urlOf(h);
    if (!url || !readSent()[url]) return;
    writeSent(url, null);
    this.sync();
  }

  private async push() {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    for (const h of ratingHomes()) if (mayTell(h)) await this.pushTo(h);
    this.busy = false;
    if (this.again) {
      this.again = false;
      this.sync();
    }
  }

  private async pushTo(h: RatingHome) {
    const me = this.me;
    const url = urlOf(h);
    if (!me || !url || !me.netName.trim() || !Object.keys(me.records).length) return;
    const who = personOf(me);
    const card = JSON.stringify([ratingId(me.ratingKey), who]);
    let sent = readSent()[url];
    if (!sent || typeof sent.runs !== 'object' || !sent.who?.startsWith(card.slice(0, 18))) sent = { who: '', runs: {} };
    const todo = runsToSend(me.records, sent.runs);
    if (!todo.length && sent.who === card) return this.note(h, this.v.state[h] ?? 'ok');
    try {
      for (let i = 0; i === 0 || i < todo.length; i += RUNS_PER_MESSAGE) {
        const runs = todo.slice(i, i + RUNS_PER_MESSAGE);
        // (text/plain: the browser asks for no permission first)
        const r = await ask<SubmitReply>(h, '', { method: 'POST', body: JSON.stringify({ key: me.ratingKey, who, runs } satisfies SubmitBody) });
        sent = { who: card, runs: { ...sent.runs, ...Object.fromEntries(runs.map((x) => [x.b, x.v])) } };
        writeSent(url, sent);
        this.set({ state: { ...this.v.state, [h]: 'ok' }, places: { ...this.v.places, [h]: { ...this.v.places[h], ...r.places } }, version: this.v.version + 1 });
      }
    } catch (e) {
      this.note(h, e instanceof Unreachable ? e.state : 'offline');
    }
  }
}

const runsToSend = (have: Records, sent: Record<string, number>): Run[] =>
  Object.entries(have)
    .filter(([b, r]) => sent[b] !== r.v)
    .map(([b, r]) => ({ b, ...r }));

export const rating = new RatingService();
export const useRating = (): RatingView => useSyncExternalStore(rating.subscribe, () => rating.view, () => rating.view);

if (typeof window !== 'undefined') window.addEventListener('online', () => rating.sync());

// ------------------------------------------------------------------------------------------ the lists

export interface Loaded<T> {
  /** the last answer (also while a new one is on its way); null before the first one */
  data: T | null;
  state: 'loading' | HomeState;
}

/** answers of this visit: a list that was looked at before is there at once */
const seen = new Map<string, unknown>();
/** a list on the screen is asked for again after this time (ms) */
const REFRESH_MS = 20_000;

function useAnswer<T>(home: RatingHome | null, path: string): Loaded<T> & { reload: () => void } {
  const { version } = useRating();
  const key = `${home}${path}`;
  const [tick, setTick] = useState(0);
  const [got, setGot] = useState<{ key: string; state: Loaded<T>['state'] }>({ key, state: 'loading' });
  useEffect(() => {
    if (!home) return;
    let on = true;
    let timer = 0;
    const load = () => {
      ask<T>(home, path)
        .then((d) => {
          seen.set(key, d);
          rating.note(home, 'ok');
          if (on) setGot({ key, state: 'ok' });
        })
        .catch((e: unknown) => {
          const state = e instanceof Unreachable ? e.state : 'offline';
          rating.note(home, state);
          if (on) setGot({ key, state });
        })
        .finally(() => {
          if (on) timer = window.setTimeout(load, REFRESH_MS);
        });
    };
    load();
    return () => {
      on = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version, tick]);
  return { data: (seen.get(key) as T | undefined) ?? null, state: got.key === key ? got.state : 'loading', reload: () => setTick((n) => n + 1) };
}

export const useBoard = (home: RatingHome | null, board: string, id: string, rows = 100) => useAnswer<BoardPage>(home, `?board=${encodeURIComponent(board)}&id=${id}&n=${rows}`);
export const useStanding = (home: RatingHome | null, id: string, level: string) => useAnswer<MinePage>(home, `/mine?id=${id}&level=${level}`);
