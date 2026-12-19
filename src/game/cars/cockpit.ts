/*
 * What is inside a car. The driver's place comes first: the back leans as far as the roof asks for, the
 * steering wheel is where the hands are, the pedals where the feet are, and the seat fits the back. Around
 * it: dashboard, switch panel, roll cage, and for closed cars the cabin itself: the body is cut open under
 * the glasshouse and gets side walls, a floor and bulkheads, so through the windows one looks into a real
 * room, and out of it again on the other side.
 */
import * as THREE from 'three';
import { FIGURE, type SeatPose, backPoint, helmetPoint } from '../driver';
import {
  type Bin,
  type Body,
  type Cabin,
  CARBON,
  type Col,
  type Ctx,
  type Cut,
  HALF,
  INTERIOR,
  PI,
  type Pt,
  T,
  TRIM,
  V,
  cyl,
  fine,
  rb,
  rodGeo,
  roundPoly,
  segs,
  tube,
} from './core';

export type WheelStyle = 'f1' | 'gt' | 'round' | 'classic' | 'small';

/** distance from the middle of the steering wheel to the hands */
const GRIP: Record<WheelStyle, number> = { f1: 0.14, gt: 0.165, round: 0.175, classic: 0.19, small: 0.13 };

export interface Interior {
  /** +1 left-hand drive, -1 right-hand drive, 0 central seat */
  side: 1 | -1 | 0;
  /** the driver: distance from the centre line, height of the hips, station of the head */
  seat: [number, number, number];
  /** the least the back leans (radians from upright); low roofs make it more */
  lean: number;
  /** driver figure scale */
  ds?: number;
  wheel: WheelStyle;
  /** roll cage colour (none when left out) */
  cage?: string;
  /** a second seat beside the driver (co-driver, passenger) */
  passenger?: boolean;
  belt: string;
  pad?: string;
  shell?: string;
  /** colour of the cabin's walls (many racing cars are painted inside) */
  room?: string;
}

// ------------------------------------------------------------------------------------------ the driver's place
/** half the breadth of the figure's shoulders */
const SHOULDERS = FIGURE.shoulderX + 0.07;
/** lining of the roof and air above the helmet */
const ROOM = 0.048;
const DIRS: [number, number, number][] = [];
for (const el of [0, 0.5, 1.0, HALF]) for (let i = 0; i < (el === HALF ? 1 : 10); i++) DIRS.push([Math.cos(el) * Math.sin((i / 10) * 2 * PI), Math.sin(el), Math.cos(el) * Math.cos((i / 10) * 2 * PI)]);

/** highest place for the middle of a helmet at (x, z) under the roof */
function headroom(cab: Cabin, x: number, z: number, ds: number) {
  const [rx, ry, rz] = FIGURE.size.map((v) => v * ds + ROOM);
  const fits = (y: number) =>
    DIRS.every(([dx, dy, dz]) => Math.abs(x + dx * rx) < cab.half(z + dz * rz, y + dy * ry));
  let lo = 0.3;
  let hi = 2;
  for (let i = 0; i < 12; i++) {
    const m = (lo + hi) / 2;
    if (fits(m)) lo = m;
    else hi = m;
  }
  return lo;
}

interface Plan {
  x: number;
  hip: number;
  /** station of the middle of the helmet, and the highest it may be */
  head: number;
  top: number;
  ds: number;
  lean: number;
  wheel: WheelStyle;
  belt: string;
  floor: (z: number) => number;
  year: number;
  /** a closed car; single-seaters have none, but a tub that holds the driver tight */
  roof: boolean;
}

/** seats a driver: the back leans until the helmet fits under `top`; a figure that still does not fit is made smaller */
export function recline(o: Plan): SeatPose {
  let ds = o.ds;
  const up = (lean: number) => FIGURE.waist + FIGURE.neck * Math.cos(lean) + FIGURE.helmet;
  const MOST = 0.86;
  while (ds > 0.7 && o.hip + ds * up(MOST) > o.top) ds -= 0.01;
  const cos = ((o.top - o.hip) / ds - FIGURE.waist - FIGURE.helmet) / FIGURE.neck;
  const lean = Math.max(o.lean, Math.acos(Math.min(1, Math.max(-1, cos))));
  const at = V(o.x, o.hip, o.head + ds * FIGURE.neck * Math.sin(lean));
  const sh = backPoint({ at, scale: ds, lean }, FIGURE.shoulder);
  // the wheel: elbows bent a little more than square, hands just below the shoulders
  const tilt = 0.12 + lean * 0.35;
  // (a round wheel is taller than the others, and the thighs have to fit under it)
  const wheel = V(o.x, sh.y - (o.wheel === 'f1' || o.wheel === 'gt' ? 0.085 : 0.055) * ds, sh.z + 0.515 * ds);
  // the feet: knees a little bent, heels on the floor; the wheel arches push the pedals towards the middle of the car
  const fz = at.z + 0.75 * ds;
  const feet = V(o.x * 0.74, Math.max(o.floor(fz) + FIGURE.heel * ds + 0.012, o.hip - 0.06), fz);
  return { at, scale: ds, lean, wheel, tilt, grip: GRIP[o.wheel], feet, belt: o.belt, hans: o.year >= 2003, roof: o.roof, narrow: !o.roof };
}

/** the driver's place in a closed car */
export function seatUnder(ctx: Ctx, cab: Cabin, I: Interior, floor: number): SeatPose {
  const [sx, hy, hz] = I.seat;
  const ds = I.ds ?? 0.9;
  // the shoulders stay clear of the side wall (see cabinOpening)
  const x = I.side * Math.min(sx, cab.sec(hz + 0.12).w - 0.03 - ds * SHOULDERS - 0.012);
  return recline({ x, hip: Math.max(hy, floor + 0.1 * ds + 0.012), head: hz, top: headroom(cab, x, hz, ds), ds, lean: I.lean, wheel: I.wheel, belt: I.belt, floor: () => floor, year: ctx.def.year, roof: true });
}

// ------------------------------------------------------------------------------------------ the cabin
/** what is cut out of the body under the glasshouse: from behind the seat to the dashboard, wall to wall */
export interface Opening {
  z0: number;
  z1: number;
  /** half-width of the cabin at a station */
  wall: (z: number) => number;
  cuts: Cut[];
}

export function cabinOpening(cab: Cabin, pose: SeatPose): Opening {
  const s = pose.scale;
  const z0 = Math.max(cab.zb + 0.1, pose.at.z - s * (0.85 * Math.sin(pose.lean) + 0.22 * Math.cos(pose.lean)) - 0.03);
  const z1 = Math.min(cab.zf - 0.16, pose.wheel.z + 0.15);
  const wall = (z: number) => cab.sec(Math.min(z1, Math.max(z0, z))).w - 0.03;
  // the skin above the belt line only: the underside stays whole
  return { z0, z1, wall, cuts: [(_x, _y, z) => z0 - z, (_x, _y, z) => z - z1, (_x, y) => 0.4 - y, (x, _y, z) => Math.abs(x) - wall(z)] };
}

/** turns every triangle of a flat-shaded wall towards a point inside the room; `two`: it can be seen from outside as well */
function facing(pts: THREE.Vector3[], eye: THREE.Vector3, two = false) {
  const pos: number[] = [];
  const n = new THREE.Vector3();
  const e = new THREE.Vector3();
  for (let i = 0; i + 2 < pts.length; i += 3) {
    const [a, b, c] = [pts[i], pts[i + 1], pts[i + 2]];
    n.subVectors(b, a).cross(e.subVectors(c, a));
    if (n.lengthSq() < 1e-12) continue;
    const ok = n.dot(e.subVectors(eye, a)) > 0;
    for (const q of ok ? [a, b, c] : [a, c, b]) pos.push(q.x, q.y, q.z);
    if (two) for (const q of ok ? [a, c, b] : [a, b, c]) pos.push(q.x, q.y, q.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
/** wall between two lines of points */
function between(A: THREE.Vector3[], B: THREE.Vector3[], eye: THREE.Vector3, two = false) {
  const t: THREE.Vector3[] = [];
  for (let i = 0; i + 1 < A.length; i++) t.push(A[i], B[i], B[i + 1], A[i], B[i + 1], A[i + 1]);
  return facing(t, eye, two);
}

/**
 * The room below the belt line: side walls from the edge of the opening down to the floor, the wall behind
 * the seats, the footwell under the dashboard with its end wall, and a soft edge round the opening.
 */
function tub(ctx: Ctx, b: Body, pose: SeatPose, o: Opening, floor: number, inner: number, room: Col) {
  const { kit } = ctx;
  const { z0, z1, wall } = o;
  const end = pose.feet.z + 0.2 * pose.scale + 0.03;
  const eye = V(0, 0.7, (z0 + z1) / 2);
  const n = 12;
  const zs: number[] = [];
  for (let i = 0; i <= n; i++) zs.push(z0 + ((z1 - z0) * i) / n);
  for (let i = 1; i <= 3; i++) zs.push(z1 + ((end - z1) * i) / 3);
  /** half-width at the top of the wall; the footwell runs between the front wheels */
  const hw = (z: number) => (z <= z1 ? wall(z) : Math.min(wall(z1), THREE.MathUtils.lerp(wall(z1), inner, (z - z1) / (end - z1))));
  const low = (z: number) => Math.min(hw(z), b.halfWidth(z, floor + 0.05) - 0.03);
  const topY = (z: number) => b.topY(z, hw(z)) - (z > z1 ? 0.012 : 0);
  const dark = INTERIOR;
  for (const s of [1, -1]) {
    const up = zs.map((z) => V(s * hw(z), topY(z), z));
    const down = zs.map((z) => V(s * low(z), floor, z));
    const mid = up.map((p, i) => V(p.x * 0.35 + down[i].x * 0.65 + s * 0.0, floor + 0.14, p.z));
    kit.add('matte', between(up.slice(0, n + 1), mid.slice(0, n + 1), eye), room);
    // the footwell lies between the wheel arches: its walls hide the legs from there
    kit.add('matte', between(up.slice(n), mid.slice(n), eye, true), dark);
    kit.add('matte', between(mid, down, eye, true), dark);
  }
  kit.add('matte', between(zs.map((z) => V(-low(z), floor, z)), zs.map((z) => V(low(z), floor, z)), eye, true), dark);
  for (const [z, w] of [[z0, hw(z0)], [end, hw(end)]]) {
    const top: THREE.Vector3[] = [];
    const bot: THREE.Vector3[] = [];
    for (let i = 0; i <= 10; i++) {
      const x = w * ((i / 10) * 2 - 1);
      top.push(V(x, b.topY(z, x) - 0.004, z));
      bot.push(V(Math.sign(x) * Math.min(Math.abs(x), low(z)), floor, z));
    }
    kit.add('matte', between(top, bot, eye), z === z0 ? room : dark);
  }
  // the edge of the opening
  const rim: Pt[] = [];
  const walls = zs.slice(0, n + 1);
  for (const z of walls) rim.push([wall(z), z]);
  for (let i = 1; i < 8; i++) rim.push([wall(z1) * (1 - i / 4), z1]);
  for (const z of [...walls].reverse()) rim.push([-wall(z), z]);
  for (let i = 1; i < 8; i++) rim.push([-wall(z0) * (1 - i / 4), z0]);
  const line = roundPoly(rim, 0.02, 1).map(([x, z]) => V(x, b.topY(z, x) + 0.001, z));
  kit.add('matte', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line, true), segs(84, 40), 0.013, 5, true), TRIM);
  if (fine()) {
    // door cards: a panel with a pull strap
    for (const s of [1, -1]) {
      const z = THREE.MathUtils.clamp(pose.at.z + 0.12, z0 + 0.3, z1 - 0.3);
      const y = (floor + topY(z)) / 2 + 0.06;
      const x = THREE.MathUtils.lerp(low(z), hw(z), 0.62) - 0.008;
      const lean = Math.atan2(hw(z) - low(z), topY(z) - floor);
      kit.add('carbon', rb(0.014, 0.2, 0.46, 0.006, 1), CARBON, T(s * x, y, z, 0, 0, -s * lean));
      kit.add('matte', rb(0.016, 0.022, 0.16, 0.007, 1), ctx.def.accent, T(s * (x - 0.02), y + 0.05, z + 0.1, 0, 0, -s * lean));
    }
  }
}

/** seats, wheel, dashboard, cage and the room they stand in */
export function cabinInside(ctx: Ctx, b: Body, cab: Cabin, I: Interior, pose: SeatPose, o: Opening, floor: number, inner: number) {
  const s = pose.scale;
  const dx = pose.at.x;
  tub(ctx, b, pose, o, floor, inner, I.room ?? '#303238');
  const side = o.wall(helmetPoint(pose).z + 0.1);
  const look = { belt: I.belt, pad: I.pad, shell: I.shell, wings: ctx.def.year >= 1995, side };
  raceSeat(ctx, pose, look);
  if (I.passenger) raceSeat(ctx, { ...pose, at: V(-dx, pose.at.y, pose.at.z - 0.06) }, look);
  // the knees go under the dashboard
  const knee = pose.at.y + 0.31 * s;
  dashboard(ctx, b, { z: o.z1, w: o.wall(o.z1), low: Math.min(knee + 0.02, b.topY(o.z1, o.wall(o.z1)) - 0.12), dx, floor, seat: pose.at.z });
  steeringWheel(ctx, I.wheel, pose.wheel, pose.tilt, V(dx, pose.wheel.y - 0.01, o.z1 + 0.04));
  const head = helmetPoint(pose);
  if (I.cage) rollCage(ctx, cab, { zB: head.z - 0.178 * s - 0.08, zR: Math.max(cab.zb + 0.1, head.z - 1.05), floor, col: I.cage });
  if (!I.passenger && I.side !== 0) extinguisher(ctx, -dx, floor + 0.07, pose.at.z + 0.1);
}

// ------------------------------------------------------------------------------------------ parts
/**
 * Racing bucket seat fitted to a driver: carbon shell with side bolsters, shoulder and head wings (`wings`:
 * since the 1990s), padding up to the helmet and a six-point harness (seen while the seat is empty).
 * `side`: half-width of the cabin; where a shoulder wing has no room the wall takes its place.
 */
export function raceSeat(ctx: Ctx, pose: Pick<SeatPose, 'at' | 'scale' | 'lean'>, o: { shell?: string; pad?: string; belt?: string; wings?: boolean; side?: number } = {}) {
  const { kit } = ctx;
  const shell = o.shell ?? CARBON;
  const pad = o.pad ?? '#26272c';
  const { at, scale, lean } = pose;
  const S = T(at.x, at.y, at.z, 0, 0, 0, scale);
  const add = (bin: Bin, w: number, h: number, d: number, r: number, col: Col, m: THREE.Matrix4) => kit.add(bin, rb(w, h, d, r, 1), col, m);
  // cushion with thigh bolsters, its front edge up a little
  const C = S.clone().multiply(T(0, -0.12, 0.1, -0.14, 0, 0));
  add('matte', 0.42, 0.05, 0.42, 0.02, pad, C);
  for (const s of [-1, 1]) add('carbon', 0.04, 0.13, 0.44, 0.018, shell, C.clone().multiply(T(s * 0.235, 0.05, 0)));
  // the back, along the driver's
  const B = S.clone().multiply(T(0, FIGURE.waist, 0, -lean, 0, 0));
  const on = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => B.clone().multiply(T(x, y, z, rx, ry, rz));
  add('carbon', 0.5, 0.62, 0.04, 0.02, shell, on(0, 0.22, -0.2));
  add('matte', 0.38, 0.56, 0.03, 0.014, pad, on(0, 0.24, -0.168));
  for (const s of [-1, 1]) add('carbon', 0.04, 0.34, 0.2, 0.018, shell, on(s * 0.24, 0.12, -0.11, 0, -s * 0.12, 0));
  // behind the head: the shell, and padding up to the helmet
  const cos = Math.cos(lean);
  const sin = Math.sin(lean);
  const [, ry, rz] = FIGURE.size;
  const back = FIGURE.helmet * sin - Math.hypot(ry * sin, rz * cos);
  const hy = FIGURE.neck + FIGURE.helmet * cos;
  add('carbon', 0.36, 0.32, 0.04, 0.018, shell, on(0, 0.66, -0.2));
  const thick = Math.max(0.014, back + 0.18 - 0.008);
  add('matte', 0.24, 0.2, thick, Math.min(0.02, thick * 0.45), pad, on(0, hy, -0.18 + thick / 2));
  if (o.wings) {
    for (const s of [-1, 1]) {
      if (s * at.x + 0.34 * scale < (o.side ?? 9)) {
        add('carbon', 0.035, 0.15, 0.16, 0.014, shell, on(s * 0.3, 0.47, -0.115, 0, -s * 0.2, 0));
        add('carbon', 0.1, 0.13, 0.035, 0.014, shell, on(s * 0.25, 0.47, -0.195));
      }
      add('carbon', 0.034, 0.21, 0.22, 0.014, shell, on(s * 0.187, hy, -0.1));
      add('matte', 0.016, 0.17, 0.17, 0.007, pad, on(s * 0.166, hy, -0.1));
    }
  }
  if (fine()) {
    const belt = o.belt ?? '#c81e1e';
    for (const s of [-1, 1]) {
      add('matte', 0.048, 0.5, 0.006, 0.002, belt, on(s * 0.1, 0.27, -0.153, 0, 0, s * 0.05));
      add('matte', 0.048, 0.006, 0.26, 0.002, belt, C.clone().multiply(T(s * 0.12, 0.029, -0.02, 0, s * 0.5, 0)));
    }
    kit.add('chrome', rb(0.07, 0.05, 0.02, 0.008, 1), null, C.clone().multiply(T(0, 0.03, 0.06, HALF, 0, 0)));
  }
}

/**
 * Steering wheel centred at p, its top leaning `tilt` away from the driver, on a column to `to`:
 * f1 = small carbon wheel with grips, screen and shift lights; gt = wider rectangular race wheel;
 * round = suede rally wheel with the top marker; classic = 1960s–80s three-spoke wheel; small = the
 * round wheel of the single-seaters of the 1980s and early 90s.
 */
export function steeringWheel(ctx: Ctx, style: WheelStyle, p: THREE.Vector3, tilt: number, to: THREE.Vector3 | null) {
  const { kit } = ctx;
  const M = T(p.x, p.y, p.z, tilt, 0, 0);
  const at = (x: number, y: number, z = 0, rx = 0, ry = 0, rz = 0) => M.clone().multiply(T(x, y, z, rx, ry, rz));
  if (style === 'f1' || style === 'gt') {
    const w = style === 'f1' ? 0.27 : 0.32;
    const h = style === 'f1' ? 0.12 : 0.15;
    kit.add('carbon', rb(w, h, 0.035, 0.02, 1), CARBON, at(0, 0));
    for (const s of [-1, 1]) kit.add('matte', rb(0.04, h + 0.05, 0.042, 0.018, 1), '#151518', at(s * (w / 2 + 0.005), -0.01));
    if (style === 'gt') kit.add('matte', rb(w + 0.04, 0.03, 0.04, 0.012, 1), '#151518', at(0, h / 2 + 0.03));
    kit.add('screen', rb(0.09, 0.05, 0.006, 0.004, 1), '#0e1726', at(0, 0.012, -0.02));
    kit.add('screen', rb(0.03, 0.022, 0.004, 0.002, 1), '#9be15d', at(0, 0.014, -0.024));
    if (fine()) {
      const leds = ['#22c55e', '#22c55e', '#22c55e', '#22c55e', '#ef4444', '#ef4444', '#ef4444', '#3b82f6', '#3b82f6'];
      leds.forEach((c, i) => kit.add('screen', rb(0.014, 0.008, 0.004, 0.002, 1), c, at(-0.06 + i * 0.015, h / 2 - 0.012, -0.02)));
      const btn = ['#ef4444', '#facc15', '#f8fafc', '#3b82f6', '#f97316', '#22c55e'];
      btn.forEach((c, i) => {
        const s = i % 2 ? 1 : -1;
        kit.add('matte', cyl(0.009, 0.009, 0.01, 8), c, at(s * (0.065 + (i >> 1) * 0.004), 0.03 - (i >> 1) * 0.026, -0.02, HALF, 0, 0));
      });
      for (const s of [-1, 1]) kit.add('matte', cyl(0.014, 0.014, 0.016, 10), '#3a3c42', at(s * 0.035, -0.04, -0.022, HALF, 0, 0));
      // paddles behind the wheel
      for (const s of [-1, 1]) kit.add('carbon', rb(0.07, 0.03, 0.01, 0.006, 1), CARBON, at(s * 0.09, 0.02, 0.035, 0, 0, s * 0.3));
    }
  } else if (style === 'small') {
    kit.add('matte', new THREE.TorusGeometry(0.13, 0.017, 6, segs(22, 12)), '#151518', at(0, 0));
    for (const a of [0, PI, -HALF]) kit.add('carbon', rb(0.024, 0.11, 0.008, 0.004, 1), '#3a3c42', at(Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.004, 0, 0, a + HALF));
    kit.add('matte', cyl(0.032, 0.036, 0.04, 10), '#1b1c20', at(0, 0, 0.02, HALF, 0, 0));
  } else {
    const R = GRIP[style];
    const rim = style === 'round' ? '#151518' : '#2a1d14';
    kit.add('matte', new THREE.TorusGeometry(R, style === 'round' ? 0.019 : 0.016, 6, segs(22, 12)), rim, at(0, 0));
    if (style === 'round') kit.add('matte', rb(0.025, 0.03, 0.045, 0.008, 1), '#facc15', at(0, R, 0));
    const spokeBin: Bin = style === 'classic' ? 'chrome' : 'matte';
    for (const a of [0, PI, -HALF]) {
      const len = R - 0.04;
      kit.add(spokeBin, rb(0.03, len, 0.012, 0.005, 1), style === 'classic' ? null : '#26272c', at(Math.cos(a) * len * 0.5, Math.sin(a) * len * 0.5, 0.01, 0, 0, a + HALF));
    }
    kit.add('matte', cyl(0.045, 0.05, 0.05, 12), '#1b1c20', at(0, 0, 0.02, HALF, 0, 0));
  }
  if (to) kit.add('matte', rodGeo(p.clone().add(V(0, 0, 0.04)), to, 0.022, 8), '#1b1c20');
}

/**
 * Dashboard: the panel that closes the opening of the cabin at its front edge, hanging from the scuttle down
 * to `low`, with the race display in a hood in front of the driver and a lit switch panel beside them.
 */
function dashboard(ctx: Ctx, b: Body, o: { z: number; w: number; low: number; dx: number; floor: number; seat: number }) {
  const { kit } = ctx;
  const col = '#1b1c20';
  const eye = V(0, 0.8, o.z - 1);
  const top: THREE.Vector3[] = [];
  const mid: THREE.Vector3[] = [];
  const low: THREE.Vector3[] = [];
  const under: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) {
    const x = o.w * ((i / 12) * 2 - 1);
    const y = b.topY(o.z, x) - 0.002;
    top.push(V(x, y, o.z));
    mid.push(V(x, y - (y - o.low) * 0.45, o.z - 0.035));
    low.push(V(x, o.low, o.z + 0.02));
    under.push(V(x, o.low, o.z + 0.3));
  }
  kit.add('carbon', between(top, mid, eye), col);
  kit.add('carbon', between(mid, low, eye), col);
  kit.add('matte', between(low, under, V(0, 0, o.z)), INTERIOR);
  // the display in front of the driver, under its hood
  const y = b.topY(o.z, o.dx) - 0.035;
  const D = T(o.dx, y, o.z - 0.045, -0.3, 0, 0);
  const on = (x: number, yy: number, z: number) => D.clone().multiply(T(x, yy, z));
  kit.add('carbon', rb(0.26, 0.115, 0.06, 0.018, 1), col, D);
  kit.add('carbon', rb(0.28, 0.014, 0.11, 0.006, 1), '#121317', on(0, 0.062, -0.02));
  kit.add('screen', rb(0.21, 0.08, 0.005, 0.004, 1), '#0c1422', on(0, -0.002, -0.031));
  if (!fine()) return;
  const bars = ['#22c55e', '#22c55e', '#22c55e', '#facc15', '#facc15', '#ef4444', '#ef4444'];
  bars.forEach((c, i) => kit.add('screen', rb(0.02, 0.01, 0.004, 0.002, 1), c, on(-0.072 + i * 0.024, 0.028, -0.034)));
  kit.add('screen', rb(0.05, 0.035, 0.004, 0.002, 1), '#e2e8f0', on(0, -0.012, -0.034));
  for (const s of [-1, 1]) kit.add('screen', rb(0.036, 0.014, 0.004, 0.002, 1), s > 0 ? '#38bdf8' : '#fb923c', on(s * 0.068, -0.012, -0.034));
  // the switch panel: on the tunnel between the seats, or beside a driver in the middle
  const cx = o.dx === 0 ? -0.3 : o.dx * 0.12;
  const P = T(cx, o.low + 0.02, o.z - 0.1, 0.62, 0, 0);
  kit.add('carbon', rb(0.2, 0.2, 0.04, 0.014, 1), col, P);
  const lit = ['#ef4444', '#22c55e', '#facc15', '#f8fafc', '#3b82f6', '#f97316', '#22c55e', '#ef4444', '#f8fafc', '#facc15', '#f8fafc', '#3b82f6'];
  lit.forEach((c, i) => kit.add('screen', rb(0.026, 0.02, 0.008, 0.003, 1), c, P.clone().multiply(T(-0.066 + (i % 4) * 0.044, 0.055 - Math.floor(i / 4) * 0.05, -0.022))));
}

/**
 * Welded roll cage inside a glasshouse: main hoop behind the seats at zB, rails along the roof to the
 * windscreen, A-pillar bars down to the floor, rear stays, a diagonal and door bars.
 */
function rollCage(ctx: Ctx, cab: Cabin, o: { zB: number; zR: number; floor: number; col: string; r?: number }) {
  const { kit } = ctx;
  const r = o.r ?? 0.022;
  const c = cab.c;
  const n = new THREE.Vector3();
  const inside = (z: number, th: number, inset = 0.045) => {
    const p = cab.point(z, th);
    cab.normal(z, th, n);
    return p.addScaledVector(n, -inset);
  };
  const add = (pts: THREE.Vector3[], rr = r) => kit.add('paint', tube(pts, rr, Math.max(8, pts.length * 4), 7), o.col);
  const sill = (z: number) => cab.sill(z) + 0.05;
  const corner = c.corner;
  // main hoop
  const hoop: THREE.Vector3[] = [];
  const s0 = sill(o.zB);
  for (let i = 0; i <= 10; i++) {
    const th = s0 + ((PI - 2 * s0) * i) / 10;
    hoop.push(inside(o.zB, th));
  }
  const legL = hoop[0].clone().setY(o.floor);
  const legR = hoop[hoop.length - 1].clone().setY(o.floor);
  add([legL, ...hoop, legR]);
  // roof rails and A-pillars, down to the floor in front of the doors
  const zf = cab.zf - 0.12;
  const zw = c.roofFront;
  for (const s of [1, -1]) {
    const th = s > 0 ? corner : PI - corner;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 4; i++) pts.push(inside(o.zB + ((zw - o.zB) * i) / 4, th));
    for (let i = 1; i <= 4; i++) {
      const z = zw + ((zf - zw) * i) / 4;
      const t2 = s > 0 ? corner + (sill(z) - corner) * (i / 4) : PI - corner - (sill(z) - corner) * (i / 4);
      pts.push(inside(z, t2));
    }
    const foot = pts[pts.length - 1].clone().setY(o.floor);
    add([...pts, foot]);
    // door bars: a cross between the hoop leg and the A-pillar foot
    const hb = s > 0 ? hoop[0] : hoop[hoop.length - 1];
    const lo = (p: THREE.Vector3, y: number) => p.clone().setY(y);
    const yLo = o.floor + 0.12;
    const post = pts[pts.length - 1];
    add([lo(hb, yLo), lo(post, post.y - 0.12)]);
    add([lo(hb, hb.y - 0.05), lo(post, yLo)]);
    // rear stay
    const top = s > 0 ? hoop[2] : hoop[hoop.length - 3];
    add([top, V(top.x * 0.85, o.floor + 0.2, o.zR)]);
  }
  // windscreen header bar and the hoop diagonal
  add([inside(zw, corner), inside(zw, PI - corner)]);
  if (fine()) add([hoop[1], legR.clone().setY(o.floor + 0.1)]);
}

/** red fire extinguisher bottle on the floor */
function extinguisher(ctx: Ctx, x: number, y: number, z: number) {
  ctx.kit.add('paint', cyl(0.05, 0.05, 0.34, 12), '#d1191c', T(x, y, z, HALF, 0, 0));
  ctx.kit.add('chrome', cyl(0.025, 0.03, 0.06, 8), null, T(x, y, z + 0.2, HALF, 0, 0));
}

/**
 * The part of the body that lies under the glasshouse: there it is the scuttle and the shelf of the cabin.
 * `screen`: as far as the windscreen goes on in front of the glasshouse (see Cabin.run).
 */
export function underGlass(cab: Cabin, screen: boolean): Cut[] {
  return [
    (_x, _y, z) => cab.zb - z,
    (x, _y, z) => z - (screen ? cab.frontAt(x) : cab.zf),
    (x, y, z) => Math.abs(x) - cab.half(Math.min(cab.zf, Math.max(cab.zb, z)), y + 0.012) + 0.004,
  ];
}
