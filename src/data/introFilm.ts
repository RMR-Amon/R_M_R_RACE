/**
 * The intro film (src/assets/video/intro-*, made by scripts/art/film): when its parts happen, in
 * seconds from its start. The film tool cuts to these times and the intro screen shows its titles at
 * them, so both stay together. A bar of the music is 1.6 s long and starts with the first picture: the
 * cuts sit on its beats.
 */
export const INTRO_FILM = {
  /** black until the first picture fades in */
  firstShot: 0.5,
  /** the hard cuts: front → cockpit, cockpit → behind, Tokyo → the Alps (white flash), the Alps → the desert, the desert → the jump, the jump ends (fade out) */
  cuts: [2.1, 2.9, 3.7, 5.3, 6.9, 9.3],
  /** black between the jump and the last shot */
  blackBeforeLogo: 0.3,
  /** the last shot fades in */
  logoShot: 9.6,
  /** the logo flies together over it (components/logoGL.ts): the first of its parts set off… */
  build: 9.48,
  /** …and they land on the beats, the music hits on them: the letters from left to right, the flags, the marks */
  lands: { r1: 10.1, m: 10.5, r2: 10.9, flags: 11.3, marks: 11.5 },
  /** it is whole: the title hits */
  logo: 11.7,
  /** the film is over */
  end: 15.9,
  /** the titles of the parts: when, how long, whose cars they are (Formula 1 is translated) and which */
  parts: [
    { at: 2.1, len: 1.5, name: '', cars: ['rb19', 'f2004', 'w11'] },
    { at: 3.75, len: 1.45, name: 'Ferrari', cars: ['fxxk', 'f499p'] },
    { at: 5.35, len: 1.45, name: 'Porsche', cars: ['p963', 'gt1'] },
    { at: 7.2, len: 1.7, name: 'Aston Martin', cars: ['valkyrie', 'vantage'] },
  ],
} as const;
