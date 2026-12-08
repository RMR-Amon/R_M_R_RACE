/**
 * Close-up pictures of every car from six angles (side, front, rear, two 3/4 views, top) with a
 * standing driver for scale, for judging the shapes by eye:
 *
 *   RMR_E2E_OUT=<folder> [RMR_LAB=overview|hd|both] npx tsx server/test/carLab.ts [car id …]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { CARS } from '../../src/data/cars';
import { Page, launchBrowser } from './cdp';

/** RMR_LAB=overview (six views), hd (four close-ups) or both */
const mode = process.env.RMR_LAB ?? 'both';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

async function main() {
  if (!process.env.RMR_E2E_OUT) throw new Error('set RMR_E2E_OUT to a folder');
  const vite = await createServer({ root, server: { port: 47990, strictPort: true }, logLevel: 'error' });
  await vite.listen();
  const browser = await launchBrowser(['localhost', '127.0.0.1']);
  try {
    const A = await Page.open('A', 'http://localhost:47990/server/test/carLabPage.html');
    await A.waitFor('window.labReady === true', 60000, 'lab page');
    const ids = process.argv.slice(2);
    for (const c of CARS.filter((c) => !ids.length || ids.includes(c.id))) {
      const r = await A.eval<{ length: number; width: number }>(`window.lab(${JSON.stringify(c.id)})`);
      console.log(`${c.id.padEnd(8)} ${c.body.padEnd(7)} length ${r.length.toFixed(2)} m, width ${r.width.toFixed(2)} m`);
      if (mode !== 'hd') await A.shot(`lab-${c.id}.png`);
      if (mode !== 'overview') {
        await A.eval(`window.lab(${JSON.stringify(c.id)}, true)`);
        await A.shot(`lab-${c.id}-hd.png`);
      }
    }
  } finally {
    await browser.stop();
    await vite.close();
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
