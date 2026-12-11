/**
 * The course of the river: from beyond the map under the jump, across the inside of the loop, under the
 * bridge and away again. Only scenery (the rules know the gap of the jump and the bridge), but worked out
 * here in one place for the game and for scripts/tracks.ts, which looks for a bridge with a good course.
 */
import { CURB_W, RIVER_HALF, type Track } from '../track';

export interface RiverPoint {
  x: number;
  z: number;
  /** half width of the water here */
  w: number;
  /** direction of the flow */
  tx: number;
  tz: number;
}

/** the river runs straight and square to the road this far from its middle */
const STRAIGHT = 22;
const STEP = 6;
/** half width away from the road */
const WIDE = 19;
/** how far from the middle of the map the river is drawn */
const REACH = 1250;

/** +1: the inside of the loop lies to the right of the driving direction (towards the normal) */
export function insideOf(track: Track): 1 | -1 {
  let area = 0;
  const s = track.samples;
  for (let i = 0; i < s.length; i++) {
    const b = s[(i + 1) % s.length];
    area += s[i].x * b.z - b.x * s[i].z;
  }
  return area > 0 ? 1 : -1;
}

export function riverCourse(track: Track, bridge: number, bends: [number, number]): RiverPoint[] {
  const g = track.gap!;
  const inside = insideOf(track);
  const A = track.sampleAt((g.gapStart + g.gapEnd) / 2);
  const B = track.sampleAt(bridge);
  const a = { x: A.nx * inside, z: A.nz * inside };
  const b = { x: B.nx * inside, z: B.nz * inside };
  const edge = track.halfWidth + CURB_W + STRAIGHT;
  const raw: [number, number][] = [];

  /** outside the loop: away from the road, turning for a while, then straight on */
  const away = (x: number, z: number, dx: number, dz: number, bend: number) => {
    const out: [number, number][] = [];
    let h = Math.atan2(dx, dz);
    for (let s = 0; s < 4000 && Math.hypot(x, z) < REACH; s += STEP) {
      // a lazy meander on top of the bend
      h += (s < 330 ? bend * Math.min(1, s / 60) : 0) * STEP + Math.sin(s / 90) * 0.006;
      x += Math.sin(h) * STEP;
      z += Math.cos(h) * STEP;
      out.push([x, z]);
    }
    return out;
  };
  raw.push(...away(A.x - a.x * edge, A.z - a.z * edge, -a.x, -a.z, bends[0]).reverse());
  for (let k = -edge; k <= edge; k += STEP) raw.push([A.x + a.x * k, A.z + a.z * k]);
  // inside the loop: one smooth curve from the jump to the bridge
  const p0 = [A.x + a.x * edge, A.z + a.z * edge];
  const p3 = [B.x + b.x * edge, B.z + b.z * edge];
  const k = Math.hypot(p3[0] - p0[0], p3[1] - p0[1]) * 0.42;
  const p1 = [p0[0] + a.x * k, p0[1] + a.z * k];
  const p2 = [p3[0] + b.x * k, p3[1] + b.z * k];
  for (let i = 1; i < 100; i++) {
    const t = i / 100;
    const u = 1 - t;
    raw.push([0, 1].map((c) => u * u * u * p0[c] + 3 * u * u * t * p1[c] + 3 * u * t * t * p2[c] + t * t * t * p3[c]) as [number, number]);
  }
  for (let q = edge; q >= -edge; q -= STEP) raw.push([B.x + b.x * q, B.z + b.z * q]);
  raw.push(...away(B.x - b.x * edge, B.z - b.z * edge, -b.x, -b.z, bends[1]));

  // evenly spaced
  const pts: RiverPoint[] = [];
  let left = 0;
  for (let i = 0; i + 1 < raw.length; i++) {
    const [x0, z0] = raw[i];
    const [x1, z1] = raw[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    for (; left < len; left += STEP) pts.push({ x: x0 + ((x1 - x0) * left) / len, z: z0 + ((z1 - z0) * left) / len, w: WIDE, tx: 0, tz: 0 });
    left -= len;
  }
  for (let i = 0; i < pts.length; i++) {
    const p = pts[Math.max(0, i - 1)];
    const q = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    pts[i].tx = (q.x - p.x) / l;
    pts[i].tz = (q.z - p.z) / l;
    // narrower where the road crosses: its banks stand a little outside the edges of the gap
    const near = Math.min(Math.hypot(pts[i].x - A.x, pts[i].z - A.z), Math.hypot(pts[i].x - B.x, pts[i].z - B.z));
    const t = Math.max(0, Math.min(1, (near - edge) / 60));
    pts[i].w = RIVER_HALF + 3 + (WIDE - RIVER_HALF - 3) * t * t * (3 - 2 * t) + Math.sin(i * 0.13) * 2.5 * t;
  }
  return pts;
}

/** the river of a track (empty: it has none) */
export const riverOf = (track: Track, river: { bridge: number; bends: [number, number] } | undefined): RiverPoint[] =>
  track.gap && river ? riverCourse(track, river.bridge, river.bends) : [];
