/**
 * The light of everything that does not move, worked out once at the start, seen from above: where the sun
 * reaches the ground, how much of the sky is open above it, and the patches of light under lamps and signs.
 */
import * as THREE from 'three';
import type { Lamp } from './lights';

const FULL = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const SEEN = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tHeight;
uniform highp sampler2D tDepth;
uniform mat4 uMat;
uniform vec3 uArea, uGain;
uniform float uBias, uBlur;
void main() {
  vec2 xz = uArea.xy + vUv / uArea.z;
  vec3 p = (uMat * vec4(xz.x, texture(tHeight, vUv).r + 0.12, xz.y, 1.0)).xyz;
  float s = 0.0;
  for (int i = -2; i <= 2; i++) for (int k = -2; k <= 2; k++) s += step(p.z - uBias, texture(tDepth, p.xy + vec2(i, k) * uBlur).r);
  gl_FragColor = vec4(uGain * s / 25.0, 1.0);
}`;

const SPOT_VERT = /* glsl */ `
attribute vec3 spot;
varying vec2 vAt;
varying vec3 vCol;
attribute vec3 tone;
uniform vec3 uArea;
void main() {
  vAt = position.xy;
  vCol = tone;
  gl_Position = vec4(((spot.xy + position.xy * spot.z) - uArea.xy) * uArea.z * 2.0 - 1.0, 0.0, 1.0);
}`;

const SPOT_FRAG = /* glsl */ `
varying vec2 vAt;
varying vec3 vCol;
void main() {
  float r = min(length(vAt), 1.0);
  float f = 1.0 - r * r;
  gl_FragColor = vec4(vCol * f * f, 1.0);
}`;

const COPY = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tMap;
void main() { gl_FragColor = texture(tMap, vUv); }`;

const SKY_DIRS = 14;

export class Bake {
  readonly light: THREE.WebGLRenderTarget;
  readonly neon: THREE.WebGLRenderTarget;
  /** x and z of the corner of the pictures, 1 / their size */
  readonly area: THREE.Vector3;
  /** a small copy for the cars: 4 bytes per point */
  readonly small = new Uint8Array(256 * 256 * 4);

  constructor(
    private readonly size: number,
    private readonly half: number,
  ) {
    this.area = new THREE.Vector3(-half, -half, 1 / (half * 2));
    const pars = { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false };
    this.light = new THREE.WebGLRenderTarget(size, size, { ...pars, anisotropy: 4 });
    this.neon = new THREE.WebGLRenderTarget(1024, 1024, { ...pars, type: THREE.HalfFloatType });
  }

  /** `ground`: what the light falls on; `things`: what can be in its way (both with their baking materials) */
  run(renderer: THREE.WebGLRenderer, ground: THREE.Scene, things: THREE.Scene, sun: THREE.Vector3, lamps: Lamp[]) {
    const { size, half, area } = this;
    const before = { tone: renderer.toneMapping, auto: renderer.autoClear, target: renderer.getRenderTarget(), color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0, 0);
    const trash: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => {
      trash.push(x);
      return x;
    };
    // heights
    const hs = Math.min(2048, size);
    const height = keep(new THREE.WebGLRenderTarget(hs, hs, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
    const top = new THREE.OrthographicCamera(-half, half, -half, half, 1, 2000);
    top.position.set(0, 1500, 0);
    top.up.set(0, 0, 1);
    top.lookAt(0, 0, 0);
    // (seen from above x runs against the picture: turn it round, so that it grows to the right)
    top.left = half;
    top.right = -half;
    top.top = half;
    top.bottom = -half;
    top.updateProjectionMatrix();
    renderer.setRenderTarget(height);
    renderer.autoClear = true;
    renderer.render(ground, top);

    const raw = keep(new THREE.WebGLRenderTarget(size, size, { depthBuffer: false }));
    const quadGeo = keep(new THREE.BufferGeometry());
    quadGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const seen = keep(
      new THREE.ShaderMaterial({
        vertexShader: FULL,
        fragmentShader: SEEN,
        uniforms: { tHeight: { value: height.texture }, tDepth: { value: null }, uMat: { value: new THREE.Matrix4() }, uArea: { value: area }, uGain: { value: new THREE.Vector3() }, uBias: { value: 0 }, uBlur: { value: 0 } },
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        depthTest: false,
        depthWrite: false,
      }),
    );
    const quad = new THREE.Mesh(quadGeo, seen);
    quad.frustumCulled = false;
    const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    renderer.setRenderTarget(raw);
    renderer.clear();

    const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    const from = (dir: THREE.Vector3, res: number, gain: THREE.Vector3, blur: number) => {
      const depth = new THREE.DepthTexture(res, res, THREE.UnsignedIntType);
      const rt = new THREE.WebGLRenderTarget(res, res, { depthTexture: depth });
      depth.minFilter = depth.magFilter = THREE.NearestFilter;
      const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 3000);
      cam.position.copy(dir).multiplyScalar(1400);
      if (Math.abs(dir.y) > 0.99) cam.up.set(0, 0, 1);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      // as tight as the part of the map with the track allows
      const inner = half * 0.92;
      const v = new THREE.Vector3();
      let w = 0;
      let h = 0;
      for (const x of [-inner, inner])
        for (const z of [-inner, inner]) {
          v.set(x, 0, z).applyMatrix4(cam.matrixWorldInverse);
          w = Math.max(w, Math.abs(v.x));
          h = Math.max(h, Math.abs(v.y));
        }
      cam.left = -w;
      cam.right = w;
      cam.top = h + 40;
      cam.bottom = -h - 10;
      cam.updateProjectionMatrix();
      renderer.setRenderTarget(rt);
      renderer.autoClear = true;
      renderer.render(things, cam);
      const u = seen.uniforms;
      u.tDepth.value = depth;
      (u.uMat.value as THREE.Matrix4).copy(bias).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
      (u.uGain.value as THREE.Vector3).copy(gain);
      u.uBias.value = (0.25 + 0.5 * blur) / 3000;
      u.uBlur.value = blur / res;
      renderer.autoClear = false;
      renderer.setRenderTarget(raw);
      renderer.render(quad, flat);
      rt.dispose();
      depth.dispose();
    };
    from(sun, size, new THREE.Vector3(1, 0, 0), 0.7);
    for (let i = 0; i < SKY_DIRS; i++) {
      // evenly over the sky, more from above
      const y = Math.sqrt(1 - (i + 0.5) / SKY_DIRS) * 0.93 + 0.07;
      const a = i * 2.39996;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      from(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize(), 1024, new THREE.Vector3(0, 1 / SKY_DIRS, 0), 1.2);
    }

    // lamps into the third channel, coloured light into its own picture
    const spots = (list: Lamp[], tone: (l: Lamp) => [number, number, number]) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((l) => [l.x, l.z, l.r])), 3));
      g.setAttribute('tone', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(tone)), 3));
      g.instanceCount = list.length;
      const m = new THREE.ShaderMaterial({ vertexShader: SPOT_VERT, fragmentShader: SPOT_FRAG, uniforms: { uArea: { value: area } }, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      if (list.length) renderer.render(mesh, flat);
      g.dispose();
      m.dispose();
    };
    renderer.autoClear = false;
    spots(lamps.filter((l) => !l.color), (l) => [0, 0, l.power]);
    renderer.setRenderTarget(this.neon);
    renderer.clear();
    const c = new THREE.Color();
    spots(lamps.filter((l) => l.color), (l) => {
      c.set(l.color!);
      return [c.r * l.power, c.g * l.power, c.b * l.power];
    });

    const copy = keep(new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader: COPY, uniforms: { tMap: { value: raw.texture } }, depthTest: false }));
    quad.material = copy;
    raw.texture.minFilter = THREE.LinearFilter;
    renderer.setRenderTarget(this.light);
    renderer.render(quad, flat);
    const tiny = keep(new THREE.WebGLRenderTarget(256, 256, { depthBuffer: false }));
    copy.uniforms.tMap.value = this.light.texture;
    renderer.setRenderTarget(tiny);
    renderer.render(quad, flat);
    renderer.readRenderTargetPixels(tiny, 0, 0, 256, 256, this.small);

    for (const t of trash) t.dispose();
    renderer.toneMapping = before.tone;
    renderer.autoClear = before.auto;
    renderer.setClearColor(before.color, before.alpha);
    renderer.setRenderTarget(before.target);
  }

  /** sun, sky and lamps (0 … 1) at a place */
  at(x: number, z: number, out: { sun: number; sky: number; lamp: number }) {
    const i = Math.max(0, Math.min(255, Math.floor((x - this.area.x) * this.area.z * 256)));
    const k = Math.max(0, Math.min(255, Math.floor((z - this.area.y) * this.area.z * 256)));
    const o = (k * 256 + i) * 4;
    out.sun = this.small[o] / 255;
    out.sky = this.small[o + 1] / 255;
    out.lamp = this.small[o + 2] / 255;
    return out;
  }

  dispose() {
    this.light.dispose();
    this.neon.dispose();
  }
}
