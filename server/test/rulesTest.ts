/**
 * Game rules without a network or a browser: vehicle speed physics, build compatibility, the
 * combat rules (combatRules.ts), the start of every track, and the cars: drivers, exhausts and engines
 * (carRules.ts).
 *
 *   npm run test:rules
 */
import { CARS, carParams, gameKmh, nextCar, zeroTo100 } from '../../src/data/cars';
import { PHYSICS, kmh, legalTopSpeed, msFromKmh, simulateStraight, stepSpeed } from '../../src/game/physics';
import { RACE_MAP_IDS, speedLimit, trackFor } from '../gameData';
import { GRID_CLEAR, Track } from '../../src/game/track';
import { ARENA_MAP, RACE_MAPS } from '../../src/data/maps';
import { gridSpot } from '../../src/game/grid';
import { pickupSpots } from '../../src/game/combat/view';
import { COMBAT_RULES } from '../../src/game/combat/config';
import { CONTENT_HASH, TRACK_DIGEST, buildInfo, compareVersions, compatWith, contentHash, fnv1a } from '../../src/net/compat';
import { PROTOCOL_VERSION } from '../../src/net/config';
import { check, results } from './harness';
import { testCombat } from './combatRules';
import { testCars } from './carRules';
import { testSaves } from './saveRules';
import { testRatingRules } from './ratingRules';

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const pct = (a: number, b: number) => (Math.abs(a - b) / Math.max(1e-9, Math.abs(b))) * 100;

function testSpeed() {
  console.log('\n[1] Speed: the speedometer shows the real speed');
  check('200 km/h on the HUD is 55.56 m/s in the world', near(msFromKmh(200), 55.556, 0.001) && near(kmh(55.5556), 200, 0.001));
  check('km/h factor is exactly 3.6', PHYSICS.KMH_PER_MS === 3.6);

  // at a steady speed the car covers exactly speed × time (nothing scales the number)
  const steady = carParams(CARS[0]);
  const cruise = simulateStraight(steady, { throttle: 0, brake: 0, nitro: true, top: steady.maxSpeed }, 1, 1 / 60, steady.maxSpeed);
  check('a car at top speed covers its speed in metres every second', pct(cruise.distance, steady.maxSpeed) < 0.5, `${cruise.distance.toFixed(2)} m in 1 s at ${steady.maxSpeed.toFixed(2)} m/s`);

  let worstTop = 0;
  let worstHud = 0;
  for (const def of CARS) {
    const p = carParams(def);
    const run = simulateStraight(p, { throttle: 1, brake: 0, nitro: false, top: p.maxSpeed }, 60, 1 / 60);
    worstTop = Math.max(worstTop, pct(run.speed, p.maxSpeed));
    // what the garage promises is what the speedometer reaches on a long straight
    worstHud = Math.max(worstHud, Math.abs(Math.round(kmh(run.speed)) - gameKmh(def)));
  }
  check('every car reaches its top speed on a long straight', worstTop < 1.5, `worst ${worstTop.toFixed(2)} %`);
  check('the speedometer at top speed equals the garage figure', worstHud <= 2, `worst ${worstHud} km/h`);

  const better = (k: 'maxSpeed' | 'accel' | 'turnRate' | 'brake' | 'grip') => CARS.every((d, i) => !i || carParams(d)[k] > carParams(CARS[i - 1])[k]);
  check('every car is better than the one before it (speed, acceleration, steering, grip, brakes)', (['maxSpeed', 'accel', 'turnRate', 'brake', 'grip'] as const).every(better));
  check('every car costs more than the one before it, only the first is free', CARS.every((d, i) => (i ? d.price > CARS[i - 1].price : d.price === 0)));
  const held: string[] = [CARS[0].id];
  for (let n = nextCar(held); n; n = nextCar(held)) held.push(n.id);
  check('the cars are unlocked one by one, in the order of the garage', held.join() === CARS.map((d) => d.id).join());
  const tops = CARS.map((d) => gameKmh(d));
  check('top speeds stay in the range the tracks are checked for', Math.min(...tops) === 173 && Math.max(...tops) === 220, `${Math.min(...tops)} … ${Math.max(...tops)} km/h`);
  const z = CARS.map((d) => zeroTo100(d));
  check('0–100 km/h times are plausible', Math.min(...z) > 1.2 && Math.max(...z) < 6, `${Math.min(...z).toFixed(2)} … ${Math.max(...z).toFixed(2)} s`);
}

function testFrameRate() {
  console.log('\n[2] Frame-rate independence');
  for (const def of [CARS[0], CARS[CARS.length - 1]]) {
    const p = carParams(def);
    const input = { throttle: 1, brake: 0, nitro: false, top: p.maxSpeed };
    const runs = [24, 30, 60, 90, 144, 240].map((fps) => ({ fps, ...simulateStraight(p, input, 12, 1 / fps) }));
    const ref = runs.find((r) => r.fps === 60)!;
    const worst = Math.max(...runs.map((r) => pct(r.distance, ref.distance)));
    check(`${def.name}: distance after 12 s is the same at 24–240 fps`, worst < 0.3, runs.map((r) => `${r.fps}fps ${r.distance.toFixed(1)} m`).join(', '));
    const worstV = Math.max(...runs.map((r) => pct(r.speed, ref.speed)));
    check(`${def.name}: speed after 12 s is the same at 24–240 fps`, worstV < 0.3, `worst ${worstV.toFixed(3)} %`);
  }
  // a long frame (background tab) is cut, not simulated in one huge step
  const p = carParams(CARS[5]);
  const jump = simulateStraight(p, { throttle: 1, brake: 0, nitro: false, top: p.maxSpeed }, 0.5, 0.5);
  check('a stalled frame is capped (no teleport)', jump.distance <= p.maxSpeed * 0.5 + 0.01);
}

function testNitro() {
  console.log('\n[3] Nitro is real acceleration');
  for (const def of [CARS[0], CARS[14], CARS[CARS.length - 1]]) {
    const p = carParams(def);
    const nitroTop = p.maxSpeed * PHYSICS.NITRO_TOP;
    const plain = simulateStraight(p, { throttle: 1, brake: 0, nitro: false, top: p.maxSpeed }, 3, 1 / 60, p.maxSpeed);
    const boosted = simulateStraight(p, { throttle: 1, brake: 0, nitro: true, top: nitroTop }, 3, 1 / 60, p.maxSpeed);
    check(
      `${def.name}: nitro takes the car above its top speed`,
      boosted.speed > p.maxSpeed * 1.2 && boosted.speed <= nitroTop + 1e-6,
      `${Math.round(kmh(p.maxSpeed))} → ${Math.round(kmh(boosted.speed))} km/h`,
    );
    check(`${def.name}: nitro covers more ground`, boosted.distance > plain.distance * 1.12, `${plain.distance.toFixed(0)} m → ${boosted.distance.toFixed(0)} m in 3 s`);
    // from a standstill nitro pulls harder than the engine alone
    const a0 = stepSpeed(0, p, { throttle: 1, brake: 0, nitro: false, top: p.maxSpeed }, 0.1);
    const a1 = stepSpeed(0, p, { throttle: 1, brake: 0, nitro: true, top: nitroTop }, 0.1);
    check(`${def.name}: nitro adds acceleration from a standstill`, a1 > a0 * 2, `${(a0 / 0.1).toFixed(1)} → ${(a1 / 0.1).toFixed(1)} m/s²`);
    // after the nitro the car settles back to its own top speed (no permanent gain)
    const after = simulateStraight(p, { throttle: 1, brake: 0, nitro: false, top: p.maxSpeed }, 8, 1 / 60, boosted.speed);
    check(`${def.name}: after the nitro the car returns to its top speed`, pct(after.speed, p.maxSpeed) < 2, `${Math.round(kmh(after.speed))} km/h`);
    // braking beats nitro
    const braking = stepSpeed(p.maxSpeed, p, { throttle: 0, brake: 1, nitro: true, top: nitroTop }, 0.2);
    check(`${def.name}: braking beats nitro`, braking < p.maxSpeed);
  }
  const worstLegal = Math.max(...CARS.map((d) => p2(d)));
  check('the host speed check allows nitro with slack for pads and shoves', worstLegal < 0, `margin ${(-worstLegal).toFixed(1)} m/s`);
  check('the host speed check uses the shared physics', CARS.every((d) => speedLimit(d.id) === legalTopSpeed(carParams(d))));
}
const p2 = (d: (typeof CARS)[number]) => carParams(d).maxSpeed * PHYSICS.NITRO_TOP * 1.1 - speedLimit(d.id);

/**
 * Fingerprint of what the track generator builds from the maps (TRACK_DIGEST in compat.ts). Fresh
 * tracks, not the server's cached ones, which later tests use.
 */
function trackDigest(): string {
  const round = (_k: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
  const parts = [...RACE_MAPS, ARENA_MAP].map((map) => {
    const t = new Track(map);
    const grids = [false, true].map((battle) =>
      [2, 8, 15, 20].map((n) => Array.from({ length: n }, (_, k) => gridSpot(t, k, n, battle))),
    );
    return JSON.stringify(
      {
        id: map.id,
        samples: t.samples,
        length: t.length,
        halfWidth: t.halfWidth,
        oval: t.oval,
        arenaBoxes: t.arenaBoxes,
        gap: t.gap,
        bridge: t.bridge,
        tunnels: t.tunnels,
        heights: t.oval ? null : Array.from({ length: Math.floor(t.length / 10) }, (_, k) => t.heightAt(k * 10)),
        boosts: t.boosts,
        itemRows: t.itemRows,
        barriers: t.barriers,
        kickers: t.kickers,
        shortcuts: t.shortcuts,
        noses: t.shortcuts.map((sc) => [t.nose(sc, 'out'), t.nose(sc, 'in')]),
        extraL: Array.from(t.extraL),
        extraR: Array.from(t.extraR),
        pickups: pickupSpots(t),
        grids,
      },
      round,
    );
  });
  return fnv1a(parts.join('\n'));
}

function testCompat() {
  console.log('\n[4] Build compatibility');
  const me = buildInfo(PROTOCOL_VERSION);
  check('game-data fingerprint is computed', /^[0-9a-f]{8}$/.test(CONTENT_HASH), CONTENT_HASH);
  const digest = trackDigest();
  check(
    'the track fingerprint (TRACK_DIGEST) matches the tracks the generator builds',
    digest === TRACK_DIGEST,
    digest === TRACK_DIGEST
      ? digest
      : `built ${digest}, compat.ts has ${TRACK_DIGEST}: after a deliberate change put the new value there (builds with the old tracks will then refuse to play with this one)`,
  );
  check('the track fingerprint is part of the game-data fingerprint', contentHash(TRACK_DIGEST) === CONTENT_HASH && contentHash('00000000') !== CONTENT_HASH);
  check('same protocol and data: compatible, whatever the version text', compatWith(me, { ...me, ver: '99.1.0' }) === 'ok');
  check('newer other side: this game updates', compatWith(me, { ver: '99.0.0', proto: me.proto + 1, content: 'x' }) === 'updateSelf');
  check('older other side: the other side updates', compatWith(me, { ver: '0.9.0', proto: me.proto - 1, content: 'x' }) === 'updateOther');
  check('other data under the same version: a different build', compatWith(me, { ver: me.ver, proto: me.proto, content: 'ffffffff' }) === 'different');
  check('version order', compareVersions('2.0.10', '2.0.9') > 0 && compareVersions('1.5.0', '2.0.0') < 0 && compareVersions('2.0', '2.0.0') === 0);
}

/**
 * The grid of 20 cars (1.4) reaches 88.5 m behind the line, but the track features were still placed
 * as for 8 cars: on 6 tracks the back rows started next to a row of pickups, in a barricade or on a
 * boost pad. Nothing a standing car could touch may lie in the GRID_CLEAR metres before the line.
 */
function testGrid() {
  console.log('\n[17] Starting grid: nothing on the road where the cars stand');
  const FULL = 20;
  /** half the length of the longest car, with the arcade scale (m) */
  const HALF_CAR = 4;
  let back = 0;
  let row = Infinity;
  let pad = Infinity;
  let bar = Infinity;
  let pick = Infinity;
  let pickAt = '';
  let fewest = Infinity;
  let fewestAt = '';
  for (const id of RACE_MAP_IDS) {
    const tr = trackFor(id);
    const spots = Array.from({ length: FULL }, (_, k) => gridSpot(tr, k, FULL, false));
    // distances are measured forward along the road, to the line (d = 0)
    back = Math.max(back, ...spots.map((s) => tr.ahead(s.d, 0)));
    for (const d of tr.itemRows) row = Math.min(row, tr.ahead(d, 0));
    for (const b of tr.boosts) pad = Math.min(pad, tr.ahead(b.d + b.len, 0));
    for (const b of tr.barriers) bar = Math.min(bar, tr.ahead(b.d, 0));
    for (const p of pickupSpots(tr)) {
      for (const s of spots) {
        const gap = Math.hypot(p.x - s.x, p.z - s.z);
        if (gap < pick) {
          pick = gap;
          pickAt = id;
        }
      }
    }
    const perKm = (tr.itemRows.length / tr.length) * 1000;
    if (perKm < fewest) {
      fewest = perKm;
      fewestAt = id;
    }
  }
  check('a full grid of 20 cars fits inside the clear zone before the line', back + HALF_CAR < GRID_CLEAR, `last row ${back.toFixed(1)} m behind the line, clear zone ${GRID_CLEAR} m`);
  check('no row of pickups in the clear zone', row > GRID_CLEAR, `nearest row ${row.toFixed(0)} m before the line`);
  check('no car on the grid is within reach of a pickup', pick > COMBAT_RULES.PICKUPS.RADIUS + HALF_CAR, `nearest ${pick.toFixed(1)} m (${pickAt})`);
  check('no boost pad in the clear zone', pad > GRID_CLEAR, `nearest pad ends ${pad.toFixed(0)} m before the line`);
  check('no barricade in the clear zone', bar > GRID_CLEAR, `nearest ${bar.toFixed(0)} m before the line`);
  check('every race track keeps its rows of pickups (at least 2 per km)', fewest >= 2, `fewest ${fewest.toFixed(2)} per km (${fewestAt})`);
}

testSpeed();
testFrameRate();
testNitro();
testCompat();
testCombat();
testGrid();
testCars();
testSaves();
testRatingRules(check);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} rule checks passed`);
if (failed.length) {
  console.log('FAILED:\n' + failed.map((f) => ` - ${f.name} ${f.info}`).join('\n'));
  process.exit(1);
}
