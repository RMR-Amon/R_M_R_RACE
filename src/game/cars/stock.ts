/**
 * The finished cars waiting in the yard: geometry that was worked out ahead of time (works.ts) and is
 * taken from here the moment a screen or a race needs the car.
 */
import type { CarDef, Quality } from '../types';
import { buffersOf, type CarShape } from './shape';

/** everything the geometry of a car depends on */
export const shapeKey = (def: CarDef, quality: Quality) => [def.id, def.color, def.accent, def.glow ?? '', def.num, quality].join('|');

const yard = new Map<string, { shape: CarShape; bytes: number; used: number }>();
let clock = 0;
/** memory the finished cars may take; all thirty with everything for a race need about 80 MB */
let room = 120 * 1048576;

export function setRoom(bytes: number) {
  room = bytes;
}

/** the finished geometry of a car, null when it is not there. `far`: with the simple shapes for the distance */
export function readyShape(def: CarDef, quality: Quality, far: boolean): CarShape | null {
  const e = yard.get(shapeKey(def, quality));
  if (!e || (far && !e.shape.far)) return null;
  e.used = ++clock;
  return e.shape;
}

/** `fresh`: somebody asked for this car, so it is the last one to make room for others */
export function keepShape(key: string, shape: CarShape, fresh: boolean) {
  const bytes = buffersOf(shape).reduce((n, b) => n + b.byteLength, 0);
  yard.set(key, { shape, bytes, used: fresh ? ++clock : (yard.get(key)?.used ?? 0) });
  let sum = 0;
  for (const e of yard.values()) sum += e.bytes;
  while (sum > room && yard.size > 1) {
    let old = '';
    let least = Infinity;
    for (const [k, e] of yard)
      if (k !== key && e.used < least) {
        least = e.used;
        old = k;
      }
    sum -= yard.get(old)!.bytes;
    yard.delete(old);
  }
}

/** is there room for another car without giving one away? */
export function roomLeft(): boolean {
  let sum = 0;
  for (const e of yard.values()) sum += e.bytes;
  return sum + 4 * 1048576 < room;
}
