/**
 * The car works
 * -------------
 * Working out the geometry of a car takes 0.1 – 0.5 s, on a phone more. Done on the page, every car would
 * be a freeze: thirty of them when the garage opens, up to twenty when a race starts. So a few background
 * threads do it, and they start while the player is still in the menu: `stockUp` fills the yard
 * (stock.ts) with every car there is, `prepareCar` is for a car that is needed now and goes first.
 */
import type { CarDef, Quality } from '../types';
import { keepShape, readyShape, roomLeft, setRoom, shapeKey } from './stock';
import { shapeCar, type CarShape } from './shape';
import type { Delivery, Order } from './worker';

const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & { deviceMemory?: number });
const cores = nav?.hardwareConcurrency ?? 4;
/** phones and tablets: less memory, and the processor is wanted elsewhere */
export const pocket = !!nav && (nav.maxTouchPoints > 0 || /Android|iPhone|iPad|Mobile/i.test(nav.userAgent)) && typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
/** room for all the cars at once, so that the garage and any race find theirs finished */
export const roomy = !pocket && (nav?.deviceMemory ?? 8) >= 4;
setRoom((roomy ? 150 : 45) * 1048576);

/** background threads: they leave the page, the sound and the film their own processor cores */
const CREW = Math.max(1, Math.min(4, Math.floor(cores / 2) - 1));
/** threads without work are let go after this time (ms) */
const REST = 20000;

interface Job {
  order: Order;
  urgent: boolean;
  /** jobs of one group replace each other: only the newest counts (a player trying out colours) */
  group?: string;
  done: ((s: CarShape) => void)[];
}
interface Hand {
  worker: Worker;
  job: Job | null;
}
const queue: Job[] = [];
const crew: Hand[] = [];
let broken = typeof Worker === 'undefined';
let restT = 0;

function finish(job: Job, shape: CarShape) {
  keepShape(job.order.key, shape, job.urgent);
  for (const f of job.done) f(shape);
}

/** without background threads (a locked-down or very old browser) the page works it out itself */
function alone(job: Job) {
  setTimeout(() => {
    const { def, quality, far } = job.order;
    finish(job, readyShape(def, quality, far) ?? shapeCar(def, quality, far));
    work();
  }, 0);
}

function hire(): Hand | null {
  try {
    const hand: Hand = { worker: new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }), job: null };
    hand.worker.onmessage = (e: MessageEvent<Delivery>) => {
      const job = hand.job;
      hand.job = null;
      if (job) {
        if (e.data.shape) finish(job, e.data.shape);
        else alone(job);
      }
      work();
    };
    hand.worker.onerror = () => {
      broken = true;
      for (const h of crew.splice(0)) {
        h.worker.terminate();
        if (h.job) queue.unshift(h.job);
      }
      work();
    };
    crew.push(hand);
    return hand;
  } catch {
    broken = true;
    return null;
  }
}

let solo = false;
function work() {
  clearTimeout(restT);
  if (broken) {
    // one car at a time, only what is really needed, with time for the page in between
    if (solo) return;
    const i = queue.findIndex((j) => j.urgent);
    if (i < 0) return;
    solo = true;
    const [job] = queue.splice(i, 1);
    job.done.push(() => (solo = false));
    alone(job);
    return;
  }
  while (queue.length) {
    const hand = crew.find((h) => !h.job) ?? (crew.length < CREW ? hire() : null);
    if (!hand) break;
    // what somebody waits for goes first; stock only as long as there is room for it
    const i = queue.findIndex((j) => j.urgent);
    if (i < 0 && !roomLeft()) {
      queue.length = 0;
      break;
    }
    hand.job = queue.splice(Math.max(0, i), 1)[0];
    hand.worker.postMessage(hand.job.order);
  }
  if (broken) work();
  else if (crew.length && crew.every((h) => !h.job))
    restT = window.setTimeout(() => {
      for (const h of crew.splice(0)) h.worker.terminate();
    }, REST);
}

function enlist(def: CarDef, quality: Quality, far: boolean, urgent: boolean, group: string | undefined, done?: (s: CarShape) => void) {
  const key = shapeKey(def, quality);
  let job = queue.find((j) => j.order.key === key && (j.order.far || !far)) ?? crew.find((h) => h.job && h.job.order.key === key && (h.job.order.far || !far))?.job ?? null;
  if (!job) {
    job = { order: { key, def, quality, far }, urgent, group, done: [] };
    queue.push(job);
  }
  job.urgent ||= urgent;
  if (done) job.done.push(done);
}

/** the geometry of a car as soon as it is there; afterwards `buildCar` finds it and takes no time */
export function prepareCar(def: CarDef, quality: Quality = 'high', far = false, group?: string): Promise<CarShape> {
  if (group) for (let i = queue.length - 1; i >= 0; i--) if (queue[i].group === group) queue.splice(i, 1);
  const ready = readyShape(def, quality, far);
  if (ready) return Promise.resolve(ready);
  return new Promise((done) => {
    enlist(def, quality, far, true, group, done);
    work();
  });
}

/** gets these cars ready in the background, in this order, while nothing more urgent is asked for */
export function stockUp(cars: CarDef[], quality: Quality) {
  if (broken) return;
  for (const c of cars) if (!readyShape(c, quality, true)) enlist(c, quality, true, false, undefined);
  work();
}

/** a race begins: the processor belongs to it, the rest of the stock can wait */
export function pauseStock() {
  for (let i = queue.length - 1; i >= 0; i--) if (!queue[i].urgent) queue.splice(i, 1);
}
