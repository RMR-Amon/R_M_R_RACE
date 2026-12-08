/**
 * Pictures of the cars for the garage cards: every car's own 3D model (in the player's paint, a
 * driver in the seat) rendered once into an image. One small hidden renderer draws them one per
 * frame, so opening the garage never stalls, and the pictures are kept for the whole session.
 */
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DEFAULT_LOOK } from '../data/cosmetics';
import { buildCar, disposeObject } from '../game/carModel';
import { HIP_H, buildDriver } from '../game/driver';
import type { CarDef } from '../game/types';

const W = 400;
const H = 224;
const cache = new Map<string, string>();
const queue = new Map<string, { def: CarDef; subs: Set<(url: string) => void> }>();
let stage: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; env: THREE.Texture } | null = null;
let busy = false;
let idle = 0;

const keyOf = (d: CarDef) => `${d.id}|${d.color}|${d.accent}`;

function makeStage() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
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
  return { renderer, scene, camera: new THREE.PerspectiveCamera(26, W / H, 0.1, 200), env };
}

function draw(def: CarDef): string {
  stage ??= makeStage();
  const { renderer, scene, camera } = stage;
  const m = buildCar(def);
  const d = buildDriver(DEFAULT_LOOK);
  d.setHelmet(true);
  d.sit();
  d.root.scale.setScalar(m.driverScale);
  d.root.position.set(m.seat.x, m.seat.y - HIP_H * m.driverScale, m.seat.z);
  m.body.add(d.root);
  // front three-quarter view, framed on the car's size
  m.root.rotation.y = -0.62;
  scene.add(m.root);
  const box = new THREE.Box3().setFromObject(m.body);
  const centre = box.getCenter(new THREE.Vector3());
  const r = box.getSize(new THREE.Vector3()).length() / 2;
  const dist = r / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.62;
  camera.position.set(centre.x + dist * 0.35, centre.y + dist * 0.3, centre.z + dist * 0.89);
  camera.lookAt(centre.x, centre.y - r * 0.05, centre.z);
  renderer.render(scene, camera);
  let url = '';
  try {
    url = renderer.domElement.toDataURL('image/webp', 0.85);
  } catch {
    /* no picture: the card keeps its colour plate */
  }
  scene.remove(m.root);
  disposeObject(m.root);
  return url;
}

function pump() {
  if (busy) return;
  const next = queue.entries().next();
  if (next.done) {
    // nothing left to draw: give the graphics context back after a while
    clearTimeout(idle);
    idle = window.setTimeout(() => {
      if (!stage || queue.size) return;
      stage.env.dispose();
      stage.renderer.dispose();
      stage.renderer.forceContextLoss();
      stage = null;
    }, 4000);
    return;
  }
  busy = true;
  requestAnimationFrame(() => {
    const [key, job] = next.value;
    queue.delete(key);
    let url = '';
    try {
      url = draw(job.def);
    } catch {
      /* a failed picture must not break the garage */
    }
    cache.set(key, url);
    job.subs.forEach((f) => f(url));
    busy = false;
    pump();
  });
}

/** the picture of this car (with its paint job), or null while it is still being drawn */
export function useCarThumb(def: CarDef): string | null {
  const key = keyOf(def);
  const [url, setUrl] = useState<string | null>(() => cache.get(key) ?? null);
  useEffect(() => {
    const done = cache.get(key);
    if (done !== undefined) {
      setUrl(done);
      return;
    }
    setUrl(null);
    let job = queue.get(key);
    if (!job) {
      job = { def, subs: new Set() };
      queue.set(key, job);
    }
    const sub = (u: string) => setUrl(u);
    job.subs.add(sub);
    pump();
    return () => {
      job!.subs.delete(sub);
    };
  }, [key]);
  return url;
}
