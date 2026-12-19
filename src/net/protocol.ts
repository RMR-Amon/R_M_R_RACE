/**
 * RMR_race LAN protocol — shared by the browser client and the Node host server.
 *
 * Two kinds of traffic:
 *  - control messages (lobby, match events): small JSON objects, rare;
 *  - car state (20 Hz per car): compact little-endian binary frames (29–37 bytes per car).
 *
 * Nothing in here touches the DOM or Node APIs, so both sides import the same code.
 */
import { NET, ONLINE } from './config';
import type { BuildInfo } from './compat';
import type { Accessory, DriverLook, Paint, ThemeId } from '../game/types';
import { PERK_IDS, cleanPerks, type PerkId } from '../game/combat/config';
import type { CombatEvent } from '../game/combat/world';
import type { CombatSnap } from '../game/combat/view';
import { THEMES, seasonFor } from '../data/maps';
import type { SeasonId } from '../data/seasons';
import { PHOTO_PIECE, PHOTO_PIECES, cleanCardStyle, cleanGlow, cleanNameStyle, cleanStats, isOwnPhoto, isPhotoId, type PlayerStats } from '../data/profileLook';

// ============================================================================ shared types

/** race: first over the line wins · combat: race + fight, the score decides · battle: score attack in the arena */
export type MatchMode = 'race' | 'combat' | 'battle';
export type RoomStatus = 'lobby' | 'loading' | 'racing';
export type PlayerStatus = 'online' | 'reconnecting';

export interface Profile {
  name: string;
  carId: string;
  paint: Paint | null;
  look: DriverLook;
  /** the player's own id (made once on their device, never the name): one seat per player in a room */
  uid: string;
  /** avatar (one of AVATARS) and level, shown in the lobby and on the leaderboard */
  avatar: string;
  level: number;
  /** perks taken into the race (see combat/config.ts) */
  perks: PerkId[];
  // ---- the looks of the profile (data/profileLook.ts); missing from games before 2.2
  nameStyle?: string;
  cardStyle?: string;
  /** the light around the card (GLOWS); missing: none */
  glow?: string;
  /** one of the game's photos, or the id of the player's own ("c…": its picture comes in 'photo' messages) */
  photo?: string;
  stats?: PlayerStats;
}

/** a player's own photo as the host sends it */
export interface PhotoInfo {
  id: string;
  data: string;
}

/** avatars a player can pick (emoji: no images to load, readable at any size) */
export const AVATARS = ['🏎️', '🦊', '🐯', '🦁', '🐺', '🦅', '🐉', '🤖', '👽', '🐼', '🦈', '🐙', '🔥', '⚡', '👑', '💎'] as const;

export interface RoomSettings {
  name: string;
  maxPlayers: number;
  mode: MatchMode;
  /** race track id (race mode); the arena is always used for battle */
  mapId: string;
  /** where the arena stands (battle mode) */
  theme: ThemeId;
  season: SeasonId;
  laps: number;
  minutes: number;
  items: boolean;
  /** private rooms are listed with a lock and need the 4-digit code */
  private: boolean;
}

export interface PlayerInfo extends Profile {
  id: number;
  host: boolean;
  ready: boolean;
  /** round-trip time in ms (-1 = not measured yet) */
  ping: number;
  status: PlayerStatus;
}

export interface RoomState {
  id: string;
  settings: RoomSettings;
  status: RoomStatus;
  hostId: number;
  players: PlayerInfo[];
  /** LAN: only sent to the host of a private room; online: the invite code, sent to everybody */
  code?: string;
  /** online rooms only */
  kind?: RoomKind;
  /** quick play: the race starts by itself at this time (server clock) */
  startAt?: number;
  /** quick play: players needed */
  min?: number;
  /** quick play for a set number of players (settings.maxPlayers): it starts when it is full, or sooner when
   *  everybody who is there is ready (servers before 2.3: never) */
  fill?: boolean;
  /** online: this server lists its rooms, so the host may open theirs to everybody (servers before 2.3: no) */
  lists?: boolean;
}

/** online rooms: Quick Play's own ones / made by a player, who is their host (open to all or by code: settings.private) */
export type RoomKind = 'quick' | 'private';

/** what a list says about a room */
export interface ListedRoom {
  name: string;
  hostName: string;
  players: number;
  max: number;
  status: RoomStatus;
  mode: MatchMode;
  mapId: string;
  theme: ThemeId;
  season: SeasonId;
  laps: number;
  minutes: number;
  /** needs the code of the room */
  private: boolean;
}

/** a room of the online service in its list */
export interface LobbyInfo extends ListedRoom {
  id: string;
  /** a room of Quick Play: it starts by itself */
  quick?: boolean;
}

/** a room as it appears in the LAN room list */
export interface RoomListing extends ListedRoom {
  /** id of the host server process */
  sid: string;
  roomId: string;
  version: string;
  /** protocol and game-data fingerprint of the host (see compat.ts) */
  proto: number;
  content: string;
  /** address of the host server; null = the server this page is talking to */
  address: string | null;
  port: number;
}

/** a room in the list shown to the player */
export interface DiscoveredRoom extends RoomListing {
  /** same protocol and game data as the LAN service that found it (the page re-checks against itself) */
  compatible: boolean;
}

/** the host server a browser is talking to */
export interface HostInfo {
  sid: string;
  /** LAN addresses of the machine, best (real Wi-Fi / Ethernet) first */
  addresses: string[];
  /** the same with interface names, so the player can pick the right one */
  interfaces: { name: string; address: string; virtual: boolean }[];
  port: number;
  /** players connected to the rooms of this server */
  players: number;
  /** rooms on this server */
  roomCount: number;
  /** false when the UDP discovery port could not be opened */
  discovery: boolean;
  version: string;
  proto: number;
  content: string;
  /** Windows Firewall of the server's computer; null / missing: not Windows, or not known yet */
  firewall?: FirewallInfo | null;
  /** a device other than the server's own computer has connected (so the firewall lets players in) */
  remoteSeen?: boolean;
}

/**
 * Can other devices reach the LAN server through Windows Firewall? 'blocked': a rule blocks the
 * program; 'notAllowed': no rule allows it, Windows blocks it by default (and asks an administrator).
 */
export type FirewallPortState = 'open' | 'blocked' | 'notAllowed';

export interface FirewallInfo {
  /** the type Windows gave the network the players use */
  profile: 'domain' | 'private' | 'public';
  /** that network's name as Windows shows it (null: unknown) */
  network: string | null;
  /** the game itself: the page and its WebSocket */
  tcp: FirewallPortState;
  /** room search broadcasts */
  udp: FirewallPortState;
  /** the organization's group policy manages the firewall: rules made on this computer have no effect */
  managed: boolean;
}

/** browser ↔ local LAN service ("agent" socket used for the room list) */
export type AgentClientMsg = { t: 'watch' } | { t: 'refresh' } | { t: 'ping'; c: number };
export type AgentMsg = { t: 'rooms'; rooms: DiscoveredRoom[]; self: HostInfo } | { t: 'pong'; c: number; s: number };

export interface RosterEntry extends Profile {
  id: number;
  /** grid slot (0 = pole) */
  slot: number;
}

export interface MatchInfo {
  /** new for every match (a resumed client compares it with the race it is running) */
  id: string;
  mode: MatchMode;
  mapId: string;
  theme: ThemeId;
  season: SeasonId;
  laps: number;
  /** battle length in seconds */
  duration: number;
  items: boolean;
  roster: RosterEntry[];
  /** set when (re)joining a match that is already running */
  goAt?: number;
  resume?: { x: number; z: number; heading: number; progress: number };
  /** online: how cars are sent (samples per second, messages per second) */
  net?: { sampleHz: number; sendHz: number };
}

export interface StandingInfo {
  id: number;
  place: number;
  lap: number;
  progress: number;
  /** checkpoints passed in total */
  cp: number;
  finished: boolean;
  finishTime: number | null;
  points: number;
  hits: number;
  status: PlayerStatus;
}

export interface ResultInfo {
  id: number;
  name: string;
  carId: string;
  color: string;
  place: number;
  time: number | null;
  /** total score (racing + combat + skill) */
  points: number;
  hits: number;
  coins: number;
  /** the score by category */
  score?: { racing: number; combat: number; skill: number };
  avatar?: string;
  uid?: string;
}

// ============================================================================ control messages

/** first message on every socket: who is connecting and which build it runs */
interface Hello {
  t: 'hello';
  game: string;
  proto: number;
  /** game version (for messages and logs only) */
  ver: string;
  /** fingerprint of the game data (tracks, cars, rules): must match the host's */
  content: string;
}

export type ClientMsg =
  | (Hello & { join: 'create'; settings: RoomSettings; profile: Profile })
  | (Hello & { join: 'join'; roomId: string; code?: string; profile: Profile })
  | (Hello & { join: 'resume'; roomId: string; token: string; match?: string })
  | (Hello & { join: 'ticket'; roomId: string; ticket: string; profile: Profile })
  | { t: 'ping'; c: number; rtt?: number }
  | { t: 'settings'; n: number; s: RoomSettings }
  | { t: 'profile'; n: number; p: Profile }
  /** the player's own photo, piece `i` of `of` (only to hosts whose welcome says `photos`) */
  | { t: 'photo'; n: number; id: string; i: number; of: number; d: string }
  | { t: 'ready'; n: number; v: boolean }
  | { t: 'kick'; n: number; id: number }
  | { t: 'start'; n: number }
  | { t: 'close'; n: number }
  | { t: 'leave' }
  /** online: the results were seen, the player is back in the lobby */
  | { t: 'back'; n: number }
  | { t: 'loaded'; n: number }
  /** use the ability in a slot, forward (1) or backward (-1); seq numbers the requests of one race */
  | { t: 'use'; n: number; slot: number; dir: 1 | -1; seq: number }
  /** the own car hit a wall / fell off the track (the host computes the damage) */
  | { t: 'impact'; n: number; what: 'wall' | 'fall'; speed: number }
  /** the own car touched another one with this closing speed (m/s); the host checks it and computes the damage */
  | { t: 'bump'; n: number; other: number; rel: number };

export type ServerMsg =
  /** `photos`: this host passes the players' own photos on */
  | { t: 'welcome'; you: number; token: string; room: RoomState; time: number; photos?: boolean }
  | { t: 'photo'; player: number; photo: PhotoInfo }
  /** a "version" error carries the server's build, so the player learns which side must update */
  | { t: 'error'; code: ErrorCode; detail?: string; build?: BuildInfo }
  | { t: 'pong'; c: number; s: number }
  | { t: 'room'; room: RoomState }
  | { t: 'notice'; key: NoticeKey; name?: string }
  | { t: 'kicked' }
  | { t: 'closed'; reason: 'host' | 'shutdown' | 'idle' }
  | { t: 'load'; match: MatchInfo }
  | { t: 'abort'; key: NoticeKey; name?: string }
  | { t: 'go'; at: number }
  | { t: 'standings'; rows: StandingInfo[] }
  /** combat: what happened (each event once, in order) and the full state a few times a second */
  | { t: 'ce'; ev: CombatEvent[] }
  | { t: 'cs'; s: CombatSnap }
  | { t: 'correct'; x: number; y: number; z: number; heading: number }
  | { t: 'left'; id: number }
  | { t: 'results'; rows: ResultInfo[]; mode: MatchMode; laps: number; mapId: string };

export type ErrorCode =
  | 'version'
  | 'badMessage'
  | 'roomNotFound'
  | 'roomFull'
  | 'inProgress'
  | 'wrongCode'
  | 'kicked'
  | 'notHost'
  | 'notReady'
  | 'tooFewPlayers'
  | 'badPing'
  | 'rateLimit'
  | 'sessionExpired'
  | 'serverFull'
  // online only
  | 'serviceLimit'
  | 'serverError'
  | 'badOrigin'
  | 'replaced'
  | 'afk'
  | 'badCode'
  | 'searchTimeout'
  /** this player (same player id) is already in the room */
  | 'duplicate';

export type NoticeKey = 'joined' | 'left' | 'dropped' | 'back' | 'newHost' | 'loadFailed' | 'kickedOther' | 'matchLost' | 'serviceLimit';

// ============================================================================ online matchmaking

/** browser → matchmaking service */
export type MmClientMsg =
  /** pid: a random secret of this browser; one player can only be in one queue / room */
  /** `lists`: send me the list of rooms */
  | { t: 'hello'; game: string; proto: number; ver: string; content: string; pid: string; lists?: boolean }
  /** `size`: players wanted in the race, one of `sizes` of the status; none = any number (servers before 2.3 ignore it) */
  | { t: 'find'; size?: number }
  | { t: 'cancel' }
  | { t: 'create'; settings: RoomSettings }
  /** with an invite code */
  | { t: 'join'; code: string }
  /** a room of the list that is open to everybody */
  | { t: 'enter'; room: string };

export type MmServerMsg =
  /** `lists`: this server sends the list of rooms; `sizes`: Quick Play can be asked for a number of players
   *  (servers before 2.3: neither) */
  | { t: 'status'; online: number; searching: number; min: number; max: number; lists?: boolean; sizes?: QuickSize[] }
  | { t: 'lobbies'; list: LobbyInfo[] }
  | { t: 'searching' }
  | { t: 'cancelled' }
  /** a seat is reserved: open /room/<roomId> and say hello with the ticket */
  | { t: 'match'; roomId: string; ticket: string }
  | { t: 'error'; code: ErrorCode; build?: BuildInfo };

/** Quick Play for `n` players (0 = any number): `wait` players want such a race right now, in the queue or in a
 *  room that is not full yet */
export interface QuickSize {
  n: number;
  wait: number;
}
/** the numbers of players Quick Play offers, besides "any" (only those within the server's limits) */
export const QUICK_SIZES: readonly number[] = [2, 3, 4, 6, 8];

/** invite codes: no easily confused characters */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
export const cleanCode = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const s = v.toUpperCase().replace(/[\s-]/g, '');
  return s.length === CODE_LENGTH && [...s].every((c) => CODE_ALPHABET.includes(c)) ? s : null;
};

// ============================================================================ binary car state

export const BIN_STATE = 1;
export const BIN_SNAPSHOT = 2;
/** online: several consecutive samples of one car in a single message */
export const BIN_BATCH = 3;

/** flags (byte 1) */
export const F_THROTTLE = 1;
export const F_BRAKE = 2;
export const F_DRIFT = 4;
export const F_BOOST = 8;
export const F_SHIELD = 16;
export const F_FROZEN = 32;
export const F_AIR = 64;
export const F_FALLING = 128;
/** flags (byte 2); bit 1 is unused (it carried the flight wings before 2.0) */
export const F2_SPIN = 2;
export const F2_INVULN = 4;
/** the car was teleported (respawn / correction): do not interpolate from the previous sample */
export const F2_TELEPORT = 8;

/** Kinematic state of one car. Objects of this shape are reused, never allocated per packet. */
export interface CarState {
  /** client clock (ms) when the state was produced (client → host) / host clock of the sample (host → clients) */
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number;
  speed: number;
  steer: number;
  flags: number;
  flags2: number;
  drift: number;
  spin: number;
}

export const newCarState = (): CarState => ({
  t: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, heading: 0, speed: 0, steer: 0, flags: 0, flags2: 0, drift: 0, spin: 0,
});

export function copyCarState(to: CarState, from: CarState) {
  to.t = from.t;
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
  to.vx = from.vx;
  to.vy = from.vy;
  to.vz = from.vz;
  to.heading = from.heading;
  to.speed = from.speed;
  to.steer = from.steer;
  to.flags = from.flags;
  to.flags2 = from.flags2;
  to.drift = from.drift;
  to.spin = from.spin;
}

const TAU = Math.PI * 2;
const wrap = (a: number) => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  if (a < -Math.PI) a += TAU;
  return a;
};
const i16 = (v: number, scale: number) => Math.max(-32768, Math.min(32767, Math.round(v * scale)));

/** bytes of the per-car body (shared by the state and snapshot frames) */
const BODY = 28;
/** client → host: type u8, seq u16, client time u32, body */
export const STATE_BYTES = 1 + 2 + 4 + BODY;
const ENTRY = 1 + 4 + BODY;
export const snapshotBytes = (n: number) => 1 + 4 + 1 + n * ENTRY;

function writeBody(v: DataView, o: number, s: CarState) {
  v.setFloat32(o, s.x, true);
  v.setFloat32(o + 4, s.z, true);
  v.setInt16(o + 8, i16(s.y, 100), true);
  v.setInt16(o + 10, i16(s.vx, 100), true);
  v.setInt16(o + 12, i16(s.vy, 100), true);
  v.setInt16(o + 14, i16(s.vz, 100), true);
  v.setUint16(o + 16, Math.round(((wrap(s.heading) + TAU) % TAU) / TAU * 65535), true);
  v.setInt16(o + 18, i16(s.speed, 100), true);
  v.setInt8(o + 20, Math.max(-127, Math.min(127, Math.round(s.steer * 127))));
  v.setUint8(o + 21, s.flags & 0xff);
  v.setUint8(o + 22, s.flags2 & 0xff);
  v.setUint8(o + 23, Math.max(0, Math.min(255, Math.round(s.drift * 255))));
  v.setInt16(o + 24, i16(wrap(s.spin), 10000), true);
  v.setUint16(o + 26, 0, true);
}

function readBody(v: DataView, o: number, s: CarState) {
  s.x = v.getFloat32(o, true);
  s.z = v.getFloat32(o + 4, true);
  s.y = v.getInt16(o + 8, true) / 100;
  s.vx = v.getInt16(o + 10, true) / 100;
  s.vy = v.getInt16(o + 12, true) / 100;
  s.vz = v.getInt16(o + 14, true) / 100;
  s.heading = wrap((v.getUint16(o + 16, true) / 65535) * TAU);
  s.speed = v.getInt16(o + 18, true) / 100;
  s.steer = v.getInt8(o + 20) / 127;
  s.flags = v.getUint8(o + 21);
  s.flags2 = v.getUint8(o + 22);
  s.drift = v.getUint8(o + 23) / 255;
  s.spin = v.getInt16(o + 24, true) / 10000;
}

/** encodes the local car into a reusable buffer */
export function encodeState(buf: ArrayBuffer, seq: number, s: CarState): ArrayBuffer {
  const v = new DataView(buf);
  v.setUint8(0, BIN_STATE);
  v.setUint16(1, seq & 0xffff, true);
  v.setUint32(3, Math.max(0, Math.round(s.t)) >>> 0, true);
  writeBody(v, 7, s);
  return buf;
}

/** decodes a client state frame; returns the sequence number or -1 when the frame is malformed */
export function decodeState(v: DataView, out: CarState): number {
  if (v.byteLength !== STATE_BYTES || v.getUint8(0) !== BIN_STATE) return -1;
  out.t = v.getUint32(3, true);
  readBody(v, 7, out);
  return v.getUint16(1, true);
}

/** client → room: type u8, seq u16, count u8, then (time u32, body) per sample */
const BATCH_ENTRY = 4 + BODY;
export const batchBytes = (n: number) => 4 + n * BATCH_ENTRY;

export function encodeBatch(seq: number, samples: readonly CarState[], count: number): ArrayBuffer {
  const buf = new ArrayBuffer(batchBytes(count));
  const v = new DataView(buf);
  v.setUint8(0, BIN_BATCH);
  v.setUint16(1, seq & 0xffff, true);
  v.setUint8(3, count);
  for (let i = 0; i < count; i++) {
    const o = 4 + i * BATCH_ENTRY;
    v.setUint32(o, Math.max(0, Math.round(samples[i].t)) >>> 0, true);
    writeBody(v, o + 4, samples[i]);
  }
  return buf;
}

/** reads a batch into `out` (reused objects); null when the frame is malformed */
export function decodeBatch(v: DataView, out: CarState[]): { seq: number; count: number } | null {
  if (v.byteLength < 4 || v.getUint8(0) !== BIN_BATCH) return null;
  const count = v.getUint8(3);
  if (count < 1 || count > ONLINE.MAX_BATCH || v.byteLength !== batchBytes(count)) return null;
  for (let i = 0; i < count; i++) {
    const o = 4 + i * BATCH_ENTRY;
    out[i].t = v.getUint32(o, true);
    readBody(v, o + 4, out[i]);
  }
  return { seq: v.getUint16(1, true), count };
}

/** host → clients: every car that changed since the previous snapshot */
export function encodeSnapshot(time: number, cars: { id: number; s: CarState }[], count: number): Uint8Array {
  const bytes = new Uint8Array(snapshotBytes(count));
  const v = new DataView(bytes.buffer);
  v.setUint8(0, BIN_SNAPSHOT);
  v.setUint32(1, Math.max(0, Math.round(time)) >>> 0, true);
  v.setUint8(5, count);
  let o = 6;
  for (let i = 0; i < count; i++) {
    const c = cars[i];
    v.setUint8(o, c.id);
    v.setUint32(o + 1, Math.max(0, Math.round(c.s.t)) >>> 0, true);
    writeBody(v, o + 5, c.s);
    o += ENTRY;
  }
  return bytes;
}

/**
 * Decodes a snapshot, calling `each` for every car. `scratch` is reused for every entry,
 * so the callback must copy what it needs. Returns false when the frame is malformed.
 */
export function decodeSnapshot(v: DataView, scratch: CarState, each: (id: number, s: CarState) => void): boolean {
  if (v.byteLength < 6 || v.getUint8(0) !== BIN_SNAPSHOT) return false;
  const n = v.getUint8(5);
  if (v.byteLength !== snapshotBytes(n)) return false;
  let o = 6;
  for (let i = 0; i < n; i++) {
    const id = v.getUint8(o);
    scratch.t = v.getUint32(o + 1, true);
    readBody(v, o + 5, scratch);
    each(id, scratch);
    o += ENTRY;
  }
  return true;
}

// ============================================================================ validation helpers

const HEX = /^#[0-9a-fA-F]{6}$/;
const ACCESSORIES: readonly Accessory[] = ['glasses', 'shades', 'cap', 'crown', 'headphones', 'scarf', 'chain', 'mohawk', 'cape'];
/** a place of the game; anything else becomes the first one */
export const cleanTheme = (v: unknown): ThemeId => (typeof v === 'string' && Object.prototype.hasOwnProperty.call(THEMES, v) ? (v as ThemeId) : 'tashkent');

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const isInt = (v: unknown, min: number, max: number): v is number => isNum(v) && Number.isInteger(v) && v >= min && v <= max;
const color = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v : fallback);

/** player and room names: printable, trimmed, no control / bidi characters, limited length */
export function cleanName(v: unknown, max: number, fallback: string): string {
  if (typeof v !== 'string') return fallback;
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
  return s ? Array.from(s).slice(0, max).join('') : fallback;
}

export function cleanLook(v: unknown, fallback: DriverLook): DriverLook {
  if (!isObj(v)) return fallback;
  const acc = Array.isArray(v.accessories)
    ? (v.accessories.filter((a) => ACCESSORIES.includes(a as Accessory)) as Accessory[]).slice(0, 4)
    : [];
  return {
    skin: color(v.skin, fallback.skin),
    suit: color(v.suit, fallback.suit),
    suitAccent: color(v.suitAccent, fallback.suitAccent),
    helmet: color(v.helmet, fallback.helmet),
    visor: color(v.visor, fallback.visor),
    hair: color(v.hair, fallback.hair),
    accessories: Array.from(new Set(acc)),
  };
}

/** checks a profile; unknown cars fall back to the first car */
export function cleanProfile(v: unknown, carIds: readonly string[], fallbackLook: DriverLook): Profile | null {
  if (!isObj(v)) return null;
  const level = isInt(v.level, 1, 999) ? v.level : 1;
  const paint = isObj(v.paint) && HEX.test(String(v.paint.color)) && HEX.test(String(v.paint.accent))
    ? { color: String(v.paint.color), accent: String(v.paint.accent) }
    : null;
  return {
    name: cleanName(v.name, 16, 'Player'),
    carId: typeof v.carId === 'string' && carIds.includes(v.carId) ? v.carId : carIds[0],
    paint,
    look: cleanLook(v.look, fallbackLook),
    // an old client without a player id gets one that is new for every join (no seat is shared)
    uid: isUid(v.uid) ? v.uid : `x${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`,
    avatar: AVATARS.includes(v.avatar as (typeof AVATARS)[number]) ? (v.avatar as string) : AVATARS[0],
    level,
    perks: cleanPerks(v.perks),
    nameStyle: cleanNameStyle(v.nameStyle, level),
    cardStyle: cleanCardStyle(v.cardStyle, level),
    glow: cleanGlow(v.glow),
    photo: isPhotoId(v.photo) ? v.photo : undefined,
    stats: cleanStats(v.stats),
  };
}

/** a piece of a photo as it arrives; null when it is not one */
export function cleanPhotoPiece(m: { id?: unknown; i?: unknown; of?: unknown; d?: unknown }): { id: string; i: number; of: number; d: string } | null {
  if (!isOwnPhoto(m.id) || !isInt(m.of, 1, PHOTO_PIECES) || !isInt(m.i, 0, m.of - 1)) return null;
  if (typeof m.d !== 'string' || !m.d || m.d.length > PHOTO_PIECE) return null;
  return { id: m.id, i: m.i, of: m.of, d: m.d };
}

/** a player id: 8–32 hex characters (made with crypto.getRandomValues on the player's device) */
export const isUid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-fx]{8,32}$/.test(v);
export { PERK_IDS };

export function cleanSettings(v: unknown, raceMapIds: readonly string[]): RoomSettings | null {
  if (!isObj(v)) return null;
  const mode: MatchMode = v.mode === 'battle' ? 'battle' : v.mode === 'combat' ? 'combat' : 'race';
  const mapId = typeof v.mapId === 'string' && raceMapIds.includes(v.mapId) ? v.mapId : raceMapIds[0];
  const theme = cleanTheme(v.theme);
  return {
    name: cleanName(v.name, 24, 'RMR room'),
    maxPlayers: isInt(v.maxPlayers, NET.MIN_PLAYERS, NET.MAX_PLAYERS) ? v.maxPlayers : 4,
    mode,
    mapId,
    theme,
    // a season the place does not have becomes the one it is known for
    season: seasonFor(mode === 'battle' ? 'arena' : mapId, theme, v.season as SeasonId),
    laps: isInt(v.laps, 1, 5) ? v.laps : 3,
    minutes: isInt(v.minutes, 1, 10) ? v.minutes : 3,
    // combat race and score attack are about the abilities: they are always on there
    items: mode !== 'race' ? true : v.items !== false,
    private: v.private === true,
  };
}

/** a 4-digit room code */
export const isRoomCode = (v: unknown): v is string => typeof v === 'string' && /^\d{4}$/.test(v);

/** opaque ids / tokens produced by the server */
export const isToken = (v: unknown, len: number): v is string => typeof v === 'string' && v.length === len && /^[0-9a-f]+$/.test(v);
