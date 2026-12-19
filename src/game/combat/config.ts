/**
 * Combat rules in one place: the eight abilities (forward / backward), perks, vehicle health,
 * damage, scoring, combos, pickups and anti-farming limits. Every number the combat system uses
 * lives here, so balance changes never touch gameplay code. Shared by the browser and the
 * authoritative servers (LAN host, online rooms); no DOM or Node APIs.
 */

export const ABILITY_IDS = ['shunt', 'bolt', 'barge', 'mine', 'shock', 'nitro', 'shield', 'repair'] as const;
export type AbilityId = (typeof ABILITY_IDS)[number];
/** 1 = forward, -1 = backward */
export type Dir = 1 | -1;

export type DamageKind = 'projectile' | 'explosion' | 'collision' | 'environment' | 'hazard';

export interface AbilityRules {
  /** uses one pickup gives: 1, except the bolts (three bullets, one per press). Pickups never stack:
   *  picking the same ability up again takes another slot */
  charges: number;
  /** seconds before this ability can be used again by the same player */
  cooldown: number;
  /** relative pickup frequency */
  weight: number;
}

export const COMBAT_RULES = {
  /** inventory */
  SLOTS: 3,
  /** shortest time between two activations of any ability (s); an ability that reloads faster waits less */
  GLOBAL_COOLDOWN: 0.35,

  ABILITIES: {
    shunt: { charges: 1, cooldown: 1.0, weight: 1.0 },
    // three bullets, one per press; as fast as a player can press
    bolt: { charges: 3, cooldown: 0.16, weight: 1.3 },
    barge: { charges: 1, cooldown: 1.0, weight: 1.0 },
    mine: { charges: 1, cooldown: 0.5, weight: 1.1 },
    shock: { charges: 1, cooldown: 2.0, weight: 0.6 },
    nitro: { charges: 1, cooldown: 0.4, weight: 1.5 },
    shield: { charges: 1, cooldown: 1.0, weight: 1.0 },
    repair: { charges: 1, cooldown: 3.0, weight: 0.8 },
  } satisfies Record<AbilityId, AbilityRules>,

  SHUNT: {
    /** forward: homing rocket; always faster than a car on nitro */
    SPEED_START: 70,
    SPEED_MAX: 106,
    SPEED_GAIN: 36,
    /** a target must be this far ahead along the road (m), and at most RANGE */
    MIN_LEAD: 7,
    RANGE: 450,
    /** self-destructs after (s): the countdown over the rocket and in the HUD */
    LIFE: 9,
    /** turn rate while following the road / on the final approach (rad/s) */
    TURN: 5.2,
    TURN_FINAL: 3.6,
    /** a drift at least this good (0..1) within DODGE_RANGE shakes off the lock */
    DODGE_DRIFT: 0.55,
    DODGE_RANGE: 16,
    /** never points further than this from the road direction (rad): it cannot turn back */
    MAX_ANGLE: 1.0,
    DAMAGE: 34,
    HIT_RADIUS: 2.7,
    /**
     * backward: the same homing rocket fired back at the nearest rival behind. Ground speed, not
     * added to the car's: the rival drives into it, so it needs less speed to close in.
     */
    BACK_SPEED_START: 40,
    BACK_SPEED_MAX: 66,
    BACK_RANGE: 260,
    BACK_DAMAGE: 30,
  },

  BOLT: {
    /** forward speed is added to the car's own; backward shots fly at a fixed ground speed */
    SPEED: 120,
    SPEED_BACK: 105,
    LIFE: 1.4,
    /** largest random spread of a shot (rad) */
    SPREAD: 0.03,
    DAMAGE: 11,
    HIT_RADIUS: 2.4,
    /** a shot this close to an enemy projectile destroys it */
    INTERCEPT_RADIUS: 2.2,
  },

  BARGE: {
    /** forward: ring around the car */
    RADIUS: 14,
    /** backward: a wider push into a cone behind the car */
    RADIUS_BACK: 20,
    CONE_BACK: 1.25,
    /** seconds from activation to the wave */
    DELAY: 0.15,
    /** sideways push (m/s) for an equal mass, scaled by the mass ratio */
    PUSH: 12,
    PUSH_BACK: 15,
    DAMAGE: 20,
    /** a car caught by the wave sways for this long (s): its steering is thrown left and right by up
     *  to SWAY_STEER of full lock and its tyres keep only SWAY_GRIP of their grip, both fading out */
    SWAY: 1.6,
    SWAY_STEER: 0.5,
    SWAY_GRIP: 0.55,
    /** enemy projectiles and mines inside the wave are destroyed */
    CLEARS_PROJECTILES: true,
  },

  MINE: {
    BEHIND: 4.5,
    /** forward: lobbed this far ahead along the road (m), landing after FLIGHT seconds */
    AHEAD: 34,
    FLIGHT: 0.8,
    ARM: 0.6,
    LIFE: 25,
    RADIUS: 3.3,
    DAMAGE: 28,
    PER_PLAYER: 3,
  },

  SHOCK: {
    /** forward: fields along the road ahead of the best-placed rival (m ahead of that car) */
    AHEAD: [55, 85, 115] as number[],
    /** backward: fields behind the player (m behind) */
    BEHIND: [24, 44] as number[],
    /** visible warning before a field is live, and how long it stays live (s) */
    WARN: 1.0,
    LIFE: 6,
    RADIUS: 6.5,
    /** a car crossing a live field: speed factor while shocked and for how long */
    SLOW: 0.55,
    DURATION: 1.3,
    DAMAGE: 9,
  },

  NITRO: {
    /** forward: a real boost (physics.ts NITRO_TOP / NITRO_PULL) for this long */
    BOOST: 2.6,
    /** the air brake of builds before 2.3 (backward is a burst now: world.ts BURST): deceleration (m/s²) for this long; never reversed the car */
    BRAKE_DECEL: 24,
    BRAKE_TIME: 0.75,
    /** it never took the car below this speed (m/s) */
    BRAKE_FLOOR: 8,
  },

  SHIELD: {
    /** forward: a bubble that absorbs this much damage, for at most DURATION seconds */
    CAPACITY: 60,
    DURATION: 8,
    /** collision damage is multiplied by this while the bubble is up */
    COLLISION_FACTOR: 0.5,
    /** backward: a barrier that blocks attacks coming from behind only */
    REAR_CAPACITY: 45,
    REAR_DURATION: 5,
    /** an attack whose direction is within this angle of the car's rear counts as "from behind" (rad) */
    REAR_ARC: 1.4,
  },

  REPAIR: {
    AMOUNT: 35,
    /** a plain repair restores health only; the "cleanse" perk also clears shock and wobble */
    CLEARS_STATUS: false,
  },

  HEALTH: {
    MAX: 100,
    /** at or below this the car smokes and loses a little top speed */
    CRITICAL: 25,
    CRITICAL_SPEED: 0.92,
    /** at 0 HP the car is disabled for this long, then recovers in place with RECOVER_HP */
    DISABLED_TIME: 1.8,
    RECOVER_HP: 50,
    /** after recovering (and after a respawn) a car cannot be damaged for this long */
    RECOVER_INVULN: 2.0,
  },

  DAMAGE: {
    /** car–car: damage starts above this closing speed (m/s) */
    COLLISION_MIN: 7,
    COLLISION_PER_MS: 1.1,
    COLLISION_MAX: 16,
    /** the same two cars hurt each other at most this often (s) */
    COLLISION_COOLDOWN: 0.8,
    /** walls: damage above this impact speed (m/s, across the wall) */
    WALL_MIN: 14,
    WALL_PER_MS: 0.6,
    WALL_MAX: 10,
    /** falling into the chasm / water */
    FALL: 15,
  },

  /** what a hit does to the car (applied by the game that drives that car) */
  EFFECTS: {
    launch: { vy: 9, spin: 1.2, speed: 0.3 },
    mineBlast: { vy: 10, spin: 1.0, speed: 0.45 },
    spin: { spin: 1.1, speed: 0.6 },
    jolt: { speed: 0.9, wobble: 0.3 },
  },

  PICKUPS: {
    /** seconds until a collected pickup comes back (race / arena) */
    RESPAWN: 6,
    RESPAWN_ARENA: 4,
    /** collection radius (m): the blocks are 2.8 m wide, a car brushing one takes it */
    RADIUS: 3.3,
    /** pickups per row across the road */
    PER_ROW: 5,
    /** how far the outer blocks of a row stand from the middle, as a share of the half-width */
    ROW_SPREAD: 0.7,
    /** pickups in the middle of every shortcut, side by side, and the gap between them (m) */
    PER_SHORTCUT: 2,
    SHORTCUT_GAP: 4.4,
  },
} as const;

// ------------------------------------------------------------------------------------------ perks

export type PerkId =
  | 'shunt.lock' | 'shunt.track' | 'shunt.power'
  | 'bolt.aim' | 'bolt.speed' | 'bolt.intercept'
  | 'barge.radius' | 'barge.brace' | 'barge.quick'
  | 'mine.life' | 'mine.sense' | 'mine.ammo'
  | 'shock.long' | 'shock.strong' | 'shock.extra'
  | 'nitro.response' | 'nitro.long' | 'nitro.brake'
  | 'shield.capacity' | 'shield.long' | 'shield.deflect'
  | 'repair.amount' | 'repair.quick' | 'repair.cleanse';

/**
 * Every perk has a clear upside and a cost, so no combination is strictly better or makes a car
 * untouchable. Values are multipliers / additions read by the combat world.
 */
export interface PerkDef {
  id: PerkId;
  ability: AbilityId;
  /** what the perk changes: key → multiplier (×) or addition (+) */
  mods: Partial<Record<PerkMod, number>>;
}

export type PerkMod =
  // shunt
  | 'shuntRange' | 'shuntLife' | 'shuntTurn' | 'shuntSpeed' | 'shuntDamage'
  // bolt
  | 'boltSpread' | 'boltSpeed' | 'boltIntercept' | 'boltDamage'
  // barge
  | 'bargeRadius' | 'bargePushTaken' | 'bargeDelay' | 'bargeDamage' | 'bargeCooldown'
  // mine
  | 'mineLife' | 'mineRadius' | 'minePerPlayer' | 'mineArm' | 'mineDamage'
  // shock
  | 'shockLife' | 'shockSlow' | 'shockFields' | 'shockWarn' | 'shockDamage'
  // nitro
  | 'nitroPull' | 'nitroTime' | 'nitroBrakeFloor'
  // shield
  | 'shieldCapacity' | 'shieldTime' | 'shieldProjectile'
  // repair
  | 'repairAmount' | 'repairCooldown' | 'repairCleanse';

export const PERKS: PerkDef[] = [
  // SHUNT: acquisition / tracking / warhead
  { id: 'shunt.lock', ability: 'shunt', mods: { shuntRange: 1.3, shuntSpeed: 0.92 } },
  { id: 'shunt.track', ability: 'shunt', mods: { shuntLife: 1.35, shuntTurn: 1.15, shuntDamage: 0.85 } },
  { id: 'shunt.power', ability: 'shunt', mods: { shuntDamage: 1.25, shuntLife: 0.7 } },
  // BOLT: accuracy / speed / interception
  { id: 'bolt.aim', ability: 'bolt', mods: { boltSpread: 0, boltDamage: 0.9 } },
  { id: 'bolt.speed', ability: 'bolt', mods: { boltSpeed: 1.3, boltDamage: 0.9 } },
  { id: 'bolt.intercept', ability: 'bolt', mods: { boltIntercept: 1.8, boltDamage: 0.8 } },
  // BARGE: radius / knockback resistance / delay
  { id: 'barge.radius', ability: 'barge', mods: { bargeRadius: 1.3, bargeDamage: 0.75 } },
  { id: 'barge.brace', ability: 'barge', mods: { bargePushTaken: 0.6, bargeCooldown: 1.5 } },
  { id: 'barge.quick', ability: 'barge', mods: { bargeDelay: 0, bargeRadius: 0.88 } },
  // MINE: lifetime / detection / capacity
  { id: 'mine.life', ability: 'mine', mods: { mineLife: 1.6, mineDamage: 0.85 } },
  { id: 'mine.sense', ability: 'mine', mods: { mineRadius: 1.35, mineArm: 1.6 } },
  { id: 'mine.ammo', ability: 'mine', mods: { minePerPlayer: 2, mineDamage: 0.85 } },
  // SHOCK: duration / slowing / extra field
  { id: 'shock.long', ability: 'shock', mods: { shockLife: 1.5, shockDamage: 0.7 } },
  { id: 'shock.strong', ability: 'shock', mods: { shockSlow: 0.82, shockWarn: 1.3 } },
  { id: 'shock.extra', ability: 'shock', mods: { shockFields: 1, shockLife: 0.8 } },
  // NITRO: response / duration / air brake
  { id: 'nitro.response', ability: 'nitro', mods: { nitroPull: 1.3, nitroTime: 0.85 } },
  { id: 'nitro.long', ability: 'nitro', mods: { nitroTime: 1.35, nitroPull: 0.9 } },
  { id: 'nitro.brake', ability: 'nitro', mods: { nitroBrakeFloor: 1.6, nitroTime: 0.9 } },
  // SHIELD: capacity / duration / projectile resistance
  { id: 'shield.capacity', ability: 'shield', mods: { shieldCapacity: 1.35, shieldTime: 0.8 } },
  { id: 'shield.long', ability: 'shield', mods: { shieldTime: 1.4, shieldCapacity: 0.8 } },
  { id: 'shield.deflect', ability: 'shield', mods: { shieldProjectile: 0.7, shieldCapacity: 0.9 } },
  // REPAIR: amount / cooldown / status recovery
  { id: 'repair.amount', ability: 'repair', mods: { repairAmount: 1.35, repairCooldown: 1.3 } },
  { id: 'repair.quick', ability: 'repair', mods: { repairCooldown: 0.5, repairAmount: 0.85 } },
  { id: 'repair.cleanse', ability: 'repair', mods: { repairCleanse: 1, repairAmount: 0.9 } },
];

export const PERK_IDS: readonly PerkId[] = PERKS.map((p) => p.id);
/** perks a player takes into a race; at most one per ability */
export const PERK_SLOTS = 2;

/** perks of earlier versions and the perk that replaced each (a slot holds one charge since 2.1) */
const OLD_PERKS: Record<string, PerkId> = { 'shunt.ammo': 'shunt.power' };

/** a valid perk selection: known ids, at most PERK_SLOTS, one per ability */
export function cleanPerks(v: unknown): PerkId[] {
  if (!Array.isArray(v)) return [];
  const out: PerkId[] = [];
  const seen = new Set<AbilityId>();
  for (const raw of v) {
    const id = typeof raw === 'string' ? (OLD_PERKS[raw] ?? raw) : raw;
    const def = PERKS.find((p) => p.id === id);
    if (!def || seen.has(def.ability)) continue;
    seen.add(def.ability);
    out.push(def.id);
    if (out.length >= PERK_SLOTS) break;
  }
  return out;
}

/** the combined modifiers of a selection: multipliers multiply, additive mods add */
const ADDITIVE: ReadonlySet<PerkMod> = new Set(['minePerPlayer', 'shockFields', 'repairCleanse']);
export type PerkMods = Record<PerkMod, number>;
export function perkMods(perks: readonly PerkId[]): PerkMods {
  const m = {} as PerkMods;
  const all = new Set<PerkMod>(PERKS.flatMap((p) => Object.keys(p.mods) as PerkMod[]));
  for (const k of all) m[k] = ADDITIVE.has(k) ? 0 : 1;
  // spread / delay perks set a value instead of scaling it
  m.boltSpread = 1;
  m.bargeDelay = 1;
  for (const id of perks) {
    const def = PERKS.find((p) => p.id === id);
    if (!def) continue;
    for (const [k, v] of Object.entries(def.mods) as [PerkMod, number][]) {
      if (ADDITIVE.has(k)) m[k] += v;
      else m[k] *= v;
    }
  }
  return m;
}

// ------------------------------------------------------------------------------------------ scoring

export type ScoreKind =
  // combat
  | 'hit' | 'shunt' | 'bolt' | 'barge' | 'mine' | 'shock' | 'shieldBreak' | 'block' | 'intercept' | 'disable' | 'counter'
  // defensive / support
  | 'shieldUse' | 'repair'
  // racing
  | 'overtake' | 'lap' | 'cleanLap' | 'shortcut' | 'finish1' | 'finish2' | 'finish3'
  // skill
  | 'precision' | 'recovery' | 'cleanWin';

export type ScoreCategory = 'racing' | 'combat' | 'skill';

export const SCORE: Record<ScoreKind, { points: number; cat: ScoreCategory; combo: boolean }> = {
  hit: { points: 100, cat: 'combat', combo: true },
  shunt: { points: 150, cat: 'combat', combo: true },
  bolt: { points: 75, cat: 'combat', combo: true },
  barge: { points: 100, cat: 'combat', combo: true },
  mine: { points: 150, cat: 'combat', combo: true },
  shock: { points: 100, cat: 'combat', combo: true },
  shieldBreak: { points: 50, cat: 'combat', combo: true },
  block: { points: 75, cat: 'combat', combo: true },
  intercept: { points: 75, cat: 'combat', combo: true },
  disable: { points: 100, cat: 'combat', combo: true },
  counter: { points: 50, cat: 'combat', combo: false },
  shieldUse: { points: 50, cat: 'combat', combo: false },
  repair: { points: 50, cat: 'combat', combo: false },
  overtake: { points: 50, cat: 'racing', combo: false },
  lap: { points: 250, cat: 'racing', combo: false },
  cleanLap: { points: 100, cat: 'racing', combo: false },
  shortcut: { points: 75, cat: 'racing', combo: false },
  finish1: { points: 1000, cat: 'racing', combo: false },
  finish2: { points: 600, cat: 'racing', combo: false },
  finish3: { points: 350, cat: 'racing', combo: false },
  precision: { points: 50, cat: 'skill', combo: false },
  recovery: { points: 75, cat: 'skill', combo: false },
  cleanWin: { points: 150, cat: 'skill', combo: false },
};

export const COMBO = {
  /** multiplier after 1, 2, 3, 4, 5+ successful actions inside the window */
  STEPS: [1.0, 1.2, 1.5, 1.8, 2.0] as number[],
  /** seconds a combo stays alive after its last successful action */
  WINDOW: 4,
};

export const ANTI_FARM = {
  /** an attacker scores the same victim again only after this long (s); hits still do damage */
  SAME_TARGET: 4,
  /** overtaking the same car again scores only after this long (s) */
  OVERTAKE_REPEAT: 12,
  /** a position must be held this long to count as an overtake (s) */
  OVERTAKE_HOLD: 1.5,
  /** highest score one player can earn in any 10 seconds (inflation guard) */
  MAX_PER_10S: 3000,
  /** blocking the same attacker's attacks scores at most this often (s) */
  BLOCK_REPEAT: 3,
};

/**
 * The combat modes count in plain numbers: a hit on a rival is worth HIT, destroying it KILL (the
 * last hit included, not on top). Nothing else scores there and no combo multiplies it.
 */
export const HIT_POINTS = { HIT: 1, KILL: 3 } as const;

/** match modes; TEAM is prepared in the rules but not offered in the menus yet */
export type CombatMode = 'race' | 'combat' | 'score' | 'team';
/** scoring: 'full' = racing, combat and skill points (SCORE, combos); 'hits' = HIT_POINTS only */
export const MODE_RULES: Record<CombatMode, { rankBy: 'place' | 'score'; scoring: 'full' | 'hits'; friendlyFire: boolean; offered: boolean }> = {
  /** the first car over the line wins; combat and points still count */
  race: { rankBy: 'place', scoring: 'full', friendlyFire: true, offered: true },
  /** a race where the fight decides: most hit points win, the race place breaks a tie */
  combat: { rankBy: 'score', scoring: 'hits', friendlyFire: true, offered: true },
  /** the arena: the most hit points when the timer ends */
  score: { rankBy: 'score', scoring: 'hits', friendlyFire: true, offered: true },
  team: { rankBy: 'score', scoring: 'hits', friendlyFire: false, offered: false },
};
