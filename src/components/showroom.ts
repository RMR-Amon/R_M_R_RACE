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
import { atOnce } from '../game/world/steps';
import { buildDriver, seatDriver, type DriverModel } from '../game/driver';
import type { CarDef, DriverLook, Quality } from '../game/types';

export interface Exhibit {
  car: CarDef;
  /** in the seat (car view) or standing on the turntable (driver view) */
  driver?: DriverLook;
  view: 'car' | 'driver';
  helmet: boolean;
  quality: Quality;
}

class Showroom {
  /** turning speed (rad/s) */
  spin = 0.6;
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  private readonly ring: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  private readonly holder = new THREE.Group();
  private readonly look = new THREE.Vector3(0, 0.7, 0);
  private camDist = 10.5;
  private host: HTMLElement | null = null;
  private readonly sizes: ResizeObserver;
  private current: THREE.Object3D | null = null;
  private shown = '';
  private wanted = '';
  private person: DriverModel | null = null;
  private view: Exhibit['view'] = 'car';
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
    const key = new THREE.DirectionalLight('#ffffff', 2.6);
    key.position.set(4, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const rim = new THREE.DirectionalLight('#a5b4fc', 1.4);
    rim.position.set(-5, 3, -6);
    scene.add(key, rim, new THREE.HemisphereLight('#c7d2fe', '#1e1b4b', 0.8));

    // glowing turntable
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.25, 64), new THREE.MeshStandardMaterial({ color: '#1e1b4b', metalness: 0.7, roughness: 0.3 }));
    disc.position.y = -0.13;
    disc.receiveShadow = true;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(3.5, 0.06, 8, 96), new THREE.MeshBasicMaterial({ color: '#f472b6' }));
    this.ring.rotation.x = Math.PI / 2;
    scene.add(disc, this.ring, this.holder);
    this.sizes = new ResizeObserver(() => this.resize());
    this.opened = this.open();
  }

  /** the light of the room, and the shaders of what always stands in it */
  private async open() {
    const { renderer, scene, camera } = this;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const around = new RoomEnvironment();
    await reflectionShaders(renderer, pmrem, around);
    if (this.closed) return;
    atOnce(firstUse(renderer));
    scene.environment = pmrem.fromScene(around, 0.04).texture;
    around.dispose();
    pmrem.dispose();
    await Promise.all([compiled(renderer, scene, camera), shadowShader(renderer, camera, scene)]);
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
    const key = (this.wanted = view === 'driver' ? JSON.stringify([driver, helmet]) : JSON.stringify([car.id, car.color, car.accent, driver]));
    if (key === this.shown) return;
    if (view === 'driver' && driver) {
      const person = buildDriver(driver);
      person.setHelmet(helmet);
      person.stand();
      person.root.scale.setScalar(2.4);
      await this.put(key, person.root, view, car, person);
      return;
    }
    const shape = await prepareCar(car, x.quality, false, 'showroom');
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
    if (this.wanted !== key || this.shown === key || this.closed) {
      disposeObject(what);
      return;
    }
    atOnce(firstUse(this.renderer));
    // (the one before goes last: the shaders that both share are kept)
    const before = this.current;
    this.person = person;
    this.current = what;
    this.shown = key;
    this.view = view;
    this.look.set(0, view === 'driver' ? 2.2 : 0.7, 0);
    this.camDist = view === 'driver' ? 12.5 : 10.5;
    this.holder.add(what);
    if (before) {
      this.holder.remove(before);
      disposeObject(before);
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

  private aim() {
    const { camera, look } = this;
    const dist = this.camDist * (camera.aspect < 1 ? 1.25 : 1);
    camera.position.set(dist * 0.7, look.y + dist * 0.3, dist * 0.7);
    camera.lookAt(look);
    camera.updateProjectionMatrix();
  }

  private readonly frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    if (!this.drag) this.holder.rotation.y += (this.spin + this.vel) * dt;
    this.vel *= Math.exp(-3 * dt);
    // the driver waves at the camera now and then
    const { person } = this;
    if (person && this.view === 'driver') {
      person.stand();
      if (this.time % 5 < 1.6) person.wave(this.time, -1);
      person.hips.position.y += Math.sin(this.time * 2) * 0.01;
    }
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
    this.holder.rotation.y += dx * 0.01;
    this.vel = dx * 0.6;
  };
  private readonly up = () => {
    this.drag = false;
  };

  dispose() {
    this.closed = true;
    if (this.host) this.detach(this.host);
    disposeObject(this.scene);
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
  if (!late()) await showroom().warm(x);
}

/** phones: a race needs the memory of the graphics chip for itself */
export function closeShowroom() {
  room?.dispose();
  room = null;
}
