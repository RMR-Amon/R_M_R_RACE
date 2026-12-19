/**
 * Gamepad test (npm run test:gamepad, needs "npm run build" and Chrome or Edge).
 *
 * There is no real pad on a test machine, so the page gets an emulated one: navigator.getGamepads
 * is replaced by a stub and 'gamepadconnected' / 'gamepaddisconnected' are dispatched by hand. That
 * tests the game's side (src/game/gamepad.ts, Input.pollGamepad, the default button mapping), not
 * the browser's Gamepad API or a particular device.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchServer } from '../launch';
import { setLogLevel } from '../log';
import { Page, errors, launchBrowser, sleep } from './cdp';

setLogLevel((process.env.RMR_LOG as 'info') ?? 'error');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const distDir = path.join(root, 'dist');
const PORT = 47986;
const UDP = 47987;

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? '✔' : '✘'} ${name}${info ? ` — ${info}` : ''}`);
};

/** the stub counts its calls and reports the pad only while it is "plugged in" */
const INSTALL = `(() => {
  const btn = () => ({ pressed: false, touched: false, value: 0 });
  const pad = { id: 'Emulated pad', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, btn) };
  window.__pad = { pad, calls: 0, plugged: false };
  navigator.getGamepads = () => { window.__pad.calls++; return window.__pad.plugged ? [pad, null, null, null] : [null, null, null, null]; };
  window.__press = (i, v) => { pad.buttons[i] = { pressed: v > 0.5, touched: v > 0, value: v }; };
  window.__plug = (on) => {
    window.__pad.plugged = on;
    pad.connected = on;
    const e = new Event(on ? 'gamepadconnected' : 'gamepaddisconnected');
    Object.defineProperty(e, 'gamepad', { value: pad });
    window.dispatchEvent(e);
  };
  return true;
})()`;

async function main() {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) throw new Error('run "npm run build" first');
  const { srv } = await launchServer({ port: PORT, udpPort: UDP, distDir, fixedPort: true });
  const browser = await launchBrowser(['localhost', '127.0.0.1']);
  try {
    console.log(`\nGamepad test (${path.basename(browser.exe)}, emulated pad)`);
    const A = await Page.open('A', `http://localhost:${PORT}/?debug`);
    await A.waitText('Quick race', 20000);
    await A.lowGraphics();
    await A.eval(INSTALL);
    await A.click('Quick race');
    await A.waitText('Start', 8000);
    await A.press('[data-start]');
    await A.waitFor(`window.__game && window.__game.renderer && window.__game.frame`, 60000, 'race scene');
    await A.eval('window.__game.skipIntro && window.__game.skipIntro()');
    await A.waitFor(`window.__game.phase === 'racing'`, 60000, 'green light');
    await sleep(1000);
    const calls0 = await A.eval<number>('window.__pad.calls');
    check('no pad announced: the Gamepad API is not called at all', calls0 === 0, `${calls0} calls during the countdown and 1 s of racing`);

    await A.eval('window.__plug(true)');
    await A.eval('window.__press(7, 1)'); // RT = throttle
    await sleep(2500);
    const s1 = await A.eval<{ calls: number; speed: number }>(`({ calls: window.__pad.calls, speed: window.__game.player.speed })`);
    check('pad announced: it is read every frame', s1.calls > 20, `${s1.calls} calls in 2.5 s`);
    check('right trigger drives the car', s1.speed > 10, `${s1.speed.toFixed(1)} m/s`);

    const h0 = await A.eval<number>('window.__game.player.heading');
    await A.eval('window.__pad.pad.axes[0] = 1');
    await sleep(800);
    const h1 = await A.eval<number>('window.__game.player.heading');
    await A.eval('window.__pad.pad.axes[0] = 0');
    const turn = Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0)));
    check('left stick steers', turn > 0.1, `heading changed by ${turn.toFixed(2)} rad in 0.8 s`);

    const m0 = await A.eval<boolean>('window.__game.mirrorsOn');
    await A.eval('window.__press(3, 1)'); // Y = mirrors
    await sleep(300);
    await A.eval('window.__press(3, 0)');
    await sleep(300);
    const m1 = await A.eval<boolean>('window.__game.mirrorsOn');
    check('a button fires its action once (Y toggles the mirrors)', m1 === !m0, `mirrors ${m0} → ${m1}`);

    await A.eval('window.__plug(false)');
    await sleep(300);
    const c2 = await A.eval<number>('window.__pad.calls');
    await sleep(1500);
    const s3 = await A.eval<{ calls: number; speed: number }>(`({ calls: window.__pad.calls, speed: window.__game.player.speed })`);
    check('pad unplugged: polling stops', s3.calls === c2, `${s3.calls - c2} calls in 1.5 s after the disconnect`);
    check('pad unplugged: the throttle is released', s3.speed < s1.speed, `${s1.speed.toFixed(1)} → ${s3.speed.toFixed(1)} m/s`);
    check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await browser.stop();
    await srv.close();
  }
  console.log(`\n${passed}/${passed + failed} gamepad checks passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
