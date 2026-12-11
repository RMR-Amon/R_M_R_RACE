/**
 * Cheaper geometry
 * ----------------
 * weld():   corners that agree in everything are stored once, so the graphics chip works on them once.
 *           The models are put together from loose triangles, which made it three times the work.
 * coarse(): the same shape with far fewer triangles, for the distance, the mirrors and the shadows. All
 *           corners inside one small cube of space become a single point; triangles that shrink to
 *           nothing are left out.
 */
import * as THREE from 'three';

/** steps per unit in which corners are compared */
const FINE: Record<string, number> = { position: 5000, normal: 300, color: 900, uv: 8000, surf: 200 };

export function weld(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geo.index) return geo;
  const names = Object.keys(geo.attributes);
  const n = geo.attributes.position.count;
  const attrs = names.map((k) => geo.attributes[k] as THREE.BufferAttribute);
  const width = attrs.reduce((s, a) => s + a.itemSize, 0);
  const keys = new Int32Array(n * width);
  let off = 0;
  attrs.forEach((a, k) => {
    const f = FINE[names[k]] ?? 1000;
    const src = a.array;
    for (let i = 0; i < n; i++) for (let c = 0; c < a.itemSize; c++) keys[i * width + off + c] = Math.round(src[i * a.itemSize + c] * f);
    off += a.itemSize;
  });
  let size = 1024;
  while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const first = new Int32Array(n);
  const index = new Uint32Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const o = i * width;
    let h = 17;
    for (let c = 0; c < width; c++) h = Math.imul(h ^ keys[o + c], 0x9e3779b1) ^ (h >>> 15);
    h &= size - 1;
    for (;;) {
      const at = table[h];
      if (at < 0) {
        table[h] = count;
        first[count] = i;
        index[i] = count++;
        break;
      }
      const p = first[at] * width;
      let same = true;
      for (let c = 0; c < width && same; c++) same = keys[p + c] === keys[o + c];
      if (same) {
        index[i] = at;
        break;
      }
      h = (h + 1) & (size - 1);
    }
  }
  attrs.forEach((a, k) => {
    const out = new Float32Array(count * a.itemSize);
    for (let i = 0; i < count; i++) for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.array[first[i] * a.itemSize + c];
    geo.setAttribute(names[k], new THREE.BufferAttribute(out, a.itemSize));
  });
  geo.setIndex(new THREE.BufferAttribute(count < 65536 ? new Uint16Array(index) : index, 1));
  return geo;
}

/** roughness, metalness, own light, kind (1 brake light, -1 paint): what the shared car material reads per corner */
export type Surf = [number, number, number, number];

export interface CoarsePart {
  geo: THREE.BufferGeometry;
  matrix?: THREE.Matrix4;
  /** for geometries without their own `surf` / with another colour */
  surf?: Surf;
  color?: THREE.Color;
}

/**
 * `cell`: edge of the cubes; `sink`: the surface is moved in by this much (shadow casters, so that the
 * body does not lie in its own shadow).
 */
export function coarse(parts: CoarsePart[], cell: number, sink = 0): THREE.BufferGeometry {
  const cells = new Map<number, number>();
  /** x y z count of every cube */
  const sum: number[] = [];
  const corners = new Map<number, number>();
  /** per corner: its cube, normal, colour, surface, count */
  const cube: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const srf: number[] = [];
  const num: number[] = [];
  const tris: number[] = [];
  const seen = new Set<number>();
  const p = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  const N = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const c = [0, 0, 0];
  for (const part of parts) {
    const { geo, matrix } = part;
    const P = geo.attributes.position;
    const NA = geo.attributes.normal;
    const C = part.color ? null : geo.attributes.color;
    const S = part.surf ? null : geo.attributes.surf;
    if (matrix) nm.getNormalMatrix(matrix);
    // a mirrored part (the wheels of one side): its triangles turn around
    const turn = !!matrix && matrix.determinant() < 0;
    const n = geo.index ? geo.index.count : P.count;
    for (let t = 0; t + 2 < n; t += 3) {
      for (let k = 0; k < 3; k++) {
        const i = geo.index ? geo.index.getX(t + k) : t + k;
        p.set(P.getX(i), P.getY(i), P.getZ(i));
        if (matrix) p.applyMatrix4(matrix);
        const key = Math.round(p.x / cell) + 500 + (Math.round(p.y / cell) + 500) * 1000 + (Math.round(p.z / cell) + 500) * 1e6;
        let id = cells.get(key);
        if (id === undefined) {
          cells.set(key, (id = cells.size));
          sum.push(0, 0, 0, 0);
        }
        sum[id * 4] += p.x;
        sum[id * 4 + 1] += p.y;
        sum[id * 4 + 2] += p.z;
        sum[id * 4 + 3]++;
        c[k] = id;
      }
      if (c[0] === c[1] || c[1] === c[2] || c[2] === c[0]) continue;
      const order = turn ? [0, 2, 1] : [0, 1, 2];
      // the same triangle again (several thin layers fell together): once is enough
      const [a, b, d] = order.map((k) => c[k]);
      const low = Math.min(a, b, d);
      const name = low === a ? (a * 32768 + b) * 32768 + d : low === b ? (b * 32768 + d) * 32768 + a : (d * 32768 + a) * 32768 + b;
      if (seen.has(name)) continue;
      seen.add(name);
      for (const k of order) {
        const i = geo.index ? geo.index.getX(t + k) : t + k;
        const v = N[k].set(NA.getX(i), NA.getY(i), NA.getZ(i));
        if (matrix) v.applyMatrix3(nm);
        v.normalize();
        const r = part.color ? part.color.r : C ? C.getX(i) : 1;
        const g = part.color ? part.color.g : C ? C.getY(i) : 1;
        const bl = part.color ? part.color.b : C ? C.getZ(i) : 1;
        const s = part.surf ?? (S ? [S.getX(i), S.getY(i), S.getZ(i), S.getW(i)] : [0.6, 0, 0, 0]);
        // corners of one cube stay apart when they face another way or have another colour / surface
        const ax = Math.abs(v.x);
        const ay = Math.abs(v.y);
        const az = Math.abs(v.z);
        const side = ax > ay && ax > az ? (v.x > 0 ? 0 : 1) : ay > az ? (v.y > 0 ? 2 : 3) : v.z > 0 ? 4 : 5;
        const tint = Math.round(Math.sqrt(r) * 9) + Math.round(Math.sqrt(g) * 9) * 10 + Math.round(Math.sqrt(bl) * 9) * 100;
        const kind = Math.round(s[0] * 5) + Math.round(s[1] * 3) * 6 + Math.round(Math.min(3, s[2])) * 24 + Math.round(s[3] + 1) * 96;
        const key = ((c[k] * 6 + side) * 1000 + tint) * 300 + kind;
        let id = corners.get(key);
        if (id === undefined) {
          corners.set(key, (id = corners.size));
          cube.push(c[k]);
          nrm.push(0, 0, 0);
          col.push(0, 0, 0);
          srf.push(0, 0, 0, 0);
          num.push(0);
        }
        nrm[id * 3] += v.x;
        nrm[id * 3 + 1] += v.y;
        nrm[id * 3 + 2] += v.z;
        col[id * 3] += r;
        col[id * 3 + 1] += g;
        col[id * 3 + 2] += bl;
        for (let q = 0; q < 4; q++) srf[id * 4 + q] += s[q];
        num[id]++;
        tris.push(id);
      }
    }
  }
  const n = cube.length;
  const pos = new Float32Array(n * 3);
  const on = new Float32Array(n * 3);
  const oc = new Float32Array(n * 3);
  const os = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const k = cube[i] * 4;
    const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1;
    for (let q = 0; q < 3; q++) {
      on[i * 3 + q] = nrm[i * 3 + q] / l;
      oc[i * 3 + q] = col[i * 3 + q] / num[i];
      pos[i * 3 + q] = sum[k + q] / sum[k + 3];
    }
    for (let q = 0; q < 4; q++) os[i * 4 + q] = srf[i * 4 + q] / num[i];
  }
  if (sink) {
    // every cube moves as a whole: no gaps open between the sides
    const dir = new Float32Array(cells.size * 3);
    for (let i = 0; i < n; i++) for (let q = 0; q < 3; q++) dir[cube[i] * 3 + q] += on[i * 3 + q];
    for (let i = 0; i < n; i++) {
      const d = cube[i] * 3;
      const l = Math.hypot(dir[d], dir[d + 1], dir[d + 2]);
      if (l > 0.2) for (let q = 0; q < 3; q++) pos[i * 3 + q] -= (dir[d + q] / l) * sink;
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(on, 3));
  out.setAttribute('color', new THREE.BufferAttribute(oc, 3));
  out.setAttribute('surf', new THREE.BufferAttribute(os, 4));
  out.setIndex(new THREE.BufferAttribute(n < 65536 ? new Uint16Array(tris) : new Uint32Array(tris), 1));
  out.computeBoundingSphere();
  return out;
}

/**
 * One material for every part of a car that is neither lacquered nor glass: roughness, metalness and
 * own light come with the corners (`surf`), so tyres, lamps, carbon and chrome are a single draw call.
 */
export interface SurfUniforms {
  /** extra light of the brake lights */
  brake: THREE.IUniform<number>;
  /** darkens the paint of a damaged car (the simple shapes; the full one has its own material) */
  paint: THREE.IUniform<number>;
}

export function surfMaterial(): { material: THREE.MeshStandardMaterial; uniforms: SurfUniforms } {
  const uniforms: SurfUniforms = { brake: { value: 0 }, paint: { value: 1 } };
  const material = new THREE.MeshStandardMaterial({ vertexColors: true });
  material.onBeforeCompile = (s) => {
    s.uniforms.uBrake = uniforms.brake;
    s.uniforms.uPaint = uniforms.paint;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 surf;\nvarying vec4 vSurf;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vSurf;\nuniform float uBrake;\nuniform float uPaint;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nif ( vSurf.w < -0.5 ) diffuseColor.rgb *= uPaint;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * ( vSurf.z + max( 0.0, vSurf.w ) * uBrake );');
  };
  material.customProgramCacheKey = () => 'car-surf';
  return { material, uniforms };
}

/** gives every corner of a geometry the same surface (and colour) */
export function setSurf(geo: THREE.BufferGeometry, s: Surf, color?: THREE.Color): THREE.BufferGeometry {
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set(s, i * 4);
  geo.setAttribute('surf', new THREE.BufferAttribute(a, 4));
  if (color) {
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      c[i * 3] = color.r;
      c[i * 3 + 1] = color.g;
      c[i * 3 + 2] = color.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  return geo;
}

/** turns a surface that is seen from inside into one that is seen from its front */
export function turnInside(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  for (const name of Object.keys(geo.attributes)) {
    const a = geo.attributes[name] as THREE.BufferAttribute;
    const k = a.itemSize;
    const arr = a.array;
    if (name === 'normal') for (let i = 0; i < arr.length; i++) arr[i] = -arr[i];
    // loose triangles: swap the second and the third corner
    for (let t = 0; t + 2 < a.count; t += 3)
      for (let c = 0; c < k; c++) {
        const v = arr[(t + 1) * k + c];
        arr[(t + 1) * k + c] = arr[(t + 2) * k + c];
        arr[(t + 2) * k + c] = v;
      }
  }
  return geo;
}
