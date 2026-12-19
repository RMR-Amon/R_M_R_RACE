/**
 * End-to-end LAN tests: real host servers, real WebSocket / UDP traffic, scripted players.
 *
 *   npm run test:lan
 *
 * Covers discovery (two hosts, heartbeat timeout), lobby rules (8 players, full room, private code,
 * ready / start checks, kick, leave, host migration), profile looks and the players' own photos, a full
 * 8-player race with authoritative finish order, cheat rejection, server-side combat over the network,
 * disconnection + reconnection, room close, server shutdown, malformed traffic, the browser session code
 * itself, and traffic / CPU numbers.
 */
import crypto from 'node:crypto';
import WebSocket from 'ws';
import { setLogLevel } from '../log';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, type RunningServer } from '../index';
import { launchServer } from '../launch';
import { isLanHost, isLanOrigin, isOwnAddress, primaryAddress } from '../netInfo';
import { checkFirewall, firewallInfo, portListHas, type FwRaw, type FwRule } from '../firewall';
import { trackFor } from '../gameData';
import { GAME_ID, GAME_VERSION, NET, PROTOCOL_VERSION } from '../../src/net/config';
import { CONTENT_HASH } from '../../src/net/compat';
import { lanVersionFatal } from '../../src/net/versionCheck';
import { gridSpot } from '../../src/game/grid';
import { newCarState } from '../../src/net/protocol';
import { PHOTO_MAX, PHOTO_PIECE, photoIdOf } from '../../src/data/profileLook';
import { pickupSpots } from '../../src/game/combat/view';
import { ABILITY_IDS, type AbilityId } from '../../src/game/combat/config';
import type { CombatEvent } from '../../src/game/combat/world';
import { Bot, SETTINGS, check, drive, profile, results, sleep, startMatch, until } from './harness';
import { testRatingServer } from './ratingRules';

setLogLevel((process.env.RMR_LOG as 'info') ?? 'warn');

// ------------------------------------------------------------------------------------------ tests
async function testDiscovery() {
  console.log('\n[1] LAN discovery between two hosts');
  const UDP = 47911;
  const a = await startServer({ port: 47910, udpPort: UDP });
  const b = await startServer({ port: 47920, udpPort: UDP });
  try {
    const ha = await new Bot(a.port, 'Alice').create({ name: 'Room A' });
    const hb = await new Bot(b.port, 'Bob').create({ name: 'Room B', private: true });
    const seen = await until(() => a.discovery.rooms().some((r) => r.name === 'Room B') && b.discovery.rooms().some((r) => r.name === 'Room A'), 4000);
    check('host A sees room of host B and vice versa (UDP broadcast)', seen, seen ? '' : `A sees ${a.discovery.rooms().length}, B sees ${b.discovery.rooms().length}`);
    const rb = a.discovery.rooms().find((r) => r.name === 'Room B');
    check('listing carries host name, players, version, private flag, address', !!rb && rb.hostName === 'Bob' && rb.players === 1 && rb.private && rb.compatible && !!rb.address, JSON.stringify(rb ?? {}).slice(0, 160));

    // agent socket: the browser's view of the room list
    const agent = new Bot(a.port, 'agent');
    await agent.open('/agent');
    agent.send({ t: 'watch' });
    const list = await agent.waitFor((m) => (m as { t: string }).t === 'rooms');
    const rooms = (list as unknown as { rooms: { name: string }[] }).rooms;
    check('agent socket lists local + discovered rooms', rooms.some((r) => r.name === 'Room A') && rooms.some((r) => r.name === 'Room B'), rooms.map((r) => r.name).join(', '));

    // two rooms on one host are both announced
    const hb2 = await new Bot(b.port, 'Bea').create({ name: 'Room B2' });
    check('several rooms of one host are discovered', await until(() => a.discovery.rooms().some((r) => r.name === 'Room B2'), 3000));

    // the room closes: it disappears from the other host's list
    hb2.cmd('close');
    check('closed room disappears from the list', await until(() => !a.discovery.rooms().some((r) => r.name === 'Room B2'), 3000));

    // host B goes silent: its rooms time out (heartbeat timeout)
    const t0 = Date.now();
    await b.close();
    const gone = await until(() => !a.discovery.rooms().some((r) => r.sid === b.sid), NET.ROOM_TIMEOUT_MS + 2500);
    check('rooms of a vanished host time out', gone, `${Date.now() - t0} ms (timeout ${NET.ROOM_TIMEOUT_MS} ms)`);
    check('players of a shut-down host are told', !!hb.last('closed') && hb.last('closed')!.reason === 'shutdown');

    // a different protocol is refused, and the answer names the host's build
    const v = new Bot(a.port, 'Old');
    await v.open();
    v.send({ t: 'hello', game: GAME_ID, proto: PROTOCOL_VERSION + 1, ver: GAME_VERSION, content: CONTENT_HASH, join: 'join', roomId: ha.roomId, profile: profile('Old') });
    const e = await v.waitFor((m) => m.t === 'error');
    check('client with another protocol version is refused', e?.t === 'error' && e.code === 'version');
    check(
      'the refusal carries the host build',
      e?.t === 'error' && e.build?.ver === GAME_VERSION && e.build.proto === PROTOCOL_VERSION && e.build.content === CONTENT_HASH,
    );
    // other game data (tracks / cars / rules) cannot race together either
    const d = new Bot(a.port, 'OtherData');
    await d.open();
    d.send({ t: 'hello', game: GAME_ID, proto: PROTOCOL_VERSION, ver: GAME_VERSION, content: 'deadbeef', join: 'join', roomId: ha.roomId, profile: profile('OtherData') });
    const de = await d.waitFor((m) => m.t === 'error');
    check('client with other game data is refused', de?.t === 'error' && de.code === 'version');
    // only the version text differs (menus, translations): the player gets in
    const g = new Bot(a.port, 'NewerUi');
    await g.open();
    g.send({ t: 'hello', game: GAME_ID, proto: PROTOCOL_VERSION, ver: '99.0.0', content: CONTENT_HASH, join: 'join', roomId: ha.roomId, profile: profile('NewerUi') });
    const gw = await g.waitFor((m) => m.t === 'welcome' || m.t === 'error');
    check('client with only another version text is accepted', gw?.t === 'welcome', gw?.t === 'error' ? gw.code : '');
    g.send({ t: 'leave' });
    // the page turns the refusal into "who has to update"
    const older = lanVersionFatal({ ver: '0.1.0', proto: PROTOCOL_VERSION - 1, content: 'x' });
    const newer = lanVersionFatal({ ver: '99.0.0', proto: PROTOCOL_VERSION + 1, content: 'x' });
    const legacy = lanVersionFatal(undefined);
    check('an older host is told to update', older.code === 'versionUpdateHost' && older.detail === '0.1.0');
    check('a newer host tells the player to update', newer.code === 'versionUpdateSelf' && newer.detail === '99.0.0');
    check('a host from before 2.0 (no build info) counts as older', legacy.code === 'versionUpdateHost' && legacy.detail === '');
    agent.close();
  } finally {
    await a.close();
  }
}

async function testFirewall() {
  console.log('\n[1b] Windows Firewall: can other devices get in?');
  const raw = (rules: FwRule[], extra: Partial<FwRaw> = {}): FwRaw => ({ profile: 1, network: 'office', enabled: true, defaultAllow: false, modify: 0, rules, ...extra });
  // what Windows makes when its "allow access" window is closed: block rules for the program, every port
  const queryUserBlock: FwRule[] = [{ allow: false, proto: 6, ports: '*' }, { allow: false, proto: 17, ports: '*' }];
  const ours: FwRule[] = [{ allow: true, proto: 6, ports: '47800,47802-47810,5173' }, { allow: true, proto: 17, ports: '47801' }];
  const at = (r: FwRaw, tcp = 47800) => firewallInfo(r, tcp, 47801);
  check('a block rule for the program keeps players out, even next to an allow rule (block wins)', at(raw([...queryUserBlock, ...ours])).tcp === 'blocked' && at(raw([...queryUserBlock, ...ours])).udp === 'blocked');
  const fixed = at(raw(ours));
  check('the rules of npm run lan:firewall let the game and the room search in', fixed.tcp === 'open' && fixed.udp === 'open');
  check('... on the fallback ports too, not on other ports', at(raw(ours), 47806).tcp === 'open' && at(raw(ours), 47811).tcp === 'notAllowed');
  check('no rule at all: Windows blocks by default (an administrator has to allow it)', at(raw([])).tcp === 'notAllowed');
  check('firewall off, or "allow" by default: open', at(raw([], { enabled: false })).tcp === 'open' && at(raw([], { defaultAllow: true })).tcp === 'open');
  check('group policy that blocks all incoming traffic: blocked, managed', at(raw(ours, { modify: 2 })).tcp === 'blocked' && at(raw(ours, { modify: 2 })).managed && !fixed.managed);
  check('a UDP rule does not open TCP; protocol "any" covers both', at(raw([{ allow: true, proto: 17, ports: '*' }])).tcp === 'notAllowed' && at(raw([{ allow: true, proto: 256, ports: '*' }])).tcp === 'open');
  check('port lists: single, range, list, keywords', portListHas('47800', 47800) && portListHas('47802-47810', 47805) && !portListHas('47802-47810', 47801) && portListHas('80, 47800', 47800) && !portListHas('RPC', 47800) && portListHas('*', 1));
  check('network type and name are reported', fixed.profile === 'domain' && fixed.network === 'office' && at(raw([], { profile: 2, network: null })).profile === 'private' && at(raw([], { profile: 2, network: null })).network === null);

  // the fix script opens exactly the game's ports: the default one, its fallbacks (server/launch.ts), npm run dev, room search
  const script = fs.readFileSync(path.join(process.cwd(), 'scripts', 'lan-firewall.ps1'), 'utf8');
  const listed = (name: string) => (new RegExp(`\\$${name} = @\\(([^)]*)\\)`).exec(script)?.[1] ?? '').replace(/'/g, '').split(',').map((p) => p.trim()).join(',');
  const tcp = listed('TcpPorts');
  const udp = listed('UdpPorts');
  check('npm run lan:firewall opens the game port, its fallbacks, the dev port and the room search port', tcp === `${NET.HTTP_PORT},${NET.HTTP_PORT + 2}-${NET.HTTP_PORT + 10},5173` && udp === `${NET.DISCOVERY_PORT}`, `TCP ${tcp} / UDP ${udp}`);

  const lan = primaryAddress();
  check('own addresses of this computer are not "another device"', isOwnAddress('127.0.0.1') && isOwnAddress('::1') && isOwnAddress('::ffff:127.0.0.1') && (lan === null || isOwnAddress(lan)) && !isOwnAddress('192.0.2.77'));
  if (process.platform === 'win32') {
    const live = await checkFirewall({ tcpPort: NET.HTTP_PORT, udpPort: NET.DISCOVERY_PORT, address: lan });
    check('the firewall of this computer is read without administrator rights', live !== null, live ? `${live.network ?? '?'} (${live.profile}): TCP ${live.tcp}, UDP ${live.udp}${live.managed ? ', managed' : ''}` : 'unreadable');
  }
}

/** plain HTTP request with full control over the headers */
function httpGet(port: number, url: string, headers: Record<string, string> = {}): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: url, headers }, (res) => {
        let body = '';
        res.on('data', (d) => (body += d));
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      })
      .on('error', reject);
  });
}

/** does the WebSocket endpoint accept this Origin / Host? */
function wsAccepts(port: number, headers: Record<string, string>): Promise<boolean> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/agent`, { headers });
    ws.on('open', () => {
      ws.close();
      resolve(true);
    });
    ws.on('error', () => resolve(false));
  });
}

async function testBrowserFirst() {
  console.log('\n[8] Browser-first: launcher, served page, origin rules, address handling, bounded connection attempts');
  // ---- launcher: port fallback and self check
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'rmr-dist-'));
  fs.mkdirSync(path.join(dist, 'assets'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
  fs.writeFileSync(path.join(dist, 'assets', 'app-1.js'), 'export {}');
  const blocker = net.createServer().listen(47950, '0.0.0.0');
  await new Promise((r) => blocker.once('listening', r));
  const { srv, check: self, fellBack } = await launchServer({ port: 47950, udpPort: 47951, distDir: dist });
  try {
    check('busy port: the server falls back to the next free one', fellBack && srv.port === 47952, `port ${srv.port}`);
    check('self check: HTTP and WebSocket answer with this server\'s id', self.http && self.ws);
    check('self check: the server answers on the real LAN address', primaryAddress() === null || self.lan === true, `${self.lanAddress ?? 'no network'}`);
    check('self check: discovery status comes from a real broadcast', self.discovery === 'verified', self.discovery);
    let fixedFailed = false;
    await launchServer({ port: 47950, udpPort: 47951, distDir: dist, fixedPort: true }).catch((e: NodeJS.ErrnoException) => (fixedFailed = e.code === 'EADDRINUSE'));
    check('an explicitly chosen busy port is an error, not a silent change', fixedFailed);

    const host = await new Bot(srv.port, 'Fb').create({ name: 'Fallback room' });
    const info = JSON.parse((await httpGet(srv.port, '/api/rooms')).body) as { rooms: { port: number }[]; self: { port: number; players: number; roomCount: number; addresses: string[] } };
    check('rooms and server info carry the real (fallback) port', info.rooms[0]?.port === 47952 && info.self.port === 47952);
    check('player / room counters are real', info.self.players === 1 && info.self.roomCount === 1);
    check('localhost is never offered as the address for others', info.self.addresses.every((a) => !a.startsWith('127.')));
    const extra = info.self as unknown as { firewall?: unknown; remoteSeen?: unknown };
    check('without the firewall check nothing is claimed; requests of this computer are not "another device"', extra.firewall === null && self.firewall === null && extra.remoteSeen === false);
    host.close();

    // ---- served page
    const page = await httpGet(srv.port, '/');
    check('served page is marked as coming from a LAN host', page.status === 200 && page.body.includes('name="rmr-lan-host"') && page.headers['cache-control'] === 'no-cache');
    const own = await startServer({ port: 47962, udpPort: 47963, distDir: dist, owner: true });
    const mine = await httpGet(own.port, '/');
    await own.close();
    check('the owner\'s mark: only from a server told so, only for its own computer', !page.body.includes('rmr-owner') && mine.body.includes('name="rmr-owner"') && mine.body.includes('name="rmr-lan-host"') && !isOwnAddress('192.168.77.77'));
    check('assets are served, missing assets are 404 (not the page)', (await httpGet(srv.port, '/assets/app-1.js')).status === 200 && (await httpGet(srv.port, '/assets/gone.js')).status === 404);
    check('path traversal is refused', [403, 404].includes((await httpGet(srv.port, '/..%2f..%2fpackage.json')).status));

    // ---- who may talk to the server
    check('API: website origin refused, LAN origin allowed without wildcard', (await httpGet(srv.port, '/api/rooms', { origin: 'https://evil.example' })).status === 403 && (await httpGet(srv.port, '/api/rooms', { origin: 'http://192.168.1.7:47800' })).headers['access-control-allow-origin'] === 'http://192.168.1.7:47800');
    check('API: foreign Host header (DNS rebinding) refused', (await httpGet(srv.port, '/api/rooms', { host: 'evil.example' })).status === 403);
    check('WebSocket: website origins refused', !(await wsAccepts(srv.port, { origin: 'https://r-m-r-race.netlify.app' })) && !(await wsAccepts(srv.port, { origin: 'http://evil.example' })) && !(await wsAccepts(srv.port, { origin: 'null' })));
    check('WebSocket: pages of LAN hosts and the desktop app allowed', (await wsAccepts(srv.port, { origin: 'http://192.168.1.7:47800' })) && (await wsAccepts(srv.port, { origin: 'http://localhost:5173' })) && (await wsAccepts(srv.port, { origin: 'app://rmr' })));
    check('host / origin rules', isLanHost('my-pc') && isLanHost('game.local') && isLanHost('[::1]') && !isLanHost('8.8.8.8') && !isLanHost('a.com') && !isLanOrigin('http://192.168.1.7.evil.com') && !isLanOrigin('https://192.168.1.7'));
  } finally {
    await srv.close();
    blocker.close();
    fs.rmSync(dist, { recursive: true, force: true });
  }

  // ---- browser code: mode detection and address entry
  const g = globalThis as unknown as { location: unknown; document: unknown; rmrDesktop?: unknown };
  const at = (href: string, marked: boolean) => {
    const u = new URL(href);
    g.location = { href, protocol: u.protocol, hostname: u.hostname, port: u.port, host: u.host, search: u.search };
    g.document = { querySelector: () => (marked ? {} : null) };
  };
  const lan = await import('../../src/net/lanService');
  const modes: [string, boolean, string, string | null, boolean][] = [
    ['https://r-m-r-race.netlify.app/', false, 'unsupported', null, false],
    ['http://192.168.1.100:47800/', true, 'served', '192.168.1.100:47800', true],
    ['http://192.168.1.100:47804/', true, 'served', '192.168.1.100:47804', true],
    ['http://localhost:47800/', true, 'served', 'localhost:47800', false],
    ['http://localhost:5173/', false, 'dev', 'localhost:47800', false],
    ['http://example.com/', false, 'unsupported', null, false],
    ['https://192.168.1.100/', true, 'unsupported', null, false],
  ];
  const wrong = modes.filter(([href, marked, mode, host, guest]) => {
    at(href, marked);
    return lan.lanMode() !== mode || lan.serviceHost() !== host || lan.isGuestPage() !== guest;
  });
  check('page mode / server address per origin (Netlify, LAN IP, fallback port, localhost, dev)', wrong.length === 0, wrong.map((w) => w[0]).join(', '));
  at('http://192.168.1.100:47804/', true);
  const listing = { address: null, port: 47804 } as unknown as Parameters<typeof lan.roomUrl>[0];
  check('joining: own room → this server, remote room → its real IP and port', lan.roomUrl(listing) === 'ws://192.168.1.100:47804/play' && lan.roomUrl({ ...listing, address: '192.168.1.55', port: 47802 }) === 'ws://192.168.1.55:47802/play');
  const good: [string, string][] = [
    ['192.168.1.100', 'http://192.168.1.100:47800/'],
    [' http://10.0.0.5:47802/ ', 'http://10.0.0.5:47802/'],
    ['my-pc.local:47800', 'http://my-pc.local:47800/'],
  ];
  const badIn = ['', 'https://192.168.1.1', '8.8.8.8', 'evil.com', '192.168.1', '192.168.1.300', '192.168.1.1:99999', 'javascript:alert(1)', '192.168.1.1/../x', 'user@192.168.1.1'];
  check('web address field accepts only local addresses', good.every(([i, o]) => lan.lanUrl(i) === o) && badIn.every((i) => lan.lanUrl(i) === null), badIn.filter((i) => lan.lanUrl(i) !== null).join(', '));
  const self2 = { port: 47804, interfaces: [{ name: 'vEthernet', address: '172.20.0.1', virtual: true }, { name: 'Wi-Fi', address: '192.168.1.9', virtual: false }] } as unknown as Parameters<typeof lan.shareAddress>[0];
  check('shared address / QR: real adapter before virtual ones, never localhost', lan.shareAddress(self2) === '192.168.1.9:47804' && lan.shareAddress(null) === null);

  // ---- failures must end, not hang
  const { net: session } = await import('../../src/net/session');
  let t0 = Date.now();
  session.join('ws://127.0.0.1:47999/play', 'abcdef12', profile('X'));
  check('closed port → clear error', (await until(() => session.view.phase === 'ended', 15000)) && session.view.fatal?.code === 'unreachable', `${Date.now() - t0} ms`);
  session.dismiss();
  t0 = Date.now();
  session.join('ws://10.255.255.1:47800/play', 'abcdef12', profile('X'));
  check('unreachable IP → clear error within the time limit', (await until(() => session.view.phase === 'ended', 20000)) && session.view.fatal?.code === 'unreachable', `${Date.now() - t0} ms`);
  session.dismiss();
  const mute = net.createServer(() => {}).listen(47998, '127.0.0.1');
  t0 = Date.now();
  session.join('ws://127.0.0.1:47998/play', 'abcdef12', profile('X'));
  check('a server that accepts but never answers → clear error', (await until(() => session.view.phase === 'ended', 20000)) && session.view.fatal?.code === 'unreachable', `${Date.now() - t0} ms`);
  session.dismiss();
  mute.close();
}

async function testLobby(srv: RunningServer) {
  console.log('\n[2] Lobby: 8 players, full room, private code, ready / start, kick, leave, host migration');
  const host = await new Bot(srv.port, 'Host').create({ name: 'Lobby test', maxPlayers: 8 });
  check('room created, creator is host', host.id === 0 && host.last('welcome')!.room.hostId === 0);
  const others: Bot[] = [];
  for (let i = 1; i < 8; i++) {
    const b = new Bot(srv.port, `P${i}`);
    const w = await b.join(host.roomId);
    if (w?.t === 'welcome') others.push(b);
  }
  check('7 more players join (8/8)', others.length === 7);
  await sleep(150);
  check('everybody receives the lobby state with 8 players', [host, ...others].every((b) => b.last('room')?.room.players.length === 8));
  check('players are told who joined', host.msgs.filter((m) => m.t === 'notice' && m.key === 'joined').length === 7);

  const ninth = new Bot(srv.port, 'Ninth');
  const e9 = await ninth.join(host.roomId);
  check('9th player is refused: room full', e9?.t === 'error' && e9.code === 'roomFull');

  // one seat per player (the profile id, not the name)
  const twin = new Bot(srv.port, 'P1 again');
  twin.uid = others[0].uid;
  const dup = await twin.join(host.roomId);
  check('the same player cannot join a room twice (second window)', dup?.t === 'error' && dup.code === 'duplicate');
  others[2].kill();
  await until(() => host.last('room')?.room.players.find((p) => p.id === others[2].id)?.status === 'reconnecting', 3000);
  const reopened = new Bot(srv.port, 'P3 reopened');
  reopened.uid = others[2].uid;
  const w3 = await reopened.join(host.roomId);
  await sleep(150);
  check('a dropped player who joins again gets the old seat back, not a second one', w3?.t === 'welcome' && w3.you === others[2].id && host.last('room')!.room.players.length === 8 && host.last('room')!.room.players.find((p) => p.id === w3.you)?.status === 'online');
  others[2] = reopened;

  let from = host.msgs.length;
  host.cmd('start');
  const notReady = await host.waitFor((m) => m.t === 'error', 3000, from);
  check('start refused while players are not ready', notReady?.t === 'error' && notReady.code === 'notReady', notReady?.t === 'error' ? notReady.detail : '');

  from = others[0].msgs.length;
  others[0].cmd('start');
  const nh = await others[0].waitFor((m) => m.t === 'error', 3000, from);
  check('only the host may start', nh?.t === 'error' && nh.code === 'notHost');

  // replayed command (same n) is ignored
  others[1].send({ t: 'ready', n: 1, v: true });
  others[1].send({ t: 'ready', n: 1, v: false });
  await sleep(200);
  check('replayed command with the same sequence number is ignored', host.last('room')!.room.players.find((p) => p.id === others[1].id)!.ready === true);

  // kick
  from = others[6].msgs.length;
  host.cmd('kick', { id: others[6].id });
  check('kicked player is told and disconnected', !!(await others[6].waitFor((m) => m.t === 'kicked', 3000, from)) && (await until(() => others[6].closed, 2000)));
  const back = await new Bot(srv.port, 'P7again').join(host.roomId);
  check('kicked player cannot come straight back (same address)', back?.t === 'error' && back.code === 'kicked');

  // leave
  others[5].send({ t: 'leave' });
  await until(() => host.last('room')?.room.players.length === 6, 2000);
  check('leaving player is removed from the lobby', host.last('room')!.room.players.length === 6);

  // host migration
  host.send({ t: 'leave' });
  const nm = await others[0].waitFor((m) => m.t === 'notice' && m.key === 'newHost', 3000);
  await sleep(150);
  check('host leaves → the longest-present player becomes host', !!nm && others[0].last('room')!.room.hostId === others[0].id);

  // private room + code
  const ph = await new Bot(srv.port, 'Priv').create({ name: 'Secret', private: true });
  const code = ph.last('welcome')!.room.code;
  check('private room: host gets a 4-digit code', !!code && /^\d{4}$/.test(code));
  const wrong = await new Bot(srv.port, 'Guess').join(ph.roomId, code === '0000' ? '1111' : '0000');
  check('wrong code is refused', wrong?.t === 'error' && wrong.code === 'wrongCode');
  const right = await new Bot(srv.port, 'Friend').join(ph.roomId, code);
  check('right code is accepted', right?.t === 'welcome');
  check('code is only sent to the host', right?.t === 'welcome' && right.room.code === undefined);

  // settings: host only, validated
  ph.cmd('settings', { s: { ...SETTINGS, name: '<b>x</b>‮ evil', maxPlayers: 99, laps: 50, mapId: 'nope' } });
  await sleep(200);
  const st = ph.last('room')!.room.settings;
  check('settings are sanitised by the host (bad values replaced)', st.maxPlayers === 4 && st.laps === 3 && st.mapId === 'tashkent' && !st.name.includes('‮'), JSON.stringify(st));
  for (const b of [ph, ...others.slice(0, 5)]) b.close();
}

/** a picture file of `bytes` bytes as the game keeps it (only its first bytes matter to the host) */
const picture = (bytes: number) =>
  `data:image/webp;base64,${Buffer.concat([Buffer.from('RIFF\x00\x00\x00\x00WEBP', 'latin1'), crypto.randomBytes(bytes - 12)]).toString('base64')}`;

async function testLooks(srv: RunningServer) {
  console.log('\n[2b] Profile looks and own photos: what the host passes on, and to whom');
  const stats = { races: 120, wins: 45, hits: 900, km: 640, story: 12 };
  const host = new Bot(srv.port, 'Looks');
  host.looks = { level: 40, nameStyle: 'rainbow', cardStyle: 'galaxy', photo: 'driver3', stats };
  await host.create({ name: 'Looks', maxPlayers: 6 });
  check('the host says that it passes photos on', host.last('welcome')?.photos === true);
  const guest = new Bot(srv.port, 'Guest');
  guest.looks = { level: 2, nameStyle: 'vip', cardStyle: 'gold', photo: '<img>', stats: { races: 3, wins: 90, hits: -4, km: 'far', story: 1e9 } };
  await guest.join(host.roomId);
  const seen = (by: Bot, of: Bot) => by.last('room')?.room.players.find((p) => p.id === of.id);
  await until(() => !!seen(host, guest) && !!seen(guest, host), 2000);
  const h = seen(guest, host);
  check('styles, photo and numbers of a player reach the others', h?.nameStyle === 'rainbow' && h.cardStyle === 'galaxy' && h.photo === 'driver3' && JSON.stringify(h.stats) === JSON.stringify(stats), JSON.stringify(h?.stats));
  const g = seen(host, guest);
  check('styles above the player\'s level and broken values are not passed on', !!g && g.nameStyle === 'plain' && g.cardStyle === 'classic' && g.photo === undefined && JSON.stringify(g.stats) === JSON.stringify({ races: 3, wins: 3, hits: 0, km: 0, story: 100 }), JSON.stringify(g && [g.nameStyle, g.cardStyle, g.photo, g.stats]));

  // the player's own photo
  const photos = (b: Bot, from = 0) => b.msgs.slice(from).flatMap((m) => (m.t === 'photo' ? [m] : []));
  const first = picture(6000);
  guest.photo(first);
  await until(() => photos(host).length > 0, 2000);
  await sleep(150);
  const got = photos(host);
  check('a photo sent in pieces arrives whole and unchanged', got.length === 1 && got[0].player === guest.id && got[0].photo.data === first && got[0].photo.id === photoIdOf(first), `${Math.ceil(first.length / PHOTO_PIECE)} pieces, ${first.length} characters`);
  check('the sender does not get it back', photos(guest).length === 0);
  guest.photo(first);
  await sleep(250);
  check('the same photo is not passed on twice', photos(host).length === 1);
  const late = new Bot(srv.port, 'Late');
  await late.join(host.roomId);
  await until(() => photos(late).length > 0, 2000);
  check('a player who comes later gets the photos of the others', photos(late).length === 1 && photos(late)[0].photo.data === first && photos(late)[0].player === guest.id);
  const from = late.msgs.length;
  late.kill();
  await until(() => host.last('room')?.room.players.find((p) => p.id === late.id)?.status === 'reconnecting', 3000);
  const again = await late.resume();
  await until(() => photos(late, from).length > 0, 2000);
  check('after a lost connection the photos come again', again?.t === 'welcome' && photos(late, from).length === 1 && photos(late, from)[0].photo.data === first);

  // the largest photo, in place of the first one
  const second = picture(Math.floor((PHOTO_MAX - 24) / 4) * 3);
  guest.photo(second);
  check('a new photo of the largest size replaces the old one', (await until(() => photos(host).length > 1, 2000)) && photos(host)[1].photo.data === second, `${second.length} of ${PHOTO_MAX} characters`);

  // nothing else gets through
  const before = photos(host).length;
  const third = picture(6000);
  const id = photoIdOf(third);
  const piece = (i: number, of = 3) => guest.cmd('photo', { id, i, of, d: third.slice(i * PHOTO_PIECE, (i + 1) * PHOTO_PIECE) });
  guest.photo(third, photoIdOf(first)); // the id of another picture
  piece(0);
  piece(2); // one is missing
  piece(1);
  piece(1);
  piece(2); // without the first one
  for (const bad of [`data:text/html;base64,${'PHNjcmlwdD4'.repeat(8)}`, `data:image/svg+xml;base64,${'PHN2Zz48'.repeat(8)}`, `data:image/webp;base64,${'PHNjcmlw'.repeat(8)}`, 'https://example.com/photo.webp']) guest.photo(bad);
  guest.cmd('photo', { id, i: 0, of: 999, d: 'x' });
  guest.cmd('photo', { id, i: 0, of: 1, d: 'x'.repeat(PHOTO_PIECE + 1) });
  guest.cmd('photo', { id: null, i: 'a', of: {}, d: 7 });
  await sleep(300);
  check('a wrong id, missing pieces and files that are not pictures reach nobody', photos(host).length === before && !guest.closed, `${photos(host).length - before} passed on`);
  guest.photo(third);
  check('the next proper photo still arrives', (await until(() => photos(host).length > before, 2000)) && photos(host)[before].photo.data === third);

  guest.send({ t: 'leave' });
  await until(() => host.last('room')?.room.players.length === 2, 2000);
  const after = new Bot(srv.port, 'After');
  await after.join(host.roomId);
  await sleep(250);
  check('the photo of a player who left is gone', photos(after).length === 0);
  for (const b of [after, late, host]) b.close();
}

async function testRace(srv: RunningServer) {
  console.log('\n[3] 8-player race: countdown, snapshots, checkpoints, laps, finish order, results');
  const host = await new Bot(srv.port, 'R0').create({ name: 'Race', maxPlayers: 8, laps: 1, mapId: 'tashkent' });
  const bots = [host];
  for (let i = 1; i < 8; i++) {
    const b = new Bot(srv.port, `R${i}`);
    await b.join(host.roomId);
    bots.push(b);
  }
  const match = await startMatch(host, bots.slice(1));
  check('match loads with 8 players on a shared grid', match.roster.length === 8 && new Set(match.roster.map((r) => r.slot)).size === 8);
  const go = host.last('go')!.at;
  check('everybody gets the same green-light time', bots.every((b) => b.last('go')?.at === go));

  // wait for the green light, then race; speeds decide the finishing order
  await until(() => performance.now() >= go, 6000);
  const cpu0 = process.cpuUsage();
  const t0 = performance.now();
  bots.forEach((b) => {
    b.snaps = 0;
    b.snapBytes = 0;
    b.jsonBytes = 0;
  });
  const speeds = bots.map((_, i) => 70 - i * 1.5);
  let cheatChecked = false;
  await drive(
    bots,
    match,
    speeds,
    () => bots.every((b) => !!b.last('results')),
    90000,
    (ms) => {
      if (!cheatChecked && ms > 3000) {
        cheatChecked = true;
        cheat(bots[7]);
      }
    },
  );
  const secs = (performance.now() - t0) / 1000;
  const cpu = process.cpuUsage(cpu0);
  const res = host.last('results');
  check('race ends with results for everybody', bots.every((b) => !!b.last('results')));
  const order = res?.rows.map((r) => r.name).join(',');
  check('finish order follows the real driving (host-authoritative)', order === 'R0,R1,R2,R3,R4,R5,R6,R7', order);
  check('finish times are increasing and positive', !!res && res.rows.every((r, i) => r.time !== null && r.time > 0 && (i === 0 || r.time >= res.rows[i - 1].time!)));
  const st = host.standings.get(host.id);
  check('checkpoints were counted along the lap', !!st && st.cp >= NET.CHECKPOINTS, `cp=${st?.cp}`);
  check('every client received the other 7 cars in snapshots', bots.every((b) => [...Array(8).keys()].filter((id) => id !== b.id).every((id) => b.seenCars.has(id))));
  const kbps = bots.map((b) => (b.snapBytes + b.jsonBytes) / secs / 1024);
  const hz = bots[0].snaps / secs;
  check('snapshot rate ≈ 20 Hz', hz > 15 && hz < 22, `${hz.toFixed(1)} Hz`);
  check('download per client stays small', Math.max(...kbps) < 12, `${Math.max(...kbps).toFixed(2)} KB/s per client (8 cars)`);
  const cpuMs = (cpu.user + cpu.system) / 1000;
  console.log(`     ℹ test process CPU (host server + 8 scripted clients): ${((cpuMs / (secs * 1000)) * 100).toFixed(1)}% of one core over ${secs.toFixed(1)} s`);
  await sleep(200);
  check('room goes back to the lobby after the match', host.last('room')?.room.status === 'lobby');
  check('ready flags reset for the next match', host.last('room')!.room.players.filter((p) => !p.host).every((p) => !p.ready));
  for (const b of bots) b.close();

  async function cheat(b: Bot) {
    // teleport 300 m ahead: rejected and corrected; progress must not jump
    const before = b.standings.get(b.id)?.progress ?? 0;
    const from = b.msgs.length;
    const saved = { ...b.s };
    const p = trackFor(match.mapId).pointAt(trackFor(match.mapId).project(b.s.x, b.s.z).d + 300, 0);
    b.s.x = p.x;
    b.s.z = p.z;
    b.sendState();
    const corr = await b.waitFor((m) => m.t === 'correct', 2000, from);
    Object.assign(b.s, saved);
    await sleep(400);
    const after = b.standings.get(b.id)?.progress ?? 0;
    check('teleport is rejected with a correction', !!corr);
    check('rejected teleport gives no progress', after - before < 60, `progress +${(after - before).toFixed(1)} m`);
    // impossible speed
    const f2 = b.msgs.length;
    b.s.speed = 500;
    b.sendState();
    b.s.speed = saved.speed;
    await sleep(500);
    check('impossible speed is rejected', !!(await b.waitFor((m) => m.t === 'correct', 1500, f2)));
  }
}

async function testCombat(srv: RunningServer) {
  console.log('\n[4] Combat over the network: clients only ask, the host decides, everybody sees the same result');
  const host = await new Bot(srv.port, 'K0').create({ name: 'Combat', maxPlayers: 2, laps: 3, mapId: 'tashkent', mode: 'combat', items: true });
  const guest = new Bot(srv.port, 'K1');
  await guest.join(host.roomId);
  const match = await startMatch(host, [guest]);
  check('a Combat Race starts in the combat mode', match.mode === 'combat');
  await until(() => performance.now() >= host.last('go')!.at, 6000);
  const track = trackFor(match.mapId);
  const L = track.length;
  const spots = pickupSpots(track);
  const bots = [host, guest];
  // both cars drive along the road; `want` is the lateral position the driver steers towards
  const lanes = bots.map((b) => {
    const e = match.roster.find((r) => r.id === b.id)!;
    const g = gridSpot(track, e.slot, match.roster.length, false);
    return { d: g.d, lat: g.lat, want: g.lat, speed: 25 };
  });
  let driving = true;
  const csFrom = guest.msgs.length;
  const t0 = performance.now();
  const loop = (async () => {
    let last = performance.now();
    let next = last + 50;
    while (driving) {
      await sleep(Math.max(0, next - performance.now()));
      next += 50;
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      bots.forEach((b, i) => {
        const l = lanes[i];
        l.d += l.speed * dt;
        l.lat += Math.max(-6 * dt, Math.min(6 * dt, l.want - l.lat));
        const p = track.pointAt(l.d, l.lat);
        Object.assign(b.s, { x: p.x, z: p.z, y: track.levelAt(track.project(p.x, p.z)), heading: p.heading, speed: l.speed, vx: Math.sin(p.heading) * l.speed, vz: Math.cos(p.heading) * l.speed, flags: 1 });
        b.sendState(now);
      });
    }
  })();
  const gap = () => lanes[1].d - lanes[0].d; // > 0: the guest is ahead
  /** whether `b` is straight ahead of `a`, in the line of a straight shot (well inside its hit radius) */
  const inLine = (a: { x: number; z: number; heading: number }, b: { x: number; z: number }) => {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const along = dx * Math.sin(a.heading) + dz * Math.cos(a.heading);
    const side = dx * Math.cos(a.heading) - dz * Math.sin(a.heading);
    return along > 8 && along < 45 && Math.abs(side) < 0.8;
  };
  const hitsOn = (b: Bot, from: number, pred: (e: CombatEvent) => boolean) => b.events(from).filter((e) => e.type === 'hit' && pred(e));
  let seq = 0;
  try {
    await sleep(800);
    // ---- nothing collected yet: the request is refused
    let from = guest.msgs.length;
    host.cmd('use', { slot: 0, dir: 1, seq: ++seq });
    await guest.waitFor((m) => m.t === 'ce' && m.ev.some((e) => e.src === host.id && (e.type === 'deny' || e.type === 'use')), 2000, from);
    const deny = guest.events(from).find((e) => e.src === host.id && e.type === 'deny');
    check('using an empty slot is refused by the host', deny?.why === 'empty' && !guest.events(from).some((e) => e.type === 'use'), deny ? `why=${deny.why}` : 'no answer');

    // ---- a wall hit: the damage comes from the host's rules, not from the client
    from = guest.msgs.length;
    host.cmd('impact', { what: 'wall', speed: 30 });
    await guest.waitFor((m) => m.t === 'ce' && m.ev.some((e) => e.type === 'hit' && e.dst === host.id), 2000, from);
    const wall = hitsOn(guest, from, (e) => e.dst === host.id);
    check('a wall impact costs health computed by the host (30 m/s → 9.6)', wall.length === 1 && wall[0].dmg === 9.6 && wall[0].kind === 'environment', `dmg=${wall[0]?.dmg}`);
    host.cmd('impact', { what: 'wall', speed: 30 }); // again at once: one impact, one report
    host.cmd('impact', { what: 'wall', speed: 900 }); // faster than the car can go
    if (!track.gap || track.ahead(lanes[0].d, track.gap.gapStart) > 200) host.cmd('impact', { what: 'fall', speed: 20 }); // nowhere near the chasm
    await sleep(500);
    check('repeated, impossible and invented impacts are ignored', hitsOn(guest, from, (e) => e.dst === host.id).length === 1);

    // ---- two cars touching: one contact hurts both once, even though both clients report it
    lanes[1].want = lanes[0].lat + 3;
    await until(() => Math.abs(gap()) < 6, 3000);
    from = guest.msgs.length;
    host.cmd('bump', { other: guest.id, rel: 20 });
    guest.cmd('bump', { other: host.id, rel: 20 });
    await sleep(600);
    const touch = hitsOn(guest, from, (e) => e.kind === 'collision');
    check('a contact hurts both cars once, reported by both clients', touch.length === 2 && new Set(touch.map((e) => e.dst)).size === 2 && touch.every((e) => e.dmg === 14.3), touch.map((e) => `${e.dst}:${e.dmg}`).join(' '));
    // the guest falls back 60 m: a contact claimed now is a lie
    lanes[1].speed = 5;
    await until(() => gap() < -60, 8000);
    lanes[1].speed = 25;
    from = guest.msgs.length;
    host.cmd('bump', { other: guest.id, rel: 20 });
    await sleep(500);
    check('a contact with a car 60 m away is refused', hitsOn(guest, from, (e) => e.kind === 'collision').length === 0, `gap ${gap().toFixed(0)} m`);
    lanes[1].want = lanes[0].want = 0;

    // ---- pickups: the host steers through the one it wants, as a driver who sees the icons does
    lanes[0].speed = 35;
    lanes[1].speed = 33;
    const ATTACK: AbilityId[] = ['shunt', 'barge', 'bolt'];
    let attack: AbilityId | null = null;
    let picked = 0;
    for (let row = 0; row < 5 && !attack; row++) {
      const dn = ((lanes[0].d % L) + L) % L;
      const r = track.itemRows.map((d, i) => ({ i, ahead: track.ahead(dn, d) })).filter((x) => x.ahead > 90).sort((a, b) => a.ahead - b.ahead)[0];
      const k = host.pickups;
      const ids = [0, 1, 2].map((j) => r.i * 3 + j);
      const best = [...ids].sort((a, b) => {
        const ra = ATTACK.indexOf(ABILITY_IDS[k[a]] as AbilityId);
        const rb = ATTACK.indexOf(ABILITY_IDS[k[b]] as AbilityId);
        return (ra < 0 ? 9 : ra) - (rb < 0 ? 9 : rb);
      })[0];
      lanes[0].want = spots[best].lat;
      // the guest keeps to another lane so it takes nothing from the host
      lanes[1].want = spots[best].lat > 0 ? -spots[best].lat : 9;
      const rowD = track.itemRows[r.i];
      from = guest.msgs.length;
      const passed = await until(() => {
        const x = ((lanes[0].d % L) + L) % L;
        const a = track.ahead(rowD, x);
        return a > 8 && a < L / 2;
      }, 20000);
      await sleep(300);
      const pk = guest.events(from).find((e) => e.type === 'pickup' && e.src === host.id);
      if (passed && pk) {
        picked++;
        if (ATTACK.includes(pk.ability!)) attack = pk.ability;
      }
    }
    check('driving through a pickup fills a slot (seen by both players)', picked > 0 && !!host.combat(host.id)?.slots.some((x) => !!x));
    check('the host got an attack ability to test with', !!attack, String(attack));
    if (attack) {
      // ---- position the target the way each attack needs it
      if (attack === 'shunt') {
        lanes[1].speed = 55;
        lanes[1].want = lanes[0].want;
        await until(() => gap() > 35, 10000);
      } else if (attack === 'bolt') {
        lanes[1].speed = 50;
        lanes[1].want = lanes[0].want;
        await until(() => gap() > 12, 10000);
      } else {
        lanes[1].speed = 50;
        lanes[1].want = lanes[0].want + 4;
        await until(() => gap() > -3, 10000);
      }
      lanes[1].speed = lanes[0].speed;
      await sleep(400);
      // a bolt flies straight: on a bend it passes the car ahead. It is fired when that car is in its line
      if (attack === 'bolt') await until(() => inLine(host.s, guest.s), 20000);
      const slot = host.combat(host.id)!.slots.findIndex((x) => x?.ability === attack);
      const hpBefore = guest.combat(guest.id)!.hp;
      const scoreBefore = host.combat(host.id)!.score;
      from = guest.msgs.length;
      const hFrom = host.msgs.length;
      const useSeq = ++seq;
      host.cmd('use', { slot, dir: 1, seq: useSeq });
      await guest.waitFor((m) => m.t === 'ce' && m.ev.some((e) => e.type === 'hit' && e.src === host.id && e.dst === guest.id), 5000, from);
      const used = guest.events(from).find((e) => e.type === 'use' && e.src === host.id);
      const hit = hitsOn(guest, from, (e) => e.src === host.id && e.dst === guest.id)[0];
      check(`the host fires ${attack} (both players are told)`, used?.ability === attack && host.events(hFrom).some((e) => e.type === 'use' && e.src === host.id));
      check(`${attack} hits the other car: damage decided by the host`, !!hit && (hit.dmg ?? 0) > 0, hit ? `dmg=${hit.dmg} hp=${hit.hp}` : 'no hit');
      await sleep(400);
      const hpAfter = guest.combat(guest.id)!.hp;
      const scoreAfter = host.combat(host.id)!.score;
      check('the victim loses that health in the combat state', hpAfter < hpBefore, `${hpBefore} → ${hpAfter}`);
      check('the attacker scores for the hit', scoreAfter > scoreBefore && (host.standings.get(host.id)?.points ?? 0) > 0, `${scoreBefore} → ${scoreAfter}`);
      // the same request again (same number): used once only
      from = guest.msgs.length;
      host.cmd('use', { slot, dir: 1, seq: useSeq });
      await sleep(400);
      check('a repeated request is not used twice', !guest.events(from).some((e) => e.type === 'use' && e.src === host.id));
    }
    // a client cannot send results of its own: there is no message for it, and invented ones change nothing
    from = guest.msgs.length;
    host.send({ t: 'ce', ev: [{ id: 9999, type: 'hit', src: host.id, dst: guest.id, dmg: 100 }] });
    host.cmd('hit', { owner: host.id, shot: 1, kind: 'missile' });
    await sleep(300);
    check('events sent by a client are ignored', !guest.events(from).some((e) => e.id === 9999 || (e.type === 'hit' && e.dmg === 100)));
    const secs = (performance.now() - t0) / 1000;
    const cs = guest.msgs.slice(csFrom).filter((m) => m.t === 'cs').length;
    check('combat snapshots arrive ≈ 10 times a second', cs / secs > 8 && cs / secs < 12, `${(cs / secs).toFixed(1)} /s`);
    check('both players received exactly the same combat events', JSON.stringify(host.events()) === JSON.stringify(guest.events()), `${guest.events().length} events`);
  } finally {
    driving = false;
    await loop;
    host.close();
    guest.close();
  }
}

async function testReconnect(srv: RunningServer) {
  console.log('\n[5] Disconnection during a race, reconnection, grace timeout, room close');
  const host = await new Bot(srv.port, 'C0').create({ name: 'Drops', maxPlayers: 4, laps: 5 });
  const b1 = new Bot(srv.port, 'C1');
  const b2 = new Bot(srv.port, 'C2');
  await b1.join(host.roomId);
  await b2.join(host.roomId);
  const match = await startMatch(host, [b1, b2]);
  await until(() => performance.now() >= host.last('go')!.at, 6000);
  let driving = true;
  const loop = drive([host, b1, b2], match, [40, 40, 40], () => !driving, 60000);
  await sleep(1500);

  // Wi-Fi off: the socket just dies
  b1.kill();
  const dropped = await host.waitFor((m) => m.t === 'notice' && m.key === 'dropped', 3000);
  check('others are told when a player drops', !!dropped);
  await until(() => host.standings.get(b1.id)?.status === 'reconnecting', 2000);
  check('standings mark the player as reconnecting', host.standings.get(b1.id)?.status === 'reconnecting');

  await sleep(1500);
  const before = b1.msgs.length;
  const w = await b1.resume();
  const load = await b1.waitFor((m) => m.t === 'load', 3000, before);
  check('reconnect with the session token is accepted', w?.t === 'welcome' && w.you === b1.id);
  check('rejoined player gets the running match with its last position', load?.t === 'load' && !!load.match.resume && load.match.goAt !== undefined);
  await until(() => host.standings.get(b1.id)?.status === 'online', 3000);
  check('player is back online for everybody', host.standings.get(b1.id)?.status === 'online');

  // a second player never comes back: removed after the grace period
  b2.kill();
  const t0 = Date.now();
  const left = await host.waitFor((m) => m.t === 'left' && m.id === b2.id, NET.RECONNECT_GRACE_MS + 4000);
  check('a player who does not return is removed after the grace period', !!left, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const late = new Bot(srv.port, 'C2');
  late.roomId = host.roomId;
  late.token = b2.token;
  const exp = await late.resume();
  check('reconnecting after the grace period is refused', exp?.t === 'error' && exp.code === 'sessionExpired');
  const latejoin = await new Bot(srv.port, 'Late').join(host.roomId);
  check('new players cannot join a running race', latejoin?.t === 'error' && latejoin.code === 'inProgress');

  // the host closes the room
  driving = false;
  await loop;
  const f = b1.msgs.length;
  host.cmd('close');
  const closed = await b1.waitFor((m) => m.t === 'closed', 3000, f);
  check('host closes the room → players are told', closed?.t === 'closed' && closed.reason === 'host');
  check('room is removed from the host', !srv.manager.get(host.roomId));
}

async function testRobustness(srv: RunningServer) {
  console.log('\n[6] Malformed / hostile traffic');
  const b = new Bot(srv.port, 'X');
  await b.open();
  b.ws.send('{not json');
  b.ws.send(JSON.stringify({ t: 'hello', game: 'OtherGame', proto: 1 }));
  const e = await b.waitFor((m) => m.t === 'error');
  check('foreign game id is refused', e?.t === 'error' && e.code === 'badMessage');

  const c = new Bot(srv.port, 'Y');
  await c.open();
  c.ws.send('x'.repeat(NET.MAX_MESSAGE_BYTES + 10));
  check('oversized message closes the connection', await until(() => c.closed, 2000), `code ${c.closeCode}`);

  const d = new Bot(srv.port, 'Z');
  await d.open();
  await sleep(NET.HELLO_TIMEOUT_MS + 500);
  check('socket without a hello is dropped', d.closed);

  const h = await new Bot(srv.port, 'H').create({ name: 'Flood' });
  for (let i = 0; i < 400; i++) h.send({ t: 'ready', n: i + 1, v: true });
  h.ws.send(new Uint8Array([1, 2, 3]));
  await sleep(500);
  check('flooding is rate limited and the host survives', srv.manager.get(h.roomId) !== undefined);
  h.close();
}

async function testRating(srv: RunningServer) {
  console.log('\n[6b] The rating of this network');
  // asked by a page that another computer of this network serves
  await testRatingServer(check, `http://127.0.0.1:${srv.port}/api/rating`, 'http://192.168.1.50:47800');
  const website = await fetch(`http://127.0.0.1:${srv.port}/api/rating?board=all`, { headers: { origin: 'https://example.org' } });
  check('a website gets no answer from here', website.status === 403);

  // it outlives the server
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmr-rating-'));
  const ratingFile = path.join(dir, 'data', 'rating.json');
  const ask = async (s: RunningServer, init?: RequestInit) => (await (await fetch(`http://127.0.0.1:${s.port}/api/rating${init ? '' : '?board=race/miami/easy'}`, init)).json()) as { rows?: { name: string; v: number }[] };
  const open = () => startServer({ port: 47890, udpPort: 47891, host: '127.0.0.1', ratingFile });
  try {
    let s = await open();
    await ask(s, { method: 'POST', body: JSON.stringify({ key: 'ab'.repeat(16), who: { name: 'Dana', level: 1, avatar: '' }, runs: [{ b: 'race/miami/easy', v: 71_000, at: Date.now() }] }) });
    await s.close();
    s = await open();
    const kept = (await ask(s)).rows;
    check('results are still there after the server was started again', kept?.length === 1 && kept[0].name === 'Dana' && kept[0].v === 71_000, JSON.stringify(kept));
    await s.close();
    fs.writeFileSync(ratingFile, '{ "people": [[');
    s = await open();
    check('a damaged file does not stop the server, and is kept aside', (await ask(s)).rows?.length === 0 && fs.readdirSync(path.dirname(ratingFile)).some((f) => f.includes('damaged')));
    await s.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function testBrowserSession(srv: RunningServer) {
  console.log('\n[7] Browser session code (src/net) against the real host');
  const store = new Map<string, string>();
  Object.assign(globalThis, {
    window: globalThis,
    sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
  });
  const { net } = await import('../../src/net/session');
  const host = await new Bot(srv.port, 'Web host').create({ name: 'Browser test', laps: 1 });
  const mine = picture(7000);
  const theirs = picture(9000);
  host.photo(theirs);
  net.setPhoto(mine); // set before there is a room, as the game does
  net.join(`ws://127.0.0.1:${srv.port}/play`, host.roomId, profile('Browser'));
  check('session reaches the lobby', await until(() => net.view.phase === 'lobby' && !!net.view.room, 4000));
  check('my photo goes to the room by itself', (await until(() => !!host.last('photo'), 3000)) && host.last('photo')!.photo.data === mine && host.last('photo')!.player === net.view.you);
  check('the photos of the others are there to be shown', (await until(() => !!net.view.photos[host.id], 3000)) && net.view.photos[host.id].data === theirs);
  check('clock sync: round trip measured', await until(() => net.view.rtt >= 0, 4000), `rtt ${net.view.rtt} ms`);
  net.setReady(true);
  await sleep(2300);
  host.cmd('start');
  check('session switches to the race on "load"', await until(() => net.view.phase === 'race' && !!net.link, 4000));
  const link = net.link!;
  link.loaded();
  host.cmd('loaded');
  check('go time arrives', await until(() => link.goAt !== null, 4000));
  check('host clock offset is sane', Math.abs(link.now() - performance.now()) < 50, `${(link.now() - performance.now()).toFixed(1)} ms`);
  // the scripted host drives; the browser link must interpolate it smoothly
  const match = host.last('load')!.match;
  const out = newCarState();
  let samples = 0;
  let maxJump = 0;
  let prevX = NaN;
  let prevZ = NaN;
  const track = trackFor(match.mapId);
  await until(() => performance.now() >= link.goAt!, 6000);
  const loop = drive([host], match, [40], () => false, 2500, () => {
    if (link.sampleRemote(host.id, out)) {
      samples++;
      if (!Number.isNaN(prevX)) maxJump = Math.max(maxJump, Math.hypot(out.x - prevX, out.z - prevZ));
      prevX = out.x;
      prevZ = out.z;
    }
  });
  // the local car (the "browser") sends its state through the link
  const spot = gridSpot(track, match.roster.find((r) => r.id === net.view.you)!.slot, 2, false);
  const s = newCarState();
  Object.assign(s, { x: spot.x, z: spot.z, heading: spot.heading });
  const t0 = performance.now();
  while (performance.now() - t0 < 2000) {
    s.t = performance.now();
    link.pushLocal(s);
    await sleep(16);
  }
  await loop;
  check('remote car is interpolated every frame', samples > 30, `${samples} samples`);
  check('interpolated movement has no big jumps', maxJump < 4, `max ${maxJump.toFixed(2)} m per 50 ms at 40 m/s`);
  check('a standing car sends only keyframes (no flooding)', link.packetsSent <= 4, `${link.packetsSent} packets in 2 s`);
  net.leave();
  await sleep(200);
  check('leaving resets the session', net.view.phase === 'idle' && Object.keys(net.view.photos).length === 0);
  host.close();
}

// ------------------------------------------------------------------------------------------ main
const main = async () => {
  console.log(`RMR_race LAN tests — protocol ${PROTOCOL_VERSION}`);
  await testDiscovery();
  await testFirewall();
  const srv = await startServer({ port: 47930, udpPort: 47931 });
  try {
    await testLobby(srv);
    await testLooks(srv);
    await testRace(srv);
    await testCombat(srv);
    await testReconnect(srv);
    await testRobustness(srv);
    await testRating(srv);
    await testBrowserSession(srv);
    await testBrowserFirst();
  } finally {
    const shut = await new Bot(srv.port, 'S').create({ name: 'Shutdown' });
    await srv.close();
    await sleep(100);
    check('server shutdown closes rooms for their players', shut.last('closed')?.reason === 'shutdown');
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
