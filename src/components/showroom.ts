/**
 * The turntable of the garage: one for the whole visit. Setting up 3D drawing takes the browser a
 * noticeable moment, so it happens while the player is still in the menu (`warmShowroom`), and the
 * garage only hangs the finished picture into its page. A car steps onto the turntable when all of it is
 * ready (game/cars/works.ts); until then the one before stays, and the page never waits.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { assembleCar, disposeObject } from '../game/carModel';
import { prepareCar } from '../game/cars/works';
import { compiled, firstUse, reflectionShaders, shadowShader } from '../game/shaders';
import { inPieces, type Steps } from '../game/world/steps';
import { nextFrame } from '../game/frame';
import { buildDriver, freeDrivers, loadDrivers, seatDriver, type DriverModel } from '../game/driver';
import type { CarDef, DriverLook, Quality } from '../game/types';

export interface Exhibit {
  car: CarDef;
  /** in the seat (car view) or standing on the turntable (driver view) */
  driver?: DriverLook;
  view: 'car' | 'driver';
  helmet: boolean;
  quality: Quality;
  /** driver view: 0 = from head to foot, 1 = only the head */
  zoom?: number;
}

const { lerp, degToRad, clamp } = THREE.MathUtils;
/** the camera looks from between +x and +z: a driver who faces it has turned this far */
const AT_CAMERA = Math.PI / 4;
/** a driver on the turntable is drawn this much larger, and stands on a smaller one */
const PERSON = 2.4;
const PODIUM = 0.46;

class Showroom {
  /** turning speed (rad/s) */
  spin = 0.6;
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  private readonly ring: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  private readonly holder = new THREE.Group();
  private readonly table = new THREE.Group();
  private readonly key = new THREE.DirectionalLight('#ffffff', 2.6);
  private readonly rim = new THREE.DirectionalLight('#a5b4fc', 1.4);
  private readonly sky = new THREE.HemisphereLight('#c7d2fe', '#1e1b4b', 0.8);
  private host: HTMLElement | null = null;
  private readonly sizes: ResizeObserver;
  private current: THREE.Object3D | null = null;
  private shown = '';
  private wanted = '';
  private person: DriverModel | null = null;
  private view: Exhibit['view'] = 'car';
  /** how near the camera is to a driver, and how near it should be */
  private zoom = 0;
  private zoomTo = 0;
  /** driver view: the way the driver stands, a slow swing goes on top of it */
  private facing = AT_CAMERA;
  private swing = 0;
  private raf = 0;
  private last = 0;
  private time = 0;
  private drag = false;
  private lastX = 0;
  private vel = 0;
  /** nothing is drawn before all shaders are there: the page would wait for them */
  private ready = false;
  private readonly opened: Promise<void>;
  private closed = false;

  constructor() {
    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.debug.checkShaderErrors = location.search.includes('debug');
    this.canvas = renderer.domElement;
    this.canvas.style.cssText = 'display:block;width:100%;height:100%';

    const { scene } = this;
    const key = this.key;
    key.position.set(4, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    this.rim.position.set(-5, 3, -6);
    scene.add(key, this.rim, this.sky);

    // glowing turntable
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.25, 64), new THREE.MeshStandardMaterial({ color: '#1e1b4b', metalness: 0.7, roughness: 0.3 }));
    disc.position.y = -0.13;
    disc.receiveShadow = true;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.06, 8, 96), new THREE.MeshBasicMaterial({ color: '#f472b6' }));
    this.ring.rotation.x = Math.PI / 2;
    this.table.add(disc, this.ring);
    scene.add(this.table, this.holder);
    this.sizes = new ResizeObserver(() => this.resize());
    this.opened = this.open();
  }

  /** the light of the room, and the shaders of what always stands in it */
  private async open() {
    const { renderer, scene, camera } = this;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const around = new RoomEnvironment();
    await reflectionShaders(renderer, pmrem, around);
    await inPieces(this.firstUse());
    if (this.closed) return;
    scene.environment = pmrem.fromScene(around, 0.04).texture;
    around.dispose();
    pmrem.dispose();
    await Promise.all([compiled(renderer, scene, camera), shadowShader(renderer, camera, scene)]);
  }

  /** the first questions to every finished shader, one at a time with room for the page in between (not after the room is closed) */
  private *firstUse(): Steps {
    const steps = firstUse(this.renderer);
    while (!this.closed && !steps.next().done) yield;
  }

  /** something stands on the turntable */
  get drawn() {
    return this.ready;
  }

  get lost() {
    return this.renderer.getContext().isContextLost();
  }

  /** the picture goes into this element; a new one takes it away from the one before */
  attach(host: HTMLElement) {
    if (this.host) this.detach(this.host);
    this.host = host;
    host.appendChild(this.canvas);
    this.sizes.observe(host);
    this.resize();
    host.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  detach(host: HTMLElement) {
    if (this.host !== host) return;
    cancelAnimationFrame(this.raf);
    this.sizes.disconnect();
    host.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.up);
    this.canvas.remove();
    this.host = null;
    this.drag = false;
  }

  async show(x: Exhibit): Promise<void> {
    const { car, driver, view, helmet } = x;
    this.zoomTo = x.zoom ?? 0;
    const key = (this.wanted = view === 'driver' ? JSON.stringify([driver, helmet]) : JSON.stringify([car.id, car.color, car.accent, driver]));
    if (key === this.shown) return;
    if (view === 'driver' && driver) {
      await loadDrivers([driver]);
      if (this.wanted !== key || this.shown === key) return;
      const person = buildDriver(driver);
      person.helmet(helmet ? 'head' : 'hand');
      person.stand();
      person.root.scale.setScalar(PERSON);
      await this.put(key, person.root, view, car, person);
      return;
    }
    const [shape] = await Promise.all([prepareCar(car, x.quality, false, 'showroom'), loadDrivers()]);
    // (another one was chosen in the meantime)
    if (this.wanted !== key || this.shown === key) return;
    const m = assembleCar(shape, false);
    if (driver) seatDriver(m, buildDriver(driver));
    m.root.scale.setScalar(1.15);
    await this.put(key, m.root, view, car);
  }

  /** draws once, unseen: the graphics chip gets everything it needs before the garage is opened */
  async warm(x: Exhibit) {
    await this.show(x);
    if (!this.host && this.ready) this.renderer.render(this.scene, this.camera);
  }

  private async put(key: string, what: THREE.Object3D, view: Exhibit['view'], car: CarDef, person: DriverModel | null = null) {
    await this.opened;
    if (!this.closed) await compiled(this.renderer, what, this.camera, this.scene);
    await inPieces(this.firstUse());
    if (this.wanted !== key || this.shown === key || this.closed) {
      disposeObject(what);
      return;
    }
    // (the one before goes last: the shaders that both share are kept)
    const before = this.current;
    const left = this.person;
    this.person = person;
    this.current = what;
    this.shown = key;
    // a driver who steps onto it faces the camera
    if (this.view !== view) {
      this.facing = AT_CAMERA;
      this.swing = this.time = 0;
      this.vel = 0;
      this.zoom = this.zoomTo;
    }
    this.view = view;
    this.table.scale.setScalar(view === 'driver' ? PODIUM : 1);
    this.light(view === 'driver');
    if (view === 'driver') this.pose(0);
    this.holder.add(what);
    if (before) {
      this.holder.remove(before);
      disposeObject(before);
      left?.dispose();
    }
    this.ring.material.color.set(car.glow ?? car.color);
    this.ready = true;
    this.aim();
  }

  private resize() {
    const w = this.host?.clientWidth || 1;
    const h = this.host?.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.aim();
    // (a new size empties the canvas: fill it again before the browser shows it)
    if (this.host && this.ready) this.renderer.render(this.scene, this.camera);
  }

  /** paint wants light from everywhere, a face light from one side and a bright edge on the other */
  private light(face: boolean) {
    this.key.color.set(face ? '#fff1e2' : '#ffffff');
    this.key.intensity = face ? 2.5 : 2.6;
    this.key.position.set(face ? 1.2 : 4, 8, face ? 7.5 : 5);
    this.rim.intensity = face ? 3.2 : 1.4;
    this.sky.intensity = face ? 0.25 : 0.8;
    this.scene.environmentIntensity = face ? 0.5 : 1;
  }

  /** a car is seen from a little above, a driver at eye level, all of the figure or only its head */
  private aim() {
    const { camera } = this;
    const k = THREE.MathUtils.smootherstep(this.zoom, 0, 1);
    let y = 0.7;
    let up = 0.3;
    let dist = camera.aspect < 1 ? 13.1 : 10.5;
    camera.fov = 32;
    if (this.view === 'driver') {
      y = lerp(2.3, 3.93, k);
      up = lerp(0.13, 0.02, k);
      camera.fov = lerp(25, 16, k);
      // the height and the width that have to fit into the picture
      dist = Math.max(lerp(5.35, 1.6, k), lerp(2.9, 1.5, k) / camera.aspect) / (2 * Math.tan(degToRad(camera.fov / 2)));
    }
    camera.position.set(dist * 0.7, y + dist * up, dist * 0.7);
    camera.lookAt(0, y, 0);
    camera.updateProjectionMatrix();
  }

  /** the driver stands at ease, looks at the player, sways a little from side to side and waves now and then */
  private pose(dt: number) {
    if (!this.drag) {
      this.facing += this.vel * dt;
      this.swing += dt;
    }
    const turned = (this.holder.rotation.y = this.facing + lerp(0.55, 0.38, this.zoom) * Math.sin(this.swing * 0.55));
    const away = Math.atan2(Math.sin(AT_CAMERA - turned), Math.cos(AT_CAMERA - turned));
    // (somebody who stands with the back to the camera does not look round)
    this.person?.look(clamp(away, -0.9, 0.9) * (1 - THREE.MathUtils.smoothstep(Math.abs(away), 1.2, 2)));
    const t = this.time % 9;
    this.person?.stand(this.time, Math.min(1, t * 2.2, Math.max(0, 2.6 - t) * 2.2) * (1 - this.zoom));
  }

  private readonly frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    if (this.view === 'driver') {
      this.pose(dt);
      if (this.zoom !== this.zoomTo) {
        const step = dt / 0.9;
        this.zoom += clamp(this.zoomTo - this.zoom, -step, step);
        this.aim();
      }
    } else if (!this.drag) this.holder.rotation.y += (this.spin + this.vel) * dt;
    this.vel *= Math.exp(-3 * dt);
    if (this.ready) this.renderer.render(this.scene, this.camera);
  };

  private readonly down = (e: PointerEvent) => {
    this.drag = true;
    this.lastX = e.clientX;
  };
  private readonly move = (e: PointerEvent) => {
    if (!this.drag) return;
    const dx = e.clientX - this.lastX;
    this.lastX = e.clientX;
    if (this.view === 'driver') this.facing += dx * 0.01;
    else this.holder.rotation.y += dx * 0.01;
    this.vel = dx * 0.6;
  };
  private readonly up = () => {
    this.drag = false;
  };

  dispose() {
    this.closed = true;
    if (this.host) this.detach(this.host);
    this.person?.dispose();
    disposeObject(this.scene);
    freeDrivers();
    this.scene.environment?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

let room: Showroom | null = null;

/** the showroom; opened when it is asked for the first time, or again when the graphics chip was lost */
export function showroom(): Showroom {
  if (room?.lost) {
    room.dispose();
    room = null;
  }
  return (room ??= new Showroom());
}

/** it is there already: the garage can show it at once */
export const showroomOpen = () => !!room && !room.lost;

/** opens the showroom behind the scenes and puts this car in it, unless it is `late` for that by then */
export async function warmShowroom(x: Exhibit, late: () => boolean) {
  await prepareCar(x.car, x.quality, false);
  if (late()) return;
  const room = showroom();
  // (setting up 3D drawing was a long moment already: the page draws a frame before the next one)
  await nextFrame();
  if (!late()) await room.warm(x);
}

/** phones: a race needs the memory of the graphics chip for itself */
export function closeShowroom() {
  room?.dispose();
  room = null;
}
