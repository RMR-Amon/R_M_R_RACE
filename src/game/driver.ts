import * as THREE from 'three';
import { baked, partGeometry, skinned } from './figure/body';
import { clothMaterial, freeMarks } from './figure/cloth';
import { figure, loadFigure } from './figure/data';
import { CUTS, type Cut, browMaterial, faceMaterial, freePictures, hairMaterial, loadFace } from './figure/face';
import { makeCape } from './figure/cape';
import { headGear, helmetGear, lenses } from './figure/gear';
import { HELMET, helmetGeometry, helmetMaterial, prepareHelmet, visorMaterial } from './figure/helmet';
import { type Held, face, onHead, sit, stand, standHolding, walk, walkHolding } from './figure/moves';
import { Rig, V } from './figure/pose';
import type { Accessory, DriverLook } from './types';
import { inPieces } from './world/steps';

/**
 * The racing driver: stands at ease with the helmet in the hand, waves, walks, puts the helmet on, and sits
 * in the car the way a driver does, leaning back as far as the car's roof asks for, hands on the steering
 * wheel, feet on the pedals, belts done up. The figure itself is a file (figure/data.ts), its clothes,
 * face and helmet are materials (figure/*.ts), its poses are in figure/moves.ts. In the car all of it is one
 * mesh without bones: a seated driver is three draw calls (suit, helmet, visor).
 */

/** The measurements the cars build their seats to, before the figure's scale (moves.ts fits the driver into them) */
export const FIGURE = {
  /** hip joints above the soles */
  hip: 0.95,
  hipX: 0.09,
  /** where the back starts to lean (above the hips); from there along the back: shoulders, joint of the neck */
  waist: 0.05,
  shoulder: 0.46,
  neck: 0.64,
  shoulderX: 0.2,
  upperArm: 0.3,
  foreArm: 0.25,
  thigh: 0.43,
  shin: 0.39,
  /** ankle above the heel of a foot that stands on a pedal */
  heel: 0.137,
  /** middle of the helmet above the joint of the neck; its half-width, half-height and half-length */
  helmet: 0.085,
  size: [0.15, 0.155, 0.178] as const,
};

/** How a car seats its driver: in the space of the car's body, in metres */
export interface SeatPose {
  /** hips */
  at: THREE.Vector3;
  /** scale of the figure */
  scale: number;
  /** how far the back leans (radians from upright) */
  lean: number;
  /** middle of the steering wheel, how far its top leans away from the driver, the hands' distance from its middle */
  wheel: THREE.Vector3;
  tilt: number;
  grip: number;
  /** the point between the ankles */
  feet: THREE.Vector3;
  /** colour of the belts */
  belt: string;
  /** head and neck support on the shoulders (compulsory since 2003) */
  hans: boolean;
  /** a roof over the head: nothing is worn on top of the helmet */
  roof: boolean;
  /** a narrow tub (single-seaters): shoulders drawn in, elbows and knees together */
  narrow?: boolean;
}

/** point of a seated driver's back, `s` along it from the waist */
export function backPoint(p: Pick<SeatPose, 'at' | 'scale' | 'lean'>, s: number, out = new THREE.Vector3()) {
  return out.set(p.at.x, p.at.y + p.scale * (FIGURE.waist + s * Math.cos(p.lean)), p.at.z - p.scale * s * Math.sin(p.lean));
}
/** middle of a seated driver's helmet (the head is held upright) */
export function helmetPoint(p: Pick<SeatPose, 'at' | 'scale' | 'lean'>) {
  const v = backPoint(p, FIGURE.neck);
  v.y += p.scale * FIGURE.helmet;
  return v;
}

/** where the helmet is while the driver is on foot */
export type HelmetAt = 'head' | 'hand' | 'away';

export interface DriverModel {
  /** the soles are at its origin, the face looks along +z */
  root: THREE.Group;
  /** seen with the next pose */
  helmet(where: HelmetAt): void;
  /** at ease, `t` seconds in; `wave`: how far the right arm is raised to wave (0..1) */
  stand(t?: number, wave?: number): void;
  /** a full turn of `phase` is two steps (moves.ts: STRIDE); `don`: how far the helmet has been put on from the hand (0..1) */
  walk(phase: number, don?: number): void;
  /** into the seat of a car, whose body becomes the parent of `root` */
  sit(p: SeatPose): void;
  /** turns the head (radians, + = left); standing: seen with the next pose */
  look(yaw: number): void;
  /** (the pictures that all drivers share stay: see freeDrivers) */
  dispose(): void;
}

export interface DriverOptions {
  /** fewer triangles, for drivers nobody comes near to */
  low?: boolean;
  /** the seat this driver will get into: the pose is worked out now and not when it is needed */
  seat?: SeatPose;
}

/** puts a driver into a car: helmet on, belts done up, hands on the wheel */
export function seatDriver(car: { body: THREE.Object3D; seat: SeatPose }, d: DriverModel) {
  d.sit(car.seat);
  car.body.add(d.root);
}

/** the haircut that goes with a look: the player's own is always the same one, the others' differ */
function cutOf(look: DriverLook, low: boolean): Cut {
  if (look.accessories.includes('mohawk')) return 'buzz';
  if (look.accessories.includes('cap')) return 'short04';
  if (!low) return 'short01';
  let h = 7;
  for (const c of look.suit + look.suitAccent + look.helmet + look.skin) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return CUTS[h % CUTS.length];
}

/**
 * Loads what these drivers are made of: the figure, its helmet (made a little at a time) and for those
 * who show their face the pictures of it. Without it they are not there, and the cars drive all the same.
 */
export function loadDrivers(faces: DriverLook[] = [], low = false): Promise<unknown> {
  return Promise.all([loadFigure(), inPieces(prepareHelmet(low)), ...faces.map((l) => loadFace(l, cutOf(l, low)))]);
}

/**
 * The materials a race dresses `look`'s driver in, on things without shape: compiled while the race is still
 * being built (see `headStart` in engine.ts), so that the drivers find their shaders made. Those of the suit
 * take some computers over a second each. `walking`: the race opens with the drivers walking to their cars.
 * Null while the figure is not loaded.
 */
export function driverShaders(look: DriverLook, walking: boolean): { group: THREE.Group; dispose(): void } | null {
  const d = figure();
  if (!d) return null;
  const none = new THREE.BufferGeometry();
  const cloth = clothMaterial(d, look);
  const mats: THREE.Material[] = [cloth, helmetMaterial(look), visorMaterial(look)];
  const group = new THREE.Group();
  // in the seat, and what is worn on the head or on the helmet: rigid
  for (const m of mats) group.add(new THREE.Mesh(none, m));
  if (walking) {
    // on foot: on the bones
    const bare = [faceMaterial(look), browMaterial(look)];
    mats.push(...bare);
    for (const m of [cloth, ...bare]) group.add(new THREE.SkinnedMesh(none, m));
    const cut = cutOf(look, false);
    if (cut !== 'buzz') {
      const has = (a: Accessory) => look.accessories.includes(a);
      const hair = hairMaterial(look, cut, has('cap') ? 'cap' : has('crown') ? 'crown' : null);
      mats.push(hair);
      group.add(new THREE.Mesh(none, hair));
    }
  }
  return {
    group,
    dispose() {
      for (const m of mats) m.dispose();
      none.dispose();
    },
  };
}

/** the pictures of skin, hair and letters leave the graphics chip: whoever draws a driver next brings them there again */
export function freeDrivers() {
  freePictures();
  freeMarks();
}

const nobody = (): DriverModel => ({ root: new THREE.Group(), helmet() {}, stand() {}, walk() {}, sit() {}, look() {}, dispose() {} });

export function buildDriver(look: DriverLook, o: DriverOptions = {}): DriverModel {
  const d = figure();
  if (!d) return nobody();
  const low = !!o.low;
  const run = low ? 'low' : 'high';
  const has = (a: Accessory) => look.accessories.includes(a);
  const root = new THREE.Group();
  const mats: THREE.Material[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mk = <M extends THREE.Material>(m: M) => (mats.push(m), m);
  const cloth = mk(clothMaterial(d, look));
  const rig = new Rig(d);

  // ---- the helmet: its middle is its origin
  const helmet = new THREE.Group();
  const shell = mk(helmetMaterial(look));
  const hard = [new THREE.Mesh(helmetGeometry('shell', low), shell), new THREE.Mesh(helmetGeometry('visor', low), mk(visorMaterial(look)))];
  const top = helmetGear(look, low);
  let topper: THREE.Mesh | null = null;
  if (top) {
    geos.push(top);
    topper = new THREE.Mesh(top, cloth);
    topper.position.set(...HELMET.at).negate();
  }
  helmet.add(...hard, ...(topper ? [topper] : []));

  // ------------------------------------------------------------------------------------ on foot
  let onFoot: { group: THREE.Group; bare: THREE.Object3D[]; suit: THREE.SkinnedMesh; cape: ReturnType<typeof makeCape> | null } | null = null;
  const body = () => {
    if (onFoot) return onFoot;
    const group = new THREE.Group();
    group.add(rig.root);
    const sk = rig.skeleton();
    const cut = cutOf(look, low);
    const put = (name: string, mat: THREE.Material) => {
      const m = skinned(partGeometry(d, name, run), mat, rig, sk);
      group.add(m);
      return m;
    };
    const suit = put('cloth', cloth);
    if (has('scarf')) put('on-scarf', cloth);
    if (has('chain')) put('on-chain', cloth);
    const bare: THREE.Object3D[] = [put('face', mk(faceMaterial(look))), put('brows', mk(browMaterial(look)))];
    bare[1].castShadow = false;
    // what is rigid hangs on its bone, in the figure's own measure
    const on = (bone: string, m: THREE.Mesh) => {
      m.position.copy(rig.at(bone)).negate();
      rig.bone(bone).add(m);
      m.castShadow = true;
      return m;
    };
    if (cut !== 'buzz') bare.push(on('head', new THREE.Mesh(partGeometry(d, `hair-${cut}`, run), mk(hairMaterial(look, cut, has('cap') ? 'cap' : has('crown') ? 'crown' : null)))));
    const gear = headGear(d, look, low);
    if (gear) {
      geos.push(gear);
      bare.push(on('head', new THREE.Mesh(gear, cloth)));
    }
    if (has('glasses')) {
      const l = lenses();
      geos.push(l.geometry);
      mk(l.material as THREE.Material);
      bare.push(on('head', l));
      l.castShadow = false;
    }
    const cape = has('cape') ? makeCape(look.suitAccent === look.suit ? '#b91c1c' : look.suitAccent) : null;
    if (cape) {
      geos.push(cape.mesh.geometry, cape.clasps);
      mk(cape.mesh.material as THREE.Material);
      mk(cape.mesh.customDepthMaterial!);
      on('chest', cape.mesh);
      on('chest', new THREE.Mesh(cape.clasps, cloth));
      cape.mesh.frustumCulled = false;
    }
    group.traverse((m) => ((m as THREE.Mesh).receiveShadow = true));
    for (const m of helmet.children) m.castShadow = m.receiveShadow = true;
    root.add(group);
    return (onFoot = { group, bare, suit, cape });
  };

  let where: HelmetAt = 'hand';
  let facing = 0;
  /** the helmet goes where the pose has it; on the head it hides what is inside it */
  const hold = (h: Held | null, on: boolean) => {
    const b = body();
    if (seated) getUp();
    helmet.visible = !!h;
    if (h) {
      helmet.position.copy(h.at);
      helmet.quaternion.copy(h.turn);
    }
    if (helmet.parent !== b.group) b.group.add(helmet);
    for (const m of b.bare) m.visible = !on;
    // (what is worn on the head is not on the helmet too while that is in the hand)
    if (topper) topper.visible = on;
    b.suit.geometry = partGeometry(d, 'cloth', on ? `${run}+` : run);
  };

  // ------------------------------------------------------------------------------------ in the car
  let seated = false;
  let sitting: { pose: SeatPose; group: THREE.Group; neck: THREE.Group; turn: THREE.Quaternion } | null = null;
  const take = (p: SeatPose) => {
    if (sitting?.pose === p) return sitting;
    if (sitting) {
      root.remove(sitting.group);
      (sitting.group.children[0] as THREE.Mesh).geometry.dispose();
    }
    const at = sit(rig, p, helmetPoint(p));
    const geo = baked(d, rig, [['cloth', `${run}+`], [p.hans ? 'on-hans' : 'on-belts', run]]);
    geos.push(geo);
    (cloth.userData.belt as THREE.Color).set(p.belt);
    const group = new THREE.Group();
    group.position.copy(at.at);
    group.scale.setScalar(at.scale);
    const whole = new THREE.Mesh(geo, cloth);
    whole.name = 'driver';
    // the head turns round the top of the neck, the helmet with it
    const neck = new THREE.Group();
    const turn = rig.turned('head');
    neck.position.copy(rig.now('head'));
    neck.quaternion.copy(turn);
    group.add(whole, neck);
    group.visible = false;
    root.add(group);
    return (sitting = { pose: p, group, neck, turn });
  };
  const getUp = () => {
    seated = false;
    sitting!.group.visible = false;
    onFoot!.group.visible = true;
    for (const m of helmet.children) m.castShadow = true;
  };
  if (o.seat) take(o.seat);

  const wind = (t: number, back: number) => onFoot?.cape?.move(t, back);

  return {
    root,
    helmet(w) {
      where = w;
    },
    stand(t = 0, wave = 0) {
      body();
      const held = where === 'hand' ? standHolding(rig, t, wave) : stand(rig, t, wave);
      face(rig, facing);
      hold(held ?? (where === 'head' ? onHead(rig) : null), where === 'head');
      wind(t, 0);
    },
    walk(phase, don = where === 'head' ? 1 : 0) {
      body();
      if (where === 'away') {
        walk(rig, phase);
        hold(null, false);
      } else hold(walkHolding(rig, phase, don), don > 0.84);
      wind(phase / 7, 1);
    },
    sit(p) {
      const s = take(p);
      seated = true;
      if (onFoot) onFoot.group.visible = false;
      s.group.visible = true;
      helmet.visible = true;
      helmet.position.set(...HELMET.at).sub(rig.at('head'));
      helmet.quaternion.identity();
      s.neck.add(helmet);
      if (topper) topper.visible = !p.roof;
      // a seated driver is inside the car, and the shadow falls inside the car's own
      for (const m of helmet.children) m.castShadow = false;
      root.position.set(0, 0, 0);
      root.rotation.set(0, 0, 0);
      root.scale.setScalar(1);
    },
    look(yaw) {
      facing = yaw;
      if (sitting) sitting.neck.quaternion.setFromAxisAngle(UP, yaw).multiply(sitting.turn);
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      root.traverse((x) => (x as THREE.Mesh).geometry?.dispose());
    },
  };
}
const UP = V(0, 1, 0);
