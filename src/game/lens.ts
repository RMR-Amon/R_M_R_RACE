/**
 * Rain on the glass of the camera
 * -------------------------------
 * A small simulation, not a formula for every pixel of the screen: drops hit the glass, lie there and dry
 * up; two that touch become one; one that has grown too heavy runs down in fits and starts and leaves beads
 * behind it; at speed the wind drives them to the edges and draws them out. They are drawn into a small
 * picture that tells the last pass (post.ts) for every point of the screen
 *   xy  where to look instead (inside a drop the world stands on its head), in heights of the picture
 *   z   the light on the drop (above 0) or its dark rim (below 0)
 *   w   how much of a drop is there
 */
import * as THREE from 'three';

/** radius (in heights of the picture) from which a drop runs down by itself */
const HEAVY = 0.0165;
const LARGEST = 0.036;
const SMALLEST = 0.0016;
/** a drop of this size is pushed by the wind of full speed */
const LIGHT = 0.0075;

const VERT = /* glsl */ `
in vec3 position;
/** its middle from the centre of the picture, its radius, a random number of its own */
in vec4 drop;
/** the way it moves, how far it is drawn out, how much of it there is */
in vec4 form;
uniform float uAspect;
out vec2 vAt;
flat out vec4 vDrop;
flat out vec4 vForm;
void main() {
  vAt = position.xy * 1.25;
  vDrop = drop;
  vForm = form;
  vec2 p = drop.xy + ( form.xy * vAt.y * form.z + vec2( form.y, -form.x ) * vAt.x / sqrt( form.z ) ) * drop.z;
  gl_Position = vec4( p * vec2( 2.0 / uAspect, 2.0 ), 0.0, 1.0 );
}`;

const FRAG = /* glsl */ `
precision highp float;
in vec2 vAt;
flat in vec4 vDrop;
flat in vec4 vForm;
out vec4 outColor;
void main() {
  // never quite round; one that runs has a blunt head and a narrow tail
  vec2 q = vAt;
  q.x *= 1.0 + ( vForm.z - 1.0 ) * 0.6 * max( 0.0, -q.y );
  float a = atan( q.y, q.x ), seed = vDrop.w;
  float k = length( q ) / ( 1.0 + 0.13 * sin( a * 2.0 + seed * 40.0 ) + 0.07 * sin( a * 3.0 + seed * 90.0 ) );
  float mask = smoothstep( 1.0, 1.0 - max( 0.15, fwidth( k ) * 1.4 ), k ) * vForm.w;
  if ( mask <= 0.0 ) discard;
  // this point on the glass from the middle of the drop, in radii
  vec2 n = vForm.xy * vAt.y * vForm.z + vec2( vForm.y, -vForm.x ) * vAt.x / sqrt( vForm.z );
  float rim = smoothstep( 0.5, 1.0, k ) * ( 0.62 + 0.38 * n.y );
  float shine = smoothstep( 0.34, 0.08, length( ( n - vec2( -0.3, 0.46 ) ) * vec2( 1.0, 1.7 ) ) );
  outColor = vec4( -n * vDrop.z * ( 3.0 + 5.0 * k * k ), shine - rim, 1.0 ) * mask;
}`;

interface Drop {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  /** the way it moved last, how far it is drawn out */
  dx: number;
  dy: number;
  long: number;
  age: number;
  seed: number;
  /** how firmly it holds on to the glass, and when that changes */
  grip: number;
  turn: number;
  /** the way since it lost its last bead, and the way to the next one */
  way: number;
  gap: number;
  /** how quickly it dries (1: like the others) */
  dry: number;
}

const soft = (a: number, b: number, v: number) => {
  const k = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

export class Lens {
  private readonly rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly mat: THREE.RawShaderMaterial;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly mesh: THREE.Mesh;
  private readonly place: THREE.InstancedBufferAttribute;
  private readonly form: THREE.InstancedBufferAttribute;
  private readonly drops: Drop[] = [];
  private aspect = 16 / 9;
  private due = 0;
  private readonly keep = new THREE.Color();

  /** `most`: so many drops at the same time */
  constructor(private readonly most: number) {
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.form = new THREE.InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('drop', this.place);
    this.geo.setAttribute('form', this.form);
    this.geo.instanceCount = 0;
    this.mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uAspect: { value: this.aspect } },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      // a drop covers what lies under it
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
  }

  get texture() {
    return this.rt.texture;
  }

  /** something that is drawn with its shader (to compile it ahead of time) */
  get sample(): THREE.Object3D {
    return new THREE.Mesh(this.geo, this.mat);
  }

  /** the canvas in real pixels: the drops are out of focus, half of them are enough */
  setSize(w: number, h: number) {
    this.rt.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.mat.uniforms.uAspect.value = this.aspect = w / h;
    // it has been raining for a while
    if (!this.drops.length) {
      for (let i = 0; i < this.most * 0.5; i++) this.hit();
      for (const d of this.drops) d.r *= 0.5 + 0.5 * Math.random();
    }
  }

  private add(x: number, y: number, r: number, dry: number) {
    if (this.drops.length >= this.most) return;
    this.drops.push({ x, y, r, vx: 0, vy: 0, dx: 0, dy: -1, long: 1, age: 0, seed: Math.random(), grip: 0.7 + Math.random(), turn: Math.random(), way: 0, gap: r, dry });
  }

  /** a drop of rain hits the glass */
  private hit() {
    let x = 0;
    let y = 0;
    for (let i = 0; i < 3; i++) {
      x = (Math.random() - 0.5) * this.aspect * 1.02;
      y = (Math.random() - 0.5) * 1.02;
      // the middle of the picture, where the road is, stays clearer
      if (Math.random() < 0.12 + 0.88 * soft(0.08, 0.7, Math.hypot(x, y))) break;
    }
    const k = Math.random();
    this.add(x, y, k < 0.66 ? 0.003 + 0.0055 * Math.random() : k < 0.93 ? 0.008 + 0.008 * Math.random() : 0.014 + 0.014 * Math.random(), 1);
  }

  /** `open` 0 … 1: how much of the sky is open above the car (no rain in a tunnel), `speed` 0 … 1 */
  update(dt: number, open: number, speed: number) {
    if (dt <= 0) return;
    const { drops } = this;
    this.due += dt * open * this.most * 0.13 * (1 + 1.5 * speed);
    for (; this.due >= 1; this.due--) this.hit();

    const wind = speed * speed;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      d.age += dt;
      // its weight and the wind from the middle outwards against what holds it
      const o = Math.hypot(d.x, d.y) || 1e-3;
      const push = wind * (d.r / LIGHT) * (0.35 + 1.5 * o);
      const heavy = (d.r / HEAVY) ** 2;
      const fx = (d.x / o) * push;
      const fy = (d.y / o) * push - heavy;
      const f = Math.hypot(fx, fy) || 1e-6;
      d.turn -= dt;
      if (d.turn <= 0) {
        d.turn = 0.12 + Math.random() * 0.8;
        d.grip = 0.65 + Math.random() * 1.3;
      }
      const pace = f > d.grip ? Math.min(1.1, 0.05 + (f - d.grip) * 0.2) : 0;
      // it feels its way down the glass, never in a straight line
      const bend = pace * 0.38 * Math.sin(d.y * 70 + d.x * 31 + d.seed * 9) * (1 - speed * 0.8);
      const k = 1 - Math.exp(-dt * (pace ? 7 : 16));
      d.vx += ((fx / f) * pace - (fy / f) * bend - d.vx) * k;
      d.vy += ((fy / f) * pace + (fx / f) * bend - d.vy) * k;
      const v = Math.hypot(d.vx, d.vy);
      const rest = 1 + 0.2 * Math.min(1, heavy);
      d.long += (rest + Math.min(2.4, v / (d.r * 24)) - d.long) * Math.min(1, dt * 9);
      if (v > 0.006) {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.dx = d.vx / v;
        d.dy = d.vy / v;
        d.way += v * dt;
        if (d.way > d.gap && d.r > 0.0045) {
          // a bead stays behind
          const b = d.r * (0.15 + 0.22 * Math.random());
          const back = d.r * d.long + b * 2;
          const off = (Math.random() - 0.5) * d.r * 0.5;
          this.add(d.x - d.dx * back - d.dy * off, d.y - d.dy * back + d.dx * off, b, 2.2);
          d.r = Math.cbrt(d.r ** 3 - b ** 3 * 1.6);
          d.way = 0;
          d.gap = d.r * (0.9 + 2.6 * Math.random());
        }
        for (let j = 0; j < drops.length; j++) {
          const e = drops[j];
          if (e === d || e.r <= 0 || e.r > d.r) continue;
          const near = (d.r + e.r) * 0.82;
          const ax = e.x - d.x;
          const ay = e.y - d.y;
          if (ax * ax + ay * ay > near * near) continue;
          d.r = Math.min(LARGEST, Math.cbrt(d.r ** 3 + e.r ** 3));
          e.r = 0;
        }
      }
      d.r -= dt * (0.0005 + 0.0006 * speed) * d.dry;
    }

    // what is gone makes room; the others are handed over
    let n = 0;
    const p = this.place.array as Float32Array;
    const s = this.form.array as Float32Array;
    for (const d of drops) {
      if (d.r < SMALLEST || Math.abs(d.y) > 0.5 + d.r * 4 || Math.abs(d.x) > this.aspect / 2 + d.r * 4) continue;
      drops[n] = d;
      const i = n++ * 4;
      p[i] = d.x;
      p[i + 1] = d.y;
      // it bursts on the glass and draws together again
      p[i + 2] = d.r * (d.dry > 1 ? 1 : 1 + 0.6 * Math.exp(-d.age * 16));
      p[i + 3] = d.seed;
      s[i] = d.dx;
      s[i + 1] = d.dy;
      s[i + 2] = d.long;
      s[i + 3] = Math.min(1, d.age * 24) * soft(SMALLEST, SMALLEST * 1.7, d.r);
    }
    drops.length = n;
    this.geo.instanceCount = n;
    this.place.needsUpdate = this.form.needsUpdate = true;
  }

  /** draws the drops into their picture */
  render(r: THREE.WebGLRenderer, camera: THREE.Camera) {
    r.setRenderTarget(this.rt);
    const alpha = r.getClearAlpha();
    r.getClearColor(this.keep);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.setClearColor(this.keep, alpha);
    if (this.geo.instanceCount) r.render(this.mesh, camera);
  }

  dispose() {
    this.rt.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}
