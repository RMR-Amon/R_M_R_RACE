/**
 * Plants and people: a few shapes, each drawn many times. Every shape has a detailed and a simple form; the
 * lists of what is drawn are written anew for every picture from what is near and inside the view.
 */
import * as THREE from 'three';
import { Brush, Mesher, type P3 } from './kit';
import { PERSON, PLANT, type Materials } from './materials';

export type Species = 'tree' | 'poplar' | 'bare' | 'pine' | 'palm' | 'cypress' | 'bush' | 'cactus' | 'tuft' | 'person';

type Draw = (b: Brush, fine: boolean) => void;

/** how bright the inside of the crown is: kept in the number that tells houses apart */
const crown = (b: Brush, x: number, y: number, z: number, r: number, h: number, fine: boolean, inner = 1) => {
  b.seed(Math.round(inner * 255)).paint('#ffffff', PLANT.leaf, 0, 1);
  const s = Math.round((x + y * 3 + z * 7) * 13);
  b.ball(x, y, z, r, h, r, fine ? 10 : 6, fine ? 7 : 4, (i) => Math.sin(i * 12.9 + s) * (fine ? 0.13 : 0.08));
};
const trunk = (b: Brush, color: string, r: number, h: number, fine: boolean) => b.seed(230).paint(color, PLANT.wood, 0, 0.6).cyl(0, -0.6, 0, r, r * 0.6, h + 0.6, fine ? 7 : 4, { top: false, cols: 0.3, rows: 0.5 });

const SHAPES: Record<Species, Draw> = {
  tree: (b, fine) => {
    trunk(b, '#6b5340', 0.34, 4.4, fine);
    if (fine) {
      for (const [x, z] of [[1.7, 0.6], [-1.4, 1.1], [0.2, -1.8]]) b.beam([0, 2.8, 0], [x, 5, z], 0.2);
      crown(b, 0, 6.9, 0, 2.7, 2.3, true);
      crown(b, 2, 5.5, 0.7, 2, 1.6, true, 0.82);
      crown(b, -1.8, 5.7, 1.2, 2, 1.7, true, 0.86);
      crown(b, 0.3, 5.3, -2.1, 2.1, 1.6, true, 0.8);
      crown(b, -0.9, 8.3, -0.6, 1.7, 1.4, true);
    } else {
      crown(b, 0, 6.6, 0, 3.4, 2.9, false);
      crown(b, 1.3, 5.2, -1.1, 2.6, 1.7, false, 0.82);
    }
  },
  poplar: (b, fine) => {
    trunk(b, '#8d867a', 0.26, 3, fine);
    crown(b, 0, 6.2, 0, 1.35, 4.2, fine);
    if (fine) crown(b, 0.3, 4.2, 0.2, 1.55, 2.4, true, 0.85);
    crown(b, 0, 9.6, 0, 0.8, 2.9, fine);
  },
  cypress: (b, fine) => {
    trunk(b, '#6b5340', 0.2, 1, fine);
    crown(b, 0, 4.4, 0, 1, 3.9, fine);
    crown(b, 0, 7.2, 0, 0.6, 2.6, fine);
  },
  bare: (b, fine) => {
    trunk(b, '#57483c', 0.32, 5, fine);
    const arms: P3[] = [[2.2, 7.4, 0.8], [-1.9, 7.8, 1.3], [0.4, 8.2, -2], [-0.6, 9.2, 0.5], [1.4, 8.8, -0.9]];
    for (const a of arms) {
      const m: P3 = [a[0] * 0.5, 5.2, a[2] * 0.5];
      b.beam([0, 3.4, 0], m, 0.2).beam(m, a, 0.13);
      if (!fine) continue;
      for (let k = 0; k < 5; k++) {
        const t = k * 1.9 + a[0];
        b.beam([(m[0] + a[0]) / 2, 5.6 + k * 0.4, (m[2] + a[2]) / 2], [a[0] + Math.cos(t) * 1.3, a[1] - 0.4 + k * 0.3, a[2] + Math.sin(t) * 1.3], 0.07);
      }
    }
  },
  pine: (b, fine) => {
    trunk(b, '#5a4333', 0.3, 3, fine);
    const n = fine ? 6 : 3;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const r = (1 - t) * 2.9 + 0.5;
      const y = 1.7 + t * 9.2;
      const h = (10.2 / n) * 1.55;
      const seg = fine ? 10 : 6;
      b.seed(Math.round(190 + t * 65)).paint('#ffffff', PLANT.leaf, 0, 0.7);
      // skirts with a zigzag hem, darker underneath
      b.m.roomV(seg * 3);
      for (let k = 0; k < seg; k++) {
        const at = (q: number, rr: number, yy: number): P3 => [Math.sin((q / seg) * Math.PI * 2 + i) * rr, yy, Math.cos((q / seg) * Math.PI * 2 + i) * rr];
        const l = at(k, r * 0.84, y + 0.34);
        const m = at(k + 0.5, r, y - 0.25);
        const q = at(k + 1, r * 0.84, y + 0.34);
        const up: P3 = [0, y + h, 0];
        b.tri3(l, m, up);
        b.tri3(m, q, up);
      }
    }
  },
  palm: (b, fine) => {
    b.seed(230).paint('#8a7358', PLANT.wood, 0, 0.5);
    const bend = (t: number): P3 => [t * t * 1.3, t * 9.6, 0];
    const n = fine ? 5 : 2;
    for (let i = 0; i < n; i++) b.beam(bend(i / n), bend((i + 1) / n), 0.5 - 0.2 * (i / n));
    const top = bend(1);
    const leaves = fine ? 13 : 8;
    for (let i = 0; i < leaves; i++) {
      const a = i * 2.4;
      const lift = 0.95 - (i / leaves) * 1.15;
      const seg = fine ? 5 : 3;
      const at = (t: number, side: number): P3 => {
        const w = Math.sin(Math.min(1, t * 1.15 + 0.1) * Math.PI) * 0.72 + 0.05;
        const out = t * 3.9;
        const c = Math.cos(a), s = Math.sin(a);
        return [top[0] + s * out + c * w * side, top[1] + lift * out * 0.75 - t * t * 2.5 - Math.abs(side) * 0.24, c * out - s * w * side];
      };
      b.seed(Math.round(255 - (i / leaves) * 90)).paint('#ffffff', PLANT.feather, 0, 1);
      for (let k = 0; k < seg; k++)
        for (const side of [-1, 1]) {
          const p = at(k / seg, 0), q = at((k + 1) / seg, 0), r = at((k + 1) / seg, side), u = at(k / seg, side);
          if (side > 0) b.quad(u, r, q, p, k / seg, 0, (k + 1) / seg, 0.4);
          else b.quad(p, q, r, u, k / seg, 0, (k + 1) / seg, 0.4);
        }
    }
  },
  bush: (b, fine) => {
    crown(b, 0, 0.7, 0, 1.2, 0.95, fine);
    if (fine) {
      crown(b, 0.9, 0.5, 0.4, 0.8, 0.7, true, 0.85);
      crown(b, -0.7, 0.5, -0.5, 0.9, 0.7, true, 0.85);
    }
  },
  cactus: (b, fine) => {
    const seg = fine ? 9 : 5;
    b.seed(245).paint('#5c8a4a', PLANT.plain, 0, 0);
    b.cyl(0, -0.3, 0, 0.42, 0.4, 4.8, seg).ball(0, 4.5, 0, 0.4, 0.45, 0.4, seg, 4);
    for (const [s, y, h] of [[1, 2.2, 1.7], [-1, 1.5, 1.4]]) {
      b.beam([0, y, 0], [s * 1.2, y + 0.2, 0], 0.5);
      b.cyl(s * 1.2, y, 0, 0.28, 0.26, h, seg).ball(s * 1.2, y + h, 0, 0.26, 0.3, 0.26, seg, 4);
    }
  },
  tuft: (b) => {
    b.seed(235).paint('#ffffff', PLANT.feather, 0, 1);
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4;
      const s = Math.sin(a), c = Math.cos(a);
      b.tri3([s * 0.2 + c * 0.1, -0.1, c * 0.2 - s * 0.1], [s * 0.2 - c * 0.1, -0.1, c * 0.2 + s * 0.1], [s * 0.65, 0.65 + (i % 3) * 0.2, c * 0.65]);
    }
  },
  person: (b, fine) => {
    const sides = [-1, 1];
    b.seed(PERSON.clothes).paint('#2c3040', PLANT.person);
    if (fine) {
      for (const s of sides) b.cyl(s * 0.1, 0.04, 0, 0.07, 0.105, 0.86, 6, { top: false });
      b.paint('#16181d', PLANT.person);
      for (const s of sides) b.box(s * 0.105, 0, 0.05, 0.11, 0.09, 0.27);
    } else b.box(0, 0, 0, 0.33, 0.88, 0.2, { top: false });
    // (the coat takes the colour of the person)
    b.paint('#ffffff', PLANT.person, 1);
    if (fine) b.ball(0, 0.95, 0, 0.185, 0.17, 0.135, 7, 3).ball(0, 1.23, -0.005, 0.225, 0.31, 0.15, 7, 5);
    else b.ball(0, 1.15, 0, 0.23, 0.42, 0.15, 5, 4);
    // arms up in the air; the shader lets some of them hang and waves the others
    const [shoulder, elbow, hand] = [PERSON.shoulder, 1.56, 1.86];
    b.paint('#ffffff', PLANT.person, 1, 1);
    for (const s of sides) {
      if (fine) b.beam([s * 0.2, shoulder, 0], [s * 0.335, elbow, 0.05], 0.095).beam([s * 0.335, elbow - 0.02, 0.05], [s * 0.3, hand, 0.1], 0.075);
      else b.beam([s * 0.21, shoulder, 0], [s * 0.33, hand, 0.08], 0.09);
    }
    b.seed(PERSON.skin);
    if (fine) {
      b.paint('#d8a47e', PLANT.person, 0, 1);
      for (const s of sides) b.ball(s * 0.297, hand + 0.05, 0.11, 0.035, 0.075, 0.045, 4, 3);
      b.paint('#d8a47e', PLANT.person).cyl(0, 1.46, 0.005, 0.06, 0.055, 0.12, 5, { top: false });
    }
    b.paint('#d8a47e', PLANT.person).ball(0, 1.665, 0.015, 0.093, 0.125, 0.11, fine ? 7 : 5, fine ? 5 : 3);
    b.seed(PERSON.hair).paint('#ffffff', PLANT.person).ball(0, 1.705, -0.018, 0.104, 0.108, 0.117, fine ? 7 : 5, fine ? 5 : 3);
  },
};

/** detailed up to this distance (m), drawn at all up to that one */
const REACH: Record<Species, [number, number]> = {
  tree: [62, 900], poplar: [62, 900], bare: [62, 700], pine: [62, 1000], palm: [75, 900], cypress: [55, 800],
  bush: [38, 260], cactus: [70, 500], tuft: [70, 70], person: [40, 150],
};
const FLOATS = 8;

interface Kind {
  pos: number[];
  look: number[];
  tint: number[];
  fine: Batch;
  plain: Batch;
}

class Batch {
  readonly geo = new THREE.InstancedBufferGeometry();
  readonly mesh: THREE.Mesh;
  private data = new Float32Array(0);
  private tint = new Uint8Array(0);
  private buf!: THREE.InstancedInterleavedBuffer;
  private tbuf!: THREE.InstancedBufferAttribute;
  n = 0;

  constructor(shape: THREE.BufferGeometry, mat: THREE.Material) {
    for (const k of ['position', 'normal', 'tint', 'info', 'uv']) this.geo.setAttribute(k, shape.getAttribute(k));
    this.geo.setIndex(shape.getIndex());
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  room(n: number) {
    this.data = new Float32Array(n * FLOATS);
    this.tint = new Uint8Array(n * 4);
    this.buf = new THREE.InstancedInterleavedBuffer(this.data, FLOATS);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('iPos', new THREE.InterleavedBufferAttribute(this.buf, 4, 0));
    this.geo.setAttribute('iLook', new THREE.InterleavedBufferAttribute(this.buf, 4, 4));
    this.tbuf = new THREE.InstancedBufferAttribute(this.tint, 4, true);
    this.tbuf.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('iTint', this.tbuf);
  }

  add(k: Kind, i: number) {
    const o = this.n * FLOATS;
    for (let j = 0; j < 4; j++) {
      this.data[o + j] = k.pos[i * 4 + j];
      this.data[o + 4 + j] = k.look[i * 4 + j];
    }
    for (let j = 0; j < 3; j++) this.tint[this.n * 4 + j] = k.tint[i * 3 + j];
    this.n++;
  }

  send() {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    this.buf.clearUpdateRanges();
    this.buf.addUpdateRange(0, this.n * FLOATS);
    this.buf.needsUpdate = true;
    this.tbuf.clearUpdateRanges();
    this.tbuf.addUpdateRange(0, this.n * 4);
    this.tbuf.needsUpdate = true;
  }
}

export class Flora {
  readonly group = new THREE.Group();
  private readonly kinds = new Map<Species, Kind>();
  private readonly planes = new THREE.Frustum();
  private readonly mat = new THREE.Matrix4();

  constructor(
    private readonly materials: Materials,
    /** 1 = as designed, less on weaker settings */
    private readonly reach: number,
  ) {}

  private kind(s: Species): Kind {
    let k = this.kinds.get(s);
    if (!k) {
      const shape = (fine: boolean) => {
        const b = new Brush().to(new Mesher(), 0, 0, 0, 0);
        SHAPES[s](b, fine);
        return b.m.geometry();
      };
      k = { pos: [], look: [], tint: [], fine: new Batch(shape(true), this.materials.plant), plain: new Batch(shape(false), this.materials.plantFar) };
      this.kinds.set(s, k);
      this.group.add(k.fine.mesh, k.plain.mesh);
    }
    return k;
  }

  add(s: Species, x: number, y: number, z: number, size: number, turn: number, random: number, rgb: [number, number, number], wide = 1) {
    const k = this.kind(s);
    k.pos.push(x, y, z, size);
    k.look.push(turn, random, wide, 0);
    k.tint.push(...rgb);
  }

  count() {
    let n = 0;
    for (const k of this.kinds.values()) n += k.pos.length / 4;
    return n;
  }

  ready() {
    for (const k of this.kinds.values()) {
      k.fine.room(k.pos.length / 4);
      k.plain.room(k.pos.length / 4);
    }
  }

  /** everything once, as simple shapes, for baking the light */
  casters(): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [s, k] of this.kinds) {
      if (s === 'person' || s === 'tuft') continue;
      k.plain.n = 0;
      for (let i = 0; i < k.pos.length / 4; i++) k.plain.add(k, i);
      k.plain.send();
      const m = new THREE.Mesh(k.plain.geo, this.materials.depthPlant);
      m.frustumCulled = false;
      out.push(m);
    }
    return out;
  }

  update(cam: THREE.PerspectiveCamera) {
    this.mat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.planes.setFromProjectionMatrix(this.mat);
    const p = this.planes.planes;
    const c = cam.position;
    for (const [s, k] of this.kinds) {
      const near = (REACH[s][0] * this.reach) ** 2;
      const far = (REACH[s][1] * this.reach) ** 2;
      k.fine.n = k.plain.n = 0;
      const { pos } = k;
      for (let i = 0; i < pos.length; i += 4) {
        const x = pos[i], z = pos[i + 2], size = pos[i + 3];
        const d = (x - c.x) ** 2 + (z - c.z) ** 2;
        if (d > far) continue;
        const r = -8 * size;
        const y = pos[i + 1] + 5 * size;
        // (left, right and behind are enough)
        if (p[0].normal.x * x + p[0].normal.y * y + p[0].normal.z * z + p[0].constant < r) continue;
        if (p[1].normal.x * x + p[1].normal.y * y + p[1].normal.z * z + p[1].constant < r) continue;
        if (p[5].normal.x * x + p[5].normal.y * y + p[5].normal.z * z + p[5].constant < r) continue;
        (d < near ? k.fine : k.plain).add(k, i / 4);
      }
      k.fine.send();
      k.plain.send();
    }
  }

  dispose() {
    for (const k of this.kinds.values()) {
      k.fine.geo.dispose();
      k.plain.geo.dispose();
    }
  }
}
