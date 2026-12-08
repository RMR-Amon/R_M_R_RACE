/**
 * Pictures of shortcut entrances and exits with the paths the bots drove (see plotShortcut in
 * trackAuditPage.ts):  RMR_E2E_OUT=<folder> npx tsx server/test/trackPlot.ts [map id …]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { RACE_MAPS } from '../../src/data/maps';
import { Page, launchBrowser } from './cdp';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

async function main() {
  if (!process.env.RMR_E2E_OUT) throw new Error('set RMR_E2E_OUT to a folder');
  const only = process.argv.slice(2);
  const vite = await createServer({ root, server: { port: 47993, strictPort: true }, logLevel: 'error' });
  await vite.listen();
  const browser = await launchBrowser(['localhost', '127.0.0.1']);
  try {
    const A = await Page.open('A', 'http://localhost:47993/server/test/trackAuditPage.html');
    await A.waitFor('window.auditReady === true', 90000, 'audit page');
    // "map@distance" draws that place of the main road instead of the shortcuts
    for (const spot of only.filter((a) => a.includes('@'))) {
      const [mapId, d] = spot.split('@');
      const o = { mapId, seed: 5, opponents: 19, laps: 2, items: true, shortcut: null, difficulty: 'hard', sc: -1, end: 'out', at: Number(d) };
      const hits = await A.eval<number>(`window.plotShortcut(${JSON.stringify(o)})`);
      console.log(`${spot}: ${hits} hard wall hits`);
      await A.shot(`spot-${mapId}-${d}.png`);
      await A.eval(`document.querySelectorAll('canvas').forEach(c => c.remove())`);
    }
    for (const m of RACE_MAPS.filter((m) => m.shortcuts?.length && only.includes(m.id))) {
      for (let sc = 0; sc < m.shortcuts!.length; sc++) {
        for (const end of ['out', 'in'] as const) {
          const o = { mapId: m.id, seed: 5, opponents: 11, laps: 2, items: false, shortcut: 1, difficulty: 'hard', sc, end };
          const hits = await A.eval<number>(`window.plotShortcut(${JSON.stringify(o)})`);
          console.log(`${m.id} sc${sc} ${end}: ${hits} hard wall hits`);
          await A.shot(`sc-${m.id}-${sc}-${end}.png`);
          await A.eval(`document.querySelectorAll('canvas').forEach(c => c.remove())`);
        }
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
