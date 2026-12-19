/**
 * The edits of the films: the intro at the start of the site, the loop behind the main menu and a short
 * loop for every season (behind its card where a race is set up).
 * A film is a list of moments. A moment is a few cars racing on one map in one season, filmed from one
 * or more angles with hard cuts between them; moments are joined by a fade through black (or a cut).
 *
 * Only these cars play in the films: Formula 1, Ferrari, Porsche and Aston Martin.
 */
import type { SeasonId } from '../../../src/data/seasons';
import { INTRO_FILM } from '../../../src/data/introFilm';

/**
 * crane  a camera on an arm that drives along with a car
 * mount  a camera fixed to a car
 * heli   from above and behind
 * tripod stands at the edge of the road and pans
 * jump   stands beside the gap of the jump and pans
 */
export type ShotKind = 'crane' | 'mount' | 'heli' | 'tripod' | 'jump';

/** one value for the whole shot, or its start and end */
export type Pair = number | [number, number];
/** a point of a car: metres to the side the camera works from, up, ahead */
export type Point = [number, number, number];

/** a place on the road, relative to the jump, a tunnel or the bridge */
export interface Place {
  at: 'jump' | 'tunnel' | 'bridge';
  /** metres before it (negative: after it) */
  m: number;
  /** which tunnel */
  n?: number;
}

export interface Shot {
  kind: ShotKind;
  /** seconds of film */
  len: number;
  /** race seconds per film second (below 1: slow motion) */
  pace?: number;
  /** slow motion while a car is in the air */
  slowAir?: number;
  /** the side the camera works from: 1 the driver's right */
  side?: 1 | -1;
  /** race seconds that pass unseen before this shot (a cut may skip time) */
  skip?: number;
  /** before this shot the race runs unseen until the first car is at this place */
  until?: Place | number;
  /** the car the camera works with (0: the first one) */
  on?: number;
  /** upright angle of the lens (degrees) */
  fov?: Pair;
  /** crane: degrees around the car (0 in front of it, 90 beside it, 180 behind it) */
  ang?: Pair;
  /** crane, heli: metres from the middle of the car */
  far?: Pair;
  /** crane, instead of `far`: the car is about this part of the picture wide */
  fill?: Pair;
  /** height over the road (m) */
  up?: Pair;
  /** what the camera looks at: metres ahead of the middle of the car and above the road */
  aim?: [number, number];
  /** 0 … 1: looks between the car and the middle of all cars */
  pack?: number;
  /** crane: rises with the car in a jump */
  fly?: boolean;
  /** crane: may leave the road */
  off?: boolean;
  /** crane: the sharp part of the car is this much nearer than its middle (m) */
  near?: number;
  /** mount: where the camera sits (it may move during the shot) and what it looks at */
  at?: [Point, Point?];
  to?: Point;
  /** mount: metres to what is sharp */
  sharp?: number;
  /** sideways reach (m) of the helicopter, or where a tripod stands */
  wide?: number;
  /** tripod: the car passes at this part of the shot */
  pass?: number;
  /** radius of the lens (m): the larger, the softer what is not in focus */
  lens?: number;
  shake?: number;
  /** tilt of the picture (degrees) */
  roll?: Pair;
  /** the lens is shifted: the picture moves to the right and down by these parts of its width and height */
  shift?: [number, number];
  /** nitro: [car, from, to] in seconds of the shot */
  fire?: [number, number, number][];
  /** the nitro also pushes the cars */
  boost?: boolean;
  /** cars whose floor throws sparks */
  sparks?: number[];
  /** the cars behind the first one move sideways (m/s) */
  drift?: number;
  /** a white flash at the cut into this shot (s) */
  flash?: number;
  /** this frame of the shot (0..1) is kept as the still picture of the film */
  still?: number;
  /** more pictures per frame: for a wide open lens */
  fine?: number;
}

export interface CarPlan {
  car: string;
  /** metres behind the first car */
  gap?: number;
  /** lateral place (m from the centre line, + to the right) */
  lane: number;
}

export interface Moment {
  map: string;
  season: SeasonId;
  cars: CarPlan[];
  /** where the first car is put: metres along the road, or a place */
  at: number | Place;
  /** m/s; without it nearly the top speed of the slowest car */
  speed?: number;
  /** the engines pull from this share of the top speed to that one during the moment */
  pull?: [number, number];
  /** how strongly the cars mirror the world, the soft panel above them, and how bright the film takes it all */
  light?: { mirror?: number; panel?: number; gain?: number };
  /** race seconds before the first shot (the cars settle into their line) */
  warm: number;
  fadeIn: number;
  fadeOut: number;
  /** black after the moment (s) */
  hold?: number;
  shots: Shot[];
}

export interface Edit {
  name: string;
  /** black at the very start (s) */
  lead: number;
  moments: Moment[];
  /** with a sound track (see sound.ts) */
  sound: boolean;
}

// ------------------------------------------------------------------------------------------- intro
// The parts of the intro must meet the times of INTRO_FILM: the app shows the titles over the film then.

const I = INTRO_FILM;

export const INTRO: Edit = {
  name: 'intro',
  lead: I.firstShot,
  sound: true,
  moments: [
    {
      // Tokyo at night, the road is wet: Formula 1
      map: 'tokyo',
      season: 'autumn',
      cars: [
        { car: 'rb19', lane: 1.4 },
        { car: 'f2004', gap: 7.5, lane: -2 },
        { car: 'w11', gap: 14, lane: 2.6 },
      ],
      at: 3010,
      light: { mirror: 1.5, panel: 0.8 },
      warm: 1.4,
      fadeIn: 0.55,
      fadeOut: 0,
      shots: [
        { kind: 'crane', len: I.cuts[0] - I.firstShot, side: -1, ang: [6, 30], far: [13, 7.4], up: [0.5, 1.3], fov: [27, 32], aim: [0.2, 0.75], lens: 0.03, sparks: [0, 1], fine: 1.5 },
        { kind: 'mount', len: I.cuts[1] - I.cuts[0], side: 1, at: [[0.34, 1.16, 2.5], [0.3, 1.1, 2.0]], to: [0, 0.82, -0.4], fov: 34, sharp: 2.5, lens: 0.012, fine: 1.5 },
        { kind: 'crane', len: I.cuts[2] - I.cuts[1], on: 1, side: -1, ang: [160, 146], far: [7.2, 6.2], up: [0.62, 0.85], fov: 34, aim: [0, 0.7], lens: 0.03, fire: [[1, 0.3, 0.95]], sparks: [1], fine: 1.5 },
      ],
    },
    {
      // the Alps in winter: Ferrari
      map: 'alpine',
      season: 'winter',
      cars: [
        { car: 'fxxk', lane: -1.4 },
        { car: 'f499p', gap: 8, lane: 2 },
      ],
      at: 3440,
      warm: 1.4,
      fadeIn: 0,
      fadeOut: 0,
      shots: [{ kind: 'crane', len: I.cuts[3] - I.cuts[2], side: 1, ang: [26, 60], far: [9.6, 7.8], up: [0.6, 1], fov: 32, aim: [0, 1], shift: [0.02, -0.05], lens: 0.03, flash: 0.3 }],
    },
    {
      // the desert: Porsche
      map: 'desert',
      season: 'summer',
      cars: [
        { car: 'p963', lane: -1.2 },
        { car: 'gt1', gap: 7, lane: 2.2 },
      ],
      at: 3440,
      warm: 1.4,
      fadeIn: 0,
      fadeOut: 0,
      shots: [{ kind: 'crane', len: I.cuts[4] - I.cuts[3], side: -1, ang: [122, 70], far: [8.2, 8.6], up: [0.6, 0.95], fov: 32, aim: [0.2, 1], shift: [0.02, -0.05], lens: 0.03 }],
    },
    {
      // the coast at sunset: Aston Martin, the jump over the river in slow motion
      map: 'coast',
      season: 'summer',
      cars: [
        { car: 'valkyrie', lane: 0 },
        { car: 'vantage', gap: 9, lane: 2.4 },
      ],
      at: { at: 'jump', m: 150 },
      warm: 1,
      fadeIn: 0,
      fadeOut: 0.45,
      hold: I.blackBeforeLogo,
      shots: [{ kind: 'crane', len: I.cuts[5] - I.cuts[4], side: 1, until: { at: 'jump', m: 20 }, slowAir: 0.28, ang: [128, 76], far: [9, 8.4], up: [0.6, 0.35], fov: 36, aim: [0, 0.5], shift: [0.05, -0.05], lens: 0.03, fly: true, off: true, fire: [[0, 0.1, 2.4]], boost: true }],
    },
    {
      // Miami at night, slowed down: one of each, and the title comes over them
      map: 'miami',
      season: 'summer',
      cars: [
        { car: 'f2004', lane: -0.6 },
        { car: 'p963', gap: 4.5, lane: 3.9 },
        { car: 'valkyrie', gap: 5, lane: -5.2 },
        { car: 'rb19', gap: 9.5, lane: 8 },
      ],
      at: 3300,
      warm: 1.6,
      fadeIn: 0.7,
      fadeOut: 1.1,
      hold: 0.25,
      shots: [{ kind: 'crane', len: I.end - I.logoShot - 0.25, side: 1, pace: 0.4, ang: [10, -8], far: [14, 10], up: [1.2, 0.8], fov: 34, aim: [-1, 2.5], pack: 0.25, lens: 0.03, still: 0.5, fine: 1.5 }],
    },
  ],
};

// --------------------------------------------------------------------------------- menu background
// The menu has its title and buttons on the left and the player's car at the bottom right: the cars of the
// film drive in the free part of the picture.

const FREE: [number, number] = [0.22, 0.03];

export const MENU: Edit = {
  name: 'menu',
  lead: 0.2,
  sound: false,
  moments: [
    {
      // Tokyo in the rain: the Formula 1 of today
      map: 'tokyo',
      season: 'autumn',
      cars: [
        { car: 'rb19', lane: -2.4 },
        { car: 'w11', gap: 8.5, lane: 3.4 },
      ],
      at: 3055,
      speed: 68,
      pull: [0.7, 0.98],
      light: { mirror: 1.5, panel: 0.8 },
      warm: 1.3,
      fadeIn: 0.6,
      fadeOut: 0.45,
      hold: 0.1,
      shots: [
        { kind: 'crane', len: 2.8, side: 1, ang: [18, 50], fill: [0.52, 0.64], up: [0.7, 1.1], fov: 31, aim: [0, 0.9], shift: FREE, lens: 0.03, still: 0.55, fine: 1.5 },
        { kind: 'crane', len: 2, on: 1, side: -1, ang: [158, 134], fill: [0.54, 0.64], up: [0.8, 1.05], fov: 32, aim: [0, 0.85], shift: FREE, lens: 0.03, fire: [[1, 0.45, 1.5]], sparks: [1], fine: 1.5 },
      ],
    },
    {
      // the Alps in summer: Ferrari
      map: 'alpine',
      season: 'summer',
      cars: [
        { car: 'f499p', lane: 3 },
        { car: 'fxxk', gap: 9, lane: -2.6 },
      ],
      at: 3380,
      speed: 66,
      pull: [0.62, 0.96],
      warm: 1.3,
      fadeIn: 0.45,
      fadeOut: 0.45,
      hold: 0.1,
      shots: [{ kind: 'crane', len: 4.2, side: -1, ang: [28, 76], fill: [0.54, 0.62], up: [0.8, 1.2], fov: 32, aim: [0, 1], shift: FREE, lens: 0.03 }],
    },
    {
      // Los Angeles: Porsche
      map: 'la',
      season: 'summer',
      cars: [
        { car: 'p963', lane: 3 },
        { car: 'p919', gap: 9, lane: 8 },
      ],
      at: 3310,
      speed: 64,
      pull: [0.64, 0.95],
      warm: 1.3,
      fadeIn: 0.45,
      fadeOut: 0.45,
      hold: 0.1,
      shots: [{ kind: 'crane', len: 4.2, side: -1, ang: [154, 100], fill: [0.52, 0.62], up: [0.95, 0.8], fov: 32, aim: [0, 1], shift: FREE, lens: 0.03, fire: [[0, 0.7, 2.1]] }],
    },
    {
      // Dubai: Aston Martin
      map: 'dubai',
      season: 'summer',
      cars: [
        { car: 'valkyrie', lane: 3 },
        { car: 'vantage', gap: 9, lane: -3 },
      ],
      at: 2990,
      speed: 66,
      pull: [0.6, 0.94],
      warm: 1.3,
      fadeIn: 0.45,
      fadeOut: 0.45,
      hold: 0.1,
      shots: [{ kind: 'crane', len: 4.2, side: -1, ang: [12, 50], fill: [0.46, 0.62], up: [0.65, 1.15], fov: 31, aim: [0, 1], shift: FREE, lens: 0.03 }],
    },
    {
      // Miami at night: the great years of Formula 1
      map: 'miami',
      season: 'summer',
      cars: [
        { car: 'mp44', lane: -3 },
        { car: 'fw14b', gap: 8, lane: 2.6 },
        { car: 'f2002', gap: 15, lane: 8 },
      ],
      at: 3230,
      speed: 66,
      pull: [0.66, 0.97],
      light: { mirror: 1.6, panel: 1 },
      warm: 1.3,
      fadeIn: 0.45,
      fadeOut: 0.45,
      hold: 0.1,
      shots: [
        { kind: 'crane', len: 2.4, side: 1, ang: [26, 54], fill: [0.54, 0.64], up: [0.75, 1.05], fov: 31, aim: [0, 0.9], shift: FREE, lens: 0.03, fine: 1.5 },
        { kind: 'crane', len: 2, on: 1, side: -1, ang: [152, 128], fill: [0.54, 0.64], up: [0.8, 1], fov: 32, aim: [0, 0.85], shift: FREE, lens: 0.03, fire: [[1, 0.4, 1.4]], sparks: [1], fine: 1.5 },
      ],
    },
    {
      // Tashkent: Porsche of the long races
      map: 'tashkent',
      season: 'summer',
      cars: [
        { car: 'gt1', lane: 3 },
        { car: 'p962c', gap: 9, lane: -2.6 },
      ],
      at: 2720,
      speed: 62,
      pull: [0.62, 0.94],
      warm: 1.3,
      fadeIn: 0.45,
      fadeOut: 0.6,
      hold: 0.2,
      shots: [{ kind: 'crane', len: 4.2, side: -1, ang: [22, 64], fill: [0.52, 0.62], up: [0.7, 1.1], fov: 32, aim: [0, 1], shift: FREE, lens: 0.03 }],
    },
  ],
};

// ----------------------------------------------------------------------------------------- seasons
// What the weather of a season is like must be plain to see in a small card: a wide picture, the cars a
// part of it, the snow, the rain or the petals in front of the camera. A loop of a few seconds, no fades.

const season = (id: SeasonId, m: Omit<Moment, 'season' | 'warm' | 'fadeIn' | 'fadeOut'>): Edit => ({
  name: `season-${id}`,
  lead: 0,
  sound: false,
  moments: [{ season: id, warm: 1.3, fadeIn: 0, fadeOut: 0, ...m }],
});

export const SEASON_FILMS: Record<SeasonId, Edit> = {
  // the Alps under snow: white firs, the peaks and the cable car all through the shot (no stands, no tunnel)
  winter: season('winter', {
    map: 'alpine',
    cars: [
      { car: 'f499p', lane: 3 },
      { car: 'fxxk', gap: 11, lane: -2.6 },
    ],
    at: 1100,
    speed: 40,
    pull: [0.55, 0.75],
    shots: [{ kind: 'crane', len: 4, side: -1, ang: [36, 58], fill: [0.34, 0.4], up: [1.5, 1.8], fov: 42, aim: [0, 1], lens: 0.015, drift: 0.6, still: 0.45 }],
  }),
  // rain on the road through the autumn forest: spray, puddles, a wet shine
  autumn: season('autumn', {
    map: 'forest',
    cars: [
      { car: 'p963', lane: 3 },
      { car: 'gt1', gap: 11, lane: -2.6 },
    ],
    at: 3000,
    speed: 56,
    pull: [0.6, 0.85],
    shots: [{ kind: 'crane', len: 4, side: 1, ang: [30, 54], fill: [0.34, 0.4], up: [1.3, 1.6], fov: 42, aim: [0, 1], lens: 0.015, still: 0.45 }],
  }),
  // spring wind in Tashkent: petals fly across the road
  spring: season('spring', {
    map: 'tashkent',
    cars: [
      { car: 'valkyrie', lane: 3 },
      { car: 'vantage', gap: 11, lane: -2.6 },
    ],
    at: 2720,
    speed: 58,
    pull: [0.6, 0.85],
    shots: [{ kind: 'crane', len: 4, side: -1, ang: [24, 50], fill: [0.34, 0.4], up: [1.2, 1.5], fov: 42, aim: [0, 1], lens: 0.015, still: 0.45 }],
  }),
  // summer sun over Dubai: a dry road, sharp shadows
  summer: season('summer', {
    map: 'dubai',
    cars: [
      { car: 'rb19', lane: 3 },
      { car: 'w11', gap: 11, lane: -2.6 },
    ],
    at: 2990,
    speed: 64,
    pull: [0.6, 0.9],
    shots: [{ kind: 'crane', len: 4, side: -1, ang: [20, 46], fill: [0.34, 0.4], up: [1.1, 1.4], fov: 42, aim: [0, 1], lens: 0.015, still: 0.45 }],
  }),
};

export const EDITS: Record<string, Edit> = { intro: INTRO, menu: MENU, ...SEASON_FILMS };
