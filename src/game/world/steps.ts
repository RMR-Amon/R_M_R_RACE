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

/** a message to itself: the quickest way to go on after the page has had its turn (timers are slowed down in the background) */
function soon(go: () => void) {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    go();
  };
  port2.postMessage(0);
}

/**
 * Runs the pieces a few milliseconds at a time with room in between for the page to draw and to answer
 * the player, for work that is wanted soon but that nobody waits for; done when all of it is.
 */
export function inPieces(steps: Steps, budget = 4): Promise<void> {
  return new Promise((done) => {
    const go = () => {
      const end = performance.now() + budget;
      do {
        if (steps.next().done) return done();
      } while (performance.now() < end);
      soon(go);
    };
    go();
  });
}

export interface Once<T> {
  /** made ahead a little at a time, while nobody waits for it */
  ahead(): Steps;
  /** needed now: made at once, from where the pieces got to */
  now(): T;
}

/** something slow that is made only once */
export function madeOnce<T>(make: () => Making<T>): Once<T> {
  let made: { value: T } | null = null;
  let making: Making<T> | null = null;
  function* ahead(): Steps {
    while (!made) {
      making ??= make();
      const r = making.next();
      if (r.done) {
        made = { value: r.value };
        making = null;
      } else yield;
    }
  }
  return {
    ahead,
    now() {
      if (!made) atOnce(ahead());
      return made!.value;
    },
  };
}
