/**
 * Live reflections for the films. In the game the paint of the cars mirrors one picture of the sky that
 * is painted before the race: it costs nothing and looks the same wherever the car drives. For a film
 * there is time: before every frame the world around each car is drawn in all directions from the middle
 * of the car, so houses, trees, the other cars and the lamps of the street run over its paint and glass.
 *
 * Lights only the mirrors see are added, as on the set of a car commercial: a long soft panel above each
 * car, which draws the lines of the body, and the lamps of the street at night, which are brighter for
 * a mirror than the pictures of them in the world.
 */
import * as THREE from 'three';
import { setDetail, type CarModel } from '../../../src/game/carModel';
import type { Lamp } from '../../../src/game/world/lights';

/** seen by the reflections only */
const LAYER = 6;
const SIZE = 256;

export interface Shining {
  x: number;
  y: number;
  z: number;
  heading: number;
  model: CarModel;
  /** the driver sits in the model: the visor shines too */
}

interface Coat {
  car: Shining;
  cube: THREE.WebGLCubeRenderTarget;
  cam: THREE.CubeCamera;
  env: THREE.WebGLRenderTarget | null;
  mats: { m: THREE.MeshStandardMaterial; k: number }[];
  panel: THREE.Object3D;
}

export interface ShineLook {
  /** how strongly everything is mirrored */
  power: number;
  /** light of the soft panel above the cars (0 none) */
  panel: number;
}

export class Shine {
  private readonly coats: Coat[] = [];
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly things: (THREE.BufferGeometry | THREE.Material)[] = [];
  private readonly lamps: THREE.InstancedMesh | null;

  /**
   * @param hidden what the reflections do without (particles, rain, snow)
   * @param ground height of the land at a place
   */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    cars: Shining[],
    private readonly hidden: THREE.Object3D[],
    private readonly look: ShineLook,
    night: { lamps: Lamp[]; color: string; ground: (x: number, z: number) => number } | null,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const keep = <T extends THREE.BufferGeometry | THREE.Material>(x: T) => {
      this.things.push(x);
      return x;
    };
    const strip = keep(new THREE.PlaneGeometry(1, 1));
    const glow = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color('#eef4ff').multiplyScalar(look.panel), side: THREE.DoubleSide, map: softPanel(), transparent: true, depthWrite: false }));
    this.things.push(glow);
    for (const car of cars) {
      const cube = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.HalfFloatType, generateMipmaps: false });
      const cam = new THREE.CubeCamera(0.3, 1200, cube);
      cam.layers.enable(1);
      cam.layers.enable(LAYER);
      scene.add(cam);
      // the panel hangs above the car and goes with it: two strips along the car, a smaller one across
      const panel = new THREE.Group();
      for (const [x, y, w, l, tilt] of [
        [-3.4, 4.6, 1.5, 13, 0.55],
        [3.4, 4.6, 1.5, 13, -0.55],
      ]) {
        const p = new THREE.Mesh(strip, glow);
        p.rotation.set(Math.PI / 2, tilt, 0);
        p.position.set(x, y, 0);
        p.scale.set(w, l, 1);
        panel.add(p);
      }
      panel.traverse((o) => o.layers.set(LAYER));
      panel.visible = look.panel > 0;
      scene.add(panel);
      const mats: Coat['mats'] = [];
      const seen = new Set<THREE.Material>();
      car.model.root.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!m || Array.isArray(m) || seen.has(m) || !m.isMeshStandardMaterial) return;
        seen.add(m);
        mats.push({ m, k: m.envMapIntensity });
      });
      this.coats.push({ car, cube, cam, env: null, mats, panel });
    }
    if (night && night.lamps.length) {
      const box = keep(new THREE.BoxGeometry(2.6, 0.35, 1.2));
      const mat = keep(new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      const mesh = new THREE.InstancedMesh(box, mat, night.lamps.length);
      const at = new THREE.Matrix4();
      const c = new THREE.Color();
      night.lamps.forEach((l, i) => {
        at.makeTranslation(l.x, night.ground(l.x, l.z) + 8.5, l.z);
        mesh.setMatrixAt(i, at);
        mesh.setColorAt(i, c.set(l.color ?? night.color).multiplyScalar((l.color ? 5 : 16) * Math.min(1.5, l.power)));
      });
      mesh.layers.set(LAYER);
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.lamps = mesh;
    } else this.lamps = null;
  }

  /** draws the surroundings of every car again (before the pictures of a film frame) */
  update() {
    const r = this.renderer;
    const was = this.hidden.map((o) => o.visible);
    this.hidden.forEach((o) => (o.visible = false));
    const target = r.getRenderTarget();
    for (const c of this.coats) {
      const { x, y, z, heading, model } = c.car;
      for (const o of this.coats) {
        // the other cars as simple shapes; the car itself does not see itself
        setDetail(o.car.model, 1);
        o.car.model.root.visible = o !== c;
        o.panel.visible = o === c && this.look.panel > 0;
      }
      c.panel.position.set(x, y, z);
      c.panel.rotation.y = heading;
      c.panel.updateMatrixWorld(true);
      c.cam.position.set(x, y + Math.max(0.9, model.wheelRadius * 2.2), z);
      c.cam.update(r, this.scene);
      c.env = this.pmrem.fromCubemap(c.cube.texture, c.env);
      for (const { m, k } of c.mats) {
        if (!m.envMap) m.needsUpdate = true;
        m.envMap = c.env.texture;
        m.envMapIntensity = k * this.look.power;
      }
    }
    for (const o of this.coats) {
      setDetail(o.car.model, 0);
      o.car.model.root.visible = true;
      o.panel.visible = false;
    }
    this.hidden.forEach((o, i) => (o.visible = was[i]));
    r.setRenderTarget(target);
  }

  dispose() {
    for (const c of this.coats) {
      for (const { m, k } of c.mats) {
        m.envMap = null;
        m.envMapIntensity = k;
      }
      c.cube.dispose();
      c.env?.dispose();
      c.cam.removeFromParent();
      c.panel.removeFromParent();
    }
    this.lamps?.removeFromParent();
    this.lamps?.dispose();
    this.pmrem.dispose();
    for (const t of this.things) t.dispose();
  }
}

/** a panel that is bright in the middle and fades to its edges */
function softPanel() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const g = c.getContext('2d')!;
  const img = g.createImageData(64, 256);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 64; x++) {
      const u = Math.abs((x + 0.5) / 32 - 1);
      const v = Math.abs((y + 0.5) / 128 - 1);
      const k = Math.min(1, (1 - u) * 3) * Math.min(1, (1 - v) * 4);
      const i = (y * 64 + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(255 * k);
    }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}
