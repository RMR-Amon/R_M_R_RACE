/**
 * Training test (npm run test:training, needs "npm run build" and Chrome or Edge).
 *
 * The first chapter of the training as a new player meets it, from the main menu on: the coach stops the
 * time while he talks, the first exercise (full throttle up to 100 km/h) is driven with the keyboard, the
 * other lessons are skipped one by one; the chapter is counted once and pays its coins
 * (src/game/coach.ts, src/components/Coach.tsx, src/components/Training.tsx).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHAPTERS, CHAPTER_COINS } from '../../src/data/training';
import { launchServer } from '../launch';
import { setLogLevel } from '../log';
import { Page, errors, launchBrowser, sleep } from './cdp';

setLogLevel((process.env.RMR_LOG as 'info') ?? 'error');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const distDir = path.join(root, 'dist');
const PORT = 47988;
const UDP = 47989;

let passed = 0;
let failed = 0;
const check = (name: string, ok: boolean, info = '') => {
  if (ok) passed++;
  else failed++;
  console.log(`  ${ok ? '✔' : '✘'} ${name}${info ? ` — ${info}` : ''}`);
};

interface Hud {
  lesson: string;
  state: 'read' | 'try' | 'done' | 'over';
  chapter: number;
  dark: boolean;
}
/** what the coach shows (null before the race scene is there) */
const HUD = `(() => { const h = window.__game?.coach?.hud; return h ? { lesson: h.lesson, state: h.state, chapter: h.chapter, dark: h.dark } : null; })()`;
const coins = (p: Page) => p.eval<number>(`Number(document.querySelector('[data-coins]')?.dataset.coins ?? NaN)`);

async function main() {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) throw new Error('run "npm run build" first');
  const { srv } = await launchServer({ port: PORT, udpPort: UDP, distDir, fixedPort: true });
  const browser = await launchBrowser(['localhost', '127.0.0.1']);
  try {
    console.log(`\nTraining test (${path.basename(browser.exe)})`);
    const A = await Page.open('A', `http://localhost:${PORT}/?debug`);
    await A.waitText('Quick race', 20000);
    await A.lowGraphics();
    await A.click('Training');
    await A.waitFor(`!!document.querySelector('[data-training-start]')`, 8000, 'the training page');
    const coins0 = await coins(A);
    check(
      'the main menu leads to the training: four chapters, none done yet',
      (await A.eval<number>(`document.querySelectorAll('[data-chapter]').length`)) === CHAPTERS.length && (await A.has(`0 of ${CHAPTERS.length} chapters`)),
      `${coins0} coins`,
    );

    await A.press('[data-training-start]');
    await A.waitFor(`(${HUD})?.lesson === 'gas' && !(${HUD}).dark && !!document.querySelector('[data-coach-card=gas]')`, 90000, 'the first lesson');
    // (the picture comes back moving and then freezes)
    await sleep(1500);
    const t0 = await A.eval<number>('window.__game.raceTime');
    const d0 = await A.eval<number>('window.__game.player.progress');
    await sleep(1200);
    const t1 = await A.eval<number>('window.__game.raceTime');
    const d1 = await A.eval<number>('window.__game.player.progress');
    check('the coach talks first, and the time stands still meanwhile', t1 - t0 < 0.01 && Math.abs(d1 - d0) < 0.01, `race clock ${t0.toFixed(2)} → ${t1.toFixed(2)} s`);

    // keys do not drive while he talks (the gas is W: the arrows use abilities, and while he talks they turn his page)
    await A.key('keyDown', 'KeyW');
    await sleep(600);
    const still = await A.eval<number>('window.__game.player.speed');
    await A.key('keyUp', 'KeyW');
    check('the gas does nothing while the card is open', still < 0.5, `${(still * 3.6).toFixed(1)} km/h`);

    await A.press('[data-coach-next]');
    await A.waitFor(`(${HUD})?.state === 'try' && !!document.querySelector('[data-coach-task=gas]')`, 8000, 'the exercise');
    check('"Try it" closes the card and gives the task', true);

    const go = Date.now();
    await A.key('keyDown', 'KeyW');
    await A.waitFor(`(() => { const h = ${HUD}; return h && (h.state === 'done' || h.lesson !== 'gas'); })()`, 40000, 'the exercise to be done');
    const kmh = (await A.eval<number>('window.__game.player.speed')) * 3.6;
    const praised = await A.eval<boolean>(`!!document.querySelector('[data-coach-done=gas]') || (${HUD}).lesson !== 'gas'`);
    await A.key('keyUp', 'KeyW');
    check('full throttle up to 100 km/h: the coach counts the exercise as done', kmh >= 95 && praised, `${kmh.toFixed(0)} km/h after ${((Date.now() - go) / 1000).toFixed(1)} s`);

    await A.waitFor(`(() => { const h = ${HUD}; return h && h.lesson === 'steer' && h.state === 'read' && !h.dark; })()`, 20000, 'the next lesson');
    check('then he goes on to the next lesson by himself', true);

    // the rest of the chapter: every lesson can be skipped
    const seen = ['gas'];
    for (let i = 0; i < 12; i++) {
      await A.waitFor(`(() => { const h = ${HUD}; return h && !h.dark && (h.state === 'over' || (h.state === 'read' && !!document.querySelector('[data-coach-skip]'))); })()`, 30000, 'a lesson card');
      const h = await A.eval<Hud>(HUD);
      if (h.state === 'over') break;
      seen.push(h.lesson);
      await sleep(400);
      await A.press('[data-coach-skip]');
      await A.waitFor(`(() => { const n = ${HUD}; return n && (n.state === 'over' || n.lesson !== ${JSON.stringify(h.lesson)}); })()`, 30000, `the lesson after "${h.lesson}"`);
    }
    const want = CHAPTERS[0].lessons.join(',');
    check('the lessons of the chapter come in their order, each can be skipped', seen.join(',') === want, seen.join(', '));

    await A.waitFor(`!!document.querySelector('[data-coach-over=drive]')`, 10000, 'the end of the chapter');
    check('the end of the chapter: its coins are paid', await A.has(`+${CHAPTER_COINS} coins`));
    await sleep(900);
    await A.press('[data-coach-leave]');
    await A.waitFor(`!!document.querySelector('[data-training-start]')`, 30000, 'the training page again');
    const coins1 = await coins(A);
    check(
      'back at the chapters: the first one is done, the coins are in the purse once',
      (await A.has(`1 of ${CHAPTERS.length} chapters`)) && (await A.eval<boolean>(`/done/i.test(document.querySelector('[data-chapter=drive]').textContent)`)) && coins1 - coins0 === CHAPTER_COINS,
      `${coins0} → ${coins1} coins`,
    );

    // the same chapter again: no second payment
    await A.press('[data-chapter=drive]');
    await A.waitFor(`(${HUD})?.lesson === 'gas' && !(${HUD}).dark`, 90000, 'the first lesson again');
    for (let i = 0; i < 12; i++) {
      await A.waitFor(`(() => { const h = ${HUD}; return h && !h.dark && (h.state === 'over' || (h.state === 'read' && !!document.querySelector('[data-coach-skip]'))); })()`, 30000, 'a lesson card');
      const h = await A.eval<Hud>(HUD);
      if (h.state === 'over') break;
      await sleep(400);
      await A.press('[data-coach-skip]');
      await A.waitFor(`(() => { const n = ${HUD}; return n && (n.state === 'over' || n.lesson !== ${JSON.stringify(h.lesson)}); })()`, 30000, `the lesson after "${h.lesson}"`);
    }
    await A.waitFor(`!!document.querySelector('[data-coach-over=drive]')`, 10000, 'the end of the chapter');
    const twice = await A.has(`+${CHAPTER_COINS} coins`);
    await sleep(900);
    await A.press('[data-coach-leave]');
    await A.waitFor(`!!document.querySelector('[data-training-start]')`, 30000, 'the training page again');
    check('a chapter done again pays nothing more', !twice && (await coins(A)) === coins1);

    check('no errors in the page', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) {
    check('scenario completed', false, String((e as Error).message ?? e));
  } finally {
    await browser.stop();
    await srv.close();
  }
  console.log(`\n${passed}/${passed + failed} training checks passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
