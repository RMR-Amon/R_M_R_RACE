/**
 * The driver's skeleton and its poses. Every bone lies along the axes of the figure when it stands as it
 * was modelled, so the turn of a bone says how far it has moved away from there.
 */
import * as THREE from 'three';
import type { FigureData, FigureMesh } from './data';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const X = V(1, 0, 0);
const Y = V(0, 1, 0);
const Z = V(0, 0, 1);

/** the turn that takes the directions a0, b0 (b0 is only roughly kept) to a1, b1 */
export function turn(a0: THREE.Vector3, b0: THREE.Vector3, a1: THREE.Vector3, b1: THREE.Vector3) {
  const frame = (a: THREE.Vector3, b: THREE.Vector3) => {
    const x = a.clone().normalize();
    const y = b.clone().addScaledVector(x, -b.dot(x)).normalize();
    return new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y));
  };
  return new THREE.Quaternion().setFromRotationMatrix(frame(a1, b1).multiply(frame(a0, b0).transpose()));
}

/** the part of a turn that goes round `axis` */
function twist(q: THREE.Quaternion, axis: THREE.Vector3) {
  const d = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  const t = new THREE.Quaternion(axis.x * d, axis.y * d, axis.z * d, q.w);
  return t.lengthSq() < 1e-9 ? t.identity() : t.normalize();
}

export type Side = 1 | -1;

interface Limb {
  a: string;
  /** the second half of the upper part, which follows its turns round itself completely */
  aB: string | null;
  b: string;
  end: string;
  /** directions of both parts and of the hinge between them, as modelled */
  da: THREE.Vector3;
  db: THREE.Vector3;
  hinge: THREE.Vector3;
  la: number;
  lb: number;
  /** both parts made shorter (see `shorten`) */
  ka: number;
  kb: number;
}

export class Rig {
  readonly bones: THREE.Bone[] = [];
  readonly root: THREE.Bone;
  private readonly rest: THREE.Vector3[];
  private readonly arms: Record<Side, Limb>;
  private readonly legs: Record<Side, Limb>;
  private readonly no: Record<string, number>;

  constructor(readonly data: FigureData) {
    this.rest = data.bones.map((b) => V(...b.at));
    this.no = data.bone;
    data.bones.forEach((b, i) => {
      const bone = new THREE.Bone();
      bone.name = b.name;
      this.bones.push(bone);
      if (b.parent >= 0) this.bones[b.parent].add(bone);
      bone.position.copy(this.rest[i]);
      if (b.parent >= 0) bone.position.sub(this.rest[b.parent]);
    });
    this.root = this.bones[0];
    const limb = (a: string, aB: string | null, b: string, end: string, hinge?: THREE.Vector3): Limb => {
      const [pa, pb, pe] = [a, b, end].map((n) => this.at(n));
      const da = pb.clone().sub(pa).normalize();
      const db = pe.clone().sub(pb).normalize();
      const h = hinge ? hinge.clone() : da.clone().cross(db);
      return { a, aB, b, end, da, db, hinge: h.addScaledVector(da, -h.dot(da)).normalize(), la: pa.distanceTo(pb), lb: pb.distanceTo(pe), ka: 1, kb: 1 };
    };
    this.arms = { 1: limb('armL', 'armBL', 'foreL', 'handL'), [-1]: limb('armR', 'armBR', 'foreR', 'handR') } as Record<Side, Limb>;
    this.legs = { 1: limb('thighL', null, 'shinL', 'footL', X), [-1]: limb('thighR', null, 'shinR', 'footR', X) } as Record<Side, Limb>;
  }

  bone(name: string) {
    return this.bones[this.no[name]];
  }
  /** where a bone starts, as modelled */
  at(name: string) {
    return this.rest[this.no[name]].clone();
  }
  /** lengths of the upper and the lower part of an arm or a leg */
  reachOf(what: 'arm' | 'leg'): [number, number] {
    const l = (what === 'arm' ? this.arms : this.legs)[1];
    return [l.la, l.lb];
  }

  /** back to how it was modelled */
  reset() {
    this.bones.forEach((b, i) => {
      b.quaternion.identity();
      b.scale.setScalar(1);
      b.position.copy(this.rest[i]);
      const p = this.data.bones[i].parent;
      if (p >= 0) b.position.sub(this.rest[p]);
    });
    for (const l of [this.arms[1], this.arms[-1], this.legs[1], this.legs[-1]]) l.ka = l.kb = 1;
  }

  /**
   * Makes the legs shorter: so many times the length of the upper and the lower part. Only a baked pose shows
   * it (there the skin goes along).
   */
  shorten(ka: number, kb: number) {
    for (const s of [1, -1] as const) {
      const l = this.legs[s];
      this.bone(l.b).position.multiplyScalar(ka / l.ka);
      this.bone(l.end).position.multiplyScalar(kb / l.kb);
      l.ka = ka;
      l.kb = kb;
    }
  }

  /** turn of a bone as a whole, all the ones above it included */
  private whole(name: string) {
    const q = new THREE.Quaternion();
    for (let i = this.no[name]; i >= 0; i = this.data.bones[i].parent) q.premultiply(this.bones[i].quaternion);
    return q;
  }
  /** where a bone starts now, in the figure's space */
  now(name: string) {
    const p = V();
    let i = this.no[name];
    for (; i >= 0; i = this.data.bones[i].parent) p.applyQuaternion(this.bones[i].quaternion).add(this.bones[i].position);
    // (the loop turns a point by its own bone first: nothing to turn at its start)
    return p;
  }
  /** gives a bone this turn as a whole, whatever the ones above it do */
  private aim(name: string, q: THREE.Quaternion) {
    const p = this.data.bones[this.no[name]].parent;
    const up = p >= 0 ? this.whole(this.data.bones[p].name) : new THREE.Quaternion();
    this.bone(name).quaternion.copy(up.invert().multiply(q));
  }

  private bend(l: Limb, u: THREE.Vector3, v: THREE.Vector3, hinge: THREE.Vector3) {
    const qa = turn(l.da, l.hinge, u, hinge);
    const qb = turn(l.db, l.hinge, v, hinge);
    if (l.aB) {
      // the shoulder follows the arm's turn round itself only half
      const up = this.whole(this.data.bones[this.data.bones[this.no[l.a]].parent].name);
      const own = up.clone().invert().multiply(qa);
      const t = twist(own, l.da);
      const half = new THREE.Quaternion().slerp(t, 0.5);
      this.bone(l.a).quaternion.copy(own.clone().multiply(t.clone().invert()).multiply(half));
      this.bone(l.aB).quaternion.copy(half.invert().multiply(t));
    } else this.aim(l.a, qa);
    this.aim(l.b, qb);
  }

  /** the end of an arm (the wrist) or a leg (the ankle) goes to `to`, its joint points towards `pole` */
  reach(what: 'arm' | 'leg', side: Side, to: THREE.Vector3, pole: THREE.Vector3) {
    const l = (what === 'arm' ? this.arms : this.legs)[side];
    const from = this.now(l.a);
    const u = to.clone().sub(from);
    const [la, lb] = [l.la * l.ka, l.lb * l.kb];
    const d = Math.min(u.length(), (la + lb) * 0.9995);
    u.normalize();
    const k = (la ** 2 - lb ** 2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, la ** 2 - k * k));
    const out = pole.clone().addScaledVector(u, -pole.dot(u)).normalize();
    const first = u.clone().multiplyScalar(k).addScaledVector(out, h);
    const second = u.clone().multiplyScalar(d).sub(first).normalize();
    // the hinge: across the plane of the bend, the way it points when the joint bends as it can
    const hinge = out.clone().cross(u);
    if (what === 'arm') hinge.negate();
    this.bend(l, first.normalize(), second, hinge.normalize());
  }

  /** an arm by its directions: upper part, lower part */
  arm(side: Side, upper: THREE.Vector3, fore: THREE.Vector3) {
    const u = upper.clone().normalize();
    const f = fore.clone().normalize();
    this.bend(this.arms[side], u, f, u.clone().cross(f).normalize());
  }

  /** turns the hand as a whole; half of what goes round the arm is taken by the lower arm */
  hand(side: Side, q: THREE.Quaternion) {
    const s = side > 0 ? 'L' : 'R';
    this.bone(`foreB${s}`).quaternion.identity();
    const up = this.whole(`fore${s}`);
    const own = up.clone().invert().multiply(q);
    const half = new THREE.Quaternion().slerp(twist(own, this.arms[side].db), 0.55);
    this.bone(`foreB${s}`).quaternion.copy(half);
    this.bone(`hand${s}`).quaternion.copy(half.clone().invert().multiply(own));
  }

  /** turns a bone out of where it is, round the figure's axes (radians) */
  rotate(name: string, x: number, y = 0, z = 0) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
    this.bone(name).quaternion.premultiply(q);
  }
  /** gives a bone the turn `q` as a whole */
  hold(name: string, q: THREE.Quaternion) {
    this.aim(name, q);
  }
  /** the turn of a bone, all the ones above it included */
  turned(name: string) {
    return this.whole(name);
  }

  // ------------------------------------------------------------------------------------ hands
  /** directions of a hand as modelled: along it to the fingers, out of its back, across it towards the thumb */
  palm(side: Side) {
    const s = side > 0 ? 'L' : 'R';
    const wrist = this.at(`hand${s}`);
    const along = this.at(`f31${s}`).add(this.at(`f41${s}`)).multiplyScalar(0.5).sub(wrist).normalize();
    const thumb = this.at(`f21${s}`).sub(this.at(`f51${s}`));
    thumb.addScaledVector(along, -thumb.dot(along)).normalize();
    const back = thumb.clone().cross(along).multiplyScalar(side);
    return { along, thumb, back };
  }

  /**
   * Bends the fingers: how far each joint closes (radians), from the knuckle to the tip; `spread` opens
   * them like a fan, `thumb` folds the thumb across the palm and bends its two joints.
   */
  fingers(side: Side, curl: [number, number, number], o: { spread?: number; thumb?: [number, number, number]; each?: number } = {}) {
    const s = side > 0 ? 'L' : 'R';
    const { along, thumb, back } = this.palm(side);
    // closing a finger turns it round the line across the hand
    const axis = thumb.clone().multiplyScalar(side);
    const q = new THREE.Quaternion();
    for (let f = 2; f <= 5; f++) {
      const more = 1 + (o.each ?? 0) * (f - 2);
      for (let k = 1; k <= 3; k++) {
        const b = this.bone(`f${f}${k}${s}`);
        b.quaternion.setFromAxisAngle(axis, curl[k - 1] * more);
        if (k === 1 && o.spread) b.quaternion.premultiply(q.setFromAxisAngle(back, side * o.spread * (3.4 - f)));
      }
    }
    const [fold, t2, t3] = o.thumb ?? [0.1, 0.1, 0.1];
    // the thumb closes round an axis between the hand's length and its back
    const t = along.clone().multiplyScalar(-side).addScaledVector(back, side * 0.55).normalize();
    this.bone(`f11${s}`).quaternion.setFromAxisAngle(t, fold);
    const tip = back.clone().multiplyScalar(side).addScaledVector(along, -side * 0.35).normalize();
    this.bone(`f12${s}`).quaternion.setFromAxisAngle(tip, t2);
    this.bone(`f13${s}`).quaternion.setFromAxisAngle(tip, t3);
  }

  // ------------------------------------------------------------------------------------ skin
  skeleton() {
    return new THREE.Skeleton(
      this.bones,
      this.rest.map((p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z)),
    );
  }

  /** how every bone moves its part of the skin (3 rows of 4 per bone), in the space of the figure */
  private moves() {
    const m: THREE.Matrix4[] = [];
    const out = new Float32Array(this.bones.length * 12);
    // a shortened bone presses its skin together along itself
    const press = new Map<number, THREE.Matrix4>();
    for (const l of [this.legs[1], this.legs[-1]])
      for (const [name, d, k] of [[l.a, l.da, l.ka], [l.b, l.db, l.kb]] as const)
        if (k !== 1) {
          const [x, y, z] = d.toArray();
          const q = k - 1;
          press.set(this.no[name], new THREE.Matrix4().set(1 + q * x * x, q * x * y, q * x * z, 0, q * x * y, 1 + q * y * y, q * y * z, 0, q * x * z, q * y * z, 1 + q * z * z, 0, 0, 0, 0, 1));
        }
    this.bones.forEach((b, i) => {
      const p = this.data.bones[i].parent;
      m[i] = new THREE.Matrix4().compose(b.position, b.quaternion, b.scale);
      if (p >= 0) m[i].premultiply(m[p]);
      const a = m[i].clone();
      if (press.has(i)) a.multiply(press.get(i)!);
      const e = a.multiply(new THREE.Matrix4().makeTranslation(-this.rest[i].x, -this.rest[i].y, -this.rest[i].z)).elements;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) out[i * 12 + r * 4 + c] = e[c * 4 + r];
    });
    return out;
  }

  /** the vertices `use` of a mesh as they are in the present pose */
  bake(mesh: FigureMesh, use: ArrayLike<number>, p: Float32Array, n: Float32Array, at = 0) {
    const m = this.moves();
    const a = new Float32Array(12);
    for (let j = 0; j < use.length; j++) {
      const i = use[j];
      a.fill(0);
      for (let k = 0; k < 4; k++) {
        const w = mesh.weights![i * 4 + k] / 255;
        if (!w) continue;
        const b = mesh.bones![i * 4 + k] * 12;
        for (let e = 0; e < 12; e++) a[e] += w * m[b + e];
      }
      const x = mesh.p[i * 3];
      const y = mesh.p[i * 3 + 1];
      const z = mesh.p[i * 3 + 2];
      const u = mesh.normal[i * 3];
      const v = mesh.normal[i * 3 + 1];
      const w = mesh.normal[i * 3 + 2];
      const o = (at + j) * 3;
      let l = 0;
      for (let r = 0; r < 3; r++) {
        p[o + r] = a[r * 4] * x + a[r * 4 + 1] * y + a[r * 4 + 2] * z + a[r * 4 + 3];
        n[o + r] = a[r * 4] * u + a[r * 4 + 1] * v + a[r * 4 + 2] * w;
        l += n[o + r] ** 2;
      }
      l = Math.sqrt(l) || 1;
      for (let r = 0; r < 3; r++) n[o + r] /= l;
    }
  }
}

export { X, Y, Z, V };
