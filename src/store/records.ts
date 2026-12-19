/** The player's own best results: what a race gives for the rating. They are kept in the save (store/save.ts). */
import { boardId, storyBoard, withRuns, type Records, type Run } from '../data/rating';
import { seasonFor } from '../data/maps';
import type { RaceConfig, RaceResult } from '../game/types';

/** the board a race of this kind counts for, not counting the time of a story level */
export function boardOf(cfg: Pick<RaceConfig, 'mapId' | 'mode' | 'difficulty' | 'net'>): string {
  const level = cfg.net ? 'mp' : cfg.difficulty;
  return cfg.mode.kind === 'battle' ? boardId('battle', Math.round(cfg.mode.duration / 60), level) : boardId(cfg.mode.kind, cfg.mapId, level);
}

/** the results of a finished race; `passed`: a level of the story whose goal was reached */
export function runsOf(cfg: RaceConfig, r: RaceResult, passed: boolean): Run[] {
  const mine = r.rows.find((x) => x.isPlayer);
  if (r.assisted || !mine) return [];
  const laps = cfg.mode.kind === 'battle' ? undefined : cfg.mode.laps;
  const how = { car: cfg.carId, s: seasonFor(cfg.mapId, cfg.theme, cfg.season), n: laps, at: Date.now() };
  const runs: Run[] = [];
  if (cfg.mode.kind === 'race') {
    // a lap counts by itself, also when the race was not finished in time
    if (r.bestLap) runs.push({ b: boardOf(cfg), v: r.bestLap, ...how });
    if (cfg.storyLevel && passed && mine.time) runs.push({ b: storyBoard(cfg.storyLevel), v: Math.round(mine.time * 1000), ...how });
  } else if (r.finished && mine.points > 0) runs.push({ b: boardOf(cfg), v: Math.round(mine.points), ...how });
  return runs;
}

/** the levels of the story that were passed are a result too */
export const withStory = (have: Records, done: number): Records => (done > 0 ? withRuns(have, [{ b: storyBoard('all'), v: done, at: Date.now() }]) : have);
