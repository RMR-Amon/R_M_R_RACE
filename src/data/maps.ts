import type { ThemeId } from '../game/types';
import type { SeasonId } from './seasons';
import { t, type TKey } from '../i18n';

export interface MapDef {
  id: string;
  /** the place: how the map looks (see game/world) */
  theme: ThemeId;
  /** corners of the closed track centre line (x, z) in metres: straight between them, rounded where they bend */
  points: [number, number][];
  width: number;
  arena?: boolean;
  /** battle arena: an ellipse with semi-axes a (x) and b (z), drivable everywhere inside */
  oval?: { a: number; b: number };
  seed: number;
  /** how far the road climbs between its lowest and its highest point (m) */
  relief?: number;
  /** where the straight of the jump over the river starts (m along the road) */
  jump?: number;
  /**
   * The river crosses the road twice: under the jump, and under a bridge at `bridge` metres. `bends`:
   * how it turns outside the loop beyond the jump and beyond the bridge (1 / radius).
   */
  river?: { bridge: number; bends: [number, number] };
  /** stretches of the road inside a tunnel, [start, end] in metres */
  tunnels?: [number, number][];
  /** shortcuts as [leave, rejoin] main-road distances */
  shortcuts?: [number, number][];
  // (jump, river, tunnels and shortcuts are found by scripts/tracks.ts --find and checked when built)
  /** the seasons that make sense here; the first one is what the place is known for */
  seasons: SeasonId[];
}

export interface ThemeInfo {
  id: ThemeId;
  emoji: string;
  gradient: string;
  accent: string;
}

export const THEMES: Record<ThemeId, ThemeInfo> = {
  tashkent: { id: 'tashkent', emoji: '🕌', gradient: 'from-sky-300 via-cyan-500 to-teal-700', accent: '#22d3ee' },
  tokyo: { id: 'tokyo', emoji: '🗼', gradient: 'from-fuchsia-500 via-purple-700 to-slate-900', accent: '#e879f9' },
  nature: { id: 'nature', emoji: '🏞️', gradient: 'from-lime-300 via-emerald-500 to-sky-600', accent: '#84cc16' },
  miami: { id: 'miami', emoji: '🌴', gradient: 'from-pink-400 via-fuchsia-600 to-indigo-900', accent: '#f472b6' },
  dubai: { id: 'dubai', emoji: '🏙️', gradient: 'from-amber-200 via-yellow-500 to-sky-600', accent: '#fbbf24' },
  alpine: { id: 'alpine', emoji: '🏔️', gradient: 'from-sky-200 via-blue-500 to-slate-700', accent: '#93c5fd' },
  la: { id: 'la', emoji: '🌇', gradient: 'from-amber-300 via-rose-500 to-purple-800', accent: '#fb7185' },
  desert: { id: 'desert', emoji: '🏜️', gradient: 'from-amber-300 via-orange-500 to-red-700', accent: '#f59e0b' },
  forest: { id: 'forest', emoji: '🌲', gradient: 'from-emerald-300 via-green-700 to-slate-800', accent: '#4ade80' },
  coast: { id: 'coast', emoji: '🌊', gradient: 'from-orange-300 via-rose-400 to-blue-700', accent: '#38bdf8' },
  industrial: { id: 'industrial', emoji: '🏭', gradient: 'from-orange-400 via-slate-600 to-slate-900', accent: '#fb923c' },
  snowcity: { id: 'snowcity', emoji: '🎄', gradient: 'from-sky-300 via-indigo-600 to-slate-900', accent: '#a5b4fc' },
};

export const themeName = (id: ThemeId) => t(`map.${id}.name` as TKey);
export const mapName = (m: MapDef) => t(`map.${m.id}.name` as TKey);
export const mapDesc = (m: MapDef) => t(`map.${m.id}.desc` as TKey);

export const RACE_MAPS: MapDef[] = [
  {
    id: 'tashkent',
    theme: 'tashkent',
    width: 34,
    seed: 11,
    relief: 7,
    seasons: ['summer', 'autumn', 'winter', 'spring'],
    jump: 490,
    river: { bridge: 1520, bends: [0, 0] },
    tunnels: [[1630, 1840]],
    shortcuts: [[890, 1300]],
    points: [
      [0, -370], [300, -370], [400, -290], [410, -150], [410, 60], [310, 150], [130, 130], [50, 210],
      [110, 330], [30, 410], [-320, 410], [-410, 330], [-410, 130], [-310, 40], [-250, -60], [-330, -170],
      [-400, -240], [-370, -340], [-280, -370],
    ],
  },
  {
    id: 'tokyo',
    theme: 'tokyo',
    width: 32,
    seed: 23,
    relief: 9,
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    jump: 1580,
    river: { bridge: 2520, bends: [0, 0] },
    tunnels: [[270, 500], [1830, 2060]],
    shortcuts: [[650, 1190]],
    points: [
      [0, -390], [330, -390], [410, -310], [410, -110], [340, -50], [210, -40], [150, 20], [170, 130],
      [240, 190], [360, 200], [430, 270], [410, 370], [330, 410], [-20, 410], [-110, 340], [-130, 230],
      [-210, 170], [-370, 160], [-440, 80], [-440, -160], [-370, -230], [-270, -230], [-190, -270], [-180, -350],
      [-110, -390],
    ],
  },
  {
    id: 'nature',
    theme: 'nature',
    width: 34,
    seed: 37,
    relief: 22,
    seasons: ['summer', 'autumn', 'winter', 'spring'],
    jump: 2180,
    river: { bridge: 1700, bends: [0, 0] },
    tunnels: [[590, 820]],
    shortcuts: [[1210, 1590]],
    points: [
      [0, -380], [240, -380], [390, -310], [430, -160], [330, -30], [180, 10], [130, 130], [210, 230],
      [340, 250], [440, 300], [440, 390], [350, 440], [20, 440], [-120, 370], [-170, 230], [-300, 160],
      [-430, 90], [-450, -80], [-360, -180], [-350, -300], [-240, -380],
    ],
  },
  {
    id: 'miami',
    theme: 'miami',
    width: 34,
    seed: 41,
    relief: 6,
    seasons: ['summer', 'autumn'],
    jump: 590,
    river: { bridge: 220, bends: [0, 0] },
    tunnels: [[1530, 1760]],
    shortcuts: [[820, 1460], [2470, 2930]],
    points: [
      [0, -370], [270, -370], [380, -300], [400, -170], [400, 170], [370, 320], [260, 390], [120, 380],
      [50, 300], [40, 190], [-40, 120], [-170, 120], [-230, 190], [-240, 300], [-310, 380], [-400, 360],
      [-430, 270], [-420, 50], [-330, -30], [-190, -40], [-110, -110], [-150, -200], [-290, -230], [-400, -270],
      [-400, -350], [-290, -370],
    ],
  },
  {
    id: 'dubai',
    theme: 'dubai',
    width: 36,
    seed: 53,
    relief: 8,
    seasons: ['summer'],
    jump: 1650,
    river: { bridge: 2540, bends: [0, 0] },
    tunnels: [[470, 700]],
    shortcuts: [[1090, 1580]],
    points: [
      [0, -400], [320, -400], [430, -320], [440, -190], [360, -90], [240, -50], [170, 40], [200, 150],
      [310, 220], [420, 270], [450, 360], [380, 430], [250, 440], [-90, 440], [-230, 380], [-270, 260],
      [-380, 190], [-440, 90], [-440, -180], [-400, -310], [-310, -395], [-210, -400],
    ],
  },
  {
    id: 'alpine',
    theme: 'alpine',
    width: 32,
    seed: 61,
    relief: 34,
    seasons: ['winter', 'summer', 'autumn', 'spring'],
    jump: 1650,
    river: { bridge: 2060, bends: [0, 0] },
    tunnels: [[570, 800], [3030, 3260]],
    shortcuts: [[1060, 1590], [2520, 2960]],
    points: [
      [0, -390], [270, -390], [400, -320], [410, -190], [310, -120], [120, -130], [50, -70], [60, 0],
      [140, 40], [320, 30], [420, 100], [400, 230], [290, 290], [-40, 290], [-120, 370], [-240, 410],
      [-370, 370], [-420, 260], [-370, 160], [-210, 130], [-140, 60], [-190, -30], [-340, -50], [-420, -130],
      [-410, -310], [-320, -390],
    ],
  },
  {
    id: 'la',
    theme: 'la',
    width: 36,
    seed: 67,
    relief: 14,
    seasons: ['summer', 'spring'],
    jump: 1760,
    river: { bridge: 540, bends: [0, 0] },
    tunnels: [[2750, 2980]],
    shortcuts: [[1180, 1590], [2000, 2540]],
    points: [
      [0, -370], [330, -370], [420, -290], [420, -80], [350, -10], [200, 0], [140, 70], [160, 180],
      [250, 240], [370, 250], [430, 320], [390, 400], [300, 420], [-240, 420], [-380, 390], [-440, 310],
      [-400, 200], [-290, 160], [-200, 100], [-190, 0], [-270, -70], [-390, -110], [-440, -200], [-410, -310],
      [-310, -370],
    ],
  },
  {
    id: 'desert',
    theme: 'desert',
    width: 36,
    seed: 71,
    relief: 18,
    seasons: ['summer'],
    jump: 1730,
    river: { bridge: 3380, bends: [0, 0] },
    tunnels: [[270, 500]],
    shortcuts: [[1220, 1670]],
    points: [
      [0, -430], [370, -430], [490, -350], [500, -210], [410, -100], [280, -60], [200, 40], [230, 160],
      [350, 230], [470, 280], [510, 370], [430, 440], [60, 440], [-60, 370], [-110, 240], [-240, 180],
      [-390, 200], [-500, 140], [-520, 0], [-440, -110], [-440, -240], [-480, -350], [-380, -430],
    ],
  },
  {
    id: 'forest',
    theme: 'forest',
    width: 32,
    seed: 73,
    relief: 20,
    seasons: ['summer', 'autumn', 'winter', 'spring'],
    jump: 1560,
    river: { bridge: 2200, bends: [0, 0] },
    tunnels: [[2470, 2680]],
    shortcuts: [[140, 710], [950, 1480]],
    points: [
      [0, -380], [220, -380], [350, -310], [370, -180], [280, -90], [170, -50], [130, 50], [200, 140],
      [340, 160], [430, 230], [420, 350], [320, 420], [-80, 420], [-190, 350], [-200, 220], [-310, 150],
      [-430, 100], [-470, -30], [-390, -150], [-410, -290], [-340, -370], [-240, -380],
    ],
  },
  {
    id: 'coast',
    theme: 'coast',
    width: 34,
    seed: 79,
    relief: 20,
    seasons: ['summer', 'autumn', 'spring'],
    jump: 1390,
    river: { bridge: 980, bends: [0, 0] },
    tunnels: [[530, 760]],
    shortcuts: [[2400, 2790]],
    points: [
      [0, -420], [240, -420], [380, -370], [430, -260], [350, -140], [360, -30], [430, 60], [430, 320],
      [350, 400], [220, 450], [-60, 460], [-150, 390], [-170, 260], [-280, 190], [-410, 200], [-480, 120],
      [-470, -20], [-360, -90], [-250, -140], [-240, -240], [-330, -300], [-330, -380], [-230, -420],
    ],
  },
  {
    id: 'industrial',
    theme: 'industrial',
    width: 34,
    seed: 89,
    relief: 6,
    seasons: ['summer', 'autumn', 'winter'],
    jump: 1310,
    river: { bridge: 540, bends: [0, 0] },
    tunnels: [[710, 940]],
    shortcuts: [[1900, 2370], [2560, 3000]],
    points: [
      [60, -400], [340, -400], [430, -320], [430, -40], [370, 50], [370, 150], [430, 240], [430, 360],
      [340, 440], [-70, 440], [-160, 370], [-170, 270], [-250, 200], [-380, 190], [-450, 110], [-410, 10],
      [-270, -20], [-200, -100], [-240, -200], [-360, -230], [-430, -300], [-380, -390], [-270, -400],
    ],
  },
  {
    id: 'snowcity',
    theme: 'snowcity',
    width: 34,
    seed: 97,
    relief: 10,
    seasons: ['winter'],
    jump: 1500,
    river: { bridge: 2140, bends: [0, 0] },
    tunnels: [[570, 800]],
    shortcuts: [[1110, 1440]],
    points: [
      [0, -380], [290, -380], [400, -310], [420, -180], [340, -80], [220, -40], [150, 50], [180, 160],
      [290, 220], [400, 260], [420, 340], [330, 400], [-40, 400], [-130, 330], [-190, 210], [-430, 100],
      [-480, -20], [-420, -150], [-430, -280], [-360, -365], [-260, -380],
    ],
  },
];

const OVAL = { a: 165, b: 105 };
/** half-width of the virtual ring along the arena wall (used for AI and spectators) */
const ARENA_RING = 20;

function ovalRing(): [number, number][] {
  const pts: [number, number][] = [];
  const n = 96;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([Math.cos(a) * (OVAL.a - ARENA_RING), Math.sin(a) * (OVAL.b - ARENA_RING)]);
  }
  return pts;
}

/** the battle arena stands in any of the places above (the match setting `theme`) */
export const ARENA_MAP: MapDef = {
  id: 'arena',
  theme: 'tashkent',
  width: ARENA_RING * 2,
  arena: true,
  oval: OVAL,
  seed: 77,
  points: ovalRing(),
  seasons: ['summer', 'autumn', 'winter', 'spring'],
};

export const getMap = (id: string): MapDef =>
  id === 'arena' ? ARENA_MAP : RACE_MAPS.find((m) => m.id === id) ?? RACE_MAPS[0];

/** the seasons of a match: those of the map, or of the place the arena stands in */
export const seasonsOf = (mapId: string, theme: ThemeId): SeasonId[] => getMap(mapId === 'arena' ? theme : mapId).seasons;

/** the wanted season when the place has it, otherwise the one it is known for */
export const seasonFor = (mapId: string, theme: ThemeId, want: SeasonId | undefined): SeasonId => {
  const list = seasonsOf(mapId, theme);
  return want && list.includes(want) ? want : list[0];
};
