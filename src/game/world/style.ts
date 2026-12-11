/**
 * How every place looks in every season: its light, sky, ground, road and weather. Only the picture;
 * what a season does to the driving is in data/seasons.ts.
 */
import * as THREE from 'three';
import type { SeasonId } from '../../data/seasons';
import type { Grade } from '../post';
import type { ThemeId } from '../types';

export interface SkyStyle {
  /** straight up, a third of the way down, the horizon and below it */
  top: string;
  high: string;
  low: string;
  under: string;
  /** how bright these colours are (1 = a clear day) */
  bright: number;
  /** the light around the sun (or the moon) and how far it reaches */
  glow: string;
  glowPower: number;
  /** 0 clear … 1 covered, with the colour of their lit and their dark side */
  clouds: number;
  cloudLight: string;
  cloudDark: string;
  /** night: stars, the lights of the city on the haze, northern lights */
  stars: number;
  cityGlow?: string;
  aurora?: boolean;
}

export type WallKind = 'concrete' | 'rail' | 'stone' | 'led';
export type Weather = 'clear' | 'rain' | 'snow' | 'petals';

export interface WorldStyle {
  place: ThemeId;
  season: SeasonId;
  night: boolean;
  /** direction to the sun or the moon */
  sunDir: [number, number, number];
  sun: string;
  sunPower: number;
  /** light from the sky and back from the ground */
  ambSky: string;
  ambSkyPower: number;
  ambGround: string;
  ambGroundPower: number;
  exposure: number;
  sky: SkyStyle;
  /** how fast the distance fades (per metre) and the height over which the haze thins out (m) */
  fog: number;
  fogHeight: number;
  /** two colours of the open ground, bare soil, rock, the shore and the pavement of a town */
  ground: [string, string];
  soil: string;
  rock: string;
  sand: string;
  pave: string;
  road: string;
  line: string;
  edge: string;
  curbs: [string, string];
  wall: WallKind;
  wallColors: [string, string];
  barrier: [string, string];
  water: string;
  shallow: string;
  /** 0 … 1: how much snow lies on everything, how wet the ground is */
  snow: number;
  wet: number;
  weather: Weather;
  /** petals or leaves lying on the road: their colours and how many (0 … 1) */
  litter: [string, string] | null;
  litterAmount: number;
  lamp: string;
  /** how strongly lamps, windows and signs shine (0 by day) */
  lights: number;
  grade: Grade;
}

type Base = Omit<WorldStyle, 'place' | 'season' | 'snow' | 'wet' | 'weather' | 'litter' | 'litterAmount'>;

const dir = (azimuth: number, height: number): [number, number, number] => {
  const a = (azimuth * Math.PI) / 180;
  const h = (height * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(h), Math.sin(h), Math.cos(a) * Math.cos(h)];
};

/** what most places have in common by day and by night */
const DAY = {
  night: false,
  sun: '#fff1dc',
  sunPower: 1.02,
  ambSky: '#bfd6f2',
  ambSkyPower: 0.4,
  ambGround: '#a89f86',
  ambGroundPower: 0.2,
  exposure: 1,
  fog: 0.00075,
  fogHeight: 260,
  line: '#eceadf',
  edge: '#f0c24e',
  lamp: '#ffe9c4',
  lights: 0,
} satisfies Partial<Base>;

const NIGHT = {
  night: true,
  sunDir: dir(150, 48),
  sun: '#9fb6ff',
  sunPower: 0.2,
  ambSky: '#7e8cc8',
  ambSkyPower: 0.36,
  ambGround: '#5a5478',
  ambGroundPower: 0.17,
  exposure: 1.12,
  fog: 0.0011,
  fogHeight: 160,
  line: '#f2f2ee',
  edge: '#f5c95a',
  lights: 1,
} satisfies Partial<Base>;

const BASE: Record<ThemeId, Base> = {
  tashkent: {
    ...DAY,
    sunDir: dir(215, 50),
    sky: { top: '#3577bd', high: '#7db4e0', low: '#e4ebec', under: '#b7b29c', bright: 1.12, glow: '#fff0cf', glowPower: 0.5, clouds: 0.28, cloudLight: '#ffffff', cloudDark: '#b3c1cf', stars: 0 },
    ground: ['#75893f', '#93a052'],
    soil: '#b0956a',
    rock: '#9a9082',
    sand: '#c4ad80',
    pave: '#bdb3a0',
    road: '#45464a',
    curbs: ['#1c86a8', '#ece8dc'],
    wall: 'concrete',
    wallColors: ['#e3dccb', '#1a8fb0'],
    barrier: ['#e0752e', '#f1ece0'],
    water: '#2e7076',
    shallow: '#6fb0a4',
    grade: { saturation: 1.1, contrast: 0.12, lights: [1.01, 1, 0.985] },
  },
  tokyo: {
    ...NIGHT,
    sky: { top: '#060a1f', high: '#10173a', low: '#3a2c5e', under: '#171530', bright: 0.62, glow: '#8fa4ff', glowPower: 0.25, clouds: 0.3, cloudLight: '#4d3f74', cloudDark: '#12142e', stars: 0.35, cityGlow: '#8a3f9c' },
    ground: ['#33472f', '#3c5236'],
    soil: '#55493f',
    rock: '#5a5a66',
    sand: '#6b6459',
    pave: '#73737f',
    road: '#2f3036',
    curbs: ['#d23a5a', '#e6e4ea'],
    wall: 'led',
    wallColors: ['#4a4c58', '#ff3fa4'],
    barrier: ['#ff5a36', '#f2f2f2'],
    water: '#0d1a33',
    shallow: '#1f3350',
    lamp: '#ffe6c8',
    grade: { saturation: 1.14, contrast: 0.14, shadows: [0.01, 0.0, 0.022] },
  },
  nature: {
    ...DAY,
    sunDir: dir(205, 46),
    sky: { top: '#2f74c4', high: '#79b6ea', low: '#dfeef4', under: '#9db48e', bright: 1.12, glow: '#fff3d6', glowPower: 0.5, clouds: 0.42, cloudLight: '#ffffff', cloudDark: '#a9bacb', stars: 0 },
    ground: ['#5f8d35', '#7da343'],
    soil: '#8c7047',
    rock: '#8b8780',
    sand: '#b7a274',
    pave: '#a79f8c',
    road: '#4b4b4d',
    curbs: ['#cf3b3b', '#f0eee6'],
    wall: 'rail',
    wallColors: ['#c2c7cc', '#e9ebed'],
    barrier: ['#e0622e', '#f3efe6'],
    water: '#1f5f78',
    shallow: '#5fb0a6',
    fog: 0.0006,
    grade: { saturation: 1.12, contrast: 0.12 },
  },
  miami: {
    ...NIGHT,
    sky: { top: '#0b0d30', high: '#26206a', low: '#b8488c', under: '#2a1a44', bright: 0.6, glow: '#ff9ad0', glowPower: 0.3, clouds: 0.34, cloudLight: '#c2558e', cloudDark: '#1e1a48', stars: 0.5, cityGlow: '#e0508c' },
    sunPower: 0.1,
    ambSky: '#8f74c4',
    ambSkyPower: 0.3,
    ambGround: '#6a4468',
    ground: ['#3d5f3c', '#4a6f43'],
    soil: '#77664f',
    rock: '#6f6a72',
    sand: '#b09a80',
    pave: '#8d8390',
    road: '#313139',
    curbs: ['#12b5c9', '#f3e9ee'],
    wall: 'led',
    wallColors: ['#51496a', '#21d4e8'],
    barrier: ['#ff4f9a', '#f5f0f4'],
    water: '#0e2c4c',
    shallow: '#1c6a7c',
    lamp: '#ffe2c0',
    grade: { saturation: 1.18, contrast: 0.12, shadows: [0.016, 0.002, 0.026] },
  },
  dubai: {
    ...DAY,
    sunDir: dir(140, 58),
    sun: '#fff0d4',
    sunPower: 1.08,
    sky: { top: '#3d86cc', high: '#93c1e2', low: '#efe3cb', under: '#cdb68c', bright: 1.12, glow: '#fff0c8', glowPower: 0.65, clouds: 0.08, cloudLight: '#fffaf0', cloudDark: '#c9cdd0', stars: 0 },
    ambGround: '#c9ab7c',
    ambGroundPower: 0.26,
    ground: ['#d2b27c', '#dfc391'],
    soil: '#c9a56e',
    rock: '#b79a70',
    sand: '#e2cb9b',
    pave: '#cdc3ae',
    road: '#4a4744',
    curbs: ['#c9a13b', '#f4efe2'],
    wall: 'concrete',
    wallColors: ['#efe8d8', '#c9a13b'],
    barrier: ['#1f7fb8', '#f4efe2'],
    water: '#127a92',
    shallow: '#56cdc2',
    fog: 0.0009,
    grade: { saturation: 1.08, contrast: 0.12, lights: [1.02, 1, 0.96] },
  },
  alpine: {
    ...DAY,
    sunDir: dir(160, 40),
    sky: { top: '#235fae', high: '#6ba9e2', low: '#dcebf6', under: '#a7b8c4', bright: 1.12, glow: '#fff6e2', glowPower: 0.45, clouds: 0.3, cloudLight: '#ffffff', cloudDark: '#a5b6ca', stars: 0 },
    ground: ['#5c8a3c', '#78a04c'],
    soil: '#80694a',
    rock: '#83848a',
    sand: '#a49d8d',
    pave: '#a39e94',
    road: '#48494d',
    curbs: ['#cf3434', '#f2f1ec'],
    wall: 'stone',
    wallColors: ['#a59c8c', '#8d8477'],
    barrier: ['#d94a2c', '#f4f0e8'],
    water: '#1c5c74',
    shallow: '#4f9ea6',
    fog: 0.0005,
    fogHeight: 420,
    grade: { saturation: 1.1, contrast: 0.14 },
  },
  la: {
    ...DAY,
    sunDir: dir(248, 15),
    sun: '#ffb274',
    sunPower: 1.05,
    ambSky: '#b79ac0',
    ambSkyPower: 0.527,
    ambGround: '#a87a5e',
    ambGroundPower: 0.17,
    sky: { top: '#3c5294', high: '#c88a94', low: '#ffbf78', under: '#a8785a', bright: 1.05, glow: '#ffb05a', glowPower: 1.1, clouds: 0.3, cloudLight: '#ffb48a', cloudDark: '#80648e', stars: 0 },
    ground: ['#8b8347', '#a09454'],
    soil: '#a8835a',
    rock: '#9a7f68',
    sand: '#d3b184',
    pave: '#b3a493',
    road: '#45434a',
    curbs: ['#d8573c', '#f3e8d8'],
    wall: 'concrete',
    wallColors: ['#d9c8b4', '#d8573c'],
    barrier: ['#e8622e', '#f5ead8'],
    water: '#2b5a78',
    shallow: '#7a9a90',
    fog: 0.001,
    lamp: '#ffd9a0',
    lights: 0.45,
    grade: { saturation: 1.12, contrast: 0.12, shadows: [0.01, 0.002, 0.014], lights: [1.02, 0.99, 0.95] },
  },
  desert: {
    ...DAY,
    sunDir: dir(125, 52),
    sun: '#ffeed2',
    sunPower: 1.1,
    ambGround: '#c98f5c',
    ambGroundPower: 0.28,
    sky: { top: '#2f7cc8', high: '#82b8e2', low: '#f2dfbe', under: '#c9965f', bright: 1.12, glow: '#fff0c8', glowPower: 0.6, clouds: 0.12, cloudLight: '#fff8ea', cloudDark: '#cdbfae', stars: 0 },
    ground: ['#cc9658', '#daa968'],
    soil: '#b87a46',
    rock: '#b4633c',
    sand: '#e0b878',
    pave: '#c2a27a',
    road: '#57504a',
    line: '#f2e6cc',
    curbs: ['#c24a30', '#f0e2c6'],
    wall: 'rail',
    wallColors: ['#b9a58c', '#d8c8ae'],
    barrier: ['#c8502c', '#f0e0c0'],
    water: '#2c7680',
    shallow: '#79b49a',
    fog: 0.0007,
    grade: { saturation: 1.1, contrast: 0.14, lights: [1.02, 0.995, 0.95] },
  },
  forest: {
    ...DAY,
    sunDir: dir(112, 22),
    sun: '#ffdfa6',
    sunPower: 1,
    ambSky: '#b4c8c6',
    ambSkyPower: 0.36,
    ambGround: '#7a8458',
    ambGroundPower: 0.16,
    sky: { top: '#6d9cc4', high: '#b7cfd2', low: '#f3e6c8', under: '#93a284', bright: 1.04, glow: '#ffe3a0', glowPower: 1, clouds: 0.24, cloudLight: '#fff2d8', cloudDark: '#a4b2b8', stars: 0 },
    ground: ['#4f7a33', '#65893c'],
    soil: '#6f5638',
    rock: '#77776e',
    sand: '#9c8b64',
    pave: '#938a74',
    road: '#454648',
    curbs: ['#c84a32', '#eee9da'],
    wall: 'rail',
    wallColors: ['#8a6a46', '#a5825a'],
    barrier: ['#d8622c', '#f0e8d6'],
    water: '#24544e',
    shallow: '#5c8a6c',
    fog: 0.0024,
    fogHeight: 90,
    grade: { saturation: 1.08, contrast: 0.1, lights: [1.015, 1, 0.965] },
  },
  coast: {
    ...DAY,
    sunDir: dir(82, 13),
    sun: '#ffa866',
    sunPower: 1.08,
    ambSky: '#a99ac8',
    ambSkyPower: 0.558,
    ambGround: '#9c7468',
    ambGroundPower: 0.16,
    sky: { top: '#2a4a8c', high: '#b8849c', low: '#ffb570', under: '#8a6670', bright: 1.06, glow: '#ff9c4a', glowPower: 1.25, clouds: 0.4, cloudLight: '#ffa07a', cloudDark: '#675888', stars: 0 },
    ground: ['#6f8440', '#8a9450'],
    soil: '#957550',
    rock: '#8c7a70',
    sand: '#d0ab7e',
    pave: '#ab9c8c',
    road: '#47464c',
    curbs: ['#1f6fae', '#f2e8da'],
    wall: 'stone',
    wallColors: ['#cdbfae', '#b3a08c'],
    barrier: ['#e0622e', '#f4ead8'],
    water: '#1d5278',
    shallow: '#4f9c9c',
    fog: 0.0008,
    lamp: '#ffd9a0',
    lights: 0.4,
    grade: { saturation: 1.14, contrast: 0.12, shadows: [0.008, 0.002, 0.016], lights: [1.02, 0.99, 0.95] },
  },
  industrial: {
    ...NIGHT,
    sky: { top: '#0a0d16', high: '#1a1c28', low: '#6a4a34', under: '#241c1a', bright: 0.58, glow: '#ffb070', glowPower: 0.18, clouds: 0.5, cloudLight: '#8a5c3c', cloudDark: '#16161e', stars: 0.15, cityGlow: '#c8702c' },
    ambSky: '#8a8494',
    ambSkyPower: 0.546,
    ambGround: '#6a5444',
    ground: ['#4c4a3e', '#585544'],
    soil: '#5a4c3e',
    rock: '#62605e',
    sand: '#756a5a',
    pave: '#74706a',
    road: '#48484c',
    curbs: ['#e0a020', '#24242a'],
    wall: 'concrete',
    wallColors: ['#7c7a76', '#e0a020'],
    barrier: ['#f2b01e', '#1c1c20'],
    water: '#101e28',
    shallow: '#22343a',
    lamp: '#ffb468',
    fog: 0.0016,
    grade: { saturation: 1.06, contrast: 0.08, shadows: [0.012, 0.006, 0.004], lights: [1.02, 0.99, 0.95] },
  },
  snowcity: {
    ...NIGHT,
    sky: { top: '#08122e', high: '#142a58', low: '#4a5c94', under: '#2c3a60', bright: 0.66, glow: '#c4d8ff', glowPower: 0.3, clouds: 0.16, cloudLight: '#4a5a8c', cloudDark: '#101c3c', stars: 0.9, cityGlow: '#b8805c', aurora: true },
    sunPower: 0.14,
    ambSky: '#7d95d6',
    ambSkyPower: 0.255,
    ambGround: '#5c6898',
    ground: ['#58664c', '#647054'],
    soil: '#66584a',
    rock: '#6c7080',
    sand: '#8a8478',
    pave: '#8a8c96',
    road: '#3a3c44',
    curbs: ['#d23a44', '#f2f4f8'],
    wall: 'concrete',
    wallColors: ['#9a8f88', '#c8383f'],
    barrier: ['#d8382e', '#f4f4f6'],
    water: '#1c3858',
    shallow: '#4a6c8c',
    lamp: '#ffcf8e',
    grade: { saturation: 1.1, contrast: 0.1, shadows: [0.004, 0.006, 0.02] },
  },
};

const a = new THREE.Color();
const b = new THREE.Color();
/** between two colours */
export const blend = (x: string, y: string, t: number) => `#${a.set(x).lerp(b.set(y), t).getHexString()}`;

/** which colours fall from the trees of a place */
const BLOSSOM: Partial<Record<ThemeId, [string, string]>> = {
  tokyo: ['#ffc2d8', '#ffe4ee'],
  alpine: ['#ffffff', '#f6e6f2'],
  la: ['#b79cf0', '#d8c6ff'],
  coast: ['#ffd0dc', '#fff0f4'],
};

/** the place in one of its seasons */
export function styleOf(place: ThemeId, season: SeasonId): WorldStyle {
  const base = BASE[place];
  const s: WorldStyle = { ...base, sky: { ...base.sky }, grade: { ...base.grade }, place, season, snow: 0, wet: 0, weather: 'clear', litter: null, litterAmount: 0 };
  const day = !base.night;
  const sky = s.sky;
  if (season === 'autumn') {
    // rain: a grey sky, soft light, everything shines
    const grey = day ? '#8f9aa6' : '#242838';
    const warm = place === 'coast' || place === 'la';
    s.weather = 'rain';
    s.wet = 1;
    sky.clouds = 0.97;
    sky.stars = 0;
    sky.top = blend(sky.top, grey, day ? 0.82 : 0.45);
    sky.high = blend(sky.high, day ? '#a7b0b8' : '#2c3044', day ? 0.8 : 0.4);
    sky.low = blend(sky.low, day ? '#c4c9cb' : '#3c3c50', warm ? 0.45 : day ? 0.8 : 0.3);
    sky.cloudLight = blend(sky.cloudLight, day ? '#b9c0c6' : '#3a3c50', warm ? 0.5 : 0.8);
    sky.cloudDark = blend(sky.cloudDark, day ? '#6c7681' : '#14161f', 0.75);
    sky.bright *= day ? 0.8 : 0.9;
    sky.glowPower *= 0.3;
    s.sunPower *= day ? 0.24 : 0.5;
    s.ambSky = blend(s.ambSky, '#b4c0cc', day ? 0.7 : 0.2);
    s.ambSkyPower *= day ? 1.2 : 1.1;
    s.fog = Math.max(s.fog * 1.7, 0.0016);
    s.fogHeight = Math.max(s.fogHeight, 200);
    s.ground = [blend(s.ground[0], '#8a7434', 0.55), blend(s.ground[1], '#a5853c', 0.55)];
    s.lights = Math.max(s.lights, 0.5);
    s.litter = ['#c8671e', '#d99a2a'];
    s.litterAmount = place === 'miami' || place === 'industrial' ? 0.06 : place === 'coast' ? 0.2 : 0.5;
    s.grade.saturation = (s.grade.saturation ?? 1) * (day ? 0.95 : 1);
    s.grade.shadows = day ? [0.004, 0.008, 0.014] : s.grade.shadows;
  } else if (season === 'winter') {
    s.weather = 'snow';
    s.snow = 1;
    if (day) {
      sky.top = blend(sky.top, '#8fa9c8', 0.45);
      sky.high = blend(sky.high, '#c3d2e2', 0.5);
      sky.low = blend(sky.low, '#eef2f7', 0.7);
      sky.under = '#dfe6ef';
      sky.clouds = place === 'alpine' ? 0.34 : 0.6;
      sky.cloudDark = blend(sky.cloudDark, '#a9b6c6', 0.5);
      s.sun = blend(s.sun, '#fff4ea', 0.5);
      // (snow throws a lot of light back)
      s.sunPower *= place === 'alpine' ? 0.8 : 0.66;
      s.ambSkyPower *= 0.9;
      s.ambGround = '#c9d6ea';
      s.ambGroundPower = 0.26;
      s.exposure *= 0.94;
    } else {
      sky.low = blend(sky.low, '#5c6484', 0.4);
      sky.cloudLight = blend(sky.cloudLight, '#6a7090', 0.4);
      s.ambGround = blend(s.ambGround, '#8c9ac8', 0.6);
      s.ambGroundPower = 0.11;
    }
    s.fog = Math.max(s.fog * 1.25, place === 'alpine' ? 0.0007 : 0.0013);
    s.lights = Math.max(s.lights, 0.35);
    s.water = blend(s.water, '#a9c6dc', day ? 0.62 : 0.3);
    s.shallow = blend(s.shallow, '#cfe0ec', day ? 0.7 : 0.35);
  } else if (season === 'spring') {
    s.weather = 'petals';
    s.litter = BLOSSOM[place] ?? ['#ffc9dc', '#fff2f6'];
    s.litterAmount = 0.5;
    s.ground = [blend(s.ground[0], '#6fae3c', day ? 0.6 : 0.25), blend(s.ground[1], '#93c450', day ? 0.6 : 0.25)];
    if (day) {
      sky.top = blend(sky.top, '#4c98e0', 0.4);
      sky.clouds = Math.max(sky.clouds, 0.46);
    }
  }
  return s;
}
