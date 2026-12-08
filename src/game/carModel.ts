/*
 * Car models
 * ----------
 * Thirty real racing cars, built from code to their real measurements (length, width, height,
 * wheelbase, track, tyre sizes). Bodies are lofted surfaces: key cross-sections along the car
 * (+z = forward, +x = the car's left side) are interpolated smoothly and every section is an
 * asymmetric superellipse. Wheel arches are cut out of the body, glasshouses have real window
 * openings, and through them the interior can be seen: race seats with harnesses, the steering
 * wheel, the dashboard display and the roll cage. Liveries are painted onto the skin with crisp
 * edges. Everything static is merged per material, so a car is a couple of dozen draw calls.
 *
 * cars/core.ts    shared geometry (surfaces, wheels, interior parts, wings, livery painting)
 * cars/closed.ts  GT, rally and road-based hypercars, Group C and the GT40
 * cars/f1.ts      the Formula 1 cars of 1988–2023
 * cars/proto.ts   Le Mans prototypes (LMP1, LMH, LMDh) and the Valkyrie
 */
import * as THREE from 'three';
import type { CarDef, Quality } from './types';
import { type Bin, type CarModel, type Ctx, type Layout, type NumStyle, Kit, V, isDark, mergeGeometries, numberTexture, rb, setQuality, softPaint, T, wheelGeometry } from './cars/core';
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

export function buildCar(def: CarDef, quality: Quality = 'high'): CarModel {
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
  const mats: Partial<Record<Bin, THREE.Material>> = {
    paint: track(new THREE.MeshPhysicalMaterial({ vertexColors: true, ...finish })),
    matte: track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.15 })),
    carbon: track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.45 })),
    glass: track(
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
    ),
    chrome: track(new THREE.MeshStandardMaterial({ color: '#e8eaee', metalness: 1, roughness: 0.12 })),
    head: track(new THREE.MeshStandardMaterial({ color: '#f4f1e8', emissive: '#fff3d6', emissiveIntensity: 2.1, roughness: 0.1 })),
    tail: track(new THREE.MeshStandardMaterial({ color: '#d0191f', emissive: '#ff1a12', emissiveIntensity: 1.9, roughness: 0.2 })),
    screen: track(new THREE.MeshBasicMaterial({ vertexColors: true })),
    caliper: track(
      new THREE.MeshStandardMaterial({ color: typeof L.calipers === 'string' ? L.calipers : def.glow ?? (isDark(accent) ? '#dc2626' : accent), roughness: 0.35, metalness: 0.3 }),
    ),
    interior: track(new THREE.MeshStandardMaterial({ color: '#17181c', roughness: 0.85, side: THREE.BackSide })),
    tire: track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })),
    rim: track(new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.85, roughness: 0.28 })),
  };
  if (def.glow) mats.glow = track(new THREE.MeshStandardMaterial({ color: def.glow, emissive: def.glow, emissiveIntensity: 3 }));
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
    for (const side of [-1, 1]) {
      const holder = new THREE.Group();
      holder.position.set(side * ws.track, ws.r, ws.z);
      if (side < 0) holder.scale.x = -1;
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(g.tire.clone(), mats.tire);
      tire.name = 'tire';
      tire.castShadow = true;
      spin.add(tire, new THREE.Mesh(g.rim.clone(), mats.rim));
      holder.add(spin);
      wheels.push(spin);
      if (L.calipers !== false) {
        const R = ws.r * (L.wheel.bead ?? 0.69);
        const cal = rb(0.07, R * 0.55, R * 0.42, 0.02, 1);
        const m = new THREE.Matrix4().makeRotationX(0.75).multiply(T(ws.w * 0.25 - 0.06, R * 0.55, 0));
        if (isFront) {
          const cm = new THREE.Mesh(cal, mats.caliper);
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

  // ---- static parts: one mesh per material
  for (const bin of kit.bins()) {
    const mat = mats[bin];
    const geo = kit.geometry(bin);
    if (!geo) continue;
    if (!mat) {
      geo.dispose();
      continue;
    }
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = bin;
    const solid = bin !== 'glass' && bin !== 'head' && bin !== 'tail' && bin !== 'glow' && bin !== 'interior' && bin !== 'screen';
    mesh.castShadow = solid;
    mesh.receiveShadow = solid;
    if (bin === 'glass') mesh.renderOrder = 2;
    body.add(mesh);
  }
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
      body.add(new THREE.Mesh(geo, decal));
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
  return { root, body, frontPivots, wheels, wheelRadius: L.rear.r, length: L.length, width, exhausts, rearWheels, seat, door, driverScale: ds, materials };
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
