/**
 * Got ready while the player is still looking at the intro or the menu, so that nothing has to be
 * waited for later: the pictures of all cars and the turntable for the garage, the geometry of all cars
 * for the garage and the next race, the driver, the voice of the engine the player drives and the fine
 * structure of every ground. Everything slow runs in background threads; what the page has to do itself waits for
 * moments when it has nothing else to do. A race that begins stops all of it: on a weak device it needs
 * every bit of the processor to be there in time (a network match waits 25 seconds for it, no longer).
 */
import { CARS, getCar, paintedCar } from '../data/cars';
import { pauseStock, pocket, stockUp } from '../game/cars/works';
import { audio } from '../game/audio';
import { loadDrivers } from '../game/driver';
import { loadBank } from '../game/sound/bank';
import { prepareDetail } from '../game/world/detail';
import type { Steps } from '../game/world/steps';
import type { SaveData } from '../store/save';
import { preparePictures } from './carThumbs';
import { closeShowroom, warmShowroom } from './showroom';

/** a race is being loaded or driven */
let racing = false;

/** runs when the page has nothing to do, but not into a race; `quiet`: for how many milliseconds nothing else is due */
const whenIdle = (run: (quiet: number) => void, timeout: number) => {
  const go = (d?: IdleDeadline) => {
    if (!racing) run(d && !d.didTimeout ? d.timeRemaining() : 4);
  };
  if (typeof requestIdleCallback === 'undefined') setTimeout(go, 200);
  else requestIdleCallback(go, { timeout });
};

/** work that is not finished yet; after a race it goes on */
const unfinished = new Set<Steps>();

/** pieces of work, as many as fit into the moments when the page has nothing to do; the next frame is never held up for long */
function idly(steps: Steps) {
  unfinished.add(steps);
  whenIdle((quiet) => {
    const end = performance.now() + Math.min(8, Math.max(2, quiet - 1));
    do {
      if (steps.next().done) {
        unfinished.delete(steps);
        return;
      }
    } while (performance.now() < end);
    idly(steps);
  }, 3000);
}

/** the cars in the order in which they will be needed: the chosen one, its neighbours in the list, the others */
function byNeed(save: SaveData) {
  const at = CARS.findIndex((c) => c.id === save.selectedCar);
  return [...CARS].sort((a, b) => Math.abs(CARS.indexOf(a) - at) - Math.abs(CARS.indexOf(b) - at)).map((c) => paintedCar(c, save.paints[c.id]));
}

let once = false;

export function preloadGame(save: SaveData) {
  if (racing) {
    racing = false;
    for (const s of unfinished) idly(s);
  }
  const car = paintedCar(getCar(save.selectedCar), save.paints[save.selectedCar]);
  preparePictures(save);
  // the race and the garage use the same models: phones show them in the garage as they are in the race
  stockUp(byNeed(save), save.quality);
  whenIdle(() => void warmShowroom({ car, driver: save.driver, view: 'car', helmet: false, quality: garageQuality(save) }, () => racing).catch(() => undefined), 2500);
  whenIdle(() => void loadBank(save.selectedCar, 'full').catch(() => undefined), 4000);
  whenIdle(() => void loadDrivers([save.driver]), 4000);
  if (once) return;
  once = true;
  idly(prepareDetail());
  idly(audio.prepare());
}

/** how detailed the garage shows the cars */
export const garageQuality = (save: Pick<SaveData, 'quality'>) => (pocket ? save.quality : 'high');

/** a race begins: the processor is for it alone, on phones and tablets the memory of the graphics chip too */
export function makeRoomForRace() {
  racing = true;
  pauseStock();
  if (pocket) closeShowroom();
}
