/**
 * Bridge between a running Game (3D engine) and the network session.
 *
 * The engine only ever talks to this object: it reads the host clock, remote car states, the
 * authoritative standings and the host's combat state, pushes its own car state and its requests
 * (use an ability, report a wall hit or a contact), and drains a queue of incoming events once per
 * frame. The network code never reaches into the engine.
 */
import { NET, ONLINE } from './config';
import {
  F2_TELEPORT,
  F_FALLING,
  decodeSnapshot,
  newCarState,
  type CarState,
  type ClientMsg,
  type MatchInfo,
  type StandingInfo,
} from './protocol';
import type { CombatEvent } from '../game/combat/world';
import type { CombatSnap } from '../game/combat/view';

/** one message of the host about the combat: a snapshot or a batch of events */
export type CombatUpdate = { snap: CombatSnap; events?: undefined } | { events: CombatEvent[]; snap?: undefined };
const NO_COMBAT: CombatUpdate[] = [];
import { BatchSender, LocalSender, RemoteBuffer } from './sync';

/** what the race needs from the connection (see connection.ts) */
export interface RaceConn {
  readonly rtt: number;
  readonly state: 'connecting' | 'open' | 'reconnecting' | 'closed';
  serverNow(at?: number): number;
  send(msg: ClientMsg): void;
  sendBinary(buf: ArrayBuffer): void;
}

export type RaceEvent =
  | { k: 'left'; id: number }
  | { k: 'correct'; x: number; y: number; z: number; heading: number };

export class RaceLink {
  /** the host's "green light" time (host clock, ms); null while players are still loading */
  goAt: number | null = null;
  readonly standings = new Map<number, StandingInfo>();
  /** bumped on every standings update */
  standingsVersion = 0;
  private readonly remotes = new Map<number, RemoteBuffer>();
  private readonly sender: LocalSender | BatchSender;
  /** how far in the past remote cars are drawn; online it follows the measured network */
  private delay: number = NET.INTERP_DELAY_MS;
  private lateAvg = -1;
  private lateDev = 0;
  private delayAt = performance.now();
  /** LAN: eased forward projection of each remote car (see sampleRemote) */
  private lead = new Map<number, { x: number; z: number; at: number }>();
  private readonly scratch = newCarState();
  private events: RaceEvent[] = [];
  /** combat from the host, in the order it arrived (snapshots only carry changes: none may be skipped) */
  private combat: CombatUpdate[] = [];
  /** numbers the ability requests of this race (the host drops repeats) */
  private useSeq = 0;
  private loadedSent = false;
  disposed = false;
  // ---- monitoring: packets per second in both directions (1 s windows)
  private rxCount = 0;
  private txCount = 0;
  private winStart = performance.now();
  /** snapshots received per second (≈ host network tick while cars move) */
  rxHz = 0;
  /** own car states sent per second */
  txHz = 0;

  constructor(
    readonly info: MatchInfo,
    readonly localId: number,
    private readonly conn: RaceConn,
    private readonly nextN: () => number,
  ) {
    this.sender = info.net ? new BatchSender(info.net.sampleHz, info.net.sendHz, ONLINE.MAX_BATCH) : new LocalSender();
    for (const r of info.roster) if (r.id !== localId) this.remotes.set(r.id, new RemoteBuffer());
    if (info.goAt !== undefined) this.goAt = info.goAt;
  }

  /** host clock in ms */
  now() {
    return this.conn.serverNow();
  }

  get rtt() {
    return this.conn.rtt;
  }

  get connState() {
    return this.conn.state;
  }

  /** the 3D scene is built: tell the host we are ready for the countdown */
  loaded() {
    if (this.loadedSent) return;
    this.loadedSent = true;
    this.conn.send({ t: 'loaded', n: this.nextN() });
  }

  // ------------------------------------------------------------------ incoming (called by the session)

  /** `at`: when it arrived (performance.now()), not when the page got round to it */
  onSnapshot(view: DataView, at = performance.now()) {
    this.rxCount++;
    const now = this.conn.serverNow(at);
    let newest = -Infinity;
    decodeSnapshot(view, this.scratch, (id, s) => {
      const b = this.remotes.get(id);
      if (!b) return;
      // repeated keyframes carry an old timestamp: they say nothing about the network
      if (s.t > b.newest && s.t > newest) newest = s.t;
      b.push(s);
    });
    if (newest > -Infinity) this.measure(now - newest);
  }

  /** lateness of a fresh sample (transit + jitter): running average and mean deviation */
  private measure(late: number) {
    if (late < -200 || late > 2000) return;
    if (this.lateAvg < 0) {
      this.lateAvg = Math.max(0, late);
      this.lateDev = 20;
      this.delay = this.target();
      return;
    }
    const d = late - this.lateAvg;
    this.lateAvg += d * 0.08;
    this.lateDev += (Math.abs(d) - this.lateDev) * 0.08;
  }

  /**
   * The next message must normally arrive before the drawn moment catches up with the newest sample.
   * LAN: the host relays every state as soon as it arrives, so one send interval of the other car plus
   * the measured jitter is enough (45–180 ms instead of a fixed 110 ms).
   */
  private target() {
    if (!this.info.net) {
      const gap = 1000 / NET.CLIENT_SEND_HZ;
      return Math.min(NET.LAN_INTERP_MAX_MS, Math.max(NET.LAN_INTERP_MIN_MS, this.lateAvg + gap + this.lateDev * 2.5 + 5));
    }
    const gap = 1000 / this.info.net.sendHz;
    return Math.min(ONLINE.INTERP_MAX_MS, Math.max(ONLINE.INTERP_MIN_MS, this.lateAvg + gap + this.lateDev * 3 + 10));
  }

  /** moves the delay slowly, so cars never visibly jump: 8 % faster / 5 % slower playback at most */
  private tickDelay() {
    const now = performance.now();
    const dt = Math.min(100, now - this.delayAt);
    this.delayAt = now;
    if (this.lateAvg < 0) return;
    const d = this.target() - this.delay;
    this.delay += Math.max(-0.05 * dt, Math.min(0.08 * dt, d));
  }

  /** current interpolation delay in ms (monitoring / tests) */
  get interpDelay() {
    return Math.round(this.delay);
  }

  onStandings(rows: StandingInfo[]) {
    for (const r of rows) this.standings.set(r.id, r);
    this.standingsVersion++;
  }

  onGo(at: number) {
    this.goAt = at;
  }

  queue(ev: RaceEvent) {
    if (ev.k === 'left') {
      this.remotes.delete(ev.id);
      this.lead.delete(ev.id);
      this.standings.delete(ev.id);
    }
    this.events.push(ev);
  }

  // ------------------------------------------------------------------ used by the engine

  /**
   * Interpolated state of a remote car at "now − delay". On a LAN the car is then moved forward along
   * its velocity by most of that delay (dead reckoning), so it is drawn close to where it really is
   * now, not where it was 50–100 ms ago. The projection is eased: when the car hits a wall or
   * launches from a standstill it glides to the new offset instead of jumping by metres.
   */
  sampleRemote(id: number, out: CarState): boolean {
    const b = this.remotes.get(id);
    if (!b || !b.sample(this.now() - this.delay, out)) return false;
    if (this.info.net) return true;
    const now = performance.now();
    let l = this.lead.get(id);
    if (!l) this.lead.set(id, (l = { x: 0, z: 0, at: now }));
    if (out.flags2 & F2_TELEPORT) {
      l.x = 0;
      l.z = 0;
    } else {
      const ahead = out.flags & F_FALLING ? 0 : Math.min(NET.LAN_PREDICT_MS, this.delay) / 1000;
      const k = 1 - Math.exp(-Math.min(100, now - l.at) / NET.LAN_PREDICT_EASE_MS);
      l.x += (out.vx * ahead - l.x) * k;
      l.z += (out.vz * ahead - l.z) * k;
    }
    l.at = now;
    out.x += l.x;
    out.z += l.z;
    return true;
  }

  /** hands all events received since the last call to the engine */
  drain(): RaceEvent[] {
    if (!this.events.length) return EMPTY;
    const e = this.events;
    this.events = [];
    return e;
  }

  /** the engine calls this every frame; packets leave at most at CLIENT_SEND_HZ */
  pushLocal(s: CarState): boolean {
    const buf = this.sender.next(s, performance.now());
    this.tickStats();
    this.tickDelay();
    if (!buf) return false;
    this.conn.sendBinary(buf);
    this.txCount++;
    return true;
  }

  private tickStats() {
    const now = performance.now();
    const span = now - this.winStart;
    if (span < 1000) return;
    this.rxHz = Math.round((this.rxCount * 1000) / span);
    this.txHz = Math.round((this.txCount * 1000) / span);
    this.rxCount = this.txCount = 0;
    this.winStart = now;
  }

  // ------------------------------------------------------------------ combat

  onCombatSnap(s: CombatSnap) {
    if (s && typeof s === 'object') this.combat.push({ snap: s });
  }

  onCombatEvents(ev: CombatEvent[]) {
    if (Array.isArray(ev) && ev.length) this.combat.push({ events: ev });
  }

  /** everything the host sent about the combat since the last call, in order */
  takeCombat(): CombatUpdate[] {
    if (!this.combat.length) return NO_COMBAT;
    const out = this.combat;
    this.combat = [];
    return out;
  }

  /** asks the host to use the ability in `slot`; the host decides and tells everybody */
  sendUse(slot: number, dir: 1 | -1) {
    this.useSeq++;
    this.conn.send({ t: 'use', n: this.nextN(), slot, dir, seq: this.useSeq });
  }

  sendImpact(what: 'wall' | 'fall', speed: number) {
    this.conn.send({ t: 'impact', n: this.nextN(), what, speed: Math.round(speed * 10) / 10 });
  }

  sendBump(other: number, rel: number) {
    this.conn.send({ t: 'bump', n: this.nextN(), other, rel: Math.round(rel * 10) / 10 });
  }

  get packetsSent() {
    return this.sender.sent;
  }
}

const EMPTY: RaceEvent[] = [];
