/**
 * Screenshots of the garage (its car cards), of every car in it and of a race start (npm run build first).
 *
 *   RMR_E2E_OUT=<folder> npx tsx server/test/carShots.ts
 *
 * For reviewing car proportions and their size on the track by eye.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARS } from '../../src/data/cars';
import { launchServer } from '../launch';
import { setLogLevel } from '../log';
import { Page, launchBrowser, sleep } from './cdp';

setLogLevel('error');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const distDir = path.join(root, 'dist');
const PORT = 47985;

async function main() {
  if (!process.env.RMR_E2E_OUT) throw new Error('set RMR_E2E_OUT to a folder');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) throw new Error('run "npm run build" first');
  const { srv } = await launchServer({ port: PORT, udpPort: PORT + 1, distDir, fixedPort: true });
  const browser = await launchBrowser(['localhost', '127.0.0.1']);
  try {
    const A = await Page.open('A', `http://localhost:${PORT}/?debug`);
    await A.waitText('Garage', 20000);
    await A.click('Garage');
    await A.waitText(CARS[0].name);
    // the cards' pictures are drawn one per frame
    await A.waitFor(`document.querySelectorAll('button img').length >= ${CARS.length}`, 60000, 'card pictures');
    await sleep(600);
    await A.shot('garage.png');
    await A.eval(`document.querySelector('button img').closest('.grid').lastElementChild.scrollIntoView()`);
    await sleep(400);
    await A.shot('garage-end.png');
    for (const c of CARS) {
      // the car list: a button with the car's name
      await A.eval(`[...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(c.name)})).click()`);
      await sleep(1200);
      await A.shot(`car-${c.id}.png`);
    }
    await A.click('Back');
    await A.click('Quick race');
    await A.press('[data-start]');
    await A.waitFor(`window.__game && (window.__game.phase === 'countdown' || window.__game.phase === 'racing')`, 60000, 'race');
    await sleep(1500);
    await A.shot('race-start.png');
    await A.waitFor(`window.__game.phase === 'racing'`, 20000, 'green light');
    await A.eval('window.__game.autopilot = true');
    await sleep(5000);
    await A.shot('race-5s.png');
  } finally {
    await browser.stop();
    await srv.close();
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
