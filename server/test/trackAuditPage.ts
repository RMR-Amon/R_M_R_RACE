/**
 * Track audit page (served by Vite for server/test/trackAudit.ts). `window.audit(...)` runs one
 * single-player race with every car driven by the AI (the player too), stepping the real game
 * physics as fast as the CPU allows instead of in real time, and reports everything that looks
 * like a bug: cars stuck or teleported, hard wall hits, cars outside the walls, shortcuts a bot
 * aimed for but could not get onto, jumps in race progress, NaN, cars that never finish.
 */
import { CARS } from '../../src/data/cars';
import { DEFAULT_LOOK } from '../../src/data/cosmetics';
import { getMap } from '../../src/data/maps';
import { Game } from '../../src/game/engine';
import { makeRng } from '../../src/game/rng';
import { CURB_W, SC_CURB, SC_HALF, SC_NOSE } from '../../src/game/track';
import type { SeasonId } from '../../src/data/seasons';
import type { RaceConfig } from '../../src/game/types';

export interface AuditOpts {
  season?: SeasonId;
  mapId: string;
  seed: number;
  opponents: number;
  laps: number;
  items: boolean;
  /** chance that a bot takes a shortcut (null = the difficulty's own) */
  shortcut: number | null;
  difficulty: RaceConfig['difficulty'];
  /** battle arena: seconds to drive */
  battle?: number;
}

export interface Event {
  kind: string;
  car: number;
  d: number;
  lat: number;
  sc: number;
  t: number;
  info?: string;
}

export interface AuditResult {
  mapId: string;
  seed: number;
  length: number;
  cars: number;
  simSeconds: number;
  wallMs: number;
  /** laps completed by all cars together */
  carLaps: number;
  unfinished: number;
  shortcuts: { planned: number; taken: number; missed: number; completed: number; abandoned: number };
  events: Event[];
}

/** the audit reads the engine's private state (track, racers, wall hits), so it sees the game untyped */
type AnyGame = Record<string, any>;

(window as any).audit = (o: AuditOpts): AuditResult => {
  const map = getMap(o.mapId);
  const host = document.createElement('div');
  host.style.cssText = 'width:160px;height:90px;position:fixed;left:0;top:0';
  document.body.appendChild(host);
  const rng = makeRng(o.seed);
  const cfg: RaceConfig = {
    mapId: o.mapId,
    theme: map.theme,
    season: o.season,
    mode: o.battle ? { kind: 'battle', duration: o.battle } : { kind: 'race', laps: o.laps },
    carId: CARS[rng.int(0, CARS.length - 1)].id,
    difficulty: o.difficulty,
    opponents: o.opponents,
    items: o.items,
    driver: DEFAULT_LOOK,
    intro: false,
    quality: 'low',
  };
  const g = new Game(host, null, cfg, { onHud() {}, onFinish() {}, onPauseRequest() {} }, null, false) as unknown as AnyGame;
  cancelAnimationFrame(g.raf);
  g.autopilot = true;
  g.rng = makeRng(o.seed * 7919 + 1);
  if (o.shortcut !== null) g.diff = { ...g.diff, shortcut: o.shortcut };
  const tr = g.track;
  const racers: any[] = g.racers;
  const events: Event[] = [];
  let simT = 0;
  const ev = (kind: string, r: any, info?: string) => {
    if (events.length < 4000) events.push({ kind, car: r.id, d: Math.round(r.lastD), lat: +r.lat.toFixed(1), sc: r.sc, t: +simT.toFixed(1), info });
  };

  // ---- hooks on the real game code
  const wallHit = g.wallHit.bind(g);
  g.wallHit = (r: any, nx: number, nz: number, over: number, h: number) => {
    const vn = r.vx * nx + r.vz * nz;
    if (vn > 9 && !r.airborne)
      ev('hardWall', r, `${vn.toFixed(0)} m/s at ${Math.hypot(r.vx, r.vz).toFixed(0)}/${r.params.maxSpeed.toFixed(0)}${r.boostT > 0 ? ' boost' : ''}${r.rubber > 1.01 ? ' rubber' : ''}${r.swayT > 0 ? ' sway' : r.wobbleT > 0 ? ' wobble' : r.spinT > 0 || r.shockT > 0 || r.disabledT > 0 ? ' hit' : ''}${r.ai.slipT > 0 ? ' slip' : ''}${r.driftT > 0 ? ' drift' : ''}${r.isPlayer ? ' P' : ''} ${r.def.id}`);
    wallHit(r, nx, nz, over, h);
  };
  // car-to-car pushes happen after the race distance of the step is measured: the distance follows
  // them one step later, so the check below allows for the push of the step before
  const collide = g.carCollisions.bind(g);
  g.carCollisions = () => {
    const before = racers.map((r) => [r.x, r.z]);
    collide();
    racers.forEach((r, i) => (r.auditPush = Math.hypot(r.x - before[i][0], r.z - before[i][1])));
  };
  const respawnAt = g.respawnAt.bind(g);
  g.respawnAt = (r: any, d: number, lat: number) => {
    ev(r.ai.stuckT > 4 ? 'stuck' : 'respawn', r, `${r.def.id}${r.isPlayer ? ' P' : ''} v ${r.speed.toFixed(0)}${r.fallingT > 0 ? ' fell' : ''}`);
    respawnAt(r, d, lat);
  };

  // ---- the grid: every car on the road, none overlapping
  for (const r of racers) {
    const lim = tr.halfWidth + CURB_W;
    if (tr.oval ? tr.ovalValue(r.x, r.z) > 1 : Math.abs(r.lat) > lim) ev('gridOffRoad', r);
    for (const q of racers) if (q.id > r.id && Math.hypot(q.x - r.x, q.z - r.z) < 4) ev('gridOverlap', r, `with ${q.id}`);
  }

  const goal = o.laps * tr.length;
  const st = racers.map((r) => ({ prog: r.progress, x: r.x, z: r.z, push: 0, plan: -1, onSc: -1, lastS: 0, entered: false, done: false, outT: 0, offT: 0, where: '' }));
  const where = (r: any) => `${r.sc >= 0 ? `sc${r.sc} s${r.scS.toFixed(1)}` : 'main'} lat ${r.lat.toFixed(1)} d ${r.lastD.toFixed(1)} v ${r.speed.toFixed(0)}`;
  const sct = { planned: 0, taken: 0, missed: 0, completed: 0, abandoned: 0 };
  const h = 1 / 90;
  const cap = o.battle ? o.battle + 5 : Math.max(240, (goal / 18) * 1.6) + 10;
  const t0 = performance.now();
  for (simT = 0; simT < cap; simT += h) {
    const resp = racers.map((r) => r.teleported);
    for (const r of racers) r.teleported = false;
    g.step(h);
    // optional probe set from the test runner: (game, sim time) after every step
    (window as any).auditHook?.(g, simT);
    let all = true;
    racers.forEach((r, i) => {
      const s = st[i];
      if ([r.x, r.z, r.y, r.speed, r.progress].some((v) => !Number.isFinite(v))) ev('NaN', r);
      const dp = r.progress - s.prog;
      s.prog = r.progress;
      // race distance that jumps further than the car moved (a shove in a pile-up moves it for real)
      const moved = Math.hypot(r.x - s.x, r.z - s.z);
      s.x = r.x;
      s.z = r.z;
      // on a shortcut the race distance runs faster than the car (it skips a part of the road)
      const sc = r.sc >= 0 ? tr.shortcuts[r.sc] : null;
      const rate = sc ? Math.max(1, tr.ahead(sc.dOut, sc.dIn) / Math.max(1, sc.sIn - sc.sOut)) : 1;
      const allowed = Math.max(3, (moved + s.push) * rate + 1.5);
      if (!tr.oval && !r.teleported && !resp[i] && g.phase !== 'countdown' && Math.abs(dp) > allowed)
        ev('progressJump', r, `${dp.toFixed(1)} (moved ${moved.toFixed(1)}, pushed ${s.push.toFixed(1)}) from ${s.where} to ${where(r)}`);
      s.where = where(r);
      s.push = r.auditPush ?? 0;
      // outside the walls (not flying); a car on a shortcut may also be on the main road where they overlap
      if (!tr.oval && !r.airborne && r.fallingT <= 0) {
        const nose = r.sc >= 0 && tr.noseSide(tr.shortcuts[r.sc], r.scS) === Math.sign(r.lat) ? SC_NOSE : 0;
        const m = tr.projectMain(r.x, r.z, r.trackIndex);
        const mainOut = Math.abs(m.lat) - (tr.halfWidth + CURB_W + tr.extraAt(m.index, m.lat));
        const scOut = r.sc >= 0 ? Math.abs(r.lat) - (SC_HALF + SC_CURB + nose) : Infinity;
        const out = Math.min(mainOut, scOut);
        if (out > 0.3) {
          s.outT += h;
          if (s.outT > 0.25) {
            ev('outside', r, out.toFixed(1));
            s.outT = -5;
          }
        } else if (s.outT > 0) s.outT = 0;
        else s.outT = Math.min(0, s.outT + h);
      }
      // shortcuts: planned → on it → off at the far end
      const plan = r.ai.scTake;
      if (plan >= 0 && s.plan !== plan) {
        sct.planned++;
        s.entered = false;
      }
      if (r.sc >= 0) {
        const sc = tr.shortcuts[r.sc];
        s.onSc = r.sc;
        s.lastS = r.scS;
        // past the point where it leaves the main road's corridor: really on the side road
        if (!s.entered && r.scS > sc.sOut + 4) {
          s.entered = true;
          sct.taken++;
        }
        s.offT = 0;
      } else if (s.onSc >= 0) {
        const sc = tr.shortcuts[s.onSc];
        // a moment on the main road where the two roads overlap is fine; off it for good: at its far
        // end, or somewhere in the middle (bug)
        s.offT += h;
        const end = s.lastS >= sc.sIn - 12 || r.teleported;
        if (end || s.offT > 0.3) {
          if (s.entered) {
            if (end) sct.completed++;
            else {
              sct.abandoned++;
              ev('leftShortcut', r, `sc ${s.onSc} at s ${s.lastS.toFixed(0)} of ${sc.sOut.toFixed(0)}..${sc.sIn.toFixed(0)}`);
            }
          }
          s.onSc = -1;
        }
      }
      if (s.plan >= 0 && plan < 0 && !s.entered && !r.teleported) {
        sct.missed++;
        ev('missedShortcut', r, `sc ${s.plan}`);
      }
      if (plan < 0 && s.entered && r.sc < 0) s.entered = false;
      s.plan = plan;
      if (!o.battle && r.progress >= goal) s.done = true;
      if (!s.done) all = false;
    });
    if (!o.battle && all) break;
  }
  const wallMs = performance.now() - t0;
  let carLaps = 0;
  let unfinished = 0;
  racers.forEach((r, i) => {
    carLaps += Math.max(0, Math.floor(r.progress / tr.length));
    if (!o.battle && !st[i].done) {
      unfinished++;
      ev('unfinished', r, `${Math.round(r.progress)} / ${goal}`);
    }
  });
  const res: AuditResult = {
    mapId: o.mapId,
    seed: o.seed,
    length: tr.length,
    cars: racers.length,
    simSeconds: +simT.toFixed(1),
    wallMs: Math.round(wallMs),
    carLaps,
    unfinished,
    shortcuts: sct,
    events,
  };
  g.dispose();
  host.remove();
  return res;
};

(window as any).auditReady = true;

/**
 * Top-down drawing of a shortcut entrance (or exit) with the paths of every car of one race that
 * took it: road edges, wall lines, shortcut walls, and red dots where a car hit a wall hard.
 */
(window as any).plotShortcut = (o: AuditOpts & { sc: number; end: 'in' | 'out'; size?: number; at?: number }) => {
  const map = getMap(o.mapId);
  const host = document.createElement('div');
  host.style.cssText = 'width:160px;height:90px;position:fixed;left:0;top:0';
  document.body.appendChild(host);
  const cfg: RaceConfig = {
    mapId: o.mapId, theme: map.theme, mode: { kind: 'race', laps: o.laps }, carId: CARS[0].id, difficulty: o.difficulty,
    opponents: o.opponents, items: o.items, driver: DEFAULT_LOOK, intro: false, quality: 'low',
  };
  const g = new Game(host, null, cfg, { onHud() {}, onFinish() {}, onPauseRequest() {} }, null, false) as unknown as AnyGame;
  cancelAnimationFrame(g.raf);
  g.autopilot = true;
  g.rng = makeRng(o.seed * 7919 + 1);
  if (o.shortcut !== null) g.diff = { ...g.diff, shortcut: o.shortcut };
  const tr = g.track;
  const sc = tr.shortcuts[o.sc] ?? null;
  // centre: a shortcut end, or any main-road distance
  const c = o.at !== undefined ? tr.pointAt(o.at, 0) : o.end === 'out' ? tr.scPoint(sc, sc.sOut) : tr.scPoint(sc, sc.sIn);
  const R = o.size ?? 70;
  const trails = new Map<number, { x: number; z: number; v: number }[][]>();
  const hits: { x: number; z: number; v: number }[] = [];
  const wallHit = g.wallHit.bind(g);
  g.wallHit = (r: any, nx: number, nz: number, over: number, h: number) => {
    const vn = r.vx * nx + r.vz * nz;
    if (vn > 4 && Math.hypot(r.x - c.x, r.z - c.z) < R) hits.push({ x: r.x, z: r.z, v: vn });
    wallHit(r, nx, nz, over, h);
  };
  const h = 1 / 90;
  const near = new Map<number, boolean>();
  for (let t = 0; t < 200; t += h) {
    g.step(h);
    for (const r of g.racers as any[]) {
      const inside = Math.hypot(r.x - c.x, r.z - c.z) < R;
      if (!trails.has(r.id)) trails.set(r.id, []);
      const list = trails.get(r.id)!;
      if (inside && !near.get(r.id)) list.push([]);
      if (inside) list[list.length - 1].push({ x: r.x, z: r.z, v: Math.hypot(r.vx, r.vz) });
      near.set(r.id, inside);
    }
  }
  // ---- drawing
  const W = 1200;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = W * 0.6;
  cv.style.cssText = 'position:fixed;left:0;top:0;width:1200px;height:720px;z-index:5;background:#fff';
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d')!;
  const k = cv.height / (2 * R) * 1.0;
  const P = (x: number, z: number): [number, number] => [W / 2 + (x - c.x) * k, cv.height / 2 + (z - c.z) * k];
  const line = (pts: [number, number][], col: string, w = 1) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = w;
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cv.width, cv.height);
  const mainLine = (latf: (i: number) => number, col: string, w = 1) => {
    let cur: [number, number][] = [];
    tr.samples.forEach((s: any, i: number) => {
      const lat = latf(i);
      const x = s.x + s.nx * lat;
      const z = s.z + s.nz * lat;
      if (Math.hypot(x - c.x, z - c.z) < R * 1.8) cur.push(P(x, z));
      else if (cur.length) {
        line(cur, col, w);
        cur = [];
      }
    });
    if (cur.length) line(cur, col, w);
  };
  const scLine = (lat: number, col: string, w = 1) =>
    line(sc.pts.filter((p: any) => Math.hypot(p.x - c.x, p.z - c.z) < R * 1.8).map((p: any) => P(p.x + p.nx * lat, p.z + p.nz * lat)), col, w);
  for (const side of [-1, 1]) {
    mainLine(() => side * tr.halfWidth, '#9ca3af');
    mainLine((i) => side * (tr.halfWidth + CURB_W + tr.extraAt(i, side)), '#111827', 2);
    if (sc) {
      scLine(side * SC_HALF, '#93c5fd');
      scLine(side * (SC_HALF + SC_CURB), '#1d4ed8', 2);
    }
  }
  mainLine(() => 0, '#e5e7eb');
  for (const other of tr.shortcuts) {
    if (other === sc) continue;
    for (const side of [-1, 1]) {
      line(other.pts.filter((p: any) => Math.hypot(p.x - c.x, p.z - c.z) < R * 1.8).map((p: any) => P(p.x + p.nx * side * (SC_HALF + SC_CURB), p.z + p.nz * side * (SC_HALF + SC_CURB))), '#1d4ed8', 2);
    }
  }
  if (sc) {
    scLine(0, '#bfdbfe');
    // the island noses: where the island-side wall is SC_NOSE outside the main road's wall
    for (const end of ['out', 'in'] as const) {
      const side = end === 'out' ? sc.islandOut : sc.islandIn;
      const lat = side * (SC_HALF + SC_CURB);
      let prev = -1;
      const list = end === 'out' ? sc.pts : [...sc.pts].reverse();
      for (const pt of list) {
        if (tr.noseSide(sc, pt.s) !== side) continue;
        const x = pt.x + pt.nx * lat;
        const z = pt.z + pt.nz * lat;
        const m = tr.projectMain(x, z);
        const sm = tr.samples[m.index];
        const ms = Math.sign(m.lat) || 1;
        const off = Math.abs(m.lat) - (tr.halfWidth + CURB_W + tr.extraAt(m.index, m.lat));
        if (prev < SC_NOSE && off >= SC_NOSE && prev > -50) {
          line([P(x, z), P(x - sm.nx * ms * off, z - sm.nz * ms * off)], '#eab308', 4);
          break;
        }
        prev = off;
      }
    }
    const gt = sc.gate;
    line([P(gt.x - gt.tz * gt.width / 2, gt.z + gt.tx * gt.width / 2), P(gt.x + gt.tz * gt.width / 2, gt.z - gt.tx * gt.width / 2)], '#f97316', 3);
  }
  // barricades, launch ramps and boost pads in view
  for (const b of tr.barriers) {
    const [x, y] = P(b.x, b.z);
    ctx.fillStyle = '#7c3aed';
    ctx.fillRect(x - 3, y - 3, 6, 6);
  }
  for (const kk of tr.kickers) {
    const a = tr.pointAt(kk.d, kk.lat);
    const [x, y] = P(a.x, a.z);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(x - 4, y - 4, 8, 8);
  }
  for (const list of trails.values()) {
    for (const seg of list) {
      for (let i = 1; i < seg.length; i++) {
        const a = seg[i - 1];
        const b = seg[i];
        line([P(a.x, a.z), P(b.x, b.z)], `hsl(${Math.min(240, b.v * 4)},80%,45%)`, 1);
      }
    }
  }
  for (const p of hits) {
    const [x, y] = P(p.x, p.z);
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(x, y, 3 + p.v * 0.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#111';
  ctx.font = '16px sans-serif';
  ctx.fillText(`${o.mapId} ${o.at !== undefined ? `d ${o.at}` : `shortcut ${o.sc} ${o.end === 'out' ? 'entrance' : 'exit'}`} · ${hits.length} wall hits > 4 m/s · grid 10 m`, 10, 20);
  for (let gx = -R * 2; gx <= R * 2; gx += 10) {
    const [x] = P(c.x + gx, c.z);
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(x, cv.height - 6, 1, 6);
  }
  g.dispose();
  host.remove();
  return hits.length;
};
