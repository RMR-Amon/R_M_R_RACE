/**
 * The sky is painted once at the start into a cube texture: clouds, sun, moon and northern lights cost
 * nothing while driving. The same picture gives the haze its colour and is what cars, water and windows
 * reflect.
 */
import * as THREE from 'three';
import { makeRng } from '../rng';
import { firstUse, reflectionShaders } from '../shaders';
import { lin } from './shared';
import type { Making, Steps } from './steps';
import type { WorldStyle } from './style';

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const PAINT = /* glsl */ `
varying vec3 vDir;
uniform vec3 uTop, uHigh, uLow, uUnder, uGlow, uCloudLight, uCloudDark, uCity, uSunDir, uDisc;
uniform float uClouds, uGlowPower, uAurora, uMoon, uSeed;
uniform int uOctaves;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
// The clouds take six of these. A loop of a fixed length is written out by Direct3D, every call over again:
// the sky took 0.8 to 1.2 s to compile, and the race waited for it. With its length from a uniform it stays a
// loop, a quarter of that, and the picture is the same to the bit. (The northern lights keep the fixed one:
// as a loop their noise came out different in single pixels.)
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < uOctaves; i++) {
    v += a * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3;
    a *= 0.5;
  }
  return v;
}
float fbmFixed(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 7; i++) {
    v += a * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3;
    a *= 0.5;
  }
  return v;
}
/** how thick the clouds are in a direction */
float cloud(vec2 p) {
  vec2 w = vec2(fbm(p * 0.7 + 3.1), fbm(p * 0.7 + 17.7)) - 0.5;
  float n = fbm(p + w * 1.3);
  return n;
}
void main() {
  vec3 d = normalize(vDir);
  float up = max(d.y, 0.0);
  // from the horizon to the zenith
  vec3 c = mix(uLow, uHigh, smoothstep(0.0, 0.34, pow(up, 0.72)));
  c = mix(c, uTop, smoothstep(0.22, 0.95, up));
  // the glow around the sun, wide along the horizon when it is low
  float s = max(dot(d, uSunDir), 0.0);
  vec2 flatDir = normalize(d.xz + 1e-5), flatSun = normalize(uSunDir.xz + 1e-5);
  float side = max(dot(flatDir, flatSun), 0.0);
  float low = 1.0 - smoothstep(0.1, 0.55, uSunDir.y);
  c += uGlow * uGlowPower * (pow(s, 6.0) * 0.16 + pow(s, 40.0) * 0.3 + pow(s, 400.0) * 0.6);
  c += uGlow * uGlowPower * low * pow(side, 3.0) * exp(-up * 5.0) * 0.4;
  // the lights of a town on the haze above it
  c += uCity * exp(-up * 7.0) * (0.55 + 0.45 * noise(flatDir * 3.0 + uSeed));
  // northern lights
  if (uAurora > 0.0) {
    vec2 q = d.xz / (up + 0.22);
    float band = fbmFixed(q * vec2(0.8, 0.35) + 4.0) * 5.0 + q.y * 1.1;
    float curtain = pow(0.5 + 0.5 * sin(band * 2.2), 6.0);
    float rays = 0.55 + 0.45 * noise(vec2(band * 7.0 + q.x * 9.0, 2.0));
    float where = smoothstep(0.12, 0.35, up) * (1.0 - smoothstep(0.55, 0.9, up));
    c += (vec3(0.05, 0.62, 0.36) + vec3(0.26, 0.05, 0.5) * smoothstep(0.3, 0.7, up)) * curtain * rays * where * uAurora;
  }
  // clouds on a wide flat layer
  if (uClouds > 0.0 && d.y > 0.0) {
    vec2 p = d.xz / (up + 0.16) * 1.25 + uSeed;
    float n = cloud(p);
    float from = mix(0.72, 0.2, uClouds);
    float dens = smoothstep(from, from + mix(0.22, 0.42, uClouds), n);
    // their side towards the sun is lit: thinner that way means more light
    vec2 to = uSunDir.xz * 0.16;
    float thick = cloud(p + to) - n;
    float lit = clamp(0.62 - thick * 3.4 - (dens - 0.5) * 0.35, 0.0, 1.0);
    vec3 cl = mix(uCloudDark, uCloudLight, lit);
    cl += uGlow * uGlowPower * pow(s, 8.0) * (1.0 - dens * 0.75) * 0.55;
    float far = smoothstep(0.0, 0.14, d.y);
    c = mix(c, mix(uLow, cl, far * 0.85 + 0.15), dens * far * 0.94);
  }
  // the moon
  if (uMoon > 0.0) {
    float m = smoothstep(0.99962, 0.99972, dot(d, uSunDir));
    vec3 t = d - uSunDir * dot(d, uSunDir);
    float spots = 0.72 + 0.28 * noise(t.xy * 260.0 + 9.0);
    c = mix(c, vec3(1.15, 1.2, 1.3) * spots * uMoon, m);
  }
  c += uDisc * smoothstep(0.99955, 0.99985, s);
  if (d.y < 0.0) c = mix(c, uUnder, smoothstep(0.0, 0.16, -d.y));
  gl_FragColor = vec4(min(c, vec3(24.0)), 1.0);
}`;

const SHOW_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = (modelMatrix * vec4(position, 0.0)).xyz;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(vDir, 1.0);
  // as far away as it gets: drawn last, only where nothing else is
  gl_Position = p.xyww;
}`;

const SHOW_FRAG = /* glsl */ `
varying vec3 vDir;
uniform samplerCube tSky;
uniform float uFlash;
void main() {
  vec3 c = texture(tSky, vDir).rgb;
  // lightning shines through the clouds
  c += (c * 1.5 + vec3(0.1, 0.12, 0.2)) * uFlash;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const STAR_VERT = /* glsl */ `
attribute vec2 look;
varying float vBright;
uniform float uTime, uSize, uPower;
void main() {
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
  gl_PointSize = uSize * (0.6 + look.x * 1.1);
  vBright = uPower * look.x * (0.8 + 0.2 * sin(uTime * 2.5 + look.y * 40.0)) * smoothstep(0.02, 0.3, position.y);
}`;

const STAR_FRAG = /* glsl */ `
varying float vBright;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * vBright * smoothstep(1.0, 0.1, r), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** rows of a face of the sky painted at once: a face of 1024 × 1024 is 25 to 40 ms of work for an integrated chip */
const PAINT_ROWS = 512;

/**
 * CubeCamera.update of three.js, a piece at a time: with `later` a frame goes by after every piece (all
 * six faces at once held up the loading screen for some 150 ms on an integrated chip).
 */
function* faces(renderer: THREE.WebGLRenderer, cam: THREE.CubeCamera, scene: THREE.Scene, later: boolean): Steps {
  if (cam.parent === null) cam.updateMatrixWorld();
  if (cam.coordinateSystem !== renderer.coordinateSystem) {
    cam.coordinateSystem = renderer.coordinateSystem;
    cam.updateCoordinateSystem();
  }
  const rt = cam.renderTarget;
  const size = rt.width;
  const mipmaps = rt.texture.generateMipmaps;
  const rows = later ? Math.min(size, PAINT_ROWS) : size;
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < size; y += rows) {
      const before = renderer.getRenderTarget();
      const xr = renderer.xr.enabled;
      renderer.xr.enabled = false;
      // (the mipmaps are made after the last piece, when every face is there)
      rt.texture.generateMipmaps = mipmaps && face === 5 && y + rows >= size;
      rt.scissor.set(0, y, size, Math.min(rows, size - y));
      rt.scissorTest = rows < size;
      renderer.setRenderTarget(rt, face, cam.activeMipmapLevel);
      renderer.render(scene, cam.children[face] as THREE.Camera);
      renderer.setRenderTarget(before);
      renderer.xr.enabled = xr;
      if (later) yield Promise.resolve();
    }
  rt.scissor.set(0, 0, size, size);
  rt.scissorTest = false;
  rt.texture.generateMipmaps = mipmaps;
  rt.texture.needsPMREMUpdate = true;
}

export class Sky {
  readonly group = new THREE.Group();
  private readonly rt: THREE.WebGLCubeRenderTarget;
  private readonly painter: THREE.ShaderMaterial;
  private readonly show: THREE.ShaderMaterial;
  private readonly stars: THREE.ShaderMaterial | null = null;
  private readonly box = new THREE.BoxGeometry(2, 2, 2);
  private readonly lightScene = new THREE.Scene();
  private readonly lightMats: THREE.Material[] = [];
  private env: THREE.WebGLRenderTarget | null = null;

  constructor(
    private readonly style: WorldStyle,
    size: number,
    seed: number,
  ) {
    const s = style.sky;
    this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    const k = s.bright;
    this.painter = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: PAINT,
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTop: { value: lin(s.top, k) },
        uHigh: { value: lin(s.high, k) },
        uLow: { value: lin(s.low, k) },
        uUnder: { value: lin(s.under, k * 0.7) },
        uGlow: { value: lin(s.glow) },
        uGlowPower: { value: s.glowPower },
        uCloudLight: { value: lin(s.cloudLight, k) },
        uCloudDark: { value: lin(s.cloudDark, k) },
        uCity: { value: s.cityGlow ? lin(s.cityGlow, 0.3) : new THREE.Vector3() },
        uSunDir: { value: new THREE.Vector3(...style.sunDir).normalize() },
        uDisc: { value: style.night || s.clouds > 0.9 ? new THREE.Vector3() : lin(style.sun, 18) },
        uClouds: { value: s.clouds },
        uAurora: { value: s.aurora ? 0.5 : 0 },
        uMoon: { value: style.night && s.clouds < 0.9 ? 1 : 0 },
        uSeed: { value: (seed % 37) * 1.73 },
        uOctaves: { value: 7 },
      },
    });
    this.show = new THREE.ShaderMaterial({ vertexShader: SHOW_VERT, fragmentShader: SHOW_FRAG, side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth, uniforms: { tSky: { value: this.rt.texture }, uFlash: { value: 0 } } });
    const dome = new THREE.Mesh(this.box, this.show);
    dome.frustumCulled = false;
    dome.renderOrder = 9;
    this.group.add(dome);
    if (s.stars > 0) {
      const rng = makeRng(seed + 5);
      const n = 900;
      const pos = new Float32Array(n * 3);
      const look = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) {
        const a = rng.next() * Math.PI * 2;
        const h = rng.next() ** 0.8 * 0.98 + 0.02;
        const r = Math.sqrt(1 - h * h);
        pos.set([Math.cos(a) * r, h, Math.sin(a) * r], i * 3);
        look.set([0.25 + rng.next() ** 5 * 1.6, rng.next()], i * 2);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('look', new THREE.BufferAttribute(look, 2));
      this.stars = new THREE.ShaderMaterial({
        vertexShader: STAR_VERT,
        fragmentShader: STAR_FRAG,
        uniforms: { uTime: { value: 0 }, uSize: { value: 2.4 }, uPower: { value: s.stars } },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const pts = new THREE.Points(geo, this.stars);
      pts.frustumCulled = false;
      pts.renderOrder = 10;
      this.group.add(pts);
    }
    this.buildLightScene();
  }

  get texture() {
    return this.rt.texture;
  }

  /** what a car reflects: the sky, the ground around it and, at night, the lamps along the road */
  private buildLightScene() {
    const st = this.style;
    const dome = new THREE.Mesh(this.box, this.show);
    dome.frustumCulled = false;
    this.lightScene.add(dome);
    const ground = st.snow > 0 ? (st.night ? '#8e9cc4' : '#dde6f2') : st.ground[0];
    const bright = st.night ? 0.07 : 0.55 * (0.35 + st.sunPower);
    const gm = new THREE.MeshBasicMaterial({ color: new THREE.Color(ground).multiplyScalar(bright), side: THREE.DoubleSide });
    const rm = new THREE.MeshBasicMaterial({ color: new THREE.Color(st.snow > 0 ? '#9aa4b4' : st.road).multiplyScalar(bright * 1.2), side: THREE.DoubleSide });
    this.lightMats.push(gm, rm);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 32), gm);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -2;
    const road = new THREE.Mesh(new THREE.PlaneGeometry(26, 120), rm);
    road.rotation.x = -Math.PI / 2;
    road.position.y = -1.9;
    this.lightScene.add(floor, road);
    if (st.lights > 0.6) {
      const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(st.lamp).multiplyScalar(9) });
      const a = new THREE.MeshBasicMaterial({ color: new THREE.Color(st.wall === 'led' ? st.wallColors[1] : st.lamp).multiplyScalar(2.2) });
      const b = new THREE.MeshBasicMaterial({ color: new THREE.Color(st.sky.cityGlow ?? st.lamp).multiplyScalar(1.6) });
      this.lightMats.push(lamp, a, b);
      const bar = new THREE.BoxGeometry(1, 1, 1);
      const put = (m: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number) => {
        const o = new THREE.Mesh(bar, m);
        o.position.set(x, y, z);
        o.scale.set(w, h, d);
        this.lightScene.add(o);
      };
      for (const z of [-34, -12, 12, 34]) {
        put(lamp, 12, 10, z, 3.4, 0.5, 1.4);
        put(lamp, -12, 10, z + 11, 3.4, 0.5, 1.4);
      }
      // the signs along both sides
      for (const side of [-1, 1]) for (let i = 0; i < 7; i++) put(i % 2 ? a : b, side * 20, 3 + ((i * 37) % 7), -42 + i * 14, 0.5, 2.6, 5);
    }
  }

  /** what the sky is painted from */
  private dome: THREE.Scene | null = null;
  private domeScene() {
    if (!this.dome) {
      const dome = new THREE.Mesh(this.box, this.painter);
      dome.frustumCulled = false;
      this.dome = new THREE.Scene().add(dome);
    }
    return this.dome;
  }

  /** the shaders of `paint`, being made (see `warm`) */
  private making: Promise<void> | null = null;

  /** starts making the shaders that `paint` needs, long before it: they take a weak computer a second */
  warm(renderer: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator) {
    this.making ??= reflectionShaders(renderer, pmrem, this.lightScene, [this.domeScene()]);
  }

  /** paints the sky (again after the graphics chip was lost) and what the cars reflect. `later`: the page goes on meanwhile */
  *paint(renderer: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator, later: boolean): Making<THREE.Texture> {
    const scene = this.domeScene();
    const cam = new THREE.CubeCamera(0.1, 10, this.rt);
    if (later) {
      const ready = this.making ?? reflectionShaders(renderer, pmrem, this.lightScene, [scene]);
      this.making = null;
      yield ready;
      yield* firstUse(renderer);
    }
    yield* faces(renderer, cam, scene, later);
    yield;
    this.env?.dispose();
    this.env = pmrem.fromScene(this.lightScene, 0.02, 0.1, 200);
    return this.env.texture;
  }

  /** `flash`: how bright the lightning is right now */
  update(t: number, height: number, flash = 0) {
    this.show.uniforms.uFlash.value = flash;
    if (!this.stars) return;
    this.stars.uniforms.uTime.value = t;
    this.stars.uniforms.uSize.value = Math.max(1.6, height / 420);
  }

  dispose() {
    this.rt.dispose();
    this.env?.dispose();
    this.box.dispose();
    for (const m of [this.painter, this.show, ...this.lightMats]) m.dispose();
    this.stars?.dispose();
    this.lightScene.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }
}
