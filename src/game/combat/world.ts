/**
 * The combat simulation: pickups, the three-slot inventory, the eight abilities in both directions,
 * projectiles, mines, shock fields, health, shields, repair, scoring, combos and the match
 * event history.
 *
 * It decides every combat result. On a LAN or online it runs on the host / room server, fed with the
 * car states the players send; in single player the game runs the same code locally. The games only
 * draw what it reports and apply the effects it hands out to the cars they drive (a hit car is
 * launched / spun / pushed by its own game, which keeps driving smooth).
 *
 * Pure TypeScript: no DOM, no Node, no Three.js. Nothing here allocates per tick except new entities.
 */
import { CURB_W, SC_CURB, SC_HALF, SC_NOSE, type Track } from '../track';
import { pickupSpots } from './view';
import {
  ABILITY_IDS,
  ANTI_FARM,
  COMBAT_RULES as R,
  COMBO,
  HIT_POINTS,
  MODE_RULES,
  SCORE,
  perkMods,
  type AbilityId,
  type CombatMode,
  type DamageKind,
  type Dir,
  type PerkId,
  type PerkMods,
  type ScoreCategory,
  type ScoreKind,
} from './config';

// ------------------------------------------------------------------------------------------ types

/** what the world needs to know about a car (refreshed by its owner before every tick) */
export interface CarView {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  heading: number;
  speed: number;
  /** track position: distance along the race, lateral offset, sample index, shortcut (-1 = none) */
  d: number;
  lat: number;
  index: number;
  sc: number;
  s: number;
  /** total race progress (m, laps included) */
  progress: number;
  place: number;
  air: boolean;
  falling: boolean;
  finished: boolean;
  /** connected and driving (a dropped player is neither a target nor scored) */
  active: boolean;
  /** 0..1 drift quality (a good drift shakes off a homing lock) */
  drift: number;
}

export const newCarView = (): CarView => ({
  x: 0, y: 0, z: 0, vx: 0, vz: 0, heading: 0, speed: 0, d: 0, lat: 0, index: 0, sc: -1, s: 0, progress: 0, place: 1,
  air: false, falling: false, finished: false, active: true, drift: 0,
});

export interface Slot {
  ability: AbilityId;
  /** uses left (the bolts: bullets) */
  charges: number;
  /** pickup order, unique in a match: when every slot is full the oldest one is replaced */
  order: number;
}

export interface Scores {
  racing: number;
  combat: number;
  skill: number;
  total: number;
}

export interface CombatPlayer {
  id: number;
  team: number;
  mass: number;
  perks: PerkId[];
  mods: PerkMods;
  car: CarView;
  hp: number;
  /** shield: remaining capacity and time; rear = the backward barrier (blocks attacks from behind only) */
  shield: number;
  shieldT: number;
  shieldMax: number;
  shieldRear: boolean;
  /** the shield has blocked something since it went up (scores "successful defensive activation" once) */
  shieldBlocked: boolean;
  disabledT: number;
  invulnT: number;
  shockT: number;
  boostT: number;
  brakeT: number;
  slots: (Slot | null)[];
  /** match time when each ability can be used again */
  readyAt: Record<AbilityId, number>;
  gcdUntil: number;
  score: Scores;
  combo: { count: number; until: number };
  /** victim id → match time of the last scored attack on it */
  scoredOn: Map<number, number>;
  /** attacker id → match time of the last scored block against it */
  blockedFrom: Map<number, number>;
  lastHitBy: { id: number; t: number } | null;
  /** recent score for the inflation guard: [time, points] */
  recent: [number, number][];
  hits: number;
  damageTaken: number;
  /** laps: the one being driven and whether it was clean so far */
  lap: number;
  lapClean: boolean;
  /** last request sequence handled (retransmitted requests are dropped) */
  seq: number;
  pickups: number;
  overtakes: Map<number, number>;
  /** places gained but not yet held long enough to count as an overtake: rival id → since */
  passing: Map<number, number>;
  /** whether this car was ahead of each rival at the last step */
  ahead: Map<number, boolean>;
  /** victim id → bolt pickup that last scored on it (all bullets of one pickup score) */
  scoredBurst: Map<number, number>;
  finishedAt: number;
}

export type ShotKind = 'shunt' | 'bolt';

/** what an attack did (see CombatWorld.damage) */
export type HitResult = 'hit' | 'kill' | 'blocked' | 'immune';

/** attacks that landed (combat modes: HIT_POINTS.HIT each) */
const HIT_KINDS: ReadonlySet<ScoreKind> = new Set(['hit', 'shunt', 'bolt', 'barge', 'mine', 'shock']);

export interface Shot {
  id: number;
  kind: ShotKind;
  owner: number;
  dir: Dir;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  life: number;
  target: number;
  /** the car that shook it off with a drift (it can no longer hit that car) */
  dodged: number;
  retargetT: number;
  index: number;
  d: number;
  lat: number;
  sc: number;
  s: number;
  damage: number;
  maxSpeed: number;
  turn: number;
  /** bolts: the bullets of one pickup share this (its slot's order) */
  burst: number;
  /** match time it was fired (its owner is safe from it for a moment) */
  born: number;
  /** height of the road under it */
  road: number;
  /** removed at the end of this step */
  dead: boolean;
}

export interface Mine {
  id: number;
  owner: number;
  x: number;
  y: number;
  z: number;
  d: number;
  lat: number;
  /** lobbed forward: where it flies from, and when it lands */
  fromX: number;
  fromZ: number;
  landAt: number;
  launchedAt: number;
  armAt: number;
  dieAt: number;
  radius: number;
  damage: number;
}

export interface Field {
  id: number;
  owner: number;
  x: number;
  z: number;
  y: number;
  d: number;
  lat: number;
  liveAt: number;
  dieAt: number;
  radius: number;
  slow: number;
  /** cars already shocked by this field */
  hit: number[];
  damage: number;
}

export interface Pickup {
  id: number;
  x: number;
  y: number;
  z: number;
  d: number;
  lat: number;
  ability: AbilityId;
  active: boolean;
  respawnAt: number;
}

/** what a hit does to the car that receives it (applied by the game driving that car) */
export type Effect =
  | { k: 'launch'; vy: number; spin: number; speed: number }
  | { k: 'spin'; spin: number; speed: number }
  | { k: 'jolt'; speed: number; wobble: number }
  /** pushed away, then swaying for `sway` seconds (half out of control) */
  | { k: 'push'; ix: number; iz: number; sway: number }
  | { k: 'shock'; t: number; slow: number }
  | { k: 'boost'; t: number; pull: number }
  | { k: 'brake'; t: number; decel: number; floor: number }
  | { k: 'disable'; t: number }
  | { k: 'recover' }
  | { k: 'clear' };

export type EventType =
  | 'pickup' | 'use' | 'deny' | 'launch' | 'hit' | 'miss' | 'block' | 'intercept' | 'shieldUp' | 'shieldBreak' | 'shieldEnd'
  | 'mineDrop' | 'mineHit' | 'shockField' | 'shockHit' | 'barge' | 'damage' | 'repair' | 'disable'
  | 'recover' | 'nitro' | 'brake' | 'expire' | 'score' | 'overtake' | 'lap' | 'finish';

/**
 * The nitro used backward: this much of the boost's time, so many times its pull; the perk that was the
 * soft air brake (`nitroBrakeFloor`) makes it this much harder per step. (Builds before 2.3 had an air brake
 * there: NITRO.BRAKE_* are its numbers, and stay a part of the rules that this build and those play by.)
 */
const BURST = { time: 0.5, pull: 1.45, perk: 0.5 };

export interface CombatEvent {
  /** unique per match; clients drop events they have already seen */
  id: number;
  match: string;
  /** match time (s) */
  t: number;
  type: EventType;
  /** the player who caused it (-1: the world) */
  src: number;
  /** the player it happened to (-1: none) */
  dst: number;
  ability: AbilityId | null;
  dir?: Dir;
  /** score events: points (after the combo), category and reason */
  score?: number;
  cat?: ScoreCategory;
  reason?: ScoreKind;
  combo?: number;
  dmg?: number;
  kind?: DamageKind;
  /** the victim's health / shield after the event */
  hp?: number;
  shield?: number;
  fx?: Effect;
  x?: number;
  z?: number;
  /** the entity involved (shot, mine, field, pickup id) */
  ent?: number;
  /** deny: why */
  why?: 'empty' | 'cooldown' | 'disabled' | 'nobody';
}

export interface CombatOptions {
  match: string;
  mode: CombatMode;
  /** a seed for pickups (the same on every server of a match) */
  seed: number;
  /** abilities and pickups (false: a pure race, health and collisions still count) */
  abilities: boolean;
  laps: number;
}

export interface PlayerSetup {
  id: number;
  mass: number;
  perks?: PerkId[];
  team?: number;
}

// ------------------------------------------------------------------------------------------ helpers

const TAU = Math.PI * 2;
const wrapAngle = (a: number) => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  if (a < -Math.PI) a += TAU;
  return a;
};
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const SUBSTEP = 1 / 60;
/** vertical distance below which a projectile can touch a car */
const HIT_HEIGHT = 2.5;

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

// ------------------------------------------------------------------------------------------ world

export class CombatWorld {
  readonly players = new Map<number, CombatPlayer>();
  readonly shots: Shot[] = [];
  readonly mines: Mine[] = [];
  readonly fields: Field[] = [];
  readonly pickups: Pickup[] = [];
  /** the complete event history of the match */
  readonly history: CombatEvent[] = [];
  /** events not yet taken by drain() */
  private pending: CombatEvent[] = [];
  private nextId = 1;
  private nextEvent = 1;
  private orderN = 0;
  private waves: { owner: number; dir: Dir; at: number }[] = [];
  private pairHit = new Map<number, number>();
  private random: () => number;
  /** match time (s) */
  time = 0;
  /** finishing order (ids) */
  private finishers: number[] = [];
  /** the players as an array (no allocation per step) */
  private list: CombatPlayer[] = [];
  /** bolts: (pickup, victim) → bullets that hit */
  private burstHits = new Map<number, number>();

  constructor(
    readonly track: Track,
    readonly opts: CombatOptions,
    players: PlayerSetup[],
  ) {
    this.random = rng(opts.seed);
    for (const p of players) this.addPlayer(p);
    if (opts.abilities) this.buildPickups();
  }

  get rules() {
    return MODE_RULES[this.opts.mode];
  }

  addPlayer(s: PlayerSetup) {
    const perks = s.perks ?? [];
    const readyAt = {} as Record<AbilityId, number>;
    for (const a of ABILITY_IDS) readyAt[a] = 0;
    this.players.set(s.id, {
      id: s.id,
      team: s.team ?? s.id,
      mass: s.mass,
      perks,
      mods: perkMods(perks),
      car: newCarView(),
      hp: R.HEALTH.MAX,
      shield: 0,
      shieldT: 0,
      shieldMax: 0,
      shieldRear: false,
      shieldBlocked: false,
      disabledT: 0,
      invulnT: 0,
      shockT: 0,
      boostT: 0,
      brakeT: 0,
      slots: Array.from({ length: R.SLOTS }, () => null),
      readyAt,
      gcdUntil: 0,
      score: { racing: 0, combat: 0, skill: 0, total: 0 },
      combo: { count: 0, until: 0 },
      scoredOn: new Map(),
      blockedFrom: new Map(),
      lastHitBy: null,
      recent: [],
      hits: 0,
      damageTaken: 0,
      lap: 1,
      lapClean: true,
      seq: -1,
      pickups: 0,
      overtakes: new Map(),
      passing: new Map(),
      ahead: new Map(),
      scoredBurst: new Map(),
      finishedAt: 0,
    });
    this.list = [...this.players.values()];
  }

  removePlayer(id: number) {
    this.players.delete(id);
    this.list = [...this.players.values()];
  }

  /** events since the last call (the history keeps all of them) */
  drain(): CombatEvent[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  // ---------------------------------------------------------------------------------------- pickups

  /** pickups at the designed spots of the track (see pickupSpots); a row never offers an ability twice */
  private buildPickups() {
    for (const p of pickupSpots(this.track)) this.pickups.push({ id: this.nextId++, ...p, ability: 'nitro', active: true, respawnAt: 0 });
    let row: AbilityId[] = [];
    let key = NaN;
    this.pickups.forEach((p, i) => {
      // a row: the blocks across the road at one place (in the arena: every 3 boxes)
      const k = this.track.oval ? Math.floor(i / 3) : p.d;
      if (k !== key) row = [];
      key = k;
      p.ability = this.rollAbility(row);
      row.push(p.ability);
    });
  }

  private rollAbility(avoid: readonly AbilityId[] = []): AbilityId {
    const list = ABILITY_IDS.filter((a) => !avoid.includes(a));
    const total = list.reduce((s, a) => s + R.ABILITIES[a].weight, 0);
    let v = this.random() * total;
    for (const a of list) {
      v -= R.ABILITIES[a].weight;
      if (v <= 0) return a;
    }
    return list[list.length - 1];
  }

  /**
   * Puts an ability into the inventory: always a slot of its own, never on top of one already there
   * (two shields take two slots). With every slot full it replaces the oldest one.
   */
  give(p: CombatPlayer, ability: AbilityId, charges: number = R.ABILITIES[ability].charges): number {
    let i = p.slots.findIndex((s) => s === null);
    if (i < 0) i = replaceSlot(p.slots);
    p.slots[i] = { ability, charges, order: ++this.orderN };
    return i;
  }

  // ---------------------------------------------------------------------------------------- requests

  /**
   * A player uses the ability in `slot`, forward or backward. `seq` numbers the requests of one
   * player: a retransmitted request is ignored. Returns true when the ability fired.
   */
  use(id: number, slot: number, dir: Dir, seq = -1): boolean {
    const p = this.players.get(id);
    if (!p || !this.opts.abilities) return false;
    if (seq >= 0) {
      if (seq <= p.seq) return false;
      p.seq = seq;
    }
    const s = p.slots[slot];
    if (!s || s.charges <= 0) return this.deny(p, null, 'empty');
    if (p.disabledT > 0 || p.car.falling || !p.car.active || (p.car.finished && this.rules.rankBy === 'place')) return this.deny(p, s.ability, 'disabled');
    if (this.time < p.gcdUntil || this.time < p.readyAt[s.ability]) return this.deny(p, s.ability, 'cooldown');
    const a = s.ability;
    const fired = this.activate(p, a, dir, s.order);
    if (!fired) return this.deny(p, a, 'nobody');
    s.charges--;
    if (s.charges <= 0) p.slots[slot] = null;
    let cd: number = R.ABILITIES[a].cooldown;
    if (a === 'repair') cd *= p.mods.repairCooldown;
    if (a === 'barge') cd *= p.mods.bargeCooldown;
    p.readyAt[a] = this.time + cd;
    p.gcdUntil = this.time + Math.min(R.GLOBAL_COOLDOWN, cd);
    this.emit({ type: 'use', src: p.id, dst: -1, ability: a, dir, x: p.car.x, z: p.car.z });
    return true;
  }

  private deny(p: CombatPlayer, a: AbilityId | null, why: CombatEvent['why']): false {
    this.emit({ type: 'deny', src: p.id, dst: -1, ability: a, why });
    return false;
  }

  /** `order`: the pickup the ability came from (the bullets of one pickup belong together) */
  private activate(p: CombatPlayer, a: AbilityId, dir: Dir, order: number): boolean {
    const c = p.car;
    const fx = Math.sin(c.heading);
    const fz = Math.cos(c.heading);
    const m = p.mods;
    switch (a) {
      case 'shunt': {
        if (dir > 0) {
          const sx = c.x + fx * 3.2;
          const sz = c.z + fz * 3.2;
          let heading = c.heading;
          if (!this.track.oval) {
            const pr = this.track.project(sx, sz, c.index);
            const road = this.track.roadHeading(pr);
            heading = road + clamp(wrapAngle(heading - road), -0.5, 0.5);
          }
          const target = this.findTarget(p, { dir: 1, range: R.SHUNT.RANGE * m.shuntRange });
          const shot = this.spawnShot(p, 'shunt', 1, sx, c.y + 1.3, sz, heading, Math.max(R.SHUNT.SPEED_START, c.speed + 22) * m.shuntSpeed, R.SHUNT.LIFE * m.shuntLife);
          shot.target = target?.id ?? -1;
          shot.damage = R.SHUNT.DAMAGE * m.shuntDamage;
          shot.maxSpeed = R.SHUNT.SPEED_MAX * m.shuntSpeed;
          shot.turn = m.shuntTurn;
          this.emit({ type: 'launch', src: p.id, dst: shot.target, ability: 'shunt', dir, ent: shot.id, x: sx, z: sz });
        } else {
          // backward: the rocket leaves from the rear and flies against the traffic, homing in on
          // the nearest rival behind
          const sx = c.x - fx * 3.4;
          const sz = c.z - fz * 3.4;
          let heading = wrapAngle(c.heading + Math.PI);
          if (!this.track.oval) {
            const pr = this.track.project(sx, sz, c.index);
            const road = this.track.roadHeading(pr) + Math.PI;
            heading = road + clamp(wrapAngle(heading - road), -0.5, 0.5);
          }
          const target = this.findTarget(p, { dir: -1, range: R.SHUNT.BACK_RANGE * m.shuntRange });
          const shot = this.spawnShot(p, 'shunt', -1, sx, c.y + 1.3, sz, heading, R.SHUNT.BACK_SPEED_START * m.shuntSpeed, R.SHUNT.LIFE * m.shuntLife);
          shot.target = target?.id ?? -1;
          shot.damage = R.SHUNT.BACK_DAMAGE * m.shuntDamage;
          shot.maxSpeed = R.SHUNT.BACK_SPEED_MAX * m.shuntSpeed;
          shot.turn = m.shuntTurn;
          this.emit({ type: 'launch', src: p.id, dst: shot.target, ability: 'shunt', dir, ent: shot.id, x: sx, z: sz });
        }
        return true;
      }
      case 'bolt':
        // one press, one bullet
        this.fireBolt(p, dir, order);
        return true;
      case 'barge': {
        this.waves.push({ owner: p.id, dir, at: this.time + R.BARGE.DELAY * m.bargeDelay });
        return true;
      }
      case 'mine': {
        const own = this.mines.filter((x) => x.owner === p.id);
        const limit = R.MINE.PER_PLAYER + m.minePerPlayer;
        if (own.length >= limit) this.removeMine(own[0], 'expire');
        let x: number;
        let z: number;
        let landAt = this.time;
        if (dir < 0) {
          x = c.x - fx * R.MINE.BEHIND;
          z = c.z - fz * R.MINE.BEHIND;
        } else if (this.track.oval) {
          x = c.x + fx * R.MINE.AHEAD;
          z = c.z + fz * R.MINE.AHEAD;
          landAt = this.time + R.MINE.FLIGHT;
        } else {
          // lands on the road ahead, in the lane the car is in
          const pt = this.track.pointAt(c.d + R.MINE.AHEAD, clamp(c.lat, -this.track.halfWidth + 1.5, this.track.halfWidth - 1.5));
          x = pt.x;
          z = pt.z;
          landAt = this.time + R.MINE.FLIGHT;
        }
        let pr = this.track.project(x, z, c.index);
        if (pr.sc < 0 && this.track.inGap(pr.d)) {
          ({ x, z } = this.track.pointAt(this.offGap(pr.d), pr.lat));
          pr = this.track.project(x, z, c.index);
        }
        const mine: Mine = {
          id: this.nextId++, owner: p.id, x, z, y: this.track.levelAt(pr), d: pr.d, lat: pr.lat,
          fromX: c.x, fromZ: c.z, launchedAt: this.time, landAt,
          armAt: landAt + R.MINE.ARM * m.mineArm, dieAt: landAt + R.MINE.LIFE * m.mineLife,
          radius: R.MINE.RADIUS * m.mineRadius, damage: R.MINE.DAMAGE * m.mineDamage,
        };
        this.mines.push(mine);
        this.emit({ type: 'mineDrop', src: p.id, dst: -1, ability: 'mine', dir, ent: mine.id, x, z });
        return true;
      }
      case 'shock': {
        if (dir > 0) {
          // the best-placed rival still racing (never a player who finished, dropped or is falling)
          const target = this.leader(p);
          if (!target) return false;
          const n = R.SHOCK.AHEAD.length + m.shockFields;
          for (let i = 0; i < n; i++) {
            const ahead = R.SHOCK.AHEAD[Math.min(i, R.SHOCK.AHEAD.length - 1)] + Math.max(0, i - R.SHOCK.AHEAD.length + 1) * 30;
            this.spawnField(p, target.car, ahead, i);
          }
          this.emit({ type: 'shockField', src: p.id, dst: target.id, ability: 'shock', dir });
        } else {
          for (let i = 0; i < R.SHOCK.BEHIND.length; i++) this.spawnField(p, c, -R.SHOCK.BEHIND[i], i);
          this.emit({ type: 'shockField', src: p.id, dst: -1, ability: 'shock', dir });
        }
        return true;
      }
      case 'nitro': {
        // forward the long boost, backward a burst: shorter and much harder, out of a bend or away from a rival
        const burst = dir < 0;
        const t = R.NITRO.BOOST * m.nitroTime * (burst ? BURST.time : 1);
        const pull = m.nitroPull * (burst ? BURST.pull * (1 + (m.nitroBrakeFloor - 1) * BURST.perk) : 1);
        p.boostT = t;
        p.brakeT = 0;
        this.emit({ type: 'nitro', src: p.id, dst: p.id, ability: 'nitro', dir, fx: { k: 'boost', t, pull } });
        return true;
      }
      case 'shield': {
        const rear = dir < 0;
        p.shieldRear = rear;
        p.shieldMax = (rear ? R.SHIELD.REAR_CAPACITY : R.SHIELD.CAPACITY) * m.shieldCapacity;
        p.shield = p.shieldMax;
        p.shieldT = (rear ? R.SHIELD.REAR_DURATION : R.SHIELD.DURATION) * m.shieldTime;
        p.shieldBlocked = false;
        this.emit({ type: 'shieldUp', src: p.id, dst: p.id, ability: 'shield', dir, shield: p.shield });
        return true;
      }
      case 'repair': {
        const before = p.hp;
        const amount = R.REPAIR.AMOUNT * m.repairAmount;
        p.hp = Math.min(R.HEALTH.MAX, p.hp + amount);
        const cleanse = R.REPAIR.CLEARS_STATUS || m.repairCleanse > 0;
        if (cleanse) p.shockT = 0;
        const restored = p.hp - before;
        this.emit({ type: 'repair', src: p.id, dst: p.id, ability: 'repair', dir, hp: p.hp, dmg: -restored, fx: cleanse ? { k: 'clear' } : undefined });
        // repairing for real scores; topping up a healthy car does not
        if (restored >= 10) this.award(p, 'repair', -1, 'repair');
        if (before <= R.HEALTH.CRITICAL && restored > 0) this.award(p, 'recovery', -1, 'repair');
        return true;
      }
    }
  }

  // ---------------------------------------------------------------------------------------- tick

  /** advances the match by dt seconds (sub-stepped for fast projectiles) */
  tick(dt: number) {
    if (dt <= 0) return;
    const steps = Math.max(1, Math.ceil(dt / SUBSTEP - 1e-9));
    const h = dt / steps;
    for (let k = 0; k < steps; k++) this.step(h);
  }

  private step(dt: number) {
    this.time += dt;
    for (const p of this.players.values()) this.updatePlayer(p, dt);
    for (let i = this.waves.length - 1; i >= 0; i--) {
      if (this.time < this.waves[i].at) continue;
      const w = this.waves.splice(i, 1)[0];
      const p = this.players.get(w.owner);
      if (p) this.barge(p, w.dir);
    }
    this.moveShots(dt);
    this.updateMines();
    this.updateFields();
    this.updatePickups();
    this.racing();
  }

  private updatePlayer(p: CombatPlayer, dt: number) {
    if (p.shieldT > 0) {
      p.shieldT -= dt;
      if (p.shieldT <= 0) this.dropShield(p, 'shieldEnd');
    }
    p.invulnT = Math.max(0, p.invulnT - dt);
    p.shockT = Math.max(0, p.shockT - dt);
    p.boostT = Math.max(0, p.boostT - dt);
    p.brakeT = Math.max(0, p.brakeT - dt);
    if (p.disabledT > 0) {
      p.disabledT -= dt;
      if (p.disabledT <= 0) {
        p.disabledT = 0;
        p.hp = R.HEALTH.RECOVER_HP;
        p.invulnT = R.HEALTH.RECOVER_INVULN;
        this.emit({ type: 'recover', src: -1, dst: p.id, ability: null, hp: p.hp, fx: { k: 'recover' } });
      }
    }
    if (p.combo.count > 0 && this.time > p.combo.until) p.combo.count = 0;
  }

  private dropShield(p: CombatPlayer, type: 'shieldEnd' | 'shieldBreak', by = -1) {
    p.shield = 0;
    p.shieldT = 0;
    p.shieldRear = false;
    this.emit({ type, src: by, dst: p.id, ability: 'shield' });
  }

  // ---------------------------------------------------------------------------------------- targets

  /** a car that may be attacked / targeted right now */
  private targetable(o: CombatPlayer, by: CombatPlayer | null): boolean {
    if (by && o === by) return false;
    const c = o.car;
    if (!c.active || c.falling || o.disabledT > 0) return false;
    if (c.finished && this.rules.rankBy === 'place') return false;
    if (by && !this.rules.friendlyFire && o.team === by.team) return false;
    return true;
  }

  /**
   * The nearest valid rival clearly on one side along the road: ahead (dir 1) or behind (-1), at
   * least `minLead` metres away. In the open arena: the nearest one inside a cone.
   */
  findTarget(p: CombatPlayer, o: { dir: Dir; range: number; minLead?: number; from?: { x: number; z: number; heading: number; d: number }; exclude?: number }): CombatPlayer | null {
    const tr = this.track;
    const from = o.from ?? { x: p.car.x, z: p.car.z, heading: p.car.heading, d: p.car.d };
    const minLead = o.minLead ?? R.SHUNT.MIN_LEAD;
    let best: CombatPlayer | null = null;
    if (tr.oval) {
      const fx = Math.sin(from.heading) * o.dir;
      const fz = Math.cos(from.heading) * o.dir;
      let bestD = o.range;
      for (const q of this.players.values()) {
        if (q.id === o.exclude || !this.targetable(q, p) || q.car.air) continue;
        const dx = q.car.x - from.x;
        const dz = q.car.z - from.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 4 || (dx * fx + dz * fz) / dist < 0.45) continue;
        if (dist < bestD) {
          bestD = dist;
          best = q;
        }
      }
      return best;
    }
    let bestA = o.range;
    for (const q of this.players.values()) {
      if (q.id === o.exclude || !this.targetable(q, p)) continue;
      const a = o.dir > 0 ? tr.ahead(from.d, q.car.d) : tr.ahead(q.car.d, from.d);
      if (a < minLead || a > bestA) continue;
      bestA = a;
      best = q;
    }
    return best;
  }

  /** shock: the best-placed rival that is still racing */
  leader(p: CombatPlayer): CombatPlayer | null {
    let best: CombatPlayer | null = null;
    for (const q of this.players.values()) {
      if (!this.targetable(q, p) || q.car.finished) continue;
      if (!best || q.car.place < best.car.place) best = q;
    }
    return best;
  }

  // ---------------------------------------------------------------------------------------- shots

  private spawnShot(p: CombatPlayer, kind: ShotKind, dir: Dir, x: number, y: number, z: number, heading: number, speed: number, life: number): Shot {
    const pr = this.track.project(x, z, p.car.index);
    const s: Shot = {
      id: this.nextId++, kind, owner: p.id, dir, x, y, z, heading, speed, life, target: -1, dodged: -1, retargetT: 0,
      index: pr.index, d: pr.d, lat: pr.lat, sc: pr.sc, s: pr.s, damage: 0, maxSpeed: speed, turn: 1, burst: -1, born: this.time,
      road: this.track.roadAt(pr), dead: false,
    };
    this.shots.push(s);
    return s;
  }

  private fireBolt(p: CombatPlayer, dir: Dir, burst: number) {
    const c = p.car;
    const m = p.mods;
    const heading = (dir > 0 ? c.heading : wrapAngle(c.heading + Math.PI)) + (this.random() - 0.5) * 2 * R.BOLT.SPREAD * m.boltSpread;
    const fx = Math.sin(c.heading) * dir;
    const fz = Math.cos(c.heading) * dir;
    const speed = (dir > 0 ? Math.max(0, c.speed) + R.BOLT.SPEED : R.BOLT.SPEED_BACK) * m.boltSpeed;
    const s = this.spawnShot(p, 'bolt', dir, c.x + fx * 3, c.y + 1.2, c.z + fz * 3, heading, speed, R.BOLT.LIFE);
    s.damage = R.BOLT.DAMAGE * m.boltDamage;
    s.burst = burst;
    this.emit({ type: 'launch', src: p.id, dst: -1, ability: 'bolt', dir, ent: s.id, x: s.x, z: s.z });
  }

  private moveShots(dt: number) {
    const tr = this.track;
    for (let i = 0; i < this.shots.length; i++) {
      const s = this.shots[i];
      if (s.dead) continue;
      s.life -= dt;
      if (s.kind !== 'bolt') this.steer(s, dt);
      const px = s.x;
      const pz = s.z;
      s.x += Math.sin(s.heading) * s.speed * dt;
      s.z += Math.cos(s.heading) * s.speed * dt;
      const pr = tr.project(s.x, s.z, s.index);
      s.index = pr.index;
      s.d = pr.d;
      s.lat = pr.lat;
      s.sc = pr.sc;
      s.s = pr.s;
      let dead = s.life <= 0;
      if (s.kind === 'bolt') {
        // straight shots die at the walls
        const nose = pr.sc >= 0 && tr.noseSide(tr.shortcuts[pr.sc], pr.s) === Math.sign(pr.lat) ? SC_NOSE : 0;
        const edge = pr.sc >= 0 ? SC_HALF + SC_CURB + nose : tr.halfWidth + CURB_W + tr.extraAt(pr.index, pr.lat);
        if (tr.oval ? tr.ovalValue(s.x, s.z) > 1 : Math.abs(pr.lat) > edge) dead = true;
      } else if (tr.oval) {
        if (tr.ovalValue(s.x, s.z) > 1) dead = true;
      } else if (pr.sc < 0) {
        // homing shots stay between the walls
        const lim = tr.halfWidth + CURB_W - 0.8 + tr.extraAt(pr.index, pr.lat);
        if (Math.abs(pr.lat) > lim) {
          const smp = tr.samples[pr.index];
          const side = Math.sign(pr.lat);
          const over = Math.abs(pr.lat) - lim;
          s.x -= smp.nx * side * over;
          s.z -= smp.nz * side * over;
          s.lat = side * lim;
          const along = Math.atan2(smp.tx, smp.tz) + (s.dir > 0 ? 0 : Math.PI);
          s.heading += wrapAngle(along - s.heading) * 0.5;
        }
      }
      // up and down hill exactly with the road; over ramps and the river it settles to its height
      const road = tr.roadAt(pr);
      s.y += road - s.road;
      s.road = road;
      s.y += (tr.levelAt(pr) + 1.3 - s.y) * (1 - Math.exp(-6 * dt));
      if (!dead && this.shotHits(s, px, pz)) {
        s.dead = true;
        continue;
      }
      if (dead) {
        s.dead = true;
        if (s.life <= 0) this.emit({ type: 'miss', src: s.owner, dst: -1, ability: shotAbility(s), ent: s.id, x: s.x, z: s.z });
        else this.emit({ type: 'expire', src: s.owner, dst: -1, ability: shotAbility(s), ent: s.id, x: s.x, z: s.z });
      }
    }
    this.sweepShots();
  }

  private sweepShots() {
    let w = 0;
    for (let i = 0; i < this.shots.length; i++) if (!this.shots[i].dead) this.shots[w++] = this.shots[i];
    this.shots.length = w;
  }

  /** swept collision of a shot with cars and (bolts) with enemy projectiles; true when it is used up */
  private shotHits(s: Shot, px: number, pz: number): boolean {
    const owner = this.players.get(s.owner) ?? null;
    // bolt shots shoot down enemy homing projectiles
    if (s.kind === 'bolt' && owner) {
      const r = R.BOLT.INTERCEPT_RADIUS * owner.mods.boltIntercept;
      for (const o of this.shots) {
        if (o === s || o.dead || o.kind === 'bolt' || o.owner === s.owner) continue;
        if (segDist2(px, pz, s.x, s.z, o.x, o.z) < r * r) {
          this.removeShot(o, 'intercept', s.owner);
          this.award(owner, 'intercept', o.owner, 'bolt');
          return true;
        }
      }
    }
    const radius = s.kind === 'bolt' ? R.BOLT.HIT_RADIUS : R.SHUNT.HIT_RADIUS;
    // the shooter's own car is safe from its shots for the first moments
    for (const q of this.list) {
      if (q.id === s.owner && (s.kind === 'bolt' || this.time - s.born < 0.5)) continue;
      if (q.id === s.dodged || q.car.falling || !q.car.active) continue;
      if (q.disabledT > 0) continue;
      const c = q.car;
      if (Math.abs(c.y + 1 - s.y) > HIT_HEIGHT) continue;
      if (segDist2(px, pz, s.x, s.z, c.x, c.z) > radius * radius) continue;
      this.projectileHit(s, q);
      return true;
    }
    return false;
  }

  private projectileHit(s: Shot, q: CombatPlayer) {
    const owner = this.players.get(s.owner) ?? null;
    const ability: AbilityId = s.kind === 'bolt' ? 'bolt' : 'shunt';
    const fx: Effect = s.kind === 'bolt' ? { k: 'jolt', ...R.EFFECTS.jolt } : { k: 'launch', ...R.EFFECTS.launch };
    const kind: DamageKind = s.kind === 'bolt' ? 'projectile' : 'explosion';
    const res = this.damage(q, s.damage || R.SHUNT.DAMAGE, kind, owner, ability, fx, s.heading, s.id);
    if (!owner || (res !== 'hit' && res !== 'kill')) return;
    if (s.kind === 'bolt') {
      this.scoreHit(res, owner, 'bolt', q.id, 'bolt', s.burst);
      // every bullet of one pickup on the same car: a precision bonus
      const key = s.burst * 256 + q.id;
      const n = (this.burstHits.get(key) ?? 0) + 1;
      if (this.burstHits.size > 256) this.burstHits.clear();
      this.burstHits.set(key, n);
      if (n === R.ABILITIES.bolt.charges) this.award(owner, 'precision', q.id, 'bolt');
    } else this.scoreHit(res, owner, 'shunt', q.id, 'shunt');
  }

  /** the shot is gone at the end of this step (safe while the shots are being moved) */
  private removeShot(s: Shot, type: 'intercept' | 'expire', by: number) {
    if (s.dead) return;
    s.dead = true;
    this.emit({ type, src: by, dst: s.owner, ability: shotAbility(s), ent: s.id, x: s.x, z: s.z });
  }

  /** homing: along the road towards a target in front, direct lock on the final approach, never turning back */
  private steer(s: Shot, dt: number) {
    const tr = this.track;
    const hw = tr.halfWidth;
    const dir = s.dir;
    s.speed = Math.min(s.maxSpeed, s.speed + R.SHUNT.SPEED_GAIN * dt);
    let t = s.target >= 0 ? this.players.get(s.target) ?? null : null;
    if (t && (!this.targetable(t, null) || t.car.air)) t = null;
    const along = (c: CarView) => (dir > 0 ? tr.ahead(s.d, c.d) : tr.ahead(c.d, s.d));
    if (t) {
      if (tr.oval) {
        const dx = t.car.x - s.x;
        const dz = t.car.z - s.z;
        const dl = Math.hypot(dx, dz) || 1;
        if ((dx * Math.sin(s.heading) + dz * Math.cos(s.heading)) / dl < -0.2) t = null;
      } else if (along(t.car) > tr.length / 2) t = null;
    }
    if (!t) {
      s.retargetT -= dt;
      if (s.retargetT <= 0) {
        s.retargetT = 0.25;
        const owner = this.players.get(s.owner);
        if (owner) {
          t = this.findTarget(owner, {
            dir,
            range: 160,
            minLead: 2,
            from: { x: s.x, z: s.z, heading: dir > 0 ? s.heading : wrapAngle(s.heading + Math.PI), d: s.d },
            exclude: s.dodged,
          });
        }
      }
    }
    s.target = t?.id ?? -1;
    let ax: number;
    let az: number;
    let turn = R.SHUNT.TURN * s.turn;
    if (t) {
      const c = t.car;
      const dist = Math.hypot(c.x - s.x, c.z - s.z);
      const ahead = tr.oval ? dist : along(c);
      if (tr.oval || (dist < 28 && ahead < 45)) {
        ax = c.x + c.vx * 0.08;
        az = c.z + c.vz * 0.08;
        turn = (tr.oval ? 2.6 : R.SHUNT.TURN_FINAL) * s.turn;
        // a good drift shakes off the lock (counterplay)
        if (dist < R.SHUNT.DODGE_RANGE && c.drift >= R.SHUNT.DODGE_DRIFT) {
          s.dodged = t.id;
          s.target = -1;
          this.emit({ type: 'block', src: t.id, dst: s.owner, ability: 'shunt', ent: s.id, x: c.x, z: c.z, why: undefined });
          const victim = t;
          const owner = this.players.get(s.owner);
          if (owner && this.canScoreBlock(victim, owner.id)) this.award(victim, 'block', owner.id, null);
        }
      } else if (s.sc >= 0) {
        const pt = this.scPoint(s.sc, s.s + (14 + s.speed * 0.25) * dir);
        ax = pt.x;
        az = pt.z;
      } else {
        const look = 14 + s.speed * 0.25;
        const k = clamp(1 - ahead / 140, 0.1, 1);
        const lat = clamp(s.lat + ((c.sc >= 0 ? 0 : c.lat) - s.lat) * k, -hw + 1, hw - 1);
        const pt = tr.pointAt(s.d + look * dir, lat);
        ax = pt.x;
        az = pt.z;
      }
    } else if (tr.oval) {
      ax = s.x + Math.sin(s.heading) * 20;
      az = s.z + Math.cos(s.heading) * 20;
    } else if (s.sc >= 0) {
      const pt = this.scPoint(s.sc, s.s + 20 * dir);
      ax = pt.x;
      az = pt.z;
    } else {
      const pt = tr.pointAt(s.d + 20 * dir, clamp(s.lat, -hw + 1.5, hw - 1.5));
      ax = pt.x;
      az = pt.z;
    }
    let desired = Math.atan2(ax - s.x, az - s.z);
    if (!tr.oval) {
      const road = tr.roadHeading(s) + (dir > 0 ? 0 : Math.PI);
      desired = road + clamp(wrapAngle(desired - road), -R.SHUNT.MAX_ANGLE, R.SHUNT.MAX_ANGLE);
    }
    s.heading += clamp(wrapAngle(desired - s.heading), -turn * dt, turn * dt);
  }

  private scPoint(k: number, s: number) {
    const tr = this.track;
    const sc = tr.shortcuts[k];
    if (s >= 0 && s <= sc.length) return tr.scPoint(sc, s);
    return tr.pointAt(tr.scToD(sc, s), sc.side * tr.halfWidth * 0.3);
  }

  // ---------------------------------------------------------------------------------------- barge

  private barge(p: CombatPlayer, dir: Dir) {
    const c = p.car;
    const back = dir < 0;
    const radius = (back ? R.BARGE.RADIUS_BACK : R.BARGE.RADIUS) * p.mods.bargeRadius;
    const push = back ? R.BARGE.PUSH_BACK : R.BARGE.PUSH;
    const rx = -Math.sin(c.heading);
    const rz = -Math.cos(c.heading);
    const inWave = (x: number, z: number) => {
      const dx = x - c.x;
      const dz = z - c.z;
      const dist = Math.hypot(dx, dz);
      if (dist > radius) return false;
      if (!back || dist < 3) return true;
      return Math.acos(clamp((dx * rx + dz * rz) / dist, -1, 1)) < R.BARGE.CONE_BACK;
    };
    this.emit({ type: 'barge', src: p.id, dst: -1, ability: 'barge', dir, x: c.x, z: c.z, dmg: radius });
    // the wave clears enemy projectiles and mines inside it
    for (const s of this.shots) {
      if (!s.dead && s.owner !== p.id && inWave(s.x, s.z)) {
        this.removeShot(s, 'intercept', p.id);
        if (this.canScoreBlock(p, s.owner)) this.award(p, 'block', s.owner, 'barge');
      }
    }
    this.sweepShots();
    for (const m of [...this.mines]) if (m.owner !== p.id && this.time >= m.landAt && inWave(m.x, m.z)) this.removeMine(m, 'intercept', p.id);
    for (const q of this.players.values()) {
      if (!this.targetable(q, p) || !inWave(q.car.x, q.car.z)) continue;
      const dx = q.car.x - c.x;
      const dz = q.car.z - c.z;
      const dist = Math.hypot(dx, dz) || 1;
      // heavier cars are moved less; the push fades towards the edge of the wave
      const fall = 1 - 0.5 * (dist / radius);
      const k = push * fall * ((2 * p.mass) / (p.mass + q.mass)) * q.mods.bargePushTaken;
      const fx: Effect = { k: 'push', ix: (dx / dist) * k, iz: (dz / dist) * k, sway: R.BARGE.SWAY * q.mods.bargePushTaken };
      this.scoreHit(this.damage(q, R.BARGE.DAMAGE * p.mods.bargeDamage, 'explosion', p, 'barge', fx, Math.atan2(dx, dz), -1), p, 'barge', q.id, 'barge');
    }
  }

  // ---------------------------------------------------------------------------------------- mines, fields

  /** what would come down in the river lies on its far bank instead */
  private offGap(d: number) {
    return this.track.inGap(d) ? this.track.gap!.gapEnd + 7 : d;
  }

  private updateMines() {
    const now = this.time;
    for (let i = this.mines.length - 1; i >= 0; i--) {
      const m = this.mines[i];
      if (now >= m.dieAt) {
        this.removeMine(m, 'expire');
        continue;
      }
      if (now < m.armAt) continue;
      for (const q of this.players.values()) {
        const c = q.car;
        if (!c.active || c.falling || c.air || q.disabledT > 0) continue;
        if ((c.x - m.x) ** 2 + (c.z - m.z) ** 2 > m.radius * m.radius) continue;
        const owner = this.players.get(m.owner) ?? null;
        this.mines.splice(i, 1);
        this.emit({ type: 'mineHit', src: m.owner, dst: q.id, ability: 'mine', ent: m.id, x: m.x, z: m.z });
        // driving into your own mine hurts, but never scores
        const res = this.damage(q, m.damage, 'hazard', owner, 'mine', { k: 'launch', ...R.EFFECTS.mineBlast }, Math.atan2(c.x - m.x, c.z - m.z), m.id);
        if (owner && owner !== q) this.scoreHit(res, owner, 'mine', q.id, 'mine');
        break;
      }
    }
  }

  private removeMine(m: Mine, type: 'expire' | 'intercept', by = -1) {
    const i = this.mines.indexOf(m);
    if (i >= 0) this.mines.splice(i, 1);
    this.emit({ type, src: by, dst: m.owner, ability: 'mine', ent: m.id, x: m.x, z: m.z });
  }

  private spawnField(p: CombatPlayer, at: CarView, offset: number, i: number) {
    const tr = this.track;
    const m = p.mods;
    let x: number;
    let z: number;
    let d = -1;
    let lat = 0;
    if (tr.oval) {
      x = at.x + Math.sin(at.heading) * offset;
      z = at.z + Math.cos(at.heading) * offset;
      // stay inside the arena
      const v = tr.ovalValue(x, z);
      if (v > 0.85) {
        const k = Math.sqrt(0.85 / v);
        x *= k;
        z *= k;
      }
    } else {
      // on the road, across the lane the target drives in (alternating a little to cover the road)
      d = this.offGap(tr.wrapD(at.d + offset));
      lat = clamp((at.sc >= 0 ? 0 : at.lat) + (i % 2 ? 2.5 : -2.5), -tr.halfWidth + 2, tr.halfWidth - 2);
      const pt = tr.pointAt(d, lat);
      x = pt.x;
      z = pt.z;
    }
    const live = this.time + R.SHOCK.WARN * m.shockWarn;
    const f: Field = {
      id: this.nextId++, owner: p.id, x, z, y: d >= 0 ? tr.levelAt({ d, lat, sc: -1, s: 0 }) : 0, d, lat, liveAt: live, dieAt: live + R.SHOCK.LIFE * m.shockLife,
      radius: R.SHOCK.RADIUS, slow: R.SHOCK.SLOW * m.shockSlow, hit: [], damage: R.SHOCK.DAMAGE * m.shockDamage,
    };
    this.fields.push(f);
  }

  private updateFields() {
    const now = this.time;
    for (let i = this.fields.length - 1; i >= 0; i--) {
      const f = this.fields[i];
      if (now >= f.dieAt) {
        this.fields.splice(i, 1);
        this.emit({ type: 'expire', src: -1, dst: f.owner, ability: 'shock', ent: f.id, x: f.x, z: f.z });
        continue;
      }
      if (now < f.liveAt) continue;
      const owner = this.players.get(f.owner) ?? null;
      for (const q of this.players.values()) {
        const c = q.car;
        if (q.id === f.owner || f.hit.includes(q.id) || !c.active || c.falling || c.air || q.disabledT > 0) continue;
        if ((c.x - f.x) ** 2 + (c.z - f.z) ** 2 > f.radius * f.radius) continue;
        f.hit.push(q.id);
        q.shockT = R.SHOCK.DURATION;
        const res = this.damage(q, f.damage, 'hazard', owner, 'shock', { k: 'shock', t: R.SHOCK.DURATION, slow: f.slow }, c.heading, f.id);
        this.emit({ type: 'shockHit', src: f.owner, dst: q.id, ability: 'shock', ent: f.id, x: f.x, z: f.z });
        if (owner) this.scoreHit(res, owner, 'shock', q.id, 'shock');
      }
    }
  }

  // ---------------------------------------------------------------------------------------- pickups

  private updatePickups() {
    if (!this.pickups.length) return;
    const now = this.time;
    const r2 = R.PICKUPS.RADIUS * R.PICKUPS.RADIUS;
    for (const k of this.pickups) {
      if (!k.active) {
        if (now >= k.respawnAt) {
          k.active = true;
          // rotation: a pickup comes back as another ability than its neighbours
          const row = this.pickups.filter((o) => o !== k && o.active && !this.track.oval && Math.abs(o.d - k.d) < 1).map((o) => o.ability);
          k.ability = this.rollAbility(row);
          this.emit({ type: 'pickup', src: -1, dst: -1, ability: k.ability, ent: k.id, x: k.x, z: k.z });
        }
        continue;
      }
      for (const q of this.players.values()) {
        const c = q.car;
        if (!c.active || c.falling || q.disabledT > 0) continue;
        if (c.finished && this.rules.rankBy === 'place') continue;
        if ((c.x - k.x) ** 2 + (c.z - k.z) ** 2 > r2 || Math.abs(c.y + 1 - k.y) > 3) continue;
        k.active = false;
        k.respawnAt = now + (this.track.oval ? R.PICKUPS.RESPAWN_ARENA : R.PICKUPS.RESPAWN);
        q.pickups++;
        const slot = this.give(q, k.ability);
        this.emit({ type: 'pickup', src: q.id, dst: q.id, ability: k.ability, ent: k.id, x: k.x, z: k.z, combo: slot });
        break;
      }
    }
  }

  // ---------------------------------------------------------------------------------------- damage

  /**
   * Applies damage from `by` (null: the world). The shield takes it first; a rear barrier only
   * stops attacks from behind. Returns 'hit' when the attack landed (also through a shield), 'kill'
   * when it took the last health, 'blocked' when the shield stopped it entirely, 'immune' when the
   * car could not be hurt.
   */
  damage(q: CombatPlayer, amount: number, kind: DamageKind, by: CombatPlayer | null, ability: AbilityId | null, fx: Effect | undefined, fromHeading: number, ent: number): HitResult {
    if (q.disabledT > 0 || q.invulnT > 0 || !q.car.active) return 'immune';
    if (by && by !== q && !this.rules.friendlyFire && by.team === q.team) return 'immune';
    let dmg = amount;
    let blocked = false;
    if (q.shield > 0 && q.shieldT > 0) {
      // which side the attack comes from: a rear barrier covers only attacks from behind
      const rearX = -Math.sin(q.car.heading);
      const rearZ = -Math.cos(q.car.heading);
      const ax = -Math.sin(fromHeading);
      const az = -Math.cos(fromHeading);
      const fromBehind = Math.acos(clamp(ax * rearX + az * rearZ, -1, 1)) < R.SHIELD.REAR_ARC;
      if (!q.shieldRear || fromBehind || kind === 'collision') {
        const factor = kind === 'collision' ? R.SHIELD.COLLISION_FACTOR : kind === 'projectile' ? q.mods.shieldProjectile : 1;
        const want = dmg * factor;
        const absorbed = Math.min(q.shield, want);
        q.shield -= absorbed;
        dmg = (want - absorbed) / (factor || 1);
        if (dmg <= 0.01) {
          dmg = 0;
          blocked = true;
        }
        if (q.shield <= 0.01) {
          this.dropShield(q, 'shieldBreak', by?.id ?? -1);
          if (by && by !== q) this.award(by, 'shieldBreak', q.id, 'shield');
        }
        if (by && by !== q && kind !== 'collision') {
          if (!q.shieldBlocked) {
            q.shieldBlocked = true;
            this.award(q, 'shieldUse', by.id, 'shield');
          }
          if (blocked && this.canScoreBlock(q, by.id)) this.award(q, 'block', by.id, 'shield');
        }
      }
    }
    if (blocked) {
      this.emit({ type: 'block', src: q.id, dst: by?.id ?? -1, ability, ent, x: q.car.x, z: q.car.z, shield: q.shield });
      return 'blocked';
    }
    q.hp = Math.max(0, q.hp - dmg);
    q.damageTaken += dmg;
    q.lapClean = false;
    if (by && by !== q) {
      by.hits++;
      // hitting the one who hit you just before: a counterattack
      if (by.lastHitBy && by.lastHitBy.id === q.id && this.time - by.lastHitBy.t < 5) this.award(by, 'counter', q.id, ability);
      q.lastHitBy = { id: by.id, t: this.time };
    }
    const disabled = q.hp <= 0;
    this.emit({ type: 'hit', src: by?.id ?? -1, dst: q.id, ability, dmg: Math.round(dmg * 10) / 10, kind, hp: q.hp, shield: q.shield, fx: disabled ? undefined : fx, ent, x: q.car.x, z: q.car.z });
    if (disabled) {
      q.disabledT = R.HEALTH.DISABLED_TIME;
      q.shockT = 0;
      this.emit({ type: 'disable', src: by?.id ?? -1, dst: q.id, ability, fx: { k: 'disable', t: R.HEALTH.DISABLED_TIME }, x: q.car.x, z: q.car.z });
      if (by && by !== q) this.award(by, 'disable', q.id, ability);
      return 'kill';
    }
    return 'hit';
  }

  /** points for an attack that landed; where only hits and kills count, the killing hit is paid as the kill */
  private scoreHit(res: HitResult, by: CombatPlayer, kind: ScoreKind, victim: number, ability: AbilityId, burst = -1) {
    if (res === 'hit' || (res === 'kill' && this.rules.scoring === 'full')) this.award(by, kind, victim, ability, burst);
  }

  private canScoreBlock(defender: CombatPlayer, attacker: number) {
    const last = defender.blockedFrom.get(attacker) ?? -Infinity;
    if (this.time - last < ANTI_FARM.BLOCK_REPEAT) return false;
    defender.blockedFrom.set(attacker, this.time);
    return true;
  }

  /**
   * Damage the car's own game reports (walls, falls). The amount is computed here from the impact;
   * a game can only report damage to its own car, so nothing can be gained by lying about it.
   */
  reportImpact(id: number, what: 'wall' | 'fall', speed: number) {
    const q = this.players.get(id);
    if (!q || !Number.isFinite(speed)) return;
    const D = R.DAMAGE;
    const amount = what === 'fall' ? D.FALL : Math.min(D.WALL_MAX, Math.max(0, (Math.min(120, speed) - D.WALL_MIN) * D.WALL_PER_MS));
    if (amount <= 0) {
      if (what === 'wall') q.lapClean = false;
      return;
    }
    this.damage(q, amount, 'environment', null, null, undefined, q.car.heading, -1);
  }

  /**
   * Two cars touched with this closing speed (m/s). The game that drives a car resolves the contact
   * itself and reports it (on a LAN / online the host checks the two cars really are together first).
   * Both cars take damage, the lighter one more; the same pair at most once per COLLISION_COOLDOWN
   * (so the report of both drivers counts once).
   */
  collide(aId: number, bId: number, rel: number) {
    const a = this.players.get(aId);
    const b = this.players.get(bId);
    const D = R.DAMAGE;
    if (!a || !b || a === b || !Number.isFinite(rel) || rel < D.COLLISION_MIN) return false;
    if (!a.car.active || !b.car.active || a.car.falling || b.car.falling) return false;
    const key = Math.min(a.id, b.id) * 4096 + Math.max(a.id, b.id);
    if (this.time - (this.pairHit.get(key) ?? -Infinity) < D.COLLISION_COOLDOWN) return false;
    this.pairHit.set(key, this.time);
    const base = Math.min(D.COLLISION_MAX, (rel - D.COLLISION_MIN) * D.COLLISION_PER_MS);
    const sum = a.mass + b.mass;
    const dx = b.car.x - a.car.x;
    const dz = b.car.z - a.car.z;
    this.damage(a, base * ((2 * b.mass) / sum), 'collision', null, null, undefined, Math.atan2(-dx, -dz), -1);
    this.damage(b, base * ((2 * a.mass) / sum), 'collision', null, null, undefined, Math.atan2(dx, dz), -1);
    return true;
  }

  // ---------------------------------------------------------------------------------------- racing score

  /** laps, overtakes and finishing bonuses from the car views */
  private racing() {
    const L = this.track.length;
    const ps = this.list;
    for (const p of ps) {
      const c = p.car;
      if (!c.active || this.track.oval || this.opts.laps <= 0) continue;
      const lap = Math.floor(c.progress / L) + 1;
      if (lap > p.lap && c.progress > 0) {
        for (let k = p.lap; k < Math.min(lap, this.opts.laps + 1); k++) {
          this.award(p, 'lap', -1, null);
          if (p.lapClean) this.award(p, 'cleanLap', -1, null);
          this.emit({ type: 'lap', src: p.id, dst: -1, ability: null, combo: k });
        }
        p.lapClean = true;
        p.lap = lap;
      }
    }
    // finishing bonuses in finishing order (cars over the line in the same step: by place)
    const done = ps.filter((p) => p.car.finished && !this.finishers.includes(p.id)).sort((a, b) => a.car.place - b.car.place);
    for (const p of done) {
      this.finishers.push(p.id);
      p.finishedAt = this.time;
      const place = this.finishers.length;
      this.emit({ type: 'finish', src: p.id, dst: -1, ability: null, combo: place });
      if (this.opts.mode === 'race' || this.opts.mode === 'combat') {
        if (place === 1) this.award(p, 'finish1', -1, null);
        else if (place === 2) this.award(p, 'finish2', -1, null);
        else if (place === 3) this.award(p, 'finish3', -1, null);
        if (place === 1 && p.damageTaken < 30) this.award(p, 'cleanWin', -1, null);
      }
    }
    if (this.track.oval) return;
    // overtakes: a rival that was ahead and is now behind, held for a moment, close together
    for (const p of ps) {
      const c = p.car;
      for (const q of ps) {
        if (q === p) continue;
        const ahead = c.progress > q.car.progress;
        const was = p.ahead.get(q.id);
        p.ahead.set(q.id, ahead);
        if (was === undefined || !c.active || c.finished || !q.car.active) continue;
        if (!ahead) {
          p.passing.delete(q.id);
          continue;
        }
        if (!was && Math.abs(c.progress - q.car.progress) < 60) p.passing.set(q.id, this.time);
        const since = p.passing.get(q.id);
        if (since === undefined || this.time - since < ANTI_FARM.OVERTAKE_HOLD) continue;
        p.passing.delete(q.id);
        if (this.time - (p.overtakes.get(q.id) ?? -Infinity) < ANTI_FARM.OVERTAKE_REPEAT) continue;
        p.overtakes.set(q.id, this.time);
        this.emit({ type: 'overtake', src: p.id, dst: q.id, ability: null });
        this.award(p, 'overtake', q.id, null);
      }
    }
  }

  /** a car finished a lap through a shortcut it took (reported by the race logic) */
  shortcutTaken(id: number) {
    const p = this.players.get(id);
    if (p) this.award(p, 'shortcut', -1, null);
  }

  // ---------------------------------------------------------------------------------------- scoring

  /**
   * Scores `kind` for `p`. Combat modes: HIT_POINTS for a hit or a kill, nothing for anything else.
   * Races: attacks on the same victim inside ANTI_FARM.SAME_TARGET score nothing (the damage still
   * counts); combos multiply attack points; a per-player cap stops inflation.
   */
  award(p: CombatPlayer, kind: ScoreKind, victim: number, ability: AbilityId | null, burst = -1): number {
    const rule = SCORE[kind];
    if (victim === p.id) return 0;
    if (this.rules.scoring === 'hits') {
      const n = kind === 'disable' ? HIT_POINTS.KILL : HIT_KINDS.has(kind) ? HIT_POINTS.HIT : 0;
      if (!n) return 0;
      p.score.combat += n;
      p.score.total += n;
      this.emit({ type: 'score', src: p.id, dst: victim, ability, score: n, cat: 'combat', reason: kind, combo: 1 });
      return n;
    }
    if (victim >= 0 && rule.cat === 'combat' && rule.combo) {
      const last = p.scoredOn.get(victim) ?? -Infinity;
      // the bullets of one bolt pickup all score; anything else on the same car waits SAME_TARGET
      const sameBurst = kind === 'bolt' && burst >= 0 && p.scoredBurst.get(victim) === burst;
      if (this.time - last < ANTI_FARM.SAME_TARGET && !sameBurst) return 0;
      p.scoredOn.set(victim, this.time);
      if (kind === 'bolt') p.scoredBurst.set(victim, burst);
    }
    let points: number = rule.points;
    let mult = 1;
    if (rule.combo) {
      // a successful action inside the window builds the combo
      p.combo.count = this.time <= p.combo.until ? p.combo.count + 1 : 1;
      p.combo.until = this.time + COMBO.WINDOW;
      mult = COMBO.STEPS[Math.min(COMBO.STEPS.length - 1, p.combo.count - 1)];
    }
    // inflation guard
    p.recent = p.recent.filter((r) => this.time - r[0] < 10);
    const recent = p.recent.reduce((s, r) => s + r[1], 0);
    const base = Math.round(points * mult);
    points = Math.max(0, Math.min(base, ANTI_FARM.MAX_PER_10S - recent));
    if (points <= 0) return 0;
    p.recent.push([this.time, points]);
    // the combo's extra points are skill score, the rest goes to the action's own category
    const plain = Math.min(points, rule.points);
    p.score[rule.cat] += plain;
    p.score.skill += points - plain;
    p.score.total += points;
    this.emit({ type: 'score', src: p.id, dst: victim, ability, score: points, cat: rule.cat, reason: kind, combo: mult });
    return points;
  }

  // ---------------------------------------------------------------------------------------- events

  private emit(e: Omit<CombatEvent, 'id' | 'match' | 't'>) {
    const ev: CombatEvent = { id: this.nextEvent++, match: this.opts.match, t: Math.round(this.time * 1000) / 1000, ...e };
    this.history.push(ev);
    this.pending.push(ev);
    // the history is the match record: bounded so a very long match cannot grow without end
    if (this.history.length > 20000) this.history.splice(0, 5000);
  }

  /** ranking of the match by its mode: place first, or score first (ties: place, then id) */
  ranking(): CombatPlayer[] {
    const list = [...this.players.values()];
    if (this.rules.rankBy === 'place') return list.sort((a, b) => a.car.place - b.car.place || a.id - b.id);
    return list.sort((a, b) => b.score.total - a.score.total || a.car.place - b.car.place || a.id - b.id);
  }
}

// ------------------------------------------------------------------------------------------ helpers

/** which slot a new ability replaces when all are full: the oldest one */
export function replaceSlot(slots: readonly (Slot | null)[]): number {
  let best = 0;
  for (let i = 1; i < slots.length; i++) if ((slots[i]?.order ?? 0) < (slots[best]?.order ?? 0)) best = i;
  return best;
}

const shotAbility = (s: Shot): AbilityId => (s.kind === 'bolt' ? 'bolt' : 'shunt');

/** squared distance from point (cx, cz) to the segment (ax, az)–(bx, bz) */
function segDist2(ax: number, az: number, bx: number, bz: number, cx: number, cz: number) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((cx - ax) * dx + (cz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = ax + dx * t - cx;
  const z = az + dz * t - cz;
  return x * x + z * z;
}
