/**
 * The camera operator of the films: one rig per kind of shot (see edit.ts). A rig places the camera from
 * the race as it is (the two cars, the road) and the time into the shot; the first picture of a shot
 * snaps, later ones may follow with a lag, like a real operator panning after a car.
 */
import * as THREE from 'three';
import type { Track } from '../../../src/game/track';
import type { Shot } from './edit';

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

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (u: number) => {
  const k = clamp(u, 0, 1);
  return k * k * (3 - 2 * k);
};

export class Director {
  private shot: Shot | null = null;
  private a!: Car;
  private b!: Car;
  private last = 0;
  private side: 1 | -1 = 1;
  /** where a fixed camera stands (roadside, jump) */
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

  /** a new shot: `a` is the car the shot is about, `b` the other one */
  start(shot: Shot, first: Car, second: Car) {
    this.shot = shot;
    this.a = shot.on === 'b' ? second : first;
    this.b = shot.on === 'b' ? first : second;
    this.side = shot.side ?? 1;
    this.last = 0;
    this.snap = true;
    const tr = this.track;
    const a = this.a;
    if (shot.kind === 'roadside') {
      // the car passes the camera at about 60% of the shot
      const pace = shot.pace ?? 1;
      const d = a.lastD + Math.max(20, a.speed) * pace * shot.len * 0.6;
      const p = tr.pointAt(d, this.side * (tr.halfWidth - 0.4));
      this.anchor.set(p.x, this.roadY(d) + 1.05, p.z);
    } else if (shot.kind === 'jump') {
      // over the river beside the gap, about as high as the road: the cars cross the picture in the air
      const g = tr.gap;
      const mid = g ? (g.gapStart + g.gapEnd) / 2 : a.lastD + 60;
      // above the lip of the ramp: its side wall would hide the cars coming up to it
      const p = tr.pointAt(mid + 4, this.side * 26);
      const y = (g ? this.roadY(g.rampEnd) : this.roadY(mid)) + 2.2;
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
    const b = this.b;
    const side = this.side;
    const pos = this.v;
    const look = this.w;
    let fov = shot.fov ?? 40;
    let shake = 0;
    let roll = 0;

    switch (shot.kind) {
      case 'front': {
        // a camera car in front, low over the road: the car closes in on it
        const lead = lerp(17, 6.8, ease(u));
        const d = a.lastD + lead;
        const lat = clamp(a.lat + side * 1.2, -tr.halfWidth + 1.2, tr.halfWidth - 1.2);
        const p = tr.pointAt(d, lat);
        pos.set(p.x, this.roadY(d) + 0.62, p.z);
        this.carAt(a, look, 0.55).lerp(this.carAt(b, this.u3, 0.55), 0.2);
        fov = shot.fov ?? 30;
        shake = 0.6;
        break;
      }
      case 'side': {
        // alongside at the edge of the road with a long lens: the car slowly draws past the camera (never
        // nearer than 7 m: a car on that side of the road pushes the camera off it)
        const d = a.lastD + lerp(4.5, -4.5, ease(u));
        const lat = side * Math.max(tr.halfWidth - 0.7, side * a.lat + 7);
        const p = tr.pointAt(d, lat);
        pos.set(p.x, this.roadY(d) + 0.95, p.z);
        this.carAt(a, look, 0.45);
        fov = shot.fov ?? 24;
        shake = 0.35;
        break;
      }
      case 'chase': {
        // low behind the second car, the first one ahead of it
        const c = b;
        const fx = Math.sin(c.heading);
        const fz = Math.cos(c.heading);
        const back = lerp(9, 7.2, ease(u));
        const y = lerp(this.roadY(c.lastD), c.y, 0.6);
        pos.set(c.x - fx * back - fz * side * 1.8, y + 1.9, c.z - fz * back + fx * side * 1.8);
        this.carAt(c, look, 0.6).lerp(this.carAt(a, this.u3, 0.6), 0.62);
        fov = shot.fov ?? 42;
        shake = 0.5;
        break;
      }
      case 'heli': {
        // from behind and above, coming down towards the cars
        const dA = a.lastD;
        const dMid = dA - this.behind(b, a) / 2;
        const back = lerp(30, 19, ease(u));
        const h = lerp(21, 13.5, ease(u));
        const d = dMid - back;
        const p = tr.pointAt(d, side * (shot.wide ?? 8));
        pos.set(p.x, this.roadY(d) + h, p.z);
        const q = tr.pointAt(dMid + 12, 0);
        look.set(q.x, this.roadY(dMid + 12) + 0.5, q.z).lerp(this.mid(this.u3), 0.75);
        fov = shot.fov ?? 38;
        shake = 0.25;
        roll = side * 0.035 * (1 - ease(u));
        break;
      }
      case 'roadside': {
        // a camera on a tripod at the edge of the road: it pans after the car (aiming a little ahead of it)
        pos.copy(this.anchor);
        this.follow(this.lead(a, this.u3, 0.12).lerp(this.lead(b, look, 0.12), 0.2), dt, 11);
        look.copy(this.look);
        fov = shot.fov ?? 32;
        shake = 0.3;
        break;
      }
      case 'wheel': {
        // fixed to the car next to the front wheel, looking back along its side
        const m = a.model;
        const hw = m.width / 2;
        const hl = m.length / 2;
        m.root.updateMatrixWorld();
        pos.set(-side * (hw + 0.5), 0.36, hl * 0.6);
        m.root.localToWorld(pos);
        look.set(-side * hw * 0.55, 0.42, -hl * 1.1);
        m.root.localToWorld(look);
        fov = shot.fov ?? 58;
        shake = 0.18;
        break;
      }
      case 'bumper': {
        // under the front bumper, looking ahead
        const m = a.model;
        const hl = m.length / 2;
        m.root.updateMatrixWorld();
        pos.set(0, 0.3, hl + 0.12);
        m.root.localToWorld(pos);
        look.set(0, 0.25, hl + 30);
        m.root.localToWorld(look);
        fov = shot.fov ?? 72;
        shake = 0.2;
        break;
      }
      case 'jump': {
        // low beside the gap: the cars come over the lip and fly above the camera
        pos.copy(this.anchor);
        this.follow(this.lead(a, this.u3, 0.1).lerp(this.lead(b, look, 0.1), 0.3), dt, 8);
        look.copy(this.look);
        fov = shot.fov ?? 38;
        shake = 0.25;
        break;
      }
      case 'orbit': {
        // around the car as it drives
        const c = a;
        const r = 6.8;
        const ang = c.heading + side * (0.75 + 1.3 * ease(u));
        pos.set(c.x + Math.sin(ang) * r, lerp(this.roadY(c.lastD), c.y, 0.7) + 1.25, c.z + Math.cos(ang) * r);
        this.carAt(c, look, 0.5);
        fov = shot.fov ?? 44;
        shake = 0.3;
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
    cam.position.copy(pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(look);
    if (roll) cam.rotateZ(roll);
    if (shake > 0) cam.rotateZ(Math.sin(ts * 1.1 + this.shotSeed()) * 0.004 * shake);
    if (Math.abs(cam.fov - fov) > 1e-3) cam.fov = fov;
    cam.updateProjectionMatrix();
    this.snap = false;
  }

  /** how far `b` is behind `a` along the road (negative: ahead of it) */
  private behind(b: Car, a: Car) {
    const L = this.track.length;
    const d = this.track.wrapD(a.lastD - b.lastD);
    return d > L / 2 ? d - L : d;
  }

  /** the height of the road (with the ramp of the jump) */
  private roadY(d: number) {
    return this.track.heightAt(this.track.wrapD(d));
  }

  /** a point `up` metres above the middle of a car */
  private carAt(c: Car, out: THREE.Vector3, up: number) {
    return out.set(c.x, c.y + up, c.z);
  }

  /** where a car will be in `s` seconds (a panning operator aims ahead of it) */
  private lead(c: Car, out: THREE.Vector3, s: number) {
    const v = c.speed * s * (this.shot?.pace ?? 1);
    return out.set(c.x + Math.sin(c.heading) * v, c.y + 0.5, c.z + Math.cos(c.heading) * v);
  }

  private mid(out: THREE.Vector3) {
    return out.set((this.a.x + this.b.x) / 2, (this.a.y + this.b.y) / 2 + 0.5, (this.a.z + this.b.z) / 2);
  }

  /** a panning camera turns towards `target` with a lag (`rate` per second); the first picture snaps */
  private follow(target: THREE.Vector3, dt: number, rate: number) {
    if (this.snap) this.look.copy(target);
    else this.look.lerp(target, 1 - Math.exp(-rate * dt));
  }

  /** a camera never goes under the land beside the road */
  private keepAbove(p: THREE.Vector3) {
    if (!this.ground) return;
    const shot = this.shot!;
    if (shot.kind === 'wheel' || shot.kind === 'bumper' || shot.kind === 'jump') return;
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
