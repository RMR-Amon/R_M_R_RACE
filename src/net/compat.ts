/**
 * Which builds of the game can play together.
 *
 * Two builds are compatible when they speak the same wire protocol AND simulate the same game: the
 * same tracks, the same car physics and the same combat rules. The version string itself (menus,
 * translations, the look of the HUD) does not matter, so a host on 2.0.1 and a player on 2.0.0 race
 * together as long as nothing that both sides compute has changed.
 *
 * Shared by the browser, the LAN host server and the online server: no DOM or Node APIs.
 */
import { ARENA_MAP, RACE_MAPS } from '../data/maps';
import { CARS, carParams } from '../data/cars';
import { SEASON_RULES } from '../data/seasons';
import { PHYSICS } from '../game/physics';
import { ANTI_FARM, COMBAT_RULES, COMBO, HIT_POINTS, MODE_RULES, PERKS, SCORE } from '../game/combat/config';
import { GAME_VERSION } from './config';

/**
 * Raise when the progress / checkpoint maths or anything else both sides compute changes in a way
 * neither the data below nor TRACK_DIGEST shows.
 */
export const RULES_REV = 1;

/**
 * Fingerprint of what the track generator builds from the maps: centre lines, features, shortcuts,
 * pickups and starting grids. Working it out means building every track, too slow for the start of
 * the game, so it is written down here. `npm run test:rules` (section 4) builds all the tracks again
 * and fails when they no longer match it: after a deliberate change put the new value here.
 */
export const TRACK_DIGEST = '431b879e';

/** FNV-1a, 32 bit: a fingerprint, not a security measure */
export function fnv1a(text: string, seed = 0x811c9dc5): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** numbers rounded so that two JavaScript engines always print the same text */
const stable = (_k: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);

/**
 * Fingerprint of everything that must be identical on every machine of a match: maps and the tracks
 * built from them, car physics, physics and combat constants. Cosmetic data (names, colours, prices,
 * texts) is left out.
 */
export function contentHash(trackDigest: string): string {
  return fnv1a(
    JSON.stringify(
      {
        rules: RULES_REV,
        track: trackDigest,
        maps: [...RACE_MAPS, ARENA_MAP],
        cars: CARS.map((c) => ({ id: c.id, body: c.body, p: carParams(c) })),
        physics: PHYSICS,
        seasons: SEASON_RULES,
        combat: { rules: COMBAT_RULES, perks: PERKS, score: SCORE, combo: COMBO, farm: ANTI_FARM, hits: HIT_POINTS, modes: MODE_RULES },
      },
      stable,
    ),
  );
}

export const CONTENT_HASH: string = contentHash(TRACK_DIGEST);

/** what a host / server tells about itself (sent with "version" errors and in room lists) */
export interface BuildInfo {
  ver: string;
  proto: number;
  content: string;
}

export const buildInfo = (proto: number): BuildInfo => ({ ver: GAME_VERSION, proto, content: CONTENT_HASH });

/** compares "2.0.1" with "2.0.0": >0 when a is newer, <0 when older, 0 when equal */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/**
 * Can this build play with `other`?
 *  - ok:           same protocol and the same game data
 *  - updateSelf:   the other side is newer, this game has to be updated
 *  - updateOther:  the other side is older, it has to be updated
 *  - different:    same version number but a different build (development copies)
 */
export type Compat = 'ok' | 'updateSelf' | 'updateOther' | 'different';

export function compatWith(self: BuildInfo, other: Partial<BuildInfo>): Compat {
  if (other.proto === self.proto && other.content === self.content) return 'ok';
  // builds from before 2.0 did not send their fingerprint: they are always older
  const c = compareVersions(typeof other.ver === 'string' ? other.ver : '0', self.ver);
  if (c > 0) return 'updateSelf';
  if (c < 0 || other.content === undefined) return 'updateOther';
  return 'different';
}

/** a "version" answer of a server, kept only when it has the expected shape */
export function cleanBuild(v: unknown): BuildInfo | null {
  if (typeof v !== 'object' || v === null) return null;
  const b = v as Record<string, unknown>;
  if (typeof b.ver !== 'string' || typeof b.proto !== 'number' || typeof b.content !== 'string') return null;
  return { ver: b.ver.slice(0, 16), proto: b.proto, content: b.content.slice(0, 16) };
}
