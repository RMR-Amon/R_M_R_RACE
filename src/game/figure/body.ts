/** Geometry of the figure, ready for the graphics chip: shared by all drivers, posed by their bones or baked into one pose */
import * as THREE from 'three';
import type { FigureData } from './data';
import type { Rig } from './pose';

const shared = new Map<string, THREE.BufferGeometry>();

/** a mesh of the figure as it was modelled; what hangs on bones brings them along */
export function partGeometry(d: FigureData, name: string, run: string): THREE.BufferGeometry {
  const m = d.mesh[name];
  const key = `${name}/${run in m.runs ? run : 'high'}`;
  let g = shared.get(key);
  if (g) return g;
  const whole = shared.get(`${name}/*`);
  g = new THREE.BufferGeometry();
  const p = whole?.attributes.position ?? new THREE.BufferAttribute(m.p, 3);
  g.setAttribute('position', p);
  g.setAttribute('normal', whole?.attributes.normal ?? new THREE.BufferAttribute(m.normal, 3));
  g.setAttribute('info', whole?.attributes.info ?? new THREE.BufferAttribute(m.info, 4));
  if (m.uv) g.setAttribute('uv', whole?.attributes.uv ?? new THREE.BufferAttribute(m.uv, 2));
  g.setAttribute('rest', p);
  if (m.bones) {
    g.setAttribute('skinIndex', whole?.attributes.skinIndex ?? new THREE.BufferAttribute(m.bones, 4));
    g.setAttribute('skinWeight', whole?.attributes.skinWeight ?? new THREE.BufferAttribute(m.weights!, 4, true));
  }
  const [first, count] = m.runs[run] ?? m.runs.high;
  g.setIndex(new THREE.BufferAttribute(m.index.subarray(first, first + count), 1));
  if (!whole) shared.set(`${name}/*`, g);
  shared.set(key, g);
  return g;
}

/**
 * Meshes of the figure in the pose its bones are in, as one that needs no bones any more: [mesh, run] of
 * each. (Its colours still go by the places it was modelled in.)
 */
export function baked(d: FigureData, rig: Rig, list: [name: string, run: string][]): THREE.BufferGeometry {
  // (plain loops: this runs once for every pose, before the browser has made it fast)
  const parts = list.map(([name, run]) => {
    const m = d.mesh[name];
    const [first, count] = m.runs[run] ?? m.runs.high;
    const to = new Int32Array(m.n).fill(-1);
    const use: number[] = [];
    const idx = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      const v = m.index[first + i];
      idx[i] = to[v] < 0 ? (to[v] = use.push(v) - 1) : to[v];
    }
    return { m, use, idx };
  });
  const n = parts.reduce((s, x) => s + x.use.length, 0);
  const [p, normal, rest, info] = [new Float32Array(n * 3), new Float32Array(n * 3), new Float32Array(n * 3), new Uint8Array(n * 4)];
  const index = new Uint32Array(parts.reduce((s, x) => s + x.idx.length, 0));
  let at = 0;
  let k = 0;
  for (const { m, use, idx } of parts) {
    rig.bake(m, use, p, normal, at);
    for (let i = 0; i < use.length; i++) {
      const v = use[i];
      const o = at + i;
      rest[o * 3] = m.p[v * 3];
      rest[o * 3 + 1] = m.p[v * 3 + 1];
      rest[o * 3 + 2] = m.p[v * 3 + 2];
      for (let c = 0; c < 4; c++) info[o * 4 + c] = m.info[v * 4 + c];
    }
    for (let i = 0; i < idx.length; i++) index[k++] = idx[i] + at;
    at += use.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('rest', new THREE.BufferAttribute(rest, 3));
  g.setAttribute('info', new THREE.BufferAttribute(info, 4));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

/** a mesh on the figure's bones. (three.js would look at every vertex to find out how large it is) */
export function skinned(geo: THREE.BufferGeometry, mat: THREE.Material, rig: Rig, skeleton: THREE.Skeleton): THREE.SkinnedMesh {
  const m = new THREE.SkinnedMesh(geo, mat);
  m.bind(skeleton, new THREE.Matrix4());
  m.boundingSphere = new THREE.Sphere(rig.at('spine'), 1.35);
  m.boundingBox = new THREE.Box3().setFromCenterAndSize(rig.at('spine'), new THREE.Vector3(2.2, 2.4, 2.2));
  m.castShadow = true;
  return m;
}
