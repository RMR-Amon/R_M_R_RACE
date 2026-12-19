/**
 * The cars themselves, measured without a browser: every driver sits inside their car, the fire leaves
 * through real pipes with nothing in its way, every car has its own engine voice and gearbox, and its
 * picture shows it as it is now.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { binsOf, carPrint } from '../../scripts/art/cars/print';
import { CARS, carParams } from '../../src/data/cars';
import { DEFAULT_LOOK } from '../../src/data/cosmetics';
import { carParts } from '../../src/game/carModel';
import { FIGURE, backPoint, buildDriver, helmetPoint, seatDriver } from '../../src/game/driver';
import { setFigure } from '../../src/game/figure/data';
import { BURNING, flameOf } from '../../src/game/flames';
import { ExhaustPops, Gearbox, VOICED, characterOf } from '../../src/game/sound/character';
import { VOICES } from '../../src/game/sound/voices';
import type { CarDef } from '../../src/game/types';
import { check } from './harness';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const figureFile = fs.readFileSync(path.join(root, 'src/assets/driver/figure.bin'));
setFigure(new Uint8Array(figureFile).buffer);

/** what a car is made of, as triangles in the space of its body */
interface Shape {
  def: CarDef;
  /** x, y, z of three corners each */
  tri: Float32Array;
  /** the same without the windows */
  solid: Float32Array;
  length: number;
  width: number;
  parts: ReturnType<typeof carParts>;
  /** what it looks like, in short (scripts/art/cars/print.ts) */
  print: string;
}

function shapeOf(def: CarDef): Shape {
  const parts = carParts(def, 'high');
  const bins = binsOf(parts);
  const all: number[][] = [];
  const solid: number[][] = [];
  for (const [bin, g] of bins) {
    const a = Array.from((g.index ? g.toNonIndexed() : g).attributes.position.array);
    all.push(a);
    if (bin !== 'glass') solid.push(a);
  }
  return { def, tri: new Float32Array(all.flat()), solid: new Float32Array(solid.flat()), length: parts.layout.length, width: parts.layout.width, parts, print: carPrint(def, bins) };
}

/** the outline of a car seen from far away along one axis: for every square centimetre how near to the viewer its skin is */
class Outline {
  private readonly cell = 0.01;
  private readonly n = [700, 260];
  private readonly d = new Float32Array(700 * 260).fill(-Infinity);
  /** `depth` = axis and direction one looks from, `u`, `v` = the other two axes */
  constructor(tri: Float32Array, private readonly axis: 0 | 1 | 2, private readonly from: 1 | -1, private readonly u: 0 | 1 | 2, private readonly v: 0 | 1 | 2) {
    const [nu, nv] = this.n;
    for (let i = 0; i < tri.length; i += 9) {
      const p = [0, 3, 6].map((k) => [this.col(tri[i + k + u]), this.col(tri[i + k + v], 1), tri[i + k + axis] * from]);
      const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
      if (Math.abs(area) < 1e-9) continue;
      const u0 = Math.max(0, Math.ceil(Math.min(p[0][0], p[1][0], p[2][0])));
      const u1 = Math.min(nu - 1, Math.floor(Math.max(p[0][0], p[1][0], p[2][0])));
      const v0 = Math.max(0, Math.ceil(Math.min(p[0][1], p[1][1], p[2][1])));
      const v1 = Math.min(nv - 1, Math.floor(Math.max(p[0][1], p[1][1], p[2][1])));
      for (let y = v0; y <= v1; y++)
        for (let x = u0; x <= u1; x++) {
          const b = ((x - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (y - p[0][1])) / area;
          const c = ((p[1][0] - p[0][0]) * (y - p[0][1]) - (x - p[0][0]) * (p[1][1] - p[0][1])) / area;
          if (b < -1e-6 || c < -1e-6 || b + c > 1 + 1e-6) continue;
          const z = p[0][2] + (p[1][2] - p[0][2]) * b + (p[2][2] - p[0][2]) * c;
          const k = y * nu + x;
          if (z > this.d[k]) this.d[k] = z;
        }
    }
  }
  private col(q: number, row = 0) {
    return q / this.cell + (row ? 130 : 350);
  }
  /** how far a point stands out of the car in this view (negative: behind its skin) */
  out(p: ArrayLike<number>) {
    const [nu, nv] = this.n;
    const x = Math.round(this.col(p[this.u]));
    const y = Math.round(this.col(p[this.v], 1));
    const z = p[this.axis] * this.from;
    let d = -Infinity;
    // the nearest squares: a point on an edge belongs to the car
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (x + i >= 0 && x + i < nu && y + j >= 0 && y + j < nv) d = Math.max(d, this.d[(y + j) * nu + x + i]);
    return d === -Infinity ? Infinity : z - d;
  }
}

function testDrivers(shapes: Shape[]) {
  console.log('\n[18] Drivers sit inside their cars');
  let worst = -Infinity;
  let worstAt = '';
  const outside: string[] = [];
  const high: string[] = [];
  const reach: string[] = [];
  for (const s of shapes) {
    const { seat } = s.parts.layout;
    const body = new THREE.Group();
    const d = buildDriver({ ...DEFAULT_LOOK, accessories: ['crown', 'cape'] });
    seatDriver({ body, seat }, d);
    body.updateMatrixWorld(true);
    const open = s.def.body === 'f1';
    // above the edge of an open cockpit one is meant to see the driver
    const rim = open ? backPoint(seat, FIGURE.shoulder).y - 0.02 * seat.scale : Infinity;
    const views = [new Outline(s.tri, 0, 1, 2, 1), new Outline(s.tri, 0, -1, 2, 1), new Outline(s.tri, 1, -1, 2, 0)];
    if (!open) views.push(new Outline(s.tri, 1, 1, 2, 0));
    const p = new THREE.Vector3();
    let far = -Infinity;
    body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !shown(m)) return;
      const q = m.geometry.attributes.position;
      for (let i = 0; i < q.count; i += 2) {
        p.fromBufferAttribute(q, i).applyMatrix4(m.matrixWorld);
        if (p.y > rim) continue;
        for (const v of views) far = Math.max(far, v.out([p.x, p.y, p.z]));
      }
    });
    if (far > worst) [worst, worstAt] = [far, s.def.id];
    if (far > 0) outside.push(`${s.def.id} ${(far * 100).toFixed(1)} cm`);
    const head = helmetPoint(seat);
    // single-seaters: the roll hoop protects the head only if it is higher
    if (open) {
      let hoop = 0;
      for (let i = 0; i < s.solid.length; i += 3) if (Math.abs(s.solid[i]) < 0.1 && s.solid[i + 2] < head.z - 0.15 && s.solid[i + 2] > head.z - 0.9) hoop = Math.max(hoop, s.solid[i + 1]);
      if (hoop < head.y + FIGURE.size[1] * seat.scale) high.push(s.def.id);
    }
    // the hands: no farther than arms reach
    const sh = backPoint(seat, FIGURE.shoulder);
    const arm = Math.hypot(seat.wheel.y - sh.y, seat.wheel.z - sh.z) / seat.scale;
    const leg = Math.hypot(seat.feet.y - seat.at.y, seat.feet.z - seat.at.z) / seat.scale;
    if (arm > FIGURE.upperArm + FIGURE.foreArm + 0.06 || leg > FIGURE.thigh + FIGURE.shin) reach.push(s.def.id);
    d.dispose();
  }
  check('no part of a driver sticks out through the sides, the floor or the roof of any car', outside.length === 0, outside.join(', ') || `closest to the skin: ${(-worst * 100).toFixed(1)} cm (${worstAt})`);
  check('the roll hoop of every single-seater is higher than the helmet', high.length === 0, high.join(', '));
  check('hands reach the steering wheel and feet the pedals', reach.length === 0, reach.join(', '));
}
const shown = (o: THREE.Object3D): boolean => o.visible && (!o.parent || shown(o.parent));

/** distance along a ray to the first triangle */
function hit(tri: Float32Array, o: THREE.Vector3, d: THREE.Vector3) {
  let best = Infinity;
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const a = new THREE.Vector3();
  const s = new THREE.Vector3();
  const h = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < tri.length; i += 9) {
    a.set(tri[i], tri[i + 1], tri[i + 2]);
    e1.set(tri[i + 3], tri[i + 4], tri[i + 5]).sub(a);
    e2.set(tri[i + 6], tri[i + 7], tri[i + 8]).sub(a);
    h.crossVectors(d, e2);
    const det = e1.dot(h);
    if (Math.abs(det) < 1e-10) continue;
    s.subVectors(o, a);
    const u = s.dot(h) / det;
    if (u < 0 || u > 1) continue;
    q.crossVectors(s, e1);
    const v = d.dot(q) / det;
    if (v < 0 || u + v > 1) continue;
    const t = e2.dot(q) / det;
    if (t > 1e-4 && t < best) best = t;
  }
  return best;
}

function testPipes(shapes: Shape[]) {
  console.log('\n[19] Exhausts: fire leaves through the real pipes');
  const none: string[] = [];
  const odd: string[] = [];
  const loose: string[] = [];
  const blocked: string[] = [];
  const seen = new Map<string, string>();
  const same: string[] = [];
  const pairs: string[] = [];
  for (const s of shapes) {
    const pipes = s.parts.ctx.exhausts;
    const id = s.def.id;
    if (!pipes.length || pipes.length > 4) none.push(`${id} ${pipes.length}`);
    for (const e of pipes) {
      const inside = Math.abs(e.at.x) <= s.width / 2 + 0.06 && Math.abs(e.at.z) <= s.length / 2 + 0.22 && e.at.y > 0.06 && e.at.y < 1.3;
      if (!inside || e.r < 0.012 || e.r > 0.14 || Math.abs(e.dir.length() - 1) > 1e-3 || e.dir.z > 0.05 || e.dir.y < -0.3) odd.push(id);
      // the rim of a pipe is there: parts of the car all round the mouth, at its radius
      const sides = new Set<number>();
      for (let i = 0; i < s.solid.length; i += 3) {
        const x = s.solid[i] - e.at.x;
        const y = s.solid[i + 1] - e.at.y;
        const z = s.solid[i + 2] - e.at.z;
        const along = x * e.dir.x + y * e.dir.y + z * e.dir.z;
        const r = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along));
        if (Math.abs(along) < e.r * 1.2 && r > e.r * 0.5 && r < e.r * 1.7) sides.add((x - along * e.dir.x > 0 ? 1 : 0) + (y - along * e.dir.y > 0 ? 2 : 0) + (z - along * e.dir.z > 0 ? 4 : 0));
      }
      if (sides.size < 4) loose.push(id);
      // nothing of the car in the way of the hottest part of the fire
      const free = hit(s.solid, e.at.clone().addScaledVector(e.dir, 0.004), e.dir);
      if (free < Math.min(0.45, flameOf(s.def).length * 0.3)) blocked.push(`${id} ${free.toFixed(2)} m`);
    }
    const key = pipes.map((e) => [e.at.x, e.at.y, e.at.z, e.r, e.dir.x, e.dir.y].map((v) => v.toFixed(2)).join()).join(' ');
    if (seen.has(key)) same.push(`${id} = ${seen.get(key)}`);
    seen.set(key, id);
    if (pipes.length === 2 && Math.abs(pipes[0].at.x + pipes[1].at.x) > 0.02 && Math.sign(pipes[0].at.x) !== Math.sign(pipes[1].at.x)) pairs.push(id);
  }
  check('every car has one to four pipes', none.length === 0, none.join(', ') || `${shapes.reduce((n, s) => n + s.parts.ctx.exhausts.length, 0)} pipes on ${shapes.length} cars`);
  check('every pipe is on the car, has a real size and points out of it', odd.length === 0, odd.join(', '));
  check('the fire starts in the mouth of a pipe that is there', loose.length === 0, loose.join(', '));
  check('no part of the car stands in the fire', blocked.length === 0, blocked.join(', '));
  check('a pair of pipes is symmetric', pairs.length === 0, pairs.join(', '));
  check('every car has its own exhaust system', same.length === 0, same.join(', '));
  const cold = CARS.filter((c) => !BURNING.includes(c.id)).map((c) => c.id);
  check('every car has its own fire', cold.length === 0, cold.join(', '));
}

function testEngines() {
  console.log('\n[20] Engines: voices, gearboxes and shots in the exhaust');
  const mute = CARS.filter((c) => !VOICED.includes(c.id)).map((c) => c.id);
  check('every car has a voice and a character of its own', mute.length === 0 && VOICED.length === CARS.length, mute.join(', ') || `${VOICED.length} voices`);
  const prints = CARS.map((c) => JSON.stringify(VOICES[c.id]));
  check('no two cars share a voice', new Set(prints).size === CARS.length);
  const revs = CARS.filter((c) => {
    const g = new Gearbox(c.id);
    return !(g.idle > 400 && g.idle < g.redline * 0.5 && g.redline > 4000 && g.redline < 21000);
  });
  check('idle and limiter are those of an engine', revs.length === 0, revs.map((c) => c.id).join(', '));

  const hops: string[] = [];
  const over: string[] = [];
  const top: string[] = [];
  const falls: string[] = [];
  for (const c of CARS) {
    const max = carParams(c).maxSpeed;
    const g = new Gearbox(c.id);
    const n = characterOf(c.id).gears;
    let changes = 0;
    let last = 1;
    let back = 0;
    let before = 0;
    let fell = true;
    for (let t = 0; t < 14; t += 1 / 60) {
      const rpm = g.rpm;
      g.update(max * (1 - Math.exp(-t / 3.2)), max, 1, 1 / 60);
      if (g.rpm > g.redline + 1 || g.rpm < g.idle - 1) over.push(c.id);
      if (g.gear !== last) {
        changes++;
        if (g.gear < last) back++;
        last = g.gear;
        before = rpm;
      }
      // a fifth of a second after a change up the engine turns slower than before it
      if (before && g.shiftT === 0) {
        fell &&= g.rpm < before;
        before = 0;
      }
    }
    if (back || changes !== n - 1) hops.push(`${c.id} ${changes}/${n - 1}`);
    if (!fell) falls.push(c.id);
    // steady speeds and small waves of speed (bends) must not make it hunt between two gears
    let hunt = 0;
    const h = new Gearbox(c.id);
    for (let t = 0; t < 30; t += 1 / 60) {
      const w = h.gear;
      h.update(max * (0.55 + 0.02 * Math.sin(t * 5)), max, 1, 1 / 60);
      if (t > 3 && h.gear !== w) hunt++;
    }
    if (hunt) top.push(`${c.id} ${hunt}`);
  }
  check('accelerating goes through all gears of the real car once, without dropping back', hops.length === 0, hops.join(', '));
  check('the engine never turns faster than its limiter or slower than its idle', over.length === 0, [...new Set(over)].join(', '));
  check('a change up makes the engine turn slower', falls.length === 0, falls.join(', '));
  check('the gearbox does not hunt between two gears at a steady pace', top.length === 0, top.join(', '));

  // lifting at high revs: an R18 diesel stays silent, a Group B car fires
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const count = (id: string) => {
    const p = new ExhaustPops(characterOf(id), rnd);
    let k = 0;
    for (let i = 0; i < 120; i++) p.update(1 / 60, { revs: 0.9, throttle: 1, shifted: 0 });
    for (let i = 0; i < 120; i++) if (p.update(1 / 60, { revs: 0.8, throttle: 0, shifted: 0 }) > 0) k++;
    return k;
  };
  const shots = Object.fromEntries(CARS.map((c) => [c.id, count(c.id)]));
  check('lifting fires the exhaust of a Sport quattro, never that of the R18 diesel', shots.quattro >= 2 && shots.r18 === 0, `quattro ${shots.quattro}, R18 ${shots.r18}`);
  const steady = CARS.filter((c) => {
    const p = new ExhaustPops(characterOf(c.id), rnd);
    for (let i = 0; i < 300; i++) if (p.update(1 / 60, { revs: 0.9, throttle: 1, shifted: 0 }) > 0) return true;
    return false;
  });
  check('full throttle alone fires no shots', steady.length === 0, steady.map((c) => c.id).join(', '));
}

/** the pictures for cards and lists are files: they have to follow when a car is changed */
function testPictures(shapes: Shape[]) {
  console.log('\n[21] Pictures of the cars');
  const dir = path.join(root, 'src/assets/cars');
  const made = JSON.parse(fs.readFileSync(path.join(dir, 'made.json'), 'utf8')) as Record<string, string>;
  const missing = shapes.filter((s) => !fs.existsSync(path.join(dir, `${s.def.id}.webp`))).map((s) => s.def.id);
  check('every car has its picture', !missing.length, missing.join(' '));
  const old = shapes.filter((s) => made[s.def.id] !== s.print).map((s) => s.def.id);
  check('the pictures show the cars as they are now', !old.length, old.length ? `npx tsx scripts/art/cars.ts ${old.join(' ')}` : '');
}

export function testCars() {
  const t = performance.now();
  const shapes = CARS.map(shapeOf);
  const built = performance.now() - t;
  testDrivers(shapes);
  testPipes(shapes);
  testEngines();
  testPictures(shapes);
  console.log(`  (30 cars built in ${(built / 1000).toFixed(1)} s, measured in ${((performance.now() - t - built) / 1000).toFixed(1)} s)`);
}
