/**
 * Everything that stands still (houses, walls, lamps, signs, landmarks) is written into a few large
 * meshes, one per sector of the map, all with the same material. `Brush` draws simple solids in the local
 * coordinates of an object: +z ahead, +x to its left hand side turned by `yaw` like a car's heading.
 */
import * as THREE from 'three';

/** how far above the foot of an object the light of the ground stops to matter (m, see materials.ts) */
export const OPEN_HEIGHT = 18;

const rgb = new Map<string, [number, number, number]>();
export function bytes(hex: string): [number, number, number] {
  let c = rgb.get(hex);
  if (!c) {
    const v = parseInt(hex.slice(1), 16);
    c = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    rgb.set(hex, c);
  }
  return c;
}

/** grows while it is written to */
export class Mesher {
  pos = new Float32Array(3 * 1024);
  nrm = new Int8Array(4 * 1024);
  tint = new Uint8Array(4 * 1024);
  info = new Uint8Array(4 * 1024);
  uv = new Float32Array(2 * 1024);
  idx = new Uint32Array(3 * 1024);
  nv = 0;
  ni = 0;

  roomV(n: number) {
    const need = this.nv + n;
    const have = this.pos.length / 3;
    if (need <= have) return;
    const size = Math.max(need, have * 2);
    const grow = <T extends Float32Array | Int8Array | Uint8Array>(a: T, k: number): T => {
      const b = new (a.constructor as new (n: number) => T)(size * k);
      b.set(a as never);
      return b;
    };
    this.pos = grow(this.pos, 3);
    this.nrm = grow(this.nrm, 4);
    this.tint = grow(this.tint, 4);
    this.info = grow(this.info, 4);
    this.uv = grow(this.uv, 2);
  }

  roomI(n: number) {
    if (this.ni + n <= this.idx.length) return;
    const b = new Uint32Array(Math.max(this.ni + n, this.idx.length * 2));
    b.set(this.idx);
    this.idx = b;
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.slice(0, this.nv * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm.slice(0, this.nv * 4), 4, true));
    g.setAttribute('tint', new THREE.BufferAttribute(this.tint.slice(0, this.nv * 4), 4, true));
    g.setAttribute('info', new THREE.BufferAttribute(this.info.slice(0, this.nv * 4), 4, false));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.slice(0, this.nv * 2), 2));
    g.setIndex(new THREE.BufferAttribute(this.nv < 65536 ? new Uint16Array(this.idx.subarray(0, this.ni)) : this.idx.slice(0, this.ni), 1));
    g.computeBoundingSphere();
    return g;
  }
}

export type P3 = [number, number, number];
export type P2 = [number, number];

export class Brush {
  m: Mesher = new Mesher();
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private s = 0;
  private c = 1;
  /** tilt of the local frame around its x axis, then around z (leaning things, arms of cranes) */
  private tr = 0;
  private tg = 0;
  private tb = 0;
  private glow = 0;
  private layer = 0;
  private id = 0;
  private gloss = 0;
  /** the ground the object stands on */
  private foot = 0;

  to(m: Mesher, x: number, y: number, z: number, yaw: number) {
    this.m = m;
    this.move(x, y, z, yaw);
    this.foot = y;
    this.layer = this.glow = this.gloss = 0;
    return this;
  }

  /** moves the local frame without changing the ground it stands on */
  move(x: number, y: number, z: number, yaw: number) {
    this.ox = x;
    this.oy = y;
    this.oz = z;
    this.s = Math.sin(yaw);
    this.c = Math.cos(yaw);
    return this;
  }

  ground(y: number) {
    this.foot = y;
    return this;
  }

  /** a local point in the world */
  world(x: number, y: number, z: number): P3 {
    return [this.ox + x * this.c + z * this.s, this.oy + y, this.oz - x * this.s + z * this.c];
  }

  /** colour, surface (see walls.ts) and own light (0 … 1) of everything that follows */
  paint(hex: string, layer = 0, glow = 0, gloss = 0) {
    [this.tr, this.tg, this.tb] = bytes(hex);
    this.layer = layer;
    this.glow = Math.max(0, Math.min(255, Math.round(glow * 255)));
    this.gloss = Math.round(gloss * 255);
    return this;
  }

  /** which windows are lit, small differences between equal houses */
  seed(id: number) {
    this.id = id & 255;
    return this;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, v = 0) {
    const m = this.m;
    const i = m.nv++;
    const { s, c } = this;
    const wy = this.oy + y;
    m.pos[i * 3] = this.ox + x * c + z * s;
    m.pos[i * 3 + 1] = wy;
    m.pos[i * 3 + 2] = this.oz - x * s + z * c;
    m.nrm[i * 4] = Math.round((nx * c + nz * s) * 127);
    m.nrm[i * 4 + 1] = Math.round(ny * 127);
    m.nrm[i * 4 + 2] = Math.round((-nx * s + nz * c) * 127);
    m.tint[i * 4] = this.tr;
    m.tint[i * 4 + 1] = this.tg;
    m.tint[i * 4 + 2] = this.tb;
    m.tint[i * 4 + 3] = this.glow;
    m.info[i * 4] = this.layer;
    m.info[i * 4 + 1] = this.id;
    m.info[i * 4 + 2] = this.gloss;
    m.info[i * 4 + 3] = Math.max(0, Math.min(255, ((wy - this.foot) / OPEN_HEIGHT) * 255));
    m.uv[i * 2] = u;
    m.uv[i * 2 + 1] = v;
    return i;
  }

  tri(a: number, b: number, c: number) {
    const m = this.m;
    m.roomI(3);
    m.idx[m.ni++] = a;
    m.idx[m.ni++] = b;
    m.idx[m.ni++] = c;
  }

  /** four corners, counter-clockwise seen from the front; the texture runs from a (u0, v0) to c (u1, v1) */
  quad(a: P3, b: P3, c: P3, d: P3, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = d[0] - a[0] || c[0] - b[0];
    const vy = d[1] - a[1] || c[1] - b[1];
    const vz = d[2] - a[2] || c[2] - b[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    this.m.roomV(4);
    const i = this.vert(...a, nx, ny, nz, u0, v0);
    this.vert(...b, nx, ny, nz, u1, v0);
    this.vert(...c, nx, ny, nz, u1, v1);
    this.vert(...d, nx, ny, nz, u0, v1);
    this.tri(i, i + 1, i + 2);
    this.tri(i, i + 2, i + 3);
    return this;
  }

  tri3(a: P3, b: P3, c: P3) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    this.m.roomV(3);
    const i = this.vert(...a, nx, ny, nz, 0, 0);
    this.vert(...b, nx, ny, nz, 1, 0);
    this.vert(...c, nx, ny, nz, 0.5, 1);
    this.tri(i, i + 1, i + 2);
    return this;
  }

  /**
   * A box standing on `y` with its middle at (x, z). `cols` / `rows`: how often the surface repeats around
   * each metre (facades: windows per side and floors, given as counts for the long side).
   */
  box(x: number, y: number, z: number, w: number, h: number, d: number, o: { uv?: number; rows?: number; cols?: number; top?: boolean; bottom?: boolean; sides?: boolean; du?: number; dv?: number } = {}) {
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, y1 = y + h;
    // texture units per metre, or a number of windows
    const k = o.uv ?? 0;
    const cw = o.cols ? Math.max(1, Math.round(o.cols * (w / Math.max(w, d)))) : w * k;
    const cd = o.cols ? Math.max(1, Math.round(o.cols * (d / Math.max(w, d)))) : d * k;
    const r = o.rows ?? h * k;
    const du = o.du ?? 0;
    const dv = o.dv ?? 0;
    if (o.sides !== false) {
      this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], du, dv, du + cw, dv + r);
      this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], du + cw, dv, du + cw + cd, dv + r);
      this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], du + cw + cd, dv, du + cw * 2 + cd, dv + r);
      this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], du + cw * 2 + cd, dv, du + (cw + cd) * 2, dv + r);
    }
    if (o.top !== false) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 0, 0, w * k, d * k);
    if (o.bottom) this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], 0, 0, w * k, d * k);
    return this;
  }

  /** a column between two heights, r0 at the bottom and r1 at the top; `cols`/`rows` as for box */
  cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, seg = 8, o: { top?: boolean; bottom?: boolean; cols?: number; rows?: number; turn?: number } = {}) {
    this.m.roomV(seg * 2 + 2);
    const base = this.m.nv;
    const slope = (r0 - r1) / (h || 1);
    const nl = Math.hypot(1, slope);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2 + (o.turn ?? 0);
      const sn = Math.sin(a), cs = Math.cos(a);
      const u = (i / seg) * (o.cols ?? 1);
      this.vert(x + sn * r0, y, z + cs * r0, sn / nl, slope / nl, cs / nl, u, 0);
      this.vert(x + sn * r1, y + h, z + cs * r1, sn / nl, slope / nl, cs / nl, u, o.rows ?? 1);
    }
    for (let i = 0; i < seg; i++) {
      const a = base + i * 2;
      this.tri(a, a + 2, a + 1);
      this.tri(a + 1, a + 2, a + 3);
    }
    if (o.top !== false && r1 > 0.001) this.disc(x, y + h, z, r1, seg, true, o.turn);
    if (o.bottom) this.disc(x, y, z, r0, seg, false, o.turn);
    return this;
  }

  disc(x: number, y: number, z: number, r: number, seg: number, up = true, turn = 0) {
    this.m.roomV(seg + 1);
    const n = up ? 1 : -1;
    const c = this.vert(x, y, z, 0, n, 0, 0.5, 0.5);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2 + turn;
      this.vert(x + Math.sin(a) * r, y, z + Math.cos(a) * r, 0, n, 0, 0.5 + Math.sin(a) * 0.5, 0.5 + Math.cos(a) * 0.5);
    }
    for (let i = 0; i < seg; i++) {
      const a = c + 1 + i;
      const b = c + 1 + ((i + 1) % seg);
      if (up) this.tri(c, a, b);
      else this.tri(c, b, a);
    }
    return this;
  }

  /** a body of revolution: profile points [radius, height] from bottom to top */
  lathe(x: number, y: number, z: number, profile: P2[], seg = 16, o: { cols?: number; flat?: boolean; turn?: number; rows?: number } = {}) {
    const n = profile.length;
    if (o.flat) {
      for (let k = 0; k + 1 < n; k++) this.cyl(x, y + profile[k][1], z, profile[k][0], profile[k + 1][0], profile[k + 1][1] - profile[k][1], seg, { top: false, cols: o.cols, rows: o.rows ?? 1, turn: o.turn });
      return this;
    }
    this.m.roomV((seg + 1) * n);
    const base = this.m.nv;
    for (let k = 0; k < n; k++) {
      const p = profile[Math.max(0, k - 1)];
      const q = profile[Math.min(n - 1, k + 1)];
      let nr = q[1] - p[1];
      let ny = p[0] - q[0];
      const l = Math.hypot(nr, ny) || 1;
      nr /= l;
      ny /= l;
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2 + (o.turn ?? 0);
        const sn = Math.sin(a), cs = Math.cos(a);
        this.vert(x + sn * profile[k][0], y + profile[k][1], z + cs * profile[k][0], sn * nr, ny, cs * nr, (i / seg) * (o.cols ?? 1), (k / (n - 1)) * (o.rows ?? 1));
      }
    }
    const w = seg + 1;
    for (let k = 0; k + 1 < n; k++)
      for (let i = 0; i < seg; i++) {
        const a = base + k * w + i;
        this.tri(a, a + 1, a + w);
        this.tri(a + 1, a + w + 1, a + w);
      }
    return this;
  }

  /** a (squashed) ball; `rough` moves its points by up to this share of the radius */
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, seg = 8, rings = 5, rough?: (i: number) => number) {
    this.m.roomV((seg + 1) * (rings + 1));
    const base = this.m.nv;
    for (let k = 0; k <= rings; k++) {
      const t = (k / rings) * Math.PI - Math.PI / 2;
      for (let i = 0; i <= seg; i++) {
        const a = ((i % seg) / seg) * Math.PI * 2;
        const ct = Math.cos(t);
        const nx = Math.sin(a) * ct, ny = Math.sin(t), nz = Math.cos(a) * ct;
        const g = rough ? 1 + rough(k === 0 || k === rings ? k * 97 : k * 31 + (i % seg)) : 1;
        this.vert(x + nx * rx * g, y + ny * ry * g, z + nz * rz * g, nx, ny, nz, i / seg, k / rings);
      }
    }
    const w = seg + 1;
    for (let k = 0; k < rings; k++)
      for (let i = 0; i < seg; i++) {
        const a = base + k * w + i;
        if (k > 0) this.tri(a, a + 1, a + w);
        if (k < rings - 1) this.tri(a + 1, a + w + 1, a + w);
      }
    return this;
  }

  /** a gable roof over a w × d rectangle standing on y; the ridge runs along z */
  gable(x: number, y: number, z: number, w: number, h: number, d: number, over = 0.4, uv = 0.5) {
    const x0 = x - w / 2 - over, x1 = x + w / 2 + over, z0 = z - d / 2 - over, z1 = z + d / 2 + over;
    const len = Math.hypot(w / 2 + over, h) * uv;
    const low = y - (over * h) / (w / 2);
    this.quad([x0, low, z0], [x0, low, z1], [x, y + h, z1], [x, y + h, z0], 0, 0, (z1 - z0) * uv, len);
    this.quad([x1, low, z1], [x1, low, z0], [x, y + h, z0], [x, y + h, z1], 0, 0, (z1 - z0) * uv, len);
    return this;
  }

  /** the two triangles under a gable roof */
  gableEnds(x: number, y: number, z: number, w: number, h: number, d: number) {
    this.tri3([x - w / 2, y, z + d / 2], [x + w / 2, y, z + d / 2], [x, y + h, z + d / 2]);
    this.tri3([x + w / 2, y, z - d / 2], [x - w / 2, y, z - d / 2], [x, y + h, z - d / 2]);
    return this;
  }

  /** a roof with four slopes; `ridge`: its length along z (0: a pyramid) */
  hip(x: number, y: number, z: number, w: number, h: number, d: number, ridge: number, over = 0.4, uv = 0.5) {
    const x0 = x - w / 2 - over, x1 = x + w / 2 + over, z0 = z - d / 2 - over, z1 = z + d / 2 + over;
    const r0 = z - ridge / 2, r1 = z + ridge / 2;
    const a: P3 = [x0, y, z0], b: P3 = [x1, y, z0], c: P3 = [x1, y, z1], e: P3 = [x0, y, z1];
    const p: P3 = [x, y + h, r0], q: P3 = [x, y + h, r1];
    const lw = (z1 - z0) * uv, ls = Math.hypot(w / 2, h) * uv;
    this.quad(a, e, q, p, 0, 0, lw, ls);
    this.quad(c, b, p, q, 0, 0, lw, ls);
    this.tri3(e, c, q);
    this.tri3(b, a, p);
    return this;
  }

  /** a beam between two points */
  beam(a: P3, b: P3, w: number, h = w, uv = 0) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const f: P3 = [dx / len, dy / len, dz / len];
    // sideways (level), then up
    let sx = f[2], sz = -f[0];
    let l = Math.hypot(sx, sz);
    if (l < 1e-3) {
      sx = 1;
      sz = 0;
      l = 1;
    }
    sx /= l;
    sz /= l;
    const ux = -sz * f[1], uy = sz * f[0] - sx * f[2], uz = sx * f[1];
    const up = uy < 0 ? -1 : 1;
    const at = (p: P3, i: number, j: number): P3 => [p[0] + sx * i * (w / 2) + ux * up * j * (h / 2), p[1] + uy * up * j * (h / 2), p[2] + sz * i * (w / 2) + uz * up * j * (h / 2)];
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const [i0, j0] = ring[k];
      const [i1, j1] = ring[(k + 1) % 4];
      const p = at(a, i0, j0), q = at(a, i1, j1), r = at(b, i1, j1), s = at(b, i0, j0);
      // (a beam that stands upright has its sides the other way round)
      if (up > 0) this.quad(q, p, s, r, 0, 0, 1, len * uv);
      else this.quad(p, q, r, s, 0, 0, 1, len * uv);
    }
    const t = up > 0 ? -1 : 1;
    this.quad(at(a, t, -1), at(a, -t, -1), at(a, -t, 1), at(a, t, 1));
    this.quad(at(b, -t, -1), at(b, t, -1), at(b, t, 1), at(b, -t, 1));
    return this;
  }

  /** a thin bar through several points */
  bar(pts: P3[], w: number, h = w) {
    for (let i = 0; i + 1 < pts.length; i++) this.beam(pts[i], pts[i + 1], w, h);
    return this;
  }

  /** walls of any outline (points x, z, counter-clockwise seen from above) with a flat lid */
  prism(pts: P2[], y: number, h: number, o: { cols?: number; rows?: number; uv?: number; top?: boolean; scale?: number } = {}) {
    const n = pts.length;
    const k = o.scale ?? 1;
    let cx = 0, cz = 0;
    for (const p of pts) {
      cx += p[0] / n;
      cz += p[1] / n;
    }
    const up = (p: P2): P3 => [cx + (p[0] - cx) * k, y + h, cz + (p[1] - cz) * k];
    let u = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const du = o.cols ? o.cols / n : len * (o.uv ?? 0);
      this.quad([a[0], y, a[1]], [b[0], y, b[1]], up(b), up(a), u, 0, u + du, o.rows ?? h * (o.uv ?? 0));
      u += du;
    }
    if (o.top !== false) {
      this.m.roomV(n);
      const base = this.m.nv;
      for (const p of pts) {
        const q = up(p);
        this.vert(q[0], q[1], q[2], 0, 1, 0, p[0] * (o.uv ?? 0), p[1] * (o.uv ?? 0));
      }
      for (let i = 1; i + 1 < n; i++) this.tri(base, base + i, base + i + 1);
    }
    return this;
  }
}

export type Reach = 'far' | 'near';

/** the sectors of the map: what is large is seen from anywhere, small things only from nearby */
export class Sectors {
  readonly brush = new Brush();
  private readonly map = new Map<string, { far: Mesher | null; near: Mesher | null; x: number; z: number }>();

  constructor(private readonly size = 150) {}

  mesher(x: number, z: number, reach: Reach) {
    const i = Math.floor(x / this.size);
    const k = Math.floor(z / this.size);
    const key = `${i},${k}`;
    let s = this.map.get(key);
    if (!s) this.map.set(key, (s = { far: null, near: null, x: (i + 0.5) * this.size, z: (k + 0.5) * this.size }));
    return (s[reach] ??= new Mesher());
  }

  /** start an object standing at (x, y, z) */
  at(x: number, y: number, z: number, yaw = 0, reach: Reach = 'far') {
    return this.brush.to(this.mesher(x, z, reach), x, y, z, yaw);
  }

  get triangles() {
    let n = 0;
    for (const s of this.map.values()) n += ((s.far?.ni ?? 0) + (s.near?.ni ?? 0)) / 3;
    return n;
  }

  build(material: THREE.Material): { mesh: THREE.Mesh; reach: Reach }[] {
    const out: { mesh: THREE.Mesh; reach: Reach }[] = [];
    for (const s of this.map.values()) {
      for (const reach of ['far', 'near'] as const) {
        const m = s[reach];
        if (!m || !m.ni) continue;
        const mesh = new THREE.Mesh(m.geometry(), material);
        mesh.matrixAutoUpdate = false;
        out.push({ mesh, reach });
      }
    }
    this.map.clear();
    return out;
  }
}
