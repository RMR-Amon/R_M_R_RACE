import type { CarDef, CarParams, Paint } from '../game/types';
import { t, type TKey } from '../i18n';
import { kmh, msFromKmh } from '../game/physics';

/**
 * Thirty real racing cars, one ladder: they are unlocked one after the other, and each is better than
 * the one before in everything that counts (top speed, acceleration, handling, brakes). All of that
 * follows from the place in the list. `realKmh` is the real car's top speed (shown in the garage).
 * Colours are the car's best-known livery (without logos); `num` is its race number (0 = none).
 */
const COUNT = 30;
let made = 0;
const car = (id: string, name: string, year: number, body: CarDef['body'], engine: CarDef['engine'], color: string, accent: string, num: number, realKmh: number, weight: number): CarDef => {
  const rank = made++;
  const t = rank / (COUNT - 1);
  const bar = (from: number, to: number) => Math.round((from + (to - from) * t) * 10) / 10;
  return {
    id,
    name,
    year,
    body,
    engine,
    color,
    accent,
    num,
    rank,
    // the first car is free; about one or two good races per car at first, more later on
    price: rank ? Math.round((300 + 100 * rank + 3 * rank * rank) / 50) * 50 : 0,
    realKmh,
    stats: { speed: bar(3, 10), accel: bar(3.2, 10), handling: bar(4, 10), braking: bar(3.6, 10), weight },
  };
};

/** how far up the ladder a car is (0 … 1) */
const step = (def: CarDef) => def.rank / (COUNT - 1);

/** top speed in the game (m/s): the speedometer shows exactly this (× 3.6), never a scaled number */
export const topSpeed = (def: CarDef) => 48 + 13 * step(def);
/** top speed of a car in the game (km/h), as the speedometer shows it */
export const gameKmh = (def: CarDef) => Math.round(kmh(topSpeed(def)));

export const CARS: CarDef[] = [
  car('polo', 'Volkswagen Polo R WRC', 2016, 'rally', 'i4', '#f4f4f4', '#0b1f4d', 1, 201, 4),
  car('impreza', 'Subaru Impreza WRC', 2003, 'rally', 'boxer', '#0d3d91', '#f9d71c', 7, 210, 5),
  car('t16', 'Peugeot 205 Turbo 16', 1985, 'rally', 'i4', '#f4f4f2', '#0b3d91', 2, 212, 4),
  car('delta', 'Lancia Delta Integrale', 1992, 'rally', 'i4', '#f5f5f2', '#0a2a6b', 1, 220, 4),
  car('lancer', 'Mitsubishi Lancer Evolution', 1999, 'rally', 'i4', '#d7141a', '#f4f4f4', 1, 220, 5),
  car('quattro', 'Audi Sport quattro S1', 1985, 'rally', 'i5', '#f4f4f2', '#d10a11', 2, 230, 5),
  car('gtrgt3', 'Nissan GT-R GT3', 2018, 'gt', 'v6', '#f2f3f5', '#c3002f', 23, 277, 7),
  car('vantage', 'Aston Martin Vantage GT3', 2019, 'gt', 'v8', '#00665e', '#cddc00', 95, 285, 7),
  car('r8lms', 'Audi R8 LMS GT3', 2021, 'gt', 'v10', '#f2f3f5', '#e0101f', 25, 285, 6),
  car('gt40', 'Ford GT40', 1968, 'proto', 'v8', '#8ec5e8', '#f37021', 9, 330, 6),
  car('p962c', 'Porsche 962C', 1987, 'proto', 'boxer', '#f4f4f2', '#0b2f6e', 17, 380, 6),
  car('f1gtr', 'McLaren F1 GTR', 1995, 'gt', 'v12', '#123d2c', '#c9a24a', 51, 330, 6),
  car('gt1', 'Porsche 911 GT1', 1998, 'gt', 'boxer', '#f2f3f5', '#d5001c', 26, 310, 6),
  car('clkgtr', 'Mercedes-Benz CLK GTR', 1997, 'gt', 'v12', '#c3c7cc', '#1b1d22', 11, 330, 7),
  car('fxxk', 'Ferrari FXX-K Evo', 2017, 'hyper', 'v12', '#d40000', '#1a1a1a', 88, 350, 6),
  car('essenza', 'Lamborghini Essenza SCV12', 2020, 'hyper', 'v12', '#4a4f57', '#7ac943', 63, 330, 6),
  car('sennagtr', 'McLaren Senna GTR', 2019, 'hyper', 'v8', '#ff7a00', '#1b1b1d', 0, 335, 5),
  car('amgone', 'Mercedes-AMG ONE', 2022, 'hyper', 'f1h', '#bfc3c8', '#151618', 0, 352, 7),
  car('valkyrie', 'Aston Martin Valkyrie AMR Pro', 2021, 'hyper', 'v12', '#0c4a3c', '#c4d600', 0, 360, 4),
  car('r18', 'Audi R18', 2014, 'proto', 'diesel', '#e6e7ea', '#d10a11', 2, 336, 5),
  car('p919', 'Porsche 919 Hybrid', 2017, 'proto', 'i4', '#f2f3f5', '#d5001c', 2, 340, 4),
  car('gr010', 'Toyota GR010 Hybrid', 2021, 'proto', 'v6', '#151515', '#eb0a1e', 8, 340, 5),
  car('p963', 'Porsche 963', 2023, 'hyper', 'v8', '#f2f3f5', '#d5001c', 6, 340, 5),
  car('f499p', 'Ferrari 499P', 2023, 'proto', 'v6', '#d40000', '#ffd200', 51, 345, 5),
  car('mp44', 'McLaren MP4/4', 1988, 'f1', 'f1h', '#e8322b', '#f4f4f4', 12, 340, 2),
  car('fw14b', 'Williams FW14B', 1992, 'f1', 'f1', '#0b2a6b', '#f5c400', 5, 330, 2),
  car('f2002', 'Ferrari F2002', 2002, 'f1', 'f1', '#d40000', '#f2f2f2', 1, 355, 2),
  car('f2004', 'Ferrari F2004', 2004, 'f1', 'f1', '#d40000', '#f2f2f2', 1, 369, 2),
  car('w11', 'Mercedes-AMG F1 W11', 2020, 'f1', 'f1h', '#141414', '#00a19c', 44, 360, 3),
  car('rb19', 'Red Bull RB19', 2023, 'f1', 'f1h', '#1b2547', '#e1261c', 1, 350, 3),
];

/** cars of earlier versions of the game and the car that replaced each (saves, LAN garages) */
export const OLD_CARS: Record<string, string> = {
  ember: 'lancer',
  urban: 'impreza',
  titan: 'delta',
  kart: 'polo',
  van: 'polo',
  viper: 't16',
  dune: 'quattro',
  glacier: 'r8lms',
  neon: 'vantage',
  sugar: 'gtrgt3',
  inferno: 'gt40',
  shadow: 'gt1',
  apex: 'f2002',
  golden: 'fxxk',
};

/** the id of a car in this version (old ids are mapped to their replacement) */
export const carId = (id: string) => OLD_CARS[id] ?? id;

export const getCar = (id: string): CarDef => CARS.find((c) => c.id === carId(id)) ?? CARS[0];

export const carDesc = (c: CarDef) => t(`car.${c.id}` as TKey);

/** Apply a custom paint job */
export const paintedCar = (def: CarDef, paint?: Paint): CarDef => (paint ? { ...def, color: paint.color, accent: paint.accent } : def);

/** the car that can be bought now: the first one of the ladder the player does not have */
export const nextCar = (owned: readonly string[]): CarDef | null => CARS.find((c) => !owned.includes(c.id)) ?? null;

/**
 * Converts the car into physics (metres, seconds). The place on the ladder decides everything that makes
 * a car better; `weight` only the collision mass (pushes others, resists being shoved).
 */
export function carParams(def: CarDef): CarParams {
  const t = step(def);
  const gears = def.engine === 'electric' || def.engine === 'single' ? 1 : def.engine === 'f1' || def.engine === 'f1h' ? 8 : def.engine === 'diesel' ? 5 : def.body === 'rally' ? 5 : 6;
  return {
    maxSpeed: topSpeed(def), // 48 … 61 m/s (173 … 220 km/h)
    accel: 12 + 7.5 * t,
    turnRate: 1.5 + 0.34 * t, // rad/s
    brake: 32 + 14 * t,
    grip: 6.2 + 2.2 * t,
    mass: 0.5 + def.stats.weight * 0.12,
    drift: 0.95 + 0.3 * t,
    gears,
  };
}

/** Simulated 0–100 km/h time using the same acceleration curve as the race physics */
export function zeroTo100(def: CarDef): number {
  const p = carParams(def);
  let v = 0;
  let time = 0;
  const target = msFromKmh(100);
  while (v < target && time < 30) {
    const ratio = v / p.maxSpeed;
    v += p.accel * (1 - ratio * ratio * 0.85) * 0.01;
    time += 0.01;
  }
  return time;
}

export const massKg = (def: CarDef) => Math.round(520 + def.stats.weight * 170);
