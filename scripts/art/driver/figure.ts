/**
 * Builds the driver's figure out of MakeHuman's body and clothes: the shape of the body, what is worn on it,
 * a skeleton of 59 bones, soft shadows in the folds, and lighter versions for drivers seen from afar.
 * What the clothes cover is not part of the figure.
 */
import path from 'node:path';
import { addTarget, joint, putOn, readClothes, readObj, readSkeleton, readWeights, type Clothes, type Obj } from './mh';
import { Rays, iron, normals, openness, simplify, type Tris } from './mesh';
import { wornThings } from './worn';

/** bones: name, parent, where it starts (bone of MakeHuman), whose weights it takes */
type BoneDef = [name: string, parent: string | null, start: string | string[], takes: RegExp];
const side = (s: 'L' | 'R'): BoneDef[] => {
  const b = (name: string, parent: string, start: string | string[], takes: string): BoneDef => [
    name + s,
    parent + (parent === 'hips' || parent === 'chest' || parent === 'head' ? '' : s),
    typeof start === 'string' ? `${start}.${s}` : start.map((x) => `${x}.${s}`),
    new RegExp(`^(${takes})\\.${s}$`),
  ];
  const fingers: BoneDef[] = [];
  for (let f = 1; f <= 5; f++) for (let k = 1; k <= 3; k++) fingers.push(b(`f${f}${k}`, k === 1 ? 'hand' : `f${f}${k - 1}`, `finger${f}-${k}`, `finger${f}-${k}`));
  return [
    b('eye', 'head', 'eye', 'eye'),
    b('lid', 'head', 'orbicularis03', 'orbicularis03'),
    b('clav', 'chest', 'clavicle', 'clavicle|shoulder01'),
    b('arm', 'clav', 'upperarm01', 'upperarm01'),
    b('armB', 'arm', 'upperarm02', 'upperarm02'),
    b('fore', 'armB', 'lowerarm01', 'lowerarm01'),
    b('foreB', 'fore', 'lowerarm02', 'lowerarm02'),
    b('hand', 'foreB', 'wrist', 'wrist|metacarpal\\d'),
    ...fingers,
    b('thigh', 'hips', 'upperleg01', 'upperleg0\\d|pelvis'),
    b('shin', 'thigh', 'lowerleg01', 'lowerleg0\\d'),
    b('foot', 'shin', 'foot', 'foot'),
    b('toe', 'foot', ['toe1-1', 'toe2-1', 'toe3-1', 'toe4-1', 'toe5-1'], 'toe\\d-\\d'),
  ];
};
const BONES: BoneDef[] = [
  ['hips', null, ['upperleg01.L', 'upperleg01.R'], /^(root|spine05)$/],
  ['spine', 'hips', 'spine04', /^spine0[34]$/],
  ['chest', 'spine', 'spine02', /^(spine0[12]|breast\.[LR])$/],
  ['neck', 'chest', 'neck01', /^neck0\d$/],
  ['head', 'neck', 'head', /^(head|jaw|special|levator|oculi|orbicularis04|oris|risorius|temporalis|tongue)/],
  ...side('L'),
  ...side('R'),
];

/** what a triangle is made of: src/game/figure/cloth.ts and face.ts tell them apart by these numbers */
export const KIND = { suit: 0, glove: 1, boot: 2, hood: 3, belt: 4, cap: 12, brim: 13 } as const;
export const FACE_KIND = { skin: 0, brow: 1, lash: 2, eye: 3 } as const;

export interface Part {
  name: string;
  p: Float32Array;
  n: Float32Array;
  uv: Float32Array | null;
  /** four bones and their weights (of 255) */
  bones: Uint8Array;
  weights: Uint8Array;
  /**
   * four numbers of 0..255 per vertex: what it is made of; how open the place is; and two that depend on the
   * part. Gloves: is it the back of the hand or the palm, how far along a finger. Head: does hair grow there.
   */
  info: Uint8Array;
  /** triangles, the finest version first */
  lods: Tris[];
}

export interface Figure {
  bones: { name: string; parent: number; at: [number, number, number] }[];
  parts: Part[];
  /** places the game needs: the middle between the eyes, the tops of head and ears … */
  marks: Record<string, [number, number, number]>;
}

const M = 0.1;

interface Raw {
  p: Float32Array;
  w: Map<number, number>[];
  uv: Float32Array | null;
  tris: Uint32Array;
  /** which vertices share a place (before corners were split for the texture) */
  place: Uint32Array;
}

/** polygons to triangles; corners with different texture places become vertices of their own when `uv` is asked for */
function triangles(o: Obj, p: Float32Array, w: Map<number, number>[], faces: Obj['faces'], uv: boolean): Raw {
  const at = new Map<string, number>();
  const place: number[] = [];
  const tex: number[] = [];
  const vert = (v: number, t: number) => {
    const k = uv ? `${v}/${t}` : `${v}`;
    let i = at.get(k);
    if (i === undefined) {
      at.set(k, (i = place.length));
      place.push(v);
      if (uv) tex.push(o.vt[t * 2], o.vt[t * 2 + 1]);
    }
    return i;
  };
  const tris: number[] = [];
  const d = (a: number, b: number) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
  for (const { c } of faces) {
    const v = c.map(([i, t]) => vert(i, t));
    if (v.length === 4 && d(c[1][0], c[3][0]) < d(c[0][0], c[2][0])) tris.push(v[0], v[1], v[3], v[1], v[2], v[3]);
    else for (let i = 2; i < v.length; i++) tris.push(v[0], v[i - 1], v[i]);
  }
  const q = new Float32Array(place.length * 3);
  place.forEach((v, i) => q.set(p.subarray(v * 3, v * 3 + 3), i * 3));
  return { p: q, w: place.map((v) => w[v]), uv: uv ? new Float32Array(tex) : null, tris: Uint32Array.from(tris), place: Uint32Array.from(place) };
}

/** normals as if corners split for the texture were still one */
function smooth(r: Raw) {
  const first = new Map<number, number>();
  const to = Array.from(r.place, (v, i) => (first.has(v) ? first.get(v)! : (first.set(v, i), i)));
  const n = normals(r.p, Array.from(r.tris, (i) => to[i]));
  for (let i = 0; i < to.length; i++) if (to[i] !== i) n.set(n.subarray(to[i] * 3, to[i] * 3 + 3), i * 3);
  return n;
}

export interface Sources {
  /** folder with MakeHuman's own files: body, skeleton, what changes the shape; its clothes, hair, skins */
  mh: string;
  sys: string;
  suit: string;
  gloves: string;
  boots: string;
  /** name -> file */
  hair: Record<string, string>;
  gear: Record<string, string>;
}

export function buildFigure(src: Sources, log: (s: string) => void = () => {}): Figure {
  const T = path.join(src.mh, 'targets');
  const macro = path.join(T, 'macrodetails');
  const base = readObj(path.join(src.mh, '3dobjs/base.obj'));
  const skel = readSkeleton(path.join(src.mh, 'rigs/default.mhskel'));
  const body = base.v.slice();
  // a slim, fit man of 1.76 m, a hint of a smile
  const muscle = 0.4;
  addTarget(body, path.join(macro, 'caucasian-male-young.target'), 0.8);
  addTarget(body, path.join(macro, 'african-male-young.target'), 0.1);
  addTarget(body, path.join(macro, 'asian-male-young.target'), 0.1);
  addTarget(body, path.join(macro, 'universal-male-young-averagemuscle-averageweight.target'), (1 - muscle) * 0.7);
  addTarget(body, path.join(macro, 'universal-male-young-averagemuscle-minweight.target'), (1 - muscle) * 0.3);
  addTarget(body, path.join(macro, 'universal-male-young-maxmuscle-averageweight.target'), muscle * 0.7);
  addTarget(body, path.join(macro, 'universal-male-young-maxmuscle-minweight.target'), muscle * 0.3);
  addTarget(body, path.join(macro, 'proportions/male-young-averagemuscle-averageweight-idealproportions.target'), 0.6 * (1 - muscle));
  addTarget(body, path.join(macro, 'proportions/male-young-maxmuscle-averageweight-idealproportions.target'), 0.6 * muscle);
  addTarget(body, path.join(macro, 'height/male-young-averagemuscle-averageweight-maxheight.target'), 0.012);
  const face = path.join(T, 'expression/units/caucasian');
  addTarget(body, path.join(face, 'mouth-corner-puller.target'), 0.3);
  addTarget(body, path.join(face, 'eye-left-slit.target'), 0.12);
  addTarget(body, path.join(face, 'eye-right-slit.target'), 0.12);

  // ---- the bones of every vertex of the body
  const nb = body.length / 3;
  const weights: Map<number, number>[] = Array.from({ length: nb }, () => new Map());
  for (const [bone, list] of Object.entries(readWeights(path.join(src.mh, 'rigs/default_weights.mhw')))) {
    const k = BONES.findIndex((b) => b[3].test(bone));
    if (k < 0) throw new Error(`no bone takes the weights of ${bone}`);
    for (const [v, w] of list) weights[v].set(k, (weights[v].get(k) ?? 0) + w);
  }

  const suit = readClothes(src.suit);
  const gloves = readClothes(src.gloves);
  const boots = readClothes(src.boots);
  const worn = (c: Clothes) => {
    const p = putOn(c, body);
    const w = Array.from({ length: p.length / 3 }, (_, i) => {
      const m = new Map<number, number>();
      for (let j = 0; j < 3; j++) {
        const k = Math.max(0, c.fit[i * 9 + 3 + j]);
        if (k) for (const [b, x] of weights[c.fit[i * 9 + j]]) m.set(b, (m.get(b) ?? 0) + x * k);
      }
      return m;
    });
    return { p, w };
  };

  // ---- everything in metres, the soles on the ground, the hips in the middle
  const bootsOn = worn(boots);
  let ground = Infinity;
  for (let i = 1; i < bootsOn.p.length; i += 3) ground = Math.min(ground, bootsOn.p[i]);
  const jointOf = (n: string | string[]) => {
    const l = typeof n === 'string' ? [n] : n;
    const p = [0, 0, 0];
    for (const x of l) joint(skel, body, x).forEach((v, k) => (p[k] += v / l.length));
    return p as [number, number, number];
  };
  const origin = jointOf(BONES[0][2]);
  const metres = (p: Float32Array) => {
    const q = new Float32Array(p.length);
    for (let i = 0; i < p.length; i += 3) {
      q[i] = p[i] * M;
      q[i + 1] = (p[i + 1] - ground) * M;
      q[i + 2] = (p[i + 2] - origin[2]) * M;
    }
    return q;
  };
  const bones: Figure['bones'] = BONES.map(([name, parent, start]) => ({
    name,
    parent: BONES.findIndex((b) => b[0] === parent),
    at: [...metres(Float32Array.from(jointOf(start)))] as [number, number, number],
  }));
  bones[0].at[0] = 0;

  const bodyM = metres(body);
  const covered = new Set([...suit.covered, ...gloves.covered, ...boots.covered]);

  // ---- the raw pieces
  const raw: Record<string, Raw & { kind: number; more?: (v: number, n: Float32Array) => [number, number] }> = {};
  const clothes = (name: string, c: Clothes, kind: number, uv = false) => {
    const { p, w } = c === boots ? bootsOn : worn(c);
    raw[name] = { ...triangles(c.mesh, metres(p), w, c.mesh.faces, uv), kind };
  };
  clothes('suit', suit, KIND.suit);
  clothes('gloves', gloves, KIND.glove);
  clothes('boots', boots, KIND.boot);
  // the head without what is inside it (mouth, sockets of the eyes: they have their own places in the texture)
  const inside = (u: number, v: number) => u < 0.2 || (u > 0.7 && v < 0.14);
  const skinFaces = base.faces.filter((f) => f.group === 'body' && !f.c.some(([i, t]) => covered.has(i) || inside(base.vt[t * 2], base.vt[t * 2 + 1])));
  raw.head = { ...triangles(base, bodyM, weights, skinFaces, true), kind: FACE_KIND.skin };
  clothes('eyes', readClothes(path.join(src.sys, 'eyes/low-poly/low-poly.mhclo')), FACE_KIND.eye, true);
  const ball = raw.eyes;
  raw.eyes = { ...eyeballs(ball), kind: FACE_KIND.eye };
  clothes('brows', readClothes(path.join(src.sys, 'eyebrows/eyebrow012/eyebrow012.mhclo')), FACE_KIND.brow, true);
  clothes('lashes', readClothes(path.join(src.sys, 'eyelashes/eyelashes01/eyelashes01.mhclo')), FACE_KIND.lash, true);
  for (const [name, file] of Object.entries(src.hair)) clothes(`hair-${name}`, readClothes(file), 0, true);
  for (const [name, file] of Object.entries(src.gear)) clothes(`gear-${name}`, readClothes(file), 0, true);
  const boneOf = (n: string) => BONES.findIndex((b) => b[0] === n);
  const rigid = (r: Raw, bone: (x: number) => string) => {
    r.w = r.w.map((_, i) => new Map([[boneOf(bone(r.p[i * 3])), 1]]));
  };
  rigid(raw.eyes, (x) => (x > 0 ? 'eyeL' : 'eyeR'));
  tailor(raw.suit, raw.gloves, raw.boots, bones);
  raw.gloves.more = handSides(raw.gloves, bones);
  raw.head.more = scalp(raw.head, raw['hair-short01']);
  // under the hair the skin stays 2 mm further inside, so that it does not come through anywhere
  const skinOut = smooth(raw.head);
  for (let i = 0; i < raw.head.p.length / 3; i++) {
    const under = raw.head.more(i, skinOut)[0];
    for (let k = 0; k < 3; k++) raw.head.p[i * 3 + k] -= skinOut[i * 3 + k] * 0.002 * step(0.6, 1, under);
  }
  for (const k of Object.keys(raw)) if (k.startsWith('hair-') || k.startsWith('gear-')) rigid(raw[k], () => 'head');
  log(Object.entries(raw).map(([k, r]) => `${k} ${r.tris.length / 3}`).join(', '));

  // ---- shadows: what stands around each place, the hair apart (it lets light through)
  const solids = ['suit', 'gloves', 'boots', 'head', 'eyes'];
  const all = (names: string[]) => {
    const p: number[] = [];
    const idx: number[] = [];
    for (const n of names) {
      const o = p.length / 3;
      for (const x of raw[n].p) p.push(x);
      for (const i of raw[n].tris) idx.push(i + o);
    }
    return new Rays(Float32Array.from(p), idx);
  };
  const around = all(solids);

  const parts: Part[] = [];
  const add = (name: string, r: (typeof raw)[string], lods: number[], o: { fixed?: (v: number) => boolean; far?: number; n?: Float32Array; drop?: number; kinds?: number[]; near?: Rays } = {}) => {
    const n = o.n ?? smooth(r);
    const ao = openness(r.p, n, o.near ?? around, o.far ?? 0.16);
    // what no light reaches is never seen
    let tris: ArrayLike<number> = r.tris;
    if (o.drop) tris = Array.from({ length: r.tris.length / 3 }, (_, t) => [r.tris[t * 3], r.tris[t * 3 + 1], r.tris[t * 3 + 2]]).filter((t) => t.some((v) => ao[v] > o.drop!)).flat();
    const full = tris.length / 3;
    const versions = lods.some((x) => x < full) ? simplify(r.p, tris, lods.map((x) => Math.min(x, full)), o.fixed) : lods.map(() => Uint32Array.from(tris));
    // only the vertices still in use
    const used = new Int32Array(r.p.length / 3).fill(-1);
    const list: number[] = [];
    for (const i of versions[0]) if (used[i] < 0) used[i] = list.push(i) - 1;
    const take = (a: Float32Array, k: number) => Float32Array.from(list.flatMap((i) => Array.from(a.subarray(i * k, i * k + k))));
    const part: Part = {
      name,
      p: take(r.p, 3),
      n: take(n, 3),
      uv: r.uv && take(r.uv, 2),
      bones: new Uint8Array(list.length * 4),
      weights: new Uint8Array(list.length * 4),
      info: Uint8Array.from(list.flatMap((i) => [o.kinds?.[i] ?? r.kind, ...[ao[i], ...(r.more?.(i, n) ?? [0, 0])].map((x) => Math.round(255 * Math.min(1, Math.max(0, x))))])),
      lods: versions.map((v) => v.map((i) => used[i])),
    };
    list.forEach((i, j) => {
      const w = [...r.w[i]].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = w.reduce((s, x) => s + x[1], 0);
      if (!(sum > 0)) throw new Error(`${name}: a vertex without bones`);
      let left = 255;
      w.forEach(([b, x], k) => {
        const q = k === w.length - 1 ? left : Math.min(left, Math.round((255 * x) / sum));
        part.bones[j * 4 + k] = b;
        part.weights[j * 4 + k] = q;
        left -= q;
      });
    });
    parts.push(part);
    log(`  ${name.padEnd(16)} ${full} -> ${part.lods.map((l) => l.length / 3).join(' / ')} triangles, ${list.length} vertices`);
    return part;
  };

  // corners that were split for the texture stay together only when they do not move
  const seams = (r: Raw) => {
    const n = new Map<number, number>();
    for (const v of r.place) n.set(v, (n.get(v) ?? 0) + 1);
    return (v: number) => n.get(r.place[v])! > 1;
  };
  const s = add('suit', raw.suit, [11000, 3000], { drop: 0.012 });
  // the belt is a piece of its own
  markPiece(s, (q) => q.hi[1] - q.lo[1] < 0.12 && q.lo[1] > 0.85 && q.hi[1] < 1.2, KIND.belt);
  add('gloves', raw.gloves, [4200, 1300], { drop: 0.012 });
  add('boots', raw.boots, [2400, 620], { drop: 0.012 });
  add('head', raw.head, [6400, 1600], { fixed: seams(raw.head), far: 0.07, drop: 0.004 });
  // a white hood of thin cloth under the helmet: the neck and the jaw, a little larger
  add('hood', hood(raw.head, bones), [900, 300], { far: 0.1 });
  add('eyes', raw.eyes, [9999, 9999], { far: 0.012, n: round(raw.eyes) });
  add('brows', raw.brows, [400, 400], { far: 0.02 });
  add('lashes', raw.lashes, [400, 400], { far: 0.02 });
  for (const k of Object.keys(raw)) if (k.startsWith('hair-')) add(k, raw[k], [9999, 9999], { far: 0.05 });
  const cap = add('gear-cap', { ...raw['gear-cap'], kind: KIND.cap }, [2600, 2600], { far: 0.05, fixed: seams(raw['gear-cap']) });
  markPiece(cap, (q) => q.lo[2] > 0.09, KIND.brim);

  // what lies on the suit; scarf and chain throw shadows on themselves as well
  for (const [k, r] of Object.entries(wornThings(raw.suit))) {
    raw[`on-${k}`] = r;
    const tris = r.tris.length / 3;
    add(`on-${k}`, r, [tris, Math.round(tris * (k === 'chain' ? 0.3 : 0.45))], { far: 0.06, kinds: r.kinds, near: all(['suit', 'head', `on-${k}`]) });
  }

  const eye = jointOf('eye.L');
  const marks: Figure['marks'] = { eye: [...metres(Float32Array.from(eye))] as [number, number, number] };
  const hp = raw.head.p;
  let top = -1;
  for (let i = 0; i < hp.length / 3; i++) if (top < 0 || hp[i * 3 + 1] > hp[top * 3 + 1]) top = i;
  marks.top = [0, hp[top * 3 + 1], hp[top * 3 + 2]];
  return { bones, parts, marks };
}

/** the middle and the radius of each eye (left, right) */
function sockets(r: Raw) {
  return [1, -1].map((s) => {
    const lo = [9, 9, 9];
    const hi = [-9, -9, -9];
    for (let i = 0; i < r.p.length; i += 3) if (r.p[i] * s > 0) for (let k = 0; k < 3; k++) (lo[k] = Math.min(lo[k], r.p[i + k])), (hi[k] = Math.max(hi[k], r.p[i + k]));
    const radius = (hi[0] - lo[0] + hi[1] - lo[1]) / 4;
    return { c: [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2] - radius], radius };
  });
}

/** the fronts of two balls in place of MakeHuman's eyes; the picture lies flat on them, the iris in its middle */
function eyeballs(of: Raw): Raw {
  const [rings, parts] = [12, 28];
  const p: number[] = [];
  const uv: number[] = [];
  const tris: number[] = [];
  for (const { c, radius } of sockets(of)) {
    const o = p.length / 3;
    for (let i = 0; i <= rings; i++) {
      const a = (i / rings) ** 0.9 * 1.45;
      for (let j = 0; j <= parts; j++) {
        const b = (j / parts) * 2 * Math.PI;
        const [x, y] = [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b)];
        p.push(c[0] + radius * x, c[1] + radius * y, c[2] + radius * Math.cos(a));
        uv.push(0.5 + x / 2, 0.5 + y / 2);
        if (i < rings && j < parts) {
          const k = o + i * (parts + 1) + j;
          if (i) tris.push(k, k + parts + 1, k + 1);
          tris.push(k + 1, k + parts + 1, k + parts + 2);
        }
      }
    }
  }
  const n = p.length / 3;
  return { p: Float32Array.from(p), w: Array.from({ length: n }, () => new Map()), uv: Float32Array.from(uv), tris: Uint32Array.from(tris), place: Uint32Array.from({ length: n }, (_, i) => i) };
}

/** normals of balls: from the middle of each */
function round(r: Raw) {
  const n = new Float32Array(r.p.length);
  const s = sockets(r);
  for (let i = 0; i < n.length; i += 3) {
    const { c } = s[r.p[i] > 0 ? 0 : 1];
    const d = [r.p[i] - c[0], r.p[i + 1] - c[1], r.p[i + 2] - c[2]];
    const l = Math.hypot(...d);
    for (let k = 0; k < 3; k++) n[i + k] = d[k] / l;
  }
  return n;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The tailor: trousers that end above narrow ankles so that the boots can be seen, sleeves that end at the
 * wrists under the cuffs of the gloves, a smooth front.
 */
function tailor(suit: Raw, gloves: Raw, boots: Raw, bones: Figure['bones']) {
  const at = (n: string) => bones.find((b) => b.name === n)!.at;
  const [knee, ankle, elbow, hand] = ['shinL', 'footL', 'foreL', 'handL'].map(at);
  const p = suit.p;
  // the navel and other dents of the body below the cloth; the flap of the zip goes with what is under it
  const belly = (q: Float32Array, v: number) => step(0.09, 0.04, Math.hypot(q[v * 3], (q[v * 3 + 1] - 1.1) * 0.8)) * (q[v * 3 + 2] > 0.03 ? 1 : 0);
  const before = p.slice();
  iron(p, suit.tris, (v) => 0.6 * belly(before, v), 30);
  together(before, p, rims(suit.tris, p.length / 3), (v) => belly(before, v) > 0);
  // a driver feels the pedals through a thin, flat sole: no heel
  const soles = normals(boots.p, boots.tris);
  for (let i = 0; i < boots.p.length; i += 3) if (boots.p[i + 1] < 0.04 && soles[i + 1] < -0.25) boots.p[i + 1] *= 0.12;
  const shoe = new Rays(boots.p, boots.tris);
  // shoulders slope: the padding of the suit comes down towards the arms
  for (let i = 0; i < p.length; i += 3) p[i + 1] -= 0.026 * step(0.1, 0.2, Math.abs(p[i])) * step(1.43, 1.5, p[i + 1]);
  const flat = p.slice();
  iron(p, suit.tris, (v) => 0.5 * step(0.13, 0.18, Math.abs(flat[v * 3])) * step(1.42, 1.46, flat[v * 3 + 1]), 12);
  const axis = (y: number) => [0, 2].map((k) => mix(knee[k], ankle[k], (knee[1] - y) / (knee[1] - ankle[1])));
  for (let i = 0; i < p.length; i += 3) {
    const s = p[i] < 0 ? -1 : 1;
    const y = p[i + 1];
    if (y < 0.46) {
      const [ax, az] = axis(Math.max(y, 0.05));
      const t = step(0.44, 0.14, y);
      const dx = p[i] * s - ax;
      const dz = p[i + 2] - az;
      const r = Math.hypot(dx, dz) || 1;
      // towards an ankle of about 58 mm around the axis, some folds left
      const want = mix(r, 0.056 + (r - 0.07) * 0.28, t * 0.9);
      // the lowest 6 cm are pushed up together above the ankle
      const up = y < 0.3 ? 0.3 - (0.3 - y) * ((0.3 - 0.102) / (0.3 - 0.026)) : y;
      const [bx, bz] = axis(up);
      // never inside the boot: how far that reaches here, looked at from outside
      const boot = 0.14 - shoe.hit(s * (bx + (dx / r) * 0.14), up, bz + (dz / r) * 0.14, (-s * dx) / r, 0, -dz / r, 0.14);
      const wide = Math.max(want, Math.min(boot, dz > 0.5 * r && up < 0.125 ? 0.076 : 0.1) + 0.007);
      p[i] = s * (bx + (dx / r) * wide);
      p[i + 1] = up;
      p[i + 2] = bz + (dz / r) * wide;
    }
  }
  /** a vertex inside another piece moves the way that piece does: `k` = how much of its bones it takes over */
  const follow = (a: Raw, v: number, b: Raw, k: number) => {
    let near = -1;
    let best = Infinity;
    for (let j = 0; j < b.p.length; j += 3) {
      const d = Math.hypot(b.p[j] - a.p[v * 3], b.p[j + 1] - a.p[v * 3 + 1], b.p[j + 2] - a.p[v * 3 + 2]);
      if (d < best) [near, best] = [j / 3, d];
    }
    const w = new Map<number, number>();
    for (const [from, share] of [[a.w[v], 1 - k], [b.w[near], k]] as const) {
      const sum = [...from.values()].reduce((x, y) => x + y, 0);
      for (const [bone, x] of from) w.set(bone, (w.get(bone) ?? 0) + (x / sum) * share);
    }
    a.w[v] = w;
  };
  // and what is inside the trousers stays a finger's breadth away from them and moves with them
  const leg = new Rays(p, suit.tris);
  for (let i = 0; i < boots.p.length; i += 3) {
    const y = boots.p[i + 1];
    if (y < 0.108) continue;
    const s = boots.p[i] < 0 ? -1 : 1;
    const [bx, bz] = axis(y);
    const dx = boots.p[i] * s - bx;
    const dz = boots.p[i + 2] - bz;
    const r = Math.hypot(dx, dz) || 1;
    const out = 0.14 - leg.hit(s * (bx + (dx / r) * 0.14), y, bz + (dz / r) * 0.14, (-s * dx) / r, 0, -dz / r, 0.14);
    if (out < 0.03) continue;
    const k = step(0.108, 0.122, y);
    const most = Math.min(r, mix(r, out - mix(0.011, 0.02, step(0.115, 0.14, y)), k));
    follow(boots, i / 3, suit, k);
    boots.p[i] = s * (bx + (dx / r) * most);
    boots.p[i + 2] = bz + (dz / r) * most;
  }
  // along the lower arm: the sleeve gets narrow at the wrist, the glove's cuff wide enough to go over it
  const dir = [0, 1, 2].map((k) => hand[k] - elbow[k]);
  const len = Math.hypot(...dir);
  dir.forEach((_, k) => (dir[k] /= len));
  const along = (q: Float32Array, i: number, f: (t: number, r: number) => [number, number], above = 0.08) => {
    const s = q[i] < 0 ? -1 : 1;
    const d = [q[i] * s - elbow[0], q[i + 1] - elbow[1], q[i + 2] - elbow[2]];
    const t = d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2];
    const o = d.map((x, k) => x - t * dir[k]);
    const r = Math.hypot(...o) || 1;
    if (t < above || r > 0.1) return;
    const [t1, r1] = f(t, r);
    for (let k = 0; k < 3; k++) q[i + k] = (elbow[k] + dir[k] * t1 + (o[k] / r) * r1) * (k ? 1 : s);
  };
  for (let i = 0; i < p.length; i += 3) along(p, i, (t, r) => [Math.min(t, len - 0.032 + (t - len) * 0.1), mix(r, Math.min(r, 0.0335 + (r - 0.036) * 0.35), step(len - 0.12, len - 0.035, t))]);
  // the cuff of the glove: 5 cm long, over the sleeve
  let end = Infinity;
  for (let i = 0; i < gloves.p.length; i += 3) along(gloves.p, i, (t, r) => ((end = Math.min(end, t)), [t, r]), -1);
  const sleeve = new Rays(p, suit.tris);
  const wrist = len + 0.004;
  for (let i = 0; i < gloves.p.length; i += 3)
    along(gloves.p, i, (t, r) => {
      if (t > wrist) return [t, r];
      const t1 = wrist - ((wrist - t) / (wrist - end)) * 0.054;
      const s = gloves.p[i] < 0 ? -1 : 1;
      const foot = [0, 1, 2].map((k) => elbow[k] + dir[k] * t1);
      const d = [0, 1, 2].map((k) => gloves.p[i + k] * (k ? 1 : s) - (elbow[k] + dir[k] * t)).map((x) => x / r);
      const own = 0.09 - sleeve.hit((foot[0] + d[0] * 0.09) * s, foot[1] + d[1] * 0.09, foot[2] + d[2] * 0.09, -d[0] * s, -d[1], -d[2], 0.09);
      // a long cuff got wider towards the elbow: that goes
      const slim = 0.034 + (r - 0.034) * mix(0.35, 1, step(wrist - 0.03, wrist, t1));
      return [t1, Math.max(slim, own + 0.0035 * step(wrist, wrist - 0.02, t1)) + 0.002 * step(wrist - 0.03, wrist - 0.054, t1)];
    }, -1);
  // the end of the sleeve stays inside the cuff
  const cuff = new Rays(gloves.p, gloves.tris);
  for (let i = 0; i < p.length; i += 3)
    along(p, i, (t, r) => {
      const bound = step(wrist - 0.075, wrist - 0.05, t);
      if (bound) follow(suit, i / 3, gloves, bound);
      const k = step(wrist - 0.048, wrist - 0.036, t);
      if (!k) return [t, r];
      const s = p[i] < 0 ? -1 : 1;
      const foot = [0, 1, 2].map((q) => elbow[q] + dir[q] * t);
      const d = [0, 1, 2].map((q) => p[i + q] * (q ? 1 : s) - foot[q]).map((x) => x / r);
      const own = 0.09 - cuff.hit((foot[0] + d[0] * 0.09) * s, foot[1] + d[1] * 0.09, foot[2] + d[2] * 0.09, -d[0] * s, -d[1], -d[2], 0.09);
      return [t, own > 0.015 ? mix(r, Math.min(r, own - 0.006), k) : r];
    });
}

/** the vertices at open edges */
function rims(tris: ArrayLike<number>, n: number) {
  const seen = new Map<number, number>();
  for (let t = 0; t < tris.length; t += 3)
    for (let c = 0; c < 3; c++) {
      const [a, b] = [tris[t + c], tris[t + ((c + 1) % 3)]];
      const k = Math.min(a, b) * n + Math.max(a, b);
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
  const out = new Uint8Array(n);
  for (const [k, c] of seen) if (c === 1) out[Math.floor(k / n)] = out[k % n] = 1;
  return out;
}

/** layers of cloth that moved from `was` to `p` by themselves: what lies close together moves the same way */
function together(was: Float32Array, p: Float32Array, edge: Uint8Array, who: (v: number) => boolean) {
  const list = Array.from({ length: p.length / 3 }, (_, v) => v).filter(who);
  const moved = list.map((v) => [0, 1, 2].map((k) => p[v * 3 + k] - was[v * 3 + k]));
  for (const v of list) {
    const m = [0, 0, 0];
    let sum = 0;
    list.forEach((u, j) => {
      if (edge[u]) return;
      const d = Math.hypot(was[u * 3] - was[v * 3], was[u * 3 + 1] - was[v * 3 + 1], was[u * 3 + 2] - was[v * 3 + 2]) / 0.012;
      if (d > 2.5) return;
      const w = Math.exp(-d * d);
      sum += w;
      for (let k = 0; k < 3; k++) m[k] += moved[j][k] * w;
    });
    for (let k = 0; k < 3; k++) p[v * 3 + k] = was[v * 3 + k] + (sum ? m[k] / sum : 0);
  }
}

/** for the gloves: back of the hand (1) or palm (0); 0 on the hand itself, along a finger 0..1 to its tip */
function handSides(g: Raw, bones: Figure['bones']) {
  const no = (n: string) => bones.findIndex((b) => b.name === n);
  const V = (n: string) => bones[no(n)].at;
  const sub = (a: number[], b: number[]) => a.map((x, k) => x - b[k]);
  const dot = (a: number[], b: number[]) => a.reduce((s, x, k) => s + x * b[k], 0);
  const unit = (a: number[]) => a.map((x) => x / Math.hypot(...a));
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const wrist = V('handL');
  const along = unit(sub(V('f31L').map((x, k) => (x + V('f41L')[k]) / 2), wrist));
  const t0 = sub(V('f21L'), V('f51L'));
  const thumb = unit(t0.map((x, k) => x - along[k] * dot(t0, along)));
  const back = cross(thumb, along);
  // every finger: its joints, where its own back points
  const fingers = [1, 2, 3, 4, 5].map((f) => {
    const j = [1, 2, 3].map((k) => V(`f${f}${k}L`));
    const d = unit(sub(j[2], j[0]));
    const tip = j[2].map((x, k) => x + d[k] * 0.026);
    const b = f === 1 ? back.map((x, k) => x * 0.45 + thumb[k] * 0.9) : back;
    return { j: [...j, tip], d, back: unit(b.map((x, k) => x - d[k] * dot(b, d))) };
  });
  return (v: number, n: Float32Array): [number, number] => {
    const s = g.p[v * 3] < 0 ? -1 : 1;
    const p = [g.p[v * 3] * s, g.p[v * 3 + 1], g.p[v * 3 + 2]];
    const nn = [n[v * 3] * s, n[v * 3 + 1], n[v * 3 + 2]];
    // the finger whose bones hold the vertex
    let best = -1;
    let most = 0.35;
    for (let f = 1; f <= 5; f++) {
      let w = 0;
      let sum = 0;
      for (const [b, x] of g.w[v]) {
        sum += x;
        if (bones[b].name.startsWith(`f${f}`)) w += x;
      }
      if (w / sum > most) [best, most] = [f - 1, w / sum];
    }
    if (best < 0) return [0.5 + 0.5 * dot(nn, back), 0];
    const f = fingers[best];
    const whole = dot(sub(f.j[3], f.j[0]), f.d);
    return [0.5 + 0.5 * dot(nn, f.back), Math.max(0.02, dot(sub(p, f.j[0]), f.d) / whole)];
  };
}

/** where hair grows: under a haircut that fits closely, thinner towards its edge */
function scalp(head: Raw, hair: Raw) {
  const rays = new Rays(hair.p, hair.tris);
  const n = smooth(head);
  const own = Float32Array.from({ length: head.p.length / 3 }, (_, v) => {
    const i = v * 3;
    const out = rays.hit(head.p[i] - n[i] * 0.004, head.p[i + 1] - n[i + 1] * 0.004, head.p[i + 2] - n[i + 2] * 0.004, n[i], n[i + 1], n[i + 2], 0.05);
    return out < 0.05 ? 1 : 0;
  });
  // soften over the neighbours
  const first = new Map<number, number>();
  head.place.forEach((q, i) => first.has(q) || first.set(q, i));
  const to = Array.from(head.place, (q) => first.get(q)!);
  for (let k = 0; k < 5; k++) {
    const sum = new Float32Array(own.length);
    const num = new Float32Array(own.length);
    for (let t = 0; t < head.tris.length; t += 3)
      for (let c = 0; c < 3; c++) {
        const [a, b] = [to[head.tris[t + c]], to[head.tris[t + ((c + 1) % 3)]]];
        sum[a] += own[b];
        sum[b] += own[a];
        num[a]++;
        num[b]++;
      }
    for (let i = 0; i < own.length; i++) if (num[i]) own[i] = (own[i] + sum[i] / num[i]) / 2;
  }
  return (v: number): [number, number] => [own[to[v]], 0];
}

/** what is under the chin and around the jaw, blown up by 3 mm */
function hood(head: Raw, bones: Figure['bones']): Raw & { kind: number } {
  const n = smooth(head);
  const at = bones.find((b) => b.name === 'head')!.at;
  const inHood = (v: number) => head.p[v * 3 + 1] < at[1] + 0.035;
  const tris: number[] = [];
  for (let t = 0; t < head.tris.length; t += 3) if ([0, 1, 2].every((c) => inHood(head.tris[t + c]))) tris.push(...head.tris.subarray(t, t + 3));
  const p = head.p.slice();
  for (let i = 0; i < p.length; i++) p[i] += n[i] * 0.003;
  // no texture: the corners split for it come together again
  const first = new Map<number, number>();
  head.place.forEach((v, i) => first.has(v) || first.set(v, i));
  return { p, w: head.w, uv: null, tris: Uint32Array.from(tris, (i) => first.get(head.place[i])!), place: head.place, kind: KIND.hood };
}

/** gives the pieces of a part that `is` picks another kind */
function markPiece(part: Part, is: (q: { lo: number[]; hi: number[]; n: number }) => boolean, kind: number) {
  const nv = part.p.length / 3;
  const up = Int32Array.from({ length: nv }, (_, i) => i);
  const find = (i: number): number => (up[i] === i ? i : (up[i] = find(up[i])));
  const t = part.lods[0];
  for (let i = 0; i < t.length; i += 3) {
    up[find(t[i + 1])] = find(t[i]);
    up[find(t[i + 2])] = find(t[i]);
  }
  const q = new Map<number, { lo: number[]; hi: number[]; n: number }>();
  for (let i = 0; i < nv; i++) {
    const r = find(i);
    const e = q.get(r) ?? { lo: [9, 9, 9], hi: [-9, -9, -9], n: 0 };
    q.set(r, e);
    e.n++;
    for (let k = 0; k < 3; k++) {
      e.lo[k] = Math.min(e.lo[k], part.p[i * 3 + k]);
      e.hi[k] = Math.max(e.hi[k], part.p[i * 3 + k]);
    }
  }
  for (let i = 0; i < nv; i++) if (is(q.get(find(i))!)) part.info[i * 4] = kind;
}
