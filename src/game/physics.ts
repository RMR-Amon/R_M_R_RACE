/**
 * Vehicle physics constants and the longitudinal (speed) model, in one place.
 *
 * Units are real ones: 1 world unit = 1 metre, speeds in m/s, time in seconds. The speedometer
 * shows the car's actual speed (m/s × 3.6), so 200 km/h on the HUD is 55.56 m/s in the world; the
 * game never scales the displayed number. Used by the race engine, the host server (speed checks)
 * and the tests; no DOM or Node APIs.
 */
import type { CarParams } from './types';

export const PHYSICS = {
  /** km/h per m/s (exact: the HUD shows the real speed) */
  KMH_PER_MS: 3.6,
  /** gravity for jumps and falls (m/s²): arcade-strong so jumps stay short and readable */
  GRAVITY: 24,
  /** the simulation advances in steps of at most this long (s), whatever the frame rate */
  SUBSTEP: 1 / 90,
  /** a frame longer than this (tab in background, debugger) is cut, so cars never tunnel */
  MAX_FRAME: 0.05,

  /** acceleration falls off towards the top speed: force × (1 − (v / top)² × this) */
  ACCEL_FALLOFF: 0.85,
  /** reverse: top speed as a share of the forward one, pull as a share of the engine */
  REVERSE_TOP: 0.3,
  REVERSE_PULL: 0.6,
  /** rolling + air drag without throttle: BASE + LINEAR × |v| (m/s²) */
  DRAG_BASE: 2.2,
  DRAG_LINEAR: 0.04,
  /** a car above its top speed (after a pad, a jump, a shove) comes back with this rate (1/s) */
  OVERSPEED_RATE: 1.2,

  /** nitro: the top speed rises by this factor and the engine pulls this many times harder on top */
  NITRO_TOP: 1.32,
  NITRO_PULL: 1.6,
  /** the host's speed check allows this much above the nitro top speed (pads, ramps, shoves, jitter) */
  SPEED_SLACK: 1.12,
} as const;

/** the speed the HUD shows (km/h) for a speed in m/s */
export const kmh = (ms: number) => ms * PHYSICS.KMH_PER_MS;
export const msFromKmh = (v: number) => v / PHYSICS.KMH_PER_MS;

/** speed over the ground (m/s): the length of the horizontal velocity, i.e. metres covered per second */
export const groundSpeed = (v: { vx: number; vz: number }) => Math.hypot(v.vx, v.vz);

/** the highest speed (m/s) a car can reach legally: nitro top speed, plus slack for pads, ramps and shoves */
export const legalTopSpeed = (p: CarParams) => p.maxSpeed * PHYSICS.NITRO_TOP * PHYSICS.SPEED_SLACK + 6;

/** what the driver does this step */
export interface SpeedInput {
  throttle: number;
  brake: number;
  /** nitro burning (forward push) */
  nitro: boolean;
  /** how hard the nitro pulls compared with the standard one (perks), default 1 */
  pull?: number;
  /** the top speed of this step (m/s): top × rubber band × nitro × damage / shock */
  top: number;
}

/**
 * Speed along the car's heading after `dt` seconds. Every term is a rate × dt (or an exponential
 * with dt), so the result does not depend on the frame rate.
 */
export function stepSpeed(speed: number, p: CarParams, i: SpeedInput, dt: number): number {
  const top = i.top;
  if (i.throttle > 0) {
    if (speed < 0) speed += p.brake * dt;
    else if (speed < top) {
      const ratio = speed / top;
      speed += p.accel * (1 - ratio * ratio * PHYSICS.ACCEL_FALLOFF) * i.throttle * dt;
    }
  }
  if (i.brake > 0) {
    if (speed > 0.5) speed -= p.brake * i.brake * dt;
    else speed = Math.max(-p.maxSpeed * PHYSICS.REVERSE_TOP, speed - p.accel * PHYSICS.REVERSE_PULL * dt);
  }
  if (!i.throttle && !i.brake && !i.nitro) {
    const drag = (PHYSICS.DRAG_BASE + Math.abs(speed) * PHYSICS.DRAG_LINEAR) * dt;
    speed -= Math.sign(speed) * Math.min(Math.abs(speed), drag);
  }
  // nitro pulls on top of the engine (braking beats it: it must never push a car into the wall)
  if (i.nitro && i.brake <= 0) speed = Math.min(top, speed + p.accel * PHYSICS.NITRO_PULL * (i.pull ?? 1) * dt);
  if (speed > top) speed -= (speed - top) * (1 - Math.exp(-PHYSICS.OVERSPEED_RATE * dt));
  return speed;
}

/** runs `total` seconds of driving in frames of `frame` seconds, sub-stepped like the engine */
export function simulateStraight(p: CarParams, input: SpeedInput, total: number, frame: number, speed = 0): { speed: number; distance: number } {
  let distance = 0;
  let t = 0;
  while (t < total - 1e-9) {
    const dt = Math.min(frame, total - t, PHYSICS.MAX_FRAME);
    const steps = Math.ceil(dt / PHYSICS.SUBSTEP - 1e-9);
    const h = dt / steps;
    for (let k = 0; k < steps; k++) {
      speed = stepSpeed(speed, p, input, h);
      distance += speed * h;
    }
    t += dt;
  }
  return { speed, distance };
}
