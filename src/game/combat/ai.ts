/**
 * How a bot uses its three slots. Bots play by the same rules as players: they ask the combat world
 * to use a slot (it can refuse), they only see what a driver could see (cars, projectiles, mines) and
 * they hold an ability until it is worth using. Pure TypeScript.
 */
import { COMBAT_RULES as R, type AbilityId, type Dir } from './config';
import type { CombatPlayer, CombatWorld } from './world';

export interface AiSituation {
  /** sharpest bend (1/m) in the next ~150 m of road */
  bend: number;
  /** a bot that is about to take a shortcut or the jump keeps its nitro for later */
  busy: boolean;
  /** 0..1: how readily this bot attacks (difficulty) */
  aggression: number;
  /** seconds the bot has held its current abilities */
  held: number;
}

export interface AiChoice {
  slot: number;
  dir: Dir;
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * The slot and direction a bot uses now, or null to keep everything for the moment. Defensive needs
 * come first (an incoming shot, low health), then attacks with a real chance to land.
 */
export function aiChoose(w: CombatWorld, p: CombatPlayer, s: AiSituation): AiChoice | null {
  const c = p.car;
  if (!c.active || c.falling || p.disabledT > 0 || w.time < p.gcdUntil) return null;
  const has = (a: AbilityId) => {
    const i = p.slots.findIndex((x) => x?.ability === a && x.charges > 0);
    return i >= 0 && w.time >= p.readyAt[a] ? i : -1;
  };
  const pick = (a: AbilityId, dir: Dir): AiChoice | null => {
    const i = has(a);
    return i >= 0 ? { slot: i, dir } : null;
  };
  const fx = Math.sin(c.heading);
  const fz = Math.cos(c.heading);

  // ---- threats: a homing shot locked on this car, or one about to arrive
  let threat: { d: number; behind: boolean } | null = null;
  for (const sh of w.shots) {
    if (sh.dead || sh.owner === p.id) continue;
    const d = dist(sh, c);
    const aimed = sh.target === p.id || (sh.kind === 'bolt' && d < 30);
    if (!aimed || d > 70) continue;
    const behind = (sh.x - c.x) * fx + (sh.z - c.z) * fz < 0;
    if (!threat || d < threat.d) threat = { d, behind };
  }
  if (threat) {
    if (p.shield <= 0) {
      const sh = pick('shield', threat.behind ? -1 : 1);
      if (sh && threat.d < 45) return sh;
    }
    // shoot it down, or blow it away
    if (threat.d < 55) {
      const b = pick('bolt', threat.behind ? -1 : 1);
      if (b) return b;
    }
    if (threat.d < R.BARGE.RADIUS) {
      const b = pick('barge', 1);
      if (b) return b;
    }
  }

  // ---- health
  if (p.hp < 45 || (p.shockT > 0 && p.hp < 70)) {
    const r = pick('repair', 1);
    if (r) return r;
  }

  // ---- attacks (a weaker bot waits longer before it attacks)
  const eager = s.held > 6 - 4 * s.aggression;
  const ahead = w.findTarget(p, { dir: 1, range: R.SHUNT.RANGE });
  const behind = w.findTarget(p, { dir: -1, range: 120, minLead: 5 });
  const gapAhead = ahead ? (w.track.oval ? dist(ahead.car, c) : w.track.ahead(c.d, ahead.car.d)) : Infinity;
  const gapBehind = behind ? (w.track.oval ? dist(behind.car, c) : w.track.ahead(behind.car.d, c.d)) : Infinity;
  const inLine = (q: CombatPlayer | null, dir: Dir) => {
    if (!q) return false;
    const dx = q.car.x - c.x;
    const dz = q.car.z - c.z;
    const l = Math.hypot(dx, dz) || 1;
    return ((dx * fx + dz * fz) * dir) / l > 0.97;
  };

  if (gapAhead < 260 && (eager || gapAhead < 120)) {
    const a = pick('shunt', 1);
    if (a) return a;
  }
  // a rocket back at a rival closing in from behind (not one right on the bumper: it would hit at once)
  if (gapBehind > 12 && gapBehind < 200 && (eager || gapBehind < 90)) {
    const a = pick('shunt', -1);
    if (a) return a;
  }
  if (gapAhead < 70 && inLine(ahead, 1)) {
    const a = pick('bolt', 1);
    if (a) return a;
  }
  if (gapBehind < 40 && inLine(behind, -1)) {
    const a = pick('bolt', -1);
    if (a) return a;
  }
  let close = 0;
  for (const q of w.players.values()) if (q !== p && q.car.active && !q.car.falling && dist(q.car, c) < R.BARGE.RADIUS - 3) close++;
  if (close >= 1 && (eager || close >= 2)) {
    const a = pick('barge', gapBehind < 12 && gapAhead > 12 ? -1 : 1);
    if (a) return a;
  }
  if (gapBehind < 70) {
    const a = pick('mine', -1);
    if (a) return a;
  }
  if (gapAhead > 25 && gapAhead < 55) {
    const a = pick('mine', 1);
    if (a) return a;
  }
  if (c.place > 1 && w.leader(p) && (eager || c.place > 2)) {
    const a = pick('shock', 1);
    if (a) return a;
  }
  if (c.place === 1 && gapBehind < 80) {
    const a = pick('shock', -1);
    if (a) return a;
  }

  // ---- the burst away from somebody close behind, nitro on a straight, a shield before trouble, everything else when held too long
  if (!s.busy && s.bend < 0.02 && p.boostT <= 0 && gapBehind < 18) {
    const a = pick('nitro', -1);
    if (a) return a;
  }
  if (!s.busy && s.bend < 0.012 && p.boostT <= 0) {
    const a = pick('nitro', 1);
    if (a) return a;
  }
  if (s.held > 10) {
    if (p.hp < 80) {
      const a = pick('repair', 1);
      if (a) return a;
    }
    const sh = pick('shield', 1);
    if (sh && p.shield <= 0) return sh;
  }
  return null;
}
