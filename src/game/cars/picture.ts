/**
 * The picture of a car for cards and lists: its 3D model with a driver in the seat, seen from the front
 * corner, on nothing (the card's own background shows around it). Works in the page and in a background
 * thread (pictureWorker.ts). The pictures of all cars in their standard paint are made once with the same
 * code and shipped with the game (scripts/art/cars.ts).
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DEFAULT_LOOK } from '../../data/cosmetics';
import { buildCar, disposeObject } from '../carModel';
import { buildDriver, loadDrivers, seatDriver } from '../driver';
import { makeCanvas } from '../textures';
import type { CarDef } from '../types';

export const PICTURE_W = 480;
export const PICTURE_H = 270;

interface Stage {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  env: THREE.Texture;
}
let stage: Stage | null = null;
let fine = 1;

function makeStage(): Stage {
  const renderer = new THREE.WebGLRenderer({ canvas: makeCanvas(PICTURE_W * fine, PICTURE_H * fine), antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(PICTURE_W * fine, PICTURE_H * fine, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = env;
  const key = new THREE.DirectionalLight('#ffffff', 2.6);
  key.position.set(4, 8, 5);
  const rim = new THREE.DirectionalLight('#a5b4fc', 1.4);
  rim.position.set(-5, 3, -6);
  scene.add(key, rim, new THREE.HemisphereLight('#c7d2fe', '#1e1b4b', 0.8));
  return { renderer, scene, camera: new THREE.PerspectiveCamera(26, PICTURE_W / PICTURE_H, 0.1, 200), env };
}

/** draws the car; the canvas is used again for the next one. `times`: so many times larger than the picture */
export async function drawCar(def: CarDef, times = 1): Promise<HTMLCanvasElement> {
  await loadDrivers();
  if (stage && times !== fine) closeStage();
  fine = times;
  stage ??= makeStage();
  const { renderer, scene, camera } = stage;
  const m = buildCar(def);
  seatDriver(m, buildDriver(DEFAULT_LOOK));
  // front three-quarter view, framed on the car's size
  m.root.rotation.y = -0.62;
  scene.add(m.root);
  const box = new THREE.Box3().setFromObject(m.body);
  const centre = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() / 2;
  const dist = (r / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 0.62;
  camera.position.set(centre.x + dist * 0.35, centre.y + dist * 0.3, centre.z + dist * 0.89);
  camera.lookAt(centre.x, centre.y - r * 0.05, centre.z);
  renderer.render(scene, camera);
  scene.remove(m.root);
  disposeObject(m.root);
  return renderer.domElement;
}

/** the picture as a file */
export async function pictureOf(def: CarDef): Promise<Blob | null> {
  const c = (await drawCar(def)) as HTMLCanvasElement | OffscreenCanvas;
  if ('convertToBlob' in c) return c.convertToBlob({ type: 'image/webp', quality: 0.86 });
  return new Promise((ok) => c.toBlob(ok, 'image/webp', 0.86));
}

/** gives the graphics context back */
export function closeStage() {
  if (!stage) return;
  stage.env.dispose();
  stage.renderer.dispose();
  stage.renderer.forceContextLoss();
  stage = null;
}
