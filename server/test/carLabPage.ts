/**
 * Car lab page (served by Vite for server/test/carLab.ts): one car from six fixed angles, with a
 * standing driver beside it for scale. `window.lab(id)` draws a car.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CARS } from '../../src/data/cars';
import { DEFAULT_LOOK } from '../../src/data/cosmetics';
import { HIP_H, buildDriver } from '../../src/game/driver';
import { buildCar, disposeObject } from '../../src/game/carModel';

const W = 1230;
const H = 700;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(W, H);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#9aa3b5');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const sun = new THREE.DirectionalLight('#ffffff', 2.4);
sun.position.set(4, 8, 5);
scene.add(sun, new THREE.HemisphereLight('#dbe4ff', '#3b3b46', 0.9));
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: '#4b505c', roughness: 0.9 }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
// 0.5 m grid on the ground for reading proportions
const grid = new THREE.GridHelper(20, 40, '#6b7280', '#5b606c');
grid.position.y = 0.002;
scene.add(grid);

let car: THREE.Object3D | null = null;
const person = buildDriver(DEFAULT_LOOK);
person.stand();
scene.add(person.root);

// camera position and look-at: side, front, rear, 3/4 front, 3/4 rear low, top
const views: [number, number, number, number, number, number][] = [
  [14, 0.7, 0, 0, 0.7, 0],
  [0, 0.75, 14, 0, 0.75, 0],
  [0, 0.75, -14, 0, 0.75, 0],
  [7.5, 3.2, 8.5, 0, 0.6, 0],
  [-7, 1.1, -8.5, 0, 0.6, 0],
  [0.01, 16, 0, 0, 0, 0],
];
const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 100);

// close-ups: 3/4 front, 3/4 rear, nose, and the cockpit seen through the driver's window
const close: [number, number, number, number, number, number][] = [
  [4.3, 1.7, 5.4, 0, 0.5, 0.2],
  [-4.3, 1.6, -5.4, 0, 0.55, -0.2],
  [0.9, 0.85, 6.2, 0, 0.5, 0],
];

(window as any).lab = (id: string, hd = false) => {
  const def = CARS.find((c) => c.id === id)!;
  if (car) {
    scene.remove(car);
    disposeObject(car);
  }
  const m = buildCar(def, 'high');
  const d = buildDriver(DEFAULT_LOOK);
  d.setHelmet(true);
  d.sit();
  d.root.scale.setScalar(m.driverScale);
  d.root.position.set(m.seat.x, m.seat.y - HIP_H * m.driverScale, m.seat.z);
  m.body.add(d.root);
  car = m.root;
  scene.add(car);
  person.root.scale.setScalar(m.driverScale);
  person.root.position.set(m.width / 2 + 0.7, 0, -m.length / 2 - 0.2);
  person.root.visible = !hd;
  const list = hd ? [...close, [m.seat.x + Math.sign(m.seat.x || 1) * 1.9, m.seat.y + 1.7, m.seat.z + 1.0, m.seat.x * 0.5, m.seat.y + 0.15, m.seat.z + 0.35] as [number, number, number, number, number, number]] : views;
  const cols = hd ? 2 : 3;
  const cw = W / cols;
  const ch = H / 2;
  list.forEach((v, i) => {
    const x = (i % cols) * cw;
    const y = (1 - Math.floor(i / cols)) * ch;
    renderer.setViewport(x, y, cw, ch);
    renderer.setScissor(x, y, cw, ch);
    cam.aspect = cw / ch;
    cam.fov = hd ? (i === 3 ? 40 : 34) : 24;
    cam.position.set(v[0], v[1], v[2]);
    const top = !hd && i === 5;
    cam.up.set(0, top ? 0 : 1, top ? -1 : 0);
    cam.lookAt(v[3], v[4], v[5]);
    cam.updateProjectionMatrix();
    renderer.render(scene, cam);
  });
  return { length: m.length, width: m.width };
};
(window as any).labReady = true;
