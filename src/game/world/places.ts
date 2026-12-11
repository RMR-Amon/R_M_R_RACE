/** What stands where in each of the twelve places. */
import type { SeasonId } from '../../data/seasons';
import type { ThemeId } from '../types';
import type { Species } from './flora';
import { HALF } from './land';
import { LANDMARKS } from './landmarks';
import type { HouseLook, Site } from './site';
import { SURF, type SignDef } from './walls';

interface Town {
  /** the fronts along the road: [width from, to, height from, to] */
  front: [number, number, number, number];
  /** the houses behind them */
  back: [number, number, number, number];
  looks: HouseLook[];
  high?: HouseLook[];
  /** how much of the room is built on */
  dense: number;
  /** towers on the horizon: how many, how high */
  skyline?: [number, number];
  signs?: number;
}

interface Place {
  lamps: 'mast' | 'lantern' | 'flood';
  lampStep: number;
  marks: string[];
  town?: Town;
  /** along the road and in the open: kinds with their share */
  street: [Species, number][];
  wild: [Species, number][];
  /** plants per hectare in the open */
  wildness: number;
  /** boats and ships on the water */
  afloat?: string[];
}

const H = (surf: number, color: string, roof: HouseLook['roof'] = 'flat', roofColor?: string, shop = false): HouseLook => ({ surf, color, roof, roofColor, shop });

const PLACES: Record<ThemeId, Place> = {
  tashkent: {
    lamps: 'lantern', lampStep: 34,
    marks: ['minor', 'chorsu', 'tvTower', 'hotel'],
    town: {
      front: [16, 30, 10, 22], back: [18, 34, 14, 34], dense: 0.6, skyline: [26, 60],
      looks: [H(SURF.panel, '#f2e8d4', 'flat', undefined, true), H(SURF.plaster, '#f0e2c0', 'hip', '#b8704c', true), H(SURF.panel, '#e4ecec'), H(SURF.plaster, '#e8d0b0', 'flat', undefined, true)],
      high: [H(SURF.office, '#dfe8ec', 'crown'), H(SURF.glass, '#a8d0dc', 'crown')],
    },
    street: [['tree', 3], ['poplar', 2], ['bush', 1]], wild: [['tree', 3], ['poplar', 2], ['bush', 2]], wildness: 22,
  },
  tokyo: {
    lamps: 'mast', lampStep: 40,
    marks: ['tokyoTower', 'pagoda', 'shrine'],
    town: {
      front: [11, 20, 18, 44], back: [14, 26, 24, 74], dense: 0.85, skyline: [60, 130], signs: 3,
      looks: [H(SURF.tokyo, '#e8e6ea', 'flat', undefined, true), H(SURF.tokyo, '#c8ccd8', 'flat', undefined, true), H(SURF.office, '#d8d4dc', 'flat', undefined, true), H(SURF.brick, '#c8a898', 'flat', undefined, true)],
      high: [H(SURF.glass, '#8898b8', 'crown'), H(SURF.office, '#b8bccc', 'crown')],
    },
    street: [['tree', 3], ['bush', 1]], wild: [['tree', 3], ['bush', 1]], wildness: 12,
  },
  nature: { lamps: 'lantern', lampStep: 0, marks: ['barn', 'windmill', 'balloon', 'balloon', 'windmill', 'cabin', 'balloon', 'balloon', 'barn', 'windmill'], street: [['tree', 3], ['bush', 3], ['poplar', 1]], wild: [['tree', 5], ['pine', 2], ['bush', 3], ['poplar', 1]], wildness: 34 },
  miami: {
    lamps: 'mast', lampStep: 40,
    marks: ['wheel'],
    town: {
      front: [18, 32, 10, 20], back: [18, 30, 24, 70], dense: 0.6, skyline: [40, 120], signs: 1,
      looks: [H(SURF.deco, '#ffc2d2', 'flat', undefined, true), H(SURF.deco, '#a8e8e4', 'flat', undefined, true), H(SURF.deco, '#fff0c0', 'flat', undefined, true), H(SURF.deco, '#f4f0ff')],
      high: [H(SURF.glass, '#9cb4d8', 'crown'), H(SURF.office, '#f0f0f8', 'crown')],
    },
    street: [['palm', 5], ['bush', 1]], wild: [['palm', 4], ['bush', 2]], wildness: 14, afloat: ['yacht', 'yacht', 'yacht', 'yacht', 'yacht', 'yacht'],
  },
  dubai: {
    lamps: 'mast', lampStep: 42,
    marks: ['needle', 'sail', 'frame', 'twist', 'twist'],
    town: {
      front: [20, 32, 12, 40], back: [20, 32, 40, 130], dense: 0.42, skyline: [44, 190],
      looks: [H(SURF.office, '#f4ead4', 'flat', undefined, true), H(SURF.glass, '#b8d0dc'), H(SURF.villa, '#f0e0c0', 'flat', undefined, true)],
      high: [H(SURF.glass, '#a4c4d8', 'crown'), H(SURF.glass, '#d8c8a0', 'crown'), H(SURF.office, '#e8eef0', 'crown')],
    },
    street: [['palm', 5], ['bush', 1]], wild: [['palm', 3], ['bush', 1]], wildness: 6, afloat: ['yacht', 'yacht', 'yacht'],
  },
  alpine: { lamps: 'lantern', lampStep: 0, marks: ['church', 'cableCar', 'chalet', 'chalet', 'chalet', 'chalet', 'chalet', 'chalet', 'chalet', 'chalet'], street: [['pine', 5], ['bush', 1]], wild: [['pine', 8], ['tree', 1]], wildness: 52 },
  la: {
    lamps: 'mast', lampStep: 44,
    marks: ['letters', 'wheel', 'station'],
    town: {
      front: [16, 28, 6, 13], back: [16, 26, 8, 22], dense: 0.5, skyline: [34, 150], signs: 1,
      looks: [H(SURF.villa, '#f2dcc0', 'hip', '#b8583c'), H(SURF.deco, '#f4e0d0', 'flat', undefined, true), H(SURF.plaster, '#f0e8dc', 'flat', undefined, true), H(SURF.brick, '#c89878', 'flat', undefined, true)],
      high: [H(SURF.office, '#d8c8c0', 'crown'), H(SURF.glass, '#a8a4c0', 'crown')],
    },
    street: [['palm', 5], ['bush', 1]], wild: [['palm', 2], ['bush', 3], ['cypress', 2], ['tree', 1]], wildness: 16, afloat: ['yacht', 'yacht', 'yacht'],
  },
  desert: { lamps: 'mast', lampStep: 0, marks: ['arch', 'station', 'waterTower', 'arch', 'windmill', 'waterTower', 'balloon'], street: [['cactus', 2], ['bush', 2]], wild: [['cactus', 3], ['bush', 4]], wildness: 13 },
  forest: { lamps: 'lantern', lampStep: 0, marks: ['cabin', 'logs', 'cabin', 'logs', 'logs', 'cabin', 'logs'], street: [['pine', 4], ['tree', 3], ['bush', 2]], wild: [['pine', 7], ['tree', 4], ['bush', 1]], wildness: 95 },
  coast: { lamps: 'lantern', lampStep: 46, marks: ['lighthouse', 'chalet', 'windmill', 'windmill'], street: [['cypress', 3], ['bush', 3], ['palm', 1]], wild: [['cypress', 3], ['tree', 3], ['bush', 4]], wildness: 24, afloat: ['yacht', 'yacht', 'yacht', 'yacht', 'ship'],
    town: { front: [10, 16, 6, 11], back: [10, 14, 6, 10], dense: 0.16, looks: [H(SURF.villa, '#fff4e4', 'hip', '#c4623c'), H(SURF.villa, '#f8d8b8', 'hip', '#b8583c'), H(SURF.villa, '#f4e8d0', 'gable', '#c4623c')] } },
  industrial: {
    lamps: 'flood', lampStep: 46,
    marks: ['refinery', 'crane', 'containers', 'containers', 'tanks', 'crane', 'containers', 'containers', 'refinery', 'containers', 'tanks', 'containers', 'crane', 'containers'],
    town: {
      front: [22, 36, 8, 15], back: [24, 38, 9, 20], dense: 0.42, skyline: [18, 60],
      looks: [H(SURF.metal, '#8c9aa4', 'gable', '#6a6e74'), H(SURF.brick, '#b87058', 'flat'), H(SURF.metal, '#b89058', 'gable', '#5c6068'), H(SURF.concrete, '#a8a49c')],
    },
    street: [['bush', 1]], wild: [['bush', 2], ['tree', 1]], wildness: 5, afloat: ['ship', 'ship', 'ship'],
  },
  snowcity: {
    lamps: 'lantern', lampStep: 30,
    marks: ['christmas', 'church', 'christmas'],
    town: {
      front: [13, 24, 10, 21], back: [16, 26, 14, 30], dense: 0.68, skyline: [26, 60],
      looks: [H(SURF.brick, '#c88a70', 'hip', '#5a4a48', true), H(SURF.plaster, '#f0d8a8', 'gable', '#6a4a40', true), H(SURF.plaster, '#a8c0d4', 'hip', '#4a5464', true), H(SURF.villa, '#e8b8a0', 'gable', '#5a4a48', true)],
    },
    street: [['pine', 3], ['tree', 2]], wild: [['pine', 4], ['tree', 2]], wildness: 22,
  },
};

const s = (text: string, bg: string, fg: string, neon = false, tall = false): SignDef => ({ text, bg, fg, neon, tall });
const COMMON = [s('R_M_R', '#c2334f', '#ffffff'), s('NITRO', '#1a6fd0', '#ffe04a'), s('TURBO', '#f2b41c', '#16181c'), s('APEX', '#15181f', '#ff5a3c'), s('DRIFT', '#7a2fc0', '#ffffff'), s('V12', '#f2f2ee', '#c2334f')];
const SIGNS: Partial<Record<ThemeId, SignDef[]>> = {
  tokyo: [
    s('ラーメン', '#2a0d18', '#ff5a4a', true), s('東京', '#14102a', '#ff4fb4', true, true), s('カラオケ', '#0e1a30', '#4ae0ff', true, true), s('寿司', '#f2f2ee', '#d8302a'), s('ゲーム', '#1c0d30', '#c07aff', true, true), s('電気街', '#c8202a', '#fff04a', false, true),
    s('HOTEL', '#101828', '#5ad0ff', true), s('レース', '#200d20', '#ffd24a', true), s('居酒屋', '#3a1408', '#ffa03c', true, true), s('OPEN 24', '#0c2018', '#4aff9c', true), s('薬', '#1c8a4c', '#ffffff', false, true), s('タクシー', '#e8b41c', '#16181c'),
  ],
  miami: [s('OCEAN', '#14102a', '#3ae8ff', true), s('PALMS', '#200d24', '#ff5ab4', true), s('CLUB', '#180d2c', '#c07aff', true), s('HOTEL', '#0d1a2c', '#ff7a5a', true), s('BEACH BAR', '#0d2024', '#4affc8', true), s('SUNSET', '#2a0d18', '#ffb04a', true)],
  la: [s('DINER', '#2a1210', '#ff6a4a', true), s('MOTEL', '#101c2c', '#5ae0ff', true), s('SURF', '#1c8ab8', '#ffffff'), s('TACOS', '#f2b41c', '#b8302a')],
  tashkent: [s('CHOYXONA', '#1a7f9c', '#ffffff'), s('PLOV', '#f2b41c', '#7a2a14'), s('NON', '#f4ecd8', '#b8602a'), s('TOSHKENT', '#1c5a8c', '#ffffff')],
  dubai: [s('GOLD', '#1c1810', '#f0c850'), s('SOUK', '#c9a13b', '#ffffff')],
  snowcity: [s('CAFE', '#4a1c14', '#ffcf8e', true), s('BAKERY', '#8a3c24', '#fff0d8'), s('2027', '#14304c', '#ffe07a', true)],
};
export const signsOf = (p: ThemeId): SignDef[] => [...(SIGNS[p] ?? []), ...COMMON];

const GREEN: Record<Species, string[]> = {
  tree: ['#4f7f2c', '#5f8f34', '#6f9a3a', '#48762c'], poplar: ['#648f38', '#587f34'], bare: ['#6a5a4a'], pine: ['#2f5a34', '#386640', '#2a5030'], palm: ['#4f8a38', '#5f9640'],
  cypress: ['#2f5630', '#3a6238'], bush: ['#4f7a30', '#648a3a', '#567f34'], cactus: ['#5c8a4a'], tuft: ['#6f9a3c', '#84a848', '#5f8a34'], person: ['#ffffff'],
};

/** which plant grows there in this season, and its colours */
function seasonal(sp: Species, season: SeasonId, place: ThemeId, site: Site): [Species, string[]] {
  const leafy = sp === 'tree' || sp === 'poplar';
  const litter = site.style.litter;
  if (season === 'winter' && leafy) return ['bare', GREEN.bare];
  if (season === 'autumn' && (leafy || sp === 'bush') && place !== 'miami') return [sp, sp === 'poplar' ? ['#d8a828', '#e0b838'] : ['#c8541c', '#d8842a', '#d8a82c', '#a83a1c', '#8a8a34']];
  if (season === 'spring' && sp === 'tree' && litter && site.rng.chance(0.7)) return [sp, [litter[0], litter[0], litter[1]]];
  if (season === 'spring' && leafy) return [sp, ['#86b83c', '#78aa38']];
  if (place === 'desert' && sp === 'bush') return [sp, ['#8a8a4c', '#a0925a']];
  return [sp, GREEN[sp]];
}

const choose = (site: Site, list: [Species, number][]) => {
  let k = site.rng.next() * list.reduce((a, b) => a + b[1], 0);
  for (const [sp, w] of list) if ((k -= w) <= 0) return sp;
  return list[0][0];
};

export function furnish(site: Site, place: ThemeId, season: SeasonId) {
  const p = PLACES[place];
  const { rng, land } = site;
  const plant = (list: [Species, number][], x: number, z: number, size: number) => {
    const [sp, colors] = seasonal(choose(site, list), season, place, site);
    site.plant(sp, x, z, size, colors);
  };
  site.crowd();
  // ---- what the place is known for
  for (const id of p.marks) {
    const m = LANDMARKS[id];
    const at = site.spot(m.r, 5, m.far ?? 130);
    if (!at) continue;
    const { lo, hi } = land.uneven(at.x, at.z, m.r * 0.6);
    const b = site.kit.at(at.x, lo + (hi - lo) * 0.4, at.z, at.yaw);
    b.seed(rng.int(1, 250));
    m.draw(b, site);
  }
  if (land.sea)
    for (const id of p.afloat ?? []) {
      const m = LANDMARKS[id];
      for (let t = 0; t < 60; t++) {
        const x = rng.range(-HALF, HALF) * 1.1;
        const z = rng.range(-HALF, HALF) * 1.1;
        const out = land.seaward(x, z);
        if (out < m.r + 14 || out > m.r + 160) continue;
        m.draw(site.kit.at(x, land.waterY, z, rng.range(0, 6.28)), site);
        break;
      }
    }
  // ---- houses: fronts along the road, others behind them
  const t = p.town;
  if (t) {
    const row = (off: number, size: Town['front'], high: boolean) => {
      const step = (size[0] + size[1]) / 2 + (high ? 9 : 4);
      site.along(step, off, (q) => {
        if (!rng.chance(high ? t.dense : Math.min(1, t.dense * 1.25)) || site.blocked(q.d, q.x, q.z, 6)) return;
        const w = rng.range(size[0], size[1]);
        const d = rng.range(size[0], size[1]) * 0.8;
        const x = q.x - Math.sin(q.yaw) * (d / 2);
        const z = q.z - Math.cos(q.yaw) * (d / 2);
        const r = Math.max(w, d) / 2;
        if (!site.free(x, z, r, 1)) return;
        const { lo, hi } = land.uneven(x, z, r);
        if (hi - lo > 7) return;
        site.take(x, z, r);
        const h = size[2] + (size[3] - size[2]) * rng.next() ** 1.6;
        const look = rng.pick(high && t.high && h > (size[2] + size[3]) / 2.6 ? t.high : t.looks);
        const metal = look.surf === SURF.metal || look.surf === SURF.concrete;
        site.house(x, z, q.yaw, w, d, h, { ...look, floor: metal ? 2.6 : undefined, sign: high ? 0 : rng.int(0, t.signs ?? 0) + (t.signs && rng.chance(0.5) ? 1 : 0) });
      }, off * 0.37);
    };
    row(land.form.pave ? 9 : 14, t.front, false);
    row(46, t.back, true);
    row(88, t.back, true);
    row(134, t.back, true);
    if (t.skyline) {
      const [n, top] = t.skyline;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng.range(-0.04, 0.04);
        const r = rng.range(680, 860);
        const x = Math.sin(a) * r;
        const z = Math.cos(a) * r;
        if (land.seaward(x, z) > -40 || land.shoreDist(x, z) < 30) continue;
        const w = rng.range(24, 40);
        site.house(x, z, a + Math.PI, w, w * rng.range(0.7, 1), top * rng.range(0.35, 1), rng.pick(t.high ?? t.looks));
      }
    }
  }
  if (p.lampStep && site.style.lights >= 0) site.lamps(p.lamps, p.lampStep);
  site.boards(p.town ? 92 : 150);
  // ---- green along the road
  const beside = t ? 13 : 11;
  site.along(beside, t ? 5.4 : 8, (q) => {
    if (site.blocked(q.d, q.x, q.z, t ? 4 : 2) || rng.chance(t ? 0.25 : 0.4)) return;
    const x = q.x + rng.range(-1, 1) * (t ? 0.4 : 3);
    const z = q.z + rng.range(-1, 1) * (t ? 0.4 : 3);
    if (land.roadDist(x, z) < 3.4 || land.shoreDist(x, z) < 3 || (!t && !site.free(x, z, 2, 1.5))) return;
    plant(p.street, x, z, t ? 0.85 : 1.05);
  }, 5);
  // ---- the open land: groves and clearings
  const n = Math.round((((HALF * 2) ** 2 / 10000) * p.wildness * 1.5) * site.amount);
  for (let i = 0; i < n; i++) {
    const x = rng.range(-HALF, HALF);
    const z = rng.range(-HALF, HALF);
    if (land.noise.fbm(x / 70 + 50, z / 70, 3) < rng.range(-0.5, 0.45)) continue;
    const d = land.roadDist(x, z);
    if (d < 9 || land.shoreDist(x, z) < 4 || !site.free(x, z, 1.5, 4)) continue;
    const y = land.at(x, z);
    if (Math.abs(land.at(x + 3, z) - y) + Math.abs(land.at(x, z + 3) - y) > 4.4) continue;
    plant(p.wild, x, z, rng.range(0.95, 1.5));
  }
  // grass behind the walls
  if (!land.form.pave && place !== 'desert' && season !== 'winter') {
    const m = Math.round(5200 * site.amount);
    const colors = season === 'autumn' ? ['#b09a48', '#a08a3c', '#8f8a40'] : season === 'spring' ? ['#8cc048', '#7cb440'] : GREEN.tuft;
    for (let i = 0; i < m; i++) {
      const s1 = site.track.oval ? null : site.track.samples[rng.int(0, site.track.samples.length - 1)];
      if (!s1) break;
      const lat = (rng.chance(0.5) ? 1 : -1) * (site.edge + rng.range(1.2, 12));
      const x = s1.x + s1.nx * lat;
      const z = s1.z + s1.nz * lat;
      if (land.roadDist(x, z) < 1 || site.blocked(s1.d, x, z, 2) || land.shoreDist(x, z) < 3) continue;
      site.plant('tuft', x, z, 1.1, colors);
    }
  }
}
