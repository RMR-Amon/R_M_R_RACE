import * as THREE from 'three';
import { SC_CURB, SC_HALF, SC_NOSE, type Kicker, type Shortcut, type Track } from './track';
import type { ThemeId } from './types';
import { THEME_STYLES } from './themes';
import {
  bannerTexture,
  canvasTexture,
  boostTexture,
  checkerTexture,
  cliffTexture,
  curbTexture,
  groundTexture,
  rampTexture,
  roadTexture,
  stripeTexture,
  wallTexture,
} from './textures';

export interface TrackVisuals {
  group: THREE.Group;
  boostTex: THREE.Texture;
  barrierMeshes: THREE.Object3D[];
  /** the thin walls closing the shortcut entrances (children[0] is the panel) */
  gateMeshes: THREE.Object3D[];
  update(t: number): void;
}

const WALL_H = 1.3;
const CURB_W = 1.8;

/** a lateral offset: fixed, or per track sample (the wall moves out at the wide apex curbs) */
type Lat = number | ((i: number) => number);

/** Builds a ribbon along the track between two lateral offsets */
function ribbon(
  track: Track,
  latA: Lat,
  latB: Lat,
  yA: (d: number) => number,
  yB: (d: number) => number,
  vScale: number,
  skip: (d: number, i: number) => boolean,
) {
  const n = track.samples.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const s = track.samples[i % n];
    const d = i * (track.length / n);
    const la = typeof latA === 'number' ? latA : latA(i % n);
    const lb = typeof latB === 'number' ? latB : latB(i % n);
    pos.push(s.x + s.nx * la, yA(s.d), s.z + s.nz * la);
    pos.push(s.x + s.nx * lb, yB(s.d), s.z + s.nz * lb);
    uv.push(0, d / vScale, 1, d / vScale);
  }
  for (let i = 0; i < n; i++) {
    const dMid = track.samples[i].d + 1;
    if (skip(dMid, i)) continue;
    const a = i * 2;
    // counter-clockwise seen from above (latA = left, latB = right)
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildTrackVisuals(track: Track, theme: ThemeId): TrackVisuals {
  const st = THEME_STYLES[theme];
  const group = new THREE.Group();

  if (track.oval) buildArena(group, track, theme);
  else buildCircuit(group, track, theme);

  // ---------- boost pads
  const boostTex = boostTexture();
  boostTex.repeat.set(1, 3);
  const boostMat = new THREE.MeshStandardMaterial({
    map: boostTex,
    emissive: '#ffffff',
    emissiveMap: boostTex,
    emissiveIntensity: 0.9,
    roughness: 0.4,
    transparent: false,
  });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.5 });
  for (const b of track.boosts) {
    const mid = b.x !== undefined ? { x: b.x, z: b.z!, heading: b.heading! } : track.pointAt(b.d + b.len / 2, b.lat);
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(b.width, b.len), boostMat);
    pad.rotation.x = -Math.PI / 2;
    pad.rotation.z = mid.heading + Math.PI;
    pad.position.set(mid.x, (track.oval ? 0.05 : track.heightAt(b.d)) + 0.09, mid.z);
    group.add(pad);
    const frame = new THREE.Mesh(
      new THREE.PlaneGeometry(b.width + 0.8, b.len + 0.8),
      frameMat,
    );
    frame.rotation.copy(pad.rotation);
    frame.position.copy(pad.position);
    frame.position.y -= 0.01;
    group.add(frame);
  }

  // ---------- barricades
  const barrierMeshes: THREE.Object3D[] = [];
  const barTex = stripeTexture(st.barrierA, st.barrierB);
  const barMat = new THREE.MeshStandardMaterial({
    map: barTex,
    roughness: theme === 'candy' ? 0.35 : 0.6,
    emissive: theme === 'ocean' ? new THREE.Color(st.barrierA) : new THREE.Color(0),
    emissiveIntensity: theme === 'ocean' ? 0.08 : 0,
  });
  // shared by every barricade
  const lampGeo = new THREE.SphereGeometry(0.22, 10, 8);
  const lampMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', emissive: '#f59e0b', emissiveIntensity: 1.6 });
  for (const b of track.barriers) {
    const gGroup = new THREE.Group();
    const geo = theme === 'pixel' ? new THREE.BoxGeometry(b.width, 2.2, b.depth) : new THREE.BoxGeometry(b.width, 1.6, b.depth, 1, 1, 1);
    const mesh = new THREE.Mesh(geo, barMat);
    mesh.position.y = theme === 'pixel' ? 1.1 : 0.8;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    gGroup.add(mesh);
    if (theme !== 'pixel') {
      // blinking warning lights on top
      for (const x of [-b.width / 2 + 0.5, b.width / 2 - 0.5]) {
        const lamp = new THREE.Mesh(lampGeo, lampMat);
        lamp.position.set(x, 1.8, 0);
        gGroup.add(lamp);
      }
    }
    gGroup.position.set(b.x, 0, b.z);
    gGroup.rotation.y = Math.atan2(b.tx, b.tz);
    group.add(gGroup);
    barrierMeshes.push(gGroup);
  }

  // ---------- the thin walls closing the shortcuts
  const gateMeshes: THREE.Object3D[] = [];
  if (track.shortcuts.length) {
    const gateMat = new THREE.MeshStandardMaterial({ map: gateTexture(st.barrierA, st.barrierB), roughness: 0.55, side: THREE.DoubleSide });
    const signMat = new THREE.MeshStandardMaterial({ map: shortcutSignTexture(), emissive: '#ffffff', emissiveMap: shortcutSignTexture(), emissiveIntensity: 0.35, roughness: 0.6 });
    const postMat = new THREE.MeshStandardMaterial({ color: '#27272a', metalness: 0.6, roughness: 0.4 });
    for (const sc of track.shortcuts) {
      const g = sc.gate;
      const gg = new THREE.Group();
      // a very thin panel: it bursts as soon as a car touches it
      const panel = new THREE.Mesh(new THREE.BoxGeometry(g.width, 1.7, 0.14), gateMat);
      panel.position.y = 0.85;
      panel.castShadow = true;
      gg.add(panel);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.3, 0.12), signMat);
      sign.position.y = 2.45;
      gg.add(sign);
      for (const x of [-2.2, 2.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.9, 0.16), postMat);
        post.position.set(x, 1.75, 0);
        gg.add(post);
      }
      gg.position.set(g.x, 0, g.z);
      gg.rotation.y = Math.atan2(g.tx, g.tz);
      group.add(gg);
      gateMeshes.push(gg);
    }
  }

  return {
    group,
    boostTex,
    barrierMeshes,
    gateMeshes,
    update(t: number) {
      boostTex.offset.y = -t * 1.6;
    },
  };
}


/** Ring circuit: road, curbs, walls, the chasm jump and the start gantry */
function buildCircuit(group: THREE.Group, track: Track, theme: ThemeId) {
  const st = THEME_STYLES[theme];
  const hw = track.halfWidth;
  const h = (d: number) => track.heightAt(d);
  const inGap = (d: number) => track.inGap(d);

  // ---------- road
  const roadTex = roadTexture(theme);
  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTex,
    roughness: theme === 'ocean' ? 0.6 : 0.85,
    metalness: 0.05,
  });
  const road = new THREE.Mesh(
    ribbon(track, -hw, hw, (d) => h(d) + 0.03, (d) => h(d) + 0.03, 12, inGap),
    roadMat,
  );
  road.receiveShadow = true;
  group.add(road);

  // ---------- curbs (wide ones on the inside of tight corners)
  const curbMat = new THREE.MeshStandardMaterial({ map: curbTexture(theme), roughness: 0.6 });
  /** where the wall stands on each side of every sample */
  const edge = (side: number) => (i: number) => side * (hw + CURB_W + track.extraAt(i, side));
  for (const side of [-1, 1]) {
    const a = side * hw;
    const b = edge(side);
    const geo = ribbon(track, side < 0 ? b : a, side < 0 ? a : b, (d) => h(d) + 0.08, (d) => h(d) + 0.08, 4, inGap);
    const curb = new THREE.Mesh(geo, curbMat);
    curb.receiveShadow = true;
    group.add(curb);
  }
  // openings in the wall where a shortcut leaves or rejoins the road
  const n = track.samples.length;
  const open = [-1, 1].map((side) => {
    const o = new Uint8Array(n);
    if (!track.shortcuts.length) return o;
    for (let i = 0; i < n; i++) {
      const sm = track.samples[i];
      const lat = edge(side)(i);
      if (track.onShortcut(sm.x + sm.nx * lat, sm.z + sm.nz * lat, 0)) o[i] = 1;
    }
    return o;
  });

  // ---------- walls (inner face + top), not over the gap
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallTexture(theme),
    roughness: 0.7,
    emissive: theme === 'ocean' ? new THREE.Color(st.wallA) : new THREE.Color(0),
    emissiveIntensity: theme === 'ocean' ? 0.1 : 0,
    side: THREE.DoubleSide,
  });
  for (const side of [-1, 1]) {
    const o = open[side < 0 ? 0 : 1];
    const wallSkip = (d: number, i: number) => {
      const g = track.gap;
      return (!!g && d > g.gapStart - 1 && d < g.gapEnd + 1) || o[i] === 1 || o[(i + 1) % n] === 1;
    };
    const lat = edge(side);
    const face = ribbon(track, lat, lat, (d) => h(d), (d) => h(d) + WALL_H, 6, wallSkip);
    // ribbon() gives a vertical strip here because both lats are equal and y differs
    const wall = new THREE.Mesh(face, wallMat);
    wall.castShadow = false;
    group.add(wall);
    const topA = lat;
    const topB = (i: number) => lat(i) + side * 0.6;
    const top = new THREE.Mesh(
      ribbon(track, side < 0 ? topB : topA, side < 0 ? topA : topB, (d) => h(d) + WALL_H, (d) => h(d) + WALL_H, 6, wallSkip),
      wallMat,
    );
    group.add(top);
    const outer = new THREE.Mesh(
      ribbon(track, topB, topB, () => 0, (d) => h(d) + WALL_H, 6, wallSkip),
      wallMat,
    );
    group.add(outer);
  }

  // ---------- shortcuts and launch ramps
  for (const sc of track.shortcuts) buildShortcut(group, track, sc, theme, roadTex, curbMat, wallMat);
  if (track.kickers.length) {
    const top = rampTexture().clone();
    top.needsUpdate = true;
    top.repeat.set(2, 1);
    const topMat = new THREE.MeshStandardMaterial({ map: top, roughness: 0.55 });
    const sideMat = new THREE.MeshStandardMaterial({ color: st.cliffDark, roughness: 0.85, side: THREE.DoubleSide });
    for (const k of track.kickers) buildKicker(group, track, k, topMat, sideMat);
  }

  // ---------- ground with a hole where the chasm is
  const size = 1100;
  const shape = new THREE.Shape();
  shape.moveTo(-size, -size);
  shape.lineTo(size, -size);
  shape.lineTo(size, size);
  shape.lineTo(-size, size);
  shape.closePath();
  const c = track.chasmRect();
  if (c) {
    const corner = (a: number, b: number) => {
      const x = c.cx + c.tx * a + c.nx * b;
      const z = c.cz + c.tz * a + c.nz * b;
      return new THREE.Vector2(x, -z);
    };
    const hole = new THREE.Path([
      corner(-c.halfLen, -c.halfWide),
      corner(c.halfLen, -c.halfWide),
      corner(c.halfLen, c.halfWide),
      corner(-c.halfLen, c.halfWide),
    ]);
    shape.holes.push(hole);
  }
  const groundGeo = new THREE.ShapeGeometry(shape);
  groundGeo.rotateX(-Math.PI / 2);
  const gTex = groundTexture(theme).clone();
  gTex.needsUpdate = true;
  gTex.repeat.set(1 / 18, 1 / 18);
  const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ map: gTex, roughness: 1 }));
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  group.add(ground);

  // ---------- chasm (open box seen from inside) + glowing bottom
  if (c && track.gap) {
    const depth = 70;
    const cliffTex = cliffTexture(theme).clone();
    cliffTex.needsUpdate = true;
    cliffTex.repeat.set(6, 1);
    const chasm = new THREE.Mesh(
      new THREE.BoxGeometry(c.halfWide * 2, depth, c.halfLen * 2),
      new THREE.MeshStandardMaterial({ map: cliffTex, side: THREE.BackSide, roughness: 1 }),
    );
    chasm.position.set(c.cx, -depth / 2 - 0.02, c.cz);
    chasm.rotation.y = Math.atan2(c.tx, c.tz);
    group.add(chasm);
    const bottom = new THREE.Mesh(
      new THREE.PlaneGeometry(c.halfWide * 2, c.halfLen * 2),
      new THREE.MeshStandardMaterial({
        color: st.abyss,
        emissive: st.abyss,
        emissiveIntensity: st.abyssGlow,
        roughness: 0.3,
        metalness: 0.2,
      }),
    );
    bottom.rotation.x = -Math.PI / 2;
    bottom.rotation.z = Math.atan2(c.tx, c.tz);
    bottom.position.set(c.cx, -depth * 0.55, c.cz);
    group.add(bottom);

    // ramp decal + sides
    const g = track.gap;
    const rampMat = new THREE.MeshStandardMaterial({ map: rampTexture(), roughness: 0.6 });
    const rampTop = new THREE.Mesh(
      ribbon(track, -hw, hw, (d) => h(d) + 0.06, (d) => h(d) + 0.06, 6, (d) => d < g.rampStart || d > g.rampEnd),
      rampMat,
    );
    rampTop.receiveShadow = true;
    group.add(rampTop);
    const sideMat = new THREE.MeshStandardMaterial({ color: st.cliffDark, roughness: 0.9, side: THREE.DoubleSide });
    for (const side of [-1, 1]) {
      const lat = side * (hw + CURB_W);
      group.add(new THREE.Mesh(ribbon(track, lat, lat, () => 0, (d) => h(d), 6, (d) => d < g.rampStart || d > g.rampEnd), sideMat));
    }
    // front face of the ramp lip
    const lip = track.pointAt(g.rampEnd, 0);
    const lipFace = new THREE.Mesh(new THREE.PlaneGeometry((hw + CURB_W) * 2, g.rampHeight), sideMat);
    lipFace.position.set(lip.x, g.rampHeight / 2, lip.z);
    lipFace.rotation.y = lip.heading;
    group.add(lipFace);
    // warning posts at both edges of the cliff
    const postMat = new THREE.MeshStandardMaterial({ map: stripeTexture('#111111', '#facc15') });
    for (const dd of [g.gapStart, g.gapEnd]) {
      for (const side of [-1, 1]) {
        const p = track.pointAt(dd, side * (hw + CURB_W + 0.3));
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.2, 0.7), postMat);
        post.position.set(p.x, 1.6 + (dd === g.gapStart ? g.rampHeight : 0), p.z);
        post.castShadow = true;
        group.add(post);
      }
    }
  }

  // ---------- start / finish line + gantry
  {
    const s = track.samples[0];
    const line = new THREE.Mesh(
      new THREE.PlaneGeometry(hw * 2, 3),
      new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.7 }),
    );
    (line.material as THREE.MeshStandardMaterial).map!.repeat.set(hw / 4, 1);
    line.rotation.x = -Math.PI / 2;
    line.rotation.z = Math.atan2(s.tx, s.tz);
    line.position.set(s.x, 0.06, s.z);
    line.receiveShadow = true;
    group.add(line);
    const gantry = new THREE.Group();
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#27272a', metalness: 0.7, roughness: 0.35 });
    const span = hw + CURB_W + 1.2;
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.2, 10, 1.2), pillarMat);
      p.position.set(side * span, 5, 0);
      p.castShadow = true;
      gantry.add(p);
    }
    const banner = new THREE.Mesh(
      new THREE.BoxGeometry(span * 2 + 1.2, 2.2, 0.6),
      [
        pillarMat, pillarMat, pillarMat, pillarMat,
        // face 4 (+z) faces away from approaching cars; face 5 (-z) is what drivers see coming to the line
        new THREE.MeshStandardMaterial({ map: bannerTexture('ДАВАЙ  ДАВАЙ!', '#c2334f', '#eeeeee'), roughness: 0.7 }),
        new THREE.MeshStandardMaterial({ map: bannerTexture('R_M_R_RACE', '#1b2233', '#eeeeee'), emissive: '#ffffff', emissiveMap: bannerTexture('R_M_R_RACE', '#1b2233', '#eeeeee'), emissiveIntensity: 0.15, roughness: 0.7 }),
      ],
    );
    banner.position.y = 9.5;
    gantry.add(banner);
    // start lights
    for (let i = 0; i < 5; i++) {
      const l = new THREE.Mesh(
        new THREE.SphereGeometry(0.32, 12, 8),
        new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 1.8 }),
      );
      l.position.set((i - 2) * 1.1, 8.0, -0.35);
      gantry.add(l);
    }
    gantry.position.set(s.x, 0, s.z);
    gantry.rotation.y = Math.atan2(s.tx, s.tz);
    group.add(gantry);
  }

}

/** a strip along a shortcut's centre line between two lateral offsets */
function scRibbon(sc: Shortcut, latA: number, latB: number, yA: number, yB: number, vScale: number, skip: (i: number) => boolean) {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (const p of sc.pts) {
    pos.push(p.x + p.nx * latA, yA, p.z + p.nz * latA);
    pos.push(p.x + p.nx * latB, yB, p.z + p.nz * latB);
    uv.push(0, p.s / vScale, 1, p.s / vScale);
  }
  for (let i = 0; i < sc.pts.length - 1; i++) {
    if (skip(i)) continue;
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A shortcut: its own narrower road, curbs and walls (none where it overlaps the main road) */
function buildShortcut(
  group: THREE.Group,
  track: Track,
  sc: Shortcut,
  theme: ThemeId,
  roadTex: THREE.Texture,
  curbMat: THREE.Material,
  wallMat: THREE.Material,
) {
  const hw = track.halfWidth;
  /** how far a point is outside the main road's wall line (< 0 = on the main road) */
  const outside = (x: number, z: number) => {
    const m = track.projectMain(x, z);
    return Math.abs(m.lat) - (hw + CURB_W + track.extraAt(m.index, m.lat));
  };
  const at = (i: number, lat: number) => {
    const p = sc.pts[i];
    return outside(p.x + p.nx * lat, p.z + p.nz * lat);
  };
  // a little below the main road (and its curbs), so the main road is on top where they overlap
  const roadMat = new THREE.MeshStandardMaterial({ map: roadTex, roughness: theme === 'ocean' ? 0.6 : 0.85, metalness: 0.05 });
  const road = new THREE.Mesh(
    scRibbon(sc, -SC_HALF, SC_HALF, 0.005, 0.005, 12, (i) => at(i, 0) < -6 && at(i + 1, 0) < -6),
    roadMat,
  );
  road.receiveShadow = true;
  group.add(road);
  for (const side of [-1, 1]) {
    const a = side * SC_HALF;
    const b = side * (SC_HALF + SC_CURB);
    const skip = (i: number) => at(i, b) < -1 && at(i + 1, b) < -1;
    const curb = new THREE.Mesh(scRibbon(sc, side < 0 ? b : a, side < 0 ? a : b, 0.045, 0.045, 4, skip), curbMat);
    curb.receiveShadow = true;
    group.add(curb);
    // walls only where the shortcut is off the main road; on the island side near the ends they
    // start at the island's blunt nose (the thinner part of the island is open, see SC_NOSE)
    const lat = side * (SC_HALF + SC_CURB);
    const need = (i: number) => (track.noseSide(sc, sc.pts[i].s) === side ? SC_NOSE : 0.2);
    const wallSkip = (i: number) => at(i, lat) < need(i) || at(i + 1, lat) < need(i + 1);
    group.add(new THREE.Mesh(scRibbon(sc, lat, lat, 0, WALL_H, 6, wallSkip), wallMat));
    const topB = lat + side * 0.6;
    group.add(new THREE.Mesh(scRibbon(sc, side < 0 ? topB : lat, side < 0 ? lat : topB, WALL_H, WALL_H, 6, wallSkip), wallMat));
    group.add(new THREE.Mesh(scRibbon(sc, topB, topB, 0, WALL_H, 6, wallSkip), wallMat));
  }
  buildNoses(group, track, sc, curbMat);
}

/**
 * The open tip of the island at each end of a shortcut: a rumble-strip surface between the two
 * wall lines up to the nose, and a striped crash cushion across the nose.
 */
function buildNoses(group: THREE.Group, track: Track, sc: Shortcut, curbMat: THREE.Material) {
  const cushionMat = new THREE.MeshStandardMaterial({ map: noseTexture(), roughness: 0.6 });
  const goreMat = (curbMat as THREE.MeshStandardMaterial).clone();
  goreMat.side = THREE.DoubleSide;
  for (const end of ['out', 'in'] as const) {
    const nose = track.nose(sc, end);
    if (!nose) continue;
    // the gore: from the tip (the wall lines cross) to the nose (SC_NOSE apart)
    const strip = nose.rows;
    if (strip.length >= 2) {
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      strip.forEach((r, i) => {
        pos.push(r.p.x, 0.04, r.p.z, r.q.x, 0.04, r.q.z);
        uv.push(0, i * 0.5, 1, i * 0.5);
        if (i < strip.length - 1) {
          const a = i * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const gore = new THREE.Mesh(g, goreMat);
      gore.receiveShadow = true;
      group.add(gore);
    }
    // the cushion across the nose: from the shortcut's wall to the main road's wall
    const last = strip[strip.length - 1];
    const A = new THREE.Vector3(last.p.x, 0, last.p.z);
    const B = new THREE.Vector3(last.q.x, 0, last.q.z);
    const len = A.distanceTo(B);
    if (len < 1) continue;
    const cushion = new THREE.Mesh(new THREE.BoxGeometry(len + 0.6, WALL_H + 0.2, 0.9), cushionMat);
    cushion.position.set((A.x + B.x) / 2, (WALL_H + 0.2) / 2, (A.z + B.z) / 2);
    // the box's x axis along A → B
    cushion.rotation.y = Math.atan2(-(B.z - A.z), B.x - A.x);
    cushion.castShadow = true;
    group.add(cushion);
  }
}

/** yellow and black chevrons of a crash cushion */
function noseTexture() {
  return canvasTexture('nose-cushion', 128, 64, (ctx, w, h) => {
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#111827';
    for (let x = -h; x < w + h; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 16, 0);
      ctx.lineTo(x + 16 + h / 2, h / 2);
      ctx.lineTo(x + 16, h);
      ctx.lineTo(x, h);
      ctx.lineTo(x + h / 2, h / 2);
      ctx.fill();
    }
  });
}

/** A launch ramp: a wedge over part of the road width, steepening towards its lip */
function buildKicker(group: THREE.Group, track: Track, k: Kicker, topMat: THREE.Material, sideMat: THREE.Material) {
  const seg = 12;
  const hAt = (u: number) => k.height * (u * 0.5 + u * u * 0.5);
  const top: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const side: number[] = [];
  const sideIdx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    const L = track.pointAt(k.d + u * k.len, k.lat - k.width / 2);
    const R = track.pointAt(k.d + u * k.len, k.lat + k.width / 2);
    const y = hAt(u) + 0.04;
    top.push(L.x, y, L.z, R.x, y, R.z);
    uv.push(0, u, 1, u);
    // side walls: bottom + top vertex on each edge
    side.push(L.x, 0, L.z, L.x, y, L.z, R.x, 0, R.z, R.x, y, R.z);
    if (i < seg) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      const b = i * 4;
      sideIdx.push(b, b + 1, b + 4, b + 1, b + 5, b + 4, b + 2, b + 3, b + 6, b + 3, b + 7, b + 6);
    }
  }
  // the vertical face at the lip
  const e = seg * 4;
  sideIdx.push(e, e + 1, e + 2, e + 1, e + 3, e + 2);
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(top, 3));
  tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  tg.setIndex(idx);
  tg.computeVertexNormals();
  const topMesh = new THREE.Mesh(tg, topMat);
  topMesh.receiveShadow = true;
  topMesh.castShadow = true;
  group.add(topMesh);
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(side, 3));
  sg.setIndex(sideIdx);
  sg.computeVertexNormals();
  group.add(new THREE.Mesh(sg, sideMat));
}

/** thin boards with warning stripes: the wall closing a shortcut */
function gateTexture(a: string, b: string) {
  return canvasTexture('gate-' + a + b, 256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#f5f5f4';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = a;
    for (let x = -h; x < w + h; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + 20, h);
      ctx.lineTo(x + 20 + h, 0);
      ctx.lineTo(x + h, 0);
      ctx.fill();
    }
    // board seams
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    for (let y = h / 3; y < h; y += h / 3) ctx.fillRect(0, y - 1, w, 2);
    ctx.strokeStyle = b;
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, w - 6, h - 6);
  });
}

/** "»»" sign above a shortcut entrance */
function shortcutSignTexture() {
  return canvasTexture('shortcut-sign', 256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#16a34a';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#ffffff';
    for (let k = 0; k < 3; k++) {
      const x = w / 2 - 60 + k * 44;
      ctx.beginPath();
      ctx.moveTo(x, 14);
      ctx.lineTo(x + 24, h / 2);
      ctx.lineTo(x, h - 14);
      ctx.lineTo(x + 12, h - 14);
      ctx.lineTo(x + 36, h / 2);
      ctx.lineTo(x + 12, 14);
      ctx.fill();
    }
  });
}

/** Oval battle arena: the whole ellipse is a drivable floor surrounded by a curb and a wall */
function buildArena(group: THREE.Group, track: Track, theme: ThemeId) {
  const st = THEME_STYLES[theme];
  const { a, b } = track.oval!;
  const seg = 160;

  // ---------- floor
  const floorTex = canvasTexture('arena-floor-' + theme, 512, 512, (ctx, w, hh) => {
    ctx.fillStyle = st.road;
    ctx.fillRect(0, 0, w, hh);
    for (let i = 0; i < 9000; i++) {
      const v = Math.random() > 0.5 ? 255 : 0;
      ctx.fillStyle = `rgba(${v},${v},${v},${Math.random() * 0.07})`;
      ctx.fillRect(Math.random() * w, Math.random() * hh, 2, 2);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= w; i += 128) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, hh);
      ctx.moveTo(0, i);
      ctx.lineTo(w, i);
      ctx.stroke();
    }
  });
  floorTex.repeat.set(1 / 16, 1 / 16);
  const shape = new THREE.Shape();
  shape.absellipse(0, 0, a, b, 0, Math.PI * 2, false, 0);
  const floorGeo = new THREE.ShapeGeometry(shape, seg);
  floorGeo.rotateX(-Math.PI / 2);
  const floor = new THREE.Mesh(floorGeo, new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.82, metalness: 0.05 }));
  floor.position.y = 0.03;
  floor.receiveShadow = true;
  group.add(floor);

  // painted markings: centre circle, inner oval line and the arena logo
  const lineMat = new THREE.MeshStandardMaterial({ color: st.roadLine, roughness: 0.6, emissive: st.roadEdge, emissiveIntensity: 0.15 });
  const ringAt = (k: number, w: number) => {
    const g = new THREE.RingGeometry(1 - w, 1, seg, 1);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, lineMat);
    m.scale.set(a * k, 1, b * k);
    m.position.y = 0.05;
    m.receiveShadow = true;
    group.add(m);
  };
  ringAt(0.55, 0.012);
  ringAt(0.86, 0.008);
  const circle = new THREE.Mesh(new THREE.RingGeometry(16, 17.2, 64), lineMat);
  circle.rotation.x = -Math.PI / 2;
  circle.position.y = 0.05;
  group.add(circle);
  const logo = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 6.5),
    new THREE.MeshStandardMaterial({ map: bannerTexture('R_M_R  ARENA', 'rgba(0,0,0,0)', '#ffffff'), color: '#cfcfd4', transparent: true, roughness: 0.8, depthWrite: false }),
  );
  logo.rotation.x = -Math.PI / 2;
  logo.position.y = 0.06;
  group.add(logo);

  // ---------- curb band + wall around the ellipse
  const ellipseRibbon = (k0: number, k1: number, y0: number, y1: number, vScale: number) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let dist = 0;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2;
      const cx = Math.cos(t);
      const sz = Math.sin(t);
      if (i > 0) {
        const tp = ((i - 1) / seg) * Math.PI * 2;
        dist += Math.hypot(a * (cx - Math.cos(tp)), b * (sz - Math.sin(tp)));
      }
      pos.push(cx * (a + k0), y0, sz * (b + k0));
      pos.push(cx * (a + k1), y1, sz * (b + k1));
      uv.push(0, dist / vScale, 1, dist / vScale);
    }
    for (let i = 0; i < seg; i++) {
      const j = i * 2;
      idx.push(j, j + 2, j + 1, j + 1, j + 2, j + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const curb = new THREE.Mesh(ellipseRibbon(-CURB_W, 0, 0.08, 0.08, 4), new THREE.MeshStandardMaterial({ map: curbTexture(theme), roughness: 0.6, side: THREE.DoubleSide }));
  curb.receiveShadow = true;
  group.add(curb);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTexture(theme), roughness: 0.7, side: THREE.DoubleSide });
  const wallH = WALL_H * 1.3;
  group.add(new THREE.Mesh(ellipseRibbon(0, 0, 0, wallH, 6), wallMat));
  group.add(new THREE.Mesh(ellipseRibbon(0, 0.7, wallH, wallH, 6), wallMat));
  group.add(new THREE.Mesh(ellipseRibbon(0.7, 0.7, wallH, 0, 6), wallMat));

  // ---------- ground outside
  const gTex = groundTexture(theme).clone();
  gTex.needsUpdate = true;
  gTex.repeat.set(1 / 18, 1 / 18);
  const groundGeo = new THREE.PlaneGeometry(2200, 2200);
  groundGeo.rotateX(-Math.PI / 2);
  // planar UVs in world units so the texture repeat matches the circuits
  const guv = groundGeo.attributes.uv as THREE.BufferAttribute;
  const gp = groundGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < guv.count; i++) guv.setXY(i, gp.getX(i), -gp.getZ(i));
  const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ map: gTex, roughness: 1 }));
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  group.add(ground);

  // ---------- floodlight towers
  const poleMat = new THREE.MeshStandardMaterial({ color: '#3f3f46', metalness: 0.7, roughness: 0.35 });
  const lampMat = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff7d6', emissiveIntensity: 1.8 });
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const x = Math.cos(t) * (a + 14);
    const z = Math.sin(t) * (b + 14);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.8, 26, 10), poleMat);
    pole.position.set(x, 13, z);
    pole.castShadow = true;
    group.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(5, 2.4, 1), lampMat);
    head.position.set(x, 26.5, z);
    head.lookAt(0, 0, 0);
    group.add(head);
  }
}
