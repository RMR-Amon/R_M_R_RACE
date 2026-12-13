/**
 * The intro film (src/assets/video/intro-*, made by scripts/art/film): when its parts happen, in
 * seconds from its start. The film tool cuts to these times and the intro screen shows its titles at
 * them, so both stay together.
 */
export const INTRO_FILM = {
  /** black until the first picture fades in */
  firstShot: 0.5,
  /** the hard cuts: front → wheel, wheel → side, side → the Alps (white flash), helicopter → roadside, roadside → the jump, the jump ends (fade out) */
  cuts: [2.1, 3.0, 4.1, 5.5, 6.6, 9.0],
  /** black between the jump and the last shot */
  blackBeforeLogo: 0.3,
  /** the last shot fades in */
  logoShot: 9.3,
  /** the title hits */
  logo: 9.6,
  /** the film is over */
  end: 14.6,
  /** the three words that flash in: [start, how long]. The jump (from the 5th cut) stays free of titles. */
  words: [
    [2.1, 0.9],
    [4.1, 1.15],
    [5.5, 1.0],
  ],
} as const;
