/**
 * The energy shell of a car: a smooth surface wrapped evenly around its body. The shield draws it as
 * white glass with a bright rim and waves running from the roof down to the road; the rear shield
 * shows only its rear half. After a shock wave or a shock field electric arcs crawl over the same
 * surface.
 *
 * The surface is measured from the car's own geometry: the car is cut into slices along its length,
 * every slice gets its convex outline, the outlines are smoothed from slice to slice and moved out a
 * little. So a Formula 1 car gets a low arrow, a rally car a tall box, and both are closed and even.
 */
import * as THREE from 'three';
import type { CarModel } from './cars/core';

/** gap between the car and its shell (car units) */
const GAP = 0.17;
const SLICES = 34;
/** outline points of a slice: from the road on one side over the roof to the road on the other */
const ARC = 34;
/** share of an outline's points that form its lower edge on each side, from the widest point down to the road */
const FOOT = 5;
/** the directions below the horizontal (rad) that count for the width of the sides */
const DROP = 0.45;
/** height of the point the outlines are measured from */
const CORE_Y = 0.34;
/** directions the convex outline is measured in */
const DIRS = 40;

export interface Shell {
  geometry: THREE.BufferGeometry;
  /** height of the roof / half the length of the shell (the shaders run along them) */
  top: number;
  half: number;
}

export function buildShell(model: CarModel): Shell {
  const v = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const inv = new THREE.Matrix4();
  model.body.updateWorldMatrix(true, true);
  inv.copy(model.body.matrixWorld).invert();
  // ---- the car's points, in body space
  const pts: number[] = [];
  let z0 = Infinity;
  let z1 = -Infinity;
  model.body.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const pos = mesh.geometry?.attributes?.position;
    if (!mesh.isMesh || !pos || mesh.name === 'far' || mesh.name === 'tiny' || mesh.name === 'caster') return;
    m.multiplyMatrices(inv, mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(m);
      pts.push(v.x, v.y, v.z);
      if (v.z < z0) z0 = v.z;
      if (v.z > z1) z1 = v.z;
    }
  });
  if (!(z1 > z0)) {
    z0 = -model.length / 2;
    z1 = model.length / 2;
  }
  // ---- how far every slice reaches in each direction (both sides alike: the shell is symmetric)
  const cosD: number[] = [];
  const sinD: number[] = [];
  for (let k = 0; k <= DIRS; k++) {
    // -DROP (down and out) … π/2 (straight up)
    const a = -DROP + ((Math.PI / 2 + DROP) * k) / DIRS;
    cosD.push(Math.cos(a));
    sinD.push(Math.sin(a));
  }
  const reach = new Float32Array(SLICES * (DIRS + 1)).fill(-1);
  const step = (z1 - z0) / (SLICES - 1);
  for (let i = 0; i < pts.length; i += 3) {
    const x = Math.abs(pts[i]);
    const y = pts[i + 1] - CORE_Y;
    const s = Math.round((pts[i + 2] - z0) / step) * (DIRS + 1);
    for (let k = 0; k <= DIRS; k++) {
      const h = x * cosD[k] + y * sinD[k];
      if (h > reach[s + k]) reach[s + k] = h;
    }
  }
  // gaps in the geometry (long flat panels): take over the neighbours, then smooth along the car
  const W = DIRS + 1;
  const wide = new Float32Array(reach.length);
  for (let s = 0; s < SLICES; s++)
    for (let k = 0; k < W; k++) {
      let h = 0.12;
      for (let o = -2; o <= 2; o++) {
        const n = s + o;
        if (n >= 0 && n < SLICES) h = Math.max(h, reach[n * W + k] - Math.abs(o) * 0.035);
      }
      wide[s * W + k] = h;
    }
  const KERNEL = [0.06, 0.12, 0.2, 0.24, 0.2, 0.12, 0.06];
  const smooth = new Float32Array(reach.length);
  for (let s = 0; s < SLICES; s++)
    for (let k = 0; k < W; k++) {
      let h = 0;
      for (let o = -3; o <= 3; o++) h += KERNEL[o + 3] * wide[Math.min(SLICES - 1, Math.max(0, s + o)) * W + k];
      smooth[s * W + k] = h + GAP;
    }
  /** distance of the convex outline of slice s from its core, at angle a (0 = sideways, π/2 = up) */
  const radius = (s: number, a: number) => {
    let r = Infinity;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let k = 0; k < W; k++) {
      const c = cosD[k] * ca + sinD[k] * sa;
      if (c > 0.15) r = Math.min(r, smooth[s * W + k] / c);
      // the other side of the car, mirrored
      const c2 = -cosD[k] * ca + sinD[k] * sa;
      if (c2 > 0.15) r = Math.min(r, smooth[s * W + k] / c2);
    }
    return r;
  };
  // ---- rings: rounded ends, the slices between them
  const CAPS = 6;
  const capLen = 0.42;
  const rings: { z: number; s: number; k: number }[] = [];
  for (let i = 0; i < CAPS; i++) {
    const a = (i / CAPS) * (Math.PI / 2);
    rings.push({ z: z0 - capLen * Math.cos(a), s: 0, k: Math.sin(a) });
  }
  for (let s = 0; s < SLICES; s++) rings.push({ z: z0 + step * s, s, k: 1 });
  for (let i = CAPS - 1; i >= 0; i--) {
    const a = (i / CAPS) * (Math.PI / 2);
    rings.push({ z: z1 + capLen * Math.cos(a), s: SLICES - 1, k: Math.sin(a) });
  }
  const row = ARC + 1;
  const pos = new Float32Array(rings.length * row * 3);
  let top = 0;
  rings.forEach((r, i) => {
    // height of the widest point: the rounded ends close towards it
    const mid = CORE_Y * (0.6 + 0.4 * r.k);
    const wide = radius(r.s, 0) * r.k;
    for (let j = 0; j <= ARC; j++) {
      const o = (i * row + j) * 3;
      const foot = j < FOOT ? 1 - j / FOOT : j > ARC - FOOT ? (j - ARC + FOOT) / FOOT : 0;
      if (foot > 0) {
        // the sides go straight down and round in a little just above the road
        const turn = foot * (Math.PI / 2);
        pos[o] = (j < FOOT ? 1 : -1) * wide * (1 - 0.14 * (1 - Math.cos(turn)));
        pos[o + 1] = mid - (mid - 0.05) * Math.sin(turn) * r.k;
      } else {
        const a = (Math.PI * (j - FOOT)) / (ARC - 2 * FOOT);
        const d = radius(r.s, a > Math.PI / 2 ? Math.PI - a : a) * r.k;
        pos[o] = Math.cos(a) * d;
        pos[o + 1] = mid + Math.sin(a) * d;
      }
      pos[o + 2] = r.z;
      if (pos[o + 1] > top) top = pos[o + 1];
    }
  });
  const idx: number[] = [];
  for (let i = 0; i < rings.length - 1; i++)
    for (let j = 0; j < ARC; j++) {
      const a = i * row + j;
      idx.push(a, a + 1, a + row, a + row, a + 1, a + row + 1);
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  // the first and the last ring are single points: their normals point straight back / ahead
  const normal = geometry.attributes.normal as THREE.BufferAttribute;
  for (let j = 0; j < row; j++) {
    normal.setXYZ(j, 0, 0, -1);
    normal.setXYZ((rings.length - 1) * row + j, 0, 0, 1);
  }
  geometry.computeBoundingSphere();
  return { geometry, top, half: (z1 - z0) / 2 + capLen };
}

// ------------------------------------------------------------------------------------------ materials

const VERTEX = /* glsl */ `
  varying vec3 vN;
  varying vec3 vView;
  varying vec3 vP;
  void main() {
    vP = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;

export interface ShieldUniforms {
  [k: string]: THREE.IUniform;
  time: { value: number };
  /** overall strength 0..1 */
  power: { value: number };
  /** 0 → 1 while the shield closes from the roof to the road */
  reveal: { value: number };
  /** 1 right after something hit the shield */
  flash: { value: number };
  /** 1: only the rear half (the barrier against attacks from behind) */
  rear: { value: number };
}

/** white glass: clear in the middle, a bright rim, waves running down the sides */
export function shieldMaterial(shell: Shell) {
  const uniforms: ShieldUniforms = {
    time: { value: 0 },
    power: { value: 1 },
    reveal: { value: 1 },
    flash: { value: 0 },
    rear: { value: 0 },
    top: { value: shell.top },
    halfLength: { value: shell.half },
  };
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform float time, power, reveal, flash, rear, top;
      uniform float halfLength;
      varying vec3 vN;
      varying vec3 vView;
      varying vec3 vP;
      void main() {
        float f = 1.0 - abs(dot(normalize(vN), normalize(vView)));
        float rim = f * f * f;
        float h = vP.y / top;
        // the shield closes downwards when it goes up: nothing below its edge yet
        float edge = 1.08 - reveal * 1.2;
        if (h < edge) discard;
        float closing = (1.0 - smoothstep(0.0, 0.16, h - edge)) * (1.0 - smoothstep(0.85, 1.0, reveal));
        // waves: a sharp front moving down, its light fading out above it
        float bend = 0.05 * sin(vP.z * 2.1 + time * 1.7) + 0.03 * sin(vP.x * 4.3 - time * 2.3);
        float w = fract(h * 0.85 + bend + time * 0.8);
        float wave = smoothstep(0.0, 0.02, w) * pow(1.0 - w, 5.0);
        float w2 = fract(h * 2.6 + bend * 2.0 + time * 1.5);
        float ripple = smoothstep(0.0, 0.08, w2) * pow(1.0 - w2, 3.0);
        float a = 0.02 + rim * 0.95 + wave * (0.12 + 0.55 * f) + ripple * (0.02 + 0.14 * f) + closing * 0.9 + flash * (0.2 + 0.6 * f);
        if (rear > 0.5) {
          // the barrier: the rear half, its front edge a bright line
          float z = vP.z / halfLength;
          a *= 1.0 - smoothstep(-0.12, 0.02, z);
          a += (1.0 - smoothstep(0.0, 0.035, abs(z + 0.13))) * 0.55;
        }
        a = clamp(a * power, 0.0, 0.96);
        gl_FragColor = vec4(vec3(1.0 + rim * 0.9 + wave * 0.45 + closing + flash * 0.8), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
  });
}

/** electric arcs: thin bright lines that jump over the surface many times a second */
export function arcMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, power: { value: 0 }, color: { value: new THREE.Color('#b06cff') } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform float time, power;
      uniform vec3 color;
      varying vec3 vN;
      varying vec3 vView;
      varying vec3 vP;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec3 x) {
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      void main() {
        float tick = floor(time * 16.0);
        vec3 jump = vec3(fract(tick * 0.37) * 23.0, fract(tick * 0.71) * 31.0, fract(tick * 0.53) * 19.0);
        float bend = noise(vP * 5.0 + jump);
        float a = abs(noise(vP * 2.1 + bend * 0.9 + jump) - 0.5);
        float b = abs(noise(vP * 3.7 + bend * 0.7 + jump.zxy) - 0.5);
        float line = (1.0 - smoothstep(0.0, 0.03, a)) + 0.7 * (1.0 - smoothstep(0.0, 0.022, b));
        float halo = (1.0 - smoothstep(0.0, 0.13, a)) * 0.35;
        float f = 1.0 - abs(dot(normalize(vN), normalize(vView)));
        float v = (line + halo + f * f * 0.25) * power;
        gl_FragColor = vec4(mix(color, vec3(1.0), clamp(line * 0.6, 0.0, 0.8)) * v * 1.7, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
}
