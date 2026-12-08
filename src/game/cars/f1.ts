/*
 * Formula 1 cars, 1988–2023: open wheels and an open cockpit. The monocoque, nose and engine cover
 * are one lofted body with the cockpit opening cut out of its top; inside it the tub is dark, the
 * driver sits with the helmet above the rim, in front of the headrest, hands on the wheel. The
 * sidepods are one wide body the monocoque runs through, so they always meet it. Wings are built
 * from aerofoil elements between endplates; wishbones, push rods and track rods run out to the
 * wheels. Measurements are the real cars': length, width, wheelbase, track, tyre sizes.
 */
import * as THREE from 'three';
import { painted, pipes, pod, rect, shifted } from './closed';
import {
  Body,
  CARBON,
  type Col,
  type Ctx,
  F,
  type Field,
  HALF,
  INTERIOR,
  K,
  type Layer,
  type Layout,
  PI,
  type Pt,
  T,
  V,
  WELL,
  type WheelLook,
  type WheelSet,
  aerofoil,
  cyl,
  decalOn,
  ellipse,
  ends,
  livery,
  mirrorPod,
  rb,
  ringXY,
  rodGeo,
  roundPoly,
  segs,
  shapeOn,
  sidePlate,
  steeringWheel,
  tube,
} from './core';

interface Flap {
  /** inner end of the element (front wings: the outer parts only) */
  x0?: number;
  chord: number;
  dy: number;
  dz: number;
  pitch: number;
  /** dihedral: the outer end rises */
  roll?: number;
  col?: Col;
}
interface Wing {
  /** main plane: mid-chord station, height, chord, angle (leading edge down), span between the endplates */
  z: number;
  y: number;
  chord: number;
  pitch: number;
  span: number;
  flaps: Flap[];
  /** endplate outline in the side view (z, y) */
  plate: Pt[];
  col: Col;
  flapCol?: Col;
  plateCol?: Col;
}
interface FrontWing extends Wing {
  /** pylons the wing hangs from under a raised nose (side view) */
  pylons?: Pt[];
}
interface RearWing extends Wing {
  /** lower (beam) wing elements behind the gearbox */
  beam?: { y: number; z: number; chord: number; span: number; pitch: number }[];
  /** central pylon (side view) */
  pylon?: Pt[];
}

interface OpenSpec {
  length: number;
  width: number;
  front: WheelSet;
  rear: WheelSet;
  wheel: WheelLook;
  rearWheel?: Partial<WheelLook>;
  calipers?: string | false;
  finish?: Ctx['finish'];
  /** race number colours (digits, outline) */
  numCol?: [string, string];
  /** monocoque, nose and engine cover: [z, yb, ym, yt, w, wt, wb, nt, nb], tail to nose */
  chassis: number[][];
  /** cockpit opening: rear and front station and the half-width there; padding colour; padded sides */
  cockpit: { z0: number; z1: number; w0: number; w1: number; pad: Col; sides: boolean };
  /** driver's hips (height, station) and figure scale */
  hip: [number, number];
  ds: number;
  wheelStyle: 'f1' | 'round';
  /** sidepods: one wide body the monocoque runs through */
  pods: number[][];
  /** radiator inlet on the front of the left pod (front view, x > 0) */
  inlet: Pt[];
  /** airbox / roll-hoop fairing above the engine, with its intake (front view) */
  airbox: { keys: number[][]; inlet?: Pt[] };
  /** right half of the floor in the top view (x, z), front to back */
  floor: Pt[];
  diffuser: { z0: number; z1: number; y: number; w: number; fins: number[] };
  frontWing: FrontWing;
  rearWing: RearWing;
  /** wishbone pick-ups on the chassis: front upper, front lower, rear upper, rear lower */
  susp: [number, number, number, number];
  /** cockpit protection (2018+): rear mounts, front apex, height, half-width, pillar foot */
  halo?: { z0: number; z1: number; y: number; w: number; foot: number };
  /** left mirror housing and where its stalk starts */
  mirrors: [THREE.Vector3, THREE.Vector3];
  /** station of the race number on the nose */
  num: number;
  /** T-shaped onboard camera on the airbox */
  tcam?: Col;
  livery: Layer[];
  details: (ctx: Ctx, b: Body, paint: (g: THREE.BufferGeometry) => void) => void;
}

// ------------------------------------------------------------------------------------------ helpers
const HOLE = '#fe00fd';

/** straight line a·x + b·z + c in the top view (negative inside) */
const lineXZ = (a: number, b: number, c: number): Field => {
  const f = ((x: number, _y: number, z: number) => a * x + b * z + c) as Field;
  f.cuts = [f];
  return f;
};

/** disc of radius r around (z, y) in the side view */
const disc = (z: number, y: number, r: number): Field => ((_x: number, yy: number, zz: number) => Math.hypot(zz - z, yy - y) - r) as Field;

/** the triangles of a painted skin that are not in colour c */
function without(geo: THREE.BufferGeometry, c: Col) {
  const col = new THREE.Color(c);
  const P = geo.attributes.position.array as Float32Array;
  const N = geo.attributes.normal.array as Float32Array;
  const C = geo.attributes.color.array as Float32Array;
  const keep: number[] = [];
  for (let t = 0; t < P.length / 9; t++) {
    let hole = true;
    for (let k = 0; k < 3; k++) {
      const i = t * 9 + k * 3;
      if (Math.abs(C[i] - col.r) + Math.abs(C[i + 1] - col.g) + Math.abs(C[i + 2] - col.b) > 2e-3) hole = false;
    }
    if (!hole) keep.push(t);
  }
  const pick = (A: Float32Array) => {
    const out = new Float32Array(keep.length * 9);
    keep.forEach((t, k) => out.set(A.subarray(t * 9, t * 9 + 9), k * 9));
    return out;
  };
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pick(P), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(pick(N), 3));
  g.setAttribute('color', new THREE.BufferAttribute(pick(C), 3));
  geo.dispose();
  return g;
}

/** flat wall across the tub at a section (closes the cockpit off from the nose and the tank) */
function bulkhead(b: Body, z: number) {
  const s = b.sec(z);
  const cy = (s.yb + s.yt) / 2;
  const sh = new THREE.Shape();
  const n = 36;
  for (let i = 0; i < n; i++) {
    const [x, y] = ringXY(s, -HALF + (2 * PI * i) / n);
    if (i === 0) sh.moveTo(x * 0.96, cy + (y - cy) * 0.96);
    else sh.lineTo(x * 0.96, cy + (y - cy) * 0.96);
  }
  return new THREE.ShapeGeometry(sh);
}

function floorPlate(ctx: Ctx, pts: Pt[], y: number) {
  const sh = new THREE.Shape();
  sh.moveTo(-pts[0][0], pts[0][1]);
  for (const [x, z] of pts) sh.lineTo(x, z);
  for (const [x, z] of [...pts].reverse()) sh.lineTo(-x, z);
  const thick = 0.022;
  const g = new THREE.ExtrudeGeometry(sh, { depth: thick, bevelEnabled: false, steps: 1 });
  g.rotateX(HALF);
  g.translate(0, y + thick, 0);
  // rough black: even at grazing angles the floor must not light up like a mirror
  ctx.kit.add('tire', g, '#141518');
}

function frontWing(ctx: Ctx, w: FrontWing) {
  const { kit } = ctx;
  kit.add('paint', aerofoil(w.span, w.chord, w.chord * 0.1), w.col, T(0, w.y, w.z, w.pitch, 0, 0));
  for (const f of w.flaps) {
    const x0 = f.x0 ?? 0;
    const sp = w.span / 2 - x0;
    const roll = f.roll ?? 0;
    // each element rolled about its inner end, so it sweeps up towards the endplate
    for (const s of [-1, 1])
      kit.add(
        'paint',
        aerofoil(sp, f.chord, f.chord * 0.09),
        f.col ?? w.flapCol ?? w.col,
        T(s * (x0 + (sp / 2) * Math.cos(roll)), w.y + f.dy + (sp / 2) * Math.sin(roll), w.z + f.dz, f.pitch, 0, s * roll),
      );
  }
  for (const s of [-1, 1]) sidePlate(ctx, w.plate, (s * w.span) / 2, 0.016, w.plateCol ?? w.col);
  if (w.pylons) for (const s of [-1, 1]) sidePlate(ctx, w.pylons, s * 0.07, 0.016, CARBON, 'carbon');
}

function rearWingF1(ctx: Ctx, w: RearWing) {
  const { kit } = ctx;
  kit.add('paint', aerofoil(w.span, w.chord, w.chord * 0.12), w.col, T(0, w.y, w.z, w.pitch, 0, 0));
  for (const f of w.flaps) kit.add('paint', aerofoil(w.span, f.chord, f.chord * 0.1), f.col ?? w.flapCol ?? w.col, T(0, w.y + f.dy, w.z + f.dz, f.pitch, 0, 0));
  for (const s of [-1, 1]) sidePlate(ctx, w.plate, (s * w.span) / 2, 0.018, w.plateCol ?? w.col);
  for (const bw of w.beam ?? []) kit.add('carbon', aerofoil(bw.span, bw.chord, bw.chord * 0.12), CARBON, T(0, bw.y, bw.z, bw.pitch, 0, 0));
  if (w.pylon) sidePlate(ctx, w.pylon, 0, 0.022, CARBON, 'carbon');
}

/** double wishbones, push rod and track rod (front) or toe link (rear) of one axle */
function arms(ctx: Ctx, b: Body, ws: WheelSet, yU: number, yL: number, front: boolean) {
  const { kit } = ctx;
  const r = 0.016;
  const dz = front ? 0.2 : 0.17;
  // the upright, inside the rim
  const xo = ws.track - ws.w * 0.3;
  const top = V(xo, ws.r * 1.42, ws.z);
  const bot = V(xo, ws.r * 0.52, ws.z);
  const inner = (z: number, y: number) => Math.max(0.07, b.halfWidth(z, y) - 0.01);
  for (const s of [-1, 1]) {
    const S = (p: THREE.Vector3) => V(s * p.x, p.y, p.z);
    for (const [o, y] of [
      [top, yU],
      [bot, yL],
    ] as const)
      for (const e of [-1, 1]) {
        const zi = ws.z + e * dz;
        kit.add('carbon', rodGeo(S(V(inner(zi, y), y, zi)), S(o), r, 6), CARBON);
      }
    // push rod from the bottom of the upright up to the rocker on the chassis
    const pz = ws.z + (front ? -0.08 : 0.08);
    const py = yU + 0.06;
    kit.add('carbon', rodGeo(S(V(xo - 0.05, bot.y + 0.03, ws.z)), S(V(inner(pz, py) * 0.9, py, pz)), r * 0.9, 6), CARBON);
    // steering track rod / toe link
    const tz = ws.z + (front ? 0.1 : -0.12);
    const ty = (yU + yL) / 2;
    kit.add('carbon', rodGeo(S(V(inner(tz, ty), ty, tz)), S(V(xo, ws.r * 1.05, tz)), r * 0.75, 6), CARBON);
  }
}

/** titanium cockpit protection: hoop round the helmet on two rear mounts, centre pillar in front */
function halo(ctx: Ctx, b: Body, h: NonNullable<OpenSpec['halo']>, col: Col) {
  const { z0, z1, y, w, foot } = h;
  const base = b.topY(z0, w) - 0.01;
  const pts = [
    V(-w, base, z0),
    V(-w - 0.012, y - 0.06, z0 + 0.1),
    V(-w + 0.005, y, z0 + 0.3),
    V(-w * 0.58, y + 0.012, z1 - 0.1),
    V(0, y + 0.015, z1),
    V(w * 0.58, y + 0.012, z1 - 0.1),
    V(w - 0.005, y, z0 + 0.3),
    V(w + 0.012, y - 0.06, z0 + 0.1),
    V(w, base, z0),
  ];
  ctx.kit.add('paint', tube(pts, 0.027, 56, 8), col);
  const fy = b.topY(foot, 0) - 0.01;
  ctx.kit.add('paint', tube([V(0, y + 0.015, z1), V(0, y - 0.03, z1 + 0.1), V(0, (y + fy) / 2 - 0.02, (z1 + foot) / 2 + 0.07), V(0, fy, foot)], 0.024, 18, 8), col);
}

/** small round steering wheel of the 1980s and early 90s */
function roundWheel(ctx: Ctx, p: THREE.Vector3, tilt: number, to: THREE.Vector3) {
  const { kit } = ctx;
  const M = T(p.x, p.y, p.z, tilt, 0, 0);
  kit.add('matte', new THREE.TorusGeometry(0.13, 0.017, 6, segs(22, 12)), '#151518', M);
  for (const a of [0, PI, -HALF]) kit.add('carbon', rb(0.024, 0.11, 0.008, 0.004, 1), '#3a3c42', M.clone().multiply(T(Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.004, 0, 0, a + HALF)));
  kit.add('matte', cyl(0.032, 0.036, 0.04, 10), '#1b1c20', M.clone().multiply(T(0, 0, 0.02, HALF, 0, 0)));
  kit.add('matte', rodGeo(p.clone().add(V(0, 0, 0.04)), to, 0.02, 8), '#1b1c20');
}

/** barge boards between the front wheels and the sidepods (1990s–2021) */
function bargeboards(ctx: Ctx, x: number, z0: number, z1: number, h: number) {
  for (const s of [-1, 1])
    sidePlate(
      ctx,
      [
        [z1, 0.05],
        [z0, 0.05],
        [z0, h * 0.75],
        [(z0 + z1) / 2, h],
        [z1, h * 0.7],
      ],
      s * x,
      0.012,
      CARBON,
      'carbon',
    );
}

/** exhaust chimneys on top of the sidepods (Ferrari 2002–2004), outlets facing up and back */
function periscopes(ctx: Ctx, x: number, z: number, y: number) {
  for (const s of [-1, 1]) {
    const p = pod(
      ctx,
      [
        [z - 0.16, y - 0.22, y - 0.06, y - 0.01, 0.06, 0.05, 0.06, 3, 2],
        [z, y - 0.22, y - 0.04, y + 0.03, 0.075, 0.06, 0.075, 3, 2],
        [z + 0.22, y - 0.22, y - 0.12, y - 0.07, 0.06, 0.05, 0.06, 3, 2],
      ],
      ctx.paint,
      'paint',
      T(s * x, 0, 0),
    );
    shapeOn(ctx, [shifted(p.endAt(false), s * x)], ellipse(s * x, y - 0.05, 0.042, 0.03, 14), 'matte', WELL, 0.004);
    ctx.exhausts.push(V(s * x, y, z - 0.25));
  }
}

// ------------------------------------------------------------------------------------------ builder
function openWheeler(ctx: Ctx, o: OpenSpec): Layout {
  const { kit } = ctx;
  if (o.finish) ctx.finish = o.finish;
  if (o.numCol) [ctx.num.fg, ctx.num.bg] = o.numCol;
  const layers = o.livery;
  const skin = (b: Body) => b.geometry((_x, _y, _z, ny) => (ny < -0.75 ? CARBON : ctx.paint));
  const paint = (g: THREE.BufferGeometry) => kit.add('paint', livery(painted(g, ctx.paint), ctx.paint, layers), null);

  // ---- monocoque, nose and engine cover, with the cockpit opening cut out of the top
  const b = new Body(o.chassis);
  const { z0, z1, w0, w1, pad } = o.cockpit;
  let rim = Infinity;
  for (let z = z0; z <= z1; z += 0.05) rim = Math.min(rim, b.topY(z, 0));
  const k = (w1 - w0) / (z1 - z0);
  const c = 0.08;
  const opening = [
    lineXZ(0, -1, z0),
    lineXZ(0, 1, -z1),
    lineXZ(1, -k, k * z0 - w0),
    lineXZ(-1, -k, k * z0 - w0),
    lineXZ(1, -1, z0 - w0 + c),
    lineXZ(-1, -1, z0 - w0 + c),
    lineXZ(1, 1, c - z1 - w1),
    lineXZ(-1, 1, c - z1 - w1),
  ];
  const hole = F.and(...opening, F.above(rim - 0.1));
  const geo = skin(b);
  decalOn(ctx, geo, V(0, 3, o.num), V(0, -1, 0), 0.2);
  kit.add('paint', without(livery(geo, ctx.paint, [...layers, { f: hole, col: HOLE }]), HOLE), null);

  // ---- inside the tub: dark walls and floor, bulkheads fore and aft, padded rim, headrest, wheel
  kit.add('interior', b.patch(z0 - 0.03, z1 + 0.03, K(-HALF), K(1.5 * PI), -0.01, 0.08, 0.18), null);
  kit.add('matte', bulkhead(b, z0 - 0.03), INTERIOR, T(0, 0, z0 - 0.03));
  kit.add('matte', bulkhead(b, z1 + 0.03), INTERIOR, T(0, 0, z1 + 0.03, 0, PI, 0));
  const outline: Pt[] = [
    [w0 - c, z0],
    [w0 + k * c, z0 + c],
    [w1, z1 - c],
    [w1 - c, z1],
    [-(w1 - c), z1],
    [-w1, z1 - c],
    [-(w0 + k * c), z0 + c],
    [-(w0 - c), z0],
  ];
  const lip = roundPoly(outline, 0.03).map(([x, z]) => V(x, b.topY(z, x) + 0.004, z));
  kit.add('matte', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(lip, true), segs(72, 24), 0.024, 6, true), pad);
  const top0 = b.topY(z0 + 0.06, 0);
  kit.add('matte', rb(2 * w0 - 0.08, 0.13, 0.09, 0.035, 2), pad, T(0, top0 + 0.03, z0 + 0.05));
  if (o.cockpit.sides) for (const s of [-1, 1]) kit.add('matte', rb(0.08, 0.12, 0.4, 0.035, 2), pad, T(s * (w0 - 0.045), b.topY(z0 + 0.25, w0 - 0.045) + 0.035, z0 + 0.25));
  const [hy, hz] = o.hip;
  const wp = V(0, hy + 0.37 * o.ds, hz + 0.47 * o.ds);
  if (o.wheelStyle === 'f1') steeringWheel(ctx, 'f1', wp, 0.45, V(0, wp.y - 0.02, z1 + 0.08));
  else roundWheel(ctx, wp, 0.45, V(0, wp.y - 0.02, z1 + 0.08));

  // ---- airbox (or roll-hoop fairing) and the onboard camera
  const ab = new Body(o.airbox.keys);
  kit.add('paint', livery(skin(ab), ctx.paint, layers), null);
  if (o.airbox.inlet) shapeOn(ctx, [ab.endAt(true)], o.airbox.inlet, 'matte', WELL, 0.004);
  if (o.tcam) {
    const zc = ab.z1 - 0.2;
    const yc = ab.topY(zc, 0);
    kit.add('paint', rb(0.03, 0.06, 0.04, 0.01, 1), o.tcam, T(0, yc + 0.02, zc));
    kit.add('paint', rb(0.17, 0.024, 0.05, 0.01, 1), o.tcam, T(0, yc + 0.055, zc));
  }

  // ---- sidepods with their radiator inlets
  // (the part of the pods inside the tub would show through the cockpit opening: cut it away)
  const pods = new Body(o.pods);
  kit.add('paint', without(livery(skin(pods), ctx.paint, [...layers, { f: F.and(...opening), col: HOLE }]), HOLE), null);
  shapeOn(ctx, ends(pods, true), o.inlet, 'matte', WELL, 0.004);

  // ---- floor and diffuser
  floorPlate(ctx, o.floor, 0.03);
  const d = o.diffuser;
  sidePlate(
    ctx,
    [
      [d.z0 + 0.1, 0.05],
      [d.z1, d.y],
      [d.z1, d.y + 0.022],
      [d.z0 + 0.1, 0.072],
    ],
    0,
    2 * d.w,
    WELL,
    'matte',
  );
  for (const x of [d.fins[0], d.w])
    for (const s of [-1, 1])
      sidePlate(
        ctx,
        [
          [d.z0, 0.05],
          [d.z1, d.y + 0.01],
          [d.z1, 0.05],
        ],
        s * x,
        0.012,
        WELL,
        'matte',
      );

  // ---- wings, suspension, halo, mirrors, rain light
  frontWing(ctx, o.frontWing);
  rearWingF1(ctx, o.rearWing);
  arms(ctx, b, o.front, o.susp[0], o.susp[1], true);
  arms(ctx, b, o.rear, o.susp[2], o.susp[3], false);
  if (o.halo) halo(ctx, b, o.halo, ctx.paint);
  mirrorPod(ctx, o.mirrors[0], o.mirrors[1], ctx.paint, 0.16, 0.07);
  const st = b.sec(b.z0);
  kit.add('tail', rb(0.1, 0.032, 0.02, 0.006, 1), null, T(0, (st.yb + st.yt) / 2, b.z0 - 0.03));
  o.details(ctx, b, paint);

  return {
    length: o.length,
    width: o.width,
    front: o.front,
    rear: o.rear,
    wheel: o.wheel,
    rearWheel: o.rearWheel,
    seat: [0, hy, hz, o.ds],
    calipers: o.calipers ?? '#2f3136',
  };
}

// ================================================================== Red Bull RB19 (2023)
// Ground-effect era: 18-inch wheels with covers, wide low nose on the wing, sidepods with a deep
// undercut and a letterbox inlet, downwash ramp to the beam wing. ~5.5 m long, wheelbase ~3.56 m,
// 2.0 m wide, 0.95 m high. Matte navy with red and yellow.
const RB19 = (ctx: Ctx): OpenSpec => ({
  length: 5.5,
  width: 2.0,
  front: { z: 1.76, r: 0.36, w: 0.305, track: 0.8 },
  rear: { z: -1.8, r: 0.36, w: 0.405, track: 0.77 },
  wheel: { rim: 'cover', color: '#1d1e23', lip: '#2c2e34', cap: '#c9ccd2', tire: 'slick', band: '#e1261c', bead: 0.635, disc: '#2a2b30' },
  calipers: false,
  finish: 'matte',
  numCol: ['#f4f4f2', '#1b2547'],
  chassis: [
    [-2.4, 0.29, 0.33, 0.38, 0.055, 0.045, 0.045, 3, 2.4],
    [-2.2, 0.26, 0.33, 0.42, 0.08, 0.06, 0.07, 3, 2.4],
    [-1.85, 0.18, 0.32, 0.47, 0.12, 0.08, 0.11, 3, 2.4],
    [-1.55, 0.12, 0.33, 0.54, 0.16, 0.08, 0.14, 2.6, 2.4],
    [-1.1, 0.1, 0.38, 0.64, 0.24, 0.1, 0.21, 2.8, 2.4],
    [-0.65, 0.1, 0.48, 0.73, 0.32, 0.14, 0.26, 3.2, 2.4],
    [-0.25, 0.1, 0.57, 0.69, 0.36, 0.25, 0.26, 4.5, 2.4],
    [0.2, 0.1, 0.57, 0.66, 0.35, 0.28, 0.24, 5, 2.4],
    [0.8, 0.12, 0.57, 0.655, 0.31, 0.25, 0.2, 5, 2.4],
    [1.25, 0.2, 0.55, 0.63, 0.26, 0.21, 0.17, 4.5, 2.4],
    [1.76, 0.24, 0.46, 0.56, 0.21, 0.17, 0.14, 4, 2.4],
    [2.1, 0.18, 0.33, 0.43, 0.16, 0.13, 0.11, 3.6, 2.4],
    [2.45, 0.12, 0.21, 0.29, 0.11, 0.09, 0.08, 3.2, 2.4],
    [2.66, 0.1, 0.16, 0.21, 0.07, 0.06, 0.06, 3, 2.4],
  ],
  cockpit: { z0: -0.19, z1: 0.73, w0: 0.25, w1: 0.19, pad: '#121316', sides: true },
  hip: [0.11, 0.08],
  ds: 0.82,
  wheelStyle: 'f1',
  pods: [
    [-1.62, 0.07, 0.15, 0.2, 0.18, 0.14, 0.16, 3, 2.4],
    [-1.4, 0.07, 0.18, 0.25, 0.26, 0.21, 0.23, 3, 2.4],
    [-1.0, 0.08, 0.25, 0.34, 0.38, 0.32, 0.32, 3, 2.4],
    [-0.4, 0.12, 0.37, 0.49, 0.53, 0.46, 0.38, 3.5, 2.4],
    [0.12, 0.22, 0.48, 0.6, 0.62, 0.56, 0.38, 4, 2.4],
    [0.36, 0.3, 0.5, 0.6, 0.58, 0.54, 0.34, 4, 2.4],
  ],
  inlet: roundPoly(rect(0.37, 0.48, 0.52, 0.57), 0.03),
  airbox: {
    keys: [
      [-1.5, 0.48, 0.55, 0.63, 0.07, 0.04, 0.07, 3, 2],
      [-0.9, 0.58, 0.7, 0.86, 0.12, 0.05, 0.12, 3, 2],
      [-0.45, 0.6, 0.78, 0.96, 0.14, 0.06, 0.135, 3, 2],
      [-0.24, 0.62, 0.8, 0.94, 0.125, 0.065, 0.125, 3, 2],
    ],
    inlet: roundPoly(
      [
        [-0.09, 0.7],
        [0.09, 0.7],
        [0.04, 0.9],
        [-0.04, 0.9],
      ],
      0.03,
    ),
  },
  floor: [
    [0.3, 1.1],
    [0.36, 0.98],
    [0.78, 0.82],
    [0.8, 0.1],
    [0.78, -0.95],
    [0.64, -1.28],
    [0.56, -1.42],
    [0.54, -1.8],
  ],
  diffuser: { z0: -1.6, z1: -2.3, y: 0.34, w: 0.52, fins: [0.18, 0.36] },
  frontWing: {
    z: 2.55,
    y: 0.08,
    chord: 0.34,
    pitch: 0.05,
    span: 1.8,
    flaps: [
      { x0: 0.08, chord: 0.17, dy: 0.05, dz: -0.2, pitch: 0.3, roll: 0.08 },
      { x0: 0.1, chord: 0.14, dy: 0.1, dz: -0.28, pitch: 0.5, roll: 0.11 },
      { x0: 0.12, chord: 0.11, dy: 0.15, dz: -0.335, pitch: 0.7, roll: 0.14 },
    ],
    plate: [
      [2.72, 0.03],
      [2.72, 0.15],
      [2.5, 0.27],
      [2.22, 0.29],
      [2.16, 0.22],
      [2.16, 0.03],
    ],
    col: ctx.paint,
    plateCol: ctx.accent,
  },
  rearWing: {
    z: -2.47,
    y: 0.82,
    chord: 0.3,
    pitch: 0.2,
    span: 1.0,
    flaps: [{ chord: 0.2, dy: 0.1, dz: -0.17, pitch: 0.6 }],
    plate: [
      [-2.26, 0.58],
      [-2.26, 0.9],
      [-2.33, 0.97],
      [-2.66, 0.97],
      [-2.72, 0.9],
      [-2.72, 0.58],
    ],
    beam: [
      { y: 0.42, z: -2.27, chord: 0.15, span: 0.84, pitch: 0.2 },
      { y: 0.48, z: -2.38, chord: 0.12, span: 0.84, pitch: 0.45 },
    ],
    pylon: [
      [-2.28, 0.38],
      [-2.42, 0.38],
      [-2.5, 0.81],
      [-2.38, 0.81],
    ],
    col: ctx.paint,
    plateCol: ctx.accent,
  },
  susp: [0.48, 0.28, 0.42, 0.22],
  halo: { z0: -0.17, z1: 0.44, y: 0.86, w: 0.27, foot: 0.78 },
  mirrors: [V(0.56, 0.68, 0.36), V(0.5, 0.6, 0.3)],
  num: 2.2,
  tcam: '#15161a',
  livery: [
    // red flank of the engine cover and the sun disc ahead of it
    { f: F.and(F.under(-0.35, 0.7, -1.7, 0.46), F.over(-0.35, 0.42, -1.7, 0.3), F.outside(0.1), F.centre(0.34), F.behind(-0.3), F.ahead(-1.75)), col: ctx.accent },
    { f: F.and(disc(-0.5, 0.56, 0.12), F.outside(0.1)), col: '#f5c400' },
    // red along the nose and the cockpit side
    { f: F.and(F.stripe(F.over(2.6, 0.17, 0.6, 0.6), 0.05), F.outside(0.03), F.ahead(0.5)), col: ctx.accent },
  ],
  details: (c) => {
    pipes(c, [0], 0.46, -2.34, 0.05, 0.2, 0.14);
    pipes(c, [-0.065, 0.065], 0.53, -2.3, 0.02, 0.25, 0.1);
  },
});

// ================================================================== Mercedes-AMG F1 W11 (2020)
// The longest car of the turbo-hybrid era (wheelbase ~3.7 m), 13-inch wheels, high narrow nose with
// the wing on pylons, size-zero sidepods behind complex barge boards. Black with Petronas teal.
const W11 = (ctx: Ctx): OpenSpec => ({
  length: 5.6,
  width: 2.0,
  front: { z: 1.78, r: 0.335, w: 0.305, track: 0.81 },
  rear: { z: -1.946, r: 0.335, w: 0.405, track: 0.775 },
  wheel: { rim: 'race', color: '#24262b', lip: ctx.accent, cap: '#c9ccd2', tire: 'slick', band: '#f5c400', bead: 0.49, spokes: 10, disc: '#2a2b30' },
  numCol: ['#f4f4f2', '#111214'],
  chassis: [
    [-2.48, 0.27, 0.32, 0.37, 0.055, 0.045, 0.045, 3, 2.4],
    [-2.3, 0.24, 0.32, 0.4, 0.075, 0.06, 0.065, 3, 2.4],
    [-1.95, 0.17, 0.31, 0.45, 0.12, 0.08, 0.11, 3, 2.4],
    [-1.6, 0.11, 0.32, 0.52, 0.17, 0.08, 0.15, 2.6, 2.4],
    [-1.1, 0.09, 0.38, 0.63, 0.25, 0.1, 0.22, 2.8, 2.4],
    [-0.6, 0.09, 0.48, 0.72, 0.33, 0.15, 0.27, 3.2, 2.4],
    [-0.2, 0.09, 0.56, 0.68, 0.36, 0.26, 0.26, 4.5, 2.4],
    [0.3, 0.09, 0.56, 0.655, 0.355, 0.29, 0.24, 5, 2.4],
    [0.85, 0.11, 0.56, 0.65, 0.31, 0.25, 0.2, 5, 2.4],
    [1.3, 0.22, 0.54, 0.625, 0.25, 0.2, 0.16, 4.5, 2.4],
    [1.78, 0.27, 0.47, 0.56, 0.2, 0.155, 0.13, 4, 2.4],
    [2.15, 0.22, 0.35, 0.44, 0.145, 0.115, 0.1, 3.5, 2.4],
    [2.5, 0.19, 0.27, 0.34, 0.1, 0.08, 0.075, 3, 2.4],
    [2.66, 0.19, 0.245, 0.3, 0.07, 0.055, 0.055, 2.6, 2.4],
  ],
  cockpit: { z0: -0.15, z1: 0.77, w0: 0.25, w1: 0.19, pad: '#121316', sides: true },
  hip: [0.11, 0.12],
  ds: 0.82,
  wheelStyle: 'f1',
  pods: [
    [-1.75, 0.07, 0.15, 0.21, 0.18, 0.14, 0.16, 3, 2.6],
    [-1.4, 0.07, 0.18, 0.27, 0.26, 0.21, 0.23, 3, 2.6],
    [-0.9, 0.07, 0.24, 0.37, 0.37, 0.31, 0.32, 3, 2.6],
    [-0.3, 0.09, 0.33, 0.5, 0.52, 0.45, 0.42, 3.2, 2.6],
    [0.15, 0.14, 0.41, 0.58, 0.61, 0.54, 0.45, 3.5, 2.6],
    [0.4, 0.2, 0.43, 0.59, 0.58, 0.52, 0.42, 3.5, 2.6],
  ],
  inlet: roundPoly(rect(0.39, 0.33, 0.5, 0.52), 0.03),
  airbox: {
    keys: [
      [-1.5, 0.48, 0.55, 0.63, 0.07, 0.04, 0.07, 3, 2],
      [-0.9, 0.58, 0.7, 0.86, 0.12, 0.05, 0.12, 3, 2],
      [-0.42, 0.6, 0.78, 0.96, 0.135, 0.06, 0.13, 3, 2],
      [-0.2, 0.62, 0.8, 0.94, 0.12, 0.065, 0.12, 3, 2],
    ],
    inlet: roundPoly(
      [
        [-0.085, 0.7],
        [0.085, 0.7],
        [0.035, 0.9],
        [-0.035, 0.9],
      ],
      0.025,
    ),
  },
  floor: [
    [0.25, 1.12],
    [0.32, 0.95],
    [0.72, 0.78],
    [0.75, 0],
    [0.72, -1.1],
    [0.6, -1.42],
    [0.54, -1.6],
    [0.52, -1.95],
  ],
  diffuser: { z0: -1.95, z1: -2.42, y: 0.3, w: 0.5, fins: [0.17, 0.34] },
  frontWing: {
    z: 2.55,
    y: 0.085,
    chord: 0.34,
    pitch: 0.06,
    span: 1.8,
    flaps: [
      { x0: 0.26, chord: 0.18, dy: 0.05, dz: -0.2, pitch: 0.35, roll: 0.05 },
      { x0: 0.3, chord: 0.14, dy: 0.11, dz: -0.29, pitch: 0.55, roll: 0.08 },
      { x0: 0.34, chord: 0.11, dy: 0.17, dz: -0.36, pitch: 0.75, roll: 0.11, col: ctx.accent },
    ],
    plate: [
      [2.76, 0.03],
      [2.76, 0.17],
      [2.56, 0.3],
      [2.14, 0.3],
      [2.14, 0.03],
    ],
    pylons: [
      [2.66, 0.11],
      [2.44, 0.11],
      [2.44, 0.23],
      [2.62, 0.22],
    ],
    col: CARBON,
    flapCol: ctx.paint,
    plateCol: ctx.paint,
  },
  rearWing: {
    z: -2.47,
    y: 0.79,
    chord: 0.25,
    pitch: 0.22,
    span: 0.96,
    flaps: [{ chord: 0.17, dy: 0.1, dz: -0.15, pitch: 0.75 }],
    plate: [
      [-2.25, 0.38],
      [-2.25, 0.94],
      [-2.72, 0.94],
      [-2.72, 0.6],
      [-2.55, 0.38],
    ],
    pylon: [
      [-2.3, 0.38],
      [-2.44, 0.38],
      [-2.5, 0.78],
      [-2.4, 0.78],
    ],
    col: ctx.paint,
  },
  susp: [0.5, 0.3, 0.42, 0.22],
  halo: { z0: -0.13, z1: 0.48, y: 0.86, w: 0.27, foot: 0.82 },
  mirrors: [V(0.5, 0.71, 0.42), V(0.33, 0.62, 0.42)],
  num: 2.25,
  tcam: '#111214',
  livery: [
    // teal line along the engine cover and the airbox, and along the nose
    { f: F.and(F.stripe(F.over(-0.25, 0.7, -2.1, 0.44), 0.045), F.outside(0.04)), col: ctx.accent },
    { f: F.and(F.stripe(F.over(2.62, 0.25, 1.0, 0.6), 0.03), F.outside(0.03), F.ahead(0.8)), col: ctx.accent },
  ],
  details: (c) => {
    bargeboards(c, 0.52, 0.5, 1.02, 0.4);
    sidePlate(
      c,
      [
        [-0.9, 0.86],
        [-2.2, 0.6],
        [-2.2, 0.5],
        [-0.9, 0.7],
      ],
      0,
      0.014,
      c.paint,
    );
    pipes(c, [0], 0.45, -2.4, 0.05, 0.2, 0.14);
    pipes(c, [-0.065, 0.065], 0.53, -2.36, 0.02, 0.25, 0.1);
  },
});

// ================================================================== Ferrari F2004 (2004)
// 4545 × 1796 × 959 mm, wheelbase 3050, track 1470 / 1405. Grooved tyres, raised nose with the
// wing on pylons, oval airbox, periscope exhausts on the sidepods. Rosso corsa with white.
const F2004 = (ctx: Ctx): OpenSpec => ({
  length: 4.545,
  width: 1.796,
  front: { z: 1.39, r: 0.33, w: 0.32, track: 0.735 },
  rear: { z: -1.66, r: 0.33, w: 0.37, track: 0.7025 },
  wheel: { rim: 'race', color: '#2e3036', lip: '#4a4d55', cap: '#c9ccd2', tire: 'grooved', bead: 0.5, spokes: 12, disc: '#2a2b30' },
  numCol: ['#f4f4f2', '#111214'],
  chassis: [
    [-2.08, 0.22, 0.3, 0.36, 0.05, 0.04, 0.045, 3, 2.4],
    [-1.98, 0.2, 0.3, 0.38, 0.07, 0.055, 0.06, 3, 2.4],
    [-1.7, 0.15, 0.31, 0.44, 0.11, 0.08, 0.1, 3, 2.4],
    [-1.4, 0.1, 0.32, 0.5, 0.15, 0.08, 0.13, 2.6, 2.4],
    [-1.0, 0.08, 0.38, 0.62, 0.22, 0.1, 0.2, 2.8, 2.4],
    [-0.6, 0.08, 0.47, 0.72, 0.3, 0.14, 0.25, 3.2, 2.4],
    [-0.25, 0.08, 0.55, 0.68, 0.34, 0.24, 0.25, 4.5, 2.4],
    [0.1, 0.08, 0.56, 0.645, 0.34, 0.27, 0.23, 5, 2.4],
    [0.6, 0.1, 0.56, 0.64, 0.31, 0.25, 0.2, 5, 2.4],
    [1.0, 0.2, 0.55, 0.625, 0.25, 0.2, 0.16, 4.5, 2.4],
    [1.39, 0.29, 0.5, 0.58, 0.2, 0.16, 0.13, 4, 2.4],
    [1.75, 0.26, 0.42, 0.5, 0.155, 0.125, 0.11, 3.5, 2.4],
    [2.05, 0.22, 0.32, 0.39, 0.11, 0.09, 0.08, 3, 2.4],
    [2.24, 0.21, 0.27, 0.32, 0.075, 0.06, 0.055, 2.6, 2.4],
  ],
  cockpit: { z0: -0.15, z1: 0.77, w0: 0.24, w1: 0.19, pad: '#141416', sides: true },
  hip: [0.12, 0.12],
  ds: 0.82,
  wheelStyle: 'f1',
  pods: [
    [-1.5, 0.07, 0.17, 0.23, 0.2, 0.16, 0.18, 3, 2.4],
    [-1.25, 0.07, 0.21, 0.3, 0.3, 0.24, 0.27, 3, 2.4],
    [-0.85, 0.07, 0.27, 0.41, 0.42, 0.35, 0.36, 3.5, 2.4],
    [-0.3, 0.08, 0.33, 0.5, 0.54, 0.47, 0.44, 4, 2.4],
    [0.3, 0.1, 0.37, 0.55, 0.59, 0.52, 0.44, 4, 2.4],
    [0.52, 0.14, 0.38, 0.55, 0.56, 0.5, 0.4, 4, 2.4],
  ],
  inlet: roundPoly(
    [
      [0.36, 0.26],
      [0.46, 0.26],
      [0.52, 0.36],
      [0.52, 0.47],
      [0.36, 0.5],
    ],
    0.03,
  ),
  airbox: {
    keys: [
      [-1.45, 0.44, 0.5, 0.56, 0.07, 0.04, 0.07, 3, 2],
      [-0.9, 0.56, 0.68, 0.84, 0.13, 0.05, 0.13, 2.6, 2],
      [-0.45, 0.6, 0.78, 0.96, 0.15, 0.07, 0.14, 2.6, 2],
      [-0.2, 0.6, 0.8, 0.95, 0.14, 0.08, 0.13, 2.5, 2],
    ],
    inlet: ellipse(0, 0.82, 0.08, 0.085, 20),
  },
  floor: [
    [0.2, 1.0],
    [0.3, 0.85],
    [0.62, 0.7],
    [0.65, -0.85],
    [0.55, -1.2],
    [0.48, -1.32],
    [0.46, -1.7],
  ],
  diffuser: { z0: -1.7, z1: -2.08, y: 0.28, w: 0.45, fins: [0.15, 0.3] },
  frontWing: {
    z: 2.0,
    y: 0.1,
    chord: 0.3,
    pitch: 0.04,
    span: 1.4,
    flaps: [{ x0: 0.22, chord: 0.2, dy: 0.07, dz: -0.17, pitch: 0.4, roll: 0.05 }],
    plate: [
      [2.2, 0.04],
      [2.2, 0.22],
      [2.06, 0.27],
      [1.76, 0.27],
      [1.76, 0.04],
    ],
    pylons: [
      [2.12, 0.12],
      [1.92, 0.12],
      [1.92, 0.26],
      [2.1, 0.24],
    ],
    col: ctx.paint,
  },
  rearWing: {
    z: -2.05,
    y: 0.84,
    chord: 0.22,
    pitch: 0.2,
    span: 1.0,
    flaps: [{ chord: 0.16, dy: 0.09, dz: -0.12, pitch: 0.55 }],
    plate: [
      [-1.84, 0.3],
      [-1.84, 0.95],
      [-2.26, 0.95],
      [-2.26, 0.42],
    ],
    beam: [{ y: 0.52, z: -1.95, chord: 0.16, span: 1.0, pitch: 0.18 }],
    col: ctx.paint,
  },
  susp: [0.5, 0.32, 0.4, 0.22],
  mirrors: [V(0.42, 0.66, 0.48), V(0.32, 0.6, 0.45)],
  num: 1.95,
  tcam: '#15161a',
  livery: [
    // white panel on the flank of the engine cover
    { f: F.and(F.under(-0.95, 0.6, -1.75, 0.42), F.over(-0.95, 0.4, -1.75, 0.3), F.outside(0.05), F.centre(0.3), F.behind(-0.9), F.ahead(-1.8)), col: ctx.accent },
  ],
  details: (c) => {
    bargeboards(c, 0.45, 0.55, 0.98, 0.38);
    periscopes(c, 0.33, -0.95, 0.6);
  },
});

// ================================================================== Ferrari F2002 (2002)
// 4495 × 1796 × 959 mm, wheelbase 3050: the F2004's predecessor, a little shorter, with fuller
// sidepods carrying the mirrors on their leading edge and white on the sidepods and rear wing.
const F2002 = (ctx: Ctx): OpenSpec => {
  const s = F2004(ctx);
  return {
    ...s,
    length: 4.495,
    front: { ...s.front, z: 1.3775 },
    rear: { ...s.rear, z: -1.6725 },
    chassis: s.chassis.map((k) => (k[0] > 1.9 ? [k[0] - 0.04, ...k.slice(1)] : k)),
    pods: [
      [-1.5, 0.07, 0.18, 0.25, 0.22, 0.17, 0.2, 3, 2.4],
      [-1.2, 0.07, 0.23, 0.33, 0.34, 0.27, 0.3, 3, 2.4],
      [-0.8, 0.07, 0.29, 0.44, 0.46, 0.39, 0.4, 3.5, 2.4],
      [-0.2, 0.08, 0.35, 0.53, 0.56, 0.49, 0.47, 4, 2.4],
      [0.3, 0.1, 0.38, 0.56, 0.6, 0.53, 0.48, 4, 2.4],
      [0.5, 0.12, 0.38, 0.56, 0.58, 0.52, 0.45, 4, 2.4],
    ],
    inlet: roundPoly(rect(0.37, 0.22, 0.53, 0.5), 0.035),
    mirrors: [V(0.5, 0.64, 0.42), V(0.45, 0.56, 0.4)],
    rearWing: { ...s.rearWing, plateCol: ctx.accent },
    livery: [
      ...s.livery,
      // white on the sidepods
      { f: F.and(F.over(0.25, 0.26, -0.75, 0.22), F.under(0.25, 0.44, -0.75, 0.38), F.outside(0.4), F.behind(0.25), F.ahead(-0.8)), col: ctx.accent },
    ],
    details: (c) => {
      bargeboards(c, 0.45, 0.55, 0.98, 0.36);
      periscopes(c, 0.34, -0.92, 0.62);
    },
  };
};

// ================================================================== McLaren MP4/4 (1988)
// 4394 × 2134 × 940 mm, wheelbase 2875, track 1824 / 1670. The low, flat turbo car: the driver lies
// almost flat, there is no airbox, only a small roll hoop, and long low sidepods. Marlboro red over
// white with the chevron.
const MP44 = (ctx: Ctx): OpenSpec => ({
  length: 4.394,
  width: 2.134,
  front: { z: 1.33, r: 0.318, w: 0.3, track: 0.912 },
  rear: { z: -1.545, r: 0.33, w: 0.4, track: 0.835 },
  wheel: { rim: 'race', color: '#a8adb5', lip: '#c9ccd2', cap: '#c9ccd2', tire: 'slick', bead: 0.5, spokes: 12 },
  numCol: ['#111214', '#f4f4f2'],
  chassis: [
    [-2.0, 0.18, 0.28, 0.35, 0.07, 0.05, 0.055, 3, 2.4],
    [-1.85, 0.15, 0.29, 0.38, 0.1, 0.07, 0.08, 3, 2.4],
    [-1.5, 0.1, 0.31, 0.43, 0.16, 0.1, 0.14, 3, 2.4],
    [-1.1, 0.07, 0.36, 0.5, 0.23, 0.16, 0.2, 3.5, 2.4],
    [-0.6, 0.06, 0.42, 0.56, 0.28, 0.2, 0.24, 4, 2.4],
    [-0.1, 0.06, 0.47, 0.57, 0.32, 0.25, 0.26, 4.5, 2.4],
    [0.4, 0.06, 0.46, 0.55, 0.32, 0.26, 0.25, 5, 2.4],
    [0.9, 0.07, 0.43, 0.52, 0.29, 0.24, 0.22, 4.5, 2.4],
    [1.33, 0.09, 0.35, 0.44, 0.23, 0.19, 0.18, 4, 2.4],
    [1.6, 0.1, 0.28, 0.37, 0.19, 0.16, 0.15, 3.5, 2.4],
    [1.95, 0.1, 0.19, 0.26, 0.14, 0.12, 0.11, 3, 2.4],
    [2.17, 0.1, 0.15, 0.19, 0.09, 0.075, 0.075, 2.6, 2.4],
  ],
  cockpit: { z0: -0.07, z1: 0.85, w0: 0.23, w1: 0.18, pad: '#151518', sides: false },
  hip: [0.06, 0.2],
  ds: 0.8,
  wheelStyle: 'round',
  pods: [
    [-1.6, 0.07, 0.16, 0.21, 0.22, 0.18, 0.2, 3, 3],
    [-1.3, 0.07, 0.2, 0.28, 0.4, 0.34, 0.38, 3, 3],
    [-0.95, 0.07, 0.24, 0.36, 0.6, 0.53, 0.57, 4, 3],
    [-0.5, 0.07, 0.27, 0.42, 0.72, 0.66, 0.67, 5, 3],
    [0.6, 0.07, 0.27, 0.43, 0.72, 0.67, 0.67, 5, 3],
    [0.85, 0.08, 0.27, 0.42, 0.68, 0.64, 0.62, 5, 3],
  ],
  inlet: roundPoly(
    [
      [0.4, 0.14],
      [0.56, 0.14],
      [0.64, 0.22],
      [0.64, 0.37],
      [0.4, 0.37],
    ],
    0.03,
  ),
  // no airbox on the turbo car: a slim fairing behind the roll hoop
  airbox: {
    keys: [
      [-0.9, 0.48, 0.53, 0.57, 0.08, 0.05, 0.08, 3, 2],
      [-0.35, 0.5, 0.7, 0.82, 0.1, 0.05, 0.1, 3, 2],
      [-0.12, 0.5, 0.72, 0.84, 0.09, 0.05, 0.09, 3, 2],
    ],
  },
  floor: [
    [0.25, 0.98],
    [0.32, 0.88],
    [0.7, 0.8],
    [0.72, -0.85],
    [0.62, -1.12],
    [0.45, -1.2],
    [0.45, -1.55],
  ],
  diffuser: { z0: -1.55, z1: -2.0, y: 0.27, w: 0.45, fins: [0.15, 0.3] },
  frontWing: {
    z: 1.98,
    y: 0.08,
    chord: 0.3,
    pitch: 0.05,
    span: 1.48,
    flaps: [{ x0: 0.17, chord: 0.2, dy: 0.06, dz: -0.2, pitch: 0.4 }],
    plate: [
      [2.15, 0.03],
      [2.15, 0.2],
      [1.76, 0.2],
      [1.76, 0.03],
    ],
    col: ctx.paint,
    plateCol: ctx.accent,
  },
  rearWing: {
    z: -1.95,
    y: 0.84,
    chord: 0.32,
    pitch: 0.2,
    span: 1.0,
    flaps: [{ chord: 0.2, dy: 0.1, dz: -0.18, pitch: 0.6 }],
    plate: [
      [-1.66, 0.3],
      [-1.66, 0.97],
      [-2.19, 0.97],
      [-2.19, 0.3],
    ],
    beam: [{ y: 0.52, z: -1.82, chord: 0.22, span: 1.0, pitch: 0.15 }],
    col: ctx.paint,
    plateCol: ctx.accent,
  },
  susp: [0.4, 0.22, 0.36, 0.2],
  mirrors: [V(0.4, 0.58, 0.5), V(0.3, 0.52, 0.45)],
  num: 1.85,
  livery: [
    // white flanks under the red, rising into the chevron on the sidepods
    { f: F.or(F.below(0.3), F.and(F.under(-0.25, 0.3, 0.1, 0.43), F.under(0.45, 0.3, 0.1, 0.43))), col: ctx.accent },
  ],
  details: (c) => {
    pipes(c, [-0.22, 0.22], 0.3, -1.98, 0.045, 0.05, 0.12);
  },
});

// ================================================================== Williams FW14B (1992)
// ~4.69 m long, wheelbase 2921, track 1803 / 1676. The active-suspension car: low nose on the wing,
// big airbox for the Renault V10, long sidepods. Navy over white with yellow, the red number 5.
const FW14B = (ctx: Ctx): OpenSpec => ({
  length: 4.69,
  width: 2.1,
  front: { z: 1.39, r: 0.32, w: 0.29, track: 0.9015 },
  rear: { z: -1.531, r: 0.33, w: 0.38, track: 0.838 },
  wheel: { rim: 'race', color: '#c4c8ce', lip: '#d7d9dd', cap: '#c9ccd2', tire: 'slick', bead: 0.5, spokes: 12 },
  numCol: ['#d81e1e', '#f4f4f2'],
  chassis: [
    [-2.0, 0.18, 0.28, 0.36, 0.07, 0.055, 0.06, 3, 2.4],
    [-1.75, 0.14, 0.29, 0.4, 0.11, 0.07, 0.1, 3, 2.4],
    [-1.4, 0.09, 0.3, 0.47, 0.15, 0.08, 0.13, 2.6, 2.4],
    [-1.0, 0.07, 0.35, 0.57, 0.22, 0.1, 0.2, 2.8, 2.4],
    [-0.55, 0.07, 0.43, 0.66, 0.3, 0.14, 0.25, 3.2, 2.4],
    [-0.15, 0.07, 0.5, 0.6, 0.33, 0.25, 0.25, 4.5, 2.4],
    [0.4, 0.07, 0.5, 0.585, 0.32, 0.26, 0.23, 5, 2.4],
    [0.95, 0.1, 0.48, 0.57, 0.27, 0.22, 0.19, 4.5, 2.4],
    [1.39, 0.15, 0.42, 0.52, 0.21, 0.17, 0.15, 4, 2.4],
    [1.75, 0.14, 0.33, 0.43, 0.17, 0.14, 0.12, 3.5, 2.4],
    [2.1, 0.11, 0.21, 0.29, 0.12, 0.1, 0.09, 3, 2.4],
    [2.32, 0.1, 0.15, 0.2, 0.08, 0.065, 0.065, 2.6, 2.4],
  ],
  cockpit: { z0: -0.12, z1: 0.8, w0: 0.24, w1: 0.19, pad: '#14213f', sides: true },
  hip: [0.1, 0.15],
  ds: 0.82,
  wheelStyle: 'round',
  pods: [
    [-1.7, 0.07, 0.16, 0.21, 0.2, 0.16, 0.18, 3, 3],
    [-1.45, 0.07, 0.19, 0.27, 0.34, 0.28, 0.32, 3, 3],
    [-1.1, 0.07, 0.24, 0.36, 0.52, 0.45, 0.5, 4, 3],
    [-0.6, 0.07, 0.28, 0.45, 0.68, 0.62, 0.64, 5, 3],
    [0.45, 0.07, 0.3, 0.48, 0.7, 0.65, 0.65, 5, 3],
    [0.68, 0.08, 0.3, 0.47, 0.66, 0.62, 0.6, 5, 3],
  ],
  inlet: roundPoly(
    [
      [0.38, 0.16],
      [0.55, 0.16],
      [0.62, 0.26],
      [0.62, 0.42],
      [0.38, 0.42],
    ],
    0.035,
  ),
  airbox: {
    keys: [
      [-1.35, 0.42, 0.48, 0.53, 0.07, 0.04, 0.07, 3, 2],
      [-0.85, 0.52, 0.64, 0.8, 0.13, 0.05, 0.13, 2.6, 2],
      [-0.4, 0.55, 0.74, 0.92, 0.15, 0.07, 0.14, 2.6, 2],
      [-0.17, 0.55, 0.76, 0.9, 0.15, 0.08, 0.14, 2.5, 2],
    ],
    inlet: ellipse(0, 0.78, 0.095, 0.08, 20),
  },
  floor: [
    [0.25, 1.02],
    [0.32, 0.9],
    [0.68, 0.75],
    [0.7, -0.95],
    [0.62, -1.15],
    [0.45, -1.25],
    [0.45, -1.58],
  ],
  diffuser: { z0: -1.55, z1: -2.05, y: 0.3, w: 0.45, fins: [0.15, 0.3] },
  frontWing: {
    z: 2.12,
    y: 0.09,
    chord: 0.3,
    pitch: 0.05,
    span: 1.5,
    flaps: [{ x0: 0.17, chord: 0.2, dy: 0.07, dz: -0.21, pitch: 0.45, roll: 0.03 }],
    plate: [
      [2.33, 0.04],
      [2.33, 0.23],
      [1.86, 0.23],
      [1.86, 0.04],
    ],
    col: '#f4f4f2',
    flapCol: ctx.paint,
    plateCol: ctx.accent,
  },
  rearWing: {
    z: -2.08,
    y: 0.86,
    chord: 0.28,
    pitch: 0.25,
    span: 1.0,
    flaps: [{ chord: 0.18, dy: 0.1, dz: -0.17, pitch: 0.6 }],
    plate: [
      [-1.76, 0.3],
      [-1.76, 0.98],
      [-2.32, 0.98],
      [-2.32, 0.3],
    ],
    beam: [{ y: 0.52, z: -1.95, chord: 0.2, span: 1.0, pitch: 0.2 }],
    col: ctx.paint,
    plateCol: ctx.accent,
  },
  susp: [0.45, 0.25, 0.38, 0.2],
  mirrors: [V(0.42, 0.62, 0.45), V(0.31, 0.56, 0.42)],
  num: 2.0,
  livery: [
    // white lower body, yellow band along the sidepods, white line along the nose
    { f: F.below(0.27), col: '#f4f4f2' },
    { f: F.and(F.above(0.27), F.below(0.39), F.outside(0.36), F.behind(0.7), F.ahead(-1.0)), col: ctx.accent },
    { f: F.and(F.stripe(F.over(2.3, 0.2, 1.2, 0.5), 0.04), F.outside(0.04), F.ahead(1.0)), col: '#f4f4f2' },
  ],
  details: (c) => {
    pipes(c, [-0.18, 0.18], 0.33, -2.0, 0.045, 0.1, 0.12);
  },
});

const SPECS: Record<string, (ctx: Ctx) => OpenSpec> = { rb19: RB19, w11: W11, f2004: F2004, f2002: F2002, mp44: MP44, fw14b: FW14B };

export const F1_CARS: Record<string, (ctx: Ctx) => Layout> = Object.fromEntries(Object.entries(SPECS).map(([id, spec]) => [id, (ctx: Ctx) => openWheeler(ctx, spec(ctx))]));
