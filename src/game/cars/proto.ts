/*
 * Le Mans prototypes (LMP1, LMH, LMDh) and the Valkyrie AMR Pro. They share one layout: tall front
 * wings over the wheels with deep channels between them and the raised nose keel, a narrow cockpit
 * canopy, low sidepods, wide rear wings over the rear wheels, the shark fin down the engine cover and
 * a full-width wing at the tail. Measurements are the real cars' (length, width, height, wheelbase,
 * tyres); each car has its own lamps, wing mount and livery.
 */
import * as THREE from 'three';
import { type ClosedSpec, banner, diffuser, pod, rect, shifted, ventOn } from './closed';
import type { Interior } from './cockpit';
import {
  type Bin,
  Body,
  CARBON,
  type Col,
  type Ctx,
  F,
  GLOSS,
  HALF,
  type Layer,
  type PipeLook,
  type Pt,
  type Surf,
  T,
  V,
  WELL,
  type WheelLook,
  type WheelSet,
  ellipse,
  ends,
  exhaustTips,
  lampOn,
  mirrorPod,
  pipe,
  plateUnder,
  rb,
  rearWing,
  roundPoly,
  shapeOn,
  sidePlate,
  sides,
  tube,
} from './core';

interface LmpOpts {
  length: number;
  width: number;
  /** roof of the canopy */
  height: number;
  front: WheelSet;
  rear: WheelSet;
  /** tops of the front wings, the sidepods, the rear wings and the tail */
  frontH: number;
  podH: number;
  rearH: number;
  tailH: number;
  /** nose keel height at the front axle */
  noseH: number;
  /** middle of the cockpit */
  zc: number;
  /** canopy length behind / ahead of zc */
  canopy?: [number, number];
  wheel: WheelLook;
  rearWheel?: Partial<WheelLook>;
  calipers?: string | false;
  interior: Interior;
  door: [number, number, number];
  livery?: (ctx: Ctx) => Layer[];
  /** the wing: central swan neck, two struts or only the endplates */
  wing: { mount: 'swan' | 'struts' | 'none'; chord?: number; dy?: number; col?: (ctx: Ctx) => Col };
  details: (ctx: Ctx, b: Body, o: LmpOpts, paint: (geo: THREE.BufferGeometry, bin?: Bin) => void) => void;
}

/** body, canopy and the parts every prototype has; the car adds its lamps and livery */
function lmp(o: LmpOpts): ClosedSpec {
  const hw = o.width / 2;
  const Lh = o.length / 2;
  const zf = o.front.z;
  const zr = o.rear.z;
  const fd = o.frontH - 0.27;
  const rd = Math.max(0.08, o.rearH - o.podH - 0.08);
  const [cb, cf] = o.canopy ?? [1.4, 1.05];
  const H = o.height;
  return {
    length: o.length,
    width: o.width,
    front: o.front,
    rear: o.rear,
    gap: 0.045,
    lift: 0.02,
    keel: true,
    body: [
      [-Lh, 0.24, 0.52, o.tailH, hw - 0.08, hw - 0.12, hw - 0.1, 7, 8, rd * 0.7, 0.6],
      [-Lh + 0.14, 0.17, 0.52, o.tailH + 0.04, hw - 0.04, hw - 0.1, hw - 0.06, 6, 8, rd * 0.85, 0.62],
      [zr, 0.09, 0.5, o.rearH, hw - 0.02, hw - 0.1, hw - 0.04, 6, 8, rd, 0.6],
      [zr + 0.75, 0.08, 0.42, (o.rearH + o.podH) / 2, hw - 0.05, hw - 0.16, hw - 0.07, 5, 8, rd * 0.3, 0.6],
      [o.zc, 0.08, 0.36, o.podH, hw - 0.06, hw - 0.22, hw - 0.08, 5, 8],
      [zf - 0.6, 0.08, 0.42, (o.podH + o.frontH) / 2, hw - 0.05, hw - 0.15, hw - 0.07, 5, 8, fd * 0.45, 0.62],
      [zf, 0.08, 0.48, o.frontH, hw - 0.02, hw - 0.1, hw - 0.04, 6, 8, fd, 0.62],
      [zf + 0.55, 0.08, 0.36, o.frontH - 0.16, hw - 0.05, hw - 0.14, hw - 0.07, 6, 8, fd * 0.8, 0.62],
      [Lh - 0.1, 0.08, 0.24, 0.5, hw - 0.12, hw - 0.24, hw - 0.14, 5, 7, 0.2, 0.6],
      [Lh, 0.08, 0.18, 0.36, hw - 0.18, hw - 0.32, hw - 0.2, 4, 6, 0.08, 0.6],
    ],
    cabin: {
      keys: [
        [o.zc - cb, o.podH + 0.1, 0.3, 0.16, 3],
        [o.zc - cb * 0.62, H - 0.14, 0.4, 0.25, 3],
        [o.zc - cb * 0.28, H - 0.03, 0.46, 0.29, 3],
        [o.zc, H, 0.48, 0.31, 3],
        [o.zc + cf * 0.33, H - 0.05, 0.48, 0.3, 3],
        [o.zc + cf * 0.7, H - 0.2, 0.46, 0.28, 3],
        [o.zc + cf, o.podH + 0.06, 0.4, 0.23, 3],
      ],
      roofFront: o.zc + cf * 0.22,
      roofRear: o.zc - cb * 0.28,
      glassRear: o.zc - cb * 0.5,
      side: [o.zc - cb * 0.25, o.zc + cf * 0.72],
      posts: [],
      corner: 1.0,
      frame: 0.07,
      sill: 0.06,
      frameColor: 'paint',
      roof: 'paint',
      deck: 'paint',
    },
    wheel: o.wheel,
    rearWheel: o.rearWheel,
    calipers: o.calipers,
    interior: o.interior,
    door: o.door,
    livery: o.livery,
    details: (ctx, b, c, _s, paint) => {
      // nose keel between the front wings: goes on from the edge of the canopy, narrower and lower to the tip
      const e = c.sec(c.zf);
      const mid = (a: number, d: number) => (a + d) / 2;
      const keel = new Body([
        [c.zf - 0.012, 0.15, e.ym, e.yt + 0.003, e.w + 0.003, e.wt + 0.003, e.w * 0.9, e.nt, 3],
        [mid(c.zf, zf), 0.145, mid(e.ym, o.noseH - 0.1), mid(e.yt, o.noseH) + 0.012, mid(e.w, 0.25), mid(e.wt, 0.19), mid(e.w, 0.23), 3, 3],
        [zf, 0.14, o.noseH - 0.12, o.noseH, 0.24, 0.18, 0.22, 3.5, 3],
        [Lh - 0.2, 0.12, 0.3, 0.385, 0.21, 0.16, 0.19, 3, 3],
        [Lh - 0.045, 0.1, 0.2, 0.3, 0.19, 0.145, 0.17, 3, 3],
      ]);
      paint(keel.geometry(() => ctx.paint));
      // the gap all round the tub: canopy and nose against the bodywork beside them
      const gap: [THREE.Vector3[], THREE.Vector3[]] = [[], []];
      for (const [s, z0, z1] of [[c, c.zb + 0.02, c.zf - 0.02], [keel, c.zf + 0.04, Lh - 0.32]] as const)
        for (let z = z0; z < z1 + 0.03; z += 0.06) {
          const p = meet(s, b, Math.min(z, z1));
          gap[0].push(p);
          gap[1].push(V(-p.x, p.y, p.z));
        }
      for (const line of gap) ctx.kit.add('matte', tube(line, 0.0055, line.length * 3, 5), WELL);
      plateUnder(ctx, b, { y: 0.04, z0: zf + 0.3, z1: Lh - 0.04, out: 0.02, front: 0.07 });
      // sidepod mouths behind the front wheels
      const mouth = roundPoly(rect(zf - 0.95, o.podH - 0.26, zf - 0.55, o.podH - 0.04), 0.04);
      shapeOn(ctx, sides(b), mouth, 'matte', WELL);
      // mirrors on stalks from the front wings
      mirrorPod(ctx, V(hw - 0.3, o.frontH - 0.06, zf - 0.62), V(hw - 0.36, o.frontH - 0.2, zf - 0.5), CARBON, 0.16, 0.07);
      // shark fin, the wing, its endplates with the lamps, the diffuser
      sidePlate(ctx, [[o.zc - cb * 0.4, H - 0.06], [-Lh + 0.3, o.rearH + 0.18], [-Lh + 0.18, o.rearH - 0.1], [o.zc - cb * 0.9, o.podH + 0.04]], 0, 0.018, ctx.paint);
      const span = o.width - 0.14;
      const wy = o.rearH + 0.1 + (o.wing.dy ?? 0);
      const wz = -Lh + 0.22;
      const chord = o.wing.chord ?? 0.32;
      rearWing(ctx, {
        span,
        chord,
        y: wy,
        z: wz,
        pitch: 0.18,
        mount: o.wing.mount,
        strutX: o.wing.mount === 'swan' ? 0.02 : 0.18,
        deck: (x) => b.topY(wz + 0.3, x),
        col: o.wing.col?.(ctx) ?? CARBON,
        bin: 'carbon',
        plate: { h: 0.38, len: 0.5, dy: -0.13, dz: 0.02 },
        plateCol: o.wing.col?.(ctx) ?? CARBON,
      });
      for (const s2 of [-1, 1]) ctx.kit.add('tail', rb(0.018, 0.16, 0.04, 0.006, 1), null, T(s2 * (span / 2 + 0.006), wy - 0.12, wz - 0.22));
      lampOn(ctx, [b.endAt(false)], rect(-0.05, 0.5, 0.05, 0.55), 'tail', 0.008);
      diffuser(ctx, b, { x: hw - 0.22, y0: 0.24, y1: 0.42, fins: [0.15, 0.4, 0.62] });
      ventOn(ctx, [c.topAt()], rect(-0.18, o.zc - cb * 0.95, 0.18, o.zc - cb * 0.6), 4, 'u', '#2a2c31');
      o.details(ctx, b, o, paint);
      banner(ctx, c, GLOSS, 0.1);
    },
  };
}

/** where the left side of a surface comes out of the body at the station z */
function meet(s: Surf, b: Body, z: number) {
  const p = V();
  let lo = 0;
  let hi = HALF;
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    s.point(z, m, p);
    if (p.y < b.topY(z, p.x)) lo = m;
    else hi = m;
  }
  return s.point(z, hi, p);
}

/** four-point lamps on the front wings (Porsche) */
function fourPoint(ctx: Ctx, b: Body, x: number, y: number) {
  const m = ends(b, true);
  shapeOn(ctx, m, roundPoly(rect(x - 0.1, y - 0.08, x + 0.1, y + 0.08), 0.03), 'paint', GLOSS, 0.005);
  for (const [dx, dy] of [[-0.05, 0.04], [0.05, 0.04], [-0.05, -0.04], [0.05, -0.04]]) shapeOn(ctx, m, ellipse(x + dx, y + dy, 0.022, 0.022, 10), 'head', null, 0.01);
}

/**
 * A pipe on the engine deck, looking out of a fairing that is open to the back: mouth at (x, z), the gas
 * leaves backwards and up by `tilt`. `run`: length of the fairing, `h`: its height over the pipe.
 */
function deckPipe(ctx: Ctx, b: Body, x: number, z: number, r: number, tilt: number, o: PipeLook & { run?: number; fairing?: Col } = {}) {
  const w = r * (o.wide ?? 1) + 0.028;
  const h = r * 2 + 0.03;
  const run = o.run ?? 0.5;
  const deck = (k: number) => b.topY(z + run * k, x);
  const at = (k: number, w2: number, h2: number) => [z + run * k, deck(k) - 0.06, deck(k) + h2 * 0.35, deck(k) + h2, w * w2 + 0.02, w * w2 * 0.8, w * w2 + 0.03, 3, 3];
  const p = pod(ctx, [at(0, 1, h), at(0.35, 0.98, h * 0.92), at(0.7, 0.8, h * 0.55), at(1, 0.5, 0.004)], o.fairing ?? ctx.paint, 'paint', T(x, 0, 0));
  const y = deck(0) + h * 0.52;
  shapeOn(ctx, [shifted(p.endAt(false), x)], ellipse(x, y, w - 0.006, h * 0.45, 20), 'matte', WELL, 0.004);
  // the mouth stands out of the rounded end of the fairing
  pipe(ctx, V(x, y + Math.sin(tilt) * 0.03, z - 0.062), V(0, Math.sin(tilt), -Math.cos(tilt)), r, { len: 0.14, ...o });
}

const LMH_WHEEL: WheelLook = { rim: 'center', color: '#1c1d22', lip: '#2b2d33', tire: 'slick' };

export const PROTO_SPECS: Record<string, ClosedSpec> = {};

// Porsche 919 Hybrid (2017 Le Mans winner): 4650 × 1900 × 1050 mm, 2.0 V4 turbo + two hybrid systems.
PROTO_SPECS.p919 = lmp({
  length: 4.65,
  width: 1.9,
  height: 1.05,
  front: { z: 1.325, r: 0.355, w: 0.31, track: 0.795 },
  rear: { z: -1.575, r: 0.355, w: 0.31, track: 0.795 },
  frontH: 0.88,
  podH: 0.6,
  rearH: 0.88,
  tailH: 0.82,
  noseH: 0.48,
  zc: -0.05,
  wheel: { ...LMH_WHEEL, cap: '#d5001c' },
  calipers: '#d5001c',
  interior: { side: -1, seat: [0.2, 0.24, -0.2], lean: 0.55, wheel: 'f1', belt: '#d5001c' },
  door: [0.45, -0.2, 0.5],
  livery: (ctx) => [
    { f: F.below(0.3), col: '#111214' },
    { f: F.and(F.stripe(F.below(0.44), 0.07), F.outside(0.5)), col: ctx.accent },
    { f: F.and(F.above(0.74), F.outside(0.55), F.ahead(0.7)), col: ctx.accent },
  ],
  wing: { mount: 'none' },
  details: (ctx, b) => {
    fourPoint(ctx, b, 0.72, 0.7);
    // two oval outlets on the deck, one on each side of the fin; the gas leaves under the wing
    for (const x of [-0.27, 0.27]) deckPipe(ctx, b, x, -1.62, 0.046, 0.1, { wide: 1.55, cut: -0.5 });
  },
});

// Toyota GR010 Hybrid (2021): 4900 × 2000 × 1150 mm, 3.5 V6 twin turbo + front hybrid motor.
PROTO_SPECS.gr010 = lmp({
  length: 4.9,
  width: 2.0,
  height: 1.15,
  front: { z: 1.4, r: 0.355, w: 0.29, track: 0.82 },
  rear: { z: -1.65, r: 0.355, w: 0.34, track: 0.82 },
  frontH: 0.92,
  podH: 0.62,
  rearH: 0.95,
  tailH: 0.9,
  noseH: 0.5,
  zc: -0.1,
  wheel: { ...LMH_WHEEL, cap: '#eb0a1e' },
  calipers: '#eb0a1e',
  interior: { side: -1, seat: [0.21, 0.25, -0.26], lean: 0.5, wheel: 'f1', belt: '#eb0a1e' },
  door: [0.48, -0.25, 0.5],
  livery: (ctx) => [
    { f: F.and(F.stripe(F.under(-2.5, 0.85, 2.5, 0.35), 0.16), F.outside(0.5)), col: ctx.accent },
    { f: F.and(F.stripe(F.under(-2.5, 0.72, 2.5, 0.22), 0.04), F.outside(0.5)), col: '#f2f2f2' },
    { f: F.and(F.above(0.8), F.outside(0.6), F.ahead(0.9)), col: '#f2f2f2' },
  ],
  wing: { mount: 'swan', dy: 0.04 },
  details: (ctx, b) => {
    lampOn(ctx, ends(b, true), roundPoly([[0.58, 0.82], [0.88, 0.84], [0.9, 0.78], [0.6, 0.76]], 0.015), 'head', 0.01);
    shapeOn(ctx, ends(b, true), roundPoly(rect(0.62, 0.6, 0.86, 0.7), 0.03), 'matte', WELL);
    // two round pipes just ahead of the trailing edge, left and right of the fin
    for (const x of [-0.31, 0.31]) deckPipe(ctx, b, x, -2.16, 0.055, 0.12, { run: 0.6 });
  },
});

// Ferrari 499P (2023 Le Mans winner): 5100 × 2000 × 1060 mm, wheelbase 3150, 3.0 V6 twin turbo hybrid.
PROTO_SPECS.f499p = lmp({
  length: 5.1,
  width: 2.0,
  height: 1.06,
  front: { z: 1.45, r: 0.355, w: 0.29, track: 0.82 },
  rear: { z: -1.7, r: 0.355, w: 0.34, track: 0.82 },
  frontH: 0.86,
  podH: 0.58,
  rearH: 0.9,
  tailH: 0.86,
  noseH: 0.46,
  zc: -0.05,
  wheel: { ...LMH_WHEEL, cap: '#ffd200' },
  calipers: '#ffd200',
  interior: { side: -1, seat: [0.2, 0.24, -0.2], lean: 0.55, wheel: 'f1', belt: '#ffd200' },
  door: [0.45, -0.2, 0.5],
  livery: (ctx) => [
    { f: F.below(0.3), col: '#111214' },
    { f: F.and(F.stripe(F.below(0.33), 0.03), F.outside(0.5)), col: ctx.accent },
    { f: F.and(F.centre(0.05), F.above(0.3)), col: ctx.accent },
  ],
  wing: { mount: 'swan' },
  details: (ctx, b) => {
    lampOn(ctx, ends(b, true), roundPoly([[0.55, 0.74], [0.9, 0.78], [0.92, 0.74], [0.57, 0.7]], 0.01), 'head', 0.008);
    shapeOn(ctx, ends(b, true), roundPoly([[0.6, 0.56], [0.86, 0.6], [0.88, 0.5], [0.64, 0.48]], 0.03), 'matte', WELL);
    ctx.kit.add('tail', rb(1.6, 0.014, 0.014, 0.005, 1), null, T(0, 1.0, -2.47));
    // one round pipe each side of the engine cover, between the cockpit and the rear wheel
    for (const x of [-0.46, 0.46]) deckPipe(ctx, b, x, -1.0, 0.05, 0.16, { run: 0.42 });
  },
});

// Audi R18 e-tron quattro (2014 Le Mans winner): 4650 × 1900 × 1050 mm, 4.0 V6 TDI + front hybrid.
PROTO_SPECS.r18 = lmp({
  length: 4.65,
  width: 1.9,
  height: 1.05,
  front: { z: 1.375, r: 0.355, w: 0.31, track: 0.795 },
  rear: { z: -1.595, r: 0.355, w: 0.31, track: 0.795 },
  frontH: 0.86,
  podH: 0.6,
  rearH: 0.88,
  tailH: 0.84,
  noseH: 0.47,
  zc: -0.05,
  wheel: { ...LMH_WHEEL, cap: '#d10a11' },
  calipers: '#d10a11',
  interior: { side: -1, seat: [0.2, 0.24, -0.2], lean: 0.55, wheel: 'f1', belt: '#d10a11' },
  door: [0.45, -0.2, 0.5],
  livery: (ctx) => [
    { f: F.below(0.3), col: '#111214' },
    { f: F.and(F.under(-2.4, 0.62, 1.6, 0.3), F.over(-2.4, 0.46, 1.6, 0.14), F.outside(0.5)), col: ctx.accent },
    { f: F.and(F.above(0.76), F.outside(0.55), F.ahead(0.8)), col: '#111214' },
  ],
  wing: { mount: 'struts' },
  details: (ctx, b) => {
    // the slim laser / LED lamps
    lampOn(ctx, ends(b, true), roundPoly([[0.56, 0.74], [0.86, 0.8], [0.88, 0.72], [0.58, 0.68]], 0.015), 'head', 0.01);
    for (let i = 0; i < 4; i++) shapeOn(ctx, ends(b, true), ellipse(0.62 + i * 0.06, 0.62, 0.018, 0.018, 8), 'head', null, 0.01);
    // the diesel has one turbo in the V and one big outlet: in the middle of the tail, at the end of the spine
    deckPipe(ctx, b, 0, -2.25, 0.062, 0.05, { wide: 1.3, run: 0.8, col: '#26262a', fairing: '#111214' });
  },
});

// Porsche 963 (2023): 5100 × 2000 × 1060 mm, wheelbase 3148, 4.6 V8 twin turbo, LMDh hybrid.
PROTO_SPECS.p963 = lmp({
  length: 5.1,
  width: 2.0,
  height: 1.06,
  front: { z: 1.45, r: 0.355, w: 0.29, track: 0.82 },
  rear: { z: -1.698, r: 0.355, w: 0.34, track: 0.82 },
  frontH: 0.86,
  podH: 0.58,
  rearH: 0.9,
  tailH: 0.86,
  noseH: 0.46,
  zc: -0.05,
  wheel: { ...LMH_WHEEL, cap: '#d5001c' },
  calipers: '#d5001c',
  interior: { side: -1, seat: [0.2, 0.24, -0.2], lean: 0.55, wheel: 'f1', belt: '#d5001c' },
  door: [0.45, -0.2, 0.5],
  livery: (ctx) => [
    { f: F.below(0.28), col: '#111214' },
    { f: F.and(F.under(-2.6, 0.95, 0.6, 0.3), F.over(-2.6, 0.78, 0.6, 0.13), F.outside(0.5)), col: ctx.accent },
    { f: F.and(F.under(-2.6, 0.75, 0.6, 0.1), F.over(-2.6, 0.62, 0.6, -0.03), F.outside(0.5)), col: '#111214' },
  ],
  wing: { mount: 'swan' },
  details: (ctx, b) => {
    fourPoint(ctx, b, 0.72, 0.68);
    ctx.kit.add('tail', rb(1.7, 0.016, 0.016, 0.006, 1), null, T(0, 0.9, -2.5));
    // the turbos sit in the V of the engine: both outlets come up through the deck beside the fin
    for (const x of [-0.24, 0.24]) deckPipe(ctx, b, x, -1.5, 0.052, 0.3, { run: 0.46, cut: -0.35 });
  },
});

// Aston Martin Valkyrie AMR Pro: ~4766 × 2050 × 1050 mm, long wheelbase, 6.5 V12. Teardrop canopy
// between free-standing front wings and the huge tunnels underneath.
PROTO_SPECS.valkyrie = lmp({
  length: 4.77,
  width: 2.05,
  height: 1.05,
  front: { z: 1.53, r: 0.345, w: 0.29, track: 0.84 },
  rear: { z: -1.617, r: 0.355, w: 0.34, track: 0.84 },
  frontH: 0.82,
  podH: 0.6,
  rearH: 0.86,
  tailH: 0.82,
  noseH: 0.5,
  zc: -0.15,
  canopy: [1.75, 1.15],
  wheel: { rim: 'center', color: '#1c1d22', lip: '#2b2d33', cap: '#c4d600', tire: 'slick' },
  calipers: '#c4d600',
  interior: { side: 1, seat: [0.17, 0.24, -0.24], lean: 0.6, wheel: 'f1', belt: '#c4d600' },
  door: [0.45, -0.3, 0.5],
  livery: (ctx) => [
    { f: F.below(0.28), col: CARBON },
    { f: F.and(F.stripe(F.below(0.31), 0.03), F.outside(0.5)), col: ctx.accent },
  ],
  wing: { mount: 'struts', chord: 0.36, dy: 0.06 },
  details: (ctx, b) => {
    const pts: Pt[] = [[0.6, 0.7], [0.88, 0.74], [0.9, 0.7], [0.62, 0.66]];
    lampOn(ctx, ends(b, true), roundPoly(pts, 0.01), 'head', 0.008);
    shapeOn(ctx, ends(b, true), ellipse(0.66, 0.6, 0.03, 0.03, 10), 'head', null, 0.01);
    ctx.kit.add('tail', rb(1.8, 0.014, 0.014, 0.005, 1), null, T(0, 0.86, -2.38));
    // the V12's two fat titanium pipes stand out of the tail under the wing
    for (const x of [-0.3, 0.3]) shapeOn(ctx, [b.endAt(false)], ellipse(x, 0.63, 0.1, 0.085, 22), 'matte', WELL, 0.007);
    exhaustTips(ctx, b, [-0.3, 0.3], 0.63, 0.07, { out: 0.1, len: 0.34, tilt: 0.05 });
  },
});
