/** Writes the figure into one small file (read by src/game/figure/data.ts) */
import { FIGURE_FILE, type FigureHead } from '../../../src/game/figure/data';
import type { Figure, Part } from './figure';

/** parts drawn as one; all versions of their triangles one after the other, the hood behind each */
const JOIN: Record<string, { parts: string[]; extra?: string }> = {
  cloth: { parts: ['suit', 'gloves', 'boots'], extra: 'hood' },
  face: { parts: ['head', 'eyes'] },
  brows: { parts: ['brows', 'lashes'] },
};

/** a direction as two numbers */
function fold(x: number, y: number, z: number): [number, number] {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  x /= s;
  y /= s;
  if (z >= 0) return [x, y];
  return [(1 - Math.abs(y)) * (x >= 0 ? 1 : -1), (1 - Math.abs(x)) * (y >= 0 ? 1 : -1)];
}

/** `place`: where the texture of a part went in the picture it shares with others */
export function packFigure(f: Figure, place: (part: string, u: number, v: number) => [number, number]): Buffer {
  const head: FigureHead = { bones: f.bones.map((b) => [b.name, b.parent, ...(b.at.map((x) => +x.toFixed(5)) as [number, number, number])]), marks: f.marks, meshes: {} };
  const chunks: Buffer[] = [];
  const put = (a: ArrayBufferView) => {
    const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
    chunks.push(b, Buffer.alloc((4 - (b.length % 4)) % 4));
  };
  const part = (n: string) => f.parts.find((p) => p.name === n)!;
  const joined = new Set(Object.values(JOIN).flatMap((j) => [...j.parts, ...(j.extra ? [j.extra] : [])]));
  const meshes: [string, Part[], Part | null][] = Object.entries(JOIN).map(([k, j]) => [k, j.parts.map(part), j.extra ? part(j.extra) : null]);
  for (const p of f.parts) if (!joined.has(p.name)) meshes.push([p.name, [p], null]);
  for (const [name, parts, extra] of meshes) {
    const list = extra ? [...parts, extra] : parts;
    const n = list.reduce((s, p) => s + p.p.length / 3, 0);
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const p of list) for (let i = 0; i < p.p.length; i++) (lo[i % 3] = Math.min(lo[i % 3], p.p[i])), (hi[i % 3] = Math.max(hi[i % 3], p.p[i]));
    const size = Math.max(...hi.map((x, k) => (x - lo[k]) / 2));
    const box = [...lo.map((x, k) => (x + hi[k]) / 2), size] as [number, number, number, number];
    const pos = new Int16Array(n * 3);
    const nrm = new Int16Array(n * 2);
    const uv = list[0].uv ? new Uint16Array(n * 2) : null;
    const rigid = /^(hair|gear)-/.test(name);
    const bones = new Uint8Array(n * 4);
    const weights = new Uint8Array(n * 4);
    const info = new Uint8Array(n * 4);
    const first = new Map<Part, number>();
    let o = 0;
    for (const p of list) {
      first.set(p, o);
      const m = p.p.length / 3;
      for (let i = 0; i < m; i++) {
        for (let k = 0; k < 3; k++) pos[(o + i) * 3 + k] = Math.round(((p.p[i * 3 + k] - box[k]) / size) * 32767);
        nrm.set(fold(p.n[i * 3], p.n[i * 3 + 1], p.n[i * 3 + 2]).map((x) => Math.round(x * 32767)), (o + i) * 2);
        if (uv) uv.set(place(p.name, p.uv![i * 2], p.uv![i * 2 + 1]).map((x) => Math.round(Math.min(1, Math.max(0, x)) * 65535)), (o + i) * 2);
      }
      bones.set(p.bones, o * 4);
      weights.set(p.weights, o * 4);
      info.set(p.info, o * 4);
      o += m;
    }
    const index: number[] = [];
    const runs: Record<string, [number, number]> = {};
    ['high', 'low'].forEach((q, l) => {
      if (l && list.every((p) => p.lods[l].length === p.lods[0].length)) return;
      const a = index.length;
      for (const p of parts) for (const i of p.lods[l]) index.push(first.get(p)! + i);
      runs[q] = [a, index.length - a];
      if (extra) {
        for (const i of extra.lods[l]) index.push(first.get(extra)! + i);
        runs[`${q}+`] = [a, index.length - a];
      }
    });
    if (n > 65535) throw new Error(`${name}: too many vertices`);
    head.meshes[name] = { n, uv: !!uv, bones: !rigid, corners: index.length, box, runs };
    put(pos);
    put(nrm);
    if (uv) put(uv);
    if (!rigid) {
      put(bones);
      put(weights);
    }
    put(info);
    put(Uint16Array.from(index));
  }
  const text = Buffer.from(JSON.stringify(head));
  const start = Buffer.alloc(8);
  start.writeUInt32LE(FIGURE_FILE, 0);
  start.writeUInt32LE(text.length, 4);
  return Buffer.concat([start, text, Buffer.alloc((4 - (text.length % 4)) % 4), ...chunks]);
}
