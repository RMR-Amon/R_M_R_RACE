/**
 * The edits of the two films: the intro at the start of the site and the loop behind the main menu.
 * A film is a list of moments. A moment is two cars racing on one map in one season, filmed from one
 * or more angles with hard cuts between them; moments are joined by a fade through black (or a cut).
 */
import type { SeasonId } from '../../../src/data/seasons';
import { INTRO_FILM } from '../../../src/data/introFilm';

export type ShotKind = 'front' | 'side' | 'chase' | 'heli' | 'roadside' | 'wheel' | 'bumper' | 'jump' | 'orbit';

/** a place on the road, relative to the jump, the first tunnel or the bridge */
export interface Place {
  at: 'jump' | 'tunnel' | 'bridge';
  /** metres before it (negative: after it) */
  m: number;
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
  until?: Place;
  /** the car the camera works with (a: the first car, b: the one behind) */
  on?: 'a' | 'b';
  fov?: number;
  /** sideways reach of the helicopter (m): small between the houses of a city */
  wide?: number;
  /** a white flash at the cut into this shot (s) */
  flash?: number;
  /** this frame of the shot (0..1) is kept as the still picture of the film */
  still?: number;
}

export interface Moment {
  map: string;
  season: SeasonId;
  cars: [string, string];
  /** where the two cars are put: metres along the road, or a place */
  at: number | Place;
  /** the second car starts this far behind the first (m) */
  gap: number;
  /** their lateral places (m from the centre line, + to the right) */
  lanes: [number, number];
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
      // Tokyo, a rainy autumn night: neon in the puddles
      map: 'tokyo',
      season: 'autumn',
      cars: ['fxxk', 'amgone'],
      at: 640,
      gap: 7,
      lanes: [1.6, -1.8],
      warm: 1.6,
      fadeIn: 0.55,
      fadeOut: 0,
      shots: [
        { kind: 'front', len: I.cuts[0] - I.firstShot, side: -1, fov: 30 },
        { kind: 'wheel', len: I.cuts[1] - I.cuts[0], side: 1, skip: 0.4 },
        { kind: 'side', len: I.cuts[2] - I.cuts[1], side: -1, fov: 20, skip: 0.2 },
      ],
    },
    {
      // the Alps in winter: from the air, then at the side of the road
      map: 'alpine',
      season: 'winter',
      cars: ['valkyrie', 'fxxk'],
      at: 1150,
      gap: 8,
      lanes: [-1.5, 1.7],
      warm: 1.8,
      fadeIn: 0,
      fadeOut: 0,
      shots: [
        { kind: 'heli', len: I.cuts[3] - I.cuts[2], side: 1, flash: 0.32, wide: 9 },
        { kind: 'roadside', len: I.cuts[4] - I.cuts[3], side: -1, skip: 0.6, fov: 30 },
      ],
    },
    {
      // the coast at sunset: the jump over the river in slow motion
      map: 'coast',
      season: 'summer',
      cars: ['gt40', 'p962c'],
      at: { at: 'jump', m: 150 },
      gap: 6,
      lanes: [-1.2, 1.4],
      warm: 1,
      fadeIn: 0,
      fadeOut: 0.45,
      hold: I.blackBeforeLogo,
      shots: [{ kind: 'jump', len: I.cuts[5] - I.cuts[4], side: 1, until: { at: 'jump', m: 34 }, slowAir: 0.3, fov: 38 }],
    },
    {
      // Miami at night, slowed down: the title comes over it
      map: 'miami',
      season: 'summer',
      cars: ['sennagtr', 'amgone'],
      at: 900,
      gap: 7,
      lanes: [1.5, -1.6],
      warm: 1.6,
      fadeIn: 0.7,
      fadeOut: 1.1,
      hold: 0.25,
      shots: [{ kind: 'front', len: I.end - I.logoShot - 0.25, side: 1, pace: 0.42, fov: 34, still: 0.55 }],
    },
  ],
};

// --------------------------------------------------------------------------------- menu background

export const MENU: Edit = {
  name: 'menu',
  lead: 0.25,
  sound: false,
  moments: [
    {
      map: 'tokyo',
      season: 'spring',
      cars: ['fxxk', 'amgone'],
      at: 640,
      gap: 7,
      lanes: [1.6, -1.8],
      warm: 1.6,
      fadeIn: 0.6,
      fadeOut: 0.6,
      hold: 0.2,
      shots: [
        { kind: 'front', len: 2.5, side: -1, fov: 30, still: 0.62 },
        { kind: 'side', len: 2.1, side: -1, fov: 24, skip: 0.3 },
      ],
    },
    {
      map: 'alpine',
      season: 'winter',
      cars: ['valkyrie', 'fxxk'],
      at: 1150,
      gap: 8,
      lanes: [-1.5, 1.7],
      warm: 1.8,
      fadeIn: 0.6,
      fadeOut: 0.6,
      hold: 0.2,
      shots: [
        { kind: 'heli', len: 2.6, side: 1, wide: 9 },
        { kind: 'wheel', len: 1.7, side: -1, skip: 0.3 },
      ],
    },
    {
      map: 'miami',
      season: 'summer',
      cars: ['sennagtr', 'amgone'],
      at: 900,
      gap: 7,
      lanes: [1.5, -1.6],
      warm: 1.6,
      fadeIn: 0.6,
      fadeOut: 0.6,
      hold: 0.2,
      shots: [
        { kind: 'chase', len: 2.3, side: 1, fov: 40 },
        { kind: 'roadside', len: 1.9, side: 1, skip: 0.4, fov: 30 },
      ],
    },
    {
      // over the bridge at sunset, then around the car
      map: 'coast',
      season: 'summer',
      cars: ['gt40', 'p962c'],
      at: 840,
      gap: 6,
      lanes: [-1.2, 1.4],
      warm: 1.6,
      fadeIn: 0.6,
      fadeOut: 0.6,
      hold: 0.2,
      shots: [
        { kind: 'side', len: 2.4, side: 1, fov: 24 },
        { kind: 'orbit', len: 2.1, side: -1, skip: 0.3 },
      ],
    },
    {
      map: 'dubai',
      season: 'summer',
      cars: ['amgone', 'essenza'],
      at: 1200,
      gap: 7,
      lanes: [1.4, -1.6],
      warm: 1.6,
      fadeIn: 0.6,
      fadeOut: 0.6,
      hold: 0.2,
      shots: [
        { kind: 'heli', len: 2.5, side: -1, wide: 4 },
        { kind: 'front', len: 1.9, side: 1, fov: 32, skip: 0.3 },
      ],
    },
    {
      map: 'snowcity',
      season: 'winter',
      cars: ['quattro', 'delta'],
      at: 700,
      gap: 7,
      lanes: [1.4, -1.5],
      warm: 1.6,
      fadeIn: 0.6,
      fadeOut: 0.7,
      hold: 0.25,
      shots: [
        { kind: 'chase', len: 2.2, side: -1, fov: 42 },
        { kind: 'front', len: 2.1, side: 1, fov: 30, skip: 0.3 },
      ],
    },
  ],
};

export const EDITS: Record<string, Edit> = { intro: INTRO, menu: MENU };
