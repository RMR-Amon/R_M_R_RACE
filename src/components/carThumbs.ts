/**
 * Pictures of the cars for cards and lists. In their standard paint they are shipped with the game
 * (src/assets/cars, made by scripts/art/cars.ts) and are there at once. A car the player has repainted
 * is drawn by a background thread; `preparePictures` does that while the player is still in the menu,
 * so nothing is drawn when the garage or a lobby opens. The pictures are kept for the whole visit.
 */
import { useEffect, useState } from 'react';
import { CARS, paintedCar } from '../data/cars';
import { prepareCar } from '../game/cars/works';
import type { PictureDelivery, PictureOrder } from '../game/cars/pictureWorker';
import type { CarDef } from '../game/types';
import type { SaveData } from '../store/save';

/** every car has its picture there (npm run test:rules checks it) */
const shipped = (id: string) => new URL(`../assets/cars/${id}.webp`, import.meta.url).href;
const standard = new Map(CARS.map((c) => [c.id, { color: c.color, accent: c.accent, url: shipped(c.id) }]));

const keyOf = (d: CarDef) => `${d.id}|${d.color}|${d.accent}`;
const cache = new Map<string, string>();
const waiting = new Map<string, { def: CarDef; subs: Set<(url: string) => void> }>();

/** the picture when it is there already: shipped or drawn before */
function known(def: CarDef): string | undefined {
  const base = standard.get(def.id);
  return base && base.color === def.color && base.accent === def.accent ? base.url : cache.get(keyOf(def));
}

// ------------------------------------------------------------------------------------------------ the painter
let painter: Worker | null | undefined;
let rest = 0;

function deliver(key: string, url: string) {
  const job = waiting.get(key);
  waiting.delete(key);
  cache.set(key, url);
  job?.subs.forEach((f) => f(url));
  if (!waiting.size) {
    // nothing left to draw: give the graphics context back after a while
    clearTimeout(rest);
    rest = window.setTimeout(() => {
      if (waiting.size || !painter) return;
      painter.terminate();
      painter = undefined;
    }, 15000);
  }
}

const post = (key: string, def: CarDef) => painter?.postMessage({ key, def } satisfies PictureOrder);

/** this browser cannot draw in the background: the page does it, one picture at a time, the geometry still from the car works */
let alone = Promise.resolve();
function paintHere(key: string, def: CarDef) {
  alone = alone.then(async () => {
    let url = '';
    try {
      await prepareCar(def);
      const { pictureOf } = await import('../game/cars/picture');
      const blob = await pictureOf(def);
      if (blob) url = URL.createObjectURL(blob);
    } catch {
      /* no picture: the card keeps its colour plate */
    }
    deliver(key, url);
  });
}

function giveUp() {
  painter?.terminate();
  painter = null;
  for (const [key, job] of waiting) paintHere(key, job.def);
}

function paint(key: string, def: CarDef) {
  if (painter === undefined) {
    try {
      if (typeof OffscreenCanvas === 'undefined') throw new Error('no drawing in the background');
      painter = new Worker(new URL('../game/cars/pictureWorker.ts', import.meta.url), { type: 'module' });
      painter.onmessage = (e: MessageEvent<PictureDelivery>) => {
        if (e.data.blob) deliver(e.data.key, URL.createObjectURL(e.data.blob));
        else giveUp();
      };
      painter.onerror = giveUp;
    } catch {
      painter = null;
    }
  }
  if (painter) post(key, def);
  else paintHere(key, def);
}

function order(def: CarDef, sub?: (url: string) => void) {
  const key = keyOf(def);
  let job = waiting.get(key);
  if (!job) {
    waiting.set(key, (job = { def, subs: new Set() }));
    paint(key, def);
  }
  if (sub) job.subs.add(sub);
  return job;
}

// ------------------------------------------------------------------------------------------------ for the screens
/** kept so that the browser does not throw the decoded pictures away again */
const held: HTMLImageElement[] = [];

/** loads and draws every picture the player can meet in the garage, before the garage is opened */
export function preparePictures(save: Pick<SaveData, 'paints'>) {
  for (const base of CARS) {
    const def = paintedCar(base, save.paints[base.id]);
    const url = known(def);
    if (url === undefined) order(def);
    if (url && !held.some((i) => i.src.endsWith(url))) {
      const img = new Image();
      img.src = url;
      img.decode?.().catch(() => undefined);
      held.push(img);
    }
  }
}

/** the picture of this car (with its paint job), or null while it is still being drawn */
export function useCarThumb(def: CarDef): string | null {
  const key = keyOf(def);
  const [drawn, setDrawn] = useState<{ key: string; url: string } | null>(null);
  const now = known(def);
  useEffect(() => {
    if (known(def) !== undefined) return;
    const job = order(def, sub);
    function sub(url: string) {
      setDrawn({ key, url });
    }
    return () => {
      job.subs.delete(sub);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return now ?? (drawn?.key === key ? drawn.url : null);
}
