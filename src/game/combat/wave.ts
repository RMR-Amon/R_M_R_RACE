/**
 * The shock wave of the barge: a ring of violet-white light that runs outwards over the road, strands
 * of energy behind it, fainter rings close to the car and a violet mist inside. It stays with the car
 * that fired it. Fired backwards only the part behind the car is there.
 */
import * as THREE from 'three';
import { COMBAT_RULES as R } from './config';
import { pose, type Grade } from '../pose';
import { NOISE } from './glsl';

/** seconds the ring takes to reach its full size, and how long it lingers then */
const GROW = 0.42;
const FADE = 0.55;
export const WAVE_TIME = GROW + FADE;
/** height of the light standing on the ring (m) */
const WALL = 1.15;

/** the car a wave spreads from, on its slope */
export interface WaveSource extends Grade {
  x: number;
  y: number;
  z: number;
  heading: number;
}

const COMMON = /* glsl */ `
  ${NOISE}
  // the ring runs past the camera that follows the car: thinner there, so it never whites out the screen
  float near(float dist) { return 0.22 + 0.78 * smoothstep(5.0, 13.0, dist); }
  // the part of the circle that is there: everything, or the cone behind the car (z points ahead)
  float part(vec2 p, float back) {
    if (back < 0.5) return 1.0;
    float a = abs(atan(p.x, -p.y));
    return 1.0 - smoothstep(${(R.BARGE.CONE_BACK - 0.14).toFixed(3)}, ${R.BARGE.CONE_BACK.toFixed(3)}, a);
  }`;

const DISC_FRAGMENT = /* glsl */ `
  uniform float time, front, fade, radius, back;
  varying vec2 vP;
  varying float vDist;
  ${COMMON}
  void main() {
    float r = length(vP) * radius;
    float edge = front * radius;
    float d = r - edge;
    if (d > 0.9) discard;
    // energy drifting under the ring
    vec2 q = vP * radius * 0.3;
    vec2 warp = vec2(fbm(q * 1.4 + time * 0.8), fbm(q * 1.4 - time * 0.7 + 9.0)) - 0.5;
    float mist = fbm(q + warp * 2.6 + time * 0.3);
    float veins = pow(clamp(1.0 - abs(mist * 2.0 - 1.0), 0.0, 1.0), 7.0);
    float bend = (mist - 0.5) * 0.7;
    // the front: a white line, strands of light behind it
    float line = exp(-sq((d + bend * 0.35) * 2.9));
    float s1 = exp(-sq((d + 0.75 + bend) * 2.6));
    float s2 = exp(-sq((d + 1.6 + bend * 1.7) * 1.8));
    float skirt = exp(min(0.0, d) * 0.38) * (1.0 - smoothstep(0.0, 0.5, d));
    // fainter rings around the car
    float in1 = exp(-sq((r - edge * 0.47) * 1.9));
    float in2 = exp(-sq((r - edge * 0.34) * 1.5));
    float inside = 1.0 - smoothstep(-0.4, 0.2, d);
    vec3 violet = vec3(0.44, 0.2, 1.0);
    vec3 pale = vec3(0.8, 0.72, 1.0);
    vec3 light = vec3(1.0, 0.97, 1.0) * line * 1.6 + pale * (s1 * 0.75 + s2 * 0.45) + violet * skirt * 0.6
      + pale * (in1 * 0.38 + in2 * 0.24) * inside
      + mix(vec3(0.14, 0.24, 1.0), violet, mist) * inside * (mist * mist * 0.5 + veins * 0.5);
    // the road under the energy is a little darker: the light also reads on a sunny street
    float a = clamp(line * 0.7 + (s1 + s2) * 0.35 + skirt * 0.3 + inside * (0.08 + mist * 0.28), 0.0, 0.75);
    float k = fade * part(vP, back) * near(vDist);
    gl_FragColor = vec4(light * k, a * k);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const WALL_FRAGMENT = /* glsl */ `
  uniform float time, fade, back;
  varying vec2 vP;
  varying float vH;
  varying float vDist;
  ${COMMON}
  void main() {
    float a = atan(vP.x, vP.y);
    float n = noise(vec2(a * 9.0, vH * 2.2 - time * 5.0)) * 0.6 + noise(vec2(a * 23.0, vH * 3.0 - time * 8.0)) * 0.4;
    // (at the edges of the triangles vH can be a little over 1)
    float up = clamp(1.0 - vH, 0.0, 1.0);
    float v = pow(up, 2.6) * (0.35 + 0.95 * n) * fade * part(vP, back) * near(vDist);
    gl_FragColor = vec4(mix(vec3(0.5, 0.26, 1.0), vec3(1.0), pow(up, 6.0) * 0.7) * v * 1.25, v * 0.3);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** geometries shared by all waves (made with the first one of a race, freed with it) */
let shared: { disc: THREE.BufferGeometry; wall: THREE.BufferGeometry } | null = null;

export class ShockWave extends THREE.Group {
  private readonly u = {
    time: { value: 0 },
    /** the ring's radius as a share of the full one */
    front: { value: 0 },
    fade: { value: 1 },
    radius: { value: 1 },
    back: { value: 0 },
  };
  private readonly disc: THREE.Mesh;
  private readonly wall: THREE.Mesh;

  constructor() {
    super();
    if (!shared) {
      const disc = new THREE.RingGeometry(0.001, 1.08, 64, 6);
      disc.rotateX(-Math.PI / 2);
      const wall = new THREE.CylinderGeometry(1, 1, 1, 64, 1, true);
      wall.translate(0, 0.5, 0);
      shared = { disc, wall };
    }
    // light added to the road, which may be darkened a little at the same time
    const opts = { uniforms: this.u, transparent: true, premultipliedAlpha: true, depthWrite: false, side: THREE.DoubleSide } as const;
    this.disc = new THREE.Mesh(
      shared.disc,
      new THREE.ShaderMaterial({
        ...opts,
        vertexShader: /* glsl */ `
          varying vec2 vP;
          varying float vDist;
          void main() {
            vP = position.xz;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vDist = length(mv.xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: DISC_FRAGMENT,
      }),
    );
    this.wall = new THREE.Mesh(
      shared.wall,
      new THREE.ShaderMaterial({
        ...opts,
        vertexShader: /* glsl */ `
          varying vec2 vP;
          varying float vH;
          varying float vDist;
          void main() {
            vP = position.xz;
            vH = position.y;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vDist = length(mv.xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: WALL_FRAGMENT,
      }),
    );
    this.disc.renderOrder = 1;
    this.wall.renderOrder = 3;
    this.add(this.disc, this.wall);
  }

  /** one frame of the wave, `t` seconds after it started; returns the ring's radius while it grows, then 0 */
  show(car: WaveSource, heading: number, radius: number, back: boolean, t: number, time: number): number {
    const k = Math.min(1, t / GROW);
    const front = 0.12 + 0.88 * (1 - (1 - k) ** 2);
    this.position.set(car.x, car.y + 0.18, car.z);
    pose(this, car, heading);
    this.u.time.value = time;
    this.u.front.value = front;
    this.u.radius.value = radius;
    this.u.back.value = back ? 1 : 0;
    const left = t < GROW ? 1 : 1 - (t - GROW) / FADE;
    this.u.fade.value = left * left;
    this.disc.scale.setScalar(radius);
    this.wall.scale.set(front * radius, WALL * (0.6 + 0.4 * left), front * radius);
    return t < GROW ? front * radius : 0;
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
