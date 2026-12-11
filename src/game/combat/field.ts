/**
 * A shock field on the road: while it charges, its outline blinks (time to steer around it), then
 * lightning runs over the road inside the ring and a low curtain of light stands on its edge.
 */
import * as THREE from 'three';
import { NOISE } from './glsl';
import { ABILITY_INFO } from './info';

/** height of the light on the edge (m) */
const WALL = 1.7;

const DISC_FRAGMENT = /* glsl */ `
  uniform float time, live, fade, radius, seed;
  uniform vec3 color;
  varying vec2 vP;
  ${NOISE}
  // a net of thin bright lines that jumps to another shape many times a second
  float bolts(vec2 p, float tick) {
    vec2 j = vec2(fract(tick * 0.37) * 23.0, fract(tick * 0.71) * 31.0) + seed;
    float bend = noise(p * 1.9 + j) * 1.1;
    float a = abs(noise(p * 0.62 + bend * 0.75 + j) - 0.5);
    float b = abs(noise(p * 1.15 + bend * 0.5 + j.yx) - 0.5);
    return exp(-a * 46.0) + exp(-b * 60.0) * 0.6 + exp(-a * 9.0) * 0.16;
  }
  void main() {
    float r = length(vP);
    if (r > 1.0) discard;
    float d = (1.0 - r) * radius;
    float edge = exp(-d * 2.6) + exp(-sq((d - 0.9) * 2.6)) * 0.45;
    float t = time * 13.0;
    // two shapes overlap, so the net flickers instead of switching
    float k = fract(t);
    float net = bolts(vP * radius, floor(t)) * (1.0 - k) + bolts(vP * radius, floor(t) + 1.0) * k;
    float blink = live > 0.5 ? 1.0 : 0.35 + 0.65 * step(0.0, sin(time * 18.0));
    float v = edge * blink * (0.55 + 0.45 * live) + net * live * (0.55 + 0.45 * r);
    vec3 light = mix(color, vec3(1.0), clamp(v * 0.55, 0.0, 0.85)) * v * 1.35 + color * (0.05 + 0.13 * live);
    gl_FragColor = vec4(light * fade, clamp(v * 0.5 + 0.1 + 0.14 * live, 0.0, 0.7) * fade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const WALL_FRAGMENT = /* glsl */ `
  uniform float time, live, fade, seed;
  uniform vec3 color;
  varying vec2 vP;
  varying float vH;
  ${NOISE}
  void main() {
    float up = clamp(1.0 - vH, 0.0, 1.0);
    float a = atan(vP.x, vP.y) * 6.0 + seed;
    float n = noise(vec2(a, vH * 3.0 - time * 4.0)) * 0.6 + noise(vec2(a * 2.7, vH * 5.0 - time * 7.0)) * 0.4;
    float spark = exp(-abs(noise(vec2(a * 0.9 + floor(time * 13.0) * 3.7, vH * 2.0)) - 0.5) * 42.0) * live;
    float blink = live > 0.5 ? 1.0 : 0.3 * step(0.0, sin(time * 18.0));
    float v = (up * up * (0.2 + 0.55 * n) + spark * up * 0.8) * blink * fade;
    gl_FragColor = vec4(mix(color, vec3(1.0), clamp(spark, 0.0, 0.8)) * v * 1.3, v * 0.25);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

let shared: { disc: THREE.BufferGeometry; wall: THREE.BufferGeometry } | null = null;

export class ShockFieldFx extends THREE.Group {
  private readonly u = {
    time: { value: 0 },
    /** 0 while it warns, 1 when it is dangerous */
    live: { value: 0 },
    fade: { value: 1 },
    radius: { value: 1 },
    seed: { value: Math.random() * 40 },
    color: { value: new THREE.Color(ABILITY_INFO.shock.color) },
  };
  private readonly disc: THREE.Mesh;
  private readonly wall: THREE.Mesh;

  constructor() {
    super();
    if (!shared) {
      const disc = new THREE.CircleGeometry(1, 40);
      disc.rotateX(-Math.PI / 2);
      const wall = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true);
      wall.translate(0, 0.5, 0);
      shared = { disc, wall };
    }
    const opts = { uniforms: this.u, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide } as const;
    const vertex = /* glsl */ `
      varying vec2 vP;
      varying float vH;
      void main() {
        vP = position.xz;
        vH = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`;
    this.disc = new THREE.Mesh(shared.disc, new THREE.ShaderMaterial({ ...opts, vertexShader: vertex, fragmentShader: DISC_FRAGMENT }));
    this.wall = new THREE.Mesh(shared.wall, new THREE.ShaderMaterial({ ...opts, vertexShader: vertex, fragmentShader: WALL_FRAGMENT }));
    this.disc.renderOrder = 1;
    this.wall.renderOrder = 3;
    this.add(this.disc, this.wall);
  }

  show(x: number, y: number, z: number, radius: number, live: boolean, fade: number, time: number) {
    this.position.set(x, y + 0.14, z);
    this.u.time.value = time;
    this.u.live.value = live ? 1 : 0;
    this.u.fade.value = fade;
    this.u.radius.value = radius;
    this.disc.scale.setScalar(radius);
    this.wall.scale.set(radius, WALL, radius);
  }

  dispose() {
    (this.disc.material as THREE.Material).dispose();
    (this.wall.material as THREE.Material).dispose();
  }

  static disposeShared() {
    shared?.disc.dispose();
    shared?.wall.dispose();
    shared = null;
  }
}
