/** The engines of the real cars, for the information page. The voices the game gives them: game/sound. */
export interface EngineFacts {
  /** R = in line, V, B = flat (boxer), and the number of cylinders */
  layout: string;
  litres: number;
  turbo?: boolean;
  hybrid?: boolean;
  diesel?: boolean;
}

export const ENGINE_FACTS: Record<string, EngineFacts> = {
  polo: { layout: 'R4', litres: 1.6, turbo: true },
  impreza: { layout: 'B4', litres: 2, turbo: true },
  t16: { layout: 'R4', litres: 1.8, turbo: true },
  delta: { layout: 'R4', litres: 2, turbo: true },
  lancer: { layout: 'R4', litres: 2, turbo: true },
  quattro: { layout: 'R5', litres: 2.1, turbo: true },
  gtrgt3: { layout: 'V6', litres: 3.8, turbo: true },
  vantage: { layout: 'V8', litres: 4, turbo: true },
  r8lms: { layout: 'V10', litres: 5.2 },
  gt40: { layout: 'V8', litres: 4.9 },
  p962c: { layout: 'B6', litres: 3, turbo: true },
  f1gtr: { layout: 'V12', litres: 6.1 },
  gt1: { layout: 'B6', litres: 3.2, turbo: true },
  clkgtr: { layout: 'V12', litres: 6 },
  fxxk: { layout: 'V12', litres: 6.3, hybrid: true },
  essenza: { layout: 'V12', litres: 6.5 },
  sennagtr: { layout: 'V8', litres: 4, turbo: true },
  amgone: { layout: 'V6', litres: 1.6, turbo: true, hybrid: true },
  valkyrie: { layout: 'V12', litres: 6.5 },
  r18: { layout: 'V6', litres: 4, turbo: true, hybrid: true, diesel: true },
  p919: { layout: 'V4', litres: 2, turbo: true, hybrid: true },
  gr010: { layout: 'V6', litres: 3.5, turbo: true, hybrid: true },
  p963: { layout: 'V8', litres: 4.6, turbo: true, hybrid: true },
  f499p: { layout: 'V6', litres: 3, turbo: true, hybrid: true },
  mp44: { layout: 'V6', litres: 1.5, turbo: true },
  fw14b: { layout: 'V10', litres: 3.5 },
  f2002: { layout: 'V10', litres: 3 },
  f2004: { layout: 'V10', litres: 3 },
  w11: { layout: 'V6', litres: 1.6, turbo: true, hybrid: true },
  rb19: { layout: 'V6', litres: 1.6, turbo: true, hybrid: true },
};
