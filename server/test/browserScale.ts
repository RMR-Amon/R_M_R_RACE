/**
 * Browser scale test (npm run test:browser:scale, needs "npm run build" and Chrome or Edge).
 *
 * The real game in a real browser is the organizer of a LAN room; the other players are scripted
 * WebSocket clients from their own addresses (see harness.ts). Measures what a full room costs the
 * browser — draw calls, triangles, frame rate — at 2 and 20 cars, and records screenshots of the
 * 20-player lobby and race HUD (RMR_E2E_OUT=<folder>).
 *
 * The browser is headless and renders in software (SwiftShader): frame rates are far below any
 * real GPU and only meaningful relative to each other. Draw calls and triangles are exact.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NET } from '../../src/net/config';
import type { MatchInfo } from '../../src/net/protocol';
import { launchServer } from '../launch';
import { setLogLevel } from '../log';
import { Page, errors, launchBrowser, send, sleep } from './cdp';
import { Bot, check, drive, results } from './harness';

setLogLevel((process.env.RMR_LOG as 'info') ?? 'error');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const distDir = path.join(root, 'dist');
const PORT = 47980;
const UDP = 47981;

interface Frame {
  fps: number;
  calls: number;
  tris: number;
}

/** average renderer load and frame rate over `ms` (all render passes of a frame counted together) */
const MEASURE = (ms: number) => `new Promise(res => {
  const r = window.__game.renderer, info = r.info;
  info.autoReset = false; info.reset();
  let frames = 0, calls = 0, tris = 0; const t0 = performance.now();
  const f = () => {
    calls += info.render.calls; tris += info.render.triangles; info.reset(); frames++;
    if (performance.now() - t0 < ${ms}) requestAnimationFrame(f);
    else { info.autoReset = true; res({ fps: frames / ((performance.now() - t0) / 1000), calls: calls / frames, tris: tris / frames }); }
  };
  requestAnimationFrame(f);
})`;

let nextHost = 60;
const usedRooms = new Set<string>();

async function scenario(quality: 'Low' | 'High', n: number, shots: boolean): Promise<{ start: Frame; spread: Frame }> {
  const A = await Page.open(`A${quality}${n}`, `http://localhost:${PORT}/?debug`);
  const bots: Bot[] = [];
  try {
    await A.waitText('Multiplayer', 20000);
    await A.click('⚙️');
    await A.click(quality);
    await A.click('Close');
    await A.click('Multiplayer');
    await A.waitFor(`!!document.querySelector('#mp-name')`, 20000);
    await A.type('#mp-name', 'Alice');
    await A.click('Create room');
    await A.waitText('Room name');
    // Max players: the largest choice; Laps: 1 (separate clicks: React applies one before the next)
    const pick = (title: string, label: string) =>
      A.eval(`(() => { const h = [...document.querySelectorAll('h3')].find(h => h.textContent.trim() === ${JSON.stringify(title)}); [...h.parentElement.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)}).click(); })()`);
    await pick('Max players', String(NET.MAX_PLAYERS));
    await sleep(100);
    await pick('Laps', '1');
    await sleep(100);
    await A.click('Create room 🚀');
    await A.waitText("Alice's room");
    // the newest room (a previous scenario's room lingers while its closed page is in the reconnect grace)
    const room = [...srvRooms()].filter((r) => r.hostName === 'Alice' && !usedRooms.has(r.id)).pop()!;
    usedRooms.add(room.id);
    check(`${quality}/${n}: the browser's room accepts up to ${NET.MAX_PLAYERS} players`, room.settings.maxPlayers === NET.MAX_PLAYERS);

    for (let i = 1; i < n; i++) {
      const b = new Bot(PORT, `Bot${i}`, `127.0.0.${nextHost++}`);
      await b.join(room.id);
      b.cmd('ready', { v: true });
      bots.push(b);
    }
    await A.waitText(`${n}/${NET.MAX_PLAYERS}`, 8000);
    check(`${quality}/${n}: the lobby in the browser shows ${n}/${NET.MAX_PLAYERS}`, true);
    if (n === NET.MAX_PLAYERS) check(`${quality}/${n}: the lobby shows "Room full"`, await A.has('Room full'));
    if (shots) {
      await sleep(2500); // entrance animations done, pings measured, "joined" toasts gone
      await A.shot(`scale-lobby-${n}.png`);
    }
    await A.waitText('Everybody is ready', 10000);
    await A.click('Start 🏁');

    // the scripted players load instantly
    const loads = await Promise.all(bots.map((b) => b.waitFor((m) => m.t === 'load', 15000)));
    for (const b of bots) b.cmd('loaded');
    const match = (loads[0] as { match: MatchInfo } | undefined)?.match;
    await A.waitFor(`window.__game && window.__game.phase === 'racing'`, 60000, 'green light');
    await A.eval('window.__game.autopilot = true');
    let driving = true;
    const loop = match ? drive(bots, match, bots.map((_, i) => 30 + i * 1.4), () => !driving, 60000, undefined, NET.CLIENT_SEND_HZ) : Promise.resolve();
    await sleep(2500);
    const remote = await A.racers();
    check(`${quality}/${n}: the browser draws all ${n - 1} other players' cars`, remote.filter((r) => r.remote).length === n - 1);
    // right after the start the field is bunched up: the worst case for the mirrors
    const start = await A.eval<Frame>(MEASURE(4000));
    const moving = (await A.racers()).filter((r) => r.remote && Math.abs(r.speed) > 5).length;
    check(`${quality}/${n}: remote cars move in the browser`, moving >= n - 1, `${moving}/${n - 1}`);
    if (shots) await A.shot(`scale-race-${n}.png`);
    // later the field has spread out along the track, as for most of a race
    await sleep(6000);
    const spread = await A.eval<Frame>(MEASURE(4000));
    driving = false;
    await loop;
    return { start, spread };
  } finally {
    for (const b of bots) b.close();
    await send('Page.close', {}, A.session).catch(() => {});
    await sleep(300);
  }
}

let srvRooms: () => Iterable<{ id: string; hostName: string; settings: { maxPlayers: number } }> = () => [];

async function main() {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) throw new Error('run "npm run build" first');
  const { srv } = await launchServer({ port: PORT, udpPort: UDP, distDir, fixedPort: true });
  srvRooms = () => srv.manager.rooms.values();
  const browser = await launchBrowser(['localhost', '127.0.0.1']);
  const table: { q: string; n: number; f: Frame; g: Frame }[] = [];
  try {
    console.log(`\nBrowser scale test (${path.basename(browser.exe)}, software rendering)`);
    for (const q of ['High', 'Low'] as const) {
      for (const n of [2, NET.MAX_PLAYERS]) {
        console.log(`\n[${q} graphics, ${n} players]`);
        const m = await scenario(q, n, q === 'High' && n === NET.MAX_PLAYERS);
        table.push({ q, n, f: m.start, g: m.spread });
      }
    }
    check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.stop();
    await srv.close();
  }
  console.log('\n     graphics | cars | draw calls / frame (start, spread) | triangles / frame (start) | frames/s, software (start, spread)');
  for (const r of table) {
    console.log(
      `     ${r.q.padEnd(8)} | ${String(r.n).padStart(4)} | ${r.f.calls.toFixed(0).padStart(20)}, ${r.g.calls.toFixed(0).padStart(5)} | ${(r.f.tris / 1000).toFixed(0).padStart(22)} k | ${r.f.fps.toFixed(1).padStart(14)}, ${r.g.fps.toFixed(1)}`,
    );
  }
  for (const q of ['High', 'Low']) {
    const [a, b] = table.filter((r) => r.q === q);
    if (a && b) console.log(`     ${q}: each extra car costs ≈ ${((b.f.calls - a.f.calls) / (b.n - a.n)).toFixed(1)} draw calls, ${((b.f.tris - a.f.tris) / (b.n - a.n) / 1000).toFixed(1)} k triangles`);
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.log('FAILED:\n' + failed.map((f) => ` - ${f.name} ${f.info}`).join('\n'));
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

