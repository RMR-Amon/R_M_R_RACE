/**
 * Takes the photos a player can choose for the profile (src/assets/profile/): drivers and cars of the
 * game in a photo studio (scripts/art/photos/), and the pictures of what the garage sells for the driver
 * (src/assets/accessories/).
 *
 *   npx tsx scripts/art/photos.ts [driver1 car2 acc-cape …]     all when none is named
 *   npx tsx scripts/art/photos.ts --out <folder>       into another folder
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Page, launchBrowser } from '../../server/test/cdp.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 47993;
const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const OUT = oi >= 0 ? path.resolve(args[oi + 1]) : path.join(ROOT, 'src/assets/profile');
const ITEMS = oi >= 0 ? OUT : path.join(ROOT, 'src/assets/accessories');
if (oi >= 0) args.splice(oi, 2);

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(ITEMS, { recursive: true });
  const vite = await createServer({
    root: ROOT,
    cacheDir: path.join(ROOT, 'node_modules/.vite-photos'),
    server: { port: PORT, strictPort: true, host: '127.0.0.1', hmr: false },
    logLevel: 'error',
    plugins: [
      {
        name: 'photo-save',
        configureServer(s) {
          s.middlewares.use('/__photo/save', (req, res) => {
            const name = new URL(req.url ?? '', 'http://x').searchParams.get('name') ?? '';
            const item = /^acc-([a-z]+\.webp)$/.exec(name);
            if (!item && !/^[a-z]+\d\.webp$/.test(name)) {
              res.statusCode = 400;
              res.end('bad name');
              return;
            }
            const parts: Buffer[] = [];
            req.on('data', (d: Buffer) => parts.push(d));
            req.on('end', () => {
              fs.writeFileSync(item ? path.join(ITEMS, item[1]) : path.join(OUT, name), Buffer.concat(parts));
              res.end('ok');
            });
          });
        },
      },
    ],
  });
  await vite.listen();
  const browser = await launchBrowser(['localhost', '127.0.0.1'], { gpu: true });
  try {
    const page = await Page.open('photos', `http://127.0.0.1:${PORT}/scripts/art/photos/index.html`);
    await page.waitFor('window.photosReady === true', 120000, 'photo studio');
    const sizes = await page.eval<Record<string, number>>(`window.photos(${args.length ? JSON.stringify(args) : ''})`);
    for (const [id, n] of Object.entries(sizes)) console.log(`${id}.webp  ${(n / 1024).toFixed(1)} kB`);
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
