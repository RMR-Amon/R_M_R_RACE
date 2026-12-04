import type { ThemeId } from '../game/types';
import { t, type TKey } from '../i18n';

export interface MapDef {
  id: string;
  theme: ThemeId;
  /** Control points of the closed track centre line (x, z) */
  points: [number, number][];
  width: number;
  arena?: boolean;
  /** battle arena: an ellipse with semi-axes a (x) and b (z), drivable everywhere inside */
  oval?: { a: number; b: number };
  seed: number;
  /** shortcuts as [leave, rejoin] main-road distances (found by scripts/tracks.ts, checked when built) */
  shortcuts?: [number, number][];
}

export interface ThemeInfo {
  id: ThemeId;
  emoji: string;
  gradient: string;
  accent: string;
}

export const THEMES: Record<ThemeId, ThemeInfo> = {
  city: { id: 'city', emoji: '🌆', gradient: 'from-indigo-600 via-fuchsia-600 to-orange-400', accent: '#f472b6' },
  desert: { id: 'desert', emoji: '🏜️', gradient: 'from-amber-300 via-orange-500 to-red-600', accent: '#f59e0b' },
  ocean: { id: 'ocean', emoji: '🐠', gradient: 'from-cyan-400 via-blue-600 to-indigo-900', accent: '#22d3ee' },
  pixel: { id: 'pixel', emoji: '👾', gradient: 'from-lime-400 via-emerald-500 to-sky-500', accent: '#84cc16' },
  candy: { id: 'candy', emoji: '🍭', gradient: 'from-pink-300 via-rose-400 to-purple-500', accent: '#f9a8d4' },
  snow: { id: 'snow', emoji: '❄️', gradient: 'from-sky-200 via-sky-400 to-indigo-500', accent: '#7dd3fc' },
  jungle: { id: 'jungle', emoji: '🌴', gradient: 'from-lime-400 via-green-600 to-emerald-900', accent: '#4ade80' },
  volcano: { id: 'volcano', emoji: '🌋', gradient: 'from-amber-400 via-orange-600 to-red-900', accent: '#fb923c' },
  harbor: { id: 'harbor', emoji: '⚓', gradient: 'from-sky-300 via-blue-500 to-slate-700', accent: '#60a5fa' },
  autumn: { id: 'autumn', emoji: '🍁', gradient: 'from-yellow-300 via-orange-500 to-rose-700', accent: '#fbbf24' },
};

export const themeName = (id: ThemeId) => t(`theme.${id}` as TKey);
export const mapName = (m: MapDef) => t(`map.${m.id}.name` as TKey);
export const mapDesc = (m: MapDef) => t(`map.${m.id}.desc` as TKey);

export const RACE_MAPS: MapDef[] = [
  {
    id: 'city',
    theme: 'city',
    width: 34,
    seed: 11,
    points: [
      [0, -330], [230, -330], [380, -240], [420, -60], [340, 90], [360, 250], [220, 350],
      [30, 310], [-100, 215], [-240, 250], [-380, 150], [-400, -80], [-300, -270], [-150, -330],
    ],
  },
  {
    id: 'desert',
    theme: 'desert',
    width: 34,
    seed: 23,
    points: [
      [0, -360], [270, -310], [400, -150], [330, 20], [420, 190], [280, 360], [70, 320],
      [-70, 400], [-280, 340], [-350, 150], [-270, 15], [-380, -130], [-270, -310],
    ],
  },
  {
    id: 'ocean',
    theme: 'ocean',
    width: 34,
    seed: 37,
    points: [
      [0, -310], [210, -350], [390, -230], [390, -40], [290, 85], [370, 230], [230, 350],
      [0, 310], [-190, 370], [-370, 250], [-310, 50], [-390, -160], [-230, -310],
    ],
  },
  {
    id: 'pixel',
    theme: 'pixel',
    width: 34,
    seed: 41,
    points: [
      [0, -350], [300, -350], [400, -260], [400, -80], [350, 10], [400, 100], [400, 290],
      [310, 380], [80, 390], [-30, 335], [-140, 390], [-330, 380], [-420, 280], [-420, -260], [-330, -350],
    ],
  },
  {
    id: 'candy',
    theme: 'candy',
    width: 34,
    seed: 53,
    shortcuts: [[220, 680]],
    points: [
      [0, -310], [250, -370], [410, -250], [390, -40], [250, 40], [275, 195], [345, 335],
      [180, 430], [-20, 340], [-210, 390], [-390, 270], [-360, 50], [-250, -50], [-310, -210], [-200, -320],
    ],
  },
];

/**
 * Ten more circuits (v1.4): original layouts, each built around bends with room for a shortcut and
 * straights for launch ramps.
 */
RACE_MAPS.push(
  {
    id: 'frost',
    theme: 'snow',
    width: 34,
    seed: 61,
    shortcuts: [[190, 650], [1540, 2000]],
    points: [
      [0, -380], [260, -400], [430, -300], [450, -120], [330, -20], [380, 140], [440, 300], [300, 420], [60, 380],
      [-120, 300], [-200, 420], [-380, 380], [-440, 180], [-330, 40], [-420, -140], [-320, -330],
    ],
  },
  {
    id: 'aurora',
    theme: 'snow',
    width: 34,
    seed: 67,
    points: [
      [0, -420], [300, -360], [470, -160], [330, 60], [460, 260], [320, 430], [80, 440], [-60, 330], [-240, 420],
      [-430, 300], [-460, 40], [-260, -120], [-380, -300], [-200, -420],
    ],
  },
  {
    id: 'ruins',
    theme: 'jungle',
    width: 34,
    seed: 71,
    shortcuts: [[190, 650], [1620, 2080]],
    points: [
      [0, -400], [220, -430], [420, -330], [400, -150], [250, -80], [300, 80], [450, 160], [420, 360], [200, 440],
      [20, 360], [-150, 430], [-360, 380], [-430, 200], [-300, 80], [-420, -100], [-400, -300], [-220, -400],
    ],
  },
  {
    id: 'vines',
    theme: 'jungle',
    width: 34,
    seed: 73,
    shortcuts: [[1190, 1650]],
    points: [
      [0, -350], [180, -440], [400, -400], [470, -200], [360, -40], [430, 150], [350, 360], [140, 420], [40, 260],
      [-120, 230], [-200, 400], [-400, 400], [-470, 200], [-380, 0], [-440, -220], [-260, -360],
    ],
  },
  {
    id: 'lava',
    theme: 'volcano',
    width: 34,
    seed: 79,
    points: [
      [0, -440], [250, -420], [430, -280], [470, -60], [310, 120], [450, 300], [300, 440], [60, 400], [-100, 460],
      [-320, 400], [-460, 220], [-420, 0], [-470, -200], [-330, -380], [-160, -380],
    ],
  },
  {
    id: 'ash',
    theme: 'volcano',
    width: 34,
    seed: 83,
    shortcuts: [[170, 630], [990, 1270]],
    points: [
      [0, -400], [200, -330], [400, -420], [480, -240], [380, -60], [420, 140], [300, 300], [380, 440], [150, 460],
      [0, 330], [-180, 450], [-400, 400], [-450, 180], [-320, 20], [-440, -160], [-320, -380],
    ],
  },
  {
    id: 'docks',
    theme: 'harbor',
    width: 34,
    seed: 89,
    shortcuts: [[840, 1190], [2190, 2450]],
    points: [
      [0, -400], [330, -400], [440, -300], [440, -60], [300, 40], [300, 180], [440, 280], [440, 400], [250, 460],
      [0, 400], [-200, 460], [-400, 430], [-460, 250], [-460, -60], [-330, -160], [-440, -300], [-330, -410],
    ],
  },
  {
    id: 'bay',
    theme: 'harbor',
    width: 34,
    seed: 97,
    shortcuts: [[150, 610], [2000, 2240]],
    points: [
      [0, -430], [280, -400], [460, -260], [290, -80], [470, 100], [400, 330], [200, 440], [-20, 380], [-180, 450],
      [-400, 380], [-470, 160], [-270, -20], [-460, -220], [-300, -400],
    ],
  },
  {
    id: 'harvest',
    theme: 'autumn',
    width: 34,
    seed: 101,
    shortcuts: [[210, 670]],
    points: [
      [0, -420], [240, -380], [450, -400], [470, -200], [330, -80], [460, 80], [420, 300], [240, 440], [40, 360],
      [-80, 440], [-300, 440], [-460, 300], [-380, 120], [-460, -80], [-420, -300], [-220, -430],
    ],
  },
  {
    id: 'maple',
    theme: 'autumn',
    width: 34,
    seed: 107,
    shortcuts: [[1280, 1740]],
    points: [
      [0, -380], [200, -450], [420, -380], [460, -160], [330, 0], [420, 200], [300, 420], [80, 440], [-40, 280],
      [-200, 260], [-260, 440], [-440, 380], [-470, 140], [-340, -40], [-450, -260], [-260, -420],
    ],
  },
);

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

export const ARENA_MAP: MapDef = {
  id: 'arena',
  theme: 'city',
  width: ARENA_RING * 2,
  arena: true,
  oval: OVAL,
  seed: 77,
  points: ovalRing(),
};

export const getMap = (id: string): MapDef =>
  id === 'arena' ? ARENA_MAP : RACE_MAPS.find((m) => m.id === id) ?? RACE_MAPS[0];
