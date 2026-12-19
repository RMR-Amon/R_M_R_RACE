/**
 * The training: which lessons there are and in which order. The first three chapters are driven one after
 * another on an empty road with a coach (src/game/coach.ts); the last one is a real race after a few words.
 * Texts: `tr.<lesson>.t` (title), `.x` (explanation), `.g` (what to do), `.a` (why to try again).
 */
export const CHAPTERS = [
  { id: 'drive', lessons: ['gas', 'steer', 'brake', 'back', 'drift', 'hud'] },
  { id: 'track', lessons: ['pad', 'wall', 'cut', 'jump'] },
  { id: 'fight', lessons: ['blocks', 'slots', 'nitro', 'bolt', 'shunt', 'mine', 'barge', 'shock', 'shield', 'dodge', 'repair'] },
  { id: 'exam', lessons: ['modes', 'points', 'weather', 'reward', 'exam'] },
] as const;

export type ChapterId = (typeof CHAPTERS)[number]['id'];
export type LessonId = (typeof CHAPTERS)[number]['lessons'][number];

/** the chapter that is a race of its own */
export const EXAM = CHAPTERS.length - 1;
/** coins for every chapter, once */
export const CHAPTER_COINS = 250;
/** the road of the training: wide, dry, and first a long stretch with nothing in the way */
export const TRAINING_MAP = 'dubai';

/** parts of the screen that the lesson about the instruments shows one after another (texts `tr.hud.<part>`) */
export const TOUR = ['speed', 'place', 'map', 'list', 'mirrors', 'health'] as const;
export type ScreenPart = (typeof TOUR)[number] | 'slots';

/** what the screen shows of the coach */
export interface CoachHud {
  lesson: LessonId;
  chapter: number;
  /** number of the lesson in its chapter, and how many there are */
  n: number;
  of: number;
  /** read: the time stands still, the coach talks; try: the exercise; done: it worked; over: end of the chapter */
  state: 'read' | 'try' | 'done' | 'over';
  /** there is something to do after reading */
  task: boolean;
  /** the part of the screen a tour has come to */
  page: number;
  /** how much of the exercise is done (0..1) */
  share: number;
  /** an exercise that is counted: so many of so many */
  count: [number, number] | null;
  /** the last try went wrong */
  failed: boolean;
  /** the picture is black: the cars are put into place */
  dark: boolean;
}

/** chapters in a save: known ones, each once */
export function cleanTrained(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  return CHAPTERS.map((_, i) => i).filter((i) => v.includes(i));
}

/** where to go on: the first chapter that is not done yet (all done: from the beginning) */
export function nextChapter(trained: readonly number[]): number {
  const i = CHAPTERS.findIndex((_, k) => !trained.includes(k));
  return i < 0 ? 0 : i;
}
