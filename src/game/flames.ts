/**
 * Fire from the exhaust pipes
 * ---------------------------
 * Every car builder says where its pipes end, which way they point and how wide they are (CarModel.exhausts).
 * The fire is shaped in the shader from exactly these numbers, so it always starts in the mouth of a pipe and
 * goes where the pipe points: up out of the deck of a McLaren Senna, sideways out of the sill of an Aston
 * Martin, straight back out of the two megaphones of a Ford GT40. All pipes of a car are one draw call.
 *
 * A pipe gets four pictures:
 *  - the tongue: a strip along the flame that turns around it towards the camera,
 *  - the same fire seen from its end (the chase camera looks almost straight into the pipes),
 *  - the glare in the mouth,
 *  - the light on the road under it.
 */
import * as THREE from 'three';
import type { Exhaust } from './cars/core';
import type { CarDef } from './types';

export interface FlameLook {
  /** colours at the pipe, in the middle and at the end */
  root: string;
  mid: string;
  tip: string;
  /** length (car units) and width (radii of the pipe) with the nitro on */
  length: number;
  width: number;
  /** how ragged the fire is: 0 a clean jet … 1 torn */
  torn: number;
}

const LOOKS = {
  // turbo rally engines: fuel burns behind the engine (anti-lag), the fire is short, fat and orange
  rally: { root: '#ff9a3c', mid: '#ffc24a', tip: '#e2480c', length: 1.35, width: 3.8, torn: 1 },
  // Group B was famous for flames as long as an arm
  groupB: { root: '#ff8a2a', mid: '#ffb43c', tip: '#cf3208', length: 1.85, width: 4.1, torn: 1 },
  // large engines without a turbo: blue at the pipe, then a long yellow tongue
  big: { root: '#6f96ff', mid: '#ffd36a', tip: '#ff6a12', length: 1.75, width: 3.2, torn: 0.7 },
  // turbo sports cars
  turbo: { root: '#ffb056', mid: '#ffcb5c', tip: '#f0560e', length: 1.6, width: 3.4, torn: 0.8 },
  // Formula 1 engines at 19 000 rpm: short and almost white
  formula: { root: '#8fb2ff', mid: '#ffe6a8', tip: '#ff8426', length: 1.4, width: 3.1, torn: 0.55 },
  // modern hybrids burn lean: a slim blue flame with an orange end
  hybrid: { root: '#4f7dff', mid: '#a9ccff', tip: '#ff7a2a', length: 1.5, width: 3, torn: 0.4 },
  // diesel: dark and sooty
  diesel: { root: '#ff7a22', mid: '#ff9f45', tip: '#a62a0a', length: 1.25, width: 3.5, torn: 1 },
} satisfies Record<string, FlameLook>;

/** the fire of every car: its kind and how long it is compared with the others of that kind */
const FIRE: Record<string, [keyof typeof LOOKS, number]> = {
  polo: ['rally', 0.9],
  impreza: ['rally', 1.1],
  lancer: ['rally', 1.15],
  delta: ['rally', 1.2],
  t16: ['groupB', 0.95],
  quattro: ['groupB', 1.1],
  gtrgt3: ['turbo', 1],
  vantage: ['turbo', 0.9],
  r8lms: ['big', 1],
  gt40: ['big', 1.1],
  p962c: ['turbo', 1.25],
  f1gtr: ['big', 1.1],
  gt1: ['turbo', 1.1],
  clkgtr: ['big', 0.95],
  fxxk: ['big', 1.1],
  essenza: ['big', 1.2],
  sennagtr: ['turbo', 1.05],
  amgone: ['hybrid', 1.1],
  valkyrie: ['big', 1.15],
  r18: ['diesel', 1],
  p919: ['hybrid', 0.95],
  gr010: ['hybrid', 1],
  p963: ['hybrid', 1.1],
  f499p: ['hybrid', 1.05],
  mp44: ['turbo', 1],
  fw14b: ['formula', 1.1],
  f2002: ['formula', 1],
  f2004: ['formula', 1.05],
  w11: ['hybrid', 0.9],
  rb19: ['hybrid', 0.95],
};

/** ids with their own fire (the test compares them with the list of cars) */
export const BURNING = Object.keys(FIRE);

export function flameOf(def: Pick<CarDef, 'id'>): FlameLook {
  const [look, k] = FIRE[def.id] ?? ['big', 1];
  return { ...LOOKS[look], length: LOOKS[look].length * k };
}

/** the shader holds the strength of so many pipes */
const PIPES = 4;

/** kinds of pictures (see above) */
const TONGUE = 0;
const END = 1;
const GLARE = 2;
const ROAD = 3;

function geometryOf(pipes: Exhaust[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const dir: number[] = [];
  const corner: number[] = [];
  const part: number[] = [];
  const index: number[] = [];
  pipes.slice(0, PIPES).forEach((e, k) => {
    for (const kind of [ROAD, GLARE, END, TONGUE]) {
      const n = pos.length / 3;
      // the tongue runs from 0 (mouth) to 1 (tip), the others have their middle at 0
      for (const [x, y] of kind === TONGUE ? [[0, -1], [0, 1], [1, 1], [1, -1]] : [[-1, -1], [-1, 1], [1, 1], [1, -1]]) {
        pos.push(e.at.x, e.at.y, e.at.z);
        dir.push(e.dir.x, e.dir.y, e.dir.z);
        corner.push(x, y);
        part.push(kind, k, e.r);
      }
      index.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDir', new THREE.Float32BufferAttribute(dir, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3));
  g.setIndex(index);
  return g;
}

const VERT = /* glsl */ `
attribute vec3 aDir;
attribute vec2 aCorner;
attribute vec3 aPart;
uniform float uTime, uLength, uWidth;
uniform vec4 uFire;
varying vec2 vAt;
varying float vKind, vFire, vSeed, vInto, vUp;
void main() {
  float fire = aPart.y < 0.5 ? uFire.x : aPart.y < 1.5 ? uFire.y : aPart.y < 2.5 ? uFire.z : uFire.w;
  vKind = aPart.x; vFire = fire; vAt = aCorner; vSeed = aPart.y * 7.31 + 1.7; vInto = 0.0; vUp = 1.0;
  if (fire < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float scale = length(modelViewMatrix[1].xyz);
  vec3 mouth = (modelViewMatrix * vec4(position, 1.0)).xyz;
  vec3 axis = normalize((modelViewMatrix * vec4(aDir, 0.0)).xyz);
  float r = aPart.z * scale;
  // small pipes (wastegates) have small flames; the fire beats with the engine
  float beat = 0.88 + 0.08 * sin(uTime * 67.0 + vSeed) + 0.06 * sin(uTime * 113.0 + vSeed * 3.0);
  float len = uLength * scale * clamp(0.3 + aPart.z * 14.0, 0.5, 1.15) * (0.2 + 0.8 * fire) * beat;
  float wid = r * uWidth * (0.7 + 0.3 * fire);
  vInto = abs(dot(axis, normalize(mouth)));
  vec3 p;
  if (vKind < 0.5) {
    vec3 side = cross(axis, normalize(mouth + axis * len * 0.4));
    side /= max(length(side), 0.02);
    // the fire starts inside the pipe
    p = mouth + axis * (aCorner.x * len - r * 0.6) + side * aCorner.y * wid;
  } else if (vKind < 1.5) {
    p = mouth + axis * len * 0.3 + vec3(aCorner * wid * 1.4, 0.0);
  } else if (vKind < 2.5) {
    p = mouth + axis * r * 2.0 + vec3(aCorner * (r * 6.0 + 0.1 * scale) * (0.6 + 0.4 * fire), 0.0);
    // a little closer to the camera: the bumper does not cut it off along a line
    p -= normalize(mouth) * r * 2.0;
  } else {
    vec3 g = position + aDir * uLength * 0.5;
    // pipes high on the car light the road less
    vFire *= clamp(1.3 - position.y, 0.25, 1.0);
    g.y = 0.035;
    g.xz += aCorner * vec2(0.85, 1.15);
    p = (modelViewMatrix * vec4(g, 1.0)).xyz;
  }
  // height above the road (the light on the road itself has none)
  if (vKind < 2.5) vUp = dot(p - modelViewMatrix[3].xyz, modelViewMatrix[1].xyz) / (scale * scale);
  gl_Position = projectionMatrix * vec4(p, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uTime, uTorn, uGround;
uniform vec3 uRoot, uMid, uTip;
varying vec2 vAt;
varying float vKind, vFire, vSeed, vInto, vUp;
float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
/** the colour of fire that is this hot (0 … 1) */
vec3 ramp(float heat) {
  vec3 c = uTip * smoothstep(0.0, 0.35, heat);
  c = mix(c, uMid, smoothstep(0.28, 0.68, heat));
  return mix(c, vec3(1.0, 0.97, 0.9), smoothstep(0.68, 1.0, heat));
}
void main() {
  vec3 c;
  float a = 0.0;
  if (vKind < 0.5) {
    float u = vAt.x, v = vAt.y;
    // clouds of burning gas run down the tongue
    float n1 = noise(vec2(u * 3.0 - uTime * 13.0, v * 1.6 + vSeed));
    float n2 = noise(vec2(u * 8.0 - uTime * 23.0, v * 4.0 - vSeed * 2.0));
    float n = n1 * 0.62 + n2 * 0.38 - 0.5;
    float w = mix(0.36, 1.0, smoothstep(0.0, 0.3, u)) * pow(max(0.0, 1.0 - u), 0.5);
    w *= 1.0 + n * uTorn * (0.3 + u * 1.2);
    float q = abs(v + (n1 - 0.5) * uTorn * u * 0.6) / max(w, 0.02);
    // towards the end the fire tears into rags
    float rags = mix(1.0, smoothstep(0.3, 0.62, n1 * 0.55 + n2 * 0.45), uTorn * smoothstep(0.35, 0.9, u));
    float body = smoothstep(1.0, 0.1, q) * smoothstep(1.0, 0.5, u + n * uTorn * 0.7) * rags;
    float heat = body * (1.12 - 0.9 * u);
    c = ramp(heat);
    // the cone at the pipe
    float cone = smoothstep(0.34, 0.02, u) * smoothstep(0.5, 0.1, abs(v));
    c = mix(c, uRoot * 1.15, cone * 0.6 * step(0.001, body));
    // cooling gas only glows: no dark rim in front of a bright road
    a = smoothstep(0.04, 0.5, heat);
    // seen from the end the strip has no width
    float fade = smoothstep(0.99, 0.86, vInto);
    c *= fade; a *= 0.62 * fade;
  } else if (vKind < 1.5) {
    float n = noise(vAt * 2.6 + vec2(uTime * 9.0, vSeed)) - 0.5;
    float m = noise(vAt * 6.0 - vec2(vSeed, uTime * 17.0)) - 0.5;
    float body = smoothstep(1.0, 0.0, length(vAt) * (1.12 + (n + m * 0.5) * uTorn)) * smoothstep(1.0, 0.8, max(abs(vAt.x), abs(vAt.y)));
    c = ramp(body * 1.1);
    a = smoothstep(0.1, 0.6, body);
    float fade = smoothstep(0.5, 0.95, vInto);
    c *= fade; a *= 0.55 * fade;
  } else if (vKind < 2.5) {
    float d = max(0.0, 1.0 - length(vAt));
    c = mix(uTip, uMid, 0.35 + 0.4 * d) * d * d * 0.62 * vFire;
  } else {
    float d = max(0.0, 1.0 - length(vAt));
    c = mix(uTip, uMid, 0.4) * d * d * 0.42 * uGround * vFire;
  }
  // the road would cut the pictures off along a line: they fade out above it
  float low = mix(1.0, smoothstep(0.0, 0.14, vUp), uGround);
  c *= low; a *= low;
  gl_FragColor = vec4(c, a);
}`;

/** colours go to the screen as they are written (the picture already holds screen colours, see post.ts) */
const ink = (c: string) => new THREE.Color().setStyle(c, THREE.LinearSRGBColorSpace);

/** the fire of one car; hang `mesh` into the body of the model */
export class Flames {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly count: number;
  /** nitro fire (0..1) and the shots of the pipes */
  private burn = 0;
  private readonly shots = [0, 0, 0, 0];

  constructor(pipes: Exhaust[], look: FlameLook) {
    this.count = Math.min(PIPES, pipes.length);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uTime: { value: 0 },
        uFire: { value: new THREE.Vector4() },
        uLength: { value: look.length },
        uWidth: { value: look.width },
        uTorn: { value: look.torn },
        uGround: { value: 1 },
        uRoot: { value: ink(look.root) },
        uMid: { value: ink(look.mid) },
        uTip: { value: ink(look.tip) },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      // covers the background a little, so fire stays visible on a bright road
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geometryOf(pipes), this.mat);
    this.mesh.name = 'fire';
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    // after the windows (2) and before the shield (4)
    this.mesh.renderOrder = 3;
  }

  /** a shot in the exhaust (gear change, throttle closed): one of the pipes spits, sometimes the others too */
  shot(strength: number) {
    if (!this.count) return;
    const main = Math.floor(Math.random() * this.count);
    for (let i = 0; i < this.count; i++) {
      const k = i === main ? 1 : Math.random() < 0.5 ? 0.35 + Math.random() * 0.5 : 0;
      this.shots[i] = Math.max(this.shots[i], Math.min(1.15, strength * k * 1.1));
    }
  }

  /** `nitro` 0..1, `ground` 1 on the road … 0 in the air */
  update(nitro: number, ground: number, dt: number, time: number) {
    // the fire shoots out and dies down a little slower
    this.burn += (nitro - this.burn) * (1 - Math.exp(-dt * (nitro > this.burn ? 26 : 11)));
    if (this.burn < 0.01) this.burn = 0;
    const v = this.mat.uniforms.uFire.value as THREE.Vector4;
    let top = 0;
    for (let i = 0; i < this.count; i++) {
      const f = Math.max(this.burn * (0.86 + Math.random() * 0.2), this.shots[i]);
      v.setComponent(i, f);
      top = Math.max(top, f);
      this.shots[i] *= Math.exp(-dt * 13);
      if (this.shots[i] < 0.06) this.shots[i] = 0;
    }
    this.mesh.visible = top > 0.01;
    if (!this.mesh.visible) return;
    this.mat.uniforms.uTime.value = time % 100;
    this.mat.uniforms.uGround.value = ground;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
