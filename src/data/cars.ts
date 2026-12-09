import type { CarDef, CarParams, Paint } from '../game/types';
import { t, type TKey } from '../i18n';
import { kmh, msFromKmh } from '../game/physics';

/**
 * Thirty real racing cars, cheapest first (the order of the garage). The price follows the whole
 * package: top speed, acceleration, handling and brakes. `realKmh` is the car's real top speed; in
 * the game no car goes faster than TOP_KMH. Colours are the car's best-known livery (without logos);
 * `num` is its race number (0 = none).
 */
const car = (id: string, name: string, year: number, body: CarDef['body'], engine: CarDef['engine'], color: string, accent: string, num: number, price: number, realKmh: number, s: [number, number, number, number]): CarDef => ({
  id,
  name,
  year,
  body,
  engine,
  color,
  accent,
  num,
  price,
  realKmh,
  // the speed bar: 200 km/h = 5 … 300 km/h = 10
  stats: { speed: Math.max(1, Math.min(10, Math.round(5 + (Math.min(TOP_KMH, realKmh) - 200) / 20))), accel: s[0], handling: s[1], braking: s[2], weight: s[3] },
});

/** real top speeds above this count as this much when the cars are compared (km/h) */
export const TOP_KMH = 300;

/**
 * Top speed in the game (m/s). The simulation keeps the speeds the tracks, jumps and shortcuts were
 * built for (the 1.4 model: 38 … 47 m/s, nitro +32 %); a faster real car is faster in the game too.
 * The speedometer shows these real speeds (× 3.6), never a scaled number.
 */
export const topSpeed = (def: CarDef) => 38 + (Math.min(TOP_KMH, Math.max(200, def.realKmh)) - 200) * 0.09;
/** top speed of a car in the game (km/h), as the speedometer shows it */
export const gameKmh = (def: CarDef) => Math.round(kmh(topSpeed(def)));

export const CARS: CarDef[] = [
  car('polo', 'Volkswagen Polo R WRC', 2016, 'rally', 'i4', '#f4f4f4', '#0b1f4d', 1, 0, 201, [8, 8, 6, 4]),
  car('impreza', 'Subaru Impreza WRC', 2003, 'rally', 'boxer', '#0d3d91', '#f9d71c', 7, 0, 210, [7, 8, 7, 5]),
  car('t16', 'Peugeot 205 Turbo 16', 1985, 'rally', 'i4', '#f4f4f2', '#0b3d91', 2, 0, 212, [9, 7, 6, 4]),
  car('delta', 'Lancia Delta Integrale', 1992, 'rally', 'i4', '#f5f5f2', '#0a2a6b', 1, 1500, 220, [8, 8, 7, 4]),
  car('lancer', 'Mitsubishi Lancer Evolution', 1999, 'rally', 'i4', '#d7141a', '#f4f4f4', 1, 1900, 220, [8, 9, 7, 5]),
  car('quattro', 'Audi Sport quattro S1', 1985, 'rally', 'i5', '#f4f4f2', '#d10a11', 2, 2600, 230, [9, 7, 7, 5]),
  car('gtrgt3', 'Nissan GT-R GT3', 2018, 'gt', 'v6', '#f2f3f5', '#c3002f', 23, 3800, 277, [7, 7, 8, 7]),
  car('vantage', 'Aston Martin Vantage GT3', 2019, 'gt', 'v8', '#00665e', '#cddc00', 95, 4200, 285, [7, 8, 8, 7]),
  car('r8lms', 'Audi R8 LMS GT3', 2021, 'gt', 'v10', '#f2f3f5', '#e0101f', 25, 4600, 285, [8, 8, 8, 6]),
  car('gt40', 'Ford GT40', 1968, 'proto', 'v8', '#8ec5e8', '#f37021', 9, 5400, 330, [7, 6, 6, 6]),
  car('p962c', 'Porsche 962C', 1987, 'proto', 'boxer', '#f4f4f2', '#0b2f6e', 17, 6000, 380, [7, 7, 7, 6]),
  car('f1gtr', 'McLaren F1 GTR', 1995, 'gt', 'v12', '#123d2c', '#c9a24a', 51, 6500, 330, [8, 7, 7, 6]),
  car('gt1', 'Porsche 911 GT1', 1998, 'gt', 'boxer', '#f2f3f5', '#d5001c', 26, 7000, 310, [8, 8, 7, 6]),
  car('clkgtr', 'Mercedes-Benz CLK GTR', 1997, 'gt', 'v12', '#c3c7cc', '#1b1d22', 11, 7600, 330, [8, 8, 8, 7]),
  car('fxxk', 'Ferrari FXX-K Evo', 2017, 'hyper', 'v12', '#d40000', '#1a1a1a', 88, 8400, 350, [8, 8, 8, 6]),
  car('essenza', 'Lamborghini Essenza SCV12', 2020, 'hyper', 'v12', '#4a4f57', '#7ac943', 63, 8800, 330, [8, 8, 9, 6]),
  car('sennagtr', 'McLaren Senna GTR', 2019, 'hyper', 'v8', '#ff7a00', '#1b1b1d', 0, 9200, 335, [9, 8, 8, 5]),
  car('amgone', 'Mercedes-AMG ONE', 2022, 'hyper', 'f1h', '#bfc3c8', '#151618', 0, 10000, 352, [9, 8, 9, 7]),
  car('valkyrie', 'Aston Martin Valkyrie AMR Pro', 2021, 'hyper', 'v12', '#0c4a3c', '#c4d600', 0, 11000, 360, [9, 9, 8, 4]),
  car('r18', 'Audi R18', 2014, 'proto', 'diesel', '#e6e7ea', '#d10a11', 2, 11500, 336, [8, 9, 9, 5]),
  car('p919', 'Porsche 919 Hybrid', 2017, 'proto', 'i4', '#f2f3f5', '#d5001c', 2, 12500, 340, [9, 9, 9, 4]),
  car('gr010', 'Toyota GR010 Hybrid', 2021, 'proto', 'v6', '#151515', '#eb0a1e', 8, 13000, 340, [9, 9, 9, 5]),
  car('p963', 'Porsche 963', 2023, 'hyper', 'v8', '#f2f3f5', '#d5001c', 6, 13500, 340, [9, 9, 10, 5]),
  car('f499p', 'Ferrari 499P', 2023, 'proto', 'v6', '#d40000', '#ffd200', 51, 14000, 345, [9, 10, 9, 5]),
  car('mp44', 'McLaren MP4/4', 1988, 'f1', 'f1h', '#e8322b', '#f4f4f4', 12, 15000, 340, [10, 9, 8, 2]),
  car('fw14b', 'Williams FW14B', 1992, 'f1', 'f1', '#0b2a6b', '#f5c400', 5, 15500, 330, [9, 10, 10, 2]),
  car('f2002', 'Ferrari F2002', 2002, 'f1', 'f1', '#d40000', '#f2f2f2', 1, 16500, 355, [10, 9, 10, 2]),
  car('f2004', 'Ferrari F2004', 2004, 'f1', 'f1', '#d40000', '#f2f2f2', 1, 17500, 369, [10, 10, 10, 2]),
  car('w11', 'Mercedes-AMG F1 W11', 2020, 'f1', 'f1h', '#141414', '#00a19c', 44, 19000, 360, [10, 10, 10, 3]),
  car('rb19', 'Red Bull RB19', 2023, 'f1', 'f1h', '#1b2547', '#e1261c', 1, 20000, 350, [10, 10, 10, 3]),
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

/**
 * Converts the car into physics. The real top speed (capped at TOP_KMH) orders the top speeds;
 * the 1..10 stats the rest: accel → engine force (heavier cars pull less),
 * handling → steering rate, tyre grip and drift control, braking → brake force,
 * weight → collision mass (pushes others, resists being shoved and keeps more speed in hits).
 * Units: metres / second.
 */
export function carParams(def: CarDef): CarParams {
  const s = def.stats;
  const gears = def.engine === 'electric' || def.engine === 'single' ? 1 : def.engine === 'f1' || def.engine === 'f1h' ? 8 : def.engine === 'diesel' ? 5 : def.body === 'rally' ? 5 : 6;
  return {
    maxSpeed: topSpeed(def), // 38 .. 47 m/s (137 .. 169 km/h on the speedometer)
    accel: (6 + s.accel * 0.95) * (1.08 - s.weight * 0.016), // ≈ 8 .. 16.5
    turnRate: 0.92 + s.handling * 0.08, // 1.0 .. 1.72 rad/s
    brake: 14 + s.braking * 2.4, // 23.6 .. 38
    grip: 2.8 + s.handling * 0.5,
    mass: 0.5 + s.weight * 0.12,
    drift: 0.55 + s.handling * 0.07 + (def.body === 'rally' ? 0.2 : 0),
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
