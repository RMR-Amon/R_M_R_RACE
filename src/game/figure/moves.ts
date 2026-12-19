/** What a driver does: stands at ease, walks, waves, puts the helmet on, sits in a car */
import * as THREE from 'three';
import type { SeatPose } from '../driver';
import { HELMET } from './helmet';
import { Rig, V, X, Y, type Side, turn } from './pose';

const SIDES = [1, -1] as const;
const S = (s: Side) => (s > 0 ? 'L' : 'R');
const lerp = THREE.MathUtils.lerp;
const ease = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const between = (a: THREE.Vector3, b: THREE.Vector3, k: number) => a.clone().normalize().lerp(b.clone().normalize(), k).normalize();
const about = (axis: THREE.Vector3, angle: number) => new THREE.Quaternion().setFromAxisAngle(axis, angle);

/** points a hand: the way from the wrist to the fingers, the way its back looks */
export function point(r: Rig, side: Side, along: THREE.Vector3, back: THREE.Vector3) {
  const p = r.palm(side);
  r.hand(side, turn(p.along, p.back, along, back));
}

interface Arm {
  upper: THREE.Vector3;
  fore: THREE.Vector3;
  along: THREE.Vector3;
  back: THREE.Vector3;
  curl: [number, number, number];
  spread: number;
  thumb: [number, number, number];
}
function put(r: Rig, side: Side, a: Arm) {
  r.arm(side, a.upper, a.fore);
  point(r, side, a.along, a.back);
  r.fingers(side, a.curl, { spread: a.spread, thumb: a.thumb, each: 0.12 });
}
const mixed = (a: Arm, b: Arm, k: number): Arm => ({
  upper: between(a.upper, b.upper, k),
  fore: between(a.fore, b.fore, k),
  along: between(a.along, b.along, k),
  back: between(a.back, b.back, k),
  curl: a.curl.map((x, i) => lerp(x, b.curl[i], k)) as Arm['curl'],
  spread: lerp(a.spread, b.spread, k),
  thumb: a.thumb.map((x, i) => lerp(x, b.thumb[i], k)) as Arm['thumb'],
});

/** an arm that hangs, swung forward by `f` (radians), the elbow bent by `e` */
const hanging = (s: Side, f = -0.05, e = 0.26): Arm => ({
  upper: V(s * 0.2, -Math.cos(f), Math.sin(f)),
  fore: V(s * 0.04, -Math.cos(f + e), Math.sin(f + e)),
  along: V(s * 0.02, -Math.cos(f + e + 0.06), Math.sin(f + e + 0.06)),
  back: V(s, 0, 0.34),
  curl: [0.34, 0.62, 0.4],
  spread: -0.135,
  thumb: [0.62, 0.24, 0.3],
});
const waving = (s: Side, t: number): Arm => {
  const a = 0.3 * Math.sin(t * 10);
  const late = 0.22 * Math.sin(t * 10 - 0.7);
  return {
    upper: V(s * 0.9, 0.12, 0.42),
    fore: V(s * (0.2 + a), 1, 0.24),
    along: V(s * (0.2 + a + late), 1, 0.12),
    back: V(s * 0.12, 0.1, -1),
    curl: [0.05, 0.13, 0.1],
    spread: -0.02,
    thumb: [0.05, 0.04, 0.06],
  };
};

/** eyes: where they look (radians, + = left, up), how far the lids are closed */
export function gaze(r: Rig, yaw: number, pitch: number, closed = 0) {
  for (const s of ['L', 'R']) {
    r.bone(`eye${s}`).quaternion.setFromEuler(new THREE.Euler(-pitch, yaw, 0, 'YXZ'));
    r.bone(`lid${s}`).quaternion.setFromAxisAngle(X, 0.42 * closed - 0.16 * pitch);
  }
}
/** somebody looks around: short glances, a blink every few seconds */
function alive(r: Rig, t: number) {
  const n = Math.floor(t / 1.7);
  const at = (k: number) => Math.sin(k * 127.1) * 0.5 + Math.sin(k * 61.7) * 0.5;
  const k = ease(0, 0.09, (t / 1.7 - n) * 1.7);
  const beat = (t + 0.4 * Math.sin(t * 0.37)) % 3.7;
  gaze(r, lerp(at(n - 1), at(n), k) * 0.12, lerp(at(n + 6), at(n + 7), k) * 0.05, beat < 0.16 ? Math.sin((beat / 0.16) * Math.PI) : 0);
}

/** turns to somebody (radians, + = left): the eyes first, then the head, the neck with it */
export function face(r: Rig, yaw: number) {
  r.rotate('neck', 0, yaw * 0.34);
  r.rotate('head', 0, yaw * 0.48);
  for (const s of ['L', 'R']) r.bone(`eye${s}`).quaternion.premultiply(about(Y, yaw * 0.18));
}

const flat = (s: Side, out: number, pitch = 0) => about(Y, s * out).multiply(about(X, pitch));

/**
 * Stands at ease, `t` seconds in: breathes, shifts the weight, looks around. `wave`: how far an arm is
 * raised to wave (0..1), and which one.
 */
export function stand(r: Rig, t = 0, wave = 0, side: Side = -1) {
  r.reset();
  const shift = Math.sin(t * 0.5);
  const breath = Math.sin(t * 1.6);
  const up = ease(0, 1, wave);
  r.root.position.add(V(0.016 + 0.008 * shift, -0.01, -0.004));
  r.rotate('hips', 0.015, 0.03, 0.026 + 0.01 * shift);
  r.rotate('spine', -0.03, -0.01, -0.022 - 0.006 * shift);
  r.rotate('chest', 0.012 - 0.01 * breath, -0.03 + side * 0.06 * up, -0.016 - 0.005 * shift - side * 0.03 * up);
  for (const s of SIDES) r.rotate(`clav${S(s)}`, 0, s * -0.05, s * (-0.03 + 0.012 * breath + (s === side ? 0.16 * up : 0)));
  r.rotate('neck', 0.03, 0.01, 0.005);
  r.rotate('head', -0.03 + 0.012 * Math.sin(t * 0.83), 0.05 * Math.sin(t * 0.41) + side * 0.12 * up, 0.01 * Math.sin(t * 0.6));
  alive(r, t);
  for (const s of SIDES) {
    r.reach('leg', s, V(s * 0.135 + (s < 0 ? -0.012 : 0), 0.088, s < 0 ? 0.045 : -0.02), V(s * 0.28, 0, 1));
    r.hold(`foot${S(s)}`, flat(s, s < 0 ? 0.3 : 0.14));
    const down = hanging(s, -0.04 + 0.006 * breath, 0.24);
    put(r, s, s === side && up > 0 ? mixed(down, waving(s, t), up) : down);
  }
}

/** metres one full cycle of the walk (two steps) covers */
export const STRIDE = 1.38;
/** part of the cycle a foot is on the ground, and how far it travels back under the body meanwhile */
const DOWN = 0.62;
const TRAVEL = STRIDE * DOWN;

/** a foot at `c` (0..1) of its cycle, which starts when the heel meets the ground: the ankle, the pitch (+ = toes up) */
function foot(c: number) {
  /** ankle of a foot that is tilted round its heel or its ball */
  const tilted = (z: number, pitch: number) => {
    const [py, pz] = pitch > 0 ? [0.0, -0.06] : [0.012, 0.135];
    const [y, w] = [0.088 - py, -pz];
    return { y: py + y * Math.cos(pitch) + w * Math.sin(pitch), z: z + pz + w * Math.cos(pitch) - y * Math.sin(pitch) };
  };
  const last = -0.95;
  const first = 0.34;
  if (c < DOWN) {
    const k = c / DOWN;
    const pitch = k < 0.2 ? first * (1 - ease(0, 0.2, k)) : last * ease(0.5, 1.08, k);
    return { ...tilted(TRAVEL * (0.5 - k), pitch), pitch, toe: Math.max(0, -pitch) * 0.8 };
  }
  const u = (c - DOWN) / (1 - DOWN);
  const off = tilted(-TRAVEL / 2, last * ease(0.5, 1.08, 1));
  const on = tilted(TRAVEL / 2, first);
  const from = last * ease(0.5, 1.08, 1);
  const go = lerp(u, ease(0, 1, u), 0.7);
  return {
    z: lerp(off.z, on.z, go),
    y: lerp(off.y, on.y, go) + 0.045 * Math.sin(Math.PI * Math.min(1, u * 1.1)) * (1 - u * 0.35),
    pitch: lerp(from, first, ease(0.05, 0.85, u)),
    toe: Math.max(0, -from) * 0.8 * (1 - ease(0, 0.35, u)),
  };
}

/** walks; a full turn of `phase` (radians) is two steps. `arms`: 0 leaves them out (the hands are busy) */
export function walk(r: Rig, phase: number, arms = 1) {
  r.reset();
  const c = phase / (2 * Math.PI);
  const sin = Math.sin(phase);
  const cos = Math.cos(phase);
  r.root.position.add(V(0.018 * sin, -0.027 - 0.013 * Math.cos(2 * phase + 0.3), 0));
  r.rotate('hips', 0.03, -0.1 * cos, 0.045 * sin);
  r.rotate('spine', 0.02, 0.09 * cos, -0.03 * sin);
  r.rotate('chest', 0.01, 0.1 * cos, -0.015 * sin);
  r.rotate('neck', -0.02, -0.04 * cos, 0);
  r.rotate('head', -0.03, -0.05 * cos, 0);
  for (const s of SIDES) {
    const f = foot((((c + (s > 0 ? 0 : 0.5)) % 1) + 1) % 1);
    r.reach('leg', s, V(s * 0.085, f.y, f.z), V(s * 0.1, 0, 1));
    r.hold(`foot${S(s)}`, flat(s, 0.1, -f.pitch));
    r.bone(`toe${S(s)}`).quaternion.copy(about(X, -f.toe));
    const swing = -s * cos;
    if (arms) put(r, s, hanging(s, -0.07 + 0.4 * swing, 0.34 + 0.2 * Math.max(0, swing)));
  }
}

/** where the helmet is, in the figure's space: its middle and its turn */
export interface Held {
  at: THREE.Vector3;
  turn: THREE.Quaternion;
}
/** on the head */
export function onHead(r: Rig): Held {
  const turn = r.turned('head');
  return { at: r.now('head').add(V(...HELMET.at).sub(r.at('head')).applyQuaternion(turn)), turn };
}

/** the left arm with the helmet in its hand: a little further out, the fingers closed */
const holding = (swing = 0): Arm => ({
  upper: V(0.33, -1, -0.02 + swing * 0.3),
  fore: V(0.27, -1, 0.1 + swing * 0.45),
  along: V(0.1, -1, 0.06 + swing * 0.45),
  back: V(1, 0.1, 0.12),
  curl: [0.95, 1.25, 0.8],
  spread: -0.13,
  thumb: [0.35, 0.5, 0.5],
});
/** the lower edge of the chin, by which it is carried; seen from the middle of the helmet */
const CHIN = V(0, -0.134, 0.1);
/** it hangs from the hand with the opening up, the visor turned outwards */
function inHand(r: Rig): Held {
  const { along, back } = r.palm(1);
  const q = r.turned('handL');
  const grip = r.now('handL').addScaledVector(along.applyQuaternion(q), 0.094).addScaledVector(back.applyQuaternion(q), -0.034);
  const down = CHIN.clone().negate().normalize();
  const turn_ = turn(down, X, V(0, -1, 0), V(-0.14, 0, -1));
  return { at: grip.sub(CHIN.clone().applyQuaternion(turn_)), turn: turn_ };
}

/** stands at ease with the helmet in the left hand; returns where it is */
export function standHolding(r: Rig, t: number, wave: number): Held {
  stand(r, t, wave, -1);
  put(r, 1, holding(0.02 * Math.sin(t * 1.1)));
  return inHand(r);
}

/**
 * Walks with the helmet and puts it on: `k` = 0 it is in the left hand, from there both hands lift it over
 * the head and pull it down, 1 = it is on and the arms swing again.
 */
export function walkHolding(r: Rig, phase: number, k: number): Held {
  walk(r, phase);
  if (k >= 1) return onHead(r);
  const cos = Math.cos(phase);
  const swing = -0.16 * cos;
  put(r, 1, holding(swing));
  const low = inHand(r);
  if (k <= 0) return low;
  // the way of the helmet: up in front of the body, over the head, down onto it
  const on = onHead(r);
  const way = new THREE.CatmullRomCurve3([low.at, V(0.2, 1.16, 0.37), V(0.02, 1.62, 0.43), on.at.clone().add(V(0, 0.27, 0.08)), on.at]);
  const turns = [low.turn, about(Y, 0.5).multiply(about(X, 0.35)), about(X, -0.15), about(X, -0.34), on.turn];
  const u = ease(0, 0.9, k) * 4;
  const i = Math.min(3, Math.floor(u));
  const held = { at: way.getPoint(u / 4), turn: turns[i].clone().slerp(turns[i + 1], u - i) };
  // the head bows a little into it
  r.rotate('head', 0.16 * Math.sin(Math.PI * ease(0.55, 1, k)));
  for (const s of SIDES) {
    const free = s > 0 ? holding(swing) : hanging(s, -0.07 + 0.4 * -s * cos, 0.34);
    put(r, s, free);
    const from = r.now(`hand${S(s)}`);
    // the palms on its sides
    const along = V(-s * 0.1, 0.35, 0.94).normalize().applyQuaternion(held.turn);
    const back = V(s, 0.1, 0.1).applyQuaternion(held.turn);
    const to = V(s * 0.152, -0.055, 0.0).applyQuaternion(held.turn).add(held.at).addScaledVector(along, -0.085);
    const w = ease(0, s > 0 ? 0.3 : 0.26, k) * (1 - ease(0.86, 1, k));
    r.reach('arm', s, from.lerp(to, w), V(s * 0.8, -1, -0.15));
    point(r, s, between(free.along, along, w), between(free.back, back, w));
    r.fingers(s, free.curl.map((x, j) => lerp(x, [0.22, 0.3, 0.2][j], w)) as Arm['curl'], { spread: lerp(free.spread, 0.02, w), thumb: [0.2, 0.15, 0.15], each: 0.05 });
  }
  return held;
}

/** where a seated figure is in the space of the car's body */
export interface Seated {
  at: THREE.Vector3;
  scale: number;
}

/**
 * Sits in a car as its seat asks for. `head` is where the middle of the helmet has to be: the roof, the
 * headrest and the camera in the cockpit go by it, so the figure is moved and sized to have it there.
 */
export function sit(r: Rig, p: SeatPose, head: THREE.Vector3): Seated {
  r.reset();
  // the back follows the seat, bent a little forwards from the waist up; the head is held almost upright
  const total = { hips: -p.lean - 0.1, spine: -p.lean * 0.95 - 0.02, chest: -p.lean * 0.86 + 0.05, neck: -p.lean * 0.5 + 0.02, head: -p.lean * 0.1 - 0.01 };
  let up = 0;
  for (const [bone, x] of Object.entries(total)) {
    r.rotate(bone, x - up);
    up = x;
  }
  const helmet = r.now('head').add(V(...HELMET.at).sub(r.at('head')).applyQuaternion(r.turned('head')));
  const tall = helmet.y - r.now('hips').y;
  const scale = THREE.MathUtils.clamp((head.y - p.at.y) / tall, p.scale * 1.0, p.scale * 1.13);
  const at = head.clone().addScaledVector(helmet, -scale);
  /** a place in the car as the figure sees it */
  const here = (v: THREE.Vector3) => v.clone().sub(at).divideScalar(scale);

  // ---- hands at a quarter to three: the fingers round the rim, the thumbs along it
  const tilt = about(X, p.tilt);
  for (const s of SIDES) {
    // arms held out in front take the shoulders along
    r.rotate(`clav${S(s)}`, 0, s * (p.narrow ? -0.34 : -0.2), s * (p.narrow ? -0.04 : -0.02));
    const along = V(-s * 0.34, 0.06, 1).normalize().applyQuaternion(tilt);
    const back = V(s, 0.04, 0.3).normalize().applyQuaternion(tilt);
    const rim = here(V(s * p.grip, 0.012, 0).applyQuaternion(tilt).add(p.wheel));
    const wrist = rim.addScaledVector(along, -0.081).addScaledVector(back, 0.014);
    r.reach('arm', s, wrist, V(s * (p.narrow ? 0.18 : 0.62), -1, -0.1));
    point(r, s, along, back);
    r.fingers(s, [1.02, 1.32, 0.86], { spread: -0.085, thumb: [0.42, 0.5, 0.55] });
  }

  // ---- feet on the pedals
  const pitch = -0.87;
  r.shorten(0.95, 0.87);
  const toe = about(X, pitch);
  // the ankle above the heel that stands on the floor
  const heel = V(0, -0.088, -0.055).applyQuaternion(toe).y;
  for (const s of SIDES) {
    const foot = here(V(p.feet.x + s * p.scale * (p.narrow ? 0.07 : 0.09), p.feet.y - p.scale * 0.137, p.feet.z));
    foot.y -= heel;
    r.reach('leg', s, foot, V(s * (p.narrow ? 0.05 : 0.26), 1, 0));
    r.hold(`foot${S(s)}`, about(Y, s * 0.06).multiply(toe));
  }
  return { at, scale };
}
