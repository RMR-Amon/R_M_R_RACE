/**
 * What the game draws and shows of the combat. The shapes are the same whether the combat world
 * runs in this page (single player) or on the host (LAN / online): there the host sends a compact
 * snapshot ('cs') ten times a second plus every event ('ce'), and CombatMirror keeps a copy that the
 * engine reads exactly like the local world. The mirror never decides anything: it only shows the
 * host's results and moves projectiles on between two snapshots.
 *
 * Pure TypeScript (browser, Node host and Durable Object).
 */
import { CURB_W, type Track } from '../track';
import { ABILITY_IDS, COMBAT_RULES as R, type AbilityId, type Dir } from './config';
import type { CombatEvent, CombatWorld, Scores, ShotKind, Slot } from './world';

// ------------------------------------------------------------------------------------------ shapes

export interface PlayerState {
  id: number;
  hp: number;
  shield: number;
  shieldMax: number;
  shieldT: number;
  shieldRear: boolean;
  disabledT: number;
  invulnT: number;
  shockT: number;
  boostT: number;
  brakeT: number;
  slots: (Slot | null)[];
  readyAt: Record<AbilityId, number>;
  gcdUntil: number;
  score: Scores;
  combo: { count: number; until: number };
  hits: number;
}

export interface ShotState {
  id: number;
  kind: ShotKind;
  owner: number;
  dir: Dir;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  target: number;
  /** seconds until it destroys itself (the rocket's countdown) */
  life: number;
}

export interface MineState {
  id: number;
  owner: number;
  x: number;
  y: number;
  z: number;
  fromX: number;
  fromZ: number;
  launchedAt: number;
  landAt: number;
  armAt: number;
  dieAt: number;
  radius: number;
}

export interface FieldState {
  id: number;
  owner: number;
  x: number;
  y: number;
  z: number;
  liveAt: number;
  dieAt: number;
  radius: number;
}

export interface PickupState {
  id: number;
  x: number;
  y: number;
  z: number;
  d: number;
  lat: number;
  ability: AbilityId;
  active: boolean;
}

/** read by the renderer and the HUD (CombatWorld and CombatMirror both have this shape) */
export interface CombatState {
  readonly time: number;
  readonly players: ReadonlyMap<number, PlayerState>;
  readonly shots: readonly ShotState[];
  readonly mines: readonly MineState[];
  readonly fields: readonly FieldState[];
  readonly pickups: readonly PickupState[];
}

// ------------------------------------------------------------------------------------------ pickups

/**
 * Where the pickups stand: across the designed item rows of a race track (straights before and after
 * bends, away from jumps, barricades and shortcut mouths) and in the middle of every shortcut, or
 * the free spots of the arena. The host
 * and every client compute the same list from the track, so only the abilities travel over the net.
 * Pickup i gets the id i + 1 (the combat world creates them first).
 */
export function pickupSpots(tr: Track): { x: number; y: number; z: number; d: number; lat: number }[] {
  const out: { x: number; y: number; z: number; d: number; lat: number }[] = [];
  const add = (x: number, z: number, road: number, d: number, lat: number) => out.push({ x, y: road + 1.4, z, d, lat });
  if (tr.oval) {
    for (const p of tr.arenaBoxes) add(p.x, p.z, 0, -1, 0);
    return out;
  }
  const n: number = R.PICKUPS.PER_ROW;
  const hw = tr.halfWidth;
  const spread = R.PICKUPS.ROW_SPREAD;
  for (const d of tr.itemRows) {
    for (let i = 0; i < n; i++) {
      const lat = (n === 1 ? 0 : -spread + (2 * spread * i) / (n - 1)) * hw;
      const p = tr.pointAt(d, lat);
      add(p.x, p.z, tr.levelAt({ d, lat, sc: -1, s: 0 }), d, lat);
    }
  }
  // every shortcut gets a pair in its middle; their d is -(10 + shortcut number): not a place on the
  // main road, the same for both blocks of the pair
  const m: number = R.PICKUPS.PER_SHORTCUT;
  tr.shortcuts.forEach((sc, k) => {
    const mid = tr.scPoint(sc, sc.length / 2);
    for (let i = 0; i < m; i++) {
      const lat = (m === 1 ? 0 : -0.5 + i / (m - 1)) * R.PICKUPS.SHORTCUT_GAP;
      add(mid.x + mid.nx * lat, mid.z + mid.nz * lat, mid.y, -(10 + k), lat);
    }
  });
  return out;
}

// ------------------------------------------------------------------------------------------ snapshot

/**
 * The host's combat state as compact JSON (numbers only). Times are absolute (world time, 0 = not
 * running), so a player's row only changes when something happens to that player: the host sends
 * the rows that changed (all of them in a full snapshot, once a second) and the projectiles, mines
 * and fields that exist (a missing list is an empty one).
 */
export interface CombatSnap {
  /** world time (s) */
  t: number;
  /** player rows that changed: see PLAYER_FIELDS, then 3 × (ability, charges, order), then the 8 ready times */
  p?: number[][];
  /** shots: id, kind, owner, dir, x, y, z, heading, speed, target, seconds left */
  s?: number[][];
  /** mines: id, owner, x, y, z, fromX, fromZ, launchedAt, landAt, armAt, dieAt, radius */
  m?: number[][];
  /** shock fields: id, owner, x, y, z, liveAt, dieAt, radius */
  f?: number[][];
  /** pickups in order (ability index, -1 while collected); only when they changed */
  k?: number[];
  /** every player row and the pickups are included */
  full?: 1;
}

const SHOT_KINDS: readonly ShotKind[] = ['shunt', 'bolt'];
const r2 = (v: number) => Math.round(v * 100) / 100;
export const PLAYER_FIELDS = 19;

/** an absolute time to 1/20 s (0: over); coarse on purpose, so a row does not change by rounding */
const at20 = (v: number) => (v > 0 ? Math.round(v * 20) / 20 : 0);

/** a full snapshot of the world (every row, the pickups) */
export function snapOf(w: CombatWorld): CombatSnap & { p: number[][]; k: number[] } {
  const t = w.time;
  const end = (left: number) => (left > 0 ? at20(t + left) : 0);
  const p: number[][] = [];
  for (const q of w.players.values()) {
    const row = [
      q.id, r2(q.hp), r2(q.shield), r2(q.shieldMax), end(q.shieldT), q.shieldRear ? 1 : 0, end(q.disabledT), end(q.invulnT), end(q.shockT),
      end(q.boostT), end(q.brakeT), q.score.racing, q.score.combat, q.score.skill, q.score.total, q.combo.count, at20(q.combo.until), at20(q.gcdUntil), q.hits,
    ];
    for (const s of q.slots) row.push(s ? ABILITY_IDS.indexOf(s.ability) : -1, s ? s.charges : 0, s ? s.order : 0);
    for (const a of ABILITY_IDS) row.push(q.readyAt[a] > t ? at20(q.readyAt[a]) : 0);
    p.push(row);
  }
  const snap: CombatSnap & { p: number[][]; k: number[] } = { t: Math.round(t * 1000) / 1000, p, k: w.pickups.map((k) => (k.active ? ABILITY_IDS.indexOf(k.ability) : -1)), full: 1 };
  const s = w.shots.filter((x) => !x.dead).map((x) => [x.id, SHOT_KINDS.indexOf(x.kind), x.owner, x.dir, r2(x.x), r2(x.y), r2(x.z), Math.round(x.heading * 1000) / 1000, r2(x.speed), x.target, r2(Math.max(0, x.life))]);
  if (s.length) snap.s = s;
  if (w.mines.length) snap.m = w.mines.map((m) => [m.id, m.owner, r2(m.x), r2(m.y), r2(m.z), r2(m.fromX), r2(m.fromZ), r2(m.launchedAt), r2(m.landAt), r2(m.armAt), r2(m.dieAt), r2(m.radius)]);
  if (w.fields.length) snap.f = w.fields.map((f) => [f.id, f.owner, r2(f.x), r2(f.y), r2(f.z), r2(f.liveAt), r2(f.dieAt), r2(f.radius)]);
  return snap;
}

/**
 * The host's sender: each snapshot carries only the player rows and pickups that changed since the
 * previous one, and everything once a second (FULL_MS) or when asked (a player came back).
 */
export class SnapSender {
  static readonly FULL_MS = 1000;
  private rows = new Map<number, string>();
  private pickups = '';
  private fullAt = 0;

  /** the next snapshot sent at `now` (ms) contains everything */
  forceFull() {
    this.fullAt = 0;
  }

  next(w: CombatWorld, now: number): CombatSnap {
    const snap: CombatSnap = snapOf(w);
    const full = now >= this.fullAt;
    if (full) this.fullAt = now + SnapSender.FULL_MS;
    const rows: number[][] = [];
    for (const row of snap.p!) {
      const key = row.join(',');
      if (!full && this.rows.get(row[0]) === key) continue;
      this.rows.set(row[0], key);
      rows.push(row);
    }
    const k = snap.k!.join(',');
    if (full || k !== this.pickups) this.pickups = k;
    else delete snap.k;
    if (rows.length) snap.p = rows;
    else delete snap.p;
    if (!full) delete snap.full;
    return snap;
  }
}

/** events as they travel: positions rounded, nothing undefined */
export function packEvents(list: readonly CombatEvent[]): CombatEvent[] {
  return list.map((e) => {
    const o = { ...e } as Record<string, unknown>;
    for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
    if (typeof o.x === 'number') o.x = Math.round(o.x * 10) / 10;
    if (typeof o.z === 'number') o.z = Math.round(o.z * 10) / 10;
    return o as unknown as CombatEvent;
  });
}

const newPlayer = (id: number): PlayerState => {
  const readyAt = {} as Record<AbilityId, number>;
  for (const a of ABILITY_IDS) readyAt[a] = 0;
  return {
    id, hp: R.HEALTH.MAX, shield: 0, shieldMax: 0, shieldT: 0, shieldRear: false, disabledT: 0, invulnT: 0, shockT: 0, boostT: 0, brakeT: 0,
    slots: Array.from({ length: R.SLOTS }, () => null), readyAt, gcdUntil: 0,
    score: { racing: 0, combat: 0, skill: 0, total: 0 }, combo: { count: 0, until: 0 }, hits: 0,
  };
};

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const ability = (v: unknown): AbilityId | null => (typeof v === 'number' && v >= 0 && v < ABILITY_IDS.length ? ABILITY_IDS[v | 0] : null);

/**
 * The client's copy of the host's combat state. `apply` takes a snapshot, `push` takes events (each
 * one once, in order), `advance` moves time and projectiles on between snapshots.
 */
export class CombatMirror implements CombatState {
  time = 0;
  readonly players = new Map<number, PlayerState>();
  shots: ShotState[] = [];
  mines: MineState[] = [];
  fields: FieldState[] = [];
  readonly pickups: PickupState[];
  /** highest event id handled (the host numbers them in order) */
  private lastEvent = 0;
  private fresh: CombatEvent[] = [];
  private synced = false;

  constructor(
    private readonly track: Track,
    ids: readonly number[],
    abilities: boolean,
  ) {
    for (const id of ids) this.players.set(id, newPlayer(id));
    this.pickups = abilities
      ? pickupSpots(track).map((p, i) => ({ id: i + 1, ...p, ability: ABILITY_IDS[i % ABILITY_IDS.length], active: false }))
      : [];
  }

  /** the first snapshot has arrived (before it the pickups are not shown) */
  get ready() {
    return this.synced;
  }

  apply(snap: CombatSnap) {
    if (!snap || typeof snap.t !== 'number') return;
    // a late snapshot never takes time back (projectiles would jump backwards)
    if (this.synced && snap.t < this.time - 0.5) return;
    // the pickups are known once a snapshot carried them
    if (Array.isArray(snap.k)) this.synced = true;
    const t = num(snap.t);
    this.time = t;
    const left = (v: unknown) => Math.max(0, num(v) - t);
    for (const row of Array.isArray(snap.p) ? snap.p : []) {
      const id = num(row[0], -1);
      let q = this.players.get(id);
      if (!q) {
        q = newPlayer(id);
        this.players.set(id, q);
      }
      q.hp = num(row[1], R.HEALTH.MAX);
      q.shield = num(row[2]);
      q.shieldMax = num(row[3]);
      q.shieldT = left(row[4]);
      q.shieldRear = row[5] === 1;
      q.disabledT = left(row[6]);
      q.invulnT = left(row[7]);
      q.shockT = left(row[8]);
      q.boostT = left(row[9]);
      q.brakeT = left(row[10]);
      q.score = { racing: num(row[11]), combat: num(row[12]), skill: num(row[13]), total: num(row[14]) };
      q.combo = { count: num(row[15]), until: num(row[16]) };
      q.gcdUntil = num(row[17]);
      q.hits = num(row[18]);
      for (let i = 0; i < R.SLOTS; i++) {
        const a = ability(row[PLAYER_FIELDS + i * 3]);
        q.slots[i] = a ? { ability: a, charges: num(row[PLAYER_FIELDS + i * 3 + 1]), order: num(row[PLAYER_FIELDS + i * 3 + 2]) } : null;
      }
      ABILITY_IDS.forEach((a, i) => (q!.readyAt[a] = num(row[PLAYER_FIELDS + R.SLOTS * 3 + i])));
    }
    this.shots = (snap.s ?? []).map((v) => ({
      id: num(v[0]), kind: SHOT_KINDS[num(v[1])] ?? 'bolt', owner: num(v[2]), dir: v[3] === -1 ? -1 : 1,
      x: num(v[4]), y: num(v[5]), z: num(v[6]), heading: num(v[7]), speed: num(v[8]), target: num(v[9], -1), life: num(v[10]),
    }));
    this.mines = (snap.m ?? []).map((v) => ({
      id: num(v[0]), owner: num(v[1]), x: num(v[2]), y: num(v[3]), z: num(v[4]), fromX: num(v[5]), fromZ: num(v[6]),
      launchedAt: num(v[7]), landAt: num(v[8]), armAt: num(v[9]), dieAt: num(v[10]), radius: num(v[11], R.MINE.RADIUS),
    }));
    this.fields = (snap.f ?? []).map((v) => ({ id: num(v[0]), owner: num(v[1]), x: num(v[2]), y: num(v[3]), z: num(v[4]), liveAt: num(v[5]), dieAt: num(v[6]), radius: num(v[7], R.SHOCK.RADIUS) }));
    (snap.k ?? []).forEach((v, i) => {
      const k = this.pickups[i];
      if (!k) return;
      const a = ability(v);
      k.active = !!a;
      if (a) k.ability = a;
    });
  }

  /** events from the host; each is handled once. The ones not seen before are returned by drain() */
  push(list: readonly CombatEvent[]) {
    for (const e of list) {
      if (!e || typeof e.id !== 'number' || e.id <= this.lastEvent) continue;
      this.lastEvent = e.id;
      this.fresh.push(e);
      this.applyEvent(e);
    }
  }

  drain(): CombatEvent[] {
    const out = this.fresh;
    this.fresh = [];
    return out;
  }

  /** what an event changes right away (the next snapshot confirms it) */
  private applyEvent(e: CombatEvent) {
    const dst = e.dst >= 0 ? this.players.get(e.dst) : undefined;
    switch (e.type) {
      case 'hit':
        if (dst) {
          if (typeof e.hp === 'number') dst.hp = e.hp;
          if (typeof e.shield === 'number') dst.shield = e.shield;
        }
        break;
      case 'block':
        if (typeof e.shield === 'number') {
          const def = this.players.get(e.src);
          if (def) def.shield = e.shield;
        }
        break;
      case 'repair':
      case 'recover':
        if (dst && typeof e.hp === 'number') {
          dst.hp = e.hp;
          if (e.type === 'recover') {
            dst.disabledT = 0;
            dst.invulnT = R.HEALTH.RECOVER_INVULN;
          }
        }
        break;
      case 'disable':
        if (dst) {
          dst.hp = 0;
          dst.disabledT = R.HEALTH.DISABLED_TIME;
        }
        break;
      case 'shieldBreak':
      case 'shieldEnd':
        if (dst) {
          dst.shield = 0;
          dst.shieldT = 0;
        }
        break;
      case 'shieldUp':
        if (dst && typeof e.shield === 'number') {
          dst.shield = e.shield;
          dst.shieldMax = e.shield;
          dst.shieldRear = e.dir === -1;
          // the snapshot knows the exact end (perks change it); until then the usual duration since the event
          if (dst.shieldT <= 0) dst.shieldT = Math.max(0, (e.dir === -1 ? R.SHIELD.REAR_DURATION : R.SHIELD.DURATION) - Math.max(0, this.time - num(e.t)));
        }
        break;
      case 'pickup': {
        const k = typeof e.ent === 'number' ? this.pickups[e.ent - 1] : undefined;
        if (k) {
          k.active = e.src < 0;
          if (e.ability) k.ability = e.ability;
        }
        break;
      }
      case 'intercept':
      case 'expire':
      case 'miss':
      case 'mineHit':
        if (typeof e.ent === 'number') this.removeEntity(e.ent);
        break;
    }
  }

  private removeEntity(id: number) {
    this.shots = this.shots.filter((s) => s.id !== id);
    this.mines = this.mines.filter((s) => s.id !== id);
  }

  /** time passes on this page: timers run down, projectiles keep flying (between the walls) */
  advance(dt: number) {
    if (dt <= 0 || !this.synced) return;
    this.time += dt;
    for (const q of this.players.values()) {
      q.shieldT = Math.max(0, q.shieldT - dt);
      q.disabledT = Math.max(0, q.disabledT - dt);
      q.invulnT = Math.max(0, q.invulnT - dt);
      q.shockT = Math.max(0, q.shockT - dt);
      q.boostT = Math.max(0, q.boostT - dt);
      q.brakeT = Math.max(0, q.brakeT - dt);
    }
    const tr = this.track;
    for (const s of this.shots) {
      s.life = Math.max(0, s.life - dt);
      s.x += Math.sin(s.heading) * s.speed * dt;
      s.z += Math.cos(s.heading) * s.speed * dt;
      if (s.kind !== 'bolt' && !tr.oval) {
        // a homing shot follows the road: keep the guess between the walls
        const pr = tr.project(s.x, s.z);
        const lim = tr.halfWidth + CURB_W;
        if (pr.sc < 0 && Math.abs(pr.lat) > lim) {
          const p = tr.pointAt(pr.d, Math.sign(pr.lat) * lim);
          s.x = p.x;
          s.z = p.z;
        }
      }
    }
    this.fields = this.fields.filter((f) => f.dieAt > this.time);
    this.mines = this.mines.filter((m) => m.dieAt > this.time);
  }
}
