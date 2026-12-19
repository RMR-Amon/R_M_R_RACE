import type { RaceLink } from '../net/raceLink';
import type { AbilityId, PerkId } from './combat/config';
import type { Scores } from './combat/world';
import type { Bindings } from './bindings';
import type { SeasonId } from '../data/seasons';
import type { CoachHud } from '../data/training';

/** the places: every race map is one, and the battle arena can stand in each of them */
export type ThemeId = 'tashkent' | 'tokyo' | 'nature' | 'miami' | 'dubai' | 'alpine' | 'la' | 'desert' | 'forest' | 'coast' | 'industrial' | 'snowcity';

/** class of the car: Formula 1, GT racing, Le Mans prototypes, rally, supercar / hypercar racing */
export type BodyType = 'f1' | 'gt' | 'proto' | 'rally' | 'hyper';

export interface CarStats {
  /** All stats are 1..10 */
  speed: number;
  accel: number;
  handling: number;
  braking: number;
  weight: number;
}

/** Engine layout — drives the synthesized engine sound */
export type EngineKind = 'i4' | 'i5' | 'v6' | 'v8' | 'v10' | 'v12' | 'single' | 'electric' | 'diesel' | 'f1' | 'f1h' | 'boxer';

export interface CarDef {
  id: string;
  name: string;
  /** model year of the car shown */
  year: number;
  body: BodyType;
  color: string;
  accent: string;
  /** Optional glow colour (neon trims) */
  glow?: string;
  price: number;
  /** the real car's top speed (km/h) */
  realKmh: number;
  /** place in the list: 0 = the first car, each one better than the one before */
  rank: number;
  stats: CarStats;
  engine: EngineKind;
  /** race number on the car (0 = none) */
  num: number;
}

/** Physical parameters derived from stats */
export interface CarParams {
  maxSpeed: number;
  accel: number;
  turnRate: number;
  brake: number;
  grip: number;
  mass: number;
  /** how well the car keeps a slide under control */
  drift: number;
  gears: number;
}

export type Difficulty = 'easy' | 'medium' | 'hard' | 'impossible';

export type Quality = 'low' | 'medium' | 'high';

/**
 * race: first over the line wins (abilities optional); combat: a race where racing, fighting and
 * skill points all count and the total score decides; battle: score attack in the arena, against
 * the clock.
 */
export type GameMode = { kind: 'race'; laps: number } | { kind: 'combat'; laps: number } | { kind: 'battle'; duration: number };

export type Accessory = 'glasses' | 'shades' | 'cap' | 'crown' | 'headphones' | 'scarf' | 'chain' | 'mohawk' | 'cape';

export interface DriverLook {
  skin: string;
  suit: string;
  suitAccent: string;
  helmet: string;
  visor: string;
  hair: string;
  accessories: Accessory[];
}

export interface Paint {
  color: string;
  accent: string;
}

export interface RaceConfig {
  mapId: string;
  theme: ThemeId;
  /** one of the seasons of the place; left out = the one the place is known for */
  season?: SeasonId;
  mode: GameMode;
  carId: string;
  difficulty: Difficulty;
  /** number of AI opponents */
  opponents: number;
  items: boolean;
  paint?: Paint;
  driver: DriverLook;
  /** story level (1..100) when started from the campaign */
  storyLevel?: number;
  /** fixed rival for 1-on-1 duels */
  rival?: { carId: string; name: string; look: DriverLook };
  intro: boolean;
  quality: Quality;
  /** perks the player takes into the race (see combat/config.ts) */
  perks?: PerkId[];
  /** the player's profile name and avatar (single player: shown on the leaderboard) */
  playerName?: string;
  avatar?: string;
  /** the player's keyboard / gamepad bindings (default: DEFAULT_BINDINGS) */
  bindings?: Bindings;
  /** the player's own best lap here (ms): a faster one is announced on the line */
  recordLap?: number;
  /** the training: the chapter it begins with (data/training.ts) */
  training?: number;
  /** its last race is driven again: the coach has already said everything */
  briefed?: boolean;
  /** LAN multiplayer: link to the match on the host (absent in single player) */
  net?: RaceLink;
}

export interface StandingRow {
  id: number;
  name: string;
  isPlayer: boolean;
  color: string;
  carId: string;
  place: number;
  lap: number;
  /** total score (racing + combat + skill) */
  points: number;
  /** health 0..100 */
  hp: number;
  /** shield points left (0: none) */
  shield: number;
  finished: boolean;
  /** LAN: the player's connection dropped (the host keeps the slot for a while) */
  offline?: boolean;
  avatar?: string;
}

/** one slot of the player's inventory as the HUD shows it */
export interface SlotHud {
  ability: AbilityId;
  /** uses left and how many the pickup gave (more than one: the bolts, shown as bars) */
  charges: number;
  max: number;
  /** seconds until it can be used (cooldown of the ability or the global one) */
  wait: number;
  /** the slot a new pickup would replace (all three full) */
  oldest: boolean;
}

/** a line of the event feed (points, hits, pickups) */
export interface FeedItem {
  id: number;
  text: string;
  /** points scored (shown big) */
  pts?: number;
  tone: 'good' | 'bad' | 'info';
  /** the ability involved (its picture is shown) */
  ability?: AbilityId;
}

export interface CombatHud {
  hp: number;
  hpMax: number;
  shield: number;
  shieldMax: number;
  shieldRear: boolean;
  /** abilities on (false: a pure race — health and collisions still count) */
  abilities: boolean;
  slots: (SlotHud | null)[];
  selected: number;
  dir: 1 | -1;
  score: Scores;
  combo: number;
  /** combo multiplier the next attack gets */
  comboMul: number;
  disabled: number;
  critical: boolean;
  shocked: boolean;
  /** a homing rocket locked on this car: how far, whether it comes from the front (a backward one),
   *  and the seconds until it destroys itself */
  incoming: { dist: number; front: boolean; left: number } | null;
  /** the player's own rocket is flying: seconds until it destroys itself */
  rocket: number | null;
  feed: FeedItem[];
}

export interface HudState {
  phase: 'intro' | 'countdown' | 'racing' | 'finished';
  countdown: number;
  speedKmh: number;
  gear: number;
  place: number;
  total: number;
  lap: number;
  laps: number;
  time: number;
  /** the player's best lap of this race so far (ms), 0 = none yet */
  bestLap: number;
  timeLeft: number;
  /** nitro burning: seconds left */
  boost: number;
  /** drift intensity 0..1 (>= ~0.55 is a drift good enough to shake off a homing shunt) */
  drift: number;
  mirrors: boolean;
  points: number;
  combat: CombatHud;
  mistakes: number;
  difficulty: Difficulty;
  standings: StandingRow[];
  message: string;
  messageId: number;
  /** the training: what the coach says (null in every other race, and when he is done) */
  coach: CoachHud | null;
  /** LAN multiplayer status (null in single player) */
  net: { waiting: boolean; rtt: number; conn: 'connecting' | 'open' | 'reconnecting' | 'closed'; rxHz: number; txHz: number } | null;
}

export interface ResultRow {
  name: string;
  isPlayer: boolean;
  color: string;
  carName: string;
  place: number;
  time: number | null;
  /** total score */
  points: number;
  hits: number;
  coins: number;
  /** the score by category */
  score?: Scores;
}

export interface RaceResult {
  mode: GameMode;
  mapName: string;
  rows: ResultRow[];
  playerCoins: number;
  playerPlace: number;
  mistakes: number;
  storyLevel?: number;
  /** metres the player drove (profile statistics) */
  distance?: number;
  /** the player crossed the line (or the arena time ran out) */
  finished?: boolean;
  /** a LAN / online match */
  online?: boolean;
  /** the player's best lap (ms), 0 without one */
  bestLap?: number;
  /** driven by the autopilot of the tests: no results for the rating */
  assisted?: boolean;
}
