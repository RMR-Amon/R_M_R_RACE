/**
 * The photo studio, opened by scripts/art/photos.ts: the game's own drivers and cars in front of a
 * coloured wall, lit by soft boxes, as the photos a player can choose for the profile. Each is drawn
 * much larger than needed and shrunk, which smooths every edge.
 */
import * as THREE from 'three';
import { getCar } from '../../../src/data/cars';
import { DEFAULT_LOOK } from '../../../src/data/cosmetics';
import { PHOTO_IDS, type PhotoId } from '../../../src/data/profileLook';
import { buildCar } from '../../../src/game/carModel';
import { buildDriver, loadDrivers, seatDriver } from '../../../src/game/driver';
import { HELMET } from '../../../src/game/figure/helmet';
import type { Accessory, DriverLook } from '../../../src/game/types';

/** the photo, and how much larger it is drawn */
const SIZE = 320;
const FINE = 5;
/** pictures of accessories: see-through, so that they lie on any tile */
const ITEM = [208, 156];

interface Backdrop {
  /** colours of the wall behind: around the head, at the edges */
  near: string;
  far: string;
  /** colour of the light from behind */
  rim: string;
}

interface Portrait extends Backdrop {
  look: Partial<DriverLook>;
  /** with or without the helmet */
  helmet: boolean;
  /** turned away from the camera (degrees), tilt of the head's view */
  turn: number;
  wave?: boolean;
}

interface CarPhoto extends Backdrop {
  car: string;
  /** degrees around the car: 0 in front of it, and the camera's tilt to one side */
  around: number;
  roll: number;
  /** height of the camera (m) */
  up: number;
  /** the point it looks at: height, metres ahead of the middle of the car; metres from there to the camera */
  at: [number, number];
  away: number;
}

const DRIVERS: Record<Extract<PhotoId, `driver${number}`>, Portrait> = {
  driver1: { look: { suit: '#d7141a', suitAccent: '#f8fafc', helmet: '#d7141a', visor: '#1e3a8a' }, helmet: true, turn: 24, near: '#ffb347', far: '#7a1020', rim: '#ffd9a0' },
  driver2: { look: { suit: '#1d4ed8', suitAccent: '#facc15', helmet: '#facc15', visor: '#0b1220' }, helmet: true, turn: -28, near: '#58c7ff', far: '#0b1f5c', rim: '#bfe6ff' },
  driver3: { look: { suit: '#0f766e', suitAccent: '#cddc00', helmet: '#f8fafc', visor: '#22d3ee' }, helmet: true, turn: 14, near: '#7ef0c8', far: '#083a3a', rim: '#d7ffe9' },
  driver4: { look: { skin: '#f1c27d', hair: '#4a2f1a', suit: '#111827', suitAccent: '#f97316', accessories: ['shades'] }, helmet: false, turn: -20, near: '#ff9d5c', far: '#3b1030', rim: '#ffcf9e' },
  driver5: { look: { skin: '#8d5524', hair: '#1c1917', suit: '#f8fafc', suitAccent: '#e11d48', accessories: ['headphones'] }, helmet: false, turn: 22, near: '#ff8fc7', far: '#4a1050', rim: '#ffd0ea' },
  driver6: { look: { suit: '#facc15', suitAccent: '#111827', helmet: '#111827', visor: '#facc15', accessories: ['mohawk'] }, helmet: true, turn: -16, near: '#c9a6ff', far: '#25105c', rim: '#e6d6ff' },
};

const CARS: Record<Extract<PhotoId, `car${number}`>, CarPhoto> = {
  car1: { car: 'f2004', around: 26, roll: 9, up: 0.95, at: [0.45, 0.75], away: 4.3, near: '#ffb056', far: '#6b0f1c', rim: '#ffe0b0' },
  car2: { car: 'rb19', around: -24, roll: -9, up: 1.0, at: [0.45, 0.85], away: 4.6, near: '#6f8dff', far: '#0d1440', rim: '#c9d6ff' },
  car3: { car: 'p963', around: 24, roll: 8, up: 0.85, at: [0.45, 0.8], away: 4.6, near: '#ff8a7a', far: '#4a1018', rim: '#ffd9d0' },
  car4: { car: 'valkyrie', around: -24, roll: -8, up: 0.85, at: [0.45, 0.75], away: 4.5, near: '#8ff2b4', far: '#0a3a30', rim: '#e2ffd8' },
  car5: { car: 'gt40', around: 26, roll: 8, up: 0.85, at: [0.45, 0.6], away: 4.1, near: '#9fdcff', far: '#123a6b', rim: '#e0f4ff' },
  car6: { car: 'quattro', around: -26, roll: -8, up: 1.1, at: [0.58, 0.6], away: 4.4, near: '#ffe07a', far: '#5c3a08', rim: '#fff0c0' },
};

/** what the garage sells for the driver, worn: turned away from the camera (degrees), middle and height of the picture (m) */
const ITEMS: Record<Accessory, [turn: number, y: number, tall: number, look?: Partial<DriverLook>]> = {
  glasses: [24, 1.655, 0.27],
  shades: [-24, 1.655, 0.27],
  cap: [30, 1.682, 0.33],
  headphones: [38, 1.675, 0.31],
  mohawk: [-42, 1.7, 0.33, { hair: '#dc2626' }],
  crown: [18, 1.73, 0.33],
  scarf: [14, 1.39, 0.5, { suitAccent: '#e11d48' }],
  chain: [-12, 1.37, 0.4, { suitAccent: '#0f172a', suit: '#1e293b' }],
  cape: [152, 1.06, 1.62, { suitAccent: '#b91c1c' }],
};
const PLAIN: DriverLook = { ...DEFAULT_LOOK, hair: '#4a2f1a', suit: '#334155', suitAccent: '#cbd5e1' };
const GREY: Backdrop = { near: '#8b93b8', far: '#262a44', rim: '#dfe6ff' };

const DEG = Math.PI / 180;

/** a soft patch of colour, bright around the middle, with slanted racing stripes */
function wall(b: Backdrop) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(256, 225, 20, 256, 256, 400);
  r.addColorStop(0, b.near);
  r.addColorStop(0.42, '#' + new THREE.Color(b.near).lerp(new THREE.Color(b.far), 0.55).getHexString());
  r.addColorStop(1, b.far);
  g.fillStyle = r;
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = b.rim;
  for (const [x, w, a] of [
    [330, 86, 0.2],
    [436, 34, 0.2],
    [66, 22, 0.14],
  ]) {
    g.globalAlpha = a;
    g.beginPath();
    g.moveTo(x + 120, 0);
    g.lineTo(x + 120 + w, 0);
    g.lineTo(x - 120 + w, 512);
    g.lineTo(x - 120, 512);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** what the studio mirrors in paint and visors: a dark room with soft boxes, the wall's colour behind */
function room(b: Backdrop, front = 0) {
  const s = new THREE.Scene();
  const box = (color: THREE.ColorRepresentation, power: number, x: number, y: number, z: number, w: number, h: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0.4, 0);
    s.add(m);
  };
  s.add(new THREE.Mesh(new THREE.SphereGeometry(30, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(b.far).multiplyScalar(0.5), side: THREE.BackSide })));
  // the floor is a little lighter than the room
  box(new THREE.Color(b.near).lerp(new THREE.Color('#20222a'), 0.75), 0.6, 0, -3, 0, 30, 30);
  // a long box overhead, a tall one on each side, the coloured wall behind
  box('#ffffff', 5, 0, 7, 1.5, 9, 3.2);
  box('#fff6ea', 4.5, 7.5, 3, 4.5, 2.2, 6);
  box('#eaf2ff', 3, -7.5, 2.5, 3.5, 1.4, 6);
  box(b.near, 1.6, 0, 3, -9, 14, 7);
  // a screen beside the camera: what is polished and faces it would be black
  if (front) box('#fff8ee', front, 2.5, 2.2, 9, 7, 3);
  return s;
}

/** shrunk in two steps, then written as WebP */
async function save(name: string, from: HTMLCanvasElement, w: number, h: number) {
  const half = document.createElement('canvas');
  half.width = w * 2;
  half.height = h * 2;
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  for (const [to, src] of [
    [half, from],
    [small, half],
  ] as const) {
    const g = to.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, to.width, to.height);
  }
  const blob = await new Promise<Blob>((r) => small.toBlob((x) => r(x!), 'image/webp', 0.86));
  const res = await fetch(`/__photo/save?name=${name}.webp`, { method: 'POST', body: blob });
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return blob.size;
}

async function item(id: Accessory, renderer: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator) {
  const [turn, y, tall, more] = ITEMS[id];
  const look = { ...PLAIN, ...more, accessories: [id] };
  await loadDrivers([look]);
  const scene = new THREE.Scene();
  const env = pmrem.fromScene(room(GREY, 2.2), 0.015);
  scene.environment = env.texture;
  const key = new THREE.DirectionalLight('#fff4e6', 2.4);
  const rim = new THREE.DirectionalLight(GREY.rim, 3.2);
  key.position.set(2.4, y + 2.4, 3);
  rim.position.set(-2.6, y + 1.6, -2.6);
  const d = buildDriver(look);
  d.helmet('away');
  d.stand(0.6);
  d.root.rotation.y = turn * DEG;
  scene.add(key, rim, d.root);
  const cam = new THREE.PerspectiveCamera(16, ITEM[0] / ITEM[1], 0.1, 100);
  cam.position.set(0, y + tall * 0.12, tall / 2 / Math.tan(8 * DEG));
  cam.lookAt(0, y, 0);
  renderer.setSize(ITEM[0] * 8, ITEM[1] * 8, false);
  renderer.render(scene, cam);
  const size = await save(`acc-${id}`, renderer.domElement, ITEM[0], ITEM[1]);
  env.dispose();
  return size;
}

async function take(id: PhotoId, renderer: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator) {
  const scene = new THREE.Scene();
  const plan = id in DRIVERS ? DRIVERS[id as keyof typeof DRIVERS] : CARS[id as keyof typeof CARS];
  const studio = room(plan);
  const env = pmrem.fromScene(studio, 0.015);
  scene.environment = env.texture;
  scene.background = wall(plan);
  const key = new THREE.DirectionalLight('#fff4e6', 2.2);
  const rim = new THREE.DirectionalLight(plan.rim, 3.2);
  scene.add(key, rim);
  const cam = new THREE.PerspectiveCamera(20, 1, 0.1, 100);

  if ('look' in plan) {
    const look = { ...DEFAULT_LOOK, ...plan.look };
    await loadDrivers([look]);
    const d = buildDriver(look);
    d.helmet(plan.helmet ? 'head' : 'away');
    d.stand(0.6, plan.wave ? 1 : 0);
    d.root.rotation.y = plan.turn * DEG;
    scene.add(d.root);
    // head and shoulders
    const head = HELMET.at[1];
    const tall = 0.64;
    const dist = tall / 2 / Math.tan((cam.fov * DEG) / 2);
    cam.position.set(0, head + 0.02, dist);
    cam.lookAt(0, head - 0.06, 0);
    key.position.set(2.4, head + 2.2, 3);
    rim.position.set(-2.6, head + 1.6, -2.6);
  } else {
    await loadDrivers();
    const m = buildCar(getCar(plan.car));
    seatDriver(m, buildDriver({ ...DEFAULT_LOOK, suit: '#f8fafc', helmet: '#f8fafc' }));
    scene.add(m.root);
    const a = plan.around * DEG;
    cam.fov = 30;
    cam.updateProjectionMatrix();
    cam.position.set(Math.sin(a) * plan.away, plan.up, plan.at[1] + Math.cos(a) * plan.away);
    cam.lookAt(0, plan.at[0], plan.at[1]);
    cam.rotateZ(plan.roll * DEG);
    key.position.set(Math.sin(a + 0.7) * 6, 7, Math.cos(a + 0.7) * 6);
    rim.position.set(-Math.sin(a) * 6, 4, -Math.cos(a) * 6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 20 });
    key.shadow.bias = -0.0006;
    // the car stands on the colour of the wall: only its shadow is drawn
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.45 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
  }
  renderer.setSize(SIZE * FINE, SIZE * FINE, false);
  renderer.render(scene, cam);
  const size = await save(id, renderer.domElement, SIZE, SIZE);
  env.dispose();
  return size;
}

type ItemId = `acc-${Accessory}`;
const ITEM_IDS = Object.keys(ITEMS).map((a) => `acc-${a}` as ItemId);

declare global {
  interface Window {
    photosReady: boolean;
    photos: (ids?: (PhotoId | ItemId)[]) => Promise<Record<string, number>>;
  }
}

window.photos = async (ids = [...PHOTO_IDS, ...ITEM_IDS]) => {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const sizes: Record<string, number> = {};
  for (const id of ids) sizes[id] = await (id.startsWith('acc-') ? item(id.slice(4) as Accessory, renderer, pmrem) : take(id as PhotoId, renderer, pmrem));
  pmrem.dispose();
  renderer.dispose();
  return sizes;
};
window.photosReady = true;
