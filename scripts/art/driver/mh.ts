/**
 * Readers for the files of MakeHuman, the source of the driver's figure: the body, what changes its shape,
 * the clothes that are fitted to it, the skeleton. Numbers are decimetres, as in the files.
 */
import fs from 'node:fs';
import path from 'node:path';

const rows = (file: string) => fs.readFileSync(file, 'utf8').split('\n');
const cells = (row: string) => row.trim().split(/\s+/);

export interface Obj {
  v: Float32Array;
  vt: Float32Array;
  /** polygons: corners as [vertex, uv], and the group they are in */
  faces: { group: string; c: [number, number][] }[];
}

export function readObj(file: string): Obj {
  const v: number[] = [];
  const vt: number[] = [];
  const faces: Obj['faces'] = [];
  let group = '';
  for (const row of rows(file)) {
    const [k, ...a] = cells(row);
    if (k === 'v') v.push(+a[0], +a[1], +a[2]);
    else if (k === 'vt') vt.push(+a[0], +a[1]);
    else if (k === 'g') group = a.join(' ');
    else if (k === 'f')
      faces.push({
        group,
        c: a.map((x) => {
          const [p, t] = x.split('/');
          return [+p - 1, t ? +t - 1 : -1];
        }),
      });
  }
  return { v: new Float32Array(v), vt: new Float32Array(vt), faces };
}

/** moves the body's vertices by a part `k` of a target */
export function addTarget(body: Float32Array, file: string, k: number) {
  if (!k) return;
  for (const row of rows(file)) {
    const a = cells(row);
    if (a.length < 4 || a[0][0] === '#') continue;
    for (let i = 0; i < 3; i++) body[+a[0] * 3 + i] += k * +a[i + 1];
  }
}

/** clothes: every vertex hangs on three of the body's */
export interface Clothes {
  mesh: Obj;
  /** per vertex: 3 vertices of the body, their weights, the distance from there */
  fit: Float32Array;
  /** two vertices of the body and their distance when the clothes were made: the measure for x, y, z */
  scale: ([number, number, number] | null)[];
  /** the body's vertices that are covered */
  covered: Set<number>;
}

export function readClothes(file: string): Clothes {
  const fit: number[] = [];
  const scale: Clothes['scale'] = [null, null, null];
  const covered = new Set<number>();
  let mesh = '';
  let part = '';
  for (const row of rows(file)) {
    const a = cells(row);
    if (!a[0] || a[0][0] === '#') continue;
    if (a[0] === 'obj_file') mesh = path.join(path.dirname(file), a[1]);
    else if (/^[xyz]_scale$/.test(a[0])) scale['xyz'.indexOf(a[0][0])] = [+a[1], +a[2], +a[3]];
    else if (a[0] === 'verts' || a[0] === 'delete_verts' || a[0] === 'weights') part = a[0];
    else if (part === 'verts' && /^\d+$/.test(a[0])) {
      if (a.length >= 9) fit.push(...a.slice(0, 9).map(Number));
      else fit.push(+a[0], +a[0], +a[0], 1, 0, 0, 0, 0, 0);
    } else if (part === 'delete_verts')
      for (let i = 0; i < a.length; i++) {
        if (a[i + 1] === '-') {
          for (let k = +a[i]; k <= +a[i + 2]; k++) covered.add(k);
          i += 2;
        } else if (/^\d+$/.test(a[i])) covered.add(+a[i]);
      }
  }
  return { mesh: readObj(mesh), fit: new Float32Array(fit), scale, covered };
}

/** the vertices of clothes on a body */
export function putOn(c: Clothes, body: Float32Array) {
  const s = c.scale.map((q, k) => (q ? Math.abs(body[q[0] * 3 + k] - body[q[1] * 3 + k]) / q[2] : 1));
  const n = c.fit.length / 9;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      let p = c.fit[i * 9 + 6 + k] * s[k];
      for (let j = 0; j < 3; j++) p += body[c.fit[i * 9 + j] * 3 + k] * c.fit[i * 9 + 3 + j];
      out[i * 3 + k] = p;
    }
  return out;
}

interface Skeleton {
  /** a joint is the middle of these vertices of the body */
  joints: Record<string, number[]>;
}
export const readSkeleton = (file: string): Skeleton => JSON.parse(fs.readFileSync(file, 'utf8'));
/** start of a bone */
export function joint(s: Skeleton, body: Float32Array, bone: string, end: 'head' | 'tail' = 'head'): [number, number, number] {
  const list = s.joints[`${bone}____${end}`];
  const p: [number, number, number] = [0, 0, 0];
  for (const i of list) for (let k = 0; k < 3; k++) p[k] += body[i * 3 + k] / list.length;
  return p;
}
/** bone -> [vertex, weight][] */
export const readWeights = (file: string): Record<string, [number, number][]> => JSON.parse(fs.readFileSync(file, 'utf8')).weights;
