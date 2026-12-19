/**
 * What the coach draws on the road: arrows that bounce over a thing, gates to drive through and a field to
 * stop in. Everything is built once when the race is loaded and only moved later, so a new lesson never waits
 * for a shader.
 */
import * as THREE from 'three';
import { CAR_SCALE, type Track } from './track';

const YELLOW = '#fde047';
const GATE_W = 8;
const GATE_H = 4.6;
/** colours of a gate: still to come, driven through, missed */
const GATE: Record<string, string> = { '0': '#22d3ee', '1': '#4ade80', '-1': '#64748b' };

interface Arrow {
  root: THREE.Group;
  tip: THREE.Object3D;
  ring: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  high: number;
  /** the car it hangs over */
  car: { x: number; y: number; z: number } | null;
}

/** light that stands up from the ground and fades out */
function curtain(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  const f = g.createLinearGradient(0, 0, 0, 64);
  f.addColorStop(0, 'rgba(255,255,255,0)');
  f.addColorStop(1, 'rgba(255,255,255,.55)');
  g.fillStyle = f;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}

/** diagonal stripes of a field to stop in */
function stripes(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(253,224,71,.22)';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(253,224,71,.85)';
  g.lineWidth = 22;
  for (let x = -128; x <= 128; x += 64) {
    g.beginPath();
    g.moveTo(x, 128);
    g.lineTo(x + 128, 0);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

export class CoachMarks {
  private readonly arrows: Arrow[] = [];
  private readonly gateRoots: { root: THREE.Group; mat: THREE.MeshBasicMaterial; light: THREE.MeshBasicMaterial }[] = [];
  private readonly field: THREE.Mesh;

  constructor(
    scene: THREE.Scene,
    private readonly track: Track,
  ) {
    // ---- arrows
    const shape = new THREE.Shape();
    shape.moveTo(0, -1.1);
    shape.lineTo(1.05, 0.1);
    shape.lineTo(0.42, 0.1);
    shape.lineTo(0.42, 1.15);
    shape.lineTo(-0.42, 1.15);
    shape.lineTo(-0.42, 0.1);
    shape.lineTo(-1.05, 0.1);
    shape.closePath();
    const body = new THREE.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: true, bevelSize: 0.09, bevelThickness: 0.09, bevelSegments: 2 }).translate(0, 0, -0.15);
    const ring = new THREE.RingGeometry(1.5, 1.9, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: YELLOW, fog: false, toneMapped: false });
      const tip = new THREE.Mesh(body, mat);
      const halo = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: YELLOW, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }));
      const root = new THREE.Group();
      root.add(tip, halo);
      root.visible = false;
      scene.add(root);
      this.arrows.push({ root, tip, ring: halo, mat, high: 4, car: null });
    }

    // ---- gates: two posts, a beam and light between them
    const post = new THREE.CylinderGeometry(0.16, 0.2, GATE_H, 12).translate(0, GATE_H / 2, 0);
    const beam = new THREE.CylinderGeometry(0.13, 0.13, GATE_W, 10).rotateZ(Math.PI / 2).translate(0, GATE_H, 0);
    const sheet = new THREE.PlaneGeometry(GATE_W, GATE_H).translate(0, GATE_H / 2, 0);
    const glow = curtain();
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: GATE['0'], toneMapped: false });
      const light = new THREE.MeshBasicMaterial({ color: GATE['0'], map: glow, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false });
      const root = new THREE.Group();
      const left = new THREE.Mesh(post, mat);
      const right = new THREE.Mesh(post, mat);
      left.position.x = -GATE_W / 2;
      right.position.x = GATE_W / 2;
      root.add(left, right, new THREE.Mesh(beam, mat), new THREE.Mesh(sheet, light));
      root.visible = false;
      scene.add(root);
      this.gateRoots.push({ root, mat, light });
    }

    // ---- the field to stop in
    this.field = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ map: stripes(), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: false }),
    );
    this.field.visible = false;
    this.field.frustumCulled = false;
    scene.add(this.field);
  }

  clear() {
    for (const a of this.arrows) {
      a.root.visible = false;
      a.car = null;
    }
    for (const g of this.gateRoots) g.root.visible = false;
    this.field.visible = false;
  }

  /** an arrow over a place of the road */
  arrow(d: number, lat: number, high = 4, color = YELLOW) {
    const p = this.track.pointAt(d, lat);
    this.arrowAt(p.x, this.track.baseAt(d), p.z, high, color);
  }

  arrowAt(x: number, y: number, z: number, high = 4, color = YELLOW): Arrow | null {
    const a = this.arrows.find((k) => !k.root.visible);
    if (!a) return null;
    a.mat.color.set(color);
    (a.ring.material as THREE.MeshBasicMaterial).color.set(color);
    a.high = high;
    a.root.position.set(x, y, z);
    a.ring.visible = true;
    a.root.visible = true;
    return a;
  }

  /** an arrow that stays over a car */
  over(car: { x: number; y: number; z: number }) {
    const a = this.arrowAt(car.x, car.y, car.z, 4.4 * CAR_SCALE * 0.8, '#fb7185');
    if (!a) return;
    a.car = car;
    a.ring.visible = false;
  }

  gates(list: { d: number; lat: number; state: 0 | 1 | -1 }[]) {
    this.gateRoots.forEach((g, i) => {
      const at = list[i];
      g.root.visible = !!at;
      if (!at) return;
      const p = this.track.pointAt(at.d, at.lat);
      g.root.position.set(p.x, this.track.baseAt(at.d), p.z);
      g.root.rotation.y = p.heading;
      g.mat.color.set(GATE[String(at.state)]);
      g.light.color.set(GATE[String(at.state)]);
    });
  }

  /** a striped field across the whole road, `len` metres long, its middle at `d` */
  zone(d: number, len: number) {
    const tr = this.track;
    const n = Math.ceil(len / 2);
    const pos: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const w = tr.halfWidth - 0.4;
    for (let i = 0; i <= n; i++) {
      const at = d - len / 2 + (len * i) / n;
      for (const side of [-1, 1]) {
        const p = tr.pointAt(at, side * w);
        pos.push(p.x, tr.baseAt(at) + 0.07, p.z);
        uv.push((side * w) / 6, at / 6);
      }
      if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    }
    const g = this.field.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    this.field.visible = true;
  }

  update(t: number) {
    for (const a of this.arrows) {
      if (!a.root.visible) continue;
      if (a.car) a.root.position.set(a.car.x, a.car.y, a.car.z);
      a.tip.position.y = a.high + 1.3 + Math.abs(Math.sin(t * 3.2)) * 0.9;
      a.tip.rotation.y = t * 1.6;
      const k = (t * 0.9) % 1;
      a.ring.scale.setScalar(0.7 + k * 1.1);
      (a.ring.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.9;
      a.ring.position.y = 0.12;
    }
  }
}
