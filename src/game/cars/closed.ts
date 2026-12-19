/*
 * Closed cars: GT racers, rally cars, road-based hypercars and the closed sports prototypes of the
 * past (Group C, GT40). Each one is a lofted body with wheel arches cut out, a glasshouse with real
 * window openings, an interior seen through the glass (seats, wheel, dashboard, roll cage) and its
 * own details. Measurements are the real car's: length, width, height, wheelbase, tyre sizes.
 */
import * as THREE from 'three';
import {
  type Axle,
  Body,
  type Bin,
  Cabin,
  type CabinSpec,
  CARBON,
  type Col,
  type Ctx,
  F,
  GLOSS,
  HALF,
  INTERIOR,
  K,
  type Layer,
  type Layout,
  type Mapper,
  PI,
  type PipeLook,
  type Pt,
  ellipse,
  T,
  TRIM,
  V,
  WELL,
  type WheelLook,
  type WheelSet,
  canards,
  carve,
  numberOn,
  type NumStyle,
  ends,
  exhaustTips,
  insetPoly,
  lampOn,
  livery,
  mirrors,
  mudflaps,
  outlineOn,
  peel,
  pipe,
  plateUnder,
  rearWing,
  roundPoly,
  segs,
  shapeOn,
  sidePlate,
  sides,
  tops,
  tube,
  wells,
} from './core';
import { type Interior, cabinInside, cabinOpening, seatUnder, underGlass } from './cockpit';

export interface ClosedSpec {
  length: number;
  width: number;
  front: WheelSet;
  rear: WheelSet;
  /** arch radius = tyre radius + gap; arch centre = axle height + lift */
  gap: number;
  lift: number;
  /** rear wheels hidden behind spats (no arch cut out) */
  spats?: boolean;
  /** the nose carries on from the lower edge of the windscreen (see lmp): no cowl in front of it */
  keel?: boolean;
  /** z, yb, ym, yt, w, wt, wb, nt, nb */
  body: number[][];
  cabin: CabinSpec;
  wheel: WheelLook;
  rearWheel?: Partial<WheelLook>;
  /** brake caliper colour (false: none visible) */
  calipers?: string | false;
  interior: Interior;
  /** race number on the doors: height, station and size */
  door: [number, number, number];
  livery?: (ctx: Ctx) => Layer[];
  details: (ctx: Ctx, b: Body, c: Cabin, s: ClosedSpec, paint: (geo: THREE.BufferGeometry, bin?: Bin) => void) => void;
}

/** gives a geometry the paint colour, ready for the livery */
export function painted(geo: THREE.BufferGeometry, col: Col) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  const c = new THREE.Color(col);
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) {
    a[i] = c.r;
    a[i + 1] = c.g;
    a[i + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

export function closedCar(ctx: Ctx, spec: ClosedSpec): Layout {
  const { kit } = ctx;
  const axles: Axle[] = [spec.front, spec.rear]
    .filter((_, i) => i === 0 || !spec.spats)
    .map((a) => ({ z: a.z, y: a.r + spec.lift, R: a.r + spec.gap }));
  const b = new Body(spec.body, axles);
  const cab = new Cabin(spec.cabin, b);
  const c = spec.cabin;
  const layers = spec.livery?.(ctx) ?? [];
  /** painted part with the livery on it */
  const paint = (geo: THREE.BufferGeometry, bin: Bin = 'paint') => kit.add(bin, livery(painted(geo, ctx.paint), ctx.paint, layers), null);

  // ---- the driver's place, then the body with the cabin cut open under the glasshouse
  let bottom = Infinity;
  for (let z = b.z0; z <= b.z1; z += 0.1) bottom = Math.min(bottom, b.sec(z).yb);
  const floor = bottom + 0.06;
  const seat = seatUnder(ctx, cab, spec.interior, floor);
  const open = cabinOpening(cab, seat);
  const under = underGlass(cab, !spec.keel);
  // bare are the wheel wells and what looks down to the road
  const grey = new THREE.Color();
  const { skin, bare } = peel(b.geometry((_x, _y, _z, ny, well) => grey.setScalar(well ? 0 : THREE.MathUtils.clamp(0.5 + (ny + 0.62) * 2, 0, 1))), ctx.paint);
  const [dy, dz, ds] = doorNumber(b, spec.door, ctx.num.style);
  numberOn(ctx, skin, 'left', dz, dy, ds);
  numberOn(ctx, skin, 'right', dz, dy, ds);
  // the opening first: what is left around it under the glass is dull and dark like a dashboard
  const scuttle = (g: THREE.BufferGeometry) => kit.add('matte', g, INTERIOR);
  kit.add('paint', carve(carve(livery(skin, ctx.paint, layers), open.cuts), under, scuttle), null);
  kit.add('matte', carve(bare, open.cuts), null);

  // ---- glasshouse, from station to station: all parts between two stations share their steps along the car,
  // so they meet without gaps
  const frameDark = c.frameColor === 'dark';
  const top = c.corner - c.frame;
  const over = c.corner + c.frame;
  const gr = c.glassRear ?? cab.zb;
  type At = (z: number) => number;
  type Put = (g: THREE.BufferGeometry) => void;
  const sill: At = (z) => cab.sill(z);
  const frame: Put = (g) => (frameDark ? kit.add('paint', g, GLOSS) : c.frameColor === 'chrome' ? kit.add('chrome', g, null) : paint(g));
  const roof: Put = (g) => (c.roof === 'dark' ? kit.add('paint', g, GLOSS) : c.roof === 'accent' ? kit.add('paint', g, ctx.accent) : paint(g));
  const deck: Put = (g) => (c.deck === 'dark' ? kit.add('paint', g, GLOSS) : paint(g));
  const glass: Put = (g) => kit.add('glass', g, null);
  /** a part of the glasshouse; solid ones get a lining, a little wider (the seal of the window beside it) */
  const part = (put: Put, za: number, zb: number, lo: At, hi: At, n: number) => {
    put(cab.patch(za, zb, lo, hi, 0, 0.08, 0.13, n));
    if (put !== glass) kit.add('interior', cab.patch(za - 0.012, zb + 0.012, (z) => lo(z) - 0.02, (z) => hi(z) + 0.02, -0.014, 0.16, 0.3), null);
  };
  const both = (put: Put, za: number, zb: number, lo: At, hi: At, n: number) => {
    part(put, za, zb, lo, hi, n);
    part(put, za, zb, (z) => PI - hi(z), (z) => PI - lo(z), n);
  };
  const stations = [cab.zb, cab.zf, ...c.side, ...c.posts.flatMap(([z, w]) => [z - w, z + w]), gr, c.roofRear, c.roofFront]
    .sort((p, q) => p - q)
    .filter((z, i, all) => z >= cab.zb && z <= cab.zf && (i === 0 || z - all[i - 1] > 1e-6));
  for (let i = 0; i + 1 < stations.length; i++) {
    const [za, zb] = [stations[i], stations[i + 1]];
    const z = (za + zb) / 2;
    const side = z < c.side[0] ? paint : z > c.side[1] || c.posts.some(([pz, w]) => Math.abs(z - pz) < w) ? frame : glass;
    both(paint, za, zb, K(0), sill, 3);
    both(side, za, zb, sill, K(top), segs(6, 4));
    both(frame, za, zb, K(top), K(over), 2);
    part(z > c.roofFront ? glass : z > c.roofRear ? (c.roof === 'glass' ? glass : roof) : z > gr ? glass : deck, za, zb, K(over), K(PI - over), segs(12, 8));
  }
  // the ends of the glasshouse go down to the body: the windscreen to its cowl, the tail of a canopy onto the deck
  if (!spec.keel) {
    const go = (put: Put, lo: number, hi: number, n: number) => {
      put(cab.apron(lo, hi, n));
      if (put !== glass) kit.add('interior', cab.apron(lo - 0.02, hi + 0.02, n, -0.014), null);
    };
    const s0 = cab.sill(cab.zf);
    const low = cab.zf > c.side[1] ? frame : glass;
    for (const s of [1, -1]) {
      const at = (put: Put, lo: number, hi: number, n: number) => (s > 0 ? go(put, lo, hi, n) : go(put, PI - hi, PI - lo, n));
      at(paint, 0, s0, 3);
      at(low, s0, top, segs(6, 4));
      at(frame, top, over, 2);
    }
    go(glass, over, PI - over, segs(12, 8));
    cowl(b, cab, c.frameColor === 'paint' ? paint : null, (g) => kit.add('matte', g, TRIM));
  }
  closeTail(b, cab, deck);
  wipers(ctx, cab, spec.interior.passenger ? 'pair' : 'one');

  const L: Layout = {
    length: spec.length,
    width: spec.width,
    front: spec.front,
    rear: spec.rear,
    wheel: spec.wheel,
    rearWheel: spec.rearWheel,
    seat,
    calipers: spec.calipers ?? true,
  };
  wells(ctx, L, spec.spats ? [axles[0], { z: spec.rear.z, y: spec.rear.r + spec.lift, R: spec.rear.r + spec.gap }] : axles, bottom);
  cabinInside(ctx, b, cab, spec.interior, seat, open, floor, spec.front.track - spec.front.w / 2 - 0.07);
  // parts that reach in under the windscreen are dark there like the scuttle they lie on
  spec.details(ctx, b, cab, spec, (g, bin = 'paint') => kit.add(bin, carve(livery(painted(g, ctx.paint), ctx.paint, layers), under, scuttle), null));
  return L;
}

/**
 * Where the number goes on a door: as drawn, but lower or smaller if it would reach onto the shoulder of the body
 * or under its sill, where a flat sign seen from the side is pulled long.
 */
function doorNumber(b: Body, [y, z, size]: [number, number, number], style: NumStyle): [number, number, number] {
  /** half the height of the sign (see numberTexture) at the distance s from its middle, for the size 1 */
  const half = (s: number) => (style === 'panel' ? (Math.abs(s) < 0.43 ? 0.37 : 0) : Math.sqrt(Math.max(0, 0.46 ** 2 - s * s)));
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  /** how far the flank goes up (dir 1) or down (-1) at a station before it turns away from the eye */
  const flank = (at: number, dir: number) => {
    let e = b.point(at, 0, p).y;
    for (let th = 0.02; th < HALF && b.normal(at, th * dir, n).x > 0.74; th += 0.02) e = b.point(at, th * dir, p).y;
    return e;
  };
  for (let k = size; ; k *= 0.96) {
    let lo = -Infinity;
    let hi = Infinity;
    for (let s = -0.45; s <= 0.4501; s += 0.09) {
      lo = Math.max(lo, flank(z + s * k, -1) + half(s) * k);
      hi = Math.min(hi, flank(z + s * k, 1) - half(s) * k);
    }
    if (lo <= hi || k < size * 0.6) return [Math.max(lo, Math.min(hi, y)), z, k];
  }
}

/**
 * The cowl: from the lower edge of the windscreen down onto the bonnet. Dark with a lip on the glass, or part of
 * the bodywork (`paint`) with a thin rubber seal along the glass.
 */
function cowl(b: Body, cab: Cabin, paint: ((g: THREE.BufferGeometry) => void) | null, dark: (g: THREE.BufferGeometry) => void) {
  const n = segs(32, 16);
  const nv = 5;
  const lo = cab.sill(cab.zf) * 0.6;
  const pos: number[] = [];
  const idx: number[] = [];
  const edge: THREE.Vector3[] = [];
  for (let j = 0; j <= n; j++) {
    const th = lo + ((PI - 2 * lo) * j) / n;
    const p = cab.nose(th, 1);
    if (cab.run(th) > 0.012) edge.push(p.clone().setY(p.y + 0.002));
    const gap = Math.max(0, p.y - b.topY(p.z, p.x));
    const len = paint ? 0.03 + gap * 3 : 0.04 + gap * 1.8;
    for (let i = 0; i <= nv; i++) {
      const t = i / nv;
      const z = p.z + len * t;
      pos.push(p.x, b.topY(z, p.x) + gap * (1 - t * t * (3 - 2 * t)) + (i === nv ? -0.001 : 0.005), z);
      if (j < n && i < nv) {
        const a = j * (nv + 1) + i;
        idx.push(a, a + nv + 1, a + 1, a + 1, a + nv + 1, a + nv + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  (paint ?? dark)(g);
  if (edge.length > 2) dark(tube(edge, paint ? 0.006 : 0.011, n, 5));
}

/** windscreen wipers: one, parked upright in the middle (racing cars), or a pair lying along the foot of the glass */
function wipers(ctx: Ctx, cab: Cabin, kind: 'one' | 'pair') {
  const n = new THREE.Vector3();
  const on = (k: number, th: number, off: number) => {
    const z = THREE.MathUtils.lerp(cab.zf, cab.c.roofFront, k);
    return cab.point(z, th).addScaledVector(cab.normal(z, th, n), off);
  };
  const line = (a: [number, number], b: [number, number], off: number, r: number, steps = 6) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= steps; i++) pts.push(on(a[0] + ((b[0] - a[0]) * i) / steps, a[1] + ((b[1] - a[1]) * i) / steps, off));
    ctx.kit.add('matte', tube(pts, r, steps * 2, 5), '#17181b');
  };
  if (kind === 'one') {
    line([0.04, HALF + 0.05], [0.46, HALF + 0.03], 0.03, 0.008, 4);
    line([0.1, HALF + 0.03], [0.82, HALF + 0.03], 0.012, 0.007);
  } else
    for (const d of [0.42, -0.2]) {
      line([0.03, HALF + d], [0.13, HALF + d - 0.34], 0.028, 0.007, 4);
      line([0.07, HALF + d - 0.04], [0.17, HALF + d - 0.62], 0.012, 0.006);
    }
}

/** skirt from the rear end of the glasshouse down to the body */
function closeTail(b: Body, cab: Cabin, put: (g: THREE.BufferGeometry) => void) {
  const z = cab.zb;
  const nu = segs(20, 12);
  const nv = 4;
  const pos: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  for (let j = 0; j <= nu; j++) {
    cab.point(z, (PI * j) / nu, p);
    const gap = Math.max(0, p.y - b.topY(z, p.x));
    const run = 0.02 + gap * 1.3;
    const y1 = b.topY(z - run, p.x) - 0.01;
    for (let i = 0; i <= nv; i++) {
      const t = i / nv;
      pos.push(p.x, p.y + (Math.min(p.y, y1) - p.y) * (1 - (1 - t) ** 1.6), z - run * t);
      if (i < nv && j < nu) {
        const a = j * (nv + 1) + i;
        idx.push(a, a + 1, a + nv + 1, a + 1, a + nv + 2, a + nv + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  put(g);
}

// ------------------------------------------------------------------------------------------ helpers
/** angle on a section where the half-width is x (upper quarter) */
export const th = (b: Body, z: number, x: number) => {
  const s = b.sec(z);
  let lo = 0;
  let hi = HALF;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    const p = b.point(z, m);
    if (p.x > x) lo = m;
    else hi = m;
  }
  void s;
  return (lo + hi) / 2;
};

/** a light / vent band across the tail or nose following the end surface */
export function endBand(ctx: Ctx, b: Body, x0: number, x1: number, y0: number, y1: number, front: boolean, bin: Bin, col: Col | null, off = 0.008, nx = 18, ny = 2) {
  ctx.kit.add(bin, b.ribbon(x0, x1, y0, y1, front, off, nx, ny), col);
}

/** vent or grille: a dark opening with n slats across it (slats along u, or along v) */
export function ventOn(ctx: Ctx, maps: Mapper[], pts: Pt[], n: number, along: 'u' | 'v', slat: Col, o: { w?: number; col?: Col } = {}) {
  shapeOn(ctx, maps, pts, 'matte', o.col ?? WELL, 0.005);
  const swap = along === 'v';
  const P = swap ? pts.map(([u, v]) => [v, u] as Pt) : pts;
  const vs = P.map((p) => p[1]);
  const v0 = Math.min(...vs);
  const v1 = Math.max(...vs);
  const w = o.w ?? ((v1 - v0) / n) * 0.4;
  for (let i = 0; i < n; i++) {
    const v = v0 + ((v1 - v0) * (i + 0.5)) / n;
    const xs: number[] = [];
    for (let k = 0; k < P.length; k++) {
      const a = P[k];
      const b = P[(k + 1) % P.length];
      if (a[1] !== b[1] && (a[1] - v) * (b[1] - v) <= 0) xs.push(a[0] + ((b[0] - a[0]) * (v - a[1])) / (b[1] - a[1]));
    }
    if (xs.length < 2) continue;
    const u0 = Math.min(...xs) + 0.004;
    const u1 = Math.max(...xs) - 0.004;
    let r: Pt[] = [
      [u0, v - w / 2],
      [u1, v - w / 2],
      [u1, v + w / 2],
      [u0, v + w / 2],
    ];
    if (swap) r = r.map(([a, b]) => [b, a]);
    // slats in the body colour take its gloss; dark ones are satin so they don't mirror the sky
    shapeOn(ctx, maps, r, slat === ctx.paint ? 'paint' : 'matte', slat, 0.009);
  }
}

/** diffuser: a dark opening low on the tail with fins standing out of it */
export function diffuser(ctx: Ctx, b: Body, o: { x: number; y0: number; y1: number; fins: number[]; depth?: number; col?: Col }) {
  const tail = [b.endAt(false)];
  shapeOn(ctx, tail, [[-o.x, o.y0], [o.x, o.y0], [o.x * 0.92, o.y1], [-o.x * 0.92, o.y1]], 'matte', WELL);
  const zt = b.z0;
  const d = o.depth ?? 0.07;
  for (const x of o.fins)
    for (const s of [-1, 1])
      sidePlate(
        ctx,
        [
          [zt + 0.2, 0.08],
          [zt - d, 0.08],
          [zt - d, o.y0 + 0.03],
          [zt + 0.2, o.y1],
        ],
        s * x,
        0.014,
        o.col ?? CARBON,
        'carbon',
      );
}

/** sun strip across the top of the windscreen */
export function banner(ctx: Ctx, cab: Cabin, col: Col, depth = 0.15) {
  const c = cab.c;
  ctx.kit.add('paint', cab.patch(c.roofFront, c.roofFront + depth, K(c.corner + c.frame), K(PI - c.corner - c.frame), 0.004), col);
}

/** a small lofted part (scoop, pod, fairing) with the same section keys as a body, moved by m */
export function pod(ctx: Ctx, keys: number[][], col: Col, bin: Bin = 'paint', m?: THREE.Matrix4) {
  const p = new Body(keys);
  ctx.kit.add(bin, p.geometry(() => col), null, m);
  return p;
}
/** a mapper moved sideways by dx */
export const shifted = (m: Mapper, dx: number): Mapper => (u, v, p, n) => {
  m(u - dx, v, p, n);
  p.x += dx;
};

/** air scoop on a surface whose height along the car is y(z), centred at x: the opening faces forward at z1 */
export function scoop(ctx: Ctx, y: (z: number) => number, o: { z0: number; z1: number; w: number; h: number; col: Col; x?: number }) {
  const zm = (o.z0 + o.z1) / 2;
  const x = o.x ?? 0;
  const p = pod(
    ctx,
    [
      [o.z0, y(o.z0) - 0.05, y(o.z0) - 0.03, y(o.z0) + 0.012, o.w * 0.55, o.w * 0.45, o.w * 0.55, 4, 3],
      [zm, y(zm) - 0.05, y(zm) + o.h * 0.3, y(zm) + o.h * 0.9, o.w * 0.95, o.w * 0.8, o.w * 0.95, 5, 3],
      [o.z1, y(o.z1) - 0.05, y(o.z1) + o.h * 0.35, y(o.z1) + o.h, o.w, o.w * 0.85, o.w, 6, 3],
    ],
    o.col,
    'paint',
    x ? T(x, 0, 0) : undefined,
  );
  const y1 = y(o.z1);
  const open = roundPoly([[x - o.w + 0.025, y1 + 0.02], [x + o.w - 0.025, y1 + 0.02], [x + o.w - 0.03, y1 + o.h - 0.02], [x - o.w + 0.03, y1 + o.h - 0.02]], 0.015);
  shapeOn(ctx, [shifted(p.endAt(true), x)], open, 'matte', WELL, 0.004);
  return p;
}

/** exhaust pipes with their mouths at (x, y, z), pointing backwards and up by `tilt` */
export function pipes(ctx: Ctx, xs: number[], y: number, z: number, r: number, tilt = 0, o: PipeLook = {}) {
  for (const x of xs) pipe(ctx, V(x, y, z), V(0, Math.sin(tilt), -Math.cos(tilt)), r, o);
}

/** a dark cut-out in the bumper round a pipe */
function cutOut(ctx: Ctx, b: Body, pts: Pt[]) {
  shapeOn(ctx, [b.endAt(false)], pts, 'matte', WELL, 0.007);
}

/**
 * Outlets in both flanks: a pipe cut level with the body in a dark recess, the gas leaves outwards and
 * `back` radians towards the tail. `out`: how far the pipe stands out, `shield`: the heat shield round it.
 */
export function sideExits(ctx: Ctx, b: Body, z: number, y: number, r: number, o: PipeLook & { back?: number; out?: number; shield?: [Bin, Col | null] } = {}) {
  const back = o.back ?? 0.5;
  const ru = r * (o.wide ?? 1) / Math.cos(back) + 0.018;
  if (o.shield) shapeOn(ctx, sides(b), roundPoly(rect(z - ru - 0.05, y - r - 0.04, z + ru + 0.08, y + r + 0.045), 0.04), ...o.shield, 0.005);
  shapeOn(ctx, sides(b), ellipse(z, y, ru, r + 0.018, 22), 'matte', WELL, 0.009);
  for (const s of [-1, 1]) pipe(ctx, V(s * (b.halfWidth(z, y) + (o.out ?? 0.016)), y, z), V(s * Math.cos(back), 0, -Math.sin(back)), r, { flush: true, ...o });
}

/** engine air scoop on the roof */
export const roofScoop = (ctx: Ctx, c: Cabin, o: { z0: number; z1: number; w: number; h: number; col: Col }) => scoop(ctx, (z) => c.sec(z).yt, o);

/** rally kit: mud flaps behind the wheels and the roof vent for the crew */
export function rallyKit(ctx: Ctx, c: Cabin, s: ClosedSpec, flap: Col, vent: [number, number]) {
  mudflaps(ctx, { front: s.front, rear: s.rear }, flap, 0.3);
  roofScoop(ctx, c, { z0: vent[0], z1: vent[1], w: 0.1, h: 0.045, col: ctx.paint });
}

/** rectangle in a view */
export const rect = (u0: number, v0: number, u1: number, v1: number): Pt[] => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];

export const SPECS: Record<string, ClosedSpec> = {};

// ================================================================== GT racing
// Audi R8 LMS GT3 evo II: 4599 × 1997 × 1171 mm, wheelbase 2650, 5.2 V10 behind the cabin.
// Singleframe grille between slim LED lamps, louvred wings, carbon sideblades, swan-neck wing.
SPECS.r8lms = {
  length: 4.6,
  width: 2.0,
  front: { z: 1.22, r: 0.34, w: 0.3, track: 0.84 },
  rear: { z: -1.43, r: 0.355, w: 0.31, track: 0.835 },
  gap: 0.05,
  lift: 0.02,
  body: [
    // z, yb, ym, yt, w, wt, wb, nt, nb, dip, dip width
    [-2.3, 0.16, 0.6, 0.95, 0.93, 0.86, 0.9, 8, 8],
    [-2.2, 0.13, 0.62, 0.99, 0.97, 0.88, 0.95, 7, 8],
    [-1.43, 0.1, 0.66, 1.0, 0.998, 0.9, 0.97, 6, 8, 0.04, 0.62],
    [-0.75, 0.09, 0.6, 0.93, 0.955, 0.83, 0.93, 6, 8],
    [0.2, 0.09, 0.55, 0.86, 0.94, 0.82, 0.92, 6, 8],
    [0.85, 0.09, 0.56, 0.82, 0.96, 0.86, 0.93, 6, 8, 0.04, 0.6],
    [1.22, 0.09, 0.56, 0.8, 0.998, 0.9, 0.96, 7, 8, 0.08, 0.62],
    [1.75, 0.09, 0.45, 0.68, 0.98, 0.86, 0.95, 6, 8, 0.06, 0.62],
    [2.1, 0.1, 0.33, 0.55, 0.93, 0.8, 0.9, 5, 8, 0.03, 0.6],
    [2.3, 0.12, 0.27, 0.45, 0.86, 0.72, 0.84, 4.5, 7],
  ],
  cabin: {
    keys: [
      [-2.05, 0.99, 0.62, 0.5, 5],
      [-1.45, 1.04, 0.7, 0.55, 5],
      [-0.95, 1.1, 0.74, 0.58, 5],
      [-0.45, 1.16, 0.76, 0.6, 4.6],
      [0.0, 1.17, 0.76, 0.61, 4.4],
      [0.35, 1.13, 0.76, 0.6, 4.4],
      [0.7, 1.0, 0.75, 0.58, 4.4],
      [1.0, 0.86, 0.72, 0.55, 4.4],
    ],
    roofFront: 0.32,
    roofRear: -0.6,
    glassRear: -1.0,
    side: [-0.55, 0.95],
    posts: [],
    corner: 0.85,
    frame: 0.08,
    sill: 0.05,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'dark',
  },
  wheel: { rim: 'center', color: '#1c1d22', lip: '#2b2d33', cap: '#e11d2e', tire: 'slick' },
  calipers: '#dc2626',
  interior: { side: 1, seat: [0.38, 0.3, -0.24], lean: 0.38, wheel: 'gt', cage: '#d7d9de', belt: '#d1191c' },
  door: [0.58, 0.2, 0.55],
  livery: (ctx) => [
    { f: F.below(0.24), col: CARBON },
    { f: F.and(F.under(-0.9, 0.95, 1.4, 0.35), F.over(-0.9, 0.62, 1.4, 0.12)), col: ctx.accent },
  ],
  details: (ctx, b, c) => {
    const nose = [b.endAt(true)];
    const tail = [b.endAt(false)];
    // Singleframe grille, side intakes, LED lamps, splitter and dive planes
    const grille = roundPoly([[-0.38, 0.35], [0.38, 0.35], [0.48, 0.25], [0.42, 0.12], [-0.42, 0.12], [-0.48, 0.25]], 0.03);
    shapeOn(ctx, nose, grille, 'matte', WELL);
    outlineOn(ctx, nose, grille, 0.018, 'paint', GLOSS);
    shapeOn(ctx, ends(b, true), roundPoly([[0.54, 0.3], [0.8, 0.35], [0.85, 0.19], [0.62, 0.13], [0.53, 0.2]], 0.03), 'matte', WELL);
    lampOn(ctx, ends(b, true), roundPoly([[0.5, 0.41], [0.82, 0.47], [0.87, 0.43], [0.56, 0.37]], 0.015), 'head', 0.012);
    plateUnder(ctx, b, { y: 0.06, z0: 1.6, z1: b.z1 - 0.04, out: 0.025, front: 0.08 });
    canards(ctx, b, 2.12, [0.19, 0.29]);
    // louvres over the front wheels and the radiator outlet in the bonnet
    ventOn(ctx, tops(b), [[0.6, 0.92], [0.9, 0.95], [0.9, 1.5], [0.62, 1.45]], 6, 'u', '#2a2c31');
    ventOn(ctx, [b.topAt()], roundPoly([[-0.36, 1.38], [0.36, 1.38], [0.3, 1.74], [-0.3, 1.74]], 0.04), 5, 'u', CARBON);
    // sideblades: carbon blade round the intake ahead of the rear wheels
    const blade: Pt[] = [[-0.98, 0.17], [-0.6, 0.17], [-0.5, 0.82], [-0.8, 0.85]];
    shapeOn(ctx, sides(b), blade, 'carbon', CARBON);
    shapeOn(ctx, sides(b), insetPoly(blade, 0.045), 'matte', WELL, 0.009);
    mirrors(ctx, c, 0.72, CARBON);
    // engine cover vents, tail: mesh panel, slim lamps, rain light, exhausts, diffuser, wing
    ventOn(ctx, [c.topAt()], [[-0.42, -1.85], [0.42, -1.85], [0.46, -1.15], [-0.46, -1.15]], 7, 'u', CARBON);
    const mesh: Pt[] = [[-0.84, 0.78], [0.84, 0.78], [0.88, 0.5], [-0.88, 0.5]];
    ventOn(ctx, tail, mesh, 5, 'u', '#2a2c31', { w: 0.012 });
    outlineOn(ctx, tail, mesh, 0.02, 'paint', GLOSS);
    lampOn(ctx, ends(b, false), roundPoly([[0.46, 0.87], [0.86, 0.89], [0.9, 0.82], [0.5, 0.82]], 0.012), 'tail', 0.01);
    lampOn(ctx, tail, [[-0.05, 0.42], [0.05, 0.42], [0.05, 0.47], [-0.05, 0.47]], 'tail', 0.008);
    for (const x of [-0.3, 0.3]) cutOut(ctx, b, ellipse(x, 0.61, 0.075, 0.075, 20));
    exhaustTips(ctx, b, [-0.3, 0.3], 0.61, 0.052, { out: 0.03 });
    diffuser(ctx, b, { x: 0.78, y0: 0.17, y1: 0.36, fins: [0.2, 0.45, 0.7] });
    rearWing(ctx, {
      span: 1.86,
      chord: 0.36,
      y: 1.17,
      z: -2.2,
      pitch: 0.2,
      mount: 'swan',
      strutX: 0.32,
      deck: () => c.sec(-1.72).yt,
      col: CARBON,
      bin: 'carbon',
      plate: { h: 0.28, len: 0.46, dy: -0.04, dz: -0.04 },
      plateCol: CARBON,
    });
    banner(ctx, c, GLOSS);
  },
};

// Mercedes-Benz CLK GTR (1997): 4855 × 1950 × 1164 mm, wheelbase 2670, 6.0 V12 behind the cabin.
// The CLK's face (slatted grille between twin oval lamps), roof intake, wing on pylons.
SPECS.clkgtr = {
  length: 4.86,
  width: 1.95,
  front: { z: 1.23, r: 0.335, w: 0.3, track: 0.81 },
  rear: { z: -1.44, r: 0.35, w: 0.34, track: 0.8 },
  gap: 0.05,
  lift: 0.02,
  body: [
    [-2.43, 0.17, 0.55, 0.88, 0.9, 0.84, 0.88, 8, 8],
    [-2.3, 0.13, 0.58, 0.93, 0.95, 0.88, 0.93, 7, 8],
    [-1.44, 0.1, 0.62, 0.97, 0.975, 0.9, 0.95, 6, 8, 0.05, 0.6],
    [-0.7, 0.09, 0.56, 0.9, 0.93, 0.82, 0.91, 6, 8],
    [0.2, 0.09, 0.52, 0.82, 0.9, 0.8, 0.88, 6, 8],
    [0.85, 0.09, 0.53, 0.8, 0.94, 0.84, 0.92, 6, 8, 0.05, 0.6],
    [1.23, 0.09, 0.53, 0.8, 0.975, 0.88, 0.95, 6, 8, 0.1, 0.62],
    [1.85, 0.1, 0.42, 0.66, 0.95, 0.84, 0.93, 6, 8, 0.08, 0.6],
    [2.25, 0.11, 0.31, 0.52, 0.88, 0.76, 0.86, 5, 8, 0.04, 0.6],
    [2.43, 0.13, 0.27, 0.44, 0.8, 0.68, 0.78, 4.5, 7],
  ],
  cabin: {
    keys: [
      [-2.1, 0.95, 0.6, 0.48, 5],
      [-1.5, 1.0, 0.68, 0.54, 5],
      [-0.95, 1.06, 0.72, 0.57, 5],
      [-0.45, 1.1, 0.74, 0.59, 4.6],
      [0.05, 1.11, 0.74, 0.6, 4.4],
      [0.4, 1.07, 0.74, 0.59, 4.4],
      [0.75, 0.95, 0.73, 0.57, 4.4],
      [1.05, 0.82, 0.7, 0.54, 4.4],
    ],
    roofFront: 0.35,
    roofRear: -0.6,
    glassRear: -1.0,
    side: [-0.5, 0.98],
    posts: [],
    corner: 0.85,
    frame: 0.08,
    sill: 0.05,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'paint',
  },
  wheel: { rim: 'center', color: '#c9ccd2', lip: '#9aa0a8', cap: '#1b1d22', tire: 'slick' },
  calipers: '#c8102e',
  interior: { side: 1, seat: [0.36, 0.28, -0.22], lean: 0.4, wheel: 'gt', cage: '#c3c7cc', belt: '#1f2937' },
  door: [0.56, 0.15, 0.55],
  livery: (ctx) => [
    { f: F.below(0.22), col: CARBON },
    { f: F.stripe(F.below(0.6), 0.035), col: ctx.accent },
  ],
  details: (ctx, b, c) => {
    const nose = [b.endAt(true)];
    // slatted grille with the round badge, twin oval lamps under clear covers, lower intake
    const grille = roundPoly([[-0.2, 0.36], [0.2, 0.36], [0.17, 0.2], [-0.17, 0.2]], 0.03);
    ventOn(ctx, nose, grille, 4, 'u', '#c9ccd2', { w: 0.012 });
    outlineOn(ctx, nose, grille, 0.016, 'chrome', null);
    shapeOn(ctx, nose, ellipse(0, 0.28, 0.045, 0.045, 16), 'chrome', null, 0.012);
    shapeOn(ctx, nose, roundPoly([[-0.62, 0.18], [0.62, 0.18], [0.56, 0.115], [-0.56, 0.115]], 0.02), 'matte', WELL);
    shapeOn(ctx, ends(b, true), roundPoly([[0.3, 0.36], [0.74, 0.4], [0.76, 0.48], [0.34, 0.45]], 0.04), 'paint', GLOSS, 0.005);
    shapeOn(ctx, ends(b, true), ellipse(0.43, 0.415, 0.07, 0.04, 16), 'head', null, 0.009);
    shapeOn(ctx, ends(b, true), ellipse(0.62, 0.43, 0.075, 0.04, 16), 'head', null, 0.009);
    plateUnder(ctx, b, { y: 0.06, z0: 1.7, z1: b.z1 - 0.04, out: 0.02, front: 0.07 });
    canards(ctx, b, 2.25, [0.2]);
    // radiator outlets in the bonnet, side intakes behind the doors, roof intake
    ventOn(ctx, tops(b), roundPoly([[0.1, 1.45], [0.42, 1.42], [0.44, 1.85], [0.12, 1.88]], 0.03), 5, 'u', '#2a2c31');
    const intake = roundPoly([[-1.0, 0.24], [-0.52, 0.24], [-0.46, 0.6], [-0.92, 0.62]], 0.04);
    shapeOn(ctx, sides(b), intake, 'matte', WELL);
    outlineOn(ctx, sides(b), intake, 0.02, 'paint', GLOSS);
    mirrors(ctx, c, 0.75, ctx.paint);
    roofScoop(ctx, c, { z0: -0.7, z1: 0.05, w: 0.16, h: 0.12, col: ctx.paint });
    // engine cover louvres; tail: mesh, lamps, exhausts, diffuser, wing on two pylons
    ventOn(ctx, [c.topAt()], rect(-0.4, -1.95, 0.4, -1.2), 6, 'u', '#2a2c31');
    const tail = [b.endAt(false)];
    ventOn(ctx, tail, rect(-0.8, 0.45, 0.8, 0.74), 4, 'u', '#2a2c31', { w: 0.012 });
    lampOn(ctx, ends(b, false), roundPoly([[0.52, 0.8], [0.86, 0.8], [0.88, 0.7], [0.56, 0.7]], 0.02), 'tail');
    lampOn(ctx, tail, rect(-0.05, 0.38, 0.05, 0.42), 'tail', 0.008);
    for (const x of [-0.55, 0.55]) cutOut(ctx, b, ellipse(x, 0.36, 0.088, 0.06, 20));
    exhaustTips(ctx, b, [-0.55, 0.55], 0.36, 0.042, { out: 0.03, wide: 1.6 });
    diffuser(ctx, b, { x: 0.74, y0: 0.15, y1: 0.29, fins: [0.22, 0.5] });
    rearWing(ctx, { span: 1.8, chord: 0.36, y: 1.12, z: -2.22, pitch: 0.16, mount: 'struts', strutX: 0.42, deck: (x) => b.topY(-2.2, x), col: ctx.paint, plate: { h: 0.26, len: 0.44, dy: -0.04 }, plateCol: GLOSS, strutCol: GLOSS });
    banner(ctx, c, GLOSS);
  },
};

// McLaren F1 GTR (1995): 4287 × 1820 × 1140 mm, wheelbase 2718, BMW 6.1 V12. Central driving seat,
// doors cut into the roof, roof snorkel, long side scoops, wing on the deck.
SPECS.f1gtr = {
  length: 4.29,
  width: 1.82,
  front: { z: 1.32, r: 0.32, w: 0.27, track: 0.77 },
  rear: { z: -1.4, r: 0.34, w: 0.32, track: 0.755 },
  gap: 0.045,
  lift: 0.02,
  body: [
    [-2.144, 0.18, 0.52, 0.86, 0.84, 0.78, 0.82, 7, 8],
    [-2.0, 0.13, 0.56, 0.92, 0.89, 0.82, 0.87, 6.5, 8],
    [-1.4, 0.1, 0.6, 0.95, 0.91, 0.84, 0.89, 6, 8, 0.04, 0.6],
    [-0.7, 0.09, 0.55, 0.86, 0.88, 0.78, 0.86, 5, 7],
    [0.2, 0.09, 0.5, 0.78, 0.86, 0.76, 0.84, 5, 7],
    [0.85, 0.09, 0.5, 0.75, 0.88, 0.78, 0.86, 5, 7, 0.04, 0.6],
    [1.32, 0.09, 0.5, 0.74, 0.91, 0.82, 0.89, 5.5, 8, 0.07, 0.62],
    [1.85, 0.1, 0.4, 0.6, 0.88, 0.78, 0.86, 5, 8, 0.05, 0.6],
    [2.144, 0.12, 0.3, 0.48, 0.8, 0.68, 0.78, 4, 7],
  ],
  cabin: {
    keys: [
      [-1.75, 0.9, 0.58, 0.46, 4],
      [-1.2, 0.98, 0.66, 0.52, 4],
      [-0.7, 1.06, 0.72, 0.56, 4],
      [-0.25, 1.11, 0.75, 0.58, 4],
      [0.2, 1.1, 0.76, 0.58, 4],
      [0.6, 1.0, 0.76, 0.56, 4],
      [0.95, 0.84, 0.74, 0.52, 4],
      [1.15, 0.76, 0.7, 0.48, 4],
    ],
    roofFront: 0.22,
    roofRear: -0.6,
    glassRear: -0.95,
    side: [-0.6, 1.02],
    posts: [],
    corner: 1.0,
    frame: 0.08,
    sill: 0.05,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'paint',
  },
  wheel: { rim: 'center', color: '#b8923a', lip: '#8f6f2a', cap: '#1b1d22', tire: 'slick' },
  calipers: '#c8102e',
  interior: { side: 0, seat: [0, 0.27, -0.3], lean: 0.42, wheel: 'gt', cage: '#d7d9de', belt: '#1f2937' },
  door: [0.5, 0.25, 0.5],
  livery: (ctx) => [
    { f: F.below(0.2), col: CARBON },
    { f: F.stripe(F.below(0.46), 0.05), col: ctx.accent },
  ],
  details: (ctx, b, c) => {
    const nose = [b.endAt(true)];
    // wide mouth, little lamp clusters on the corners, brake ducts
    shapeOn(ctx, nose, roundPoly([[-0.42, 0.3], [0.42, 0.3], [0.5, 0.2], [0.44, 0.12], [-0.44, 0.12], [-0.5, 0.2]], 0.04), 'matte', WELL);
    shapeOn(ctx, ends(b, true), roundPoly([[0.52, 0.36], [0.76, 0.38], [0.78, 0.45], [0.55, 0.44]], 0.03), 'paint', GLOSS, 0.005);
    for (const x of [0.58, 0.66, 0.73]) shapeOn(ctx, ends(b, true), ellipse(x, 0.405, 0.03, 0.026, 12), 'head', null, 0.009);
    shapeOn(ctx, ends(b, true), roundPoly([[0.55, 0.2], [0.76, 0.24], [0.78, 0.3], [0.56, 0.28]], 0.02), 'matte', WELL);
    plateUnder(ctx, b, { y: 0.06, z0: 1.6, z1: b.z1 - 0.04, out: 0.02, front: 0.08 });
    canards(ctx, b, 2.0, [0.24]);
    ventOn(ctx, tops(b), roundPoly([[0.08, 1.45], [0.34, 1.45], [0.36, 1.8], [0.1, 1.8]], 0.03), 4, 'u', '#2a2c31');
    // long side scoops ahead of the rear wheels, roof snorkel over the central seat
    const scoop = roundPoly([[-1.0, 0.3], [-0.45, 0.3], [-0.3, 0.66], [-0.95, 0.7]], 0.05);
    shapeOn(ctx, sides(b), scoop, 'matte', WELL);
    outlineOn(ctx, sides(b), scoop, 0.018, 'paint', GLOSS);
    mirrors(ctx, c, 0.8, ctx.paint, 0.9);
    roofScoop(ctx, c, { z0: -0.85, z1: -0.05, w: 0.15, h: 0.11, col: ctx.paint });
    ventOn(ctx, [c.topAt()], rect(-0.36, -1.7, 0.36, -1.1), 6, 'u', '#2a2c31');
    // tail: round lamps in a dark band, four black pipes side by side, diffuser, wing
    const tail = [b.endAt(false)];
    shapeOn(ctx, tail, roundPoly(rect(-0.8, 0.52, 0.8, 0.72), 0.03), 'paint', GLOSS, 0.005);
    for (const x of [-0.64, -0.48, 0.48, 0.64]) shapeOn(ctx, tail, ellipse(x, 0.62, 0.065, 0.065, 16), 'tail', null, 0.009);
    ventOn(ctx, tail, rect(-0.36, 0.37, 0.36, 0.5), 2, 'u', '#2a2c31', { w: 0.012 });
    cutOut(ctx, b, roundPoly(rect(-0.25, 0.25, 0.25, 0.35), 0.03));
    exhaustTips(ctx, b, [-0.17, -0.06, 0.06, 0.17], 0.3, 0.038, { out: 0.06, col: '#1a1a1c' });
    diffuser(ctx, b, { x: 0.7, y0: 0.15, y1: 0.25, fins: [0.28, 0.5] });
    rearWing(ctx, { span: 1.7, chord: 0.34, y: 1.06, z: -1.95, pitch: 0.16, mount: 'struts', strutX: 0.4, deck: (x) => b.topY(-1.95, x), col: ctx.paint, plate: { h: 0.24, len: 0.42, dy: -0.04 }, plateCol: ctx.paint, strutCol: GLOSS });
    banner(ctx, c, ctx.accent);
  },
};

// Porsche 911 GT1-98: 4890 × 1990 × 1140 mm, wheelbase ~2720, 3.2 flat-six biturbo, carbon tub.
// 996 headlamps on the wing tops, low nose between them, roof snorkel, wing between the tail fins.
SPECS.gt1 = {
  length: 4.89,
  width: 1.99,
  front: { z: 1.3, r: 0.33, w: 0.3, track: 0.83 },
  rear: { z: -1.42, r: 0.35, w: 0.35, track: 0.815 },
  gap: 0.045,
  lift: 0.02,
  body: [
    [-2.445, 0.2, 0.55, 0.84, 0.9, 0.84, 0.88, 7, 8],
    [-2.3, 0.15, 0.57, 0.9, 0.95, 0.88, 0.93, 6, 8, 0.12, 0.7],
    [-1.42, 0.1, 0.6, 0.96, 0.995, 0.9, 0.95, 6, 8, 0.1, 0.62],
    [-0.75, 0.09, 0.52, 0.85, 0.94, 0.8, 0.92, 5, 8],
    [0.2, 0.09, 0.48, 0.76, 0.9, 0.78, 0.88, 5, 8],
    [0.85, 0.09, 0.5, 0.74, 0.94, 0.84, 0.92, 5.5, 8, 0.1, 0.6],
    [1.3, 0.09, 0.5, 0.76, 0.995, 0.88, 0.95, 6, 8, 0.16, 0.62],
    [1.9, 0.1, 0.38, 0.62, 0.96, 0.84, 0.93, 5.5, 8, 0.12, 0.6],
    [2.3, 0.11, 0.26, 0.46, 0.88, 0.74, 0.86, 4.5, 7, 0.06, 0.6],
    [2.445, 0.13, 0.22, 0.36, 0.8, 0.66, 0.78, 4, 6],
  ],
  cabin: {
    keys: [
      [-2.15, 0.84, 0.5, 0.4, 5],
      [-1.6, 0.92, 0.6, 0.47, 5],
      [-1.0, 1.0, 0.68, 0.53, 4.8],
      [-0.45, 1.07, 0.72, 0.56, 4.4],
      [0.05, 1.08, 0.73, 0.57, 4.2],
      [0.45, 1.02, 0.73, 0.56, 4.2],
      [0.8, 0.9, 0.72, 0.53, 4.2],
      [1.1, 0.78, 0.68, 0.48, 4.2],
    ],
    roofFront: 0.32,
    roofRear: -0.6,
    glassRear: -1.0,
    side: [-0.55, 1.0],
    posts: [],
    corner: 0.88,
    frame: 0.08,
    sill: 0.05,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'paint',
  },
  wheel: { rim: 'center', color: '#c9ccd2', lip: '#9aa0a8', cap: '#d5001c', tire: 'slick' },
  calipers: '#d5001c',
  interior: { side: 1, seat: [0.36, 0.27, -0.22], lean: 0.4, wheel: 'gt', cage: '#d7d9de', belt: '#d5001c' },
  door: [0.5, 0.2, 0.55],
  livery: (ctx) => [
    { f: F.below(0.2), col: CARBON },
    { f: F.and(F.stripe(F.under(-2.4, 0.58, 2.4, 0.38), 0.05), F.outside(0.72)), col: ctx.accent },
    { f: F.and(F.stripe(F.under(-2.4, 0.51, 2.4, 0.31), 0.03), F.outside(0.72)), col: '#1f3f8f' },
  ],
  details: (ctx, b, c) => {
    const nose = [b.endAt(true)];
    // 996-style lamps on top of the front wings, central intake, splitter
    shapeOn(ctx, tops(b), roundPoly([[0.6, 2.3], [0.86, 2.26], [0.92, 2.02], [0.82, 1.84], [0.66, 1.92]], 0.06), 'paint', GLOSS, 0.005);
    shapeOn(ctx, tops(b), ellipse(0.74, 2.17, 0.07, 0.07, 18), 'head', null, 0.009);
    shapeOn(ctx, tops(b), ellipse(0.8, 1.98, 0.06, 0.06, 18), 'head', null, 0.009);
    shapeOn(ctx, tops(b), roundPoly([[0.86, 2.2], [0.9, 2.1], [0.88, 2.06], [0.84, 2.16]], 0.01), 'matte', '#f59e0b', 0.009);
    shapeOn(ctx, nose, roundPoly([[-0.42, 0.3], [0.42, 0.3], [0.46, 0.14], [-0.46, 0.14]], 0.04), 'matte', WELL);
    shapeOn(ctx, ends(b, true), roundPoly([[0.56, 0.26], [0.8, 0.3], [0.82, 0.16], [0.6, 0.14]], 0.03), 'matte', WELL);
    plateUnder(ctx, b, { y: 0.06, z0: 1.7, z1: b.z1 - 0.04, out: 0.02, front: 0.08 });
    canards(ctx, b, 2.2, [0.18]);
    ventOn(ctx, [b.topAt()], roundPoly([[-0.34, 1.5], [0.34, 1.5], [0.3, 1.95], [-0.3, 1.95]], 0.04), 5, 'u', '#2a2c31');
    // intakes on the rear wings, roof snorkel
    const intake = roundPoly([[-1.05, 0.42], [-0.62, 0.4], [-0.55, 0.7], [-0.98, 0.76]], 0.05);
    shapeOn(ctx, sides(b), intake, 'matte', WELL);
    outlineOn(ctx, sides(b), intake, 0.018, 'paint', GLOSS);
    mirrors(ctx, c, 0.78, ctx.paint, 0.9);
    roofScoop(ctx, c, { z0: -0.75, z1: -0.02, w: 0.15, h: 0.1, col: ctx.paint });
    ventOn(ctx, [c.topAt()], rect(-0.34, -1.95, 0.34, -1.2), 6, 'u', '#2a2c31');
    // tail fins carrying the wing; lamps, exhausts, diffuser
    for (const s2 of [-1, 1]) sidePlate(ctx, [[-2.55, 0.8], [-1.9, 0.86], [-2.05, 1.1], [-2.58, 1.1]], s2 * 0.93, 0.03, ctx.paint);
    rearWing(ctx, { span: 1.86, chord: 0.36, y: 1.04, z: -2.33, pitch: 0.18, mount: 'none', col: CARBON, bin: 'carbon' });
    const tail = [b.endAt(false)];
    ventOn(ctx, tail, rect(-0.78, 0.4, 0.78, 0.7), 4, 'u', '#2a2c31', { w: 0.012 });
    lampOn(ctx, ends(b, false), roundPoly([[0.5, 0.76], [0.86, 0.76], [0.88, 0.68], [0.54, 0.68]], 0.02), 'tail');
    exhaustTips(ctx, b, [-0.34, 0.34], 0.38, 0.048, { out: 0.14, len: 0.4 });
    diffuser(ctx, b, { x: 0.74, y0: 0.18, y1: 0.32, fins: [0.22, 0.5] });
    banner(ctx, c, GLOSS);
  },
};

// Nissan GT-R NISMO GT3 (2018): 4780 × 2040 × 1280 mm, wheelbase 2780, 3.8 V6 twin turbo in front.
// Wide grille, boomerang lamps, gills behind the front wheels, four round tail lamps, wing on pylons.
SPECS.gtrgt3 = {
  length: 4.78,
  width: 2.04,
  front: { z: 1.39, r: 0.34, w: 0.31, track: 0.86 },
  rear: { z: -1.39, r: 0.355, w: 0.33, track: 0.855 },
  gap: 0.05,
  lift: 0.02,
  body: [
    [-2.39, 0.24, 0.62, 0.96, 0.92, 0.84, 0.9, 7, 8],
    [-2.25, 0.16, 0.64, 1.0, 0.98, 0.88, 0.96, 6, 8],
    [-1.39, 0.1, 0.66, 1.0, 1.02, 0.9, 0.98, 5.5, 8],
    [-0.6, 0.1, 0.6, 0.93, 0.97, 0.84, 0.95, 5.5, 8],
    [0.3, 0.1, 0.58, 0.9, 0.97, 0.84, 0.95, 5.5, 8],
    [0.9, 0.1, 0.6, 0.9, 0.99, 0.86, 0.96, 5.5, 8, -0.02, 0.5],
    [1.39, 0.1, 0.6, 0.88, 1.02, 0.9, 0.98, 6, 8, -0.03, 0.5],
    [1.95, 0.1, 0.5, 0.78, 1.0, 0.86, 0.97, 5.5, 8, -0.02, 0.5],
    [2.25, 0.11, 0.4, 0.68, 0.95, 0.8, 0.92, 5, 8],
    [2.39, 0.13, 0.35, 0.6, 0.88, 0.72, 0.85, 4.5, 7],
  ],
  cabin: {
    keys: [
      [-2.1, 1.0, 0.68, 0.56, 4.5],
      [-1.75, 1.08, 0.72, 0.6, 4.5],
      [-1.35, 1.2, 0.76, 0.63, 4.3],
      [-0.85, 1.27, 0.78, 0.64, 4.2],
      [-0.4, 1.28, 0.78, 0.64, 4.2],
      [-0.05, 1.22, 0.78, 0.63, 4.2],
      [0.25, 1.07, 0.77, 0.6, 4.2],
      [0.5, 0.94, 0.74, 0.56, 4.2],
    ],
    roofFront: -0.35,
    roofRear: -1.15,
    glassRear: -1.8,
    side: [-1.5, 0.38],
    posts: [[-0.85, 0.05]],
    corner: 0.85,
    frame: 0.07,
    sill: 0.05,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'paint',
  },
  wheel: { rim: 'center', color: '#1c1d22', lip: '#2b2d33', cap: '#c3002f', tire: 'slick' },
  calipers: '#c3002f',
  interior: { side: 1, seat: [0.38, 0.33, -0.66], lean: 0.36, wheel: 'gt', cage: '#d7d9de', belt: '#c3002f' },
  door: [0.6, -0.2, 0.55],
  livery: (ctx) => [
    { f: F.below(0.25), col: '#111214' },
    { f: F.stripe(F.below(0.28), 0.05), col: ctx.accent },
  ],
  details: (ctx, b, c) => {
    const nose = [b.endAt(true)];
    // wide grille, big corner intakes, boomerang lamps
    const grille = roundPoly([[-0.38, 0.5], [0.38, 0.5], [0.3, 0.22], [-0.3, 0.22]], 0.04);
    ventOn(ctx, nose, grille, 4, 'u', '#2a2c31', { w: 0.012 });
    outlineOn(ctx, nose, grille, 0.02, 'chrome', null);
    shapeOn(ctx, ends(b, true), roundPoly([[0.45, 0.4], [0.8, 0.38], [0.84, 0.18], [0.5, 0.16]], 0.04), 'matte', WELL);
    lampOn(ctx, ends(b, true), roundPoly([[0.42, 0.58], [0.84, 0.63], [0.9, 0.55], [0.8, 0.5], [0.5, 0.52]], 0.02), 'head', 0.014);
    plateUnder(ctx, b, { y: 0.06, z0: 1.8, z1: b.z1 - 0.04, out: 0.025, front: 0.08 });
    canards(ctx, b, 2.25, [0.22, 0.32]);
    // bonnet vents, gills behind the front wheels
    ventOn(ctx, tops(b), roundPoly([[0.18, 1.2], [0.36, 1.2], [0.38, 1.65], [0.2, 1.65]], 0.03), 5, 'u', '#2a2c31');
    const gill = roundPoly([[0.8, 0.45], [0.96, 0.45], [0.93, 0.74], [0.78, 0.74]], 0.02);
    ventOn(ctx, sides(b), gill, 3, 'v', ctx.paint);
    mirrors(ctx, c, 0.25, ctx.paint);
    // the pipes leave through the sills ahead of the rear wheels
    sideExits(ctx, b, -0.46, 0.2, 0.042, { back: 0.5, out: 0.022, shield: ['matte', '#17181b'] });
    // tail: four round lamps, mesh, diffuser, wing on pylons
    const tail = [b.endAt(false)];
    for (const x of [-0.76, -0.54, 0.54, 0.76]) {
      shapeOn(ctx, tail, ellipse(x, 0.8, 0.085, 0.085, 18), 'paint', GLOSS, 0.005);
      shapeOn(ctx, tail, ellipse(x, 0.8, 0.065, 0.065, 18), 'tail', null, 0.009);
    }
    ventOn(ctx, tail, rect(-0.4, 0.62, 0.4, 0.86), 3, 'u', '#2a2c31', { w: 0.012 });
    lampOn(ctx, tail, rect(-0.05, 0.38, 0.05, 0.42), 'tail', 0.008);
    diffuser(ctx, b, { x: 0.78, y0: 0.24, y1: 0.4, fins: [0.2, 0.42, 0.66] });
    rearWing(ctx, { span: 1.9, chord: 0.38, y: 1.24, z: -2.15, pitch: 0.16, mount: 'struts', strutX: 0.45, deck: (x) => b.topY(-2.15, x), col: CARBON, bin: 'carbon', plate: { h: 0.26, len: 0.46, dy: -0.04 }, plateCol: CARBON });
    banner(ctx, c, ctx.accent);
  },
};

// Aston Martin Vantage AMR GT3 (2019): ~4600 × 2050 × 1220 mm, wheelbase 2704, 4.0 V8 behind the front
// axle. Wide slatted grille, slim lamps, side strakes, full-width tail lamp, swan-neck wing.
SPECS.vantage = {
  length: 4.6,
  width: 2.05,
  front: { z: 1.35, r: 0.34, w: 0.31, track: 0.865 },
  rear: { z: -1.35, r: 0.355, w: 0.32, track: 0.86 },
  gap: 0.05,
  lift: 0.02,
  body: [
    [-2.3, 0.22, 0.6, 0.92, 0.93, 0.84, 0.9, 7, 8],
    [-2.18, 0.15, 0.62, 0.97, 0.99, 0.88, 0.96, 6, 8],
    [-1.35, 0.1, 0.64, 0.98, 1.025, 0.9, 0.99, 5.5, 8, 0.03, 0.6],
    [-0.6, 0.1, 0.58, 0.9, 0.97, 0.83, 0.95, 5.5, 8],
    [0.3, 0.1, 0.56, 0.86, 0.96, 0.83, 0.94, 5.5, 8],
    [0.9, 0.1, 0.58, 0.86, 0.99, 0.86, 0.96, 5.5, 8, 0.05, 0.6],
    [1.35, 0.1, 0.58, 0.84, 1.025, 0.9, 0.99, 6, 8, 0.07, 0.62],
    [1.9, 0.1, 0.46, 0.72, 0.99, 0.86, 0.96, 5.5, 8, 0.04, 0.6],
    [2.18, 0.11, 0.36, 0.6, 0.93, 0.78, 0.9, 5, 8],
    [2.3, 0.13, 0.31, 0.52, 0.86, 0.7, 0.84, 4.5, 7],
  ],
  cabin: {
    keys: [
      [-1.95, 0.96, 0.62, 0.5, 4.5],
      [-1.5, 1.04, 0.7, 0.56, 4.5],
      [-1.0, 1.15, 0.75, 0.6, 4.3],
      [-0.5, 1.21, 0.77, 0.62, 4.2],
      [-0.05, 1.22, 0.77, 0.62, 4.2],
      [0.3, 1.15, 0.77, 0.61, 4.2],
      [0.6, 1.0, 0.76, 0.58, 4.2],
      [0.85, 0.88, 0.73, 0.55, 4.2],
    ],
    roofFront: -0.02,
    roofRear: -0.8,
    glassRear: -1.45,
    side: [-1.0, 0.72],
    posts: [],
    corner: 0.85,
    frame: 0.07,
    sill: 0.05,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'paint',
  },
  wheel: { rim: 'center', color: '#1c1d22', lip: '#2b2d33', cap: '#cddc00', tire: 'slick' },
  calipers: '#cddc00',
  interior: { side: 1, seat: [0.38, 0.32, -0.44], lean: 0.36, wheel: 'gt', cage: '#cddc00', belt: '#1f2937' },
  door: [0.58, -0.05, 0.55],
  livery: (ctx) => [
    { f: F.below(0.22), col: CARBON },
    { f: F.stripe(F.below(0.3), 0.05), col: ctx.accent },
  ],
  details: (ctx, b, c) => {
    const nose = [b.endAt(true)];
    // wide slatted grille, slim lamps
    const grille = roundPoly([[-0.55, 0.46], [0.55, 0.46], [0.62, 0.3], [0.55, 0.13], [-0.55, 0.13], [-0.62, 0.3]], 0.08);
    ventOn(ctx, nose, grille, 5, 'u', '#3a3d45', { w: 0.012 });
    outlineOn(ctx, nose, grille, 0.018, 'paint', GLOSS);
    lampOn(ctx, ends(b, true), roundPoly([[0.5, 0.52], [0.86, 0.56], [0.9, 0.5], [0.6, 0.47]], 0.015), 'head', 0.012);
    plateUnder(ctx, b, { y: 0.06, z0: 1.75, z1: b.z1 - 0.04, out: 0.025, front: 0.08 });
    canards(ctx, b, 2.12, [0.2, 0.3]);
    // bonnet outlets, side strakes
    ventOn(ctx, tops(b), roundPoly([[0.15, 1.35], [0.45, 1.35], [0.45, 1.75], [0.18, 1.75]], 0.03), 5, 'u', '#2a2c31');
    const strake = roundPoly([[0.75, 0.3], [0.92, 0.3], [0.86, 0.75], [0.72, 0.72]], 0.02);
    ventOn(ctx, sides(b), strake, 3, 'v', ctx.paint);
    mirrors(ctx, c, 0.62, ctx.paint);
    // big oval pipes in a heat shield in the sills, straight behind the front wheels
    sideExits(ctx, b, 0.76, 0.21, 0.052, { back: 0.45, wide: 1.5, out: 0.04, col: '#d3d6da', shield: ['steel', '#8d9096'] });
    // tail: full-width lamp, mesh, diffuser, swan-neck wing
    const tail = [b.endAt(false)];
    lampOn(ctx, tail, roundPoly(rect(-0.86, 0.83, 0.86, 0.88), 0.012), 'tail', 0.01);
    ventOn(ctx, tail, rect(-0.5, 0.5, 0.5, 0.74), 3, 'u', '#2a2c31', { w: 0.012 });
    lampOn(ctx, tail, rect(-0.05, 0.4, 0.05, 0.44), 'tail', 0.008);
    diffuser(ctx, b, { x: 0.78, y0: 0.22, y1: 0.38, fins: [0.2, 0.45, 0.7] });
    rearWing(ctx, { span: 1.9, chord: 0.38, y: 1.2, z: -2.15, pitch: 0.18, mount: 'swan', strutX: 0.35, deck: () => c.sec(-1.75).yt, col: CARBON, bin: 'carbon', plate: { h: 0.26, len: 0.46, dy: -0.04 }, plateCol: CARBON });
    banner(ctx, c, GLOSS);
  },
};

// ================================================================== rally
// Subaru Impreza WRC2003: 4407 × 1770 × 1390 mm, wheelbase 2525, 2.0 flat-four turbo, four-wheel drive.
// Teardrop lamps, the bonnet scoop over the intercooler, wing on the boot, gold wheels.
SPECS.impreza = {
  length: 4.41,
  width: 1.77,
  front: { z: 1.25, r: 0.32, w: 0.235, track: 0.75 },
  rear: { z: -1.275, r: 0.32, w: 0.235, track: 0.75 },
  gap: 0.05,
  lift: 0.03,
  body: [
    [-2.2, 0.32, 0.66, 0.98, 0.8, 0.74, 0.78, 6, 6],
    [-2.08, 0.25, 0.66, 1.02, 0.85, 0.78, 0.83, 6, 7],
    [-1.275, 0.21, 0.62, 1.01, 0.885, 0.8, 0.86, 6, 8],
    [-0.4, 0.2, 0.58, 0.96, 0.86, 0.78, 0.84, 6, 8],
    [0.4, 0.2, 0.58, 0.93, 0.86, 0.78, 0.84, 6, 8],
    [1.25, 0.21, 0.58, 0.86, 0.885, 0.8, 0.86, 6, 8, -0.015, 0.5],
    [1.85, 0.22, 0.5, 0.75, 0.86, 0.76, 0.84, 5.5, 8],
    [2.2, 0.25, 0.44, 0.66, 0.8, 0.7, 0.78, 5, 7],
  ],
  cabin: {
    keys: [
      [-1.35, 1.03, 0.72, 0.6, 4.2],
      [-1.05, 1.2, 0.74, 0.64, 4.2],
      [-0.72, 1.36, 0.75, 0.66, 4.2],
      [-0.3, 1.39, 0.76, 0.66, 4.2],
      [0.05, 1.37, 0.76, 0.66, 4.2],
      [0.32, 1.2, 0.76, 0.64, 4.2],
      [0.58, 0.98, 0.74, 0.6, 4.2],
    ],
    roofFront: 0.1,
    roofRear: -0.78,
    side: [-1.02, 0.45],
    posts: [[-0.33, 0.05]],
    corner: 0.9,
    frame: 0.06,
    sill: 0.04,
    frameColor: 'dark',
    roof: 'paint',
  },
  wheel: { rim: 'race', color: '#c9a227', tire: 'rally' },
  calipers: '#dc2626',
  interior: { side: 1, seat: [0.37, 0.42, -0.16], lean: 0.3, wheel: 'round', cage: '#c9ccd2', passenger: true, belt: '#1d4ed8' },
  door: [0.6, 0.0, 0.42],
  livery: (ctx) => [
    { f: F.below(0.26), col: '#0a2a66' },
    { f: F.and(F.under(-2.3, 0.96, 1.0, 0.36), F.over(-2.3, 0.72, 1.0, 0.12), F.outside(0.6)), col: ctx.accent },
  ],
  details: (ctx, b, c, s) => {
    const nose = [b.endAt(true)];
    const grille = roundPoly([[-0.2, 0.58], [0.2, 0.58], [0.26, 0.5], [0.2, 0.44], [-0.2, 0.44], [-0.26, 0.5]], 0.02);
    shapeOn(ctx, nose, grille, 'matte', WELL);
    outlineOn(ctx, nose, grille, 0.014, 'chrome', null);
    lampOn(ctx, ends(b, true), roundPoly([[0.32, 0.6], [0.72, 0.66], [0.8, 0.56], [0.62, 0.5], [0.36, 0.52]], 0.04), 'head', 0.014);
    shapeOn(ctx, nose, roundPoly([[-0.5, 0.42], [0.5, 0.42], [0.55, 0.28], [-0.55, 0.28]], 0.04), 'matte', WELL);
    for (const x of [-0.66, 0.66]) shapeOn(ctx, nose, ellipse(x, 0.36, 0.055, 0.055, 16), 'head', null, 0.009);
    plateUnder(ctx, b, { y: 0.17, z0: 1.85, z1: b.z1 - 0.04, out: 0.015, front: 0.05 });
    scoop(ctx, (z) => b.topY(z, 0), { z0: 0.85, z1: 1.5, w: 0.3, h: 0.075, col: ctx.paint });
    mirrors(ctx, c, 0.4, ctx.paint);
    rallyKit(ctx, c, s, '#0a2a66', [-0.3, 0.0]);
    rearWing(ctx, { span: 1.55, chord: 0.3, y: 1.3, z: -1.95, pitch: 0.15, mount: 'struts', strutX: 0.55, deck: (x) => b.topY(-1.95, x), col: ctx.paint, plate: { h: 0.2, len: 0.34, dy: -0.03 }, plateCol: ctx.paint, strutCol: ctx.paint });
    lampOn(ctx, ends(b, false), roundPoly([[0.45, 0.93], [0.82, 0.9], [0.82, 0.78], [0.5, 0.8]], 0.03), 'tail');
    cutOut(ctx, b, ellipse(-0.5, 0.385, 0.07, 0.065, 20));
    exhaustTips(ctx, b, [-0.5], 0.38, 0.05, { out: 0.05 });
    banner(ctx, c, ctx.accent, 0.12);
  },
};

// Mitsubishi Lancer Evolution VI (Tommi Mäkinen's 1999 car): 4350 × 1770 × 1405 mm, wheelbase 2510,
// 2.0 four-cylinder turbo. Big intercooler mouth, bonnet vents, two-plane wing.
SPECS.lancer = {
  length: 4.35,
  width: 1.77,
  front: { z: 1.225, r: 0.32, w: 0.235, track: 0.75 },
  rear: { z: -1.285, r: 0.32, w: 0.235, track: 0.75 },
  gap: 0.05,
  lift: 0.03,
  body: [
    [-2.175, 0.32, 0.68, 0.99, 0.8, 0.76, 0.78, 7, 7],
    [-2.05, 0.25, 0.68, 1.04, 0.85, 0.8, 0.83, 7, 8],
    [-1.285, 0.21, 0.63, 1.02, 0.885, 0.82, 0.86, 7, 8],
    [-0.4, 0.2, 0.58, 0.97, 0.86, 0.8, 0.84, 7, 8],
    [0.4, 0.2, 0.58, 0.95, 0.86, 0.8, 0.84, 7, 8],
    [1.225, 0.21, 0.58, 0.88, 0.885, 0.82, 0.86, 7, 8],
    [1.85, 0.22, 0.5, 0.78, 0.86, 0.78, 0.84, 6.5, 8],
    [2.175, 0.24, 0.42, 0.7, 0.8, 0.72, 0.78, 6, 7],
  ],
  cabin: {
    keys: [
      [-1.35, 1.05, 0.72, 0.62, 4.5],
      [-1.05, 1.22, 0.74, 0.65, 4.5],
      [-0.72, 1.38, 0.75, 0.67, 4.5],
      [-0.3, 1.405, 0.76, 0.67, 4.5],
      [0.05, 1.39, 0.76, 0.67, 4.5],
      [0.32, 1.22, 0.76, 0.65, 4.5],
      [0.58, 1.0, 0.74, 0.61, 4.5],
    ],
    roofFront: 0.1,
    roofRear: -0.78,
    side: [-1.02, 0.45],
    posts: [[-0.33, 0.05]],
    corner: 0.9,
    frame: 0.06,
    sill: 0.04,
    frameColor: 'dark',
    roof: 'paint',
  },
  wheel: { rim: 'race', color: '#e5e7eb', tire: 'rally' },
  calipers: '#dc2626',
  interior: { side: 1, seat: [0.37, 0.42, -0.16], lean: 0.3, wheel: 'round', cage: '#c9ccd2', passenger: true, belt: '#dc2626' },
  door: [0.6, 0.0, 0.42],
  livery: (ctx) => [
    { f: F.below(0.25), col: '#111214' },
    { f: F.and(F.below(0.5), F.outside(0.55)), col: ctx.accent },
    { f: F.and(F.stripe(F.below(0.5), 0.03), F.outside(0.55)), col: '#111214' },
  ],
  details: (ctx, b, c, s) => {
    const nose = [b.endAt(true)];
    // thin grille with the badge, lamps, the big intercooler mouth and fog lamps beside it
    shapeOn(ctx, nose, roundPoly(rect(-0.3, 0.6, 0.3, 0.66), 0.02), 'matte', WELL);
    shapeOn(ctx, nose, [[0, 0.6], [0.035, 0.63], [0, 0.66], [-0.035, 0.63]], 'chrome', null, 0.01);
    lampOn(ctx, ends(b, true), roundPoly([[0.34, 0.68], [0.76, 0.66], [0.78, 0.56], [0.36, 0.58]], 0.03), 'head', 0.014);
    ventOn(ctx, nose, roundPoly([[-0.4, 0.5], [0.4, 0.5], [0.42, 0.3], [-0.42, 0.3]], 0.04), 4, 'u', '#2a2c31', { w: 0.012 });
    for (const x of [-0.62, 0.62]) {
      shapeOn(ctx, nose, roundPoly(rect(x - 0.1, 0.33, x + 0.1, 0.45), 0.03), 'paint', GLOSS, 0.005);
      shapeOn(ctx, nose, ellipse(x, 0.39, 0.05, 0.05, 16), 'head', null, 0.009);
    }
    plateUnder(ctx, b, { y: 0.17, z0: 1.85, z1: b.z1 - 0.04, out: 0.015, front: 0.05 });
    // bonnet: big central outlet and two vents beside it
    ventOn(ctx, [b.topAt()], roundPoly(rect(-0.25, 1.35, 0.25, 1.7), 0.03), 5, 'u', '#2a2c31');
    ventOn(ctx, tops(b), roundPoly(rect(0.4, 1.2, 0.6, 1.45), 0.02), 3, 'u', '#2a2c31');
    mirrors(ctx, c, 0.4, ctx.paint);
    rallyKit(ctx, c, s, '#111214', [-0.3, 0.0]);
    rearWing(ctx, { span: 1.5, chord: 0.26, y: 1.22, z: -1.92, pitch: 0.12, mount: 'struts', strutX: 0.55, deck: (x) => b.topY(-1.92, x), col: ctx.paint, flap: { chord: 0.14, dy: 0.09, dz: -0.12, pitch: 0.35 }, plate: { h: 0.22, len: 0.36, dy: 0.02 }, plateCol: ctx.paint, strutCol: ctx.paint });
    lampOn(ctx, ends(b, false), roundPoly([[0.35, 0.95], [0.82, 0.94], [0.82, 0.8], [0.4, 0.82]], 0.03), 'tail');
    cutOut(ctx, b, roundPoly(rect(0.52, 0.33, 0.68, 0.43), 0.035));
    exhaustTips(ctx, b, [0.6], 0.365, 0.047, { out: 0.05, col: '#5b5049' });
    banner(ctx, c, '#111214', 0.12);
  },
};

// Audi Sport quattro S1 E2 (1985): 4240 × 1860 × 1344 mm, short wheelbase 2204, 2.1 five-cylinder
// turbo. Square flared arches, front air dam with a wing, radiators and a huge wing in the tail.
SPECS.quattro = {
  length: 4.24,
  width: 1.86,
  front: { z: 1.07, r: 0.32, w: 0.26, track: 0.79 },
  rear: { z: -1.134, r: 0.32, w: 0.26, track: 0.79 },
  gap: 0.05,
  lift: 0.03,
  body: [
    [-2.12, 0.3, 0.62, 0.9, 0.84, 0.8, 0.82, 8, 7],
    [-2.0, 0.24, 0.62, 0.95, 0.89, 0.84, 0.87, 8, 8],
    [-1.134, 0.2, 0.6, 0.95, 0.93, 0.86, 0.9, 8, 8],
    [-0.4, 0.19, 0.56, 0.9, 0.87, 0.82, 0.85, 7, 8],
    [0.3, 0.19, 0.56, 0.88, 0.87, 0.82, 0.85, 7, 8],
    [1.07, 0.2, 0.58, 0.86, 0.93, 0.86, 0.9, 8, 8],
    [1.7, 0.2, 0.52, 0.8, 0.9, 0.84, 0.88, 8, 8],
    [2.12, 0.18, 0.42, 0.7, 0.86, 0.8, 0.84, 7, 7],
  ],
  cabin: {
    keys: [
      [-1.6, 0.95, 0.7, 0.6, 4.5],
      [-1.3, 1.1, 0.72, 0.63, 4.5],
      [-0.9, 1.3, 0.74, 0.65, 4.5],
      [-0.5, 1.344, 0.75, 0.66, 4.5],
      [0.0, 1.344, 0.75, 0.66, 4.5],
      [0.3, 1.28, 0.75, 0.65, 4.5],
      [0.6, 1.08, 0.74, 0.62, 4.5],
      [0.8, 0.92, 0.72, 0.6, 4.5],
    ],
    roofFront: 0.25,
    roofRear: -0.82,
    side: [-1.15, 0.6],
    posts: [[-0.45, 0.06]],
    corner: 0.9,
    frame: 0.06,
    sill: 0.04,
    frameColor: 'dark',
    roof: 'paint',
  },
  wheel: { rim: 'race', color: '#e5e7eb', tire: 'rally' },
  calipers: '#dc2626',
  interior: { side: 1, seat: [0.37, 0.41, -0.2], lean: 0.3, wheel: 'round', cage: '#c9ccd2', passenger: true, belt: '#dc2626', room: '#a9adb2' },
  door: [0.6, 0.0, 0.42],
  livery: (ctx) => [
    { f: F.below(0.24), col: '#111214' },
    { f: F.and(F.stripe(F.under(-2.2, 0.75, 2.2, 0.45), 0.08), F.outside(0.6)), col: ctx.accent },
    { f: F.and(F.stripe(F.under(-2.2, 0.66, 2.2, 0.36), 0.035), F.outside(0.6)), col: '#f2b705' },
  ],
  details: (ctx, b, c, s) => {
    const nose = [b.endAt(true)];
    // square lamps either side of the grille, the big air dam with its wing
    shapeOn(ctx, nose, roundPoly(rect(-0.82, 0.48, 0.82, 0.66), 0.03), 'paint', GLOSS, 0.005);
    for (const x of [-0.62, 0.62]) shapeOn(ctx, nose, roundPoly(rect(x - 0.16, 0.51, x + 0.16, 0.63), 0.02), 'head', null, 0.009);
    ventOn(ctx, nose, roundPoly(rect(-0.38, 0.5, 0.38, 0.64), 0.02), 3, 'u', '#3a3d45', { w: 0.01 });
    ventOn(ctx, nose, roundPoly(rect(-0.7, 0.24, 0.7, 0.42), 0.04), 3, 'u', '#2a2c31', { w: 0.012 });
    plateUnder(ctx, b, { y: 0.15, z0: 1.7, z1: b.z1 - 0.04, out: 0.03, front: 0.1 });
    rearWing(ctx, { span: 1.5, chord: 0.18, y: 0.5, z: 2.2, pitch: -0.1, mount: 'none', col: ctx.paint, plate: { h: 0.16, len: 0.24, dy: -0.02 }, plateCol: ctx.paint });
    ventOn(ctx, tops(b), roundPoly(rect(0.2, 1.35, 0.55, 1.75), 0.02), 4, 'u', '#2a2c31');
    const vent = roundPoly([[-0.98, 0.42], [-0.62, 0.42], [-0.6, 0.66], [-0.95, 0.68]], 0.03);
    shapeOn(ctx, sides(b), vent, 'matte', WELL);
    mirrors(ctx, c, 0.55, ctx.paint);
    rallyKit(ctx, c, s, '#111214', [-0.45, -0.15]);
    // tail: radiator vents in the boot lid under the big wing
    ventOn(ctx, tops(b), roundPoly(rect(0.12, -2.0, 0.7, -1.65), 0.02), 4, 'u', '#2a2c31');
    rearWing(ctx, { span: 1.7, chord: 0.36, y: 1.12, z: -1.88, pitch: 0.18, mount: 'struts', strutX: 0.55, deck: (x) => b.topY(-1.88, x), col: ctx.paint, flap: { chord: 0.16, dy: 0.1, dz: -0.2, pitch: 0.4 }, plate: { h: 0.3, len: 0.5, dy: 0 }, plateCol: ctx.paint, strutCol: ctx.paint });
    lampOn(ctx, ends(b, false), roundPoly(rect(0.42, 0.68, 0.84, 0.84), 0.02), 'tail');
    // the pipe hangs under the bumper, right of the middle
    pipe(ctx, V(-0.24, 0.25, b.z0 - 0.05), V(-0.16, -0.05, -1), 0.05, { len: 0.36 });
    banner(ctx, c, ctx.accent, 0.12);
  },
};

// Lancia Delta HF Integrale Evoluzione (1992): 3900 × 1770 × 1365 mm, wheelbase 2475, 2.0 turbo.
// Upright five-door box with square flared arches, four round lamps, louvred bonnet, roof spoiler.
SPECS.delta = {
  length: 3.9,
  width: 1.77,
  front: { z: 1.22, r: 0.31, w: 0.22, track: 0.74 },
  rear: { z: -1.255, r: 0.31, w: 0.22, track: 0.74 },
  gap: 0.05,
  lift: 0.03,
  body: [
    [-1.95, 0.28, 0.62, 0.95, 0.82, 0.78, 0.8, 7, 7],
    [-1.85, 0.22, 0.62, 0.98, 0.86, 0.8, 0.84, 7, 8],
    [-1.255, 0.2, 0.6, 0.97, 0.885, 0.82, 0.86, 7, 8],
    [-0.5, 0.19, 0.56, 0.92, 0.85, 0.79, 0.83, 7, 8],
    [0.4, 0.19, 0.56, 0.9, 0.85, 0.79, 0.83, 7, 8],
    [1.22, 0.2, 0.58, 0.86, 0.885, 0.82, 0.86, 7, 8],
    [1.75, 0.22, 0.5, 0.8, 0.86, 0.78, 0.84, 7, 8],
    [1.95, 0.25, 0.45, 0.76, 0.82, 0.74, 0.8, 6, 7],
  ],
  cabin: {
    keys: [
      [-1.92, 0.96, 0.7, 0.6, 5],
      [-1.82, 1.25, 0.72, 0.64, 5],
      [-1.6, 1.33, 0.74, 0.66, 5],
      [-1.0, 1.365, 0.75, 0.67, 5],
      [-0.2, 1.365, 0.75, 0.67, 5],
      [0.2, 1.32, 0.75, 0.66, 5],
      [0.55, 1.12, 0.75, 0.63, 5],
      [0.85, 0.92, 0.74, 0.6, 5],
    ],
    roofFront: 0.25,
    roofRear: -1.62,
    glassRear: -1.84,
    side: [-1.45, 0.5],
    posts: [
      [-1.12, 0.05],
      [-0.32, 0.05],
    ],
    corner: 0.95,
    frame: 0.05,
    sill: 0.04,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'paint',
  },
  wheel: { rim: 'race', color: '#e5e7eb', tire: 'rally' },
  calipers: '#dc2626',
  interior: { side: 1, seat: [0.36, 0.41, -0.14], lean: 0.3, wheel: 'round', cage: '#c9ccd2', passenger: true, belt: '#dc2626', room: '#8d9197' },
  door: [0.58, 0.05, 0.4],
  livery: (ctx) => [
    { f: F.below(0.24), col: '#111214' },
    { f: F.and(F.stripe(F.below(0.86), 0.07), F.outside(0.62)), col: ctx.accent },
    { f: F.and(F.stripe(F.below(0.79), 0.035), F.outside(0.62)), col: '#3aa0de' },
    { f: F.and(F.stripe(F.below(0.745), 0.025), F.outside(0.62)), col: '#d7141a' },
  ],
  details: (ctx, b, c, s) => {
    const nose = [b.endAt(true)];
    // black band with four round lamps and the shield, bumper with the intake
    shapeOn(ctx, nose, roundPoly(rect(-0.8, 0.55, 0.8, 0.72), 0.02), 'paint', GLOSS, 0.005);
    for (const x of [-0.62, -0.42, 0.42, 0.62]) {
      shapeOn(ctx, nose, ellipse(x, 0.635, 0.075, 0.075, 18), 'chrome', null, 0.008);
      shapeOn(ctx, nose, ellipse(x, 0.635, 0.06, 0.06, 18), 'head', null, 0.011);
    }
    shapeOn(ctx, nose, [[-0.06, 0.7], [0.06, 0.7], [0.05, 0.6], [0, 0.57], [-0.05, 0.6]], 'chrome', null, 0.01);
    ventOn(ctx, nose, roundPoly(rect(-0.5, 0.3, 0.5, 0.44), 0.03), 3, 'u', '#2a2c31', { w: 0.012 });
    plateUnder(ctx, b, { y: 0.17, z0: 1.6, z1: b.z1 - 0.04, out: 0.015, front: 0.04 });
    ventOn(ctx, tops(b), roundPoly(rect(0.18, 1.2, 0.52, 1.6), 0.02), 7, 'u', '#2a2c31');
    mirrors(ctx, c, 0.42, ctx.paint);
    rallyKit(ctx, c, s, '#111214', [-0.5, -0.2]);
    rearWing(ctx, { span: 1.3, chord: 0.2, y: 1.37, z: -1.68, pitch: 0.06, mount: 'none', col: ctx.paint, plate: { h: 0.1, len: 0.22, dy: -0.03 }, plateCol: ctx.paint });
    lampOn(ctx, ends(b, false), roundPoly(rect(0.5, 0.72, 0.84, 0.86), 0.02), 'tail');
    // one pipe in a cut-out at each end of the bumper
    for (const x of [-0.58, 0.58]) cutOut(ctx, b, roundPoly(rect(x - 0.085, 0.29, x + 0.085, 0.41), 0.035));
    exhaustTips(ctx, b, [-0.58, 0.58], 0.35, 0.04, { out: 0.05, col: '#232326' });
    banner(ctx, c, '#111214', 0.12);
  },
};

// Peugeot 205 Turbo 16 E2 (1985): 3825 × 1700 × 1354 mm, wheelbase 2540, 1.8 turbo behind the seats.
// A tiny hatchback shell with the big intakes in its rear wings and a wing on the tailgate.
SPECS.t16 = {
  length: 3.83,
  width: 1.7,
  front: { z: 1.26, r: 0.31, w: 0.24, track: 0.71 },
  rear: { z: -1.28, r: 0.31, w: 0.24, track: 0.71 },
  gap: 0.05,
  lift: 0.03,
  body: [
    [-1.91, 0.3, 0.6, 0.9, 0.8, 0.76, 0.78, 7, 7],
    [-1.8, 0.24, 0.6, 0.94, 0.84, 0.8, 0.82, 7, 8],
    [-1.28, 0.2, 0.6, 0.95, 0.85, 0.8, 0.83, 7, 8],
    [-0.4, 0.19, 0.55, 0.88, 0.82, 0.76, 0.8, 6.5, 8],
    [0.4, 0.19, 0.55, 0.86, 0.82, 0.76, 0.8, 6.5, 8],
    [1.26, 0.2, 0.55, 0.82, 0.85, 0.79, 0.83, 7, 8],
    [1.7, 0.21, 0.5, 0.78, 0.84, 0.78, 0.82, 7, 8],
    [1.91, 0.24, 0.45, 0.74, 0.8, 0.74, 0.78, 6, 7],
  ],
  cabin: {
    keys: [
      [-1.88, 0.93, 0.68, 0.6, 4.5],
      [-1.75, 1.2, 0.7, 0.62, 4.5],
      [-1.5, 1.33, 0.71, 0.63, 4.5],
      [-0.9, 1.354, 0.72, 0.64, 4.5],
      [-0.2, 1.354, 0.72, 0.64, 4.5],
      [0.2, 1.3, 0.72, 0.63, 4.5],
      [0.55, 1.08, 0.72, 0.6, 4.5],
      [0.8, 0.88, 0.71, 0.58, 4.5],
    ],
    roofFront: 0.25,
    roofRear: -1.55,
    glassRear: -1.8,
    side: [-1.45, 0.6],
    posts: [[-0.45, 0.05]],
    corner: 0.92,
    frame: 0.05,
    sill: 0.04,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'paint',
  },
  wheel: { rim: 'race', color: '#e5e7eb', tire: 'rally' },
  calipers: '#dc2626',
  interior: { side: 1, seat: [0.35, 0.41, -0.2], lean: 0.3, wheel: 'round', cage: '#c9ccd2', passenger: true, belt: '#1d4ed8', room: '#9a9ea4' },
  door: [0.56, 0.05, 0.4],
  livery: (ctx) => [
    { f: F.below(0.24), col: '#111214' },
    { f: F.and(F.stripe(F.under(-1.0, 0.95, 1.2, 0.3), 0.12), F.outside(0.6)), col: ctx.accent },
    { f: F.and(F.stripe(F.under(-1.13, 0.95, 1.07, 0.3), 0.06), F.outside(0.6)), col: '#f2c400' },
    { f: F.and(F.stripe(F.under(-1.22, 0.95, 0.98, 0.3), 0.05), F.outside(0.6)), col: '#d7141a' },
  ],
  details: (ctx, b, c, s) => {
    const nose = [b.endAt(true)];
    // square lamps, slatted grille, spoiler with fog lamps
    for (const x of [-0.6, 0.6]) lampOn(ctx, nose, roundPoly(rect(x - 0.17, 0.56, x + 0.17, 0.68), 0.02), 'head', 0.012);
    ventOn(ctx, nose, roundPoly(rect(-0.4, 0.56, 0.4, 0.68), 0.02), 4, 'u', '#3a3d45', { w: 0.01 });
    ventOn(ctx, nose, roundPoly(rect(-0.4, 0.28, 0.4, 0.44), 0.03), 3, 'u', '#2a2c31', { w: 0.012 });
    for (const x of [-0.62, 0.62]) shapeOn(ctx, nose, ellipse(x, 0.36, 0.06, 0.06, 16), 'head', null, 0.009);
    plateUnder(ctx, b, { y: 0.16, z0: 1.55, z1: b.z1 - 0.04, out: 0.02, front: 0.06 });
    ventOn(ctx, tops(b), roundPoly(rect(0.15, 1.25, 0.5, 1.6), 0.02), 4, 'u', '#2a2c31');
    // the big intakes in the rear wings
    const intake = roundPoly([[-1.62, 0.5], [-0.78, 0.5], [-0.72, 0.82], [-1.55, 0.86]], 0.06);
    shapeOn(ctx, sides(b), intake, 'matte', WELL);
    outlineOn(ctx, sides(b), intake, 0.02, 'paint', GLOSS);
    mirrors(ctx, c, 0.48, ctx.paint);
    rallyKit(ctx, c, s, '#111214', [-0.45, -0.15]);
    rearWing(ctx, { span: 1.55, chord: 0.3, y: 1.3, z: -1.88, pitch: 0.14, mount: 'none', col: ctx.paint, plate: { h: 0.3, len: 0.4, dy: -0.1, dz: 0.05 }, plateCol: ctx.paint });
    lampOn(ctx, ends(b, false), roundPoly(rect(0.45, 0.64, 0.8, 0.78), 0.02), 'tail');
    // the big pipe comes straight out of the mid engine, under the number plate
    pipes(ctx, [0.06], 0.25, b.z0 - 0.06, 0.055, 0.06, { len: 0.36 });
    banner(ctx, c, ctx.accent, 0.12);
  },
};

// Volkswagen Polo R WRC (2016): 3976 × 1820 × 1356 mm, wheelbase 2480, 1.6 turbo, World Rally Car.
// Wide arches with vents, huge intakes, roof scoop, the big wing at the top of the tailgate.
SPECS.polo = {
  length: 3.98,
  width: 1.82,
  front: { z: 1.22, r: 0.32, w: 0.24, track: 0.78 },
  rear: { z: -1.26, r: 0.32, w: 0.24, track: 0.78 },
  gap: 0.05,
  lift: 0.03,
  body: [
    [-1.988, 0.3, 0.62, 0.92, 0.84, 0.78, 0.82, 7, 7],
    [-1.88, 0.24, 0.62, 0.96, 0.88, 0.82, 0.86, 7, 8],
    [-1.26, 0.2, 0.6, 0.96, 0.91, 0.84, 0.88, 7, 8],
    [-0.4, 0.19, 0.55, 0.9, 0.85, 0.78, 0.83, 6.5, 8],
    [0.4, 0.19, 0.55, 0.88, 0.85, 0.78, 0.83, 6.5, 8],
    [1.22, 0.2, 0.56, 0.84, 0.91, 0.84, 0.88, 7, 8],
    [1.75, 0.21, 0.48, 0.78, 0.88, 0.8, 0.86, 6.5, 8],
    [1.988, 0.23, 0.42, 0.72, 0.82, 0.74, 0.8, 6, 7],
  ],
  cabin: {
    keys: [
      [-1.95, 0.95, 0.7, 0.6, 4.2],
      [-1.82, 1.22, 0.72, 0.62, 4.2],
      [-1.55, 1.33, 0.73, 0.63, 4.2],
      [-0.9, 1.356, 0.74, 0.64, 4.2],
      [-0.2, 1.356, 0.74, 0.64, 4.2],
      [0.2, 1.3, 0.74, 0.63, 4.2],
      [0.55, 1.08, 0.74, 0.6, 4.2],
      [0.85, 0.88, 0.72, 0.57, 4.2],
    ],
    roofFront: 0.25,
    roofRear: -1.6,
    glassRear: -1.86,
    side: [-1.5, 0.6],
    posts: [[-0.42, 0.05]],
    corner: 0.9,
    frame: 0.05,
    sill: 0.04,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'paint',
  },
  wheel: { rim: 'race', color: '#f4f4f4', tire: 'rally' },
  calipers: '#dc2626',
  interior: { side: 1, seat: [0.37, 0.4, -0.2], lean: 0.3, wheel: 'round', cage: '#c9ccd2', passenger: true, belt: '#1d4ed8' },
  door: [0.58, 0.0, 0.42],
  livery: (ctx) => [
    { f: F.below(0.3), col: ctx.accent },
    { f: F.and(F.under(-2.0, 0.95, -0.2, 0.3), F.outside(0.6)), col: ctx.accent },
    { f: F.and(F.stripe(F.under(-1.85, 0.95, -0.05, 0.3), 0.05), F.outside(0.6)), col: '#1f6fd1' },
  ],
  details: (ctx, b, c, s) => {
    const nose = [b.endAt(true)];
    // slim lamps over the thin grille, the big intakes below
    lampOn(ctx, ends(b, true), roundPoly([[0.36, 0.66], [0.78, 0.66], [0.8, 0.58], [0.4, 0.6]], 0.02), 'head', 0.012);
    shapeOn(ctx, nose, roundPoly(rect(-0.34, 0.58, 0.34, 0.66), 0.02), 'matte', WELL);
    ventOn(ctx, nose, roundPoly([[-0.45, 0.5], [0.45, 0.5], [0.4, 0.26], [-0.4, 0.26]], 0.04), 3, 'u', '#2a2c31', { w: 0.012 });
    shapeOn(ctx, ends(b, true), roundPoly([[0.52, 0.5], [0.8, 0.5], [0.82, 0.28], [0.56, 0.28]], 0.04), 'matte', WELL);
    plateUnder(ctx, b, { y: 0.16, z0: 1.6, z1: b.z1 - 0.04, out: 0.03, front: 0.07 });
    canards(ctx, b, 1.88, [0.3]);
    ventOn(ctx, tops(b), roundPoly(rect(0.15, 1.2, 0.5, 1.55), 0.02), 4, 'u', '#2a2c31');
    const gill = roundPoly([[0.68, 0.4], [0.84, 0.4], [0.8, 0.72], [0.66, 0.72]], 0.02);
    ventOn(ctx, sides(b), gill, 3, 'v', ctx.paint);
    mirrors(ctx, c, 0.45, ctx.paint);
    rallyKit(ctx, c, s, ctx.accent, [-0.45, -0.15]);
    rearWing(ctx, { span: 1.6, chord: 0.32, y: 1.36, z: -1.86, pitch: 0.16, mount: 'none', col: ctx.paint, plate: { h: 0.34, len: 0.46, dy: -0.12, dz: 0.05 }, plateCol: ctx.paint });
    lampOn(ctx, ends(b, false), roundPoly([[0.5, 0.84], [0.84, 0.82], [0.84, 0.7], [0.55, 0.72]], 0.02), 'tail');
    diffuser(ctx, b, { x: 0.6, y0: 0.3, y1: 0.44, fins: [0.2, 0.42] });
    // one pipe at the left end of the bumper
    pipes(ctx, [0.56], 0.275, b.z0 - 0.04, 0.045, 0.03, { len: 0.34 });
    banner(ctx, c, ctx.accent, 0.12);
  },
};

// ================================================================== Le Mans classics
// Porsche 962C (1987 Le Mans winner): 4800 × 2000 × 1080 mm, wheelbase 2770, 3.0 flat-six biturbo.
// Group C: low wedge, twin lamps under clear covers, wide canopy, spatted rear wheels, long tail with
// the wing between the tail fins.
SPECS.p962c = {
  length: 4.8,
  width: 2.0,
  front: { z: 1.35, r: 0.32, w: 0.3, track: 0.82 },
  rear: { z: -1.42, r: 0.35, w: 0.36, track: 0.77 },
  gap: 0.045,
  lift: 0.02,
  spats: true,
  body: [
    [-2.4, 0.2, 0.55, 0.86, 0.96, 0.92, 0.94, 7, 8],
    [-2.2, 0.15, 0.55, 0.88, 0.99, 0.92, 0.97, 6, 8, 0.04, 0.55],
    [-1.42, 0.09, 0.5, 0.86, 1.0, 0.9, 0.98, 4.5, 8, 0.06, 0.55],
    [-0.6, 0.08, 0.42, 0.74, 0.98, 0.85, 0.96, 4, 8],
    [0.3, 0.08, 0.4, 0.66, 0.97, 0.84, 0.95, 4, 8],
    [0.9, 0.08, 0.42, 0.7, 0.99, 0.86, 0.97, 4.5, 8, 0.1, 0.55],
    [1.35, 0.08, 0.42, 0.72, 1.0, 0.88, 0.98, 5, 8, 0.16, 0.55],
    [1.9, 0.08, 0.33, 0.58, 0.98, 0.84, 0.96, 4.5, 8, 0.12, 0.55],
    [2.3, 0.09, 0.22, 0.42, 0.93, 0.76, 0.9, 3.5, 7, 0.05, 0.55],
    [2.4, 0.1, 0.18, 0.32, 0.86, 0.66, 0.84, 3, 6],
  ],
  cabin: {
    keys: [
      [-1.9, 0.8, 0.55, 0.36, 3.5],
      [-1.2, 0.93, 0.62, 0.42, 3.5],
      [-0.6, 1.04, 0.66, 0.45, 3.2],
      [-0.15, 1.08, 0.68, 0.46, 3],
      [0.25, 1.05, 0.68, 0.45, 3],
      [0.6, 0.94, 0.66, 0.43, 3],
      [0.95, 0.78, 0.62, 0.4, 3],
      [1.2, 0.68, 0.58, 0.36, 3],
    ],
    roofFront: 0.15,
    roofRear: -0.45,
    glassRear: -0.75,
    side: [-0.4, 0.92],
    posts: [],
    corner: 0.95,
    frame: 0.06,
    sill: 0.05,
    frameColor: 'paint',
    roof: 'paint',
    deck: 'paint',
    screen: 0.16,
  },
  wheel: { rim: 'fan', color: '#d9dce1', cap: '#1b1d22', tire: 'slick' },
  calipers: '#c8102e',
  interior: { side: -1, seat: [0.27, 0.24, -0.12], lean: 0.5, wheel: 'round', belt: '#1f2937', room: '#6f747b' },
  door: [0.47, 0.58, 0.46],
  livery: (ctx) => [
    { f: F.below(0.4), col: ctx.accent },
    { f: F.stripe(F.below(0.425), 0.02), col: '#c9a24a' },
    { f: F.stripe(F.below(0.45), 0.018), col: '#d7141a' },
    { f: F.and(F.centre(0.16), F.ahead(1.4)), col: ctx.accent },
  ],
  details: (ctx, b, c) => {
    const nose = [b.endAt(true)];
    // twin lamps under clear covers on the wing fronts, the slot in the nose
    shapeOn(ctx, ends(b, true), roundPoly([[0.52, 0.44], [0.9, 0.48], [0.92, 0.58], [0.56, 0.56]], 0.04), 'paint', GLOSS, 0.005);
    for (const x of [0.63, 0.8]) shapeOn(ctx, ends(b, true), ellipse(x, 0.51, 0.055, 0.045, 16), 'head', null, 0.009);
    shapeOn(ctx, nose, roundPoly(rect(-0.45, 0.13, 0.45, 0.2), 0.03), 'matte', WELL);
    plateUnder(ctx, b, { y: 0.05, z0: 1.9, z1: b.z1 - 0.04, out: 0.01, front: 0.04 });
    // NACA ducts in the doors, radiator intakes ahead of the rear wheels
    shapeOn(ctx, sides(b), [[0.24, 0.44], [-0.31, 0.405], [-0.31, 0.505], [0.24, 0.46]], 'matte', WELL);
    const intake = roundPoly([[-0.78, 0.28], [-0.42, 0.28], [-0.4, 0.5], [-0.74, 0.55]], 0.04);
    shapeOn(ctx, sides(b), intake, 'matte', WELL);
    // each bank of the flat six blows out of the flank just ahead of the rear wheel
    sideExits(ctx, b, -0.92, 0.27, 0.047, { back: 0.7 });
    mirrors(ctx, c, 0.75, ctx.paint, 0.9);
    ventOn(ctx, [c.topAt()], rect(-0.3, -1.7, 0.3, -0.95), 6, 'u', '#2a2c31');
    // the long tail: wing between the fins, little round lamps
    for (const s2 of [-1, 1]) sidePlate(ctx, [[-2.5, 0.62], [-1.9, 0.8], [-2.1, 1.02], [-2.52, 1.02]], s2 * 0.96, 0.03, ctx.paint);
    rearWing(ctx, { span: 1.92, chord: 0.36, y: 0.96, z: -2.33, pitch: 0.16, mount: 'none', col: ctx.paint });
    const tail = [b.endAt(false)];
    ventOn(ctx, tail, rect(-0.7, 0.32, 0.7, 0.62), 4, 'u', '#2a2c31', { w: 0.012 });
    for (const x of [-0.82, -0.74, 0.74, 0.82]) shapeOn(ctx, tail, ellipse(x, 0.66, 0.035, 0.035, 12), 'tail', null, 0.009);
    diffuser(ctx, b, { x: 0.8, y0: 0.2, y1: 0.3, fins: [0.35, 0.6] });
  },
};

// Ford GT40 Mk I (1968 Le Mans winner): 4140 × 1778 × 1029 mm, wheelbase 2413, 4.9 V8.
// Forty inches tall: oval mouth, lamps under clear covers, doors cut into the roof, scoops on the
// rear wings, Kamm tail with the two megaphones.
SPECS.gt40 = {
  length: 4.14,
  width: 1.78,
  front: { z: 1.12, r: 0.31, w: 0.21, track: 0.71 },
  rear: { z: -1.293, r: 0.32, w: 0.27, track: 0.71 },
  gap: 0.04,
  lift: 0.02,
  body: [
    [-2.07, 0.25, 0.52, 0.8, 0.82, 0.78, 0.8, 6, 7],
    [-1.95, 0.18, 0.52, 0.85, 0.86, 0.8, 0.84, 5, 7],
    [-1.293, 0.12, 0.5, 0.85, 0.889, 0.82, 0.86, 4.5, 6, 0.06, 0.6],
    [-0.6, 0.12, 0.45, 0.75, 0.86, 0.76, 0.83, 4, 6],
    [0.3, 0.12, 0.43, 0.7, 0.85, 0.74, 0.82, 4, 6],
    [0.85, 0.12, 0.45, 0.72, 0.87, 0.78, 0.84, 4, 6, 0.06, 0.6],
    [1.12, 0.12, 0.45, 0.72, 0.889, 0.8, 0.86, 4, 6, 0.08, 0.62],
    [1.7, 0.13, 0.38, 0.6, 0.86, 0.74, 0.83, 3.5, 5, 0.05, 0.6],
    [2.0, 0.15, 0.3, 0.46, 0.78, 0.64, 0.74, 3, 4],
    [2.07, 0.17, 0.28, 0.4, 0.72, 0.56, 0.68, 3, 3.5],
  ],
  cabin: {
    keys: [
      [-1.65, 0.8, 0.5, 0.4, 3.5],
      [-1.1, 0.92, 0.6, 0.48, 3.5],
      [-0.55, 1.0, 0.66, 0.52, 3.2],
      [-0.1, 1.029, 0.68, 0.53, 3],
      [0.3, 1.0, 0.68, 0.52, 3],
      [0.65, 0.88, 0.66, 0.5, 3],
      [0.95, 0.74, 0.62, 0.46, 3],
    ],
    roofFront: 0.25,
    roofRear: -0.5,
    glassRear: -0.85,
    side: [-0.42, 0.82],
    posts: [],
    corner: 1.05,
    frame: 0.06,
    sill: 0.04,
    frameColor: 'paint',
    roof: 'paint',
    deck: 'paint',
  },
  wheel: { rim: 'mag', color: '#c9ccd2', cap: '#e5e7eb', tire: 'slick' },
  calipers: false,
  interior: { side: -1, seat: [0.3, 0.22, -0.15], lean: 0.5, wheel: 'classic', belt: '#1f2937', shell: '#2a2b30', room: '#5d6168' },
  door: [0.48, 0.1, 0.46],
  livery: (ctx) => [
    { f: F.centre(0.14), col: ctx.accent },
    { f: F.and(F.stripe(F.centre(0.14), 0.02), F.above(0.3)), col: '#0b2f6e' },
  ],
  details: (ctx, b, c) => {
    ctx.num.style = 'roundel';
    const nose = [b.endAt(true)];
    // oval mouth, lamps under covers with the indicators beside them
    shapeOn(ctx, nose, ellipse(0, 0.25, 0.4, 0.075, 28), 'matte', WELL);
    outlineOn(ctx, nose, ellipse(0, 0.25, 0.4, 0.075, 28), 0.012, 'chrome', null);
    shapeOn(ctx, ends(b, true), ellipse(0.56, 0.45, 0.095, 0.075, 20), 'paint', GLOSS, 0.005);
    shapeOn(ctx, ends(b, true), ellipse(0.56, 0.45, 0.065, 0.06, 18), 'head', null, 0.01);
    shapeOn(ctx, ends(b, true), ellipse(0.7, 0.4, 0.03, 0.022, 12), 'matte', '#f59e0b', 0.01);
    // radiator outlet in the bonnet, scoops on the rear wings
    shapeOn(ctx, [b.topAt()], roundPoly(rect(-0.32, 1.35, 0.32, 1.62), 0.05), 'matte', WELL);
    for (const x of [-0.7, 0.7]) scoop(ctx, (z) => b.topY(z, 0.7) - 0.01, { z0: -1.15, z1: -0.62, w: 0.1, h: 0.08, col: ctx.paint, x });
    mirrors(ctx, c, 0.7, '#e8eaee', 0.8);
    ventOn(ctx, [c.topAt()], rect(-0.3, -1.5, 0.3, -1.0), 5, 'u', '#2a2c31');
    // Kamm tail: lip, round lamps, the two fat megaphones
    rearWing(ctx, { span: 1.4, chord: 0.08, y: 0.83, z: -2.06, pitch: -0.45, mount: 'none', col: ctx.paint });
    const tail = [b.endAt(false)];
    shapeOn(ctx, tail, roundPoly(rect(-0.55, 0.34, 0.55, 0.62), 0.04), 'matte', WELL);
    for (const x of [-0.68, -0.58, 0.58, 0.68]) {
      shapeOn(ctx, tail, ellipse(x, 0.62, 0.045, 0.045, 14), 'chrome', null, 0.007);
      shapeOn(ctx, tail, ellipse(x, 0.62, 0.035, 0.035, 14), 'tail', null, 0.01);
    }
    exhaustTips(ctx, b, [-0.085, 0.085], 0.42, 0.06, { out: 0.16, len: 0.34, tilt: 0.06 });
  },
};

// ================================================================== road-based hypercars
// Ferrari FXX-K Evo (2017): 4896 × 2051 × 1116 mm, wheelbase 2665, 6.3 V12 + HY-KERS.
// LaFerrari's body with twin-plane fixed wing on the shark fin, intakes under the nose bridge.
SPECS.fxxk = {
  length: 4.9,
  width: 2.05,
  front: { z: 1.3, r: 0.34, w: 0.29, track: 0.86 },
  rear: { z: -1.367, r: 0.355, w: 0.35, track: 0.84 },
  gap: 0.045,
  lift: 0.02,
  body: [
    [-2.448, 0.22, 0.6, 0.9, 0.94, 0.86, 0.92, 7, 8],
    [-2.3, 0.15, 0.6, 0.94, 0.99, 0.9, 0.97, 6, 8, 0.1, 0.6],
    [-1.367, 0.09, 0.6, 1.0, 1.025, 0.9, 1.0, 5, 8, 0.14, 0.62],
    [-0.7, 0.08, 0.52, 0.86, 0.98, 0.82, 0.96, 5, 8, 0.04, 0.6],
    [0.25, 0.08, 0.48, 0.76, 0.95, 0.8, 0.93, 5, 8],
    [0.85, 0.08, 0.48, 0.76, 0.98, 0.84, 0.96, 5, 8, 0.08, 0.6],
    [1.3, 0.08, 0.48, 0.8, 1.025, 0.88, 1.0, 6, 8, 0.16, 0.62],
    [1.85, 0.09, 0.38, 0.66, 1.0, 0.84, 0.97, 5.5, 8, 0.12, 0.6],
    [2.3, 0.1, 0.26, 0.48, 0.92, 0.74, 0.88, 4.5, 7, 0.05, 0.6],
    [2.448, 0.11, 0.22, 0.38, 0.84, 0.66, 0.8, 4, 6],
  ],
  cabin: {
    keys: [
      [-2.0, 0.9, 0.5, 0.38, 4.5],
      [-1.5, 0.98, 0.58, 0.44, 4.5],
      [-0.95, 1.06, 0.66, 0.5, 4.2],
      [-0.45, 1.11, 0.7, 0.53, 4],
      [0.0, 1.116, 0.71, 0.54, 4],
      [0.4, 1.06, 0.71, 0.53, 4],
      [0.75, 0.94, 0.7, 0.5, 4],
      [1.05, 0.8, 0.66, 0.46, 4],
    ],
    roofFront: 0.25,
    roofRear: -0.55,
    glassRear: -0.9,
    side: [-0.5, 0.95],
    posts: [],
    corner: 0.88,
    frame: 0.07,
    sill: 0.05,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'dark',
  },
  wheel: { rim: 'center', color: '#1c1d22', lip: '#2b2d33', cap: '#ffd200', tire: 'slick' },
  calipers: '#ffd200',
  interior: { side: 1, seat: [0.36, 0.25, -0.2], lean: 0.45, wheel: 'f1', belt: '#d40000' },
  door: [0.5, 0.15, 0.55],
  livery: (ctx) => [
    { f: F.below(0.34), col: ctx.accent },
    { f: F.stripe(F.below(0.36), 0.025), col: '#f2f2f2' },
    { f: F.and(F.centre(0.06), F.above(0.3)), col: '#f2f2f2' },
  ],
  details: (ctx, b, c) => {
    // intakes either side of the nose bridge, slim lamps on the wing tips
    shapeOn(ctx, ends(b, true), roundPoly([[0.13, 0.3], [0.55, 0.33], [0.6, 0.14], [0.16, 0.13]], 0.04), 'matte', WELL);
    lampOn(ctx, ends(b, true), roundPoly([[0.58, 0.45], [0.86, 0.5], [0.9, 0.44], [0.62, 0.41]], 0.015), 'head', 0.012);
    plateUnder(ctx, b, { y: 0.06, z0: 1.7, z1: b.z1 - 0.04, out: 0.03, front: 0.1 });
    canards(ctx, b, 2.25, [0.18, 0.27]);
    ventOn(ctx, tops(b), roundPoly([[0.16, 1.45], [0.46, 1.45], [0.48, 1.9], [0.2, 1.9]], 0.04), 5, 'u', '#2a2c31');
    const intake = roundPoly([[-0.95, 0.25], [-0.5, 0.25], [-0.42, 0.62], [-0.88, 0.66]], 0.05);
    shapeOn(ctx, sides(b), intake, 'matte', WELL);
    outlineOn(ctx, sides(b), intake, 0.02, 'carbon', CARBON);
    mirrors(ctx, c, 0.72, ctx.paint, 0.9);
    ventOn(ctx, [c.topAt()], rect(-0.34, -1.8, 0.34, -1.05), 6, 'u', '#2a2c31');
    // shark fin and the fixed twin-plane wing
    sidePlate(ctx, [[-0.7, 1.08], [-2.3, 1.18], [-2.42, 1.0], [-1.6, 0.96]], 0, 0.02, CARBON, 'carbon');
    rearWing(ctx, { span: 1.76, chord: 0.34, y: 1.12, z: -2.3, pitch: 0.16, mount: 'none', flap: { chord: 0.16, dy: 0.1, dz: -0.18, pitch: 0.45 }, col: CARBON, bin: 'carbon', plate: { h: 0.3, len: 0.5, dy: 0.02 }, plateCol: CARBON });
    const tail = [b.endAt(false)];
    for (const x of [-0.78, -0.6, 0.6, 0.78]) shapeOn(ctx, tail, ellipse(x, 0.8, 0.06, 0.06, 16), 'tail', null, 0.009);
    ventOn(ctx, tail, rect(-0.45, 0.46, 0.45, 0.74), 3, 'u', '#2a2c31', { w: 0.012 });
    // big round pipes at the outer ends of the diffuser
    for (const x of [-0.76, 0.76]) cutOut(ctx, b, ellipse(x, 0.5, 0.09, 0.09, 22));
    exhaustTips(ctx, b, [-0.76, 0.76], 0.5, 0.066, { out: 0.05, col: '#c4c7cc' });
    diffuser(ctx, b, { x: 0.86, y0: 0.15, y1: 0.4, fins: [0.2, 0.45, 0.68] });
  },
};

// McLaren Senna GTR (2019): 4744 × 2050 × 1197 mm, wheelbase 2670, 4.0 V8 twin turbo.
// Teardrop canopy, huge intakes, the wing high on swan necks, one slash-cut pipe out of the deck.
SPECS.sennagtr = {
  length: 4.74,
  width: 2.05,
  front: { z: 1.27, r: 0.34, w: 0.3, track: 0.87 },
  rear: { z: -1.4, r: 0.355, w: 0.35, track: 0.84 },
  gap: 0.045,
  lift: 0.02,
  body: [
    [-2.372, 0.24, 0.6, 0.92, 0.94, 0.86, 0.92, 7, 8],
    [-2.2, 0.16, 0.62, 0.97, 0.99, 0.9, 0.97, 6, 8, 0.08, 0.6],
    [-1.4, 0.09, 0.62, 1.0, 1.025, 0.9, 1.0, 5.5, 8, 0.1, 0.62],
    [-0.7, 0.08, 0.55, 0.88, 0.98, 0.82, 0.96, 5, 8],
    [0.25, 0.08, 0.5, 0.78, 0.95, 0.8, 0.93, 5, 8],
    [0.85, 0.08, 0.5, 0.78, 0.98, 0.84, 0.96, 5, 8, 0.06, 0.6],
    [1.27, 0.08, 0.5, 0.8, 1.025, 0.88, 1.0, 6, 8, 0.12, 0.62],
    [1.85, 0.09, 0.4, 0.66, 1.0, 0.84, 0.97, 5.5, 8, 0.1, 0.6],
    [2.25, 0.1, 0.28, 0.5, 0.94, 0.76, 0.9, 4.5, 7, 0.05, 0.6],
    [2.372, 0.11, 0.24, 0.42, 0.88, 0.68, 0.84, 4, 6],
  ],
  cabin: {
    keys: [
      [-2.05, 0.96, 0.5, 0.38, 4.2],
      [-1.5, 1.05, 0.6, 0.46, 4.2],
      [-0.95, 1.14, 0.68, 0.52, 4],
      [-0.45, 1.19, 0.72, 0.55, 3.8],
      [0.0, 1.197, 0.73, 0.56, 3.8],
      [0.4, 1.14, 0.73, 0.55, 3.8],
      [0.75, 1.0, 0.72, 0.52, 3.8],
      [1.05, 0.84, 0.68, 0.47, 3.8],
    ],
    roofFront: 0.25,
    roofRear: -0.5,
    glassRear: -0.85,
    side: [-0.5, 0.95],
    posts: [],
    corner: 0.9,
    frame: 0.07,
    sill: 0.05,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'dark',
  },
  wheel: { rim: 'center', color: '#1c1d22', lip: '#2b2d33', cap: '#ff7a00', tire: 'slick' },
  calipers: '#ff7a00',
  interior: { side: 1, seat: [0.36, 0.26, -0.2], lean: 0.42, wheel: 'gt', cage: '#ff7a00', belt: '#1f2937' },
  door: [0.5, 0.15, 0.55],
  livery: (ctx) => [
    { f: F.below(0.32), col: ctx.accent },
    { f: F.and(F.above(0.7), F.ahead(0.9), F.outside(0.5)), col: ctx.accent },
  ],
  details: (ctx, b, c) => {
    // small dark lamp pods, big corner intakes, splitter, louvres on the wings
    lampOn(ctx, ends(b, true), roundPoly([[0.56, 0.4], [0.82, 0.44], [0.86, 0.38], [0.6, 0.35]], 0.012), 'head', 0.01);
    shapeOn(ctx, ends(b, true), roundPoly([[0.1, 0.32], [0.52, 0.34], [0.58, 0.13], [0.14, 0.12]], 0.04), 'matte', WELL);
    plateUnder(ctx, b, { y: 0.05, z0: 1.6, z1: b.z1 - 0.04, out: 0.04, front: 0.14 });
    canards(ctx, b, 2.2, [0.18, 0.27]);
    ventOn(ctx, tops(b), roundPoly([[0.6, 0.95], [0.92, 0.98], [0.92, 1.55], [0.62, 1.5]], 0.03), 7, 'u', '#2a2c31');
    const intake = roundPoly([[-1.0, 0.22], [-0.45, 0.22], [-0.38, 0.72], [-0.9, 0.76]], 0.06);
    shapeOn(ctx, sides(b), intake, 'matte', WELL);
    outlineOn(ctx, sides(b), intake, 0.02, 'carbon', CARBON);
    mirrors(ctx, c, 0.72, CARBON, 0.9);
    ventOn(ctx, [c.topAt()], rect(-0.34, -1.85, 0.34, -1.15), 6, 'u', '#2a2c31');
    // one slash-cut pipe up out of the deck, the wing high on swan necks, slim tail lamps
    pipes(ctx, [0], c.sec(-1.95).yt + 0.05, -2.02, 0.07, 0.5, { wide: 1.35, cut: -0.6, len: 0.2 });
    rearWing(ctx, { span: 1.9, chord: 0.4, y: 1.42, z: -2.15, pitch: 0.24, mount: 'swan', strutX: 0.3, deck: () => c.sec(-1.6).yt, col: CARBON, bin: 'carbon', plate: { h: 0.36, len: 0.56, dy: -0.06 }, plateCol: CARBON });
    const tail = [b.endAt(false)];
    lampOn(ctx, ends(b, false), roundPoly([[0.5, 0.86], [0.88, 0.86], [0.9, 0.82], [0.52, 0.82]], 0.01), 'tail', 0.008);
    ventOn(ctx, tail, rect(-0.8, 0.45, 0.8, 0.78), 4, 'u', '#2a2c31', { w: 0.012 });
    diffuser(ctx, b, { x: 0.86, y0: 0.18, y1: 0.44, fins: [0.2, 0.45, 0.7] });
    banner(ctx, c, GLOSS);
  },
};

// Lamborghini Essenza SCV12 (2020): ~4967 × 2045 × 1150 mm, 6.5 V12 fed by the big roof scoop.
// Hard-edged wedge, Y lamps, hexagon intakes, a giant wing on swan necks.
SPECS.essenza = {
  length: 4.96,
  width: 2.05,
  front: { z: 1.36, r: 0.34, w: 0.3, track: 0.86 },
  rear: { z: -1.54, r: 0.355, w: 0.35, track: 0.85 },
  gap: 0.045,
  lift: 0.02,
  body: [
    [-2.48, 0.25, 0.62, 0.92, 0.94, 0.88, 0.92, 8, 8],
    [-2.3, 0.16, 0.62, 0.97, 0.99, 0.92, 0.97, 7, 8, 0.06, 0.6],
    [-1.54, 0.09, 0.6, 0.98, 1.022, 0.92, 1.0, 6.5, 8, 0.08, 0.62],
    [-0.75, 0.08, 0.52, 0.86, 0.97, 0.84, 0.95, 6, 8],
    [0.25, 0.08, 0.48, 0.76, 0.95, 0.82, 0.93, 6, 8],
    [0.9, 0.08, 0.48, 0.76, 0.98, 0.86, 0.96, 6, 8, 0.06, 0.6],
    [1.36, 0.08, 0.48, 0.78, 1.022, 0.9, 1.0, 7, 8, 0.12, 0.62],
    [1.95, 0.09, 0.38, 0.64, 1.0, 0.86, 0.97, 6.5, 8, 0.08, 0.6],
    [2.35, 0.1, 0.26, 0.46, 0.93, 0.76, 0.9, 5.5, 7, 0.04, 0.6],
    [2.48, 0.11, 0.22, 0.38, 0.86, 0.68, 0.82, 5, 6],
  ],
  cabin: {
    keys: [
      [-2.1, 0.92, 0.55, 0.42, 5],
      [-1.55, 1.0, 0.62, 0.48, 5],
      [-1.0, 1.08, 0.68, 0.52, 4.8],
      [-0.5, 1.13, 0.72, 0.55, 4.6],
      [-0.05, 1.15, 0.73, 0.56, 4.6],
      [0.35, 1.08, 0.73, 0.55, 4.6],
      [0.7, 0.95, 0.72, 0.52, 4.6],
      [1.0, 0.8, 0.68, 0.48, 4.6],
    ],
    roofFront: 0.2,
    roofRear: -0.55,
    glassRear: -0.9,
    side: [-0.5, 0.92],
    posts: [],
    corner: 0.85,
    frame: 0.07,
    sill: 0.05,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'dark',
  },
  wheel: { rim: 'center', color: '#1c1d22', lip: '#2b2d33', cap: '#7ac943', tire: 'slick' },
  calipers: '#7ac943',
  interior: { side: 1, seat: [0.36, 0.26, -0.24], lean: 0.45, wheel: 'f1', belt: '#7ac943' },
  door: [0.5, 0.1, 0.55],
  livery: (ctx) => [
    { f: F.below(0.3), col: CARBON },
    { f: F.and(F.stripe(F.under(-2.4, 0.62, 2.4, 0.34), 0.05), F.outside(0.7)), col: ctx.accent },
  ],
  details: (ctx, b, c) => {
    // Y-shaped lamps, hexagon intakes, the nose bridge
    shapeOn(ctx, ends(b, true), roundPoly([[0.52, 0.44], [0.9, 0.5], [0.92, 0.34], [0.56, 0.38]], 0.02), 'paint', GLOSS, 0.005);
    shapeOn(ctx, ends(b, true), [[0.56, 0.44], [0.74, 0.45], [0.88, 0.49], [0.89, 0.46], [0.79, 0.425], [0.88, 0.37], [0.86, 0.355], [0.74, 0.415], [0.57, 0.415]], 'head', null, 0.009);
    shapeOn(ctx, ends(b, true), [[0.12, 0.3], [0.42, 0.32], [0.52, 0.22], [0.46, 0.12], [0.16, 0.12], [0.1, 0.21]], 'matte', WELL);
    shapeOn(ctx, ends(b, true), [[0.6, 0.3], [0.84, 0.3], [0.88, 0.14], [0.64, 0.13]], 'matte', WELL);
    plateUnder(ctx, b, { y: 0.05, z0: 1.7, z1: b.z1 - 0.04, out: 0.04, front: 0.12 });
    canards(ctx, b, 2.32, [0.16, 0.25]);
    ventOn(ctx, tops(b), [[0.14, 1.55], [0.48, 1.5], [0.5, 1.95], [0.18, 2.0]], 5, 'u', '#2a2c31');
    ventOn(ctx, tops(b), [[0.62, 1.0], [0.9, 1.02], [0.9, 1.5], [0.64, 1.46]], 6, 'u', '#2a2c31');
    const intake: Pt[] = [[-1.08, 0.2], [-0.52, 0.2], [-0.42, 0.56], [-0.62, 0.74], [-1.0, 0.7]];
    shapeOn(ctx, sides(b), intake, 'matte', WELL);
    outlineOn(ctx, sides(b), intake, 0.022, 'carbon', CARBON);
    mirrors(ctx, c, 0.7, CARBON, 0.9);
    roofScoop(ctx, c, { z0: -1.45, z1: 0.0, w: 0.22, h: 0.15, col: ctx.paint });
    ventOn(ctx, [c.topAt()], rect(-0.4, -2.0, 0.4, -1.5), 5, 'u', '#2a2c31');
    // giant wing, hexagon tail lamps, pipes high in the tail, diffuser
    rearWing(ctx, { span: 1.96, chord: 0.44, y: 1.3, z: -2.25, pitch: 0.22, mount: 'swan', strutX: 0.36, deck: () => c.sec(-1.75).yt, col: CARBON, bin: 'carbon', flap: { chord: 0.16, dy: 0.1, dz: -0.24, pitch: 0.5 }, plate: { h: 0.38, len: 0.62, dy: -0.04 }, plateCol: CARBON });
    const tail = [b.endAt(false)];
    for (const s2 of [-1, 1]) shapeOn(ctx, tail, [[s2 * 0.5, 0.86], [s2 * 0.88, 0.86], [s2 * 0.9, 0.8], [s2 * 0.72, 0.8], [s2 * 0.58, 0.72], [s2 * 0.52, 0.76]], 'tail', null, 0.009);
    ventOn(ctx, tail, rect(-0.3, 0.5, 0.3, 0.76), 3, 'u', '#2a2c31', { w: 0.012 });
    for (const x of [-0.46, 0.46]) cutOut(ctx, b, ellipse(x, 0.58, 0.095, 0.095, 6));
    exhaustTips(ctx, b, [-0.46, 0.46], 0.58, 0.066, { out: 0.06 });
    diffuser(ctx, b, { x: 0.88, y0: 0.18, y1: 0.46, fins: [0.2, 0.45, 0.7] });
  },
};

// Mercedes-AMG ONE (2022): 4756 × 2010 × 1261 mm, wheelbase 2720, the 1.6 V6 hybrid from F1.
// Roof intake and shark fin like the race car, louvred wings, wing over the tail, central exhaust.
SPECS.amgone = {
  length: 4.76,
  width: 2.01,
  front: { z: 1.278, r: 0.34, w: 0.285, track: 0.85 },
  rear: { z: -1.442, r: 0.355, w: 0.335, track: 0.83 },
  gap: 0.045,
  lift: 0.02,
  body: [
    [-2.378, 0.26, 0.6, 0.9, 0.92, 0.86, 0.9, 7, 8],
    [-2.2, 0.17, 0.62, 0.96, 0.97, 0.9, 0.95, 6, 8, 0.06, 0.6],
    [-1.442, 0.1, 0.62, 1.0, 1.005, 0.9, 0.98, 5.5, 8, 0.08, 0.62],
    [-0.7, 0.09, 0.55, 0.9, 0.96, 0.82, 0.94, 5, 8],
    [0.25, 0.09, 0.52, 0.82, 0.94, 0.8, 0.92, 5, 8],
    [0.85, 0.09, 0.52, 0.82, 0.97, 0.84, 0.95, 5, 8, 0.05, 0.6],
    [1.278, 0.09, 0.52, 0.84, 1.005, 0.88, 0.98, 6, 8, 0.1, 0.62],
    [1.85, 0.1, 0.42, 0.7, 0.98, 0.84, 0.95, 5.5, 8, 0.08, 0.6],
    [2.25, 0.11, 0.3, 0.54, 0.92, 0.76, 0.88, 4.5, 7, 0.04, 0.6],
    [2.378, 0.12, 0.26, 0.45, 0.86, 0.68, 0.82, 4, 6],
  ],
  cabin: {
    keys: [
      [-2.1, 0.98, 0.5, 0.36, 4],
      [-1.5, 1.08, 0.6, 0.44, 4],
      [-0.95, 1.18, 0.68, 0.5, 3.8],
      [-0.45, 1.24, 0.72, 0.54, 3.6],
      [0.0, 1.25, 0.73, 0.55, 3.6],
      [0.4, 1.18, 0.73, 0.54, 3.6],
      [0.75, 1.02, 0.72, 0.51, 3.6],
      [1.05, 0.86, 0.68, 0.46, 3.6],
    ],
    roofFront: 0.2,
    roofRear: -0.55,
    glassRear: -0.85,
    side: [-0.5, 0.95],
    posts: [],
    corner: 0.88,
    frame: 0.07,
    sill: 0.05,
    frameColor: 'dark',
    roof: 'paint',
    deck: 'dark',
  },
  wheel: { rim: 'split5', color: '#2b2d33', tire: 'slick' },
  calipers: '#c9ccd2',
  interior: { side: 1, seat: [0.36, 0.28, -0.22], lean: 0.42, wheel: 'f1', belt: '#1f2937', pad: '#3a3c42' },
  door: [0.52, 0.15, 0.5],
  livery: (ctx) => [{ f: F.below(0.36), col: ctx.accent }],
  details: (ctx, b, c) => {
    // slim lamps, big intakes and the splitter; louvres over the front wheels
    lampOn(ctx, ends(b, true), roundPoly([[0.5, 0.48], [0.84, 0.54], [0.88, 0.48], [0.56, 0.44]], 0.015), 'head', 0.012);
    shapeOn(ctx, ends(b, true), roundPoly([[0.1, 0.36], [0.5, 0.38], [0.56, 0.15], [0.12, 0.14]], 0.04), 'matte', WELL);
    shapeOn(ctx, ends(b, true), roundPoly([[0.62, 0.34], [0.84, 0.34], [0.86, 0.16], [0.64, 0.15]], 0.03), 'matte', WELL);
    plateUnder(ctx, b, { y: 0.07, z0: 1.75, z1: b.z1 - 0.04, out: 0.02, front: 0.08 });
    ventOn(ctx, tops(b), roundPoly([[0.6, 0.98], [0.92, 1.0], [0.92, 1.55], [0.62, 1.52]], 0.03), 8, 'u', '#2a2c31');
    const intake = roundPoly([[-1.0, 0.26], [-0.5, 0.26], [-0.44, 0.6], [-0.92, 0.64]], 0.05);
    shapeOn(ctx, sides(b), intake, 'matte', WELL);
    mirrors(ctx, c, 0.72, ctx.accent, 0.9);
    // roof intake and the shark fin down the engine cover
    roofScoop(ctx, c, { z0: -0.95, z1: -0.05, w: 0.14, h: 0.1, col: ctx.accent });
    sidePlate(ctx, [[-0.9, 1.2], [-2.15, 1.1], [-2.2, 0.98], [-1.2, 1.0]], 0, 0.018, ctx.accent);
    ventOn(ctx, [c.topAt()], rect(-0.36, -1.85, 0.36, -1.1), 6, 'u', '#2a2c31');
    rearWing(ctx, { span: 1.78, chord: 0.3, y: 1.08, z: -2.25, pitch: 0.14, mount: 'none', flap: { chord: 0.14, dy: 0.08, dz: -0.16, pitch: 0.4 }, col: ctx.accent, plate: { h: 0.24, len: 0.42, dy: -0.02 }, plateCol: ctx.accent });
    const tail = [b.endAt(false)];
    lampOn(ctx, tail, roundPoly(rect(-0.86, 0.8, 0.86, 0.84), 0.01), 'tail', 0.008);
    ventOn(ctx, tail, rect(-0.6, 0.48, 0.6, 0.74), 3, 'u', '#2a2c31', { w: 0.012 });
    // the Formula 1 engine's outlet: the turbine pipe with the two wastegate pipes under it
    cutOut(ctx, b, roundPoly([[-0.1, 0.35], [0.1, 0.35], [0.12, 0.58], [-0.12, 0.58]], 0.04));
    exhaustTips(ctx, b, [0], 0.5, 0.06, { out: 0.07 });
    exhaustTips(ctx, b, [-0.042, 0.042], 0.395, 0.024, { out: 0.06, len: 0.12 });
    diffuser(ctx, b, { x: 0.84, y0: 0.2, y1: 0.34, fins: [0.25, 0.5, 0.72] });
  },
};
