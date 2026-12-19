/**
 * Builds the driver's figure (src/assets/driver/): the body, the racing suit, the skeleton and the pictures
 * of skin and hair, out of files of the MakeHuman community (see driver/sources.ts).
 *
 *   npx tsx scripts/art/driver.ts [--figure] [--cache <folder>]
 *
 * `--figure`: only the figure, not the pictures. `--cache`: where the downloaded files are kept (about
 * 40 MB; by default node_modules/.cache/driver).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Page, launchBrowser } from '../../server/test/cdp';
import { place } from './driver/atlas';
import { buildFigure } from './driver/figure';
import { packFigure } from './driver/pack';
import { fetchSources } from './driver/sources';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'src/assets/driver');
const PORT = 47989;
const args = process.argv.slice(2);
const ci = args.indexOf('--cache');
const CACHE = ci >= 0 ? path.resolve(args[ci + 1]) : path.join(ROOT, 'node_modules/.cache/driver');

const save = (name: string, data: Buffer) => {
  fs.writeFileSync(path.join(OUT, name), data);
  console.log(`${name.padEnd(20)} ${(data.length / 1024).toFixed(0)} KB`);
};

async function pictures() {
  const vite = await createServer({
    root: ROOT,
    cacheDir: path.join(ROOT, 'node_modules/.vite-driver'),
    server: { port: PORT, strictPort: true, host: '127.0.0.1', hmr: false },
    logLevel: 'error',
    plugins: [
      {
        name: 'driver-sources',
        configureServer(s) {
          s.middlewares.use('/__driver/', (req, res) => {
            const file = path.resolve(CACHE, '.' + decodeURIComponent(new URL(req.url ?? '', 'http://x').pathname));
            if (!file.startsWith(path.resolve(CACHE) + path.sep) || !file.endsWith('.png') || !fs.existsSync(file)) {
              res.statusCode = 404;
              res.end();
              return;
            }
            res.setHeader('content-type', 'image/png');
            res.end(fs.readFileSync(file));
          });
        },
      },
    ],
  });
  await vite.listen();
  const browser = await launchBrowser(['localhost', '127.0.0.1']);
  try {
    const page = await Page.open('driver', `http://127.0.0.1:${PORT}/scripts/art/driver/index.html`);
    await page.waitFor('window.picturesReady === true', 60000, 'picture page');
    for (const f of await page.eval<{ name: string; data: string }[]>('window.pictures()')) save(f.name, Buffer.from(f.data, 'base64'));
  } finally {
    await browser.stop();
    await vite.close();
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const src = await fetchSources(CACHE);
  save('figure.bin', packFigure(buildFigure(src, console.log), place));
  if (!args.includes('--figure')) await pictures();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
