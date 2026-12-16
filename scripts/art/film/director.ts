/**
 * The camera operator of the films: one rig per kind of shot (see edit.ts). A rig places the camera from
 * the race as it is (the cars, the road) and the time into the shot; the first picture of a shot snaps,
 * later ones may follow with a lag, like a real operator panning after a car.
 */
import * as THREE from 'three';
import { CAR_SCALE, type Track } from '../../../src/game/track';
import type { Pair, Shot } from './edit';

/** the parts of a racer the camera needs */
export interface Car {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  lastD: number;
  lat: number;
  airborne: boolean;
  model: { root: THREE.Object3D; length: number; width: number };
}

export interface Ground {
  /** height of the land (without the road) */
  height(x: number, z: number): number;
  waterY: number;
}

const DEG = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (u: number) => {
  const k = clamp(u, 0, 1);
  return k * k * (3 - 2 * k);
};
/** a value that may move during the shot: never quite at rest, softly starting and ending */
const move = (p: Pair | undefined, u: number, def: number) => (p === undefined ? def : typeof p === 'number' ? p : lerp(p[0], p[1], 0.35 * u + 0.65 * ease(u)));

export class Director {
  /** metres from the camera to what has to be sharp */
  focus = 10;
  private shot: Shot | null = null;
  private cars: Car[] = [];
  private a!: Car;
  private last = 0;
  private side: 1 | -1 = 1;
  /** where a fixed camera stands (tripod) */
  private anchor = new THREE.Vector3();
  /** what a panning camera looks at, with its lag */
  private look = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly u3 = new THREE.Vector3();
  private snap = true;

  constructor(
    private readonly track: Track,
    private readonly ground: Ground | null,
  ) {}

  /** a new shot about the car `shot.on` */
  start(shot: Shot, cars: Car[]) {
    this.shot = shot;
    this.cars = cars;
    this.a = cars[shot.on ?? 0];
    this.side = shot.side ?? 1;
    this.last = 0;
    this.snap = true;
    const tr = this.track;
    const a = this.a;
    if (shot.kind === 'tripod') {
      // the car passes the camera at `pass` of the shot
      const pace = shot.pace ?? 1;
      const d = a.lastD + Math.max(20, a.speed) * pace * shot.len * (shot.pass ?? 0.6);
      const p = tr.pointAt(d, this.side * (shot.wide ?? tr.halfWidth - 0.4));
      this.anchor.set(p.x, this.roadY(d) + move(shot.up, 0, 1.05), p.z);
    } else if (shot.kind === 'jump') {
      // over the river beside the gap, about as high as the road: the cars cross the picture in the air
      const g = tr.gap;
      const mid = g ? (g.gapStart + g.gapEnd) / 2 : a.lastD + 60;
      const p = tr.pointAt(mid + (shot.aim?.[0] ?? 4), this.side * (shot.wide ?? 26));
      const y = (g ? this.roadY(g.rampEnd) : this.roadY(mid)) + move(shot.up, 0, 2.2);
      const floor = this.ground ? Math.max(this.ground.height(p.x, p.z), this.ground.waterY) + 1 : -Infinity;
      this.anchor.set(p.x, Math.max(y, floor), p.z);
    }
  }

  /** places the camera `ts` film seconds into the shot */
  place(cam: THREE.PerspectiveCamera, ts: number) {
    const shot = this.shot;
    if (!shot) return;
    const dt = this.snap ? 0 : Math.max(0, ts - this.last);
    this.last = ts;
    const u = clamp(ts / shot.len, 0, 1);
    const tr = this.track;
    const a = this.a;
    const side = this.side;
    const pos = this.v;
    const look = this.w;
    const fov = move(shot.fov, u, 34);
    let shake = shot.shake ?? 0.4;
    let roll = 0;
    let focus = -1;

    switch (shot.kind) {
      case 'crane': {
        // a camera on the arm of a car that drives along: at an angle around the car, so far from it, so
        // high over the road. The road gives the direction, so the twitches of the steering stay out of it.
        const h = this.roadHeading(a.lastD);
        const fx = Math.sin(h);
        const fz = Math.cos(h);
        const ang = move(shot.ang, u, 30) * DEG;
        const far = shot.fill !== undefined ? this.distance(a, ang, fov, move(shot.fill, u, 0.5)) : move(shot.far, u, 10);
        const along = Math.cos(ang) * far;
        const across = Math.sin(ang) * far * side;
        // (the driver's right is -cos, sin)
        pos.set(a.x + fx * along - fz * across, 0, a.z + fz * along + fx * across);
        const pr = tr.projectMain(pos.x, pos.z);
        const edge = tr.halfWidth - 0.8;
        if (!shot.off && Math.abs(pr.lat) > edge) {
          const p = tr.pointAt(pr.d, Math.sign(pr.lat) * edge);
          pos.x = p.x;
          pos.z = p.z;
        }
        // in the air the arm follows the car, on the road it keeps its height over the road
        const base = shot.fly ? a.y : this.roadY(pr.d);
        pos.y = base + move(shot.up, u, 1.1);
        const [ahead, high] = shot.aim ?? [0, 0.75];
        this.ahead(a, h, look, ahead, high);
        if (shot.pack) look.lerp(this.middle(this.u3, high), shot.pack);
        focus = Math.max(1.5, this.ahead(a, h, this.u3, 0, high).distanceTo(pos) - (shot.near ?? 1));
        break;
      }
      case 'mount': {
        // fixed to the car: a point of the camera and a point it looks at, in metres of the car
        const m = a.model.root;
        m.updateMatrixWorld();
        const [p0, p1] = [shot.at![0], shot.at![1] ?? shot.at![0]];
        const k = 0.35 * u + 0.65 * ease(u);
        pos.set(lerp(p0[0], p1[0], k) * side, lerp(p0[1], p1[1], k), lerp(p0[2], p1[2], k));
        m.localToWorld(pos);
        const t = shot.to!;
        look.set(t[0] * side, t[1], t[2]);
        m.localToWorld(look);
        shake = shot.shake ?? 0.15;
        focus = shot.sharp ?? -1;
        break;
      }
      case 'heli': {
        // from behind and above, coming down towards the cars
        const dMid = a.lastD - this.spread() / 2;
        const back = move(shot.far, u, 24);
        const d = dMid - back;
        const p = tr.pointAt(d, side * (shot.wide ?? 8));
        pos.set(p.x, this.roadY(d) + move(shot.up, u, 16), p.z);
        const q = tr.pointAt(dMid + 8, 0);
        look.set(q.x, this.roadY(dMid + 8) + 0.5, q.z).lerp(this.middle(this.u3, 0.5), 0.8);
        shake = shot.shake ?? 0.25;
        roll = side * 0.035 * (1 - ease(u));
        break;
      }
      case 'tripod': {
        // a camera at the edge of the road: it pans after the car (aiming a little ahead of it)
        pos.copy(this.anchor);
        this.follow(this.lead(a, look, 0.1), dt, 12);
        look.copy(this.look);
        shake = shot.shake ?? 0.3;
        focus = this.carAt(a, this.u3, 0.5).distanceTo(pos);
        break;
      }
      case 'jump': {
        // low beside the gap: the cars come over the lip and fly past the camera
        pos.copy(this.anchor);
        this.follow(this.lead(a, look, 0.1), dt, 8);
        look.copy(this.look);
        shake = shot.shake ?? 0.25;
        focus = this.carAt(a, this.u3, 0.5).distanceTo(pos);
        break;
      }
    }

    // a hand-held camera breathes a little
    if (shake > 0) {
      const t = ts + this.shotSeed();
      pos.x += (Math.sin(t * 1.9) * 0.6 + Math.sin(t * 4.3 + 1.1) * 0.3 + Math.sin(t * 11.7 + 2.3) * 0.1) * 0.03 * shake;
      pos.y += (Math.sin(t * 2.3 + 0.7) * 0.6 + Math.sin(t * 5.1 + 2.9) * 0.3 + Math.sin(t * 13.1) * 0.1) * 0.03 * shake;
      look.x += Math.sin(t * 1.3 + 0.4) * 0.05 * shake;
      look.y += Math.sin(t * 1.7 + 1.9) * 0.04 * shake;
    }
    this.keepAbove(pos);
    this.focus = focus > 0 ? focus : pos.distanceTo(look);
    cam.position.copy(pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(look);
    const tilt = roll + (shot.roll ? move(shot.roll, u, 0) * DEG : 0);
    if (tilt) cam.rotateZ(tilt);
    if (shake > 0) cam.rotateZ(Math.sin(ts * 1.1 + this.shotSeed()) * 0.004 * shake);
    if (Math.abs(cam.fov - fov) > 1e-4) cam.fov = fov;
    cam.updateProjectionMatrix();
    this.snap = false;
  }

  /** how far away a car is as wide as this part of the picture, seen from `ang` around it */
  private distance(c: Car, ang: number, fov: number, part: number) {
    const L = c.model.length * CAR_SCALE;
    const W = c.model.width * CAR_SCALE;
    const [s, k] = [Math.abs(Math.sin(ang)), Math.abs(Math.cos(ang))];
    // its near end is nearer than its middle
    return (L * s + W * k) / (part * 2 * Math.tan((fov * DEG) / 2) * (16 / 9)) + 0.3 * (L * k + W * s);
  }

  /** the direction of the road, without the small steps between its samples */
  private roadHeading(d: number) {
    let x = 0;
    let z = 0;
    for (let k = -12; k <= 12; k += 4) {
      const h = this.track.pointAt(d + k, 0).heading;
      x += Math.sin(h);
      z += Math.cos(h);
    }
    return Math.atan2(x, z);
  }

  /** from the first car to the last one along the road (m) */
  private spread() {
    const L = this.track.length;
    let most = 0;
    for (const c of this.cars) {
      const d = this.track.wrapD(this.a.lastD - c.lastD);
      if (d < L / 2) most = Math.max(most, d);
    }
    return most;
  }

  /** the height of the road (with the ramp of the jump) */
  private roadY(d: number) {
    return this.track.heightAt(this.track.wrapD(d));
  }

  /** a point `up` metres above the middle of a car */
  private carAt(c: Car, out: THREE.Vector3, up: number) {
    return out.set(c.x, c.y + up, c.z);
  }

  private ahead(c: Car, h: number, out: THREE.Vector3, ahead: number, up: number) {
    return out.set(c.x + Math.sin(h) * ahead, c.y + up, c.z + Math.cos(h) * ahead);
  }

  /** where a car will be in `s` seconds (a panning operator aims ahead of it) */
  private lead(c: Car, out: THREE.Vector3, s: number) {
    const v = c.speed * s * (this.shot?.pace ?? 1);
    return out.set(c.x + Math.sin(c.heading) * v, c.y + 0.6, c.z + Math.cos(c.heading) * v);
  }

  /** the middle of all cars */
  private middle(out: THREE.Vector3, up: number) {
    out.set(0, 0, 0);
    for (const c of this.cars) out.add(this.look0.set(c.x, c.y + up, c.z));
    return out.divideScalar(this.cars.length);
  }
  private readonly look0 = new THREE.Vector3();

  /** a panning camera turns towards `target` with a lag (`rate` per second); the first picture snaps */
  private follow(target: THREE.Vector3, dt: number, rate: number) {
    if (this.snap) this.look.copy(target);
    else this.look.lerp(target, 1 - Math.exp(-rate * dt));
  }

  /** a camera never goes under the land beside the road */
  private keepAbove(p: THREE.Vector3) {
    if (!this.ground) return;
    const shot = this.shot!;
    if (shot.kind === 'mount' || shot.kind === 'jump' || shot.fly) return;
    const pr = this.track.projectMain(p.x, p.z);
    // on the road the road holds it; beside it the land does
    if (Math.abs(pr.lat) < this.track.halfWidth + 1) return;
    const g = this.ground.height(p.x, p.z) + 0.5;
    if (p.y < g) p.y = g;
  }

  private shotSeed() {
    const s = this.shot!;
    return s.len * 7.31 + s.kind.length * 3.7;
  }
}
