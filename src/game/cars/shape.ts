/**
 * A car as plain numbers
 * ----------------------
 * Everything slow about a car happens here: its surfaces are computed, cut, painted and welded (about
 * 0.2 s on a desktop computer, a second on a phone). None of it needs the page, so a background thread
 * does it ahead of time (works.ts), and carModel.ts only hangs the result into the scene.
 *
 * Only numbers and plain objects leave this module: they can be handed from thread to thread.
 */
import * as THREE from 'three';
import type { CarDef, Quality } from '../types';
import { helmetPoint } from '../driver';
import { coarse, setSurf, turnInside, weld, type CoarsePart, type Surf } from '../meshOpt';
import { SPECS, closedCar } from './closed';
import { type Bin, type Ctx, type Layout, type NumStyle, Kit, T, isDark, mergeGeometries, rb, setQuality, softPaint, wheelGeometry } from './core';
import { F1_CARS } from './f1';
import { PROTO_SPECS } from './proto';

/** one geometry: what three.js needs to rebuild it without computing anything */
export interface Pack {
  attrs: { name: string; array: Float32Array; size: number }[];
  index: Uint16Array | Uint32Array | null;
  /** middle and radius of the ball around it */
  ball: [number, number, number, number];
}
type Xyz = [number, number, number];

export interface CarShape {
  length: number;
  width: number;
  wheelRadius: number;
  finish: Ctx['finish'];
  num: Ctx['num'];
  /** front and rear wheel (as seen on the left side of the car; the right one is its mirror image) */
  wheels: { geo: Pack; caliper: Pack | null; track: number; r: number; z: number }[];
  paint: Pack | null;
  glass: Pack | null;
  parts: Pack | null;
  decal: Pack | null;
  exhausts: { at: Xyz; dir: Xyz; r: number }[];
  seat: { at: Xyz; wheel: Xyz; feet: Xyz; scale: number; lean: number; tilt: number; grip: number; belt: string; hans: boolean; roof: boolean; narrow?: boolean };
  /** races only: the simple shapes for the distance, and the one that casts the shadow */
  far: { near: Pack; tiny: Pack; caster: Pack } | null;
}

const NUM_STYLE: Record<CarDef['body'], NumStyle> = { f1: 'plain', gt: 'panel', proto: 'panel', rally: 'panel', hyper: 'roundel' };

function build(ctx: Ctx): Layout {
  const id = ctx.def.id;
  const spec = SPECS[id] ?? PROTO_SPECS[id];
  if (spec) return closedCar(ctx, spec);
  const f = F1_CARS[id];
  if (f) return f(ctx);
  return closedCar(ctx, SPECS.r8lms);
}

/** roughness, metalness, own light and kind of the parts that share one material; colours that do not come with the parts */
const SURF: Record<Exclude<Bin, 'paint' | 'glass'>, { s: Surf; color?: string }> = {
  matte: { s: [0.62, 0.15, 0, 0] },
  carbon: { s: [0.3, 0.45, 0, 0] },
  chrome: { s: [0.14, 1, 0, 0], color: '#e8eaee' },
  steel: { s: [0.34, 0.9, 0, 0] },
  head: { s: [0.1, 0, 2.1, 0], color: '#fff3d6' },
  tail: { s: [0.2, 0, 1.5, 1], color: '#ff1a12' },
  glow: { s: [0.6, 0, 3, 0] },
  screen: { s: [0.9, 0, 1, 0] },
  caliper: { s: [0.35, 0.3, 0, 0] },
  interior: { s: [0.85, 0, 0, 0], color: '#17181c' },
  tire: { s: [0.9, 0, 0, 0] },
  rim: { s: [0.28, 0.85, 0, 0] },
};
/** edges of the cubes in which the simple shapes are measured (car units): from ~28 m, from ~65 m, for the shadow */
const NEAR_CELL = 0.055;
const TINY_CELL = 0.12;
const CAST_CELL = 0.1;

/** the parts of a car, its pipes and seat, before they are put together (the rule tests measure these) */
export function carParts(def: CarDef, quality: Quality = 'high'): { ctx: Ctx; layout: Layout } {
  setQuality(quality);
  const paint = softPaint(def.color);
  const accent = softPaint(def.accent);
  // a dark accent on dark paint would vanish: use a lighter grey for trims then
  const trim = isDark(accent) && isDark(paint) ? '#3a3d45' : accent;
  const ctx: Ctx = {
    def,
    kit: new Kit(),
    paint,
    accent,
    trim,
    glow: def.glow ?? null,
    exhausts: [],
    decals: [],
    finish: 'gloss',
    num: { n: def.num, style: NUM_STYLE[def.body], fg: '#111216', bg: '#f4f4f2' },
  };
  return { ctx, layout: build(ctx) };
}

function pack(geo: THREE.BufferGeometry): Pack {
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const b = geo.boundingSphere!;
  return {
    attrs: Object.keys(geo.attributes).map((name) => ({ name, array: geo.attributes[name].array as Float32Array, size: geo.attributes[name].itemSize })),
    index: (geo.index?.array as Uint16Array | Uint32Array | undefined) ?? null,
    ball: [b.center.x, b.center.y, b.center.z, b.radius],
  };
}

export function unpack(p: Pack): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  for (const a of p.attrs) geo.setAttribute(a.name, new THREE.BufferAttribute(a.array, a.size));
  if (p.index) geo.setIndex(new THREE.BufferAttribute(p.index, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(p.ball[0], p.ball[1], p.ball[2]), p.ball[3]);
  return geo;
}

/** every block of memory of a shape (to hand them to another thread without copying) */
export function buffersOf(s: CarShape): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const add = (p: Pack | null) => {
    if (!p) return;
    for (const a of p.attrs) out.add(a.array.buffer as ArrayBuffer);
    if (p.index) out.add(p.index.buffer as ArrayBuffer);
  };
  for (const w of s.wheels) {
    add(w.geo);
    add(w.caliper);
  }
  for (const p of [s.paint, s.glass, s.parts, s.decal]) add(p);
  if (s.far) for (const p of [s.far.near, s.far.tiny, s.far.caster]) add(p);
  return [...out];
}

const xyz = (v: THREE.Vector3): Xyz => [v.x, v.y, v.z];

/** `far`: also works out the simple shapes for the distance (races) */
export function shapeCar(def: CarDef, quality: Quality = 'high', far = false): CarShape {
  const { ctx, layout: L } = carParts(def, quality);
  const { kit, accent } = ctx;
  const caliper = new THREE.Color(typeof L.calipers === 'string' ? L.calipers : (def.glow ?? (isDark(accent) ? '#dc2626' : accent)));
  const colorOf = (bin: keyof typeof SURF) => (bin === 'caliper' ? caliper : bin === 'glow' ? new THREE.Color(def.glow ?? '#ffffff') : SURF[bin].color ? new THREE.Color(SURF[bin].color) : undefined);
  const dress = (geo: THREE.BufferGeometry, bin: keyof typeof SURF) => setSurf(geo, SURF[bin].s, colorOf(bin));
  /** what the simple shapes are measured from, in the space of the body */
  const solid: CoarsePart[] = [];

  // ---- wheels
  const wheels: CarShape['wheels'] = [];
  for (const [ws, isFront] of [
    [L.front, true],
    [L.rear, false],
  ] as const) {
    const g = wheelGeometry(ws.r, ws.w, isFront ? L.wheel : { ...L.wheel, ...L.rearWheel });
    const geo = weld(mergeGeometries([dress(g.tire.clone(), 'tire'), dress(g.rim.clone(), 'rim')], false)!);
    for (const side of [-1, 1]) solid.push({ geo, matrix: T(side * ws.track, ws.r, ws.z, 0, 0, 0, side, 1, 1) });
    let hold: Pack | null = null;
    if (L.calipers !== false) {
      const R = ws.r * (L.wheel.bead ?? 0.69);
      const cal = () => rb(0.07, R * 0.55, R * 0.42, 0.02, 1);
      const m = new THREE.Matrix4().makeRotationX(0.75).multiply(T(ws.w * 0.25 - 0.06, R * 0.55, 0));
      if (isFront) {
        // the front ones turn with the steering: they hang on the wheel's holder
        const made = cal();
        const own = made.index ? made.toNonIndexed() : made;
        for (const name of Object.keys(own.attributes)) if (name !== 'position' && name !== 'normal') own.deleteAttribute(name);
        own.applyMatrix4(m);
        hold = pack(weld(dress(own, 'caliper')));
      } else for (const side of [-1, 1]) kit.add('caliper', cal(), null, T(side * ws.track, ws.r, ws.z, 0, 0, 0, side, 1, 1).multiply(m));
    }
    wheels.push({ geo: pack(geo), caliper: hold, track: ws.track, r: ws.r, z: ws.z });
  }

  // ---- static parts: lacquer, glass, and everything else in one
  let paint: Pack | null = null;
  let glass: Pack | null = null;
  const rest: THREE.BufferGeometry[] = [];
  for (const bin of kit.bins()) {
    const geo = kit.geometry(bin);
    if (!geo || (bin === 'glow' && !def.glow)) continue;
    if (bin === 'paint') {
      paint = pack(weld(geo));
      solid.push({ geo, surf: [0.24, 0.3, 0, -1] });
    } else if (bin === 'glass') {
      // (the windows have one colour: the material's)
      geo.deleteAttribute('color');
      glass = pack(weld(geo));
      // from afar the windows are dark and shiny, nobody sees the seats behind them
      solid.push({ geo, surf: [0.08, 0.3, 0, 0], color: new THREE.Color('#0d141b') });
    } else {
      // the lining is seen from inside: turned around it can share the mesh
      if (bin === 'interior') turnInside(geo);
      rest.push(dress(geo, bin));
    }
  }
  const all = mergeGeometries(rest, false);
  if (all) solid.push({ geo: weld(all) });
  const marks = ctx.decals.length && ctx.num.n > 0 ? mergeGeometries(ctx.decals, false) : null;

  // ---- the simple shapes
  const { seat } = L;
  let simple: CarShape['far'] = null;
  if (far) {
    // an open cockpit: the helmet is what can be seen of the driver
    if (def.body === 'f1') {
      const h = helmetPoint(seat);
      solid.push({ geo: new THREE.IcosahedronGeometry(0.16 * seat.scale, 2), matrix: T(h.x, h.y, h.z), surf: [0.3, 0.1, 0, 0], color: new THREE.Color(accent) });
    }
    simple = { near: pack(coarse(solid, NEAR_CELL)), tiny: pack(coarse(solid, TINY_CELL)), caster: pack(coarse(solid, CAST_CELL, 0.05)) };
  }
  return {
    length: L.length,
    width: L.width,
    wheelRadius: L.rear.r,
    finish: ctx.finish,
    num: ctx.num,
    wheels,
    paint,
    glass,
    parts: all ? pack(all) : null,
    decal: marks ? pack(marks) : null,
    exhausts: ctx.exhausts.map((e) => ({ at: xyz(e.at), dir: xyz(e.dir), r: e.r })),
    seat: { ...seat, at: xyz(seat.at), wheel: xyz(seat.wheel), feet: xyz(seat.feet) },
    far: simple,
  };
}
