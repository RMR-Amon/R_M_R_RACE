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
 * cars/shape.ts   works out all the geometry of a car (the slow part, 0.1 – 0.5 s)
 * cars/works.ts   does that ahead of time in background threads, cars/stock.ts keeps the results
 * cars/core.ts    shared geometry (surfaces, wheels, interior parts, wings, livery painting)
 * cars/cockpit.ts what is inside: the driver's place, seat, steering wheel, dashboard, roll cage, the cabin
 * cars/closed.ts  GT, rally and road-based hypercars, Group C and the GT40
 * cars/f1.ts      the Formula 1 cars of 1988–2023
 * cars/proto.ts   Le Mans prototypes (LMP1, LMH, LMDh) and the Valkyrie
 *
 * This file turns finished geometry into a model in the scene, which takes about a millisecond.
 */
import * as THREE from 'three';
import type { CarDef, Quality } from './types';
import { type CarModel, V, numberTexture } from './cars/core';
import { surfMaterial } from './meshOpt';
import { makeCanvas } from './textures';
import { shapeCar, unpack, type CarShape, type Pack } from './cars/shape';
import { readyShape } from './cars/stock';

export type { CarModel } from './cars/core';
export { carParts } from './cars/shape';

let shadowTex: THREE.Texture | null = null;
function contactShadowTexture() {
  if (shadowTex) return shadowTex;
  const c = makeCanvas(128, 128);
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

const FINISH = {
  gloss: { metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.06 },
  satin: { metalness: 0.3, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 },
  matte: { metalness: 0.15, roughness: 0.62, clearcoat: 0, clearcoatRoughness: 1 },
};

/**
 * The model of a car. Its geometry is taken from the car works when it is ready there; otherwise it is
 * worked out on the spot, which blocks the page (screens therefore wait for `prepareCar` first).
 * `far`: also builds the simple shapes for the distance (races).
 */
export function buildCar(def: CarDef, quality: Quality = 'high', far = false): CarModel {
  return assembleCar(readyShape(def, quality, far) ?? shapeCar(def, quality, far), far);
}

/** hangs finished geometry into a model */
export function assembleCar(shape: CarShape, far = !!shape.far): CarModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const materials: THREE.Material[] = [];
  const track = <M extends THREE.Material>(m: M) => {
    materials.push(m);
    return m;
  };
  const paintMat = track(new THREE.MeshPhysicalMaterial({ vertexColors: true, ...FINISH[shape.finish] }));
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
  const detail: THREE.Object3D[] = [];
  const { width, length } = shape;

  // ---- wheels: holder (position, mirror, steering) > spinner (rolls)
  const frontPivots: THREE.Object3D[] = [];
  const wheels: THREE.Object3D[] = [];
  const rearWheels: THREE.Vector3[] = [];
  shape.wheels.forEach((w, axle) => {
    const geo = unpack(w.geo);
    const caliper = w.caliper ? unpack(w.caliper) : null;
    for (const side of [-1, 1]) {
      const holder = new THREE.Group();
      holder.position.set(side * w.track, w.r, w.z);
      if (side < 0) holder.scale.x = -1;
      const spin = new THREE.Group();
      const wheel = new THREE.Mesh(geo, partsMat);
      wheel.name = 'wheel';
      wheel.castShadow = !far;
      spin.add(wheel);
      holder.add(spin);
      if (caliper) holder.add(new THREE.Mesh(caliper, partsMat));
      wheels.push(spin);
      detail.push(holder);
      body.add(holder);
      if (axle === 0) frontPivots.push(holder);
      else rearWheels.push(V(side * w.track, 0, w.z));
    }
  });

  // ---- static parts: lacquer, glass, and everything else in one
  const add = (name: string, pack: Pack | null, mat: THREE.Material, solid: boolean) => {
    if (!pack) return;
    const mesh = new THREE.Mesh(unpack(pack), mat);
    mesh.name = name;
    mesh.castShadow = solid && !far;
    mesh.receiveShadow = solid;
    if (!solid) mesh.renderOrder = 2;
    body.add(mesh);
    detail.push(mesh);
  };
  add('paint', shape.paint, paintMat, true);
  add('glass', shape.glass, glassMat, false);
  add('parts', shape.parts, partsMat, true);
  if (shape.decal) {
    const { n, style, fg, bg } = shape.num;
    const decal = track(
      new THREE.MeshStandardMaterial({
        map: numberTexture(n, style, fg, bg),
        transparent: true,
        roughness: 0.4,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    const mesh = new THREE.Mesh(unpack(shape.decal), decal);
    mesh.name = 'number';
    body.add(mesh);
    detail.push(mesh);
  }

  // soft contact shadow grounds the car even where the shadow map is coarse
  const contact = new THREE.Mesh(
    new THREE.PlaneGeometry(width * 1.35, length * 1.12),
    track(new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, color: '#000000', opacity: 0.6 })),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.04;
  contact.renderOrder = 1;
  contact.name = 'contact';
  root.add(contact);

  const { at, wheel, feet } = shape.seat;
  const seat = { ...shape.seat, at: V(...at), wheel: V(...wheel), feet: V(...feet) };
  // the driver gets in on their own side (the left one for a central seat)
  const door = V((seat.at.x < 0 ? -1 : 1) * (width / 2 + 0.8), 0, seat.at.z);

  // ---- the simple shapes
  let simple: CarModel['far'] = null;
  if (far && shape.far) {
    const make = (name: string, pack: Pack) => {
      const m = new THREE.Mesh(unpack(pack), partsMat);
      m.name = name;
      m.visible = false;
      body.add(m);
      return m;
    };
    simple = { near: make('far', shape.far.near), tiny: make('tiny', shape.far.tiny), caster: make('caster', shape.far.caster) };
    simple.near.receiveShadow = simple.tiny.receiveShadow = true;
    simple.caster.castShadow = true;
  }
  const exhausts = shape.exhausts.map((e) => ({ at: V(...e.at), dir: V(...e.dir), r: e.r }));
  return { root, body, frontPivots, wheels, wheelRadius: shape.wheelRadius, length, width, exhausts, rearWheels, seat, door, materials, surf: surf.uniforms, detail, far: simple };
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
