/**
 * Work that is done in small pieces. Building a race takes a second or more; done in one go the page
 * would stand still for that time. So the builders are generators: at every `yield` the page may draw a
 * frame of the loading screen before the next piece (Game.load), or everything runs through at once
 * where nobody is watching (films, tests, a graphics chip that came back).
 *
 * A yielded promise is something to wait for; whoever runs the pieces through at once ignores it, the
 * next piece then has to wait on its own.
 */
export type Making<T> = Generator<Promise<unknown> | void, T>;
export type Steps = Making<void>;

export function atOnce(steps: Steps) {
  while (!steps.next().done);
}
