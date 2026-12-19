/**
 * What all shaders of the scenery share: the light, the haze, the light that was baked onto the ground at
 * the start (bake.ts) and the sky. The scenery has its own small shaders instead of three.js's standard
 * ones: at full screen size on integrated graphics the standard ones took most of every frame.
 */
import * as THREE from 'three';
import type { WorldStyle } from './style';

export interface WorldUniforms {
  [name: string]: THREE.IUniform;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSun: THREE.IUniform<THREE.Vector3>;
  uAmbSky: THREE.IUniform<THREE.Vector3>;
  uAmbGround: THREE.IUniform<THREE.Vector3>;
  uLamp: THREE.IUniform<THREE.Vector3>;
  /** x: haze per metre, y: 1 / the height it thins out over, z: the height it lies at */
  uFog: THREE.IUniform<THREE.Vector3>;
  tSky: THREE.IUniform<THREE.Texture | null>;
  /** from above: r the sun reaches the ground, g the open sky above it, b the light of lamps */
  tLight: THREE.IUniform<THREE.Texture | null>;
  /** the coloured light of signs on the ground */
  tNeon: THREE.IUniform<THREE.Texture | null>;
  /** world x, z to these pictures: (xz - uMap.xy) * uMap.z */
  uMap: THREE.IUniform<THREE.Vector3>;
  uTime: THREE.IUniform<number>;
  uSnow: THREE.IUniform<number>;
  uWet: THREE.IUniform<number>;
  /** where the wind blows to and how strongly */
  uWind: THREE.IUniform<THREE.Vector3>;
  /** how dark the shadows of the clouds are that move over the land (0 = none) */
  uCloud: THREE.IUniform<number>;
  /** 0 … 1: lightning lights up the sky */
  uFlash: THREE.IUniform<number>;
  /** fine structure of every surface (detail.ts) */
  tDetail: THREE.IUniform<THREE.Texture | null>;
}

const c = new THREE.Color();
/** a colour times a power, as linear light */
export const lin = (hex: string, power = 1) => {
  c.set(hex);
  return new THREE.Vector3(c.r * power, c.g * power, c.b * power);
};

export function worldUniforms(s: WorldStyle, waterY: number, map: THREE.Vector3): WorldUniforms {
  return {
    uSunDir: { value: new THREE.Vector3(...s.sunDir).normalize() },
    uSun: { value: lin(s.sun, s.sunPower) },
    uAmbSky: { value: lin(s.ambSky, s.ambSkyPower) },
    uAmbGround: { value: lin(s.ambGround, s.ambGroundPower) },
    // (by day only the lamps of the tunnels are on)
    uLamp: { value: lin(s.lamp, 1.5 * (s.lights || 1)) },
    uFog: { value: new THREE.Vector3(s.fog, 1 / s.fogHeight, waterY) },
    tSky: { value: null },
    tLight: { value: null },
    tNeon: { value: null },
    uMap: { value: map },
    uTime: { value: 0 },
    uSnow: { value: s.snow },
    uWet: { value: s.wet },
    uWind: { value: new THREE.Vector3(0.7, 0.3, 0.3) },
    uCloud: { value: s.night || s.sky.clouds > 0.9 ? 0 : Math.min(0.6, s.sky.clouds * 1.5) },
    uFlash: { value: 0 },
    tDetail: { value: null },
  };
}

/** declarations for every stage */
export const DECL = /* glsl */ `
uniform vec3 uSunDir, uSun, uAmbSky, uAmbGround, uLamp, uFog, uMap, uWind;
uniform float uTime, uSnow, uWet, uCloud, uFlash;
uniform samplerCube tSky;
uniform sampler2D tLight, tNeon, tDetail;
vec3 toLinear(vec3 c) { return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }
vec2 mapUv(vec2 xz) { return (xz - uMap.xy) * uMap.z; }
const vec3 SNOW = vec3(0.84, 0.89, 0.97);
/** beyond the baked map everything lies in the open */
vec3 beyond(vec3 l, vec2 uv) {
  vec2 e = abs(uv - 0.5);
  return mix(l, vec3(1.0, 1.0, 0.0), smoothstep(0.47, 0.498, max(e.x, e.y)));
}
vec3 lightLod(vec2 xz, float lod) {
  vec2 uv = mapUv(xz);
  return beyond(textureLod(tLight, uv, lod).rgb, uv);
}
/** the shadows of the clouds move over the land */
float cloudShade(vec2 xz) {
  return 1.0 - uCloud * smoothstep(0.5, 0.72, textureLod(tDetail, xz * 0.0009 + uWind.xy * uTime * 0.0035, 0.0).a);
}
`;

/** vertex stage: the haze between the camera and a point, coloured like the sky behind it */
export const HAZE = /* glsl */ `
vec4 haze(vec3 p) {
  vec3 ray = p - cameraPosition;
  float dist = length(ray);
  ray /= max(dist, 0.001);
  float h = 0.5 * (max(0.0, cameraPosition.y - uFog.z) + max(0.0, p.y - uFog.z));
  float k = 1.0 - exp(-dist * uFog.x * exp(-h * uFog.y));
  return vec4(textureLod(tSky, vec3(ray.x, max(ray.y, 0.02), ray.z), 4.0).rgb, min(k, 0.97));
}
`;

/** the last lines of every fragment shader: light in `col`, haze in `vFog` */
export const OUT = /* glsl */ `
  gl_FragColor = vec4(min(mix(col, vFog.rgb, vFog.a), vec3(40.0)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
