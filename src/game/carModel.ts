/*
 * Car models
 * ----------
 * Thirty real racing cars, built from code to their real measurements (length, width, height,
 * wheelbase, track, tyre sizes). Bodies are lofted surfaces: key cross-sections along the car
 * (+z = forward, +x = the car's left side) are interpolated smoothly and every section is an
 * asymmetric superellipse. Wheel arches are cut out of the body, glasshouses have real window
 * openings, and through them the interior can be seen: race seats with harnesses, the steering
 * wheel, the dashboard display and the roll cage. Liveries are painted onto the skin with crisp
 * edges. Lacquer, glass and all other parts together are one mesh each, every wheel is one more.
 *
 * For races every car also gets two simple shapes (a few thousand triangles, one draw call): they stand
 * in for it in the distance and in the mirrors, and a third one casts its shadow.
 *
 * cars/core.ts    shared geometry (surfaces, wheels, interior parts, wings, livery painting)
 * cars/closed.ts  GT, rally and road-based hypercars, Group C and the GT40
 * cars/f1.ts      the Formula 1 cars of 1988–2023
 * cars/proto.ts   Le Mans prototypes (LMP1, LMH, LMDh) and the Valkyrie
 */
import * as THREE from 'three';
import type { CarDef, Quality } from './types';
import { type Bin, type CarModel, type Ctx, type Layout, type NumStyle, Kit, V, isDark, mergeGeometries, numberTexture, rb, setQuality, softPaint, T, wheelGeometry } from './cars/core';
import { coarse, setSurf, surfMaterial, turnInside, weld, type CoarsePart, type Surf } from './meshOpt';
import { SPECS, closedCar } from './cars/closed';
import { F1_CARS } from './cars/f1';
import { PROTO_SPECS } from './cars/proto';

export type { CarModel } from './cars/core';

const NUM_STYLE: Record<CarDef['body'], NumStyle> = { f1: 'plain', gt: 'panel', proto: 'panel', rally: 'panel', hyper: 'roundel' };

function build(ctx: Ctx): Layout {
  const id = ctx.def.id;
  const spec = SPECS[id] ?? PROTO_SPECS[id];
  if (spec) return closedCar(ctx, spec);
  const f = F1_CARS[id];
  if (f) return f(ctx);
  return closedCar(ctx, SPECS.r8lms);
}

let shadowTex: THREE.Texture | null = null;
function contactShadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

/** roughness, metalness, own light and kind of the parts that share one material; colours that do not come with the parts */
const SURF: Record<Exclude<Bin, 'paint' | 'glass'>, { s: Surf; color?: string }> = {
  matte: { s: [0.62, 0.15, 0, 0] },
  carbon: { s: [0.3, 0.45, 0, 0] },
  chrome: { s: [0.14, 1, 0, 0], color: '#e8eaee' },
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

/** `far`: also builds the simple shapes for the distance (races) */
export function buildCar(def: CarDef, quality: Quality = 'high', far = false): CarModel {
  setQuality(quality);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const materials: THREE.Material[] = [];
  const track = <M extends THREE.Material>(m: M) => {
    materials.push(m);
    return m;
  };
  const paint = softPaint(def.color);
  const accent = softPaint(def.accent);
  // a dark accent on dark paint would vanish: use a lighter grey for trims then
  const trim = isDark(accent) && isDark(paint) ? '#3a3d45' : accent;
  const kit = new Kit();
  const ctx: Ctx = {
    def,
    kit,
    paint,
    accent,
    trim,
    glow: def.glow ?? null,
    exhausts: [],
    decals: [],
    finish: 'gloss',
    num: { n: def.num, style: NUM_STYLE[def.body], fg: '#111216', bg: '#f4f4f2' },
  };
  const L = build(ctx);

  const finish = {
    gloss: { metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 },
    satin: { metalness: 0.3, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 },
    matte: { metalness: 0.15, roughness: 0.62, clearcoat: 0, clearcoatRoughness: 1 },
  }[ctx.finish];
  const paintMat = track(new THREE.MeshPhysicalMaterial({ vertexColors: true, ...finish }));
  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: '#1a2833',
      metalness: 0.15,
      roughness: 0.04,
      transparent: true,
      opacity: 0.42,
      clearcoat: 1,
      depthWrite: false,
      envMapIntensity: 1.5,
    }),
  );
  const surf = surfMaterial();
  const partsMat = track(surf.material);
  const caliper = new THREE.Color(typeof L.calipers === 'string' ? L.calipers : (def.glow ?? (isDark(accent) ? '#dc2626' : accent)));
  const colorOf = (bin: keyof typeof SURF) => (bin === 'caliper' ? caliper : bin === 'glow' ? new THREE.Color(def.glow ?? '#ffffff') : SURF[bin].color ? new THREE.Color(SURF[bin].color) : undefined);
  const dress = (geo: THREE.BufferGeometry, bin: keyof typeof SURF) => setSurf(geo, SURF[bin].s, colorOf(bin));
  const detail: THREE.Object3D[] = [];
  /** what the simple shapes are measured from, in the space of the body */
  const shape: CoarsePart[] = [];
  const width = L.width;

  // ---- wheels: holder (position, mirror, steering) > spinner (rolls)
  const frontPivots: THREE.Object3D[] = [];
  const wheels: THREE.Object3D[] = [];
  const rearWheels: THREE.Vector3[] = [];
  for (const [ws, isFront] of [
    [L.front, true],
    [L.rear, false],
  ] as const) {
    const g = wheelGeometry(ws.r, ws.w, isFront ? L.wheel : { ...L.wheel, ...L.rearWheel });
    const parts = [dress(g.tire.clone(), 'tire'), dress(g.rim.clone(), 'rim')];
    const wheelGeo = weld(mergeGeometries(parts, false)!);
    wheelGeo.computeBoundingSphere();
    parts.forEach((x) => x.dispose());
    for (const side of [-1, 1]) {
      const holder = new THREE.Group();
      holder.position.set(side * ws.track, ws.r, ws.z);
      if (side < 0) holder.scale.x = -1;
      const spin = new THREE.Group();
      const wheel = new THREE.Mesh(wheelGeo, partsMat);
      wheel.name = 'wheel';
      wheel.castShadow = !far;
      spin.add(wheel);
      holder.add(spin);
      wheels.push(spin);
      detail.push(holder);
      holder.updateMatrix();
      shape.push({ geo: wheelGeo, matrix: holder.matrix.clone() });
      if (L.calipers !== false) {
        const R = ws.r * (L.wheel.bead ?? 0.69);
        const cal = rb(0.07, R * 0.55, R * 0.42, 0.02, 1);
        const m = new THREE.Matrix4().makeRotationX(0.75).multiply(T(ws.w * 0.25 - 0.06, R * 0.55, 0));
        if (isFront) {
          const own = cal.index ? cal.toNonIndexed() : cal;
          for (const name of Object.keys(own.attributes)) if (name !== 'position' && name !== 'normal') own.deleteAttribute(name);
          const cm = new THREE.Mesh(weld(dress(own, 'caliper')), partsMat);
          cm.applyMatrix4(m);
          holder.add(cm);
        } else {
          kit.add('caliper', cal, null, T(side * ws.track, ws.r, ws.z, 0, 0, 0, side, 1, 1).multiply(m));
        }
      }
      body.add(holder);
      if (isFront) frontPivots.push(holder);
      else rearWheels.push(V(side * ws.track, 0, ws.z));
    }
  }

  // ---- static parts: lacquer, glass, and everything else in one
  const rest: THREE.BufferGeometry[] = [];
  const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, solid: boolean) => {
    weld(geo).computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = solid && !far;
    mesh.receiveShadow = solid;
    body.add(mesh);
    detail.push(mesh);
    return mesh;
  };
  for (const bin of kit.bins()) {
    const geo = kit.geometry(bin);
    if (!geo) continue;
    if (bin === 'glow' && !def.glow) geo.dispose();
    else if (bin === 'paint') {
      add('paint', geo, paintMat, true);
      shape.push({ geo, surf: [0.24, 0.3, 0, -1] });
    } else if (bin === 'glass') {
      add('glass', geo, glassMat, false).renderOrder = 2;
      // from afar the windows are dark and shiny, nobody sees the seats behind them
      shape.push({ geo, surf: [0.08, 0.3, 0, 0], color: new THREE.Color('#0d141b') });
    } else {
      // the cabin floor is seen from inside: turned around it can share the mesh
      if (bin === 'interior') turnInside(geo);
      dress(geo, bin);
      rest.push(geo);
    }
  }
  const all = mergeGeometries(rest, false);
  if (all) {
    add('parts', all, partsMat, true);
    shape.push({ geo: all });
  }
  rest.forEach((x) => x.dispose());
  if (ctx.decals.length && ctx.num.n > 0) {
    const geo = mergeGeometries(ctx.decals, false);
    if (geo) {
      const decal = track(
        new THREE.MeshStandardMaterial({
          map: numberTexture(ctx.num.n, ctx.num.style, ctx.num.fg, ctx.num.bg),
          transparent: true,
          roughness: 0.4,
          polygonOffset: true,
          polygonOffsetFactor: -2,
        }),
      );
      const mesh = new THREE.Mesh(geo, decal);
      mesh.name = 'number';
      body.add(mesh);
      detail.push(mesh);
    }
  }
  ctx.decals.forEach((d) => d.dispose());

  // soft contact shadow grounds the car even where the shadow map is coarse
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 1.35, L.length * 1.12),
    track(new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, color: '#000000', opacity: 0.6 })),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.04;
  contact.renderOrder = 1;
  contact.name = 'contact';
  root.add(contact);

  const [sx, sy, sz, ds] = L.seat;
  const seat = V(sx, sy, sz);
  // the driver gets in on their own side (the left one for a central seat)
  const door = V((sx < 0 ? -1 : 1) * (width / 2 + 0.8), 0, sz + 0.2);
  const exhausts = ctx.exhausts.length ? ctx.exhausts : [V(0, 0.4, -L.length / 2 - 0.1)];

  // ---- the simple shapes
  let simple: CarModel['far'] = null;
  if (far) {
    // an open cockpit: the helmet is what can be seen of the driver
    if (def.body === 'f1') shape.push({ geo: new THREE.IcosahedronGeometry(0.15 * ds, 2), matrix: T(sx, sy + 0.66 * ds, sz - 0.08), surf: [0.3, 0.1, 0, 0], color: new THREE.Color(accent) });
    const make = (cell: number, sink = 0) => {
      const m = new THREE.Mesh(coarse(shape, cell, sink), partsMat);
      m.visible = false;
      body.add(m);
      return m;
    };
    simple = { near: make(NEAR_CELL), tiny: make(TINY_CELL), caster: make(CAST_CELL, 0.05) };
    simple.near.name = 'far';
    simple.tiny.name = 'tiny';
    simple.caster.name = 'caster';
    simple.near.receiveShadow = simple.tiny.receiveShadow = true;
    simple.caster.castShadow = true;
  }
  return { root, body, frontPivots, wheels, wheelRadius: L.rear.r, length: L.length, width, exhausts, rearWheels, seat, door, driverScale: ds, materials, surf: surf.uniforms, detail, far: simple };
}

/** 0 the whole car, 1 the simple shape, 2 the simplest one */
export function setDetail(m: CarModel, level: 0 | 1 | 2) {
  if (!m.far) return;
  for (const o of m.detail) o.visible = level === 0;
  m.far.near.visible = level === 1;
  m.far.tiny.visible = level === 2;
}

export function disposeObject(obj: THREE.Object3D) {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else if (mat) mat.dispose();
  });
}
