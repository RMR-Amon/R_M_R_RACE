/**
 * Films the intro, the menu background and the loops behind the season cards with the game itself
 * (scripts/art/film/) and writes them to src/assets/video/:
 *
 *   npx tsx scripts/art/film.ts [intro] [menu]          the films (both when none is named)
 *   npx tsx scripts/art/film.ts winter autumn spring summer   the season loops (season-<id>.webm / .mp4 / .jpg)
 *   npx tsx scripts/art/film.ts --preview <folder> menu three pictures of every shot, quickly
 *   npx tsx scripts/art/film.ts --preview <folder> menu 2   only the third moment
 *       --full    also every picture of the preview in full size
 *       --sound   the sound of the intro alone, as WAV files (the mix, the cars, the score)
 *       --sub <n> pictures per frame (fewer: quicker and rougher)
 *
 * The film page runs in the test browser on the graphics chip. A film takes a good while: every frame is
 * drawn about a hundred times for the motion blur and the depth of field. Its progress is printed here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, type Plugin } from 'vite';
import { Page, launchBrowser, listeners, send } from '../../server/test/cdp.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '../..');
const OUT = path.join(ROOT, 'src/assets/video');
const PORT = 47992;

const args = process.argv.slice(2);
const pi = args.indexOf('--preview');
const previewDir = pi >= 0 ? path.resolve(args[pi + 1] ?? '') : null;
if (pi >= 0) args.splice(pi, 2);
const ni = args.indexOf('--sub');
const sub = ni >= 0 ? Number(args[ni + 1]) : 0;
if (ni >= 0) args.splice(ni, 2);
const full = args.includes('--full');
const soundOnly = args.includes('--sound');
const names = args.filter((a) => /^[a-z]+$/.test(a));
const moments = args.filter((a) => /^\d+$/.test(a)).map(Number);
const films = names.length ? names : ['intro', 'menu'];

/** the page sends every finished file here */
function saver(): Plugin {
  return {
    name: 'film-save',
    configureServer(s) {
      s.middlewares.use('/__film/save', (req, res) => {
        const name = new URL(req.url ?? '', 'http://x').searchParams.get('name') ?? '';
        if (!/^[a-z0-9.-]+$/.test(name)) {
          res.statusCode = 400;
          res.end('bad name');
          return;
        }
        const dir = name.startsWith('preview-') ? previewDir : OUT;
        if (!dir) {
          res.statusCode = 400;
          res.end('no folder');
          return;
        }
        const parts: Buffer[] = [];
        req.on('data', (d: Buffer) => parts.push(d));
        req.on('end', () => {
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(path.join(dir, name), Buffer.concat(parts));
          res.end('ok');
        });
      });
    },
  };
}

async function main() {
  const vite = await createServer({
    root: ROOT,
    cacheDir: path.join(ROOT, 'node_modules/.vite-film'),
    server: { port: PORT, strictPort: true, host: '127.0.0.1', hmr: false },
    plugins: [saver()],
    logLevel: 'error',
  });
  await vite.listen();
  const browser = await launchBrowser(['localhost', '127.0.0.1'], { gpu: true });
  try {
    const page = await Page.open('film', `http://127.0.0.1:${PORT}/scripts/art/film/index.html`, async (p) => {
      await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false }, p.session);
    });
    // the page reports its progress on the console
    listeners.push((m) => {
      if (m.sessionId !== page.session || m.method !== 'Runtime.consoleAPICalled') return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const a = m.params as any;
      const text = a.args.map((x: { value?: unknown; description?: string }) => x.value ?? x.description).join(' ');
      if (a.type === 'error' || String(text).startsWith('[film]')) console.log(text);
    });
    await page.waitFor('window.filmReady === true', 120000, 'film page');
    const gpu = await page.eval<string>(
      `(() => { const gl = document.createElement('canvas').getContext('webgl2'); const x = gl.getExtension('WEBGL_debug_renderer_info'); return x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : 'unknown'; })()`,
    );
    console.log(`graphics: ${gpu}`);
    if (/swiftshader|software/i.test(gpu)) throw new Error('no graphics chip: the films would take hours');
    for (const name of films) {
      const opts = { preview: !!previewDir && !soundOnly, full, soundOnly, ...(sub > 0 ? { sub } : {}), ...(moments.length ? { moments } : {}) };
      const r = await page.eval<{ files: { name: string; size: number }[]; seconds: number; frames: number }>(`window.film(${JSON.stringify(name)}, ${JSON.stringify(opts)})`);
      console.log(`${name}: ${r.frames} frames in ${r.seconds} s`);
      for (const f of r.files) console.log(`  ${f.name}  ${(f.size / 1024 / 1024).toFixed(2)} MB`);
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
