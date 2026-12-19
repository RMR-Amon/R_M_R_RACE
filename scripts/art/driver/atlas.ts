/**
 * The pictures of the driver: which piece of MakeHuman's textures goes where. Places in the sources are
 * u0 v0 u1 v1 with v counted from the bottom, places in the game's pictures are pixels from the top left.
 */
export interface Tile {
  from: [number, number, number, number];
  to: [x: number, y: number, w: number, h: number];
}

export const FACE_SIZE = 1024;
export const FACE: Record<'head' | 'neck' | 'brows' | 'lashes', Tile> = {
  // only the skin that can be seen: the head and the neck
  head: { from: [0.636, 0.144, 0.999, 0.823], to: [0, 0, 547, 1024] },
  neck: { from: [0.269, 0.881, 0.492, 0.979], to: [556, 0, 456, 200] },
  brows: { from: [0, 0, 1, 0.58], to: [564, 216, 440, 254] },
  lashes: { from: [0.05, 0.02, 0.99, 0.98], to: [564, 486, 440, 440] },
};

/** the hair has a picture of its own for every cut */
export const HAIR_SIZE = 1024;
export const HAIR: Record<string, Tile> = {
  short01: { from: [0, 0, 1, 1], to: [0, 0, 1024, 1024] },
  short02: { from: [0.06, 0.007, 0.93, 0.974], to: [0, 0, 1024, 1024] },
  short04: { from: [0, 0, 1, 1], to: [0, 0, 1024, 1024] },
};

const put = (t: Tile, size: number, u: number, v: number): [number, number] => [
  (t.to[0] + ((u - t.from[0]) / (t.from[2] - t.from[0])) * t.to[2]) / size,
  (t.to[1] + ((t.from[3] - v) / (t.from[3] - t.from[1])) * t.to[3]) / size,
];

/** place of a vertex in the game's pictures (from the top left) */
export function place(part: string, u: number, v: number): [number, number] {
  if (part.startsWith('hair-')) return put(HAIR[part.slice(5)], HAIR_SIZE, u, v);
  if (part === 'head') return put(u > 0.5 ? FACE.head : FACE.neck, FACE_SIZE, u, v);
  // (the eyes are painted by the game: they keep their own places)
  if (part === 'eyes') return [u, v];
  if (part in FACE) return put(FACE[part as keyof typeof FACE], FACE_SIZE, u, v);
  return [u, 1 - v];
}
