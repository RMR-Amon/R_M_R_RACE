import type { CarDef, Quality } from '../types';
import { buffersOf, shapeCar, type CarShape } from './shape';

/** works out the geometry of cars beside the page (see works.ts) */
export interface Order {
  key: string;
  def: CarDef;
  quality: Quality;
  far: boolean;
}
export interface Delivery {
  key: string;
  /** null: this car could not be built here */
  shape: CarShape | null;
}

const post = (self as unknown as { postMessage(m: Delivery, transfer?: Transferable[]): void }).postMessage.bind(self);

self.onmessage = (e: MessageEvent<Order>) => {
  const { key, def, quality, far } = e.data;
  let shape: CarShape | null = null;
  try {
    shape = shapeCar(def, quality, far);
  } catch {
    /* the page tries it itself */
  }
  post({ key, shape }, shape ? buffersOf(shape) : []);
};
