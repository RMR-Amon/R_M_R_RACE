/**
 * Driver lab page: the driver from several sides and from near, for judging the figure by eye.
 * `window.driverLab({ look, act, views, cell, cols })` draws a sheet of pictures.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DEFAULT_LOOK } from '../../src/data/cosmetics';
import { buildDriver, loadDrivers, type DriverModel } from '../../src/game/driver';
import { partGeometry, skinned } from '../../src/game/figure/body';
import { clothMaterial } from '../../src/game/figure/cloth';
import { browMaterial, faceMaterial, hairMaterial, loadFace, type Cut } from '../../src/game/figure/face';
import { figure, loadFigure } from '../../src/game/figure/data';
import * as moves from '../../src/game/figure/moves';
import { HELMET, helmetGeometry, helmetMaterial, visorMaterial } from '../../src/game/figure/helmet';
import { Rig } from '../../src/game/figure/pose';
import type { DriverLook } from '../../src/game/types';

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#3a3f55');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const key = new THREE.DirectionalLight('#ffffff', 2.6);
key.position.set(2, 4.5, 3);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: 0.5, far: 12 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.004;
key.target.position.set(0, 0.95, 0);
const rim = new THREE.DirectionalLight('#a5b4fc', 1.4);
rim.position.set(-5, 3, -6);
scene.add(key, key.target, rim, new THREE.HemisphereLight('#c7d2fe', '#1e1b4b', 0.8));
const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 48), new THREE.MeshStandardMaterial({ color: '#2b2f45', roughness: 0.7 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

type View = [x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number];
const VIEWS: Record<string, View> = {
  front: [0, 1.1, 5, 0, 0.92, 0, 23],
  left: [5, 1.1, 0.4, 0, 0.92, 0, 23],
  back: [0.6, 1.2, -5, 0, 0.92, 0, 23],
  three: [2.9, 1.5, 4, 0, 0.92, 0, 23],
  chest: [0.5, 1.45, 1.8, 0, 1.28, 0, 24],
  face: [0.25, 1.7, 1.1, 0, 1.64, 0.05, 18],
  side: [1.1, 1.68, 0.3, 0, 1.64, 0.05, 18],
  hand: [1.1, 1.2, 0.9, 0.53, 1.04, 0.28, 18],
  foot: [0.9, 0.5, 0.9, 0.2, 0.06, 0.08, 18],
};

let person: THREE.Object3D | null = null;
let model: DriverModel | null = null;

/** only the figure: its parts as they come out of the file, on its bones */
function bareFigure(look: DriverLook, cut: Cut, low: boolean, helmet: boolean, on: string[]) {
  const d = figure()!;
  const rig = new Rig(d);
  const group = new THREE.Group();
  group.add(rig.root);
  const sk = rig.skeleton();
  const run = low ? 'low' : 'high';
  const cloth = clothMaterial(d, look);
  for (const k of on) group.add(skinned(partGeometry(d, k, run), cloth, rig, sk));
  group.add(skinned(partGeometry(d, 'cloth', run), cloth, rig, sk), skinned(partGeometry(d, 'face', run), faceMaterial(look), rig, sk), skinned(partGeometry(d, 'brows', run), browMaterial(look), rig, sk));
  if (helmet) {
    const g = new THREE.Group();
    g.position.set(...HELMET.at).sub(rig.at('head'));
    for (const [what, mat] of [['shell', helmetMaterial(look)], ['visor', visorMaterial(look)]] as const) {
      const m = new THREE.Mesh(helmetGeometry(what, low), mat);
      m.castShadow = true;
      g.add(m);
    }
    rig.bone('head').add(g);
  }
  if (cut !== 'buzz' && !helmet) {
    const hair = new THREE.Mesh(partGeometry(d, `hair-${cut}`, run), hairMaterial(look, cut));
    hair.position.copy(rig.at('head')).negate();
    hair.castShadow = true;
    rig.bone('head').add(hair);
  }
  group.traverse((o) => ((o as THREE.Mesh).receiveShadow = true));
  return { group, rig };
}

interface Sheet {
  look?: Partial<DriverLook>;
  low?: boolean;
  /** the whole driver of the game: a function body that gets `d` (the DriverModel), `T` (three.js) and `M` (the moves); one per view when it is a list */
  act?: string | string[];
  /** otherwise only the figure: its haircut, the helmet on its head, more of its meshes (on-belts, on-hans, on-scarf, on-chain) */
  cut?: Cut;
  helmet?: boolean;
  on?: string[];
  /** a function body: gets `rig`, `T` and `M`; one per view when it is a list */
  pose?: string | string[];
  /** plain grey, to see the shape; with its triangles */
  grey?: boolean | 'wire';
  views?: (string | View)[];
  cell?: [number, number];
  cols?: number;
}
const cam = new THREE.PerspectiveCamera(24, 1, 0.05, 50);

async function driverLab(o: Sheet) {
  await loadFigure();
  const look = { ...DEFAULT_LOOK, ...o.look };
  const cut = o.cut ?? 'short01';
  if (person) scene.remove(person);
  model?.dispose();
  model = null;
  let pose: (code: string) => unknown;
  if (o.act) {
    await loadDrivers([look], o.low);
    const d = (model = buildDriver(look, { low: o.low }));
    person = d.root;
    pose = (code) => new Function('d', 'T', 'M', code)(d, THREE, moves);
  } else {
    await loadFace(look, cut);
    const { group, rig } = bareFigure(look, cut, !!o.low, !!o.helmet, o.on ?? []);
    person = group;
    pose = (code) => new Function('rig', 'T', 'M', code)(rig, THREE, moves);
  }
  scene.add(person);
  const poses = o.act ?? o.pose;
  if (typeof poses === 'string') pose(poses);
  if (o.grey) {
    const plain = new THREE.MeshStandardMaterial({ color: '#8b8f99', roughness: 0.6, side: THREE.DoubleSide });
    const wire = new THREE.MeshBasicMaterial({ color: '#101018', wireframe: true, polygonOffset: true, polygonOffsetFactor: -1 });
    const meshes: THREE.Mesh[] = [];
    person.traverse((x) => void ((x as THREE.Mesh).isMesh && meshes.push(x as THREE.Mesh)));
    for (const m of meshes) {
      m.material = plain;
      if (o.grey !== 'wire') continue;
      const bones = (m as THREE.SkinnedMesh).skeleton as THREE.Skeleton | undefined;
      let t: THREE.Mesh;
      if (bones) {
        const s = new THREE.SkinnedMesh(m.geometry, wire);
        s.bind(bones, (m as THREE.SkinnedMesh).bindMatrix);
        t = s;
      } else t = new THREE.Mesh(m.geometry, wire);
      t.frustumCulled = false;
      m.add(t);
    }
  }
  const views = (o.views ?? ['front', 'three', 'left', 'back']).map((v) => (typeof v === 'string' ? VIEWS[v] : v));
  const [cw, ch] = o.cell ?? [420, 840];
  const cols = o.cols ?? views.length;
  const rows = Math.ceil(views.length / cols);
  renderer.setPixelRatio(1);
  renderer.setSize(cw * cols, ch * rows);
  renderer.setScissorTest(true);
  let drawn = { calls: 0, triangles: 0 };
  views.forEach((v, i) => {
    const x = (i % cols) * cw;
    const y = (rows - 1 - Math.floor(i / cols)) * ch;
    renderer.setViewport(x, y, cw, ch);
    renderer.setScissor(x, y, cw, ch);
    cam.aspect = cw / ch;
    cam.fov = v[6];
    cam.position.set(v[0], v[1], v[2]);
    cam.lookAt(v[3], v[4], v[5]);
    cam.updateProjectionMatrix();
    if (Array.isArray(poses)) pose(poses[i % poses.length]);
    renderer.render(scene, cam);
    drawn = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  });
  return { ...drawn, width: cw * cols, height: ch * rows };
}

Object.assign(window, { driverLab, driverLabReady: true });
