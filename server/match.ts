/**
 * Match manager — the authority over a running race / battle.
 *
 * Every browser simulates its own car (instant controls) and streams its state; the host
 * validates each state against the real track and the car's limits and only then accepts it.
 * From accepted states alone the host computes progress, checkpoints, laps, places, finish
 * order and the final results. A browser cannot finish, score or teleport on its own say-so:
 * rejected states are answered with a correction back to the last valid one.
 *
 * Combat runs here too (src/game/combat/world.ts): pickups, abilities, projectiles, damage,
 * shields and every point of the score are decided by the host from the accepted car states and
 * the players' requests ("use slot 2 backward", "I hit a wall"). The browsers only draw the
 * events and snapshots it sends and apply the effects to the cars they drive.
 */
import { NET, ONLINE } from '../src/net/config';
import {
  F2_TELEPORT,
  F_AIR,
  F_FALLING,
  copyCarState,
  decodeBatch,
  decodeState,
  encodeSnapshot,
  newCarState,
  type CarState,
  type MatchInfo,
  type PlayerStatus,
  type ResultInfo,
  type RosterEntry,
  type RoomSettings,
  type ServerMsg,
  type StandingInfo,
} from '../src/net/protocol';
import { gridSpot, startProgress, type GridSpot } from '../src/game/grid';
import { CURB_W, SC_CURB, SC_HALF, SC_NOSE, type Track } from '../src/game/track';
import { carColor, mapTheme, speedLimit, trackFor } from './gameData';
import { carParams, getCar } from '../src/data/cars';
import { raceCoins } from '../src/data/progress';
import { CombatWorld } from '../src/game/combat/world';
import { SnapSender, packEvents } from '../src/game/combat/view';
import type { CombatMode, Dir } from '../src/game/combat/config';
import { log } from './log';

/** half the kerb width plus the slack a car may poke over the road edge */
const ROAD_SLACK = 1.8 + 2.5;
/** combat snapshots go out this often (ms); events go out at once */
const COMBAT_SNAP_MS = 100;

export interface MatchHost {
  broadcast(msg: ServerMsg, exceptId?: number): void;
  /** exceptId: the frame only contains this player's own car */
  broadcastBinary(bytes: Uint8Array, exceptId?: number): void;
  sendTo(id: number, msg: ServerMsg): void;
  /** the match is over: results go to everybody and the room returns to the lobby */
  onEnd(results: ResultInfo[] | null, abort?: { key: 'loadFailed'; name: string }): void;
  /** online: players that did not load in time; true = they were removed, start without them */
  dropSlow?(ids: number[]): boolean;
}

/** differences between a LAN match and an online match */
export interface MatchOptions {
  /** client time budget slack for network jitter (ms) */
  slackMs?: number;
  countdownMs?: number;
  /** every accepted sample is forwarded (clients send several per message), not just the latest */
  queued?: boolean;
  net?: MatchInfo['net'];
}

interface CarSave {
  entry: RosterEntry;
  s: CarState;
  num: number[];
  finished: boolean;
  finishTime: number | null;
  loaded: boolean;
  status: PlayerStatus;
}

/** everything needed to continue a match after the server process was restarted */
export interface MatchSave {
  info: MatchInfo;
  settings: RoomSettings;
  total: number;
  phase: 'loading' | 'countdown' | 'racing' | 'over';
  goAt: number;
  loadDeadline: number;
  finishDeadline: number;
  cars: CarSave[];
}

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');

/** room mode → combat rules */
export const combatMode = (mode: RoomSettings['mode']): CombatMode => (mode === 'battle' ? 'score' : mode === 'combat' ? 'combat' : 'race');

class MCar {
  readonly s: CarState = newCarState();
  dirty = true;
  /** accepted samples not sent yet (MatchOptions.queued) */
  readonly queue: CarState[] = [];
  lastSent = 0;
  lastAccept = 0;
  /** extra distance budget of the first state after a reconnect (seconds) */
  resumeDt = 0;
  loaded = false;
  status: PlayerStatus = 'online';
  progress: number;
  lastD: number;
  index: number;
  lat: number;
  /** shortcut the car is on (-1: the main road) and the distance along it */
  sc = -1;
  scS = 0;
  cp = 0;
  lap = 1;
  place: number;
  finished = false;
  finishTime: number | null = null;
  points = 0;
  hits = 0;
  // ---- client clock tracking (anti speed-hack time budget + interpolation timing)
  seq = -1;
  ct0 = -1;
  st0 = 0;
  lastCt = 0;
  /** smallest (server receive time − client time) seen: maps client times onto the host clock */
  offset = Infinity;
  // ---- validation
  violations = 0;
  lastCorrect = 0;
  // ---- combat reports (rate limits)
  lastImpact = 0;
  lastBump = 0;

  constructor(
    readonly entry: RosterEntry,
    readonly spot: GridSpot,
    readonly vmax: number,
    start: number,
    proj: { index: number; d: number; lat: number },
    /** height of the road at its grid spot */
    readonly spotY: number,
  ) {
    this.progress = start;
    this.lastD = proj.d;
    this.index = proj.index;
    this.lat = proj.lat;
    this.place = entry.slot + 1;
    this.s.x = spot.x;
    this.s.y = spotY;
    this.s.z = spot.z;
    this.s.heading = spot.heading;
  }
}

export class Match {
  readonly id: string;
  readonly info: MatchInfo;
  phase: 'loading' | 'countdown' | 'racing' | 'over' = 'loading';
  goAt = 0;
  private readonly track: Track;
  private readonly battle: boolean;
  private readonly laps: number;
  private readonly durationMs: number;
  private readonly L: number;
  private cars = new Map<number, MCar>();
  private loadDeadline: number;
  private finishDeadline = 0;
  private standingsDirty = true;
  private lastStandings = 0;
  private readonly tmp = newCarState();
  private readonly batch = Array.from({ length: ONLINE.MAX_BATCH }, newCarState);
  private readonly total: number;
  private readonly sendList: { id: number; s: CarState }[] = [];
  /** the combat of this match (abilities, health, score): decided here, nowhere else */
  readonly combat: CombatWorld;
  private combatAt = 0;
  /** when the next combat snapshot is due (ms; one every COMBAT_SNAP_MS on average, whatever the tick timing) */
  private combatSnapAt = 0;
  private readonly snaps = new SnapSender();

  constructor(
    private readonly host: MatchHost,
    private readonly settings: RoomSettings,
    roster: RosterEntry[],
    now: number,
    private readonly opts: MatchOptions = {},
    restore?: MatchSave,
  ) {
    this.id = restore?.info.id ?? randomId();
    this.total = restore?.total ?? roster.length;
    this.battle = settings.mode === 'battle';
    const mapId = this.battle ? 'arena' : settings.mapId;
    this.track = trackFor(mapId);
    this.L = this.track.length;
    this.laps = this.battle ? 0 : settings.laps;
    this.durationMs = this.battle ? settings.minutes * 60000 : 0;
    this.info = {
      id: this.id,
      mode: settings.mode,
      mapId,
      theme: this.battle ? settings.theme : mapTheme(mapId),
      season: settings.season,
      laps: this.laps,
      duration: this.durationMs / 1000,
      items: settings.items,
      roster: restore?.info.roster ?? roster,
      ...(opts.net ? { net: opts.net } : {}),
    };
    for (const e of roster) {
      const spot = gridSpot(this.track, e.slot, this.total, this.battle);
      const proj = this.track.project(spot.x, spot.z);
      this.cars.set(e.id, new MCar(e, spot, speedLimit(e.carId), startProgress(this.track, spot, this.battle), proj, this.track.levelAt(proj)));
    }
    this.combat = new CombatWorld(
      this.track,
      { match: this.id, mode: combatMode(settings.mode), seed: parseInt(this.id, 16) >>> 0, abilities: settings.items, laps: this.laps },
      roster.map((e) => ({ id: e.id, mass: carParams(getCar(e.carId)).mass, perks: e.perks ?? [] })),
    );
    for (const c of this.cars.values()) this.syncView(c);
    this.loadDeadline = now + NET.LOAD_TIMEOUT_MS;
    if (restore) this.load(restore);
  }

  /** continues a saved match (the save must come from the same track / car data) */
  static restore(host: MatchHost, save: MatchSave, now: number, opts: MatchOptions): Match {
    return new Match(host, save.settings, save.cars.map((c) => c.entry), now, opts, save);
  }

  save(): MatchSave {
    return {
      info: this.info,
      settings: this.settings,
      total: this.total,
      phase: this.phase,
      goAt: this.goAt,
      loadDeadline: this.loadDeadline,
      finishDeadline: this.finishDeadline,
      cars: [...this.cars.values()].map((c) => ({
        entry: c.entry,
        s: { ...c.s },
        num: [c.progress, c.lastD, c.index, c.lat, c.cp, c.lap, c.place, c.points, c.hits],
        finished: c.finished,
        finishTime: c.finishTime,
        loaded: c.loaded,
        status: c.status,
      })),
    };
  }

  private load(m: MatchSave) {
    this.phase = m.phase;
    this.goAt = m.goAt;
    this.loadDeadline = m.loadDeadline;
    this.finishDeadline = m.finishDeadline;
    for (const k of m.cars) {
      const c = this.cars.get(k.entry.id)!;
      copyCarState(c.s, k.s);
      [c.progress, c.lastD, c.index, c.lat, c.cp, c.lap, c.place, c.points, c.hits] = k.num;
      c.finished = k.finished;
      c.finishTime = k.finishTime;
      c.loaded = k.loaded;
      c.status = k.status;
      // (health, inventories and the combat score start over after a host restart)
      this.syncView(c);
    }
  }

  /** when something happens by itself next (load timeout, green light, end), or 0 */
  nextDeadline(): number {
    if (this.phase === 'loading') return this.loadDeadline + 1;
    if (this.phase === 'countdown') return this.goAt;
    if (this.phase !== 'racing') return 0;
    return this.battle ? this.goAt + this.durationMs : this.finishDeadline;
  }

  has(id: number) {
    return this.cars.has(id);
  }

  get size() {
    return this.cars.size;
  }

  setStatus(id: number, status: PlayerStatus) {
    const c = this.cars.get(id);
    if (c && c.status !== status) {
      c.status = status;
      this.standingsDirty = true;
      // a player whose connection dropped is neither a target nor able to collect anything
      this.syncView(c);
    }
  }

  /** info for a player that (re)joins this match while it is running */
  resumeInfo(id: number, now?: number): MatchInfo {
    const c = this.cars.get(id);
    // players who left meanwhile are not put on the track again
    const roster = this.info.roster.filter((r) => this.cars.has(r.id));
    const base = { ...this.info, roster, goAt: this.phase === 'loading' ? undefined : this.goAt };
    if (!c) return base;
    // the new page has a new clock: start the time budget over (and new combat request numbers)
    c.seq = -1;
    const cp = this.combat.players.get(id);
    if (cp) cp.seq = -1;
    // the new page knows nothing yet: everything goes out with the next snapshot
    this.snaps.forceFull();
    c.ct0 = -1;
    c.offset = Infinity;
    // a car that kept driving during a short reconnect may have covered that distance
    if (now !== undefined) c.resumeDt = Math.max(0, (now - c.lastAccept) / 1000);
    return { ...base, resume: { x: c.s.x, z: c.s.z, heading: c.s.heading, progress: c.progress } };
  }

  onLoaded(id: number) {
    const c = this.cars.get(id);
    if (c) c.loaded = true;
  }

  remove(id: number) {
    if (!this.cars.delete(id)) return;
    this.combat.removePlayer(id);
    this.standingsDirty = true;
    this.host.broadcast({ t: 'left', id });
  }

  // ---------------------------------------------------------------------------------------- car state

  onState(id: number, view: DataView, now: number) {
    const c = this.cars.get(id);
    if (!c || this.phase === 'loading' || this.phase === 'over') return;
    const s = this.tmp;
    const seq = decodeState(view, s);
    if (seq < 0) return;
    // drop duplicates and out-of-order frames (16-bit wrap-around aware)
    if (c.seq >= 0) {
      const diff = (seq - c.seq) & 0xffff;
      if (diff === 0 || diff > 0x8000) return;
    }
    c.seq = seq;
    this.onSample(c, s, now);
  }

  /** online: several samples of one car, oldest first */
  onBatch(id: number, view: DataView, now: number) {
    const c = this.cars.get(id);
    if (!c || this.phase === 'loading' || this.phase === 'over') return;
    const head = decodeBatch(view, this.batch);
    if (!head) return;
    if (c.seq >= 0) {
      const diff = (head.seq - c.seq) & 0xffff;
      if (diff === 0 || diff > 0x8000) return;
    }
    c.seq = head.seq;
    // the newest sample tells how late the message is, so the older ones are not stamped too late
    c.offset = Math.min(c.offset, now - this.batch[head.count - 1].t);
    for (let i = 0; i < head.count; i++) this.onSample(c, this.batch[i], now);
  }

  private onSample(c: MCar, s: CarState, now: number) {
    if (![s.x, s.z, s.y, s.heading, s.speed].every(Number.isFinite) || Math.abs(s.x) > 3000 || Math.abs(s.z) > 3000) {
      this.reject(c, now, 'bad numbers');
      return;
    }

    // client time budget: a client may not claim more elapsed time than really passed on the host
    if (c.ct0 < 0) {
      c.ct0 = s.t;
      c.st0 = now;
      c.lastCt = s.t - Math.max(1000 / NET.CLIENT_SEND_HZ, Math.min(1500, c.resumeDt * 1000));
      c.resumeDt = 0;
    }
    const ct = Math.min(s.t, c.ct0 + (now - c.st0) + (this.opts.slackMs ?? 500));
    const dt = Math.min(1.5, Math.max(0.001, (ct - c.lastCt) / 1000));
    c.offset = Math.min(c.offset, now - s.t);

    if (this.phase === 'countdown' && now < this.goAt) {
      // on the grid: the car may roll a little (bumps) but must not leave its spot
      if (Math.hypot(s.x - c.spot.x, s.z - c.spot.z) > 5) {
        this.correctTo(c, now, c.spot.x, c.spotY, c.spot.z, c.spot.heading);
        return;
      }
      this.accept(c, s, ct, now, 0);
      return;
    }

    const tr = this.track;
    const pr = tr.project(s.x, s.z, c.index);
    let delta = pr.d - c.lastD;
    if (delta > this.L / 2) delta -= this.L;
    if (delta < -this.L / 2) delta += this.L;
    const moved = Math.hypot(s.x - c.s.x, s.z - c.s.z);
    const allowed = c.vmax * dt * 1.5 + 4;
    const teleport = (s.flags2 & F2_TELEPORT) !== 0;
    const gap = tr.gap;
    const inGapZone = (d: number) => !!gap && d > gap.gapStart - 30 && d < gap.gapEnd + 6;
    // how high above the road (far below it only while falling into the river)
    const up = s.y - tr.roadAt(pr);

    let reason = '';
    if (Math.abs(s.speed) > c.vmax + 2) reason = 'speed';
    else if (up > 16 || up < -120) reason = 'height';
    else if (moved > allowed) {
      // legal jumps: the respawn after a fall into the chasm, and the "stuck" respawn in place
      const gapRespawn = teleport && gap && inGapZone(c.lastD) && tr.ahead(gap.gapEnd, pr.d) < 30;
      const inPlace = teleport && Math.abs(delta) < 8 && moved < tr.halfWidth + 6;
      if (!gapRespawn && !inPlace) reason = `moved ${moved.toFixed(1)}m > ${allowed.toFixed(1)}m`;
    }
    if (!reason) {
      if (tr.oval) {
        if (tr.ovalValue(s.x, s.z) > 1.2) reason = 'outside arena';
      } else if (!((s.flags & F_FALLING) && inGapZone(pr.d))) {
        // on a shortcut the lateral offset is measured from the shortcut; wide apex curbs count as road
        const edge = pr.sc >= 0 ? SC_HALF + SC_CURB + SC_NOSE - CURB_W : tr.halfWidth + tr.extraAt(pr.index, pr.lat);
        if (Math.abs(pr.lat) > edge + ROAD_SLACK) reason = 'off road';
      }
    }
    if (reason) {
      this.reject(c, now, reason);
      return;
    }

    // a shortcut driven (almost) to its end scores, as in single player (the host decides it)
    if (this.phase === 'racing' && !c.finished && c.sc >= 0 && pr.sc < 0 && c.scS > (tr.shortcuts[c.sc]?.length ?? Infinity) * 0.75) {
      this.combat.shortcutTaken(c.entry.id);
    }
    c.lastD = pr.d;
    c.index = pr.index;
    c.lat = pr.lat;
    c.sc = pr.sc;
    c.scS = pr.s;
    this.accept(c, s, ct, now, this.battle ? 0 : delta);

    if (!this.battle) {
      const cp = Math.floor(Math.max(0, c.progress) / (this.L / NET.CHECKPOINTS));
      if (cp > c.cp) {
        c.cp = cp;
        this.standingsDirty = true;
      }
      const lap = Math.min(this.laps, Math.max(1, Math.floor(c.progress / this.L) + 1));
      if (lap !== c.lap) {
        c.lap = lap;
        this.standingsDirty = true;
      }
      // the lap only counts with every checkpoint of every lap passed in order
      if (!c.finished && this.phase === 'racing' && c.progress >= this.laps * this.L && c.cp >= this.laps * NET.CHECKPOINTS) {
        c.finished = true;
        c.finishTime = Math.max(0, (now - this.goAt) / 1000);
        this.standingsDirty = true;
        if (!this.finishDeadline) this.finishDeadline = now + NET.FINISH_GRACE_MS;
        log.info(`match ${this.id}: ${c.entry.name} finished in ${c.finishTime.toFixed(2)}s`);
      }
    }
  }

  private accept(c: MCar, s: CarState, ct: number, now: number, delta: number) {
    copyCarState(c.s, s);
    // timestamp on the host clock, used by the clients to interpolate
    c.s.t = Math.min(now, ct + c.offset);
    c.lastCt = ct;
    c.lastAccept = now;
    c.progress += delta;
    c.dirty = true;
    if (this.opts.queued) {
      // bounded: a long stall keeps the newest samples
      if (c.queue.length >= 8) c.queue.shift();
      const copy = newCarState();
      copyCarState(copy, c.s);
      c.queue.push(copy);
    }
  }

  private reject(c: MCar, now: number, reason: string) {
    c.violations++;
    if (c.violations % 20 === 1) log.warn(`match ${this.id}: rejected state of ${c.entry.name} (${reason}), ${c.violations} so far`);
    this.correctTo(c, now, c.s.x, c.s.y, c.s.z, c.s.heading);
  }

  private correctTo(c: MCar, now: number, x: number, y: number, z: number, heading: number) {
    // a burst of rejected frames needs only one correction
    if (now - c.lastCorrect < 400) return;
    c.lastCorrect = now;
    if (x !== c.s.x || z !== c.s.z) {
      c.s.x = x;
      c.s.z = z;
      c.s.y = y;
      c.s.heading = heading;
      c.dirty = true;
    }
    this.host.sendTo(c.entry.id, { t: 'correct', x, y, z, heading });
  }

  // ---------------------------------------------------------------------------------------- combat

  /** the combat world's picture of a car: the last accepted state */
  private syncView(c: MCar) {
    const p = this.combat.players.get(c.entry.id);
    if (!p) return;
    const v = p.car;
    const s = c.s;
    v.x = s.x;
    v.y = s.y;
    v.z = s.z;
    v.vx = s.vx;
    v.vz = s.vz;
    v.heading = s.heading;
    v.speed = s.speed;
    v.d = c.lastD;
    v.lat = c.lat;
    v.index = c.index;
    v.sc = c.sc;
    v.s = c.scS;
    v.progress = c.progress;
    v.place = c.place;
    v.air = (s.flags & F_AIR) !== 0;
    v.falling = (s.flags & F_FALLING) !== 0;
    v.finished = c.finished;
    v.active = c.status === 'online';
    v.drift = s.drift;
  }

  /** a player asks to use the ability in a slot (the combat world decides whether it fires) */
  onUse(id: number, slot: number, dir: Dir, seq: number) {
    if (this.phase !== 'racing' || !this.cars.has(id)) return false;
    return this.combat.use(id, slot, dir, seq);
  }

  /** a player's own car hit a wall or fell: the damage is computed here, from plausible numbers only */
  onImpact(id: number, what: 'wall' | 'fall', speed: number, now: number) {
    const c = this.cars.get(id);
    if (!c || this.phase !== 'racing' || !Number.isFinite(speed) || speed < 0 || now - c.lastImpact < 300) return false;
    if (speed > c.vmax + 10) return false;
    if (what === 'fall') {
      const gap = this.track.gap;
      const nearGap = !!gap && this.track.ahead(gap.gapStart - 40, c.lastD) < gap.gapEnd - gap.gapStart + 80;
      if (!nearGap && !(c.s.flags & F_FALLING)) return false;
    }
    c.lastImpact = now;
    this.combat.reportImpact(id, what, speed);
    return true;
  }

  /**
   * A player's car touched another one. Accepted only when the host saw the two cars together and
   * the closing speed is possible for them; the combat world counts one contact once per pair.
   */
  onBump(id: number, other: number, rel: number, now: number) {
    const a = this.cars.get(id);
    const b = this.cars.get(other);
    if (!a || !b || a === b || this.phase !== 'racing' || !Number.isFinite(rel) || rel <= 0 || now - a.lastBump < 150) return false;
    const sa = Math.abs(a.s.speed);
    const sb = Math.abs(b.s.speed);
    if (Math.hypot(a.s.x - b.s.x, a.s.z - b.s.z) > 4 + (sa + sb) * 0.3) return false;
    a.lastBump = now;
    return this.combat.collide(id, other, Math.min(rel, sa + sb + 4));
  }

  /** runs the combat up to `now` and sends what happened */
  private stepCombat(now: number) {
    const dt = Math.min(0.25, Math.max(0, (now - this.combatAt) / 1000));
    this.combatAt = now;
    for (const c of this.cars.values()) this.syncView(c);
    if (dt > 0) this.combat.tick(dt);
    const ev = this.combat.drain();
    if (ev.length) {
      this.host.broadcast({ t: 'ce', ev: packEvents(ev) });
      if (ev.some((e) => e.type === 'score' || e.type === 'hit')) this.standingsDirty = true;
    }
    if (now >= this.combatSnapAt) {
      this.combatSnapAt = Math.max(now - COMBAT_SNAP_MS, this.combatSnapAt + COMBAT_SNAP_MS);
      this.host.broadcast({ t: 'cs', s: this.snaps.next(this.combat, now) });
    }
    for (const c of this.cars.values()) {
      const p = this.combat.players.get(c.entry.id);
      if (p && (p.score.total !== c.points || p.hits !== c.hits)) {
        c.points = p.score.total;
        c.hits = p.hits;
        this.standingsDirty = true;
      }
    }
  }

  // ---------------------------------------------------------------------------------------- tick

  tick(now: number) {
    if (this.phase === 'over') return;
    if (this.phase === 'loading') {
      const all = [...this.cars.values()];
      if (all.length && all.every((c) => c.loaded)) {
        this.phase = 'countdown';
        this.goAt = now + (this.opts.countdownMs ?? NET.COUNTDOWN_MS);
        this.host.broadcast({ t: 'go', at: this.goAt });
        log.info(`match ${this.id}: all ${all.length} loaded, green light in ${NET.COUNTDOWN_MS} ms`);
      } else if (now > this.loadDeadline || !all.length) {
        const late = all.filter((c) => !c.loaded);
        const slow = late.map((c) => c.entry.name).join(', ');
        // online: whoever is ready starts; the next tick finds everybody loaded
        if (all.length - late.length >= NET.MIN_PLAYERS && this.host.dropSlow?.(late.map((c) => c.entry.id))) return;
        this.phase = 'over';
        this.host.onEnd(null, { key: 'loadFailed', name: slow });
      }
      return;
    }
    if (this.phase === 'countdown' && now >= this.goAt) {
      this.phase = 'racing';
      this.combatAt = now;
    }

    this.rank();
    if (this.phase === 'racing') this.stepCombat(now);
    this.flushSnapshot(now);
    if (this.standingsDirty && now - this.lastStandings >= NET.STANDINGS_MIN_MS) {
      this.standingsDirty = false;
      this.lastStandings = now;
      this.host.broadcast({ t: 'standings', rows: this.standings() });
    }

    if (this.phase !== 'racing') return;
    const cars = [...this.cars.values()];
    let over = cars.length === 0;
    if (this.battle) over ||= now >= this.goAt + this.durationMs;
    else over ||= cars.every((c) => c.finished) || (this.finishDeadline > 0 && now >= this.finishDeadline);
    if (over) this.end();
  }

  /** LAN: sends the car states that arrived since the last snapshot right away (the room coalesces calls) */
  relay(now: number) {
    if (this.opts.queued || this.phase === 'loading' || this.phase === 'over') return;
    this.flushSnapshot(now);
  }

  private flushSnapshot(now: number) {
    const list = this.sendList;
    list.length = 0;
    if (this.opts.queued) {
      for (const c of this.cars.values()) {
        if (c.queue.length) {
          for (const s of c.queue) list.push({ id: c.entry.id, s });
          c.queue.length = 0;
        } else if (c.dirty || now - c.lastSent >= NET.KEYFRAME_MS) {
          // a car that was moved back by a correction, or one that has been silent for a while
          list.push({ id: c.entry.id, s: c.s });
        } else continue;
        c.lastSent = now;
        c.dirty = false;
      }
      const only = list.length && list.every((x) => x.id === list[0].id) ? list[0].id : -1;
      if (list.length) this.host.broadcastBinary(encodeSnapshot(now, list, list.length), only);
      return;
    }
    for (const c of this.cars.values()) {
      if (c.dirty || now - c.lastSent >= NET.KEYFRAME_MS) {
        c.dirty = false;
        c.lastSent = now;
        list.push({ id: c.entry.id, s: c.s });
      }
    }
    // a snapshot with a single car (the usual case with immediate relay) is not sent back to its driver
    if (list.length) this.host.broadcastBinary(encodeSnapshot(now, list, list.length), list.length === 1 ? list[0].id : -1);
  }

  private rank() {
    const byScore = this.battle || this.settings.mode === 'combat';
    const sorted = [...this.cars.values()].sort((a, b) => {
      if (byScore) return b.points - a.points || (this.battle ? 0 : b.progress - a.progress) || b.hits - a.hits || a.entry.slot - b.entry.slot;
      if (a.finished && b.finished) return (a.finishTime ?? 0) - (b.finishTime ?? 0);
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    sorted.forEach((c, i) => {
      if (c.place !== i + 1) {
        c.place = i + 1;
        this.standingsDirty = true;
      }
    });
  }

  standings(): StandingInfo[] {
    return [...this.cars.values()].map((c) => ({
      id: c.entry.id,
      place: c.place,
      lap: c.lap,
      progress: Math.round(c.progress * 10) / 10,
      cp: c.cp,
      finished: c.finished,
      finishTime: c.finishTime,
      points: c.points,
      hits: c.hits,
      status: c.status,
    }));
  }

  private end() {
    this.phase = 'over';
    this.rank();
    const rows: ResultInfo[] = [...this.cars.values()]
      .sort((a, b) => a.place - b.place)
      .map((c) => {
        const sc = this.combat.players.get(c.entry.id)?.score ?? { racing: 0, combat: 0, skill: 0, total: c.points };
        const coins = Math.round(
          raceCoins({ mode: this.settings.mode, place: c.place, points: sc.total, finished: c.finished || this.battle, laps: this.laps, duration: this.durationMs / 1000 }),
        );
        return {
          id: c.entry.id,
          name: c.entry.name,
          carId: c.entry.carId,
          color: carColor(c.entry.carId, c.entry.paint),
          place: c.place,
          time: c.finished ? c.finishTime : null,
          points: sc.total,
          hits: c.hits,
          coins,
          score: { racing: sc.racing, combat: sc.combat, skill: sc.skill },
          avatar: c.entry.avatar,
          uid: c.entry.uid,
        };
      });
    log.info(`match ${this.id} over: ${rows.map((r) => `${r.place}. ${r.name} (${r.points})`).join(', ')}; ${this.combat.history.length} combat events`);
    this.host.onEnd(rows);
  }

  /** debug / tests */
  inspect(id: number) {
    const c = this.cars.get(id);
    const p = this.combat.players.get(id);
    return c ? { progress: c.progress, cp: c.cp, lap: c.lap, finished: c.finished, violations: c.violations, place: c.place, hp: p?.hp ?? 0, slots: p?.slots.map((x) => x?.ability ?? null) ?? [] } : null;
  }
}
