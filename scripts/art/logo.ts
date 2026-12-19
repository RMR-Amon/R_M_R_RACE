/**
 * Cuts the logo (scripts/art/logo/source.png) into the layers the pages move (src/assets/logo/):
 *
 *   npx tsx scripts/art/logo.ts [--out <folder>]
 *   npx tsx scripts/art/logo.ts --icons     the icons made from it: public/icons/ (the site) and electron/icon.png
 *
 * Run it again when the picture of the logo or the shapes in logo/shapes.ts change.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Page, launchBrowser } from '../../server/test/cdp.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 47990;
const oi = process.argv.indexOf('--out');
const OUT = oi >= 0 ? path.resolve(process.argv[oi + 1]) : path.join(ROOT, 'src/assets/logo');
const ICONS = process.argv.includes('--icons');
/** where the icons go: the site's own folder, and the desktop app's */
const iconPath = (name: string) => (name.startsWith('desktop/') ? path.join(ROOT, 'electron', name.slice(8)) : path.join(ROOT, 'public', name));

/** the icons, written where the site and the desktop app take them from */
async function icons(page: Page) {
  for (const f of await page.eval<{ name: string; data: string }[]>('window.logoIcons()')) {
    const data = Buffer.from(f.data, 'base64');
    fs.writeFileSync(iconPath(f.name), data);
    console.log(`  ${path.relative(ROOT, iconPath(f.name)).padEnd(26)} ${(data.length / 1024).toFixed(0)} KB`);
  }
}

/** the layers and the map of where everything lies */
async function layers(page: Page) {
  const { files, map } = await page.eval<{ files: { name: string; data: string }[]; map: unknown }>('window.logo()');
  for (const f of files) {
    const data = Buffer.from(f.data, 'base64');
    fs.writeFileSync(path.join(OUT, f.name), data);
    console.log(`  ${f.name.padEnd(16)} ${(data.length / 1024).toFixed(0)} KB`);
  }
  // one line per entry: easy to compare when the shapes change
  const rows = (v: unknown): string => {
    const list = Array.isArray(v) ? v.map((x) => JSON.stringify(x)) : Object.entries(v as object).map(([k, x]) => `${JSON.stringify(k)}: ${JSON.stringify(x)}`);
    const [a, b] = Array.isArray(v) ? '[]' : '{}';
    return `${a}\n    ${list.join(',\n    ')}\n  ${b}`;
  };
  const { view, ...parts } = map as { view: number[] };
  const text = [`"view": ${JSON.stringify(view)}`, ...Object.entries(parts).map(([k, v]) => `${JSON.stringify(k)}: ${rows(v)}`)];
  fs.writeFileSync(path.join(OUT, 'layers.json'), `{\n  ${text.join(',\n  ')}\n}\n`);
}

async function main() {
  if (!ICONS) fs.mkdirSync(OUT, { recursive: true });
  const vite = await createServer({
    root: ROOT,
    cacheDir: path.join(ROOT, 'node_modules/.vite-logo'),
    server: { port: PORT, strictPort: true, host: '127.0.0.1', hmr: false },
    logLevel: 'error',
  });
  await vite.listen();
  const browser = await launchBrowser(['localhost', '127.0.0.1']);
  try {
    const page = await Page.open('logo', `http://127.0.0.1:${PORT}/scripts/art/logo/index.html`);
    await page.waitFor('window.logoReady === true', 60000, 'logo page');
    await (ICONS ? icons(page) : layers(page));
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
