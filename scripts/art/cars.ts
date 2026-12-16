/**
 * Makes the pictures of the cars in their standard paint (src/assets/cars/), so that the garage, the
 * lobby and the menu have them at once. Run it again whenever a car model, its colours or its number
 * changes; `npm run test:rules` notices pictures that no longer show the present car (made.json).
 *
 *   npx tsx scripts/art/cars.ts [f2004 rb19 …]     all when none is named
 *   npx tsx scripts/art/cars.ts --out <folder>     into another folder
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Page, launchBrowser } from '../../server/test/cdp.ts';
import { CARS } from '../../src/data/cars.ts';
import { carPrint } from './cars/print.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 47995;
const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const OUT = oi >= 0 ? path.resolve(args[oi + 1]) : path.join(ROOT, 'src/assets/cars');
if (oi >= 0) args.splice(oi, 2);
const unknown = args.filter((id) => !CARS.some((c) => c.id === id));
if (unknown.length) {
  console.error(`no such car: ${unknown.join(' ')} (there are ${CARS.map((c) => c.id).join(' ')})`);
  process.exit(1);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const vite = await createServer({
    root: ROOT,
    cacheDir: path.join(ROOT, 'node_modules/.vite-cars'),
    server: { port: PORT, strictPort: true, host: '127.0.0.1', hmr: false },
    logLevel: 'error',
    plugins: [
      {
        name: 'car-save',
        configureServer(s) {
          s.middlewares.use('/__car/save', (req, res) => {
            const id = new URL(req.url ?? '', 'http://x').searchParams.get('id') ?? '';
            if (!CARS.some((c) => c.id === id)) {
              res.statusCode = 400;
              res.end('no such car');
              return;
            }
            const parts: Buffer[] = [];
            req.on('data', (d: Buffer) => parts.push(d));
            req.on('end', () => {
              fs.writeFileSync(path.join(OUT, `${id}.webp`), Buffer.concat(parts));
              res.end('ok');
            });
          });
        },
      },
    ],
  });
  await vite.listen();
  const browser = await launchBrowser(['localhost', '127.0.0.1'], { gpu: true });
  const ids = args.length ? args : CARS.map((c) => c.id);
  try {
    const page = await Page.open('cars', `http://127.0.0.1:${PORT}/scripts/art/cars/index.html`);
    await page.waitFor('window.carsReady === true', 120000, 'car pictures');
    const sizes = await page.eval<Record<string, number>>(`window.cars(${JSON.stringify(ids)})`);
    const total = Object.values(sizes).reduce((a, b) => a + b, 0);
    for (const [id, n] of Object.entries(sizes)) console.log(`${id}.webp  ${(n / 1024).toFixed(1)} kB`);
    console.log(`together ${(total / 1024).toFixed(0)} kB`);
  } finally {
    await browser.stop();
    await vite.close();
  }
  // which shape of the car every picture shows
  const list = path.join(OUT, 'made.json');
  const made = fs.existsSync(list) ? (JSON.parse(fs.readFileSync(list, 'utf8')) as Record<string, string>) : {};
  for (const c of CARS) if (ids.includes(c.id)) made[c.id] = carPrint(c);
  fs.writeFileSync(list, JSON.stringify(Object.fromEntries(CARS.filter((c) => made[c.id]).map((c) => [c.id, made[c.id]])), null, 2) + '\n');
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
