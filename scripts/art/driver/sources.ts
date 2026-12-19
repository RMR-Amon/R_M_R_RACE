/**
 * Where the driver's figure comes from: the MakeHuman community (makehumancommunity.org). Body, skeleton,
 * skins, hair, gloves, boots and cap are free of any conditions (CC0); the racing suit is by
 * Elvaerwyn (CC BY, named on the game's information page). The files are fetched once and kept outside the
 * repository; only what the game needs of them is built into src/assets/driver/.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Sources } from './figure';

const RAW = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/';
const PACKS = 'https://files.makehumancommunity.org/asset_packs/';

const TARGETS = [
  'caucasian-male-young',
  'african-male-young',
  'asian-male-young',
  'universal-male-young-averagemuscle-averageweight',
  'universal-male-young-averagemuscle-minweight',
  'universal-male-young-maxmuscle-averageweight',
  'universal-male-young-maxmuscle-minweight',
  'height/male-young-averagemuscle-averageweight-maxheight',
  'proportions/male-young-averagemuscle-averageweight-idealproportions',
  'proportions/male-young-maxmuscle-averageweight-idealproportions',
].map((t) => `targets/macrodetails/${t}.target`);
const FACE = ['mouth-corner-puller', 'eye-left-slit', 'eye-right-slit'].map((t) => `targets/expression/units/caucasian/${t}.target`);

const FILES = { base: ['3dobjs/base.obj', 'rigs/default.mhskel', 'rigs/default_weights.mhw', ...TARGETS, ...FACE] };

/** pack -> what is taken out of it */
const ZIPS: Record<string, string[]> = {
  'makehuman_system_assets/makehuman_system_assets_cc0.zip': [
    'skins/young_caucasian_male/',
    'skins/young_african_male/',
    'hair/short01/',
    'hair/short02/',
    'hair/short04/',
    'eyebrows/eyebrow012/',
    'eyelashes/eyelashes01/',
    'eyes/low-poly/',
  ],
  'suits03/suits03_cc-by.zip': ['clothes/elvs_racing_fire_suit_male1/'],
  'gloves01/gloves01_cc0.zip': ['clothes/toigo_gloves_medium/'],
  'shoes01/shoes01_cc0.zip': ['clothes/toigo_ankle_boots_male/'],
  'hats01/hats01_cc0.zip': ['clothes/toigo_maga_hat/'],
};

async function get(url: string, range?: [number, number]) {
  const r = await fetch(url, range && { headers: { range: `bytes=${range[0]}-${range[1] - 1}` } });
  if (!r.ok || (range && r.status !== 206)) throw new Error(`${url}: ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/** takes single files out of a zip on a server, without loading the rest of it */
async function unzip(url: string, want: string[], dir: string) {
  const size = Number((await fetch(url, { method: 'HEAD' })).headers.get('content-length'));
  const tail = await get(url, [Math.max(0, size - 70000), size]);
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) throw new Error(`${url}: not a zip`);
  const list = await get(url, [tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 16) + tail.readUInt32LE(end + 12)]);
  for (let o = 0; o + 46 <= list.length && list.readUInt32LE(o) === 0x02014b50; ) {
    const [method, packed, full] = [list.readUInt16LE(o + 10), list.readUInt32LE(o + 20), list.readUInt32LE(o + 24)];
    const [n, extra, note] = [list.readUInt16LE(o + 28), list.readUInt16LE(o + 30), list.readUInt16LE(o + 32)];
    const at = list.readUInt32LE(o + 42);
    const name = list.toString('utf8', o + 46, o + 46 + n);
    o += 46 + n + extra + note;
    if (name.endsWith('/') || name.endsWith('.thumb') || !want.some((w) => name.startsWith(w))) continue;
    const to = path.resolve(dir, name);
    if (!to.startsWith(path.resolve(dir) + path.sep)) throw new Error(`bad name in ${url}`);
    if (fs.existsSync(to)) continue;
    // (the entry's own header in front of its data may be longer than the one in the list)
    const raw = await get(url, [at, Math.min(size, at + 30 + n + extra + packed + 1024)]);
    const from = 30 + raw.readUInt16LE(26) + raw.readUInt16LE(28);
    const body = raw.subarray(from, from + packed);
    const data = method === 8 ? zlib.inflateRawSync(body) : body;
    if (data.length !== full) throw new Error(`${name}: ${data.length} of ${full} bytes`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, data);
  }
}

/** fetches what is missing in `dir` */
export async function fetchSources(dir: string): Promise<Sources> {
  for (const f of FILES.base) {
    const to = path.join(dir, f);
    if (fs.existsSync(to)) continue;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, await get(RAW + f));
  }
  for (const [zip, want] of Object.entries(ZIPS)) {
    const here = path.join(dir, path.basename(zip, '.zip'));
    const mark = path.join(here, 'complete.json');
    if (fs.existsSync(mark) && fs.readFileSync(mark, 'utf8') === JSON.stringify(want)) continue;
    await unzip(PACKS + zip, want, here);
    fs.writeFileSync(mark, JSON.stringify(want));
  }
  const sys = path.join(dir, 'makehuman_system_assets_cc0');
  const clothes = (pack: string, name: string, file = name) => path.join(dir, pack, 'clothes', name, `${file}.mhclo`);
  return {
    mh: dir,
    sys,
    suit: clothes('suits03_cc-by', 'elvs_racing_fire_suit_male1'),
    gloves: clothes('gloves01_cc0', 'toigo_gloves_medium'),
    boots: clothes('shoes01_cc0', 'toigo_ankle_boots_male'),
    hair: Object.fromEntries(['short01', 'short02', 'short04'].map((h) => [h, path.join(sys, 'hair', h, `${h}.mhclo`)])),
    gear: {
      cap: clothes('hats01_cc0', 'toigo_maga_hat'),
    },
  };
}
