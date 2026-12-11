/**
 * LAN scale tests: up to NET.MAX_PLAYERS (20) real players in one room.
 *
 *   npm run test:scale
 *
 * Every player is a separate WebSocket connection from its own address (127.0.0.x, so the server
 * sees separate devices as on a real LAN), speaking the real protocol and driving along the real
 * track. The host server runs in its own process, so its CPU / event loop / memory are measured
 * without the players. Nothing is simulated inside the server: it only sees sockets.
 *
 *  A. 1, 5, 10, 15, 20 players: joining, lobby state, racing traffic and server load at each size
 *  B. a 20-player room from start to end: simultaneous joins + the 21st refused, duplicate
 *     connection, one / several players dropping and reconnecting, the host dropping mid-race, a
 *     20-car race to the finish with identical results everywhere, the room reused for a 2nd race
 *  C. the server freezing for 7 s with 20 players connected
 *  D. leaks: no rooms, players or memory left behind
 */
import { fork, type ChildProcess } from 'node:child_process';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NET } from '../../src/net/config';
import { gridSpot, startProgress } from '../../src/game/grid';
import type { MatchInfo, ResultInfo } from '../../src/net/protocol';
import { trackFor } from '../gameData';
import { Bot, check, drive, results, sleep, startMatch, until } from './harness';
import type { ScaleCmd, ScaleRoom, ScaleStats } from './scaleServer';

const PORT = 47960;
const UDP = 47961;
const MAX = NET.MAX_PLAYERS;
const MAP = 'tashkent';
/** run only some sections, e.g. SCALE_ONLY=A or SCALE_ONLY=BC (D, the leak check, always runs) */
const ONLY = process.env.SCALE_ONLY ?? 'ABC';
/** SCALE_ITEMS=0: the races of section A without abilities, to see what the server-side combat costs */
const ITEMS = process.env.SCALE_ITEMS !== '0';
/** the scripted players share this process: its own pauses show up as gaps in their streams */
const harnessLoop = monitorEventLoopDelay({ resolution: 5 });
harnessLoop.enable();

// ------------------------------------------------------------------------------------------ server process
/** the server process's performance.timeOrigin: its timestamps (the green light) are converted with it */
let serverOrigin = performance.timeOrigin;
/** a server timestamp on this process's performance.now() clock */
const local = (serverTime: number) => serverTime + serverOrigin - performance.timeOrigin;

class ServerProc {
  private child!: ChildProcess;
  private rid = 0;
  private waiting = new Map<number, (d: unknown) => void>();

  start(): Promise<void> {
    const here = path.dirname(fileURLToPath(import.meta.url));
    this.child = fork(path.join(here, 'scaleServer.ts'), [], {
      execArgv: ['--import', 'tsx', '--expose-gc', '--no-deprecation'],
      env: { ...process.env, SCALE_PORT: String(PORT), SCALE_UDP: String(UDP) },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    return new Promise((resolve, reject) => {
      this.child.once('error', reject);
      this.child.once('exit', (code) => reject(new Error(`server process exited (${code})`)));
      this.child.on('message', (raw) => {
        const m = raw as { ready?: number; origin?: number; rid?: number; data?: unknown };
        if (m.ready) {
          serverOrigin = m.origin!;
          resolve();
        }
        else if (m.rid !== undefined) {
          this.waiting.get(m.rid)?.(m.data);
          this.waiting.delete(m.rid);
        }
      });
    });
  }

  ask<T>(msg: ScaleCmd): Promise<T> {
    const rid = ++this.rid;
    return new Promise((resolve) => {
      this.waiting.set(rid, resolve as (d: unknown) => void);
      this.child.send({ ...msg, rid });
    });
  }

  stats = () => this.ask<ScaleStats>({ cmd: 'stats' });
  room = (id: string) => this.ask<ScaleRoom>({ cmd: 'room', id });
  reset = () => this.ask<null>({ cmd: 'reset' });
  async close() {
    this.child.removeAllListeners('exit');
    await this.ask({ cmd: 'close' });
  }
}

// ------------------------------------------------------------------------------------------ helpers
let nextHost = 10;
/** every player gets its own address, like a separate phone or PC */
const newBot = (name: string) => {
  if (nextHost > 250) nextHost = 10;
  return new Bot(PORT, name, `127.0.0.${nextHost++}`);
};

const unique = (ids: number[]) => new Set(ids).size === ids.length;
const roomOf = (b: Bot) => b.last('room')?.room;
const live = (bots: Bot[]) => bots.filter((b) => !b.closed);

function apiRooms(): Promise<{ rooms: { roomId: string; players: number; max: number }[] }> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port: PORT, path: '/api/rooms' }, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve(JSON.parse(body)));
      })
      .on('error', reject);
  });
}

/** everybody's latest lobby state lists exactly `n` players with distinct ids */
async function allSee(bots: Bot[], n: number, ms = 3000) {
  return until(() => bots.every((b) => roomOf(b)?.players.length === n && unique(roomOf(b)!.players.map((p) => p.id))), ms);
}

/** finishing order the host must produce: from each car's real distance to the line and its speed */
function expectedOrder(match: MatchInfo, speedOf: Map<number, number>, ids: number[]) {
  const tr = trackFor(match.mapId);
  const time = (id: number) => {
    const e = match.roster.find((r) => r.id === id)!;
    const spot = gridSpot(tr, e.slot, match.roster.length, false);
    return (match.laps * tr.length - startProgress(tr, spot, false)) / speedOf.get(id)!;
  };
  return [...ids].sort((a, b) => time(a) - time(b));
}

/** front of the grid fastest: the order is clear-cut but every car still overtakes nobody by luck */
const speedForSlot = (slot: number) => 70 - slot * 0.8;

function sameResults(bots: Bot[]) {
  const json = bots.map((b) => JSON.stringify(b.last('results')?.rows ?? null));
  return json.every((j) => j === json[0]) && json[0] !== 'null';
}

function checkResults(label: string, rows: ResultInfo[] | undefined, expectIds: number[]) {
  check(`${label}: results list every car still in the race (${expectIds.length})`, rows?.length === expectIds.length, `${rows?.length}`);
  if (!rows) return;
  check(`${label}: places are 1…${rows.length} without gaps or duplicates`, rows.every((r, i) => r.place === i + 1));
  const got = rows.map((r) => r.id).join(',');
  check(`${label}: finishing order follows the real driving (host-authoritative)`, got === expectIds.join(','), got);
  check(
    `${label}: every car finished, times increase`,
    rows.every((r, i) => r.time !== null && r.time > 0 && (i === 0 || r.time >= rows[i - 1].time!)),
  );
}

// ------------------------------------------------------------------------------------------ A. scaling
interface Row {
  n: number;
  joinMs: number;
  cpu: number;
  p99: number;
  kbDown: number;
  kbUp: number;
  carHz: number;
  gap: number;
  harness: number;
}

async function testSizes(srv: ServerProc) {
  console.log(`\n[A] 1, 5, 10, 15 and ${MAX} players: join, lobby, racing traffic, server load`);
  const table: Row[] = [];
  for (const n of [1, 5, 10, 15, MAX]) {
    const t0 = performance.now();
    const host = await newBot(`S${n}-0`).create({ name: `Scale ${n}`, maxPlayers: MAX, laps: 3, mapId: MAP, items: ITEMS });
    const others: Bot[] = [];
    for (let i = 1; i < n; i++) {
      const b = newBot(`S${n}-${i}`);
      const w = await b.join(host.roomId);
      if (w?.t === 'welcome') others.push(b);
    }
    const bots = [host, ...others];
    const seen = await allSee(bots, n);
    const joinMs = performance.now() - t0;
    check(`${n} player(s): all connect and everybody sees ${n}/${MAX} with distinct ids`, others.length === n - 1 && seen, `${joinMs.toFixed(0)} ms`);
    const listing = (await apiRooms()).rooms.find((r) => r.roomId === host.roomId);
    check(`${n} player(s): room list shows ${n}/${MAX}`, listing?.players === n && listing.max === MAX, `${listing?.players}/${listing?.max}`);

    if (n === 1) {
      const from = host.msgs.length;
      host.cmd('start');
      const e = await host.waitFor((m) => m.t === 'error', 3000, from);
      check('1 player: a race cannot start alone (needs 2)', e?.t === 'error' && e.code === 'tooFewPlayers');
      host.cmd('close');
      await until(() => host.closed, 2000);
      continue;
    }

    const match = await startMatch(host, others);
    await until(() => performance.now() >= local(host.last('go')!.at), 6000);
    await srv.reset();
    bots.forEach((b) => b.resetCounters());
    harnessLoop.reset();
    const r0 = performance.now();
    const speeds = bots.map((_, i) => 45 - i * 0.5);
    await drive(bots, match, speeds, () => false, 8000, undefined, NET.CLIENT_SEND_HZ);
    const secs = (performance.now() - r0) / 1000;
    const st = await srv.stats();
    const allCars = bots.every((b) => bots.every((o) => o === b || b.seenCars.has(o.id)));
    check(`${n} players: every client receives all ${n - 1} other cars`, allCars);
    // how often each car on screen gets a fresh state (the worst car of the worst client)
    const carHz = Math.min(...bots.map((b) => Math.min(...bots.filter((o) => o !== b).map((o) => (b.carUpdates.get(o.id) ?? 0) / secs))));
    const gap = Math.max(...bots.map((b) => b.maxSnapGap));
    const kbDown = Math.max(...bots.map((b) => (b.snapBytes + b.jsonBytes) / secs / 1024));
    const kbUp = Math.max(...bots.map((b) => b.sentBytes / secs / 1024));
    check(`${n} players: every remote car updates ≥ 15 times/s`, carHz >= 15, `${carHz.toFixed(1)} Hz`);
    // a pause of the test process itself (all clients and their driving share one Node process) is not the server's
    const harness = harnessLoop.max / 1e6;
    check(
      `${n} players: no pause in the stream longer than ${NET.EXTRAPOLATE_MS} ms (beyond the test process's own pauses)`,
      gap - harness < NET.EXTRAPOLATE_MS,
      `worst gap ${gap.toFixed(0)} ms, test process paused up to ${harness.toFixed(0)} ms`,
    );
    check(`${n} players: server main loop stays responsive (p99 delay < 25 ms)`, st.loopP99 < 25, `${st.loopP99.toFixed(1)} ms`);
    table.push({ n, joinMs, cpu: st.cpuPct, p99: st.loopP99, kbDown, kbUp, carHz, gap, harness });

    const from = others[0].msgs.length;
    host.cmd('close');
    const closed = await others[0].waitFor((m) => m.t === 'closed', 3000, from);
    check(`${n} players: host closes the room → everybody is told`, closed?.t === 'closed');
    await until(() => bots.every((b) => b.closed), 3000);
  }
  console.log('\n     players | join all | server CPU | loop p99 | down/client | up/client | per-car rate | worst gap (test process paused)');
  for (const r of table) {
    console.log(
      `     ${String(r.n).padStart(7)} | ${r.joinMs.toFixed(0).padStart(5)} ms | ${r.cpu.toFixed(1).padStart(8)} % | ${r.p99.toFixed(1).padStart(5)} ms | ${r.kbDown.toFixed(1).padStart(6)} KB/s | ${r.kbUp.toFixed(1).padStart(4)} KB/s | ${r.carHz.toFixed(1).padStart(7)} Hz | ${r.gap.toFixed(0).padStart(5)} ms (${r.harness.toFixed(0)} ms)`,
    );
  }
}

// ------------------------------------------------------------------------------------------ B. 20-player room
async function testFullRoom(srv: ServerProc) {
  console.log(`\n[B] One ${MAX}-player room from the first join to the second race`);

  // ---- TEST 5/6: simultaneous joins — exactly MAX get in, the rest are refused, nobody twice
  const host = await newBot('H').create({ name: 'Twenty', maxPlayers: MAX, laps: 1, mapId: MAP });
  const crowd = Array.from({ length: MAX + 4 }, (_, i) => newBot(`J${i + 1}`));
  const answers = await Promise.all(crowd.map((b) => b.join(host.roomId)));
  const inRoom = crowd.filter((_, i) => answers[i]?.t === 'welcome');
  const refused = answers.filter((a) => a?.t === 'error' && a.code === 'roomFull').length;
  check(`${MAX + 4} players join at the same moment: exactly ${MAX - 1} get in`, inRoom.length === MAX - 1, `${inRoom.length} in`);
  check('… and the other 5 are told "room full"', refused === 5, `${refused} refused`);
  let bots = [host, ...inRoom];
  let srvRoom = await srv.room(host.roomId);
  check(`server holds exactly ${MAX} players with distinct ids 0…${MAX - 1}`, srvRoom.players?.length === MAX && unique(srvRoom.players.map((p) => p.id)) && Math.max(...srvRoom.players.map((p) => p.id)) === MAX - 1);
  check(`every player sees ${MAX}/${MAX}`, await allSee(bots, MAX));
  await until(() => crowd.filter((b) => !inRoom.includes(b)).every((b) => b.closed), 2000);
  check('refused players are disconnected (no half-open sockets)', crowd.filter((b) => !inRoom.includes(b)).every((b) => b.closed));

  const extra = newBot('Extra');
  const e21 = await extra.join(host.roomId);
  check(`the ${MAX + 1}st player is refused: room full ${MAX}/${MAX}`, e21?.t === 'error' && e21.code === 'roomFull' && e21.detail === `${MAX}/${MAX}`, e21?.t === 'error' ? `${e21.code} ${e21.detail}` : e21?.t);
  const listing = (await apiRooms()).rooms.find((r) => r.roomId === host.roomId);
  check(`room list shows the room as full (${MAX}/${MAX})`, listing?.players === MAX && listing.max === MAX);

  // ---- duplicate connection: the same player connects again while still connected
  const orig = bots[3];
  const dup = newBot(orig.name);
  dup.roomId = orig.roomId;
  dup.token = orig.token;
  const wd = await dup.resume();
  await until(() => orig.closed, 2000);
  srvRoom = await srv.room(host.roomId);
  check('duplicate connection takes over the same seat (same id)', wd?.t === 'welcome' && wd.you === orig.id);
  check('… the old connection is closed, no duplicate player or car', orig.closed && orig.closeCode === 4000 && srvRoom.players?.length === MAX, `close ${orig.closeCode}, ${srvRoom.players?.length} players`);
  bots[3] = dup;
  dup.id = orig.id;

  // ---- TEST 7: one player drops and comes back
  const one = bots[5];
  let from = host.msgs.length;
  one.kill();
  const dropped = await host.waitFor((m) => m.t === 'notice' && m.key === 'dropped', 3000, from);
  await until(() => roomOf(host)?.players.find((p) => p.id === one.id)?.status === 'reconnecting', 2000);
  check('TEST 7: a dropped player is shown as reconnecting, the seat is kept', !!dropped && roomOf(host)?.players.length === MAX);
  const w1 = await one.resume();
  await until(() => roomOf(host)?.players.find((p) => p.id === one.id)?.status === 'online', 2000);
  check('TEST 7: … reconnects to the same seat and is online again', w1?.t === 'welcome' && w1.you === one.id && roomOf(host)?.players.find((p) => p.id === one.id)?.status === 'online');

  // ---- TEST 8: five drop at once; three come back, two do not
  const five = bots.slice(10, 15);
  from = host.msgs.length;
  five.forEach((b) => b.kill());
  await until(() => roomOf(host)?.players.filter((p) => p.status === 'reconnecting').length === 5, 3000);
  check('TEST 8: five simultaneous drops are all detected', roomOf(host)?.players.filter((p) => p.status === 'reconnecting').length === 5);
  const back = await Promise.all(five.slice(0, 3).map((b) => b.resume()));
  check('TEST 8: three of them reconnect at the same time', back.every((w, i) => w?.t === 'welcome' && w.you === five[i].id));
  const gone = five.slice(3);
  const t0 = Date.now();
  await until(() => roomOf(host)?.players.length === MAX - 2, NET.RECONNECT_GRACE_MS + 4000, 100);
  bots = bots.filter((b) => !gone.includes(b));
  srvRoom = await srv.room(host.roomId);
  check(
    `TEST 8: the two who never return are removed after the grace period (${NET.RECONNECT_GRACE_MS / 1000} s)`,
    srvRoom.players?.length === MAX - 2 && (await allSee(bots, MAX - 2)),
    `${((Date.now() - t0) / 1000).toFixed(1)} s`,
  );
  check('TEST 8: no ghost players: everybody left on the server is connected', !!srvRoom.players?.every((p) => p.connected && p.status === 'online'));
  const fresh = [newBot('N1'), newBot('N2')];
  const wf = await Promise.all(fresh.map((b) => b.join(host.roomId)));
  bots.push(...fresh);
  check(`their seats are free again: two new players join (${MAX}/${MAX})`, wf.every((w) => w?.t === 'welcome') && (await allSee(bots, MAX)));

  // ---- TEST 10: a 20-car race; TEST 9: the host drops for good mid-race
  // the lobby list is in join order: after the host, the longest present player takes over
  const heir = roomOf(host)!.players.find((p) => !p.host)!.id;
  const match = await startMatch(host, bots.slice(1));
  check(`TEST 10: the race loads with ${MAX} cars on distinct grid slots`, match.roster.length === MAX && unique(match.roster.map((r) => r.slot)));
  check('TEST 10: everybody loads the same match', bots.every((b) => b.last('load')?.match.id === match.id));
  const goAt = host.last('go')!.at;
  check('TEST 10: everybody gets the same green-light time (synchronised countdown)', bots.every((b) => b.last('go')?.at === goAt));
  await until(() => performance.now() >= local(goAt), 6000);
  bots.forEach((b) => b.resetCounters());

  const slotOf = (b: Bot) => match.roster.find((r) => r.id === b.id)!.slot;
  const speedOf = new Map(bots.map((b) => [b.id, speedForSlot(slotOf(b))]));
  // the player who reconnects mid-race is the last on the grid and the slowest: still last after the pause
  const lastBot = bots.reduce((a, b) => (slotOf(b) > slotOf(a) ? b : a));
  const hostId = host.id;
  let reconnected = false;
  let hostGone = false;
  const watcher = bots[1];
  const racers = bots.filter((b) => b !== host);
  const raceStart = performance.now();
  await drive(
    bots,
    match,
    bots.map((b) => speedOf.get(b.id)!),
    () => racers.every((b) => !!b.last('results')),
    120000,
    (ms) => {
      if (!hostGone && ms > 3000) {
        hostGone = true;
        host.kill(); // TEST 9: the host's device dies and never comes back
      }
      if (!reconnected && ms > 6000) {
        reconnected = true;
        lastBot.kill();
        setTimeout(() => void lastBot.resume(), 1500);
      }
    },
    NET.CLIENT_SEND_HZ,
  );
  const raceSecs = (performance.now() - raceStart) / 1000;
  const hostDropped = watcher.msgs.some((m) => m.t === 'notice' && m.key === 'dropped');
  const hostLeft = watcher.msgs.some((m) => m.t === 'left' && m.id === hostId);
  check('TEST 9: the host drops mid-race → the race goes on for everybody else', hostDropped && racers.every((b) => !!b.last('results')));
  check('TEST 9: … removed after the grace period, without stopping the race', hostLeft);
  await until(() => roomOf(watcher)?.hostId !== hostId, 2000);
  const newHost = roomOf(watcher)?.hostId;
  check('TEST 9: … another player becomes host (the longest present)', newHost === heir, `host ${newHost}, expected ${heir}`);
  check('mid-race reconnect: the player gets the running race back and finishes', !!lastBot.last('results') && lastBot.msgs.some((m) => m.t === 'load' && !!m.match.resume));
  check(`every client received all other ${MAX - 1} cars`, racers.every((b) => match.roster.every((r) => r.id === b.id || b.seenCars.has(r.id))));

  // ---- TEST 11: everybody finishes, everybody gets the same results
  const finishers = racers.map((b) => b.id);
  const want = expectedOrder(match, speedOf, finishers);
  checkResults('TEST 11', watcher.last('results')?.rows, want);
  check(`TEST 11: all ${racers.length} clients received identical results`, sameResults(racers));
  console.log(`     ℹ ${MAX}-car race: ${raceSecs.toFixed(1)} s, ${racers.length} finishers`);

  // ---- TEST 12: the same room hosts a second race
  await until(() => racers.every((b) => roomOf(b)?.status === 'lobby'), 3000);
  check('TEST 12: the room returns to the lobby for everybody', racers.every((b) => roomOf(b)?.status === 'lobby'));
  check('TEST 12: ready flags are reset', roomOf(watcher)!.players.filter((p) => !p.host).every((p) => !p.ready));
  const newcomer = newBot('Late');
  const wl = await newcomer.join(watcher.roomId);
  bots = [...racers, newcomer];
  check(`TEST 12: a new player can join the reused room (${MAX}/${MAX} again)`, wl?.t === 'welcome' && (await allSee(bots, MAX)));
  const leader = bots.find((b) => b.id === roomOf(watcher)!.hostId)!;
  bots.forEach((b) => b.standings.clear());
  const match2 = await startMatch(leader, bots.filter((b) => b !== leader));
  check('TEST 12: second race starts: new match, full grid', match2.id !== match.id && match2.roster.length === MAX && unique(match2.roster.map((r) => r.slot)));
  await until(() => performance.now() >= local(leader.last('go')!.at), 6000);
  const speed2 = new Map(bots.map((b) => [b.id, speedForSlot(match2.roster.find((r) => r.id === b.id)!.slot)]));
  const from2 = bots.map((b) => b.msgs.length);
  let fresh2: boolean | null = null;
  await drive(
    bots,
    match2,
    bots.map((b) => speed2.get(b.id)!),
    () => bots.every((b, i) => b.msgs.slice(from2[i]).some((m) => m.t === 'results')),
    120000,
    (ms) => {
      // a second into the new race every car is on lap 1, near the start, not finished
      if (fresh2 === null && ms > 1000) fresh2 = bots.every((b) => [...b.standings.values()].length === MAX && [...b.standings.values()].every((x) => x.lap === 1 && !x.finished && x.progress < 200));
    },
    NET.CLIENT_SEND_HZ,
  );
  check('TEST 12: nobody carries progress over from the first race', fresh2 === true);
  checkResults('TEST 12 (2nd race)', leader.last('results')?.rows, expectedOrder(match2, speed2, bots.map((b) => b.id)));
  check(`TEST 12: all ${MAX} clients received identical results`, sameResults(bots));

  const fc = bots.find((b) => b !== leader)!;
  const fi = fc.msgs.length;
  leader.cmd('close');
  const closed = await fc.waitFor((m) => m.t === 'closed', 3000, fi);
  await until(() => bots.every((b) => b.closed), 3000);
  check('the host closes the room → all players are told and disconnected', closed?.t === 'closed' && bots.every((b) => b.closed));
  check('the room is gone from the server', !(await srv.room(host.roomId)).exists);
}

// ------------------------------------------------------------------------------------------ C. stall
async function testStall(srv: ServerProc) {
  console.log(`\n[C] The server freezes for 7 s with ${MAX} players connected`);
  const host = await newBot('F0').create({ name: 'Freeze', maxPlayers: MAX });
  const bots = [host];
  for (let i = 1; i < MAX; i++) {
    const b = newBot(`F${i}`);
    await b.join(host.roomId);
    bots.push(b);
  }
  // live clients ping like the browser does
  const pinger = setInterval(() => bots.forEach((b) => b.send({ t: 'ping', c: performance.now(), rtt: 1 })), NET.PING_MS);
  await sleep(1200);
  await srv.ask({ cmd: 'stall', ms: 7000 });
  await sleep(2500);
  clearInterval(pinger);
  const room = await srv.room(host.roomId);
  check(
    `nobody is disconnected by the server's own freeze (${MAX}/${MAX} online)`,
    live(bots).length === MAX && room.players?.filter((p) => p.status === 'online').length === MAX,
    `${live(bots).length} sockets open, ${room.players?.filter((p) => p.status === 'online').length} online`,
  );
  host.cmd('close');
  await until(() => bots.every((b) => b.closed), 3000);
}

// ------------------------------------------------------------------------------------------ main
const main = async () => {
  console.log(`RMR_race LAN scale tests — up to ${MAX} players per room`);
  const srv = new ServerProc();
  await srv.start();
  const mem0 = (await srv.stats()).heapMB;
  try {
    if (ONLY.includes('A')) await testSizes(srv);
    if (ONLY.includes('B')) await testFullRoom(srv);
    if (ONLY.includes('C')) await testStall(srv);
    console.log('\n[D] Leaks');
    await sleep(500);
    const end = await srv.stats();
    check('no rooms or players are left on the server', end.rooms === 0 && end.players === 0, `${end.rooms} rooms, ${end.players} players`);
    check('server memory returns to its starting level (< 15 MB growth)', end.heapMB - mem0 < 15, `${mem0.toFixed(1)} → ${end.heapMB.toFixed(1)} MB`);
  } finally {
    await srv.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log('FAILED:\n' + failed.map((f) => ` - ${f.name} ${f.info}`).join('\n'));
    process.exit(1);
  }
  process.exit(0);
};

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

