/**
 * Drives every map many times with the real game physics (faster than real time) and lists what
 * looks like a bug, grouped by place on the track:
 *
 *   npx tsx server/test/trackAudit.ts [map id …]
 *
 * AUDIT_RUNS = races per map (default 6), AUDIT_OUT = file for the full JSON report, AUDIT_SEASON = one
 * season for all races, AUDIT_ITEMS = 0 / 1 without / with abilities.
 * Half of the races send every bot through every shortcut. Exits with 1 when something is wrong.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { ARENA_MAP, RACE_MAPS, getMap } from '../../src/data/maps';
import { Page, launchBrowser } from './cdp';
import type { AuditOpts, AuditResult, Event } from './trackAuditPage';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUNS = Number(process.env.AUDIT_RUNS ?? 6);

/** events that are always a bug; the rest only count when they pile up in one place */
const ALWAYS = new Set(['NaN', 'progressJump', 'outside', 'leftShortcut', 'unfinished', 'gridOffRoad', 'gridOverlap']);

async function main() {
  const only = process.argv.slice(2);
  const maps = [...RACE_MAPS.map((m) => m.id), ARENA_MAP.id].filter((id) => !only.length || only.includes(id));
  const vite = await createServer({ root, server: { port: 47992, strictPort: true }, logLevel: 'error' });
  await vite.listen();
  const browser = await launchBrowser(['localhost', '127.0.0.1']);
  const all: AuditResult[] = [];
  let bad = 0;
  try {
    const A = await Page.open('A', 'http://localhost:47992/server/test/trackAuditPage.html');
    await A.waitFor('window.auditReady === true', 90000, 'audit page');
    for (const mapId of maps) {
      const res: AuditResult[] = [];
      for (let k = 0; k < RUNS; k++) {
        const battle = mapId === ARENA_MAP.id;
        const seasons = getMap(mapId === ARENA_MAP.id ? 'tashkent' : mapId).seasons;
        const o: AuditOpts = {
          mapId,
          season: (process.env.AUDIT_SEASON as (typeof seasons)[number]) ?? seasons[k % seasons.length],
          seed: 1000 + k * 17 + mapId.length,
          opponents: k % 3 === 0 ? 19 : k % 3 === 1 ? 11 : 7,
          laps: 2,
          items: process.env.AUDIT_ITEMS ? process.env.AUDIT_ITEMS === '1' : k % 4 !== 3,
          shortcut: k % 2 === 0 ? 1 : null,
          difficulty: (['hard', 'medium', 'impossible', 'easy'] as const)[k % 4],
          battle: battle ? 90 : undefined,
        };
        res.push(await A.eval<AuditResult>(`window.audit(${JSON.stringify(o)})`));
      }
      all.push(...res);
      const carLaps = res.reduce((s, r) => s + r.carLaps, 0);
      const sc = res.reduce(
        (s, r) => ({ planned: s.planned + r.shortcuts.planned, taken: s.taken + r.shortcuts.taken, missed: s.missed + r.shortcuts.missed, completed: s.completed + r.shortcuts.completed, abandoned: s.abandoned + r.shortcuts.abandoned }),
        { planned: 0, taken: 0, missed: 0, completed: 0, abandoned: 0 },
      );
      const events = res.flatMap((r) => r.events.map((e) => ({ ...e, seed: r.seed })));
      const counts = new Map<string, number>();
      for (const e of events) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
      const ms = res.reduce((s, r) => s + r.wallMs, 0);
      console.log(
        `\n${mapId.padEnd(9)} ${res[0].length} m · ${RUNS} races · ${carLaps} car laps · ${(ms / 1000).toFixed(0)} s` +
          (sc.planned ? ` · shortcuts planned ${sc.planned}, taken ${sc.taken}, completed ${sc.completed}, missed ${sc.missed}, abandoned ${sc.abandoned}` : ''),
      );
      console.log('   ' + ([...counts].map(([k, v]) => `${k} ${v}`).join(' · ') || 'no events'));
      // hot spots: the same kind of trouble at the same place of the track
      const spots = new Map<string, Event[]>();
      for (const e of events) {
        const key = `${e.kind}@${e.sc >= 0 ? `sc${e.sc}` : ''}${Math.round(e.d / 20) * 20}`;
        spots.set(key, [...(spots.get(key) ?? []), e]);
      }
      const hot = [...spots].filter(([k, v]) => ALWAYS.has(k.split('@')[0]) || v.length >= Math.max(4, RUNS));
      hot.sort((a, b) => b[1].length - a[1].length);
      for (const [k, v] of hot.slice(0, 12)) {
        const lats = v.map((e) => e.lat);
        console.log(`   ⚠ ${k.padEnd(22)} ×${v.length}  lat ${Math.min(...lats)}..${Math.max(...lats)}  ${v[0].info ?? ''}`);
        if (process.env.AUDIT_VERBOSE) for (const e of v.slice(1, 8)) console.log(`        ${e.info ?? ''}`);
      }
      if (hot.some(([k]) => ALWAYS.has(k.split('@')[0])) || res.some((r) => r.unfinished)) bad++;
    }
  } finally {
    await browser.stop();
    await vite.close();
  }
  if (process.env.AUDIT_OUT) fs.writeFileSync(process.env.AUDIT_OUT, JSON.stringify(all, null, 1));
  const laps = all.reduce((s, r) => s + r.carLaps, 0);
  console.log(`\n${all.length} races, ${laps} car laps on ${new Set(all.map((r) => r.mapId)).size} maps; maps with problems: ${bad}`);
  process.exit(bad ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
