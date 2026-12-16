/**
 * Takes the pictures of the information page (src/assets/info/, see src/components/infoShots.ts) from the
 * game itself:
 *
 *   npx tsx scripts/art/shots.ts [boost jump …]     all when none is named
 *       --out <folder>   into another folder
 *       --big            also as large PNG files, to look at
 *       --seed <n>       another race (who drives where is drawn by lot)
 *
 * Moments of a race are staged in scripts/art/shots/. The pages of the game (story, LAN, online) are the
 * real ones; for the LAN page a server runs here for a moment, its address in the picture is a made-up
 * one. The online room needs the local copy of the online server (npm run online:install).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Page, launchBrowser, send, sleep } from '../../server/test/cdp.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 47994;
const LAN = 47984;
const LAN_UDP = 47985;
const WORKER = 8838;
const SITE = `http://localhost:${PORT}`;
/** the pictures: how wide, in real pixels, and how good */
const WIDE = 800;
const QUALITY = 0.82;

const args = process.argv.slice(2);
const big = args.includes('--big');
const oi = args.indexOf('--out');
const OUT = oi >= 0 ? path.resolve(args[oi + 1]) : path.join(ROOT, 'src/assets/info');
if (oi >= 0) args.splice(oi, 2);
const si = args.indexOf('--seed');
const seed = si >= 0 ? Number(args[si + 1]) : 0;
const wanted = args.filter((a) => /^[a-z]+$/.test(a));

const STAGED = ['race', 'combat', 'battle', 'boost', 'jump', 'cut', 'tunnel', 'wall', 'drift', 'phone'];
const PAGES = ['story', 'lan', 'online'];

interface View {
  w: number;
  h: number;
  dpr: number;
  touch: boolean;
}
const DESK: View = { w: 1280, h: 720, dpr: 2, touch: false };
/** the pages of the game: a smaller window, so their texts stay readable in a small picture */
const SMALL: View = { w: 1120, h: 630, dpr: 2, touch: false };
const PHONE: View = { w: 844, h: 390, dpr: 3, touch: true };

/** what the page finds when it opens: a save, and no address of the computer this runs on */
const before = (save: object) => `(() => {
  try { if (!localStorage.length) localStorage.setItem('turbo-rush-3d-save-v1', ${JSON.stringify(JSON.stringify(save))}); } catch {}
  const parse = JSON.parse;
  JSON.parse = (s, f) => {
    const v = parse(s, f);
    if (v && v.self && Array.isArray(v.self.interfaces)) { v.self.interfaces = [{ name: 'Wi-Fi', address: '192.168.1.5', virtual: false }]; v.self.port = 47800; }
    return v;
  };
})()`;

async function open(name: string, url: string, view: View, save: object = {}) {
  return Page.open(name, url, async (p) => {
    await send('Emulation.setDeviceMetricsOverride', { width: view.w, height: view.h, deviceScaleFactor: view.dpr, mobile: view.touch }, p.session);
    if (view.touch) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, p.session);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: before(save) }, p.session);
  });
}

/** the page as it is now, made small in a page of its own */
let shrinker: Page | null = null;
async function take(p: Page, id: string) {
  const { data } = (await send('Page.captureScreenshot', { format: 'png' }, p.session)) as { data: string };
  if (big) fs.writeFileSync(path.join(OUT, `${id}.png`), Buffer.from(data, 'base64'));
  shrinker ??= await Page.open('shrinker', 'about:blank');
  const small = await shrinker.eval<string>(`(async () => {
    const pic = new Image();
    pic.src = 'data:image/png;base64,${data}';
    await pic.decode();
    let from = pic, w = pic.naturalWidth, h = pic.naturalHeight;
    const to = ${WIDE}, shrink = (nw, nh) => {
      const c = document.createElement('canvas');
      c.width = nw; c.height = nh;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(from, 0, 0, nw, nh);
      from = c; w = nw; h = nh;
    };
    while (w / 2 >= to) shrink(Math.round(w / 2), Math.round(h / 2));
    if (w !== to) shrink(to, Math.round((h * to) / w));
    return from.toDataURL('image/webp', ${QUALITY});
  })()`);
  const file = Buffer.from(small.slice(small.indexOf(',') + 1), 'base64');
  fs.writeFileSync(path.join(OUT, `${id}.webp`), file);
  console.log(`${id}.webp  ${(file.length / 1024).toFixed(1)} kB`);
}

/** players for a room: different cars, cards and photos */
const PLAYERS = [
  { netName: 'Alex', photo: 'driver1', nameStyle: 'fire', cardStyle: 'sunset', selectedCar: 'f2004', xp: 60000 },
  { netName: 'Sofia', photo: 'driver5', nameStyle: 'neon', cardStyle: 'galaxy', selectedCar: 'p963', xp: 400000 },
  { netName: 'Timur', photo: 'car4', nameStyle: 'toxic', cardStyle: 'forest', selectedCar: 'valkyrie', xp: 40000 },
  { netName: 'Leo', photo: 'driver6', nameStyle: 'gold', cardStyle: 'lava', selectedCar: 'fxxk', xp: 160000 },
  { netName: 'Anna', photo: 'car5', nameStyle: 'ice', cardStyle: 'ocean', selectedCar: 'gt40', xp: 20000 },
];
const ALL_CARS = ['f2004', 'p963', 'valkyrie', 'fxxk', 'gt40', 'polo'];

async function story() {
  const best = Object.fromEntries(Array.from({ length: 26 }, (_, i) => [i + 1, [1, 1, 2, 1, 3, 1, 1, 2][i % 8]]));
  const p = await open('story', `${SITE}/?debug&guest`, SMALL, { lang: 'en', storyDone: 26, storyBest: best, coins: 18450, owned: ALL_CARS, selectedCar: 'fxxk' });
  await p.waitText('Story', 40000);
  await p.click('Story');
  await p.waitFor(`!!document.querySelector('h2') && [...document.images].every((i) => i.complete)`, 20000);
  await sleep(1500);
  await take(p, 'story');
}

/** the page of the player who runs the LAN server: its address and the code for phones */
async function lan() {
  const { launchServer } = await import('../../server/launch.ts');
  const { setLogLevel } = await import('../../server/log.ts');
  setLogLevel('error');
  const { srv } = await launchServer({ port: LAN, udpPort: LAN_UDP, distDir: path.join(ROOT, 'dist'), fixedPort: true });
  try {
    const p = await open('lan', `${SITE}/?debug&guest&lan=localhost:${LAN}`, SMALL, { lang: 'en', ...PLAYERS[0], owned: ALL_CARS });
    await p.waitText('Multiplayer', 40000);
    await p.click('Multiplayer');
    await sleep(600);
    if (await p.hasButton('Local network play')) await p.click('Local network play');
    await p.waitText('192.168.1.5', 20000);
    await p.click('QR');
    await sleep(700);
    await p.eval(`document.querySelector('main').scrollTo(0, 165)`);
    await sleep(800);
    await take(p, 'lan');
  } finally {
    await srv.close();
  }
}

/** a room on (a local copy of) the online server with five players */
async function online() {
  const { startWorker } = await import('../../cloudflare/test/worker.ts');
  const worker = await startWorker(WORKER, { ALLOWED_ORIGINS: SITE, LOBBY_COUNTDOWN: '60' });
  try {
    let host: Page | null = null;
    let code = '';
    for (const who of PLAYERS) {
      // the friends come by the invite link
      const p = await open(who.netName, `${SITE}/?debug&guest${code && `&room=${code}`}`, SMALL, { lang: 'en', owned: ALL_CARS, ...who });
      if (!host) {
        host = p;
        await p.waitText('Multiplayer', 40000);
        await p.click('Multiplayer');
        await p.click('Private room');
        await p.waitText('Room name');
        await p.eval(`(() => { const l = [...document.querySelectorAll('h3')].find((h) => /players/i.test(h.textContent)); [...l.parentElement.querySelectorAll('button')].find((b) => b.textContent.trim() === '6').click(); })()`);
        await p.click('Create room 🚀');
        const shown = `document.querySelector('code')?.textContent || ''`;
        await p.waitFor(`/^[A-Z2-9]{6}$/.test(${shown})`, 15000, 'the code of the room');
        code = await p.eval<string>(shown);
      } else {
        await p.waitFor(`document.querySelector('#room-code')?.value === '${code}'`, 40000, 'the code from the link');
        await p.click('Join', `document.querySelector('form')`);
        await p.waitText("I'm ready", 15000);
        await p.click("I'm ready");
      }
    }
    // everybody's ping is measured, the last message has gone
    await sleep(6000);
    await take(host!, 'online');
  } finally {
    worker.stop();
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const list = wanted.length ? wanted : [...STAGED, ...PAGES];
  const bad = list.filter((x) => !STAGED.includes(x) && !PAGES.includes(x));
  if (bad.length) throw new Error(`no such picture: ${bad.join(', ')}`);
  process.env.VITE_MULTIPLAYER_URL = `http://localhost:${WORKER}`;
  const vite = await createServer({
    root: ROOT,
    cacheDir: path.join(os.tmpdir(), 'rmr-shots-vite'),
    server: { port: PORT, strictPort: true, hmr: false },
    logLevel: 'error',
  });
  await vite.listen();
  const browser = await launchBrowser(['localhost', '127.0.0.1'], { gpu: true });
  let failed = 0;
  try {
    let desk: Page | null = null;
    for (const id of list) {
      try {
        if (id === 'story') await story();
        else if (id === 'lan') await lan();
        else if (id === 'online') await online();
        else {
          const url = `${SITE}/scripts/art/shots/index.html?debug`;
          const p = id === 'phone' ? await open('phone', url, PHONE) : (desk ??= await open('stage', url, DESK));
          await p.waitFor('window.shotsReady === true', 120000, 'the stage');
          console.log(id, JSON.stringify(await p.eval(`window.shoot(${JSON.stringify(id)}, ${seed})`)));
          await take(p, id);
        }
      } catch (e) {
        failed++;
        console.error(`${id}: ${e instanceof Error ? e.message : e}`);
      }
    }
  } finally {
    await browser.stop();
    await vite.close();
  }
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
