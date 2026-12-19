/**
 * The light of everything that does not move, worked out once at the start, seen from above: where the sun
 * reaches the ground, how much of the sky is open above it, and the patches of light under lamps and signs.
 */
import * as THREE from 'three';
import type { Lamp } from './lights';
import { compiled } from '../shaders';
import type { Steps } from './steps';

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

const JOIN = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tSun, tSky;
void main() { vec4 s = texture(tSun, vUv); gl_FragColor = vec4(s.r, texture(tSky, vUv).g, s.b, 1.0); }`;

const SKY_DIRS = 14;
/** the sky is seen through shapes drawn this large: its light has no finer detail, so its own picture needs no more either */
const SKY_RES = 1024;
/** the light is filled into parts of a picture this large at a time, a frame of the loading screen each */
const FILL = 2048;

export class Bake {
  readonly light: THREE.WebGLRenderTarget;
  readonly neon: THREE.WebGLRenderTarget;
  /** how high the ground and the road are, seen from above (the rain needs it after the light is done) */
  readonly height: THREE.WebGLRenderTarget;
  /** x and z of the corner of the pictures, 1 / their size */
  readonly area: THREE.Vector3;
  /** a small copy for the cars: 4 bytes per point (open sky until it has arrived) */
  readonly small = new Uint8Array(256 * 256 * 4).fill(255);
  /** fetches the small copy, when there is one to fetch */
  private fetch: (() => Promise<void>) | null = null;
  private fetched: Promise<void> | null = null;

  constructor(
    private readonly size: number,
    private readonly half: number,
    /** the heights are needed during the race too */
    private readonly keepHeight: boolean,
  ) {
    this.area = new THREE.Vector3(-half, -half, 1 / (half * 2));
    const pars = { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false };
    this.light = new THREE.WebGLRenderTarget(size, size, { ...pars, anisotropy: 4 });
    this.neon = new THREE.WebGLRenderTarget(1024, 1024, { ...pars, type: THREE.HalfFloatType });
    const hs = Math.min(2048, size);
    this.height = new THREE.WebGLRenderTarget(hs, hs, { format: THREE.RedFormat, type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  }

  /**
   * `ground`: what the light falls on; `things`: what can be in its way (both with their baking materials).
   * Everything is drawn by the graphics chip; only the small copy for the cars comes back. With `later` the
   * page does not wait for that: see `arrived`.
   */
  *run(renderer: THREE.WebGLRenderer, ground: THREE.Scene, things: THREE.Scene, sun: THREE.Vector3, lamps: Lamp[], later: boolean): Steps {
    const { size, half, area, height } = this;
    this.fetch = this.fetched = null;
    const before = { tone: renderer.toneMapping, auto: renderer.autoClear, target: renderer.getRenderTarget(), color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() };
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setClearColor(0, 0);
    const trash: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => {
      trash.push(x);
      return x;
    };
    const full = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters = {}) =>
      keep(new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...more }));
    const added = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const;
    if (!this.keepHeight) trash.push(height);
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

    // sun and lamps in full size, the sky, which has no sharp edges, smaller: filling these is most of the work
    const raw = keep(new THREE.WebGLRenderTarget(size, size, { depthBuffer: false }));
    const soft = keep(new THREE.WebGLRenderTarget(Math.min(size, SKY_RES * 2), Math.min(size, SKY_RES * 2), { depthBuffer: false }));
    const quadGeo = keep(new THREE.BufferGeometry());
    quadGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const seen = full(
      SEEN,
      { tHeight: { value: height.texture }, tDepth: { value: null }, uMat: { value: new THREE.Matrix4() }, uArea: { value: area }, uGain: { value: new THREE.Vector3() }, uBias: { value: 0 }, uBlur: { value: 0 } },
      added,
    );
    const join = full(JOIN, { tSun: { value: raw.texture }, tSky: { value: soft.texture } });
    const copy = full(COPY, { tMap: { value: this.light.texture } });
    const spot = keep(new THREE.ShaderMaterial({ vertexShader: SPOT_VERT, fragmentShader: SPOT_FRAG, uniforms: { uArea: { value: area } }, depthTest: false, side: THREE.DoubleSide, ...added }));
    const quad = new THREE.Mesh(quadGeo, seen);
    quad.frustumCulled = false;
    const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const tiny = keep(new THREE.WebGLRenderTarget(256, 256, { depthBuffer: false }));
    if (later) {
      // the chip gets its programs and shapes bit by bit before the long work: asked for in the middle of
      // it, each of them would have to wait until everything before it is drawn
      renderer.setRenderTarget(tiny);
      const tools = new THREE.Scene().add(...[seen, join, copy, spot].map((m) => new THREE.Mesh(quadGeo, m)));
      yield Promise.all([compiled(renderer, tools, flat), compiled(renderer, ground, top), compiled(renderer, things, top)]);
      renderer.autoClear = true;
      renderer.setRenderTarget(tiny);
      renderer.render(tools, flat);
      yield;
      const one = new THREE.Scene();
      for (const m of things.children) {
        one.children = [m];
        renderer.render(one, top);
        yield;
      }
    }
    renderer.setRenderTarget(height);
    renderer.autoClear = true;
    renderer.render(ground, top);
    for (const rt of [raw, soft]) {
      renderer.setRenderTarget(rt);
      renderer.clear();
    }

    // every pass is quick for the page and long for the chip: with a frame after each the loading screen goes on moving
    const pass = () => (later ? Promise.resolve() : undefined);
    const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    const from = function* (dir: THREE.Vector3, res: number, gain: THREE.Vector3, blur: number, into: THREE.WebGLRenderTarget): Steps {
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
      // a large picture is filled a part at a time: the light of 4096 × 4096 points at once was over 70 ms of
      // the integrated chip's time, a frame of the loading screen that long
      const parts = later ? Math.ceil(into.width / FILL) : 1;
      const side = into.width / parts;
      if (parts > 1) yield pass();
      for (let i = 0; i < parts * parts; i++) {
        into.scissor.set((i % parts) * side, Math.floor(i / parts) * side, side, side);
        into.scissorTest = parts > 1;
        renderer.setRenderTarget(into);
        renderer.render(quad, flat);
        if (i < parts * parts - 1) yield pass();
      }
      into.scissor.set(0, 0, into.width, into.height);
      into.scissorTest = false;
      rt.dispose();
      depth.dispose();
    };
    yield pass();
    yield* from(sun, size, new THREE.Vector3(1, 0, 0), 0.7, raw);
    for (let i = 0; i < SKY_DIRS; i++) {
      yield pass();
      // evenly over the sky, more from above
      const y = Math.sqrt(1 - (i + 0.5) / SKY_DIRS) * 0.93 + 0.07;
      const a = i * 2.39996;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      yield* from(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize(), SKY_RES, new THREE.Vector3(0, 1 / SKY_DIRS, 0), 1.2, soft);
    }
    yield pass();

    // lamps into the third channel, coloured light into its own picture
    const spots = (list: Lamp[], tone: (l: Lamp) => [number, number, number]) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      g.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((l) => [l.x, l.z, l.r])), 3));
      g.setAttribute('tone', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap(tone)), 3));
      g.instanceCount = list.length;
      const mesh = new THREE.Mesh(g, spot);
      mesh.frustumCulled = false;
      if (list.length) renderer.render(mesh, flat);
      g.dispose();
    };
    renderer.autoClear = false;
    renderer.setRenderTarget(raw);
    spots(lamps.filter((l) => !l.color), (l) => [0, 0, l.power]);
    renderer.setRenderTarget(this.neon);
    renderer.clear();
    const c = new THREE.Color();
    spots(lamps.filter((l) => l.color), (l) => {
      c.set(l.color!);
      return [c.r * l.power, c.g * l.power, c.b * l.power];
    });

    quad.material = join;
    renderer.setRenderTarget(this.light);
    renderer.render(quad, flat);
    quad.material = copy;
    renderer.setRenderTarget(tiny);
    renderer.render(quad, flat);
    renderer.toneMapping = before.tone;
    renderer.autoClear = before.auto;
    renderer.setClearColor(before.color, before.alpha);
    renderer.setRenderTarget(before.target);
    const free = () => {
      for (const t of trash) t.dispose();
    };
    if (later) {
      // fetched when it is asked for (the race does that when the chip has caught up with its shaders): the
      // answer comes only after everything sent to the chip before it, and the page would wait for that
      this.fetch = () =>
        renderer
          .readRenderTargetPixelsAsync(tiny, 0, 0, 256, 256, this.small)
          // (the chip was lost meanwhile: the cars are lit as under the open sky until everything is painted again)
          .catch(() => undefined)
          .then(free);
    } else {
      renderer.readRenderTargetPixels(tiny, 0, 0, 256, 256, this.small);
      free();
    }
  }

  /** the small copy is there */
  get arrived(): Promise<void> {
    return (this.fetched ??= this.fetch?.() ?? Promise.resolve());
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
    this.height.dispose();
  }
}
