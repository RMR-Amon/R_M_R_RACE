/** Collects pieces of surface into one geometry with everything the materials of the figure ask for */
import * as THREE from 'three';
import { atOnce, type Steps } from '../world/steps';

export type P3 = [number, number, number];
/** `info` of a vertex that brings its own colour (cloth.ts): this number, how open the place is, roughness, metalness */
export const PLAIN = 5;

const minus = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: P3): P3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

export class Soup {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly info: number[] = [];
  private readonly plain: number[] = [];
  private readonly idx: number[] = [];
  private what: [number, number, number, number] = [0, 255, 0, 0];
  private color: P3 = [1, 1, 1];

  /** what follows is made of this */
  as(kind: number) {
    this.what = [kind, 255, 0, 0];
    return this;
  }
  /** … or has this colour, roughness, metalness */
  paint(color: string, rough: number, metal = 0) {
    const c = new THREE.Color(color);
    this.color = [c.r, c.g, c.b];
    this.what = [PLAIN, 255, Math.round(rough * 255), Math.round(metal * 255)];
    return this;
  }

  point(p: P3, n: P3, shade = 1) {
    this.p.push(...p);
    this.n.push(...n);
    this.info.push(this.what[0], this.what[1], this.what[2], this.what[3]);
    this.plain.push(this.color[0] * shade, this.color[1] * shade, this.color[2] * shade);
    return this.p.length / 3 - 1;
  }
  triangle(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  /** a piece of surface: `at` gives place and normal for u, v in 0..1 (seen from outside u runs to the right, v up) */
  grid(nu: number, nv: number, at: (u: number, v: number) => [P3, P3]) {
    atOnce(this.gridSteps(nu, nv, at));
  }
  /** the same a row at a time: whoever builds something slow lets the page draw in between */
  *gridSteps(nu: number, nv: number, at: (u: number, v: number) => [P3, P3]): Steps {
    const o = this.p.length / 3;
    for (let i = 0; i <= nv; i++) {
      for (let j = 0; j <= nu; j++) this.point(...at(j / nu, i / nv));
      yield;
    }
    for (let i = 0; i < nv; i++)
      for (let j = 0; j < nu; j++) {
        const a = o + i * (nu + 1) + j;
        this.idx.push(a, a + 1, a + nu + 1, a + 1, a + nu + 2, a + nu + 1);
      }
  }
  /** the same from places alone, flat or bent: normals from the neighbours */
  sheet(nu: number, nv: number, at: (u: number, v: number) => P3) {
    atOnce(this.sheetSteps(nu, nv, at));
  }
  *sheetSteps(nu: number, nv: number, at: (u: number, v: number) => P3): Steps {
    const d = 1e-3;
    yield* this.gridSteps(nu, nv, (u, v) => {
      const s = minus(at(Math.min(1, u + d), v), at(Math.max(0, u - d), v));
      const t = minus(at(u, Math.min(1, v + d)), at(u, Math.max(0, v - d)));
      return [at(u, v), unit(cross(s, t))];
    });
  }
  /**
   * A bent rod along `way` (t in 0..1): `half` gives its half-width across `flat` and its half-thickness,
   * `square` how square its section is (2 = round).
   */
  rod(way: (t: number) => P3, n: number, m: number, half: (t: number) => [number, number], flat: (t: number) => P3, square = 2) {
    const d = 1e-3;
    const pow = (x: number) => Math.sign(x) * Math.abs(x) ** (2 / square);
    const frame = (t: number) => {
      const z = unit(minus(way(Math.min(1, t + d)), way(Math.max(0, t - d))));
      const f = flat(t);
      const y = unit(cross(z, f));
      return { x: cross(y, z), y, z };
    };
    const at = (u: number, v: number): P3 => {
      const c = way(v);
      const { x, y } = frame(v);
      const [a, b] = half(v);
      const t = u * 2 * Math.PI;
      const [p, q] = [pow(Math.cos(t)) * a, pow(Math.sin(t)) * b];
      return [c[0] + x[0] * p + y[0] * q, c[1] + x[1] * p + y[1] * q, c[2] + x[2] * p + y[2] * q];
    };
    this.grid(m, n, (u, v) => {
      const { x, y } = frame(v);
      const [a, b] = half(v);
      const t = u * 2 * Math.PI;
      const e = 2 - 2 / square;
      const p = (Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** e) / a;
      const q = (Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** e) / b;
      return [at(u, v), unit([x[0] * p + y[0] * q, x[1] * p + y[1] * q, x[2] * p + y[2] * q])];
    });
    // both ends closed
    for (const end of [0, 1]) {
      const { z } = frame(end);
      const s = end ? 1 : -1;
      const out: P3 = [z[0] * s, z[1] * s, z[2] * s];
      const mid = this.point(way(end), out);
      const ring = Array.from({ length: m }, (_, i) => this.point(at(i / m, end), out));
      ring.forEach((a, i) => (end ? this.triangle(mid, a, ring[(i + 1) % m]) : this.triangle(mid, ring[(i + 1) % m], a)));
    }
  }
  /** a ready-made geometry, moved */
  solid(g: THREE.BufferGeometry, m: THREE.Matrix4) {
    g.applyMatrix4(m);
    const o = this.p.length / 3;
    const [p, n] = [g.attributes.position, g.attributes.normal];
    for (let i = 0; i < p.count; i++) this.point([p.getX(i), p.getY(i), p.getZ(i)], [n.getX(i), n.getY(i), n.getZ(i)]);
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(o + g.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(o + i);
    g.dispose();
  }
  /** vertices and triangles that are there already, with their own `info` */
  mesh(p: ArrayLike<number>, n: ArrayLike<number>, info: ArrayLike<number>, idx: ArrayLike<number>) {
    const o = this.p.length / 3;
    const to = new Map<number, number>();
    for (let i = 0; i < idx.length; i++) {
      const v = idx[i];
      if (!to.has(v)) {
        to.set(v, o + to.size);
        for (let k = 0; k < 3; k++) {
          this.p.push(p[v * 3 + k]);
          this.n.push(n[v * 3 + k]);
          this.plain.push(1);
        }
        for (let k = 0; k < 4; k++) this.info.push(info[v * 4 + k]);
      }
      this.idx.push(to.get(v)!);
    }
  }

  get empty() {
    return !this.idx.length;
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    const p = new THREE.Float32BufferAttribute(this.p, 3);
    g.setAttribute('position', p);
    g.setAttribute('rest', p);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('info', new THREE.Uint8BufferAttribute(this.info, 4));
    g.setAttribute('plain', new THREE.Float32BufferAttribute(this.plain, 3));
    g.setIndex(this.idx);
    return g;
  }
}
