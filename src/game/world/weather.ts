/**
 * What falls through the air: rain, snow, petals or leaves. A box of flakes travels with the camera; every
 * flake that leaves it on one side comes back on the other, all worked out by the graphics chip.
 */
import * as THREE from 'three';
import { DECL, lin, type WorldUniforms } from './shared';
import type { WorldStyle } from './style';

const VERT = /* glsl */ `
${DECL}
attribute vec3 seed;
attribute float look;
uniform vec3 uBox, uFall, uMove;
uniform vec2 uSize;
uniform float uFlutter, uStretch;
varying vec2 vAt;
varying float vAlpha, vLook;
void main() {
  vec3 p = seed * uBox + uFall * uTime * (0.8 + 0.4 * look);
  p.xz += uWind.xy * uWind.z * uTime * uFlutter * 2.0;
  p += vec3(sin(uTime * 1.7 + look * 40.0), sin(uTime * 2.3 + look * 70.0) * 0.5, cos(uTime * 1.3 + look * 55.0)) * uFlutter;
  p = mod(p - cameraPosition + uBox * 0.5, uBox) - uBox * 0.5 + cameraPosition;
  vec3 ray = p - cameraPosition;
  float dist = length(ray);
  // no rain in a tunnel
  float open = smoothstep(0.1, 0.4, lightLod(p.xz, 2.0).g);
  vAlpha = open * smoothstep(uBox.x * 0.5, uBox.x * 0.3, dist) * smoothstep(0.8, 3.0, dist);
  vLook = look;
  vAt = position.xy;
  vec4 v = viewMatrix * vec4(p, 1.0);
  if (uStretch > 0.0) {
    // a streak along its way past the camera
    vec3 along = (viewMatrix * vec4(normalize(uFall - uMove * 0.6), 0.0)).xyz;
    vec2 a = normalize(along.xy + 1e-4);
    v.xyz += along * position.y * uSize.y + vec3(-a.y, a.x, 0.0) * position.x * uSize.x;
  } else {
    float t = uTime * 2.0 * (look - 0.5) * 3.0 + look * 30.0;
    float c = cos(t), s = sin(t);
    vec2 q = position.xy * uSize * (uFlutter > 0.0 ? vec2(1.0, 0.45 + 0.55 * abs(sin(uTime * 2.6 + look * 90.0))) : vec2(1.0));
    v.xy += vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  }
  gl_Position = vAlpha < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * v;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColA, uColB;
uniform float uAlpha, uSoft;
varying vec2 vAt;
varying float vAlpha, vLook;
void main() {
  float r = length(vAt);
  float a = smoothstep(1.0, uSoft, r) * vAlpha * uAlpha;
  if (a < 0.01) discard;
  gl_FragColor = vec4(mix(uColA, uColB, vLook), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class WeatherFx {
  readonly mesh: THREE.Mesh | null = null;
  private readonly mat: THREE.ShaderMaterial | null = null;

  constructor(style: WorldStyle, shared: WorldUniforms, amount: number) {
    const kind = style.weather;
    if (kind === 'clear') return;
    const n = Math.round({ rain: 2600, snow: 2200, petals: 420 }[kind] * amount);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(n * 3).map(() => Math.random());
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 3));
    g.setAttribute('look', new THREE.InstancedBufferAttribute(new Float32Array(n).map(() => Math.random()), 1));
    g.instanceCount = n;
    const bright = style.night ? 0.42 : 0.85;
    const c = kind === 'petals' ? style.litter! : ['#ffffff', '#e8f0fa'];
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        ...shared,
        uBox: { value: kind === 'rain' ? new THREE.Vector3(44, 24, 44) : new THREE.Vector3(56, 28, 56) },
        uFall: { value: { rain: new THREE.Vector3(2.5, -24, 1), snow: new THREE.Vector3(0.6, -2.6, 0.4), petals: new THREE.Vector3(0, -1.1, 0) }[kind] },
        uMove: { value: new THREE.Vector3() },
        uSize: { value: { rain: new THREE.Vector2(0.012, 0.55), snow: new THREE.Vector2(0.06, 0.06), petals: new THREE.Vector2(0.15, 0.15) }[kind] },
        uFlutter: { value: kind === 'rain' ? 0 : kind === 'snow' ? 0.5 : 1.2 },
        uStretch: { value: kind === 'rain' ? 1 : 0 },
        uColA: { value: lin(c[0], bright) },
        uColB: { value: lin(c[1], bright) },
        uAlpha: { value: kind === 'rain' ? 0.34 : 0.92 },
        uSoft: { value: kind === 'petals' ? 0.75 : 0.1 },
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
  }

  /** how fast the camera moves (m/s) */
  move(x: number, y: number, z: number) {
    (this.mat?.uniforms.uMove.value as THREE.Vector3 | undefined)?.set(x, y, z);
  }

  dispose() {
    this.mesh?.geometry.dispose();
    this.mat?.dispose();
  }
}
