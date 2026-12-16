/** The moments of the game on the information page (src/components/infoShots.ts). */
import type { RaceConfig } from '../../../src/game/types';
import type { Stage } from './stage';

export interface Scene {
  race: Pick<RaceConfig, 'mapId' | 'mode' | 'carId'> & Partial<RaceConfig>;
  /** the cars of the opponents; otherwise the game picks them */
  cars?: string[];
  /** another number: another race (who drives where is drawn by lot) */
  seed?: number;
  /** with everything the player sees on the screen, not the track alone */
  hud?: boolean;
  direct(s: Stage): void;
}

const laps = (n: number) => ({ kind: 'race', laps: n }) as const;

/** how far ahead of the player and how far to the side something is */
const seen = (s: Stage, x: number, z: number) => {
  const dx = x - s.me.x;
  const dz = z - s.me.z;
  const sin = Math.sin(s.me.heading);
  const cos = Math.cos(s.me.heading);
  return { ahead: dx * sin + dz * cos, aside: Math.abs(dx * cos - dz * sin) };
};

/** the player hits a car in front with a rocket: the picture is of the moment it blows up */
function rocket(s: Stage) {
  const me = s.G.world.players.get(s.me.cid);
  for (let i = 0; i < 12; i++) {
    s.until(() =>
      s.cars.some((r) => {
        const at = seen(s, r.x, r.z);
        return r !== s.me && at.ahead > 18 && at.ahead < 34 && at.aside < 4;
      }),
    );
    me.hp = 84;
    s.give(s.me, 'shunt')();
    const from = s.t;
    const hit = () =>
      s.blasts.some((b) => {
        const at = seen(s, b.x, b.z);
        return b.t > from && s.t - b.t > 0.1 && at.ahead > 10 && at.ahead < 40 && at.aside < at.ahead * 0.35;
      });
    s.until(() => hit() || s.t - from > 3);
    if (hit() && me.hp > 60) return;
    s.run(3);
  }
  throw new Error('no rocket hit');
}

export const SCENES: Record<string, Scene> = {
  race: {
    race: { mapId: 'alpine', season: 'summer', mode: laps(3), carId: 'fxxk', opponents: 9, items: false },
    cars: ['p963', 'valkyrie', 'f499p', 'essenza', 'gr010', 'clkgtr', 'p919', 'amgone', 'sennagtr'],
    seed: 16,
    hud: true,
    direct(s) {
      s.clear(0, 1e9);
      s.go();
      s.run(6);
      // the field is close together when the player looks along a straight road
      const ahead = () => s.cars.filter((r) => r !== s.me && s.to(r.lastD) > 8 && s.to(r.lastD) < 60).length;
      s.until(() => ahead() >= 4 && Math.abs(s.tr.samples[s.me.trackIndex].curv) < 0.002);
    },
  },
  combat: {
    race: { mapId: 'dubai', season: 'summer', mode: { kind: 'combat', laps: 3 }, carId: 'valkyrie', opponents: 7, items: true },
    seed: 2,
    hud: true,
    direct(s) {
      s.go();
      s.run(7);
      rocket(s);
    },
  },
  battle: {
    race: { mapId: 'arena', theme: 'tashkent', season: 'summer', mode: { kind: 'battle', duration: 180 }, carId: 'p963', opponents: 9, items: true },
    hud: true,
    direct(s) {
      s.go();
      s.run(6);
      rocket(s);
    },
  },
  boost: {
    race: { mapId: 'tokyo', season: 'summer', mode: laps(3), carId: 'f2004', opponents: 1, items: false },
    direct(s) {
      const pad = s.tr.boosts.find((b) => Math.round(b.d) === 2706)!;
      s.clear(0, 1e9);
      s.go();
      s.put(s.cars.find((r) => r !== s.me), pad.d - 400, 0, 0);
      s.put(s.me, pad.d - 13, pad.lat + 0.6, 190);
      s.drive(s.me, () => ({ throttle: 1, brake: 0, steer: 0, drift: false }));
      s.ride({ back: 8, side: 2.6, up: 3.4, look: [7, 0.2, 0], fov: 52 });
      s.until(() => s.to(pad.d) < -1.5);
    },
  },
  jump: {
    race: { mapId: 'coast', season: 'summer', mode: laps(3), carId: 'p963', opponents: 1, items: false },
    cars: ['f499p'],
    direct(s) {
      const g = s.tr.gap!;
      s.clear(0, 1e9);
      s.go();
      s.put(s.me, g.rampStart - 12, 2, 165);
      s.put(s.cars.find((r) => r !== s.me), g.rampStart - 120, 5, 100);
      s.drive(s.me, () => ({ throttle: 1, brake: 0, steer: 0, drift: false }));
      s.stand(g.gapStart + 10, 32, 0.2, () => [s.me.x, s.me.y - 1.2, s.me.z], 26);
      s.until(() => s.to(g.gapStart + 11) < 0);
    },
  },
  cut: {
    race: { mapId: 'forest', season: 'summer', mode: laps(3), carId: 'vantage', opponents: 1, items: false },
    direct(s) {
      const sc = s.tr.shortcuts[0];
      s.clear(0, 1e9);
      s.go();
      s.put(s.cars.find((r) => r !== s.me), sc.dOut + 900, 0, 0);
      s.put(s.me, sc.dOut - 70, 4, 170);
      s.me.ai.scSeen = 0;
      s.me.ai.scTake = 0;
      s.ride({ back: 9.5, side: 2.6, up: 3.6, look: [8, -0.5, 0.8], fov: 56 });
      s.until(() => sc.gate.brokenT > 0, 12);
      s.run(0.1);
    },
  },
  tunnel: {
    race: { mapId: 'alpine', season: 'winter', mode: laps(3), carId: 'p919', opponents: 1, items: false },
    cars: ['gt1'],
    direct(s) {
      const t = s.tr.tunnels[0];
      s.clear(0, 1e9);
      s.go();
      s.put(s.cars.find((r) => r !== s.me), t.d1 - 92, 4, 180);
      s.put(s.me, t.d1 - 120, -3, 190);
      s.ride({ back: 8.4, side: -2.2, up: 1.9, look: [12, 0.6, 0.9], fov: 58 });
      s.until(() => s.to(t.d1) < 46);
    },
  },
  wall: {
    race: { mapId: 'nature', season: 'summer', mode: { kind: 'combat', laps: 3 }, carId: 'r8lms', opponents: 1, items: true },
    direct(s) {
      const b = s.tr.barriers.find((x) => Math.round(x.d) === 1733 && x.lat > -5)!;
      s.go();
      s.put(s.cars.find((r) => r !== s.me), b.d + 700, 0, 0);
      s.put(s.me, b.d - 40, b.lat, 170);
      s.drive(s.me, () => ({ throttle: 1, brake: 0, steer: 0, drift: false }));
      s.give(s.me, 'shield')();
      s.ride({ back: -9, side: 5.4, up: 2.2, look: [1.5, -0.4, 0.7], fov: 48 });
      s.until(() => b.brokenT > 0, 8);
      s.run(0.14);
    },
  },
  drift: {
    race: { mapId: 'tokyo', season: 'summer', mode: laps(3), carId: 'gtrgt3', paint: { color: '#d7141a', accent: '#f8fafc' }, opponents: 1, items: false },
    direct(s) {
      s.clear(0, 1e9);
      s.go();
      s.put(s.cars.find((r) => r !== s.me), 2600, 0, 0);
      s.put(s.me, 1262, -7, 175);
      s.drive(s.me, () => ({ throttle: 1, brake: 0, steer: s.to(1288) > 0 ? 0 : 1, drift: s.to(1288) <= 0 }));
      s.ride({ back: -9, side: 3.4, up: 3.6, look: [-3, -0.8, 0.2], fov: 50 });
      s.until(() => s.to(1288) <= 0, 8);
      s.run(1);
    },
  },
  phone: {
    race: { mapId: 'nature', season: 'summer', mode: laps(3), carId: 'gt40', opponents: 7, items: true },
    seed: 2,
    hud: true,
    direct(s) {
      s.clear(0, 1e9);
      s.go();
      s.run(6);
      const ahead = () => s.cars.filter((r) => r !== s.me && s.to(r.lastD) > 8 && s.to(r.lastD) < 45).length;
      s.until(() => ahead() >= 2 && Math.abs(s.tr.samples[s.me.trackIndex].curv) < 0.003);
    },
  },
};
