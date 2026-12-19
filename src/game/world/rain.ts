/**
 * A downpour. Every drop draws a streak as long as the way it makes past the camera while the picture is
 * "exposed"; farther away bundles of them hang in veils that the wind drives along. Drops burst on the ground,
 * tyres throw the water up behind the cars, the lamps of the cars run down the wet road towards the viewer,
 * and now and then lightning lights everything up. The graphics chip moves all of it; only what the tyres
 * throw up and the places of the lamps are handed over.
 */
import * as THREE from 'three';
import { puddleAt } from './detail';
import { DECL, type WorldUniforms } from './shared';
import type { WorldStyle } from './style';

/** how the rain falls (m/s): a little across the road, as the wind blows */
const FALL = new THREE.Vector3(3.2, -17, 1.4);

const LIT = /* glsl */ `
/** the player's headlights: x, z, direction */
uniform vec4 uHead;
uniform float uBeam;
/** the light that reaches a drop of water at p; l: the light baked for the place */
vec3 wetLight(vec3 p, vec3 l) {
  vec3 ray = p - cameraPosition;
  vec3 c = textureLod(tSky, vec3(ray.x, abs(ray.y) + 0.5 * length(ray), ray.z), 5.0).rgb * (0.25 + 0.75 * l.g);
  c += uLamp * l.b * 0.5;
  #ifdef NIGHT
  c += textureLod(tNeon, mapUv(p.xz), 2.0).rgb * 0.55;
  #endif
  if (uBeam > 0.0) {
    vec2 q = p.xz - uHead.xy;
    float f = dot(q, uHead.zw), s = abs(dot(q, vec2(uHead.w, -uHead.z))) / (1.1 + max(f, 0.0) * 0.24);
    c += vec3(1.0, 0.95, 0.84) * uBeam * smoothstep(1.0, 4.0, f) * exp(-max(f, 0.0) * 0.07 - s * s);
  }
  return c;
}`;

const STREAK_VERT = /* glsl */ `
${DECL}${LIT}
attribute vec3 seed;
/** x size and pace of the drop, y near or far */
attribute vec2 look;
uniform vec3 uFall, uMove, uAhead;
/** half the picture in pixels */
uniform vec2 uView;
uniform float uFar;
varying vec2 vAt;
varying vec4 vCol;
flat varying float vSeed;
void main() {
  bool far = look.y < uFar;
  vec3 box = far ? vec3(78.0, 26.0, 78.0) : vec3(17.0, 10.0, 17.0);
  vec3 mid = cameraPosition + uAhead * box.x * 0.42 + vec3(0.0, box.y * 0.26, 0.0);
  vec3 fall = uFall * (0.86 + 0.28 * look.x);
  vec3 p = mod(seed * box + fall * uTime - mid + box * 0.5, box) - box * 0.5 + mid;
  // its way while the picture is exposed, as the camera sees it
  vec3 way = (fall - uMove) * (far ? 0.05 : 0.021);
  vec4 a = viewMatrix * vec4(p, 1.0), b = viewMatrix * vec4(p + way, 1.0);
  vec3 l = lightLod(p.xz, 2.0);
  float r = length(p - cameraPosition);
  float rim = length((p - mid).xz) / (box.x * 0.5);
  // no rain in a tunnel; the wind drives it along in veils
  float veil = textureLod(tDetail, p.xz * 0.0105 - uWind.xy * uTime * 0.05, 0.0).a;
  float k = smoothstep(0.1, 0.4, l.g) * smoothstep(1.0, 0.72, rim) * (0.4 + 0.9 * smoothstep(0.25, 0.72, veil));
  k *= far ? smoothstep(7.0, 15.0, r) * 0.9 : smoothstep(0.6, 1.8, r) * 0.62;
  if (k < 0.01 || max(a.z, b.z) > -0.4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 pa = projectionMatrix * a, pb = projectionMatrix * b;
  vec2 d = pb.xy / pb.w * uView - pa.xy / pa.w * uView;
  d /= max(length(d), 0.001);
  // never thinner than a pixel: what is missing in width is taken from the strength
  float w = (far ? 0.55 : mix(0.0026, 0.0056, look.x)) * projectionMatrix[1][1] * uView.y / r;
  float thin = far ? 1.0 : min(1.0, w / 0.62);
  w = max(w, 0.62);
  vec4 q = mix(pa, pb, position.y);
  q.xy += vec2(-d.y, d.x) * position.x * w / uView * q.w;
  gl_Position = q;
  vAt = position.xy;
  vSeed = far ? 1.0 + look.x * 60.0 : 0.0;
  vCol = vec4(wetLight(p, l), k * thin);
}`;

const STREAK_FRAG = /* glsl */ `
varying vec2 vAt;
varying vec4 vCol;
flat varying float vSeed;
void main() {
  float a;
  if (vSeed < 0.5) a = (1.0 - vAt.x * vAt.x) * smoothstep(0.0, 0.3, vAt.y) * smoothstep(1.0, 0.75, vAt.y);
  else {
    // a bundle: a dozen drops beside each other, each somewhere along the way
    float u = (vAt.x * 0.5 + 0.5) * 12.0, px = max(fwidth(u) * 1.1, 0.1);
    vec2 h = fract(sin((floor(u) + vSeed) * vec2(91.7, 47.3)) * vec2(4375.85, 2963.12));
    float y = vAt.y - h.x * 0.6;
    a = max(0.0, 1.0 - abs(fract(u) - 0.3 - 0.4 * h.y) / px) * min(1.0, 0.1 / px) * 1.5;
    a *= smoothstep(0.0, 0.1, y) * smoothstep(0.4, 0.28, y) * (1.0 - vAt.x * vAt.x * 0.6);
  }
  a *= vCol.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(min(vCol.rgb, vec3(20.0)), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SPLASH_VERT = /* glsl */ `
${DECL}${LIT}
attribute vec3 seed;
uniform vec3 uAhead;
uniform sampler2D tHeight;
varying vec2 vAt;
varying vec4 vCol;
varying float vAge;
flat varying float vSeed;
void main() {
  // a drop bursts for a fifth of a second, the next one somewhere else
  float k = uTime * (4.2 + seed.y * 1.6) + seed.y * 19.0;
  float turn = floor(k);
  float t = k - turn;
  vec2 box = vec2(46.0);
  vec2 mid = cameraPosition.xz + uAhead.xz * 20.0;
  vec2 at = fract(seed.xz + sin(vec2(turn * 12.9898 + seed.x * 78.2, turn * 39.3468 + seed.z * 11.1)) * 43.7585) * box;
  at = mod(at - mid + box * 0.5, box) - box * 0.5 + mid;
  vec3 l = lightLod(at, 1.0);
  vec3 p = vec3(at.x, textureLod(tHeight, mapUv(at), 0.0).r, at.y);
  float r = length(p - cameraPosition);
  float a = smoothstep(0.1, 0.4, l.g) * smoothstep(23.0, 15.0, length(at - mid)) * smoothstep(1.5, 3.0, r) * (1.0 - t) * (1.0 - t * 0.4);
  if (a < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float size = (0.06 + 0.09 * seed.y) * (0.5 + 0.8 * t);
  vec4 v = viewMatrix * vec4(p, 1.0);
  v.xy += vec2(position.x * size, position.y * size * 2.1);
  gl_Position = projectionMatrix * v;
  vAt = position.xy;
  vAge = t;
  vSeed = seed.x * 50.0;
  vCol = vec4(wetLight(p, l) * 1.15, a * 0.85);
}`;

const SPLASH_FRAG = /* glsl */ `
varying vec2 vAt;
varying vec4 vCol;
varying float vAge;
flat varying float vSeed;
void main() {
  // the crown: a sheet that opens and tears into drops
  float lift = 4.0 * vAge * (1.0 - vAge);
  float rim = 0.28 + 0.5 * vAt.y;
  float a = smoothstep(0.2, 0.0, abs(abs(vAt.x) - rim)) * smoothstep(0.2 + 0.55 * lift, 0.0, vAt.y) * (1.0 - vAge);
  for (int i = 0; i < 4; i++) {
    float f = float(i), h = fract(sin(f * 37.7 + vSeed) * 437.58);
    vec2 c = vec2((f - 1.5) * 0.42 * (0.5 + vAge) + (h - 0.5) * 0.3, lift * (0.45 + 0.5 * h));
    vec2 q = vAt - c;
    q.y *= 1.9;
    a += smoothstep(0.17, 0.05, length(q));
  }
  a = min(a, 1.0) * vCol.a;
  if (a < 0.02) discard;
  gl_FragColor = vec4(vCol.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SPRAY_VERT = /* glsl */ `
${DECL}${LIT}
attribute vec3 go;
/** when it was thrown up, how long it lasts, its size, how thick it is (below 0: heavy drops that fall back) */
attribute vec4 born;
uniform float uScale;
varying vec4 vCol;
flat varying vec2 vTurn;
flat varying float vDrop;
void main() {
  float age = uTime - born.x, t = age / born.y;
  if (t < 0.0 || t >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  float drop = step(born.w, 0.0);
  float drag = mix(2.4, 0.5, drop);
  vec3 p = position + go * (1.0 - exp(-drag * age)) / drag;
  p.y += mix(-0.6, -4.9, drop) * age * age;
  p.xz += uWind.xy * uWind.z * age * (1.0 - drop);
  vec4 v = viewMatrix * vec4(p, 1.0);
  float size = born.z * mix(0.45 + 1.45 * sqrt(t), 1.0 - 0.5 * t, drop);
  float dist = -v.z;
  vec3 l = lightLod(p.xz, 2.0);
  float a = abs(born.w) * (1.0 - t) * smoothstep(0.0, 0.06, t) * smoothstep(1.2, 5.0, dist);
  gl_PointSize = min(size * uScale / max(dist, 0.5), uScale * 0.55);
  gl_Position = projectionMatrix * v;
  // drawn as if it were closer: a puff on the road is not cut off along a hard line
  vec4 front = projectionMatrix * vec4(v.xy, min(-0.2, v.z + size * 0.5), 1.0);
  gl_Position.z = front.z / front.w * gl_Position.w;
  float turn = fract(born.x * 7.31 + position.x) * 6.2832;
  vTurn = vec2(cos(turn), sin(turn));
  vDrop = drop;
  vCol = vec4(wetLight(p, l) * 0.95 + uSun * l.r * 0.3, a);
}`;

const SPRAY_FRAG = /* glsl */ `
uniform sampler2D tDetail;
varying vec4 vCol;
flat varying vec2 vTurn;
flat varying float vDrop;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q);
  float a;
  if (vDrop > 0.5) a = smoothstep(1.0, 0.3, r);
  else {
    // torn mist: a soft ball with a cloud in it
    if (r > 1.0) discard;
    vec4 n = textureLod(tDetail, vec2(q.x * vTurn.x - q.y * vTurn.y, q.x * vTurn.y + q.y * vTurn.x) * 0.07 + vTurn, 1.0);
    a = smoothstep(1.0, 0.1, r) * smoothstep(0.2, 0.85, n.a * 0.8 + n.g * 0.4 + 0.2 - r * 0.3);
  }
  a *= vCol.a;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vCol.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const LAMP_VERT = /* glsl */ `
${DECL}
/** the lamp over the road, its height, the level of the road */
attribute vec3 lamp;
attribute float road;
attribute vec3 tone;
varying vec2 vAt;
varying vec3 vTone, vPos;
void main() {
  vec3 foot = vec3(lamp.x, road + 0.03, lamp.z);
  vec2 to = cameraPosition.xz - foot.xz;
  float dist = max(length(to), 0.1);
  to /= dist;
  // where a mirror would show it, and the smear a wet road makes of that
  float h = max(lamp.y - road, 0.2), high = max(cameraPosition.y - road, 0.5);
  float at = dist * h / (high + h);
  float len = clamp(at * 2.9, 1.2, min(16.0, dist * 0.9));
  float wide = 0.34 + 0.012 * dist;
  vec2 xz = foot.xz + to * (position.y * len - 0.15) + vec2(-to.y, to.x) * position.x * wide;
  vPos = vec3(xz.x, foot.y, xz.y);
  vec3 l = lightLod(xz, 1.0);
  vAt = vec2(position.x, position.y);
  vTone = tone * (0.35 + 0.65 * l.g) * smoothstep(130.0, 60.0, dist) * (0.5 + 0.5 * smoothstep(0.0, 0.5, dist / (high * 6.0)));
  gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
  if (dot(tone, vec3(1.0)) < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const LAMP_FRAG = /* glsl */ `
uniform sampler2D tDetail, tWaves;
uniform float uTime;
varying vec2 vAt;
varying vec3 vTone, vPos;
void main() {
  // the stones and the ripples tear the picture of the lamp
  float stones = texture(tDetail, vPos.xz * 0.29).r;
  float waves = texture(tWaves, vPos.xz * 0.5 + vec2(uTime * 0.31, -uTime * 0.2)).r - 0.5;
  float x = vAt.x + waves * 1.1;
  float a = exp(-x * x * 5.0) * smoothstep(0.0, 0.16, vAt.y) * smoothstep(1.0, 0.3, vAt.y) * (0.35 + 1.1 * stones);
  a *= smoothstep(1.0, 0.8, abs(vAt.x));
  gl_FragColor = vec4(vTone * a, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const BOLT_VERT = /* glsl */ `
varying vec2 vAt;
uniform vec3 uSide, uFrom;
void main() {
  vAt = position.xy;
  vec3 d = uFrom + uSide * position.x * 0.22 + vec3(0.0, position.y * 0.62, 0.0);
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(d, 1.0);
  gl_Position = p.xyww;
}`;

const BOLT_FRAG = /* glsl */ `
varying vec2 vAt;
uniform float uPower, uShape, uSoft;
float h1(float x) { return fract(sin(x * 91.17 + uShape) * 4375.85); }
float n1(float x) { float i = floor(x), f = x - i; return mix(h1(i), h1(i + 1.0), f) - 0.5; }
float path(float y, float s) { return n1(y * 5.0 + s) * 0.62 + n1(y * 17.0 + s * 3.0) * 0.2 + n1(y * 53.0 + s * 7.0) * 0.07; }
void main() {
  float y = 1.0 - vAt.y;
  // a thin hot line in a soft glow
  float x = abs(vAt.x - path(y, 1.0));
  float l = (smoothstep(0.012, 0.003, x) * 1.5 + exp(-x * 24.0) * uSoft) * smoothstep(0.0, 0.1, y);
  // a branch that leaves it on the way down
  float from = 0.35 + 0.2 * h1(3.0);
  float b = vAt.x - path(from, 1.0) - (y - from) * (h1(5.0) > 0.5 ? 1.0 : -1.0) - path(y, 9.0) * 0.6 + path(from, 9.0) * 0.6;
  l += (smoothstep(0.008, 0.002, abs(b)) + exp(-abs(b) * 40.0) * uSoft * 0.5) * step(from, y) * smoothstep(from + 0.42, from + 0.1, y);
  gl_FragColor = vec4(vec3(0.78, 0.85, 1.0) * l * uPower * smoothstep(1.0, 0.6, abs(vAt.x)), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** a leaf from -1 to 1 across and 0 to 1 along */
const leaf = <T extends THREE.BufferGeometry>(g: T): T => {
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};
const leaves = () => leaf(new THREE.InstancedBufferGeometry());
const random = (n: number, size: number) => new THREE.InstancedBufferAttribute(new Float32Array(n * size).map(() => Math.random()), size);

/** puffs of water in the air at the same time */
const PUFFS = 1800;
/** lamps of cars on the road: two at the back and two at the front of twenty cars */
const LAMPS = 80;

export class Rain {
  readonly group = new THREE.Group();
  /** 0 … 1: how bright the lightning is right now */
  flash = 0;
  /** lightning struck: how far away (km), so that the thunder comes when it should */
  onFlash: ((km: number) => void) | null = null;
  private readonly mats: THREE.ShaderMaterial[] = [];
  private readonly own: Record<string, THREE.IUniform>;
  private readonly spray: THREE.BufferGeometry;
  private readonly puffAt: THREE.BufferAttribute;
  private readonly puffGo: THREE.BufferAttribute;
  private readonly puffBorn: THREE.BufferAttribute;
  private next = 0;
  private readonly lamps: THREE.InstancedBufferGeometry;
  private readonly lampAt: THREE.InstancedBufferAttribute;
  private readonly lampRoad: THREE.InstancedBufferAttribute;
  private readonly lampTone: THREE.InstancedBufferAttribute;
  private lampsUsed = 0;
  private readonly bolt: THREE.Mesh;
  private readonly boltMat: THREE.ShaderMaterial;
  private readonly dir = new THREE.Vector3();
  private readonly tone = new THREE.Color();
  private time = 0;
  /** the next strike, and the one that is being seen */
  private strike = 9 + Math.random() * 12;
  private since = 99;

  /** `amount` 0 … 1: as much as the computer can take */
  constructor(style: WorldStyle, shared: WorldUniforms, height: THREE.Texture, waves: THREE.Texture, amount: number) {
    const night: Record<string, string> = style.night ? { NIGHT: '' } : {};
    this.own = {
      ...shared,
      uFall: { value: FALL },
      uMove: { value: new THREE.Vector3() },
      uAhead: { value: new THREE.Vector3(0, 0, 1) },
      uView: { value: new THREE.Vector2(960, 540) },
      uScale: { value: 900 },
      uHead: { value: new THREE.Vector4(0, 0, 0, 1) },
      uBeam: { value: style.night ? 0.9 : 0.12 },
      tHeight: { value: height },
      tWaves: { value: waves },
    };
    const make = (vertexShader: string, fragmentShader: string, more: THREE.ShaderMaterialParameters = {}, own: Record<string, THREE.IUniform> = {}) => {
      const m = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...this.own, ...own }, defines: { ...night }, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...more });
      this.mats.push(m);
      return m;
    };
    const add = (mesh: THREE.Object3D, order: number) => {
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.layers.set(1);
      this.group.add(mesh);
    };

    // ---- streaks: single drops close by, bundles of them in the distance
    const near = Math.round(3400 * amount);
    const far = Math.round(2600 * amount);
    const streaks = leaves();
    streaks.setAttribute('seed', random(near + far, 3));
    streaks.setAttribute('look', random(near + far, 2));
    streaks.instanceCount = near + far;
    add(new THREE.Mesh(streaks, make(STREAK_VERT, STREAK_FRAG, {}, { uFar: { value: far / (near + far) } })), 20);

    // ---- drops that burst on the ground
    const splashes = leaves();
    const n = Math.round(1900 * amount);
    splashes.setAttribute('seed', random(n, 3));
    splashes.instanceCount = n;
    add(new THREE.Mesh(splashes, make(SPLASH_VERT, SPLASH_FRAG)), 16);

    // ---- what the tyres throw up
    this.spray = new THREE.BufferGeometry();
    this.puffAt = new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.puffGo = new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.puffBorn = new THREE.BufferAttribute(new Float32Array(PUFFS * 4).fill(-99), 4).setUsage(THREE.DynamicDrawUsage);
    this.spray.setAttribute('position', this.puffAt);
    this.spray.setAttribute('go', this.puffGo);
    this.spray.setAttribute('born', this.puffBorn);
    add(new THREE.Points(this.spray, make(SPRAY_VERT, SPRAY_FRAG)), 17);

    // ---- the lamps of the cars on the wet road
    this.lamps = leaves();
    this.lampAt = new THREE.InstancedBufferAttribute(new Float32Array(LAMPS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.lampRoad = new THREE.InstancedBufferAttribute(new Float32Array(LAMPS), 1).setUsage(THREE.DynamicDrawUsage);
    this.lampTone = new THREE.InstancedBufferAttribute(new Float32Array(LAMPS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.lamps.setAttribute('lamp', this.lampAt);
    this.lamps.setAttribute('road', this.lampRoad);
    this.lamps.setAttribute('tone', this.lampTone);
    this.lamps.instanceCount = 0;
    add(new THREE.Mesh(this.lamps, make(LAMP_VERT, LAMP_FRAG, { blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })), 12);

    // ---- lightning: far behind everything else
    this.boltMat = make(BOLT_VERT, BOLT_FRAG, { blending: THREE.AdditiveBlending }, { uSide: { value: new THREE.Vector3() }, uFrom: { value: new THREE.Vector3() }, uPower: { value: 0 }, uShape: { value: 0 }, uSoft: { value: style.night ? 0.16 : 0.03 } });
    this.bolt = new THREE.Mesh(leaf(new THREE.BufferGeometry()), this.boltMat);
    add(this.bolt, 10);
  }

  /**
   * What the tyres of a car throw up in this frame. `x y z`: between the rear wheels, `half` the track of
   * the car (m); `slide` 0 … 1: the tyres slip and tear more water up; `clear`: the player's own car, whose
   * spray must not hide the road.
   */
  wheels(x: number, y: number, z: number, vx: number, vz: number, heading: number, half: number, slide: number, dt: number, clear: boolean) {
    const speed = Math.hypot(vx, vz);
    if (speed < 7 || dt <= 0) return;
    const fast = Math.min(1, (speed - 7) / 42);
    const c = Math.cos(heading);
    const s = Math.sin(heading);
    for (const side of [-1, 1]) {
      const wx = x + c * half * side;
      const wz = z - s * half * side;
      const puddle = puddleAt(wx, wz);
      const mist = (clear ? 34 : 46) * (fast + slide * 0.5) * (0.7 + 0.8 * puddle) * dt;
      if (Math.random() < mist) {
        const out = side * (0.6 + Math.random() * 1.6) * (clear ? 1.5 : 1);
        this.puff(
          wx - s * 0.5, y + 0.25, wz - c * 0.5,
          vx * (0.34 + Math.random() * 0.16) + c * out, 1.2 + fast * (1.5 + Math.random() * 2.4) * (clear ? 0.6 : 1), vz * (0.34 + Math.random() * 0.16) - s * out,
          0.65 + Math.random() * 0.5, (0.75 + fast * 1.05) * (clear ? 0.7 : 1), (clear ? 0.1 : 0.22) * (0.55 + 0.45 * fast),
        );
      }
      // through a puddle: a sheet of heavy drops to the side
      if (puddle > 0.4 && Math.random() < 90 * fast * dt) {
        for (let i = 0; i < 3; i++) {
          const out = side * (2 + Math.random() * 4.5 * fast);
          this.puff(wx, y + 0.1, wz, vx * 0.45 + c * out - s * Math.random() * 2, 1.4 + Math.random() * 3.6 * fast, vz * 0.45 - s * out - c * Math.random() * 2, 0.35 + Math.random() * 0.3, 0.05 + Math.random() * 0.07, -0.75);
        }
      }
    }
  }

  private puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, thick: number) {
    const i = this.next;
    this.next = (i + 1) % PUFFS;
    this.puffAt.setXYZ(i, x, y, z);
    this.puffGo.setXYZ(i, vx, vy, vz);
    this.puffBorn.setXYZW(i, this.time, life, size, thick);
    for (const a of [this.puffAt, this.puffGo, this.puffBorn]) {
      a.addUpdateRange(i * a.itemSize, a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** before the lamps of a new picture are given */
  lampsOut() {
    this.lampsUsed = 0;
  }

  /** a lamp of a car over the wet road; `road`: the level of the road under it, `power` 0 … about 3 */
  lamp(x: number, y: number, z: number, road: number, color: string, power: number) {
    const i = this.lampsUsed;
    if (i >= LAMPS || power < 0.02) return;
    this.lampsUsed++;
    this.lampAt.setXYZ(i, x, y, z);
    this.lampRoad.setX(i, road);
    this.tone.set(color);
    this.lampTone.setXYZ(i, this.tone.r * power, this.tone.g * power, this.tone.b * power);
  }

  /** `open`: how much of the sky is open above the player (no lightning is seen in a tunnel) */
  update(t: number, dt: number, camera: THREE.PerspectiveCamera, speed: THREE.Vector3, height: number, player: { x: number; z: number; heading: number }, open: number) {
    const o = this.own;
    this.time = t;
    // (a cut to another place is no speed)
    const v = speed.length();
    (o.uMove.value as THREE.Vector3).copy(speed).multiplyScalar(v > 110 ? 0 : 1);
    camera.getWorldDirection(this.dir);
    (o.uAhead.value as THREE.Vector3).set(this.dir.x, 0, this.dir.z).normalize();
    (o.uView.value as THREE.Vector2).set((height * camera.aspect) / 2, height / 2);
    o.uScale.value = height * 0.9;
    (o.uHead.value as THREE.Vector4).set(player.x, player.z, Math.sin(player.heading), Math.cos(player.heading));
    this.lamps.instanceCount = this.lampsUsed;
    for (const a of [this.lampAt, this.lampRoad, this.lampTone]) a.needsUpdate = true;

    // ---- lightning: two or three flickers, the thunder follows
    this.since += dt;
    this.strike -= dt;
    if (this.strike <= 0) {
      this.strike = 16 + Math.random() * 26;
      this.since = 0;
      const u = this.boltMat.uniforms;
      const a = Math.atan2(this.dir.x, this.dir.z) + (Math.random() - 0.5) * 1.5;
      (u.uFrom.value as THREE.Vector3).set(Math.sin(a), -0.04, Math.cos(a));
      (u.uSide.value as THREE.Vector3).set(Math.cos(a), 0, -Math.sin(a));
      u.uShape.value = Math.random() * 500;
      this.onFlash?.(0.5 + Math.random() * 1.1);
    }
    const s = this.since;
    const beat = (from: number, power: number, fade: number) => (s < from ? 0 : power * Math.exp(-(s - from) * fade));
    this.flash = s > 1.2 ? 0 : Math.min(1, beat(0, 0.75, 22) + beat(0.12, 1, 9) + beat(0.34, 0.45, 12)) * open;
    this.boltMat.uniforms.uPower.value = s > 0.5 ? 0 : 3.2 * (beat(0, 0.8, 16) + beat(0.12, 1, 9)) * open;
    this.bolt.visible = (this.boltMat.uniforms.uPower.value as number) > 0.02;
  }

  dispose() {
    for (const o of this.group.children) (o as THREE.Mesh).geometry.dispose();
    for (const m of this.mats) m.dispose();
  }
}
