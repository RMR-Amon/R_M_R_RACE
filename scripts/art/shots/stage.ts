/**
 * A race that is not run in real time: a scene steps it up to the moment worth a picture and leaves it
 * standing there. It reaches into the private parts of the game, like the film tool (../film/take.ts).
 */
import * as THREE from 'three';
import type { Game } from '../../../src/game/engine';
import { setDetail } from '../../../src/game/carModel';
import type { AbilityId } from '../../../src/game/combat/config';
import type { Track } from '../../../src/game/track';

const STEP = 1 / 60;

interface Controls {
  throttle: number;
  brake: number;
  steer: number;
  drift: boolean;
}

/** a camera that rides with the car: metres behind and to the right of it, height, the point it looks at */
export interface Ride {
  back: number;
  side: number;
  up: number;
  look: [number, number, number];
  fov: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export class Stage {
  readonly G: any;
  readonly me: any;
  readonly cars: any[];
  readonly tr: Track;
  /** where something blew up, and when (seconds of the race) */
  readonly blasts: { x: number; y: number; z: number; t: number }[] = [];
  t = 0;
  private clock: number;
  private readonly real: (now: number) => void;
  private readonly draw: () => void;
  private readonly mirrors: () => void;
  private readonly hands = new Map<any, (r: any) => Controls>();

  constructor(game: Game) {
    const G = (this.G = game as any);
    // the race no longer runs by itself
    cancelAnimationFrame(G.raf);
    this.real = G.frame;
    G.frame = () => undefined;
    this.clock = G.last;
    this.me = G.player;
    this.cars = G.racers;
    this.tr = G.track;
    G.autopilot = true;
    // the best picture, always
    G.gov.enabled = false;
    G.gov.level.samples = Math.min(4, G.gov.best ?? 4);
    G.gov.level.scale = 1;
    G.applyLevel();
    G.carDetail = () => {
      for (const r of G.racers) {
        r.detail = 0;
        setDetail(r.model, 0);
        if (r.seated) r.driver.root.visible = true;
      }
    };
    this.draw = G.post.render.bind(G.post);
    this.mirrors = G.renderMirrors.bind(G);
    const ai = G.aiControl.bind(G);
    G.aiControl = (r: any, dt: number) => this.hands.get(r)?.(r) ?? ai(r, dt);
    const blow = G.explosion.bind(G);
    G.explosion = (x: number, y: number, z: number) => {
      this.blasts.push({ x, y, z, t: this.t });
      blow(x, y, z);
    };
  }

  /** the race goes on for one step, unseen unless `show` */
  tick(show = false, dt = STEP) {
    this.G.post.render = show ? this.draw : () => undefined;
    this.G.renderMirrors = show ? this.mirrors : () => undefined;
    this.clock += dt * 1000;
    this.t += dt;
    this.real(this.clock);
  }

  run(seconds: number) {
    for (let t = 0; t < seconds; t += STEP) this.tick();
  }

  /** the race goes on until something has happened */
  until(done: () => boolean, max = 90) {
    for (let t = 0; t < max; t += STEP) {
      this.tick();
      if (done()) return;
    }
    throw new Error('it did not happen');
  }

  /** green light, at once */
  go() {
    this.G.countdown = 1.001;
    this.tick();
    this.tick();
    this.G.message = '';
  }

  /** a car gets a place on the road and a speed */
  put(r: any, d: number, lat: number, kmh: number) {
    this.G.respawnAt(r, d, lat);
    this.push(r, kmh);
    r.ai.lane = r.ai.laneTarget = lat;
    r.ai.laneTimer = 99;
    r.invulnT = 0;
  }

  push(r: any, kmh: number) {
    r.speed = kmh / 3.6;
    r.vx = Math.sin(r.heading) * r.speed;
    r.vz = Math.cos(r.heading) * r.speed;
  }

  /** somebody else drives the car (null: the game again) */
  drive(r: any, how: ((r: any) => Controls) | null) {
    if (how) this.hands.set(r, how);
    else this.hands.delete(r);
  }

  /** metres of road from the car to a place */
  to(d: number, r = this.me) {
    const a = this.tr.ahead(r.lastD, d);
    return a > this.tr.length / 2 ? a - this.tr.length : a;
  }

  /** what stands on the road there is gone */
  clear(from: number, to: number) {
    this.tr.barriers.forEach((b, i) => {
      if (b.d < from || b.d > to) return;
      b.brokenT = 1e9;
      this.G.scenery.barriers[i].visible = false;
    });
  }

  give(r: any, ability: AbilityId) {
    const p = this.G.world.players.get(r.cid);
    const slot = this.G.world.give(p, ability);
    return (dir: 1 | -1 = 1) => this.G.world.use(r.cid, slot, dir);
  }

  /** the camera rides with a car */
  ride(v: Ride, r = this.me) {
    const at = new THREE.Vector3();
    this.G.cine = (cam: THREE.PerspectiveCamera) => {
      const s = Math.sin(r.heading);
      const c = Math.cos(r.heading);
      // the driver's right is (-c, s)
      const spot = (ahead: number, right: number, up: number, out: THREE.Vector3) => out.set(r.x + s * ahead - c * right, r.y + up, r.z + c * ahead + s * right);
      spot(-v.back, v.side, v.up, cam.position);
      cam.lookAt(spot(...v.look, at));
      this.lens(cam, v.fov);
    };
  }

  /** the camera stands beside the road: track distance, metres right of its middle, metres above it */
  stand(d: number, lat: number, up: number, look: () => [number, number, number], fov: number) {
    this.G.cine = (cam: THREE.PerspectiveCamera) => {
      const p = this.tr.pointAt(d, lat);
      cam.position.set(p.x, this.tr.samples[Math.round(this.tr.wrapD(d) / 2) % this.tr.samples.length].y + up, p.z);
      cam.lookAt(...look());
      this.lens(cam, fov);
    };
  }

  private lens(cam: THREE.PerspectiveCamera, fov: number) {
    if (cam.fov === fov) return;
    cam.fov = fov;
    cam.updateProjectionMatrix();
  }

  /** the picture that stays on the screen (the shadows and the mirrors are one picture late) */
  hold() {
    for (let i = 0; i < 3; i++) this.tick(true, 1e-4);
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */
