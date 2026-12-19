/**
 * Combat rules on a real track, without a network or a browser: the three-slot inventory, all eight
 * abilities in both directions, health, shields, repair, disabling, collisions, scoring, combos,
 * anti-farming, overtakes, laps, perks, pickups and team rules. Cars are placed on the road and
 * driven along it; everything else is the real combat world the servers run.
 *
 * Part of npm run test:rules.
 */
import { RACE_MAP_IDS, trackFor } from '../gameData';
import { CombatWorld, type CarView, type CombatEvent, type CombatOptions, type PlayerSetup } from '../../src/game/combat/world';
import { ABILITY_IDS, ANTI_FARM, COMBAT_RULES as R, COMBO, HIT_POINTS, MODE_RULES, PERKS, PERK_SLOTS, SCORE, cleanPerks, perkMods, type AbilityId } from '../../src/game/combat/config';
import { CombatMirror, SnapSender, packEvents, pickupSpots, snapOf, type CombatSnap } from '../../src/game/combat/view';
import { aiChoose, type AiSituation } from '../../src/game/combat/ai';
import { check } from './harness';

const tr = trackFor('desert');
/** the start straight of the desert track: about 620 m without bends, jumps or gaps */
const D0 = 3340;
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

function world(n: number, o: Partial<CombatOptions> = {}, setups?: PlayerSetup[], pickups = false) {
  const w = new CombatWorld(
    tr,
    { match: 'test', mode: 'race', seed: 7, abilities: true, laps: 3, ...o },
    setups ?? Array.from({ length: n }, (_, i) => ({ id: i + 1, mass: 1 })),
  );
  // pickups only where a test wants them (they would hand out abilities mid-test)
  if (!pickups) w.pickups.length = 0;
  // every car starts on the straight, spread out, in grid order
  for (const p of w.players.values()) put(w, p.id, D0 + p.id * 300, 0, 0, { place: p.id });
  return w;
}

/** places a car on the road `d` metres along it, `lat` across, driving along the road at `speed` */
function put(w: CombatWorld, id: number, d: number, lat = 0, speed = 0, more: Partial<CarView> = {}) {
  const c = w.players.get(id)!.car;
  const pt = tr.pointAt(d, lat);
  const pr = tr.project(pt.x, pt.z);
  const heading = more.heading ?? pt.heading;
  Object.assign(c, {
    x: pt.x, z: pt.z, y: tr.levelAt(pr), heading, speed,
    vx: Math.sin(heading) * speed, vz: Math.cos(heading) * speed,
    d: pr.d, lat: pr.lat, index: pr.index, sc: pr.sc, s: pr.s, progress: tr.ahead(D0 - 100, pr.d),
    ...more,
  });
}

/** runs the match for `t` seconds at 60 steps a second, moving every car along the road at its speed */
function run(w: CombatWorld, t: number, stop?: () => boolean): boolean {
  const dt = 1 / 60;
  for (let k = 0; k < Math.round(t / dt); k++) {
    for (const p of w.players.values()) {
      const c = p.car;
      if (c.speed) put(w, p.id, c.d + c.speed * dt, c.lat, c.speed, { place: c.place, drift: c.drift, finished: c.finished, progress: c.progress + c.speed * dt });
    }
    w.tick(dt);
    if (stop?.()) return true;
  }
  return false;
}

const ev = (w: CombatWorld, type: CombatEvent['type'], f: (e: CombatEvent) => boolean = () => true) => w.history.filter((e) => e.type === type && f(e));
const scored = (w: CombatWorld, id: number, reason: CombatEvent['reason']) => ev(w, 'score', (e) => e.src === id && e.reason === reason);
const P = (w: CombatWorld, id: number) => w.players.get(id)!;
const slotOf = (w: CombatWorld, id: number, a: AbilityId) => P(w, id).slots.findIndex((s) => s?.ability === a);
function arm(w: CombatWorld, id: number, a: AbilityId, charges?: number) {
  return w.give(P(w, id), a, charges);
}

// ------------------------------------------------------------------------------------------ inventory

function testInventory() {
  console.log('\n[5] Three-slot inventory');
  const w = world(2);
  const a = P(w, 1);
  check('a pickup gives one use of every ability, three bullets of the bolt', ABILITY_IDS.every((id) => R.ABILITIES[id].charges === (id === 'bolt' ? 3 : 1)));
  arm(w, 1, 'shield');
  arm(w, 1, 'shield');
  check('two shields take two slots, one charge each: abilities never stack', a.slots.map((s) => (s ? `${s.ability}${s.charges}` : '-')).join() === 'shield1,shield1,-');
  arm(w, 1, 'nitro');
  check('a nitro pickup gives one nitro', a.slots[2]?.ability === 'nitro' && a.slots[2].charges === 1);
  arm(w, 1, 'nitro');
  check('with all three slots full, a pickup replaces the oldest one (also by the same ability)', a.slots.map((s) => (s ? `${s.ability}${s.charges}` : '-')).join() === 'nitro1,shield1,nitro1');
  a.slots.fill(null);
  arm(w, 1, 'mine');
  arm(w, 1, 'repair');
  arm(w, 1, 'shield');
  check('different abilities fill the free slots in order', a.slots.map((s) => s?.ability).join() === 'mine,repair,shield');

  check('using an ability empties its slot', w.use(1, 1, 1) && a.slots[1] === null);
  check('an empty slot cannot be used', !w.use(1, 1, 1) && ev(w, 'deny', (e) => e.why === 'empty').length === 1);
  check('a second ability right away waits for the global cooldown', !w.use(1, 2, 1) && ev(w, 'deny', (e) => e.why === 'cooldown').length === 1);
  run(w, R.GLOBAL_COOLDOWN + 0.02);
  check('after the global cooldown the next ability fires', w.use(1, 2, 1) && a.shield > 0);

  a.slots.fill(null);
  arm(w, 1, 'mine');
  arm(w, 1, 'mine');
  run(w, R.GLOBAL_COOLDOWN + 0.02);
  check('a mine is laid', w.use(1, 0, -1));
  run(w, R.GLOBAL_COOLDOWN + 0.02);
  check('the same ability in another slot waits for its own cooldown', !w.use(1, 1, -1) && a.slots[1]?.ability === 'mine');
  run(w, R.ABILITIES.mine.cooldown);
  check('… and fires once it has passed', w.use(1, 1, -1) && a.slots[1] === null);

  // retransmitted requests (same sequence number) are ignored
  const b = P(w, 2);
  arm(w, 2, 'bolt');
  const n = slotOf(w, 2, 'bolt');
  const first = w.use(2, n, 1, 10);
  run(w, 1);
  const again = w.use(2, n, 1, 10);
  check('a repeated request (same sequence number) is ignored', first && !again && b.slots[n]?.charges === 2);
  check('a newer request is handled', w.use(2, n, 1, 11) && b.slots[n]?.charges === 1);
  b.disabledT = 1;
  check('a disabled car cannot use abilities', !w.use(2, n, 1, 12) && ev(w, 'deny', (e) => e.src === 2 && e.why === 'disabled').length === 1);
  const pure = new CombatWorld(tr, { match: 'race', mode: 'race', seed: 1, abilities: false, laps: 1 }, [{ id: 1, mass: 1 }]);
  check('a pure race (abilities off) has no pickups and refuses abilities', pure.pickups.length === 0 && !pure.use(1, 0, 1));
}

// ------------------------------------------------------------------------------------------ shunt

function testShunt() {
  console.log('\n[6] Rocket (shunt): homing forward, homing backward at the rival behind');
  {
    const w = world(4);
    put(w, 1, D0 + 20, 0, 0, { place: 4 });
    put(w, 2, D0 + 25, 0, 0, { place: 3 }); // 5 m ahead: too close to lock on
    put(w, 3, D0 + 80, 3, 0, { place: 2 });
    put(w, 4, D0 + 160, 0, 0, { place: 1 });
    check('the shunt locks on the nearest rival clearly ahead', w.findTarget(P(w, 1), { dir: 1, range: R.SHUNT.RANGE })?.id === 3);
    check('… never on a car behind', w.findTarget(P(w, 3), { dir: 1, range: R.SHUNT.RANGE })?.id === 4 && w.findTarget(P(w, 4), { dir: 1, range: 300 }) === null);
  }
  {
    const w = world(2);
    put(w, 1, D0 + 20, 0, 40);
    put(w, 2, D0 + 120, 0, 40);
    arm(w, 1, 'shunt');
    w.use(1, 0, 1);
    const hit = run(w, 5, () => ev(w, 'hit').length > 0);
    const h = ev(w, 'hit')[0];
    check('forward: the shot chases the car ahead and hits it', hit && h?.dst === 2 && h.ability === 'shunt', h ? `after ${h.t.toFixed(2)} s` : 'no hit');
    check('a shunt hit does its damage and launches the car', near(P(w, 2).hp, R.HEALTH.MAX - R.SHUNT.DAMAGE, 0.01) && h?.fx?.k === 'launch' && h.kind === 'explosion');
    check('the attacker scores a shunt hit (150)', scored(w, 1, 'shunt')[0]?.score === SCORE.shunt.points);
  }
  {
    const w = world(2);
    put(w, 1, D0 + 20, 0, 40);
    put(w, 2, D0 + 10, 0, 40);
    arm(w, 1, 'shunt');
    w.use(1, 0, 1);
    const life = w.shots[0]?.life ?? 0;
    run(w, 8.8);
    const flying = w.shots.length === 1;
    const left = w.shots[0]?.life ?? 0;
    run(w, 0.4);
    check('a rocket lives 9 seconds, then destroys itself', life === 9 && flying && near(left, 0.2, 0.03) && w.shots.length === 0, `${life} s, ${left.toFixed(2)} s left after 8.8 s`);
  }
  {
    const w = world(2);
    put(w, 1, D0 + 20, 0, 40);
    put(w, 2, D0 + 120, 0, 40, { drift: 0.9 });
    arm(w, 1, 'shunt');
    w.use(1, 0, 1);
    run(w, R.SHUNT.LIFE + 0.5);
    check('a well-timed drift shakes the shot off (no damage)', P(w, 2).hp === R.HEALTH.MAX && ev(w, 'block', (e) => e.src === 2).length === 1);
    check('… and scores a successful block for the driver', scored(w, 2, 'block').length === 1);
    check('a shot that lost its target self-destructs', w.shots.length === 0);
  }
  {
    const w = world(2);
    put(w, 1, D0 + 200, 0, 40);
    put(w, 2, D0 + 100, 0, 40);
    arm(w, 1, 'shunt');
    w.use(1, 0, -1);
    const s = w.shots[0];
    check(
      'backward: a rocket leaves from the rear against the traffic, locked on the rival behind',
      !!s && s.kind === 'shunt' && s.dir === -1 && s.target === 2 && Math.cos(s.heading - P(w, 1).car.heading) < -0.8 && tr.ahead(s.d, P(w, 1).car.d) > 2,
      s ? `target ${s.target}, ${s.speed.toFixed(0)} m/s` : 'no rocket',
    );
    run(w, 6, () => ev(w, 'hit').length > 0);
    const h = ev(w, 'hit')[0];
    check('… it chases the car behind and hits it (launched, like a forward hit)', h?.dst === 2 && h.ability === 'shunt' && h.fx?.k === 'launch', h ? `after ${h.t.toFixed(2)} s` : 'no hit');
    check('the backward rocket does its damage and scores a rocket hit (150)', near(P(w, 2).hp, R.HEALTH.MAX - R.SHUNT.BACK_DAMAGE, 0.01) && scored(w, 1, 'shunt')[0]?.score === SCORE.shunt.points);
    check('… and never hurts its shooter', P(w, 1).hp === R.HEALTH.MAX);
  }
  {
    const w = world(2);
    put(w, 1, D0 + 200, 0, 40);
    put(w, 2, D0 + 260, 0, 40);
    arm(w, 1, 'shunt');
    w.use(1, 0, -1);
    run(w, R.SHUNT.LIFE + 0.5);
    check(
      'with nobody behind, the rocket flies back along the road and self-destructs, hurting nobody',
      w.shots.length === 0 && ev(w, 'miss').length === 1 && P(w, 1).hp === R.HEALTH.MAX && P(w, 2).hp === R.HEALTH.MAX,
    );
  }
}

// ------------------------------------------------------------------------------------------ bolt

function testBolt() {
  console.log('\n[7] Bolt: three bullets, one per press, forward or backward');
  /** presses the button for every bullet that is left, as soon as the next one is ready */
  const empty = (w: CombatWorld, id: number, dir: 1 | -1) => {
    for (let i = 0; i < 3; i++) {
      w.use(id, 0, dir);
      run(w, R.ABILITIES.bolt.cooldown + 0.02);
    }
  };
  {
    const w = world(1);
    put(w, 1, D0 + 50, 0, 0);
    const a = P(w, 1);
    arm(w, 1, 'bolt');
    const left: number[] = [a.slots[0]!.charges];
    const shots: number[] = [];
    for (let i = 0; i < 3; i++) {
      w.use(1, 0, 1);
      shots.push(ev(w, 'launch').length);
      left.push(a.slots[0]?.charges ?? 0);
      run(w, R.ABILITIES.bolt.cooldown + 0.02);
    }
    check('one press fires one bullet: 3, 2, 1, then the slot is empty', shots.join() === '1,2,3' && left.join() === '3,2,1,0' && a.slots[0] === null, `shots ${shots.join()}, left ${left.join()}`);
    run(w, 1);
    check('nothing more is fired without a press', ev(w, 'launch').length === 3);
  }
  {
    const w = world(2);
    put(w, 1, D0 + 50, 0, 30);
    put(w, 2, D0 + 75, 0, 30);
    arm(w, 1, 'bolt');
    empty(w, 1, 1);
    run(w, 1.5);
    const hits = ev(w, 'hit', (e) => e.dst === 2 && e.ability === 'bolt');
    check('forward: all three bullets hit the car ahead', hits.length === 3 && near(P(w, 2).hp, R.HEALTH.MAX - 3 * R.BOLT.DAMAGE, 0.01), `${hits.length} hits, ${P(w, 2).hp} HP`);
    const pts = scored(w, 1, 'bolt').map((e) => e.score);
    check('every bullet of one pickup scores, the combo rising', pts.join() === [75, 90, 113].join(), pts.join());
    check('three of three: a precision bonus', scored(w, 1, 'precision').length === 1);
    check('bolt hits jolt the car (no launch)', hits.every((e) => e.fx?.k === 'jolt' && e.kind === 'projectile'));
  }
  {
    const w = world(2);
    put(w, 1, D0 + 100, 0, 30);
    put(w, 2, D0 + 80, 0, 30);
    arm(w, 1, 'bolt');
    empty(w, 1, -1);
    run(w, 1.5);
    check('backward: the bullets hit the car behind', ev(w, 'hit', (e) => e.dst === 2 && e.ability === 'bolt').length >= 2);
  }
  {
    const w = world(2);
    put(w, 1, D0 + 60, 0, 0);
    put(w, 2, D0 + 160, 0, 0);
    arm(w, 1, 'shunt');
    arm(w, 2, 'bolt');
    w.use(1, 0, 1);
    run(w, 0.3);
    empty(w, 2, -1);
    run(w, 2);
    check('a backward bolt shoots down an incoming shunt', ev(w, 'intercept', (e) => e.src === 2).length === 1 && P(w, 2).hp === R.HEALTH.MAX);
    check('… and scores an interception (75)', scored(w, 2, 'intercept')[0]?.score === SCORE.intercept.points);
  }
}

// ------------------------------------------------------------------------------------------ barge

function testBarge() {
  console.log('\n[8] Barge: shockwave around the car or into the cone behind');
  {
    const w = world(4);
    put(w, 1, D0 + 100, 0);
    put(w, 2, D0 + 108, 0);
    put(w, 3, D0 + 130, 0);
    put(w, 4, D0 + 112, 6);
    arm(w, 1, 'barge');
    arm(w, 4, 'mine');
    w.use(4, 0, -1);
    w.use(1, 0, 1);
    check('the wave comes after a short delay', ev(w, 'barge').length === 0);
    run(w, R.BARGE.DELAY + 0.05);
    const h2 = ev(w, 'hit', (e) => e.dst === 2)[0];
    check('forward: cars inside the radius are hit and pushed away', !!h2 && h2.fx?.k === 'push' && !!ev(w, 'hit', (e) => e.dst === 4)[0]);
    const c1 = P(w, 1).car;
    const c2 = P(w, 2).car;
    const fx = h2?.fx as { ix: number; iz: number } | undefined;
    check('the push points away from the attacker', !!fx && fx.ix * (c2.x - c1.x) + fx.iz * (c2.z - c1.z) > 0);
    check('the wave takes health', near(P(w, 2).hp, R.HEALTH.MAX - R.BARGE.DAMAGE, 0.01) && near(P(w, 4).hp, R.HEALTH.MAX - R.BARGE.DAMAGE, 0.01), `${P(w, 2).hp} HP`);
    check('… and makes the cars sway for a moment', (h2?.fx as { sway?: number } | undefined)?.sway === R.BARGE.SWAY && R.BARGE.SWAY > 1);
    check('a car outside the radius is untouched', P(w, 3).hp === R.HEALTH.MAX);
    check('the wave clears enemy mines inside it', w.mines.length === 0 && ev(w, 'intercept', (e) => e.src === 1 && e.ability === 'mine').length === 1);
  }
  {
    const w = world(3);
    put(w, 1, D0 + 100, 0);
    put(w, 2, D0 + 88, 0);
    put(w, 3, D0 + 108, 0);
    arm(w, 1, 'barge');
    w.use(1, 0, -1);
    run(w, 0.3);
    check('backward: the car behind is pushed, the car ahead is not', P(w, 2).hp < R.HEALTH.MAX && P(w, 3).hp === R.HEALTH.MAX);
  }
  {
    const w = world(3, {}, [{ id: 1, mass: 1 }, { id: 2, mass: 1 }, { id: 3, mass: 2 }]);
    put(w, 1, D0 + 100, 0);
    put(w, 2, D0 + 108, -4);
    put(w, 3, D0 + 108, 4);
    arm(w, 1, 'barge');
    w.use(1, 0, 1);
    run(w, 0.3);
    const push = (id: number) => {
      const f = ev(w, 'hit', (e) => e.dst === id)[0]?.fx as { ix: number; iz: number } | undefined;
      return f ? Math.hypot(f.ix, f.iz) : 0;
    };
    check('a heavier car is pushed less', push(3) > 0 && push(3) < push(2) * 0.8, `${push(2).toFixed(1)} vs ${push(3).toFixed(1)} m/s`);
  }
}

// ------------------------------------------------------------------------------------------ mine

function testMine() {
  console.log('\n[9] Mine: dropped behind or lobbed ahead');
  {
    const w = world(2);
    put(w, 1, D0 + 100, 0, 25);
    put(w, 2, D0 + 60, 0, 25);
    arm(w, 1, 'mine');
    w.use(1, 0, -1);
    const m = w.mines[0];
    check('backward: a mine is dropped behind the car', !!m && near(tr.ahead(m.d, P(w, 1).car.d), R.MINE.BEHIND, 1));
    run(w, 3, () => ev(w, 'mineHit').length > 0);
    const h = ev(w, 'hit', (e) => e.dst === 2)[0];
    check('a rival driving over it is blown up', !!h && near(P(w, 2).hp, R.HEALTH.MAX - R.MINE.DAMAGE, 0.01) && h.fx?.k === 'launch');
    check('the mine owner scores (150)', scored(w, 1, 'mine')[0]?.score === SCORE.mine.points);
  }
  {
    const w = world(2);
    put(w, 1, D0 + 100, 0);
    arm(w, 1, 'mine');
    w.use(1, 0, -1);
    run(w, R.MINE.ARM - 0.1);
    put(w, 1, w.mines[0].d, w.mines[0].lat);
    run(w, 0.05);
    check('a mine is harmless until it is armed', P(w, 1).hp === R.HEALTH.MAX && w.mines.length === 1);
    run(w, 0.2);
    check('driving into your own mine hurts but never scores', P(w, 1).hp < R.HEALTH.MAX && scored(w, 1, 'mine').length === 0);
  }
  {
    const w = world(1);
    put(w, 1, D0 + 100, 0);
    arm(w, 1, 'mine');
    w.use(1, 0, 1);
    const m = w.mines[0];
    check('forward: the mine is lobbed onto the road ahead', !!m && near(tr.ahead(P(w, 1).car.d, m.d), R.MINE.AHEAD, 2) && near(m.landAt - w.time, R.MINE.FLIGHT, 0.01));
  }
  {
    const w = world(1, {}, [{ id: 1, mass: 1, perks: ['mine.ammo'] }]);
    put(w, 1, D0 + 100, 0);
    for (let i = 0; i < 7; i++) {
      w.give(P(w, 1), 'mine', 1);
      w.use(1, slotOf(w, 1, 'mine'), -1);
      run(w, 0.6);
    }
    check('a player has a limited number of mines out (perk: +2); the oldest goes first', w.mines.length === R.MINE.PER_PLAYER + 2);
  }
}

// ------------------------------------------------------------------------------------------ shock

function testShock() {
  console.log('\n[10] Shock: fields ahead of the leader, or behind');
  {
    const w = world(4);
    put(w, 1, D0 + 50, 0, 0, { place: 4 });
    put(w, 2, D0 + 100, 0, 0, { place: 1 });
    put(w, 3, D0 + 80, 0, 0, { place: 2 });
    put(w, 4, D0 + 100 + R.SHOCK.AHEAD[0], -2.5, 0, { place: 3 });
    arm(w, 1, 'shock');
    w.use(1, 0, 1);
    const f = w.fields;
    check('forward: fields appear on the road ahead of the race leader', f.length === R.SHOCK.AHEAD.length && ev(w, 'shockField')[0]?.dst === 2 && near(tr.ahead(P(w, 2).car.d, f[0].d), R.SHOCK.AHEAD[0], 1));
    run(w, R.SHOCK.WARN - 0.1);
    check('a field gives a warning before it is live', ev(w, 'shockHit').length === 0);
    run(w, 0.2);
    check('a live field shocks a car inside it', ev(w, 'shockHit', (e) => e.dst === 4).length === 1 && P(w, 4).shockT > 0);
    P(w, 2).car.speed = 30;
    run(w, 5);
    const hits = ev(w, 'shockHit', (e) => e.dst === 2);
    check('the leader driving through is shocked: slowed and damaged', hits.length >= 1 && P(w, 2).hp < R.HEALTH.MAX && ev(w, 'hit', (e) => e.dst === 2)[0]?.fx?.k === 'shock');
  }
  {
    const w = world(2);
    put(w, 1, D0 + 150, 0);
    put(w, 2, D0 + 60, 0, 30);
    arm(w, 1, 'shock');
    w.use(1, 0, -1);
    check('backward: fields appear behind the car', w.fields.length === R.SHOCK.BEHIND.length && w.fields.every((f) => tr.ahead(f.d, P(w, 1).car.d) < 50));
    run(w, 3);
    check('the car behind runs into them', ev(w, 'shockHit', (e) => e.dst === 2).length >= 1);
  }
  {
    const w = world(1);
    arm(w, 1, 'shock');
    check('with no rival racing, forward shock is refused and the charge kept', !w.use(1, 0, 1) && P(w, 1).slots[0]?.charges === 1 && ev(w, 'deny', (e) => e.why === 'nobody').length === 1);
  }
}

// ------------------------------------------------------------------------------------------ nitro, shield, repair

function testSupport() {
  console.log('\n[11] Nitro, shield, repair');
  {
    const w = world(1);
    arm(w, 1, 'nitro', 2);
    w.use(1, 0, 1);
    const e = ev(w, 'nitro')[0];
    check('forward nitro: a timed boost for the own car', e?.dst === 1 && e.fx?.k === 'boost' && near((e.fx as { t: number }).t, R.NITRO.BOOST, 1e-6));
    run(w, 0.5);
    w.use(1, 0, -1);
    // (builds before 2.3 had an air brake there)
    const [ahead, back] = ev(w, 'nitro');
    const f0 = ahead?.fx as { k: string; t: number; pull: number } | undefined;
    const fx = back?.fx as { k: string; t: number; pull: number } | undefined;
    check(
      'backward nitro: a burst forward, half as long as the boost and harder, never a brake',
      back?.dir === -1 && fx?.k === 'boost' && !!f0 && near(fx.t, f0.t / 2, 1e-6) && fx.pull > f0.pull * 1.4 && near(P(w, 1).boostT, fx.t, 1e-6) && P(w, 1).brakeT === 0 && ev(w, 'brake').length === 0,
    );
  }
  {
    const w = world(2);
    put(w, 1, D0 + 40, 0);
    put(w, 2, D0 + 110, 0);
    arm(w, 1, 'shunt');
    arm(w, 1, 'shunt');
    arm(w, 2, 'shield');
    w.use(2, 0, 1);
    w.use(1, 0, 1);
    run(w, 2.5, () => ev(w, 'block', (e) => e.src === 2).length > 0);
    const b = P(w, 2);
    check('the shield absorbs a hit completely', b.hp === R.HEALTH.MAX && near(b.shield, R.SHIELD.CAPACITY - R.SHUNT.DAMAGE, 0.01));
    check('the defender scores the defensive activation and the block', scored(w, 2, 'shieldUse').length === 1 && scored(w, 2, 'block').length === 1 && scored(w, 1, 'shunt').length === 0);
    run(w, 0.5);
    w.use(1, 1, 1);
    run(w, 2.5, () => ev(w, 'hit', (e) => e.dst === 2).length > 0);
    check('a bigger hit breaks the shield; the rest gets through', !!ev(w, 'shieldBreak')[0] && near(b.hp, R.HEALTH.MAX - (2 * R.SHUNT.DAMAGE - R.SHIELD.CAPACITY), 0.01) && b.shield === 0);
    check('breaking a shield scores (50)', scored(w, 1, 'shieldBreak')[0]?.score === SCORE.shieldBreak.points);
  }
  {
    const w = world(3);
    put(w, 1, D0 + 40, 0);
    put(w, 2, D0 + 110, 0);
    put(w, 3, D0 + 135, 0);
    arm(w, 1, 'shunt');
    arm(w, 2, 'shield');
    arm(w, 3, 'bolt');
    w.use(2, 0, -1);
    w.use(1, 0, 1);
    run(w, 2.5, () => ev(w, 'block', (e) => e.src === 2).length > 0);
    check('backward shield: blocks an attack from behind', P(w, 2).hp === R.HEALTH.MAX && ev(w, 'block', (e) => e.src === 2).length === 1);
    w.use(3, 0, -1);
    run(w, 1);
    check('… but not one from the front', P(w, 2).hp < R.HEALTH.MAX);
  }
  {
    const w = world(1);
    const a = P(w, 1);
    a.hp = 40;
    a.shockT = 1;
    arm(w, 1, 'repair', 2);
    w.use(1, 0, 1);
    check('repair restores health (a plain repair leaves the shock)', a.hp === 40 + R.REPAIR.AMOUNT && a.shockT > 0 && scored(w, 1, 'repair').length === 1);
    run(w, R.ABILITIES.repair.cooldown + 0.1);
    a.hp = R.HEALTH.MAX;
    w.use(1, 0, 1);
    check('repairing a healthy car scores nothing', scored(w, 1, 'repair').length === 1 && a.hp === R.HEALTH.MAX);
    run(w, R.ABILITIES.repair.cooldown + 0.1);
    a.hp = 20;
    arm(w, 1, 'repair');
    w.use(1, slotOf(w, 1, 'repair'), 1);
    check('repairing out of the critical state is a recovery (skill score)', scored(w, 1, 'recovery').length === 1);
  }
  {
    const w = world(1, {}, [{ id: 1, mass: 1, perks: ['repair.cleanse'] }]);
    const a = P(w, 1);
    a.hp = 40;
    a.shockT = 1;
    arm(w, 1, 'repair');
    w.use(1, 0, 1);
    check('the cleanse perk: repair also clears the shock, for a little less health', a.shockT === 0 && Math.abs(a.hp - (40 + R.REPAIR.AMOUNT * 0.9)) < 1e-6);
  }
  {
    const w = world(1, {}, [{ id: 1, mass: 1, perks: ['shield.capacity'] }]);
    arm(w, 1, 'shield');
    w.use(1, 0, 1);
    check('perk: a bigger shield that lasts less', near(P(w, 1).shield, R.SHIELD.CAPACITY * 1.35, 0.01) && near(P(w, 1).shieldT, R.SHIELD.DURATION * 0.8, 0.01));
  }
}

// ------------------------------------------------------------------------------------------ health

function testHealth() {
  console.log('\n[12] Health, damage, disabling and recovery');
  {
    const w = world(2);
    put(w, 1, D0 + 20, 0);
    put(w, 2, D0 + 90, 0);
    P(w, 2).hp = 30;
    arm(w, 1, 'shunt');
    arm(w, 2, 'repair');
    w.use(1, 0, 1);
    run(w, 3, () => ev(w, 'disable').length > 0);
    const b = P(w, 2);
    check('at 0 HP the car is disabled for a moment', b.hp === 0 && b.disabledT > 0 && ev(w, 'disable')[0]?.fx?.k === 'disable');
    check('disabling a rival scores (100)', scored(w, 1, 'disable')[0]?.score !== undefined);
    check('a disabled car cannot use abilities', !w.use(2, 0, 1));
    check('a disabled car cannot be targeted', w.findTarget(P(w, 1), { dir: 1, range: 300 }) === null);
    run(w, R.HEALTH.DISABLED_TIME + 0.1);
    check('it recovers in place with part of its health', b.hp === R.HEALTH.RECOVER_HP && b.disabledT === 0 && !!ev(w, 'recover')[0]);
    check('… and is briefly protected', w.damage(b, 20, 'projectile', P(w, 1), 'bolt', undefined, 0, -1) === 'immune' && b.hp === R.HEALTH.RECOVER_HP);
    check('no car is ever destroyed for good: it is back in the race', w.findTarget(P(w, 1), { dir: 1, range: 300 })?.id === 2);
  }
  {
    const w = world(2, {}, [{ id: 1, mass: 1 }, { id: 2, mass: 2 }]);
    put(w, 1, D0 + 100, 0, 30);
    put(w, 2, D0 + 103, 0, 10);
    const a = P(w, 1);
    const b = P(w, 2);
    const base = Math.min(R.DAMAGE.COLLISION_MAX, (20 - R.DAMAGE.COLLISION_MIN) * R.DAMAGE.COLLISION_PER_MS);
    check('a hard car-to-car hit damages both cars', w.collide(1, 2, 20) && a.hp < R.HEALTH.MAX && b.hp < R.HEALTH.MAX);
    check('the lighter car takes more of it', near(R.HEALTH.MAX - a.hp, (base * 4) / 3, 0.05) && near(R.HEALTH.MAX - b.hp, (base * 2) / 3, 0.05));
    const hp = a.hp;
    check('both drivers reporting the same contact count once', !w.collide(2, 1, 20) && a.hp === hp);
    run(w, R.DAMAGE.COLLISION_COOLDOWN + 0.05);
    check('the same pair can be hurt again a moment later', w.collide(1, 2, 20) && a.hp < hp);
    check('a light touch does no damage', !w.collide(1, 2, R.DAMAGE.COLLISION_MIN - 1));
    check('nonsense contact reports are ignored', !w.collide(1, 1, 30) && !w.collide(1, 9, 30) && !w.collide(1, 2, Number.NaN));
  }
  {
    const w = world(1);
    const a = P(w, 1);
    w.reportImpact(1, 'wall', 30);
    const wall = R.HEALTH.MAX - a.hp;
    w.reportImpact(1, 'wall', 8);
    const after = a.hp;
    w.reportImpact(1, 'fall', 0);
    check('a hard wall hit does environmental damage', near(wall, Math.min(R.DAMAGE.WALL_MAX, (30 - R.DAMAGE.WALL_MIN) * R.DAMAGE.WALL_PER_MS), 0.01) && ev(w, 'hit')[0]?.kind === 'environment');
    check('scraping a wall does none', after === R.HEALTH.MAX - wall);
    check('falling off the track costs health', near(after - a.hp, R.DAMAGE.FALL, 0.01));
    w.reportImpact(1, 'wall', Number.NaN);
    check('nonsense impact reports are ignored', near(after - a.hp, R.DAMAGE.FALL, 0.01));
  }
}

// ------------------------------------------------------------------------------------------ scoring

function testScoring() {
  console.log('\n[13] Scoring, combos and anti-farming');
  {
    const w = world(7);
    const a = P(w, 1);
    const pts = [2, 3, 4, 5, 6, 7].map((v) => w.award(a, 'hit', v, 'bolt'));
    const want = [0, 1, 2, 3, 4, 4].map((i) => Math.round(SCORE.hit.points * COMBO.STEPS[i]));
    check('consecutive successful actions build the combo ×1.0 → ×2.0', pts.join() === want.join(), pts.join());
    check('the combo extra is skill score, the base goes to combat', a.score.combat === SCORE.hit.points * 6 && a.score.skill === want.reduce((s, v) => s + v, 0) - SCORE.hit.points * 6);
    check('hitting the same car again at once scores nothing (still does damage elsewhere)', w.award(a, 'hit', 2, 'bolt') === 0);
    run(w, COMBO.WINDOW + 0.1);
    // (the window is longer than the anti-farm delay, so this also shows the same car scores again)
    check('the combo ends after its window; the same car scores again after the anti-farm delay', ANTI_FARM.SAME_TARGET <= COMBO.WINDOW + 0.1 && w.award(a, 'hit', 2, 'bolt') === SCORE.hit.points);
    check('nobody scores by hitting themselves', w.award(a, 'hit', 1, 'bolt') === 0);
    const b = P(w, 2);
    let total = 0;
    for (let i = 0; i < 20; i++) total += w.award(b, 'lap', -1, null);
    check('no player can earn more than the cap in 10 seconds', total === ANTI_FARM.MAX_PER_10S, `${total}`);
    check('racing, combat and skill scores are kept apart', b.score.racing === total && b.score.combat === 0 && b.score.total === total);
  }
  {
    const w = world(2);
    put(w, 1, D0 + 100, 0, 30, { progress: 100 });
    put(w, 2, D0 + 110, 4, 20, { progress: 110 });
    run(w, 3);
    check('an overtake held for a moment scores (50)', scored(w, 1, 'overtake')[0]?.score === SCORE.overtake.points && ev(w, 'overtake')[0]?.dst === 2);
    P(w, 1).car.speed = 20;
    P(w, 2).car.speed = 34;
    run(w, 3);
    P(w, 1).car.speed = 36;
    P(w, 2).car.speed = 20;
    run(w, 4);
    check('swapping places back and forth does not farm overtakes', scored(w, 1, 'overtake').length === 1 && scored(w, 2, 'overtake').length === 1);
  }
  {
    const w = world(2);
    const L = tr.length;
    put(w, 1, D0 + 100, 0, 0, { progress: L - 1 });
    put(w, 2, D0 + 50, 0, 0, { progress: L - 1 });
    run(w, 0.1);
    P(w, 2).lapClean = false;
    P(w, 1).car.progress = L + 1;
    P(w, 2).car.progress = L + 1;
    run(w, 0.1);
    check('completing a lap scores (250), a clean one more (100)', scored(w, 1, 'lap').length === 1 && scored(w, 1, 'cleanLap').length === 1);
    check('a lap with damage or wall hits is not clean', scored(w, 2, 'lap').length === 1 && scored(w, 2, 'cleanLap').length === 0);
    P(w, 1).car.finished = true;
    P(w, 1).car.place = 1;
    run(w, 0.1);
    P(w, 2).car.finished = true;
    P(w, 2).car.place = 2;
    run(w, 0.1);
    check('finishing first scores 1000, second 600', scored(w, 1, 'finish1')[0]?.score === 1000 && scored(w, 2, 'finish2')[0]?.score === 600);
    check('a win without heavy damage is a clean win (skill)', scored(w, 1, 'cleanWin').length === 1);
    check('finish events are recorded once', ev(w, 'finish').length === 2);
  }
  {
    const w = world(3);
    put(w, 1, D0 + 100, 0);
    put(w, 2, D0 + 108, 0);
    arm(w, 1, 'barge');
    w.use(1, 0, 1);
    run(w, 1);
    const ids = w.history.map((e) => e.id);
    check('every event has a unique, increasing id and the match id', ids.every((v, i) => i === 0 || v > ids[i - 1]) && w.history.every((e) => e.match === 'test'));
    const d1 = w.drain();
    const d2 = w.drain();
    check('events are handed out once (drain) and kept in the history', d1.length === w.history.length && d2.length === 0);
    const r = w.ranking();
    check('race mode ranks by place', r.map((p) => p.id).join() === '1,2,3');
  }
}

// ------------------------------------------------------------------------------------------ perks, pickups, modes

function testPerksPickups() {
  console.log('\n[14] Perks, pickups and modes');
  check('three perks per ability', PERKS.length === 24 && new Set(PERKS.map((p) => p.ability)).size === 8);
  check('every perk has an upside and a cost', PERKS.every((p) => Object.keys(p.mods).length >= 2));
  const sel = cleanPerks(['shunt.lock', 'shunt.track', 'mine.ammo', 'bogus', 'repair.quick']);
  check('a perk selection: known perks, one per ability, at most the slot limit', sel.join() === 'shunt.lock,mine.ammo' && sel.length <= PERK_SLOTS);
  check('nonsense perk data is ignored', cleanPerks('x').length === 0 && cleanPerks([1, null]).length === 0);
  const m = perkMods(['shunt.lock', 'mine.ammo']);
  check('perk modifiers combine', m.shuntRange === 1.3 && m.minePerPlayer === 2 && m.boltSpread === 1 && m.shieldCapacity === 1);

  const w = world(1, {}, undefined, true);
  check('pickups stand on the track', w.pickups.length >= 6 && w.pickups.every((k) => tr.project(k.x, k.z).lat <= tr.halfWidth));
  const rows = new Map<number, AbilityId[]>();
  for (const k of w.pickups) rows.set(Math.round(k.d), [...(rows.get(Math.round(k.d)) ?? []), k.ability]);
  check('a pickup row never offers the same ability twice', [...rows.values()].every((r) => new Set(r).size === r.length));
  let rowsOk = true;
  let pairsOk = true;
  let shortcuts = 0;
  for (const id of RACE_MAP_IDS) {
    const t = trackFor(id);
    const spots = pickupSpots(t);
    for (const d of t.itemRows) {
      const row = spots.filter((p) => p.d === d);
      const gaps = row.slice(1).map((p, i) => Math.hypot(p.x - row[i].x, p.z - row[i].z));
      if (row.length !== R.PICKUPS.PER_ROW || Math.min(...gaps) < 5 || row.some((p) => Math.abs(p.lat) > t.halfWidth * 0.75)) rowsOk = false;
    }
    t.shortcuts.forEach((_sc, n) => {
      shortcuts++;
      const pair = spots.filter((p) => p.d === -(10 + n));
      if (pair.length !== R.PICKUPS.PER_SHORTCUT || pair.some((p) => !t.onShortcut(p.x, p.z, 0, false))) pairsOk = false;
    });
  }
  check(`every row across the road has ${R.PICKUPS.PER_ROW} blocks, at least 5 m apart, inside the road`, rowsOk);
  check(`every shortcut has ${R.PICKUPS.PER_SHORTCUT} blocks standing on it`, pairsOk && shortcuts > 0, `${shortcuts} shortcuts`);
  const k = w.pickups[0];
  put(w, 1, k.d, k.lat);
  w.tick(1 / 60);
  check('driving through a pickup fills a slot', P(w, 1).slots[0]?.ability === ev(w, 'pickup', (e) => e.src === 1)[0]?.ability && !k.active);
  put(w, 1, k.d + 200, 0);
  run(w, R.PICKUPS.RESPAWN + 0.1);
  check('a collected pickup comes back after a while', k.active);
  const again = new CombatWorld(tr, { match: 'x', mode: 'race', seed: 7, abilities: true, laps: 3 }, []);
  const fresh = new CombatWorld(tr, { match: 'y', mode: 'race', seed: 7, abilities: true, laps: 3 }, []);
  check('the same seed lays out the same pickups (every server agrees)', again.pickups.map((p) => p.ability).join() === fresh.pickups.map((p) => p.ability).join());

  const arena = new CombatWorld(trackFor('arena'), { match: 'a', mode: 'score', seed: 3, abilities: true, laps: 0 }, [{ id: 1, mass: 1 }]);
  check('the arena has pickups too', arena.pickups.length > 0);

  const team = world(3, { mode: 'team' }, [{ id: 1, mass: 1, team: 1 }, { id: 2, mass: 1, team: 1 }, { id: 3, mass: 1, team: 2 }]);
  put(team, 1, D0 + 100, 0);
  put(team, 2, D0 + 108, -3);
  put(team, 3, D0 + 108, 3);
  arm(team, 1, 'barge');
  team.use(1, 0, 1);
  run(team, 0.3);
  check('team mode: no friendly fire', P(team, 2).hp === R.HEALTH.MAX && P(team, 3).hp < R.HEALTH.MAX);
  check('team mode is not offered in the menus yet', !MODE_RULES.team.offered && MODE_RULES.race.offered && MODE_RULES.combat.offered && MODE_RULES.score.offered);

  const sc = world(2, { mode: 'combat' });
  P(sc, 2).score.total = 5;
  check('combat race ranks by score', sc.ranking()[0].id === 2);

  // ---- the combat modes: a hit is 1 point, a kill 3, nothing else counts
  for (const mode of ['combat', 'score'] as const) {
    const name = mode === 'combat' ? 'combat race' : 'score attack';
    const x = world(3, { mode });
    put(x, 1, D0 + 20, 0, 0);
    put(x, 2, D0 + 90, 0, 0);
    put(x, 3, D0 + 400, 0, 0);
    const a = P(x, 1);
    arm(x, 1, 'shunt');
    x.use(1, 0, 1);
    run(x, 3, () => ev(x, 'hit').length > 0);
    check(`${name}: hitting a rival gives 1 point`, HIT_POINTS.HIT === 1 && a.score.total === 1 && scored(x, 1, 'shunt')[0]?.score === 1, `${a.score.total}`);
    P(x, 2).hp = 10;
    run(x, R.ABILITIES.shunt.cooldown);
    arm(x, 1, 'shunt');
    x.use(1, 0, 1);
    run(x, 3, () => ev(x, 'disable').length > 0);
    check(`${name}: destroying one gives 3 points (the last hit included)`, HIT_POINTS.KILL === 3 && a.score.total === 4, `${a.score.total}`);
    const others = (['lap', 'overtake', 'block', 'intercept', 'finish1', 'repair', 'shieldUse', 'precision', 'cleanLap'] as const).map((k) => x.award(a, k, -1, null));
    check(`${name}: laps, overtakes, blocks and places give nothing, there is no combo`, others.every((v) => v === 0) && a.score.total === 4 && x.award(a, 'bolt', 2, 'bolt') === 1 && x.award(a, 'bolt', 2, 'bolt') === 1);
  }
  {
    const x = world(2, { mode: 'combat' });
    put(x, 1, D0 + 20, 0, 0);
    put(x, 2, D0 + 90, 0, 0);
    arm(x, 1, 'shunt');
    arm(x, 2, 'shield');
    x.use(2, 0, 1);
    x.use(1, 0, 1);
    run(x, 3, () => ev(x, 'block').length > 0);
    check('a hit the shield absorbs gives no point', ev(x, 'block').length === 1 && P(x, 1).score.total === 0 && P(x, 2).score.total === 0);
  }

  // the same match played twice gives the same result (no hidden randomness)
  const play = () => {
    const x = world(3);
    put(x, 1, D0 + 40, 0, 30);
    put(x, 2, D0 + 90, 0, 30);
    put(x, 3, D0 + 140, 2, 30);
    arm(x, 1, 'bolt');
    arm(x, 2, 'shunt');
    arm(x, 3, 'mine');
    x.use(1, 0, 1);
    x.use(2, 0, 1);
    x.use(3, 0, -1);
    run(x, 4);
    return JSON.stringify(x.history);
  };
  check('a match replays identically', play() === play());
}

// ------------------------------------------------------------------------------------------ network copy, bots

function testMirror() {
  console.log('\n[15] What the players see: snapshot copy and events');
  const w = world(3, {}, undefined, true);
  put(w, 1, D0 + 40, 0, 30);
  put(w, 2, D0 + 140, 0, 30);
  put(w, 3, D0 + 90, 4, 30);
  arm(w, 1, 'shunt');
  arm(w, 1, 'bolt');
  arm(w, 2, 'mine');
  arm(w, 3, 'shield');
  w.use(1, 0, 1);
  w.use(2, 0, -1);
  w.use(3, 0, 1);
  run(w, 0.3);
  const m = new CombatMirror(tr, [1, 2, 3], true);
  // through JSON, like on the wire
  m.apply(JSON.parse(JSON.stringify(snapOf(w))));
  m.push(JSON.parse(JSON.stringify(packEvents(w.history))));
  const same = (a: number, b: number, eps = 0.02) => Math.abs(a - b) < eps;
  const pw = P(w, 3);
  const pm = m.players.get(3)!;
  // times travel as absolute world times to 1/20 s
  check('players arrive intact (health, shield, slots, cooldowns, score)', same(pm.hp, pw.hp) && same(pm.shield, pw.shield) && pm.shieldRear === pw.shieldRear && same(pm.readyAt.shield, pw.readyAt.shield, 0.03) && same(pm.shieldT, pw.shieldT, 0.03) && pm.score.total === pw.score.total);
  check('inventories arrive intact', [1, 2, 3].every((id) => JSON.stringify(m.players.get(id)!.slots) === JSON.stringify(P(w, id).slots)));
  check('projectiles, mines, pickups arrive intact', m.shots.length === w.shots.length && same(m.shots[0].x, w.shots[0].x) && m.mines.length === 1 && m.pickups.length === w.pickups.length && m.pickups.every((k, i) => k.active === w.pickups[i].active && (!k.active || k.ability === w.pickups[i].ability) && same(k.x, w.pickups[i].x)));
  check('the countdown of a rocket arrives intact and keeps running', same(m.shots[0].life, w.shots[0].life) && w.shots[0].life > 8 && w.shots[0].life < 9, `${m.shots[0].life} s`);
  check('every event is handed to the game once', m.drain().length === w.history.length && m.drain().length === 0);
  m.push(JSON.parse(JSON.stringify(packEvents(w.history))));
  check('events seen before are dropped', m.drain().length === 0);
  const x0 = m.shots[0].x;
  const z0 = m.shots[0].z;
  m.advance(0.05);
  check('between snapshots projectiles keep flying', Math.hypot(m.shots[0].x - x0, m.shots[0].z - z0) > 2);
  const before = m.time;
  m.apply({ ...JSON.parse(JSON.stringify(snapOf(w))), t: before - 5 });
  check('a late snapshot never takes time back', m.time >= before);
  const bytes = JSON.stringify({ t: 'cs', s: snapOf(w) }).length;
  check('a full snapshot is small', bytes < 3000, `${bytes} bytes for 3 players`);

  // the host sends only what changed, and everything once a second
  {
    const w2 = world(3, {}, undefined, true);
    put(w2, 1, D0 + 40, 0, 30);
    // close ahead: on this bend a straight bolt drifts ~3 m sideways over 30 m
    put(w2, 2, D0 + 55, 0, 30);
    put(w2, 3, D0 + 160, 3, 30);
    const tx = new SnapSender();
    const m2 = new CombatMirror(tr, [1, 2, 3], true);
    const wire = (x: CombatSnap) => JSON.parse(JSON.stringify(x)) as CombatSnap;
    let now = 1000;
    const first = tx.next(w2, now);
    check('the first snapshot is complete', first.full === 1 && first.p?.length === 3 && Array.isArray(first.k));
    m2.apply(wire(first));
    run(w2, 0.1);
    now += 100;
    const quiet = tx.next(w2, now);
    const quietBytes = JSON.stringify({ t: 'cs', s: quiet }).length;
    check('nothing happened: the snapshot is only the clock', !quiet.p && !quiet.k && !quiet.full && quietBytes < 40, `${quietBytes} bytes`);
    arm(w2, 1, 'bolt');
    w2.use(1, 0, 1);
    run(w2, 0.6, () => P(w2, 2).hp < 100);
    m2.push(packEvents(w2.drain()));
    now += 100;
    const hit = tx.next(w2, now);
    m2.apply(wire(hit));
    const ids = (hit.p ?? []).map((r) => r[0]).sort();
    check('after a hit only the rows that changed travel', P(w2, 2).hp < 100 && ids.includes(1) && ids.includes(2) && !ids.includes(3), `rows ${ids.join(',')}`);
    check('the copy built from partial snapshots matches the host', [1, 2, 3].every((id) => same(m2.players.get(id)!.hp, P(w2, id).hp) && m2.players.get(id)!.score.total === P(w2, id).score.total));
    now += SnapSender.FULL_MS;
    const again = tx.next(w2, now);
    check('once a second everything is sent again', again.full === 1 && again.p?.length === 3 && Array.isArray(again.k));
    tx.forceFull();
    check('a player who comes back gets everything at once', tx.next(w2, now + 1).full === 1);
  }
}

function testBots() {
  console.log('\n[16] Bots use their abilities sensibly');
  const sit: AiSituation = { bend: 0.002, busy: false, aggression: 0.5, held: 1 };
  {
    const w = world(2);
    put(w, 1, D0 + 40, 0, 30);
    put(w, 2, D0 + 140, 0, 30);
    arm(w, 1, 'shunt');
    arm(w, 2, 'shield');
    check('a bot fires its shunt at a car ahead', JSON.stringify(aiChoose(w, P(w, 1), sit)) === JSON.stringify({ slot: 0, dir: 1 }));
    w.use(1, 0, 1);
    const c2 = P(w, 2).car;
    run(w, 0.05);
    check('a bot keeps its shield while the shot is still far away', !!w.shots[0] && aiChoose(w, P(w, 2), sit) === null);
    run(w, 4, () => !!w.shots[0] && Math.hypot(w.shots[0].x - c2.x, w.shots[0].z - c2.z) < 40);
    check('a bot with a shunt on its tail raises the shield', !!w.shots[0] && aiChoose(w, P(w, 2), sit)?.slot === 0);
  }
  {
    const w = world(2);
    put(w, 1, D0 + 140, 0, 30);
    put(w, 2, D0 + 100, 0, 30);
    arm(w, 1, 'mine');
    check('a bot drops a mine for the car behind', JSON.stringify(aiChoose(w, P(w, 1), sit)) === JSON.stringify({ slot: 0, dir: -1 }));
  }
  {
    const w = world(1);
    arm(w, 1, 'repair');
    check('a healthy bot keeps its repair', aiChoose(w, P(w, 1), sit) === null);
    P(w, 1).hp = 30;
    check('a damaged bot repairs', aiChoose(w, P(w, 1), sit)?.slot === 0);
  }
  {
    const w = world(1);
    arm(w, 1, 'nitro', 2);
    check('a bot uses nitro on a straight', aiChoose(w, P(w, 1), sit)?.dir === 1);
    check('… but not into a bend', aiChoose(w, P(w, 1), { ...sit, bend: 0.03 }) === null);
    check('a bot with nothing does nothing', aiChoose(world(1), P(world(1), 1), sit) === null);
  }
}

export function testCombat() {
  testInventory();
  testShunt();
  testBolt();
  testBarge();
  testMine();
  testShock();
  testSupport();
  testHealth();
  testScoring();
  testPerksPickups();
  testMirror();
  testBots();
}
