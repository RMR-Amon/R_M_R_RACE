/**
 * The driver's figure as it comes out of its file (src/assets/driver/figure.bin, made by
 * scripts/art/driver.ts): a skeleton and the meshes that hang on it, standing as they were modelled, with
 * the arms held a little away. It is loaded once, long before the first driver is seen.
 */

export interface FigureMesh {
  /** vertices */
  n: number;
  /** x y z, metres, the soles on the ground, +z = the face, +x = the driver's left */
  p: Float32Array;
  normal: Float32Array;
  uv: Float32Array | null;
  /** four bones and their weights (of 255); null: all of it belongs to the head */
  bones: Uint8Array | null;
  weights: Uint8Array | null;
  /** four numbers per vertex for the materials: what it is made of, how open the place is, … (see scripts/art/driver/figure.ts) */
  info: Uint8Array;
  index: Uint16Array;
  /** named runs of triangles in the index: [first, number of corners] */
  runs: Record<string, [number, number]>;
}

export interface FigureData {
  bones: { name: string; parent: number; at: [number, number, number] }[];
  /** number of a bone */
  bone: Record<string, number>;
  mesh: Record<string, FigureMesh>;
  marks: Record<string, [number, number, number]>;
}

/** what the file says about itself, before the numbers */
export interface FigureHead {
  bones: [name: string, parent: number, x: number, y: number, z: number][];
  marks: Record<string, [number, number, number]>;
  meshes: Record<string, { n: number; uv: boolean; bones: boolean; corners: number; box: [number, number, number, number]; runs: Record<string, [number, number]> }>;
}

export const FIGURE_FILE = 0x31464d52;

/** direction from its two numbers (an octahedron unfolded onto a square) */
function direction(x: number, y: number, out: Float32Array, i: number) {
  const z = 1 - Math.abs(x) - Math.abs(y);
  const t = Math.max(-z, 0);
  x += x >= 0 ? -t : t;
  y += y >= 0 ? -t : t;
  const l = Math.hypot(x, y, z) || 1;
  out[i] = x / l;
  out[i + 1] = y / l;
  out[i + 2] = z / l;
}

export function readFigure(file: ArrayBuffer): FigureData {
  const [magic, len] = new Uint32Array(file, 0, 2);
  if (magic !== FIGURE_FILE) throw new Error('not a figure');
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, len))) as FigureHead;
  let o = (8 + len + 3) & ~3;
  const take = <T>(Type: { new (b: ArrayBuffer, o: number, n: number): T; BYTES_PER_ELEMENT: number }, n: number) => {
    const a = new Type(file, o, n);
    o = (o + n * Type.BYTES_PER_ELEMENT + 3) & ~3;
    return a;
  };
  const mesh: FigureData['mesh'] = {};
  for (const [name, m] of Object.entries(head.meshes)) {
    const q = take(Int16Array, m.n * 3);
    const d = take(Int16Array, m.n * 2);
    const t = m.uv ? take(Uint16Array, m.n * 2) : null;
    const p = new Float32Array(m.n * 3);
    const normal = new Float32Array(m.n * 3);
    for (let i = 0; i < m.n; i++) {
      for (let k = 0; k < 3; k++) p[i * 3 + k] = m.box[k] + (q[i * 3 + k] / 32767) * m.box[3];
      direction(d[i * 2] / 32767, d[i * 2 + 1] / 32767, normal, i * 3);
    }
    mesh[name] = {
      n: m.n,
      p,
      normal,
      uv: t && Float32Array.from(t, (x) => x / 65535),
      bones: m.bones ? take(Uint8Array, m.n * 4) : null,
      weights: m.bones ? take(Uint8Array, m.n * 4) : null,
      info: take(Uint8Array, m.n * 4),
      index: take(Uint16Array, m.corners),
      runs: m.runs,
    };
  }
  return {
    bones: head.bones.map(([name, parent, x, y, z]) => ({ name, parent, at: [x, y, z] })),
    bone: Object.fromEntries(head.bones.map(([name], i) => [name, i])),
    mesh,
    marks: head.marks,
  };
}

const url = new URL('../../assets/driver/figure.bin', import.meta.url).href;

let data: FigureData | null = null;
let coming: Promise<void> | null = null;

/** hands over the figure's file (tests and tools that have it already) */
export function setFigure(file: ArrayBuffer) {
  data = readFigure(file);
}

/** the figure, or nothing as long as it is not loaded */
export const figure = () => data;

/**
 * Loads the figure. Never fails: without it (no connection) the cars drive with nobody in them, and it is
 * asked for again the next time.
 */
export function loadFigure(): Promise<void> {
  if (data) return Promise.resolve();
  coming ??= (async () => {
    for (let i = 0; i < 3 && !data; i++) {
      try {
        const r = await fetch(url);
        if (r.ok) setFigure(await r.arrayBuffer());
      } catch {
        /* once more */
      }
      if (!data) await new Promise((on) => setTimeout(on, 400 * (i + 1)));
    }
    coming = null;
  })();
  return coming;
}
