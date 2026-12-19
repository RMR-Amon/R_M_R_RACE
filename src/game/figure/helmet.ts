/**
 * The helmet: a shell in the shape of today's racing helmets, painted in the driver's colours under clear
 * lacquer, a mirrored visor with a strip against the sun, air intakes, a small spoiler at the back, the posts
 * of the neck support. Its colours are worked out for every pixel, as those of the suit are.
 */
import * as THREE from 'three';
import type { DriverLook } from '../types';
import { markTexture } from './cloth';
import { VARYINGS, VERTEX } from './glsl';
import { Soup, type P3 } from './soup';
import { madeOnce, type Making, type Once, type Steps } from '../world/steps';

/** the middle of the helmet on the figure as modelled, its half-width, half-height, and how far it reaches forwards and back */
export const HELMET = { at: [0, 1.668, 0.045] as const, half: [0.1272, 0.135, 0.157, 0.17] as const };

/** height above the middle, half-width, front, back, how square a slice is */
const SHAPE = [
  [-0.136, 0.092, 0.108, 0.078, 2.2],
  [-0.122, 0.104, 0.135, 0.095, 2.4],
  [-0.095, 0.1145, 0.1515, 0.112, 2.55],
  [-0.06, 0.1213, 0.157, 0.129, 2.45],
  [-0.02, 0.126, 0.156, 0.1435, 2.3],
  [0.02, 0.1272, 0.15, 0.1505, 2.2],
  [0.058, 0.1215, 0.1345, 0.1465, 2.15],
  [0.09, 0.106, 0.11, 0.128, 2.1],
  [0.113, 0.0805, 0.079, 0.0955, 2.05],
  [0.127, 0.05, 0.048, 0.058, 2],
  [0.134, 0.0, 0.0, 0.0, 2],
];
/** a slice at height y: a smooth curve through the numbers above; half-width, front, back and how square it is, in SL */
const SL = new Float64Array(4);
function slice(y: number) {
  let i = 0;
  while (i < SHAPE.length - 2 && SHAPE[i + 1][0] < y) i++;
  const a = SHAPE[i];
  const b = SHAPE[i + 1];
  const o = SHAPE[Math.max(0, i - 1)];
  const c = SHAPE[Math.min(SHAPE.length - 1, i + 2)];
  const h = b[0] - a[0];
  const t = Math.min(1, Math.max(0, (y - a[0]) / h));
  const t2 = t * t;
  const t3 = t * t * t;
  for (let k = 1; k < 5; k++) {
    const m0 = i ? ((b[k] - o[k]) / (b[0] - o[0])) * h : b[k] - a[k];
    const m1 = i < SHAPE.length - 2 ? ((c[k] - a[k]) / (c[0] - a[0])) * h : (b[k] - a[k]) * 1.6;
    SL[k - 1] = (2 * t3 - 3 * t2 + 1) * a[k] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * b[k] + (t3 - t2) * m1;
  }
  return SL;
}
const pow = (x: number, e: number) => Math.sign(x) * Math.abs(x) ** e;
/** across and along the head at the angle `az` on the slice in SL (the helmet is built from many thousands of them: no arrays) */
let SX = 0;
let SZ = 0;
function around(az: number) {
  const e = SL[3];
  const c = Math.cos(az);
  SX = SL[0] * pow(Math.sin(az), 2 / e);
  SZ = (c > 0 ? SL[1] : SL[2]) * pow(c, 2 / e);
}
/** the shell at the angle `az` (0 = the face, + = left) and the height y */
function skin(az: number, y: number): P3 {
  slice(y);
  around(az);
  return [SX, y, SZ];
}
function normal(az: number, y: number): P3 {
  // (at the very top every direction round the head is the same one)
  if (y > 0.131) return [0, 1, 0];
  const d = 0.004;
  slice(y);
  around(az + 0.03);
  const [ax, az1] = [SX, SZ];
  around(az - 0.03);
  const u0 = ax - SX;
  const u2 = az1 - SZ;
  const [y1, y0] = [Math.min(0.1335, y + d), Math.max(-0.136, y - d)];
  slice(y1);
  around(az);
  const [cx, cz] = [SX, SZ];
  slice(y0);
  around(az);
  const [v0, v1, v2] = [cx - SX, y1 - y0, cz - SZ];
  const u1 = 0;
  const n0 = v1 * u2 - v2 * u1;
  const n1 = v2 * u0 - v0 * u2;
  const n2 = v0 * u1 - v1 * u0;
  const l = -Math.hypot(n0, n1, n2) || 1;
  return [n0 / l, n1 / l, n2 / l];
}
/** what a point is made of */
const PAINT = 0;
const RUBBER = 1;
const CARBON = 2;
const METAL = 3;
const HOLE = 4;

/** the opening for the eyes, its upper and lower edge at an angle */
const PORT = 1.74;
const port = (az: number, v: number, grow: number) => {
  const t = az / PORT;
  const lo = -0.047 + 0.026 * t * t - grow;
  const hi = 0.06 - 0.028 * t * t + grow;
  const mid = (lo + hi) / 2;
  // its ends are round
  const end = Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 7));
  return mid + (lo + (hi - lo) * v - mid) * end;
};
const off = (az: number, y: number, d: number): P3 => {
  const [p, n] = [skin(az, y), normal(az, y)];
  return [p[0] + n[0] * d, p[1] + n[1] * d, p[2] + n[2] * d];
};

function* build(low: boolean): Making<THREE.BufferGeometry> {
  const s = new Soup();
  const q = (hi: number, lo: number) => (low ? lo : hi);
  // the shell; rows closer together towards the top, where it bends most
  const rows = q(30, 14);
  yield* s.as(PAINT).gridSteps(q(60, 28), rows, (u, v) => {
    const y = -0.136 + 0.27 * Math.sin((v ** 0.94 * Math.PI) / 2);
    const az = (u - 0.5) * 2 * Math.PI;
    return [skin(az, Math.min(0.134, y)), normal(az, Math.min(0.134, y))];
  });
  // the lower edge: a soft lip of rubber, the dark lining behind it
  yield* s.as(RUBBER).gridSteps(q(48, 22), q(6, 3), (u, v) => {
    const az = (u - 0.5) * 2 * Math.PI;
    const a = (v - 0.5) * Math.PI * 1.5;
    const [x, , z] = skin(az, -0.135);
    const l = Math.hypot(x, z);
    const [c, t] = [Math.cos(a), Math.sin(a)];
    return [[x + (x / l) * (c * 0.0055 - 0.002), -0.1365 + t * 0.0055, z + (z / l) * (c * 0.0055 - 0.002)], [(x / l) * c, t, (z / l) * c]];
  });
  yield* s.as(RUBBER).gridSteps(q(32, 16), 2, (u, v) => {
    const az = (0.5 - u) * 2 * Math.PI;
    const [x, , z] = skin(az, -0.135);
    const k = 0.98 - 0.3 * v;
    const l = Math.hypot(x, z);
    return [[x * k, -0.138 + 0.05 * v, z * k], [(-x / l) * 0.5, -0.86, (-z / l) * 0.5]];
  });
  // the seal round the opening for the eyes
  yield* s.as(RUBBER).sheetSteps(q(44, 20), q(4, 3), (u, v) => {
    const az = (u - 0.5) * 2 * (PORT + 0.05);
    return off(az, port(az / (1 + 0.05 / PORT), v, 0.0065), 0.0016);
  });
  // the spoiler at the back
  yield* s.as(low ? PAINT : CARBON).sheetSteps(q(26, 12), q(5, 3), (u, v) => {
    const t = u * 2 - 1;
    const az = Math.PI + t * 1.12;
    // it grows out of the shell and runs out at both ends
    const size = 1 - Math.abs(t) ** 2.6;
    // from below the tip round it to the top
    const k = v < 0.5 ? v * 2 : (1 - v) * 2;
    const y = v < 0.5 ? -0.024 + 0.025 * k : 0.018 - 0.0145 * k;
    return off(az, 0.062 + 0.012 * t * t + y * (0.25 + 0.75 * size), 0.0006 + 0.0185 * size * k ** 1.5);
  });
  if (low) return s.geometry();

  // ---- what is only seen from near
  const M = new THREE.Matrix4();
  const Y = new THREE.Vector3(0, 1, 0);
  const on = (az: number, y: number, d: number) => {
    const n = normal(az, y);
    return M.clone().compose(new THREE.Vector3(...off(az, y, d)), new THREE.Quaternion().setFromUnitVectors(Y, new THREE.Vector3(...n)), new THREE.Vector3(1, 1, 1));
  };
  for (const side of [1, -1]) {
    // the visor turns round these
    s.as(RUBBER).solid(new THREE.CylinderGeometry(0.0145, 0.0165, 0.006, 28), on(side * 1.6, 0.012, 0.0085));
    s.as(METAL).solid(new THREE.CylinderGeometry(0.0055, 0.0055, 0.003, 6), on(side * 1.6, 0.012, 0.0125));
    // posts for the straps of the neck support
    s.as(RUBBER).solid(new THREE.CylinderGeometry(0.0095, 0.0115, 0.004, 18), on(side * 2.02, -0.062, 0.002));
    s.as(METAL).solid(new THREE.CylinderGeometry(0.0062, 0.0046, 0.009, 14), on(side * 2.02, -0.062, 0.007));
    // intakes on the forehead: a scoop open to the front
    const scoop = function* (x0: number, half: number, z0: number, z1: number, high: number): Steps {
      /** the shell above x, z */
      const top = (x: number, z: number, d: number): P3 => {
        let [a, b] = [0.02, 0.134];
        for (let i = 0; i < 22; i++) {
          const y = (a + b) / 2;
          const sl = slice(y);
          if ((Math.abs(x) / sl[0]) ** sl[3] + (Math.abs(z) / (z > 0 ? sl[1] : sl[2])) ** sl[3] < 1) a = y;
          else b = y;
        }
        const n = normal(Math.atan2(x, z), Math.min(a, 0.13));
        return [x + n[0] * d, a + n[1] * d, z + n[2] * d];
      };
      const h = (u: number, v: number) => 0.0008 + high * (1 - v) ** 1.3 * (1 - Math.abs(2 * u - 1) ** 4);
      yield* s.as(CARBON).sheetSteps(10, 8, (u, v) => top(side * x0 + (u - 0.5) * 2 * half, z0 + (z1 - z0) * v, h(u, v)));
      yield* s.as(HOLE).sheetSteps(10, 1, (u, v) => top(side * x0 + (u - 0.5) * 1.8 * half, z0 - 0.0016 * (1 - v), 0.0004 + (h(0.05 + u * 0.9, 0) - 0.0016) * v));
    };
    yield* scoop(0.036, 0.0165, 0.098, 0.035, 0.0085);
    yield* scoop(0.052, 0.013, -0.015, -0.07, 0.007);
    // slots in the chin, and where the air leaves at the back
    yield* s.as(HOLE).sheetSteps(6, 3, (u, v) => off(side * 0.5 + (u - 0.5) * 0.24, -0.0925 + (v - 0.5) * 0.014 * Math.sqrt(1 - Math.abs(2 * u - 1) ** 5 * 0.9), 0.0012));
    yield* s.as(HOLE).sheetSteps(8, 3, (u, v) => off(Math.PI + side * 0.42 + (u - 0.5) * 0.34, -0.066 + (v - 0.5) * 0.013 * Math.sqrt(1 - Math.abs(2 * u - 1) ** 5 * 0.9), 0.0012));
  }
  // the intake in the middle of the chin with its frame
  yield* s.as(CARBON).sheetSteps(14, 4, (u, v) => {
    const round = Math.sqrt(1 - Math.abs(2 * u - 1) ** 7);
    return off((u - 0.5) * 0.68, -0.0925 + (v - 0.5) * 0.029 * round, 0.0008 + 0.0042 * (1 - Math.abs(2 * v - 1) ** 5) * round);
  });
  yield* s.as(HOLE).sheetSteps(12, 2, (u, v) => off((u - 0.5) * 0.54, -0.0925 + (v - 0.5) * 0.0145 * Math.sqrt(1 - Math.abs(2 * u - 1) ** 6), 0.0056));
  return s.geometry();
}

function* buildVisor(low: boolean): Making<THREE.BufferGeometry> {
  const s = new Soup();
  const [nu, nv] = low ? [18, 3] : [52, 10];
  yield* s.as(PAINT).sheetSteps(nu, nv, (u, v) => {
    const az = (u - 0.5) * 2 * (PORT - 0.03);
    const edge = low ? 0 : 0.0022 * Math.max(0, Math.abs(2 * v - 1) - 0.8) * 5;
    return off(az, port(az, v, -0.001), 0.0062 - edge);
  });
  // the tab to open it by
  if (!low) yield* s.as(RUBBER).sheetSteps(6, 2, (u, v) => off(0.62 + (u - 0.5) * 0.16, -0.0425 + (v - 0.5) * 0.009, 0.0085));
  return s.geometry();
}

/** the shell with everything on it, and the visor: shared by all drivers */
const shapes = new Map<string, Once<THREE.BufferGeometry>>();
function shape(what: 'shell' | 'visor', low: boolean) {
  const key = `${what}${low}`;
  let s = shapes.get(key);
  if (!s) shapes.set(key, (s = madeOnce(() => (what === 'shell' ? build(low) : buildVisor(low)))));
  return s;
}

/** both, made ahead a little at a time (a sharp shell takes a weak device a tenth of a second) */
export function* prepareHelmet(low: boolean): Steps {
  yield* shape('shell', low).ahead();
  yield* shape('visor', low).ahead();
}

export const helmetGeometry = (what: 'shell' | 'visor', low: boolean) => shape(what, low).now();

const HEAD = /* glsl */ `
${VARYINGS}
uniform sampler2D tMark;
float gPx;
float in_(float d) { return smoothstep(-gPx, gPx, d); }
float mark(vec2 p, vec2 o, float w) {
  vec2 u = (p - o) / vec2(w, w * 0.25) + 0.5;
  if (u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0) return 0.0;
  return smoothstep(0.35, 0.65, textureLod(tMark, u, log2(max(1.0, gPx * 1400.0 / w))).r);
}`;

const PAINTING = /* glsl */ `
uniform vec3 uBase;
uniform vec3 uSecond;
${HEAD}
vec3 gCoat;
/** colour; roughness, metalness, how much lacquer lies over it */
vec3 painted(vec3 p) {
  int kind = int(vInfo.x + 0.5);
  gCoat = vec3(0.34, 0.0, 1.0);
  if (kind == 1) { gCoat = vec3(0.75, 0.0, 0.0); return vec3(0.012); }
  if (kind == 3) { gCoat = vec3(0.25, 1.0, 0.0); return vec3(0.6); }
  if (kind == 4) { gCoat = vec3(0.95, 0.0, 0.0); return vec3(0.0015); }
  if (kind == 2) {
    // carbon fibre: threads that lie across each other
    vec2 w = vec2(p.x + p.z, p.y + p.z * 0.4) * 420.0;
    float near = clamp(1.6 - gPx * 1100.0, 0.0, 1.0);
    float over = step(0.5, fract((floor(w.x) + floor(w.y)) * 0.5));
    gCoat = vec3(0.4, 0.35, 0.8);
    return vec3(0.018 + 0.016 * over * near);
  }
  float x = abs(p.x), lum = dot(uBase, vec3(0.3, 0.6, 0.1)), lum2 = dot(uSecond, vec3(0.3, 0.6, 0.1));
  vec3 base = uBase * 0.86, second = uSecond * 0.86, ink = vec3(0.012, 0.0125, 0.0145);
  // a dark helmet gets pale lines, a pale one dark ones; two pale colours get a dark one between them
  vec3 line = lum > 0.4 ? ink : vec3(0.8);
  if (abs(lum - lum2) < 0.12) second = lum > 0.3 ? ink : vec3(0.75);
  vec3 c = base;
  // a blade of colour along each side: from a point at the chin up to the back
  float s = (0.135 - p.z) / 0.27;
  float mid = -0.082 + 0.030 * s + 0.072 * s * s;
  float flash = min(0.008 + 0.034 * s - abs(p.y - mid), (s - 0.02) * 0.2);
  c = mix(c, line, in_(flash + 0.0042));
  c = mix(c, second, in_(flash));
  // a second, thin one above it
  float thin = min(0.0022 + 0.006 * s - abs(p.y - mid - 0.021 - 0.036 * s), (s - 0.36) * 0.2);
  c = mix(c, second, in_(thin));
  // over the top: a band from the visor to the spoiler, a line on each of its sides
  float w = 0.013 + 0.019 * smoothstep(0.09, -0.12, p.z);
  float top = min(w - x, (p.y - 0.045) * 0.6);
  c = mix(c, line, in_(min(w + 0.0075 - x, (p.y - 0.045) * 0.6)) * in_(x - w - 0.0035));
  c = mix(c, second, in_(top));
  // the chin is bare carbon
  float jaw = -0.112 + 0.018 * smoothstep(0.02, 0.15, p.z) - p.y;
  c = mix(c, vec3(0.02), in_(jaw));
  // the name: on both sides behind the visor, across the back under the spoiler
  float left = sign(p.x);
  if (x > 0.075) c = mix(c, line, mark(vec2(-p.z * left, p.y), vec2(0.040 * left, 0.046), 0.064));
  if (p.z < -0.09) c = mix(c, lum2 > 0.35 ? ink : vec3(0.85), mark(vec2(-p.x, p.y), vec2(0.0, -0.002), 0.094) * in_(0.062 - x));
  return c;
}`;

/** the shell in the driver's colours */
export function helmetMaterial(look: Pick<DriverLook, 'helmet' | 'suitAccent' | 'suit'>): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ roughness: 0.34, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.035 });
  // a helmet in one colour with the suit's trim takes the suit's own colour for its pattern
  const same = look.helmet.toLowerCase() === look.suitAccent.toLowerCase();
  const uniforms = { uBase: { value: new THREE.Color(look.helmet) }, uSecond: { value: new THREE.Color(same ? look.suit : look.suitAccent) } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { tMark: { value: markTexture() } });
    s.vertexShader = s.vertexShader.replace('#include <common>', VERTEX.head).replace('#include <begin_vertex>', VERTEX.main);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${PAINTING}`)
      .replace('#include <color_fragment>', 'gPx = 0.6 * length(fwidth(vRest));\ndiffuseColor.rgb = painted(vRest);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gCoat.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gCoat.y;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= gCoat.z;');
  };
  m.customProgramCacheKey = () => 'helmet';
  return m;
}

/** a mirror in the colour the player chose; the strip against the sun carries the name */
export function visorMaterial(look: Pick<DriverLook, 'visor' | 'helmet' | 'suitAccent' | 'suit'>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 1 });
  const strip = new THREE.Color(look.suitAccent);
  const uniforms = { uTint: { value: new THREE.Color(look.visor) }, uStrip: { value: strip } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { tMark: { value: markTexture() } });
    s.vertexShader = s.vertexShader.replace('#include <common>', VERTEX.head).replace('#include <begin_vertex>', VERTEX.main);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uTint;\nuniform vec3 uStrip;\n${HEAD}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        gPx = 0.6 * length(fwidth(vRest));
        float t = atan(vRest.x, vRest.z) / ${PORT.toFixed(2)};
        float strip = vInfo.x > 0.5 ? 0.0 : in_(vRest.y - 0.0385 + 0.028 * t * t);
        // dark glass with a thin mirror on it: a little lighter and shifted in hue where it is seen from the side
        float graze = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
        diffuseColor.rgb = mix(uTint * 0.9 + 0.05, uTint.brg * 0.5 + 0.16, graze * graze * 0.7);
        if (vInfo.x > 0.5) diffuseColor.rgb = vec3(0.02);
        vec3 paint = uStrip * 0.86;
        float name = mark(vRest.xy, vec2(0.0, 0.0495), 0.066);
        paint = mix(paint, dot(uStrip, vec3(0.3, 0.6, 0.1)) > 0.35 ? vec3(0.012) : vec3(0.85), name);
        diffuseColor.rgb = mix(diffuseColor.rgb, paint, strip);`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vInfo.x > 0.5 ? 0.6 : roughness, 0.3, strip);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vInfo.x > 0.5 ? 0.0 : 1.0 - strip;');
  };
  m.customProgramCacheKey = () => 'visor';
  return m;
}
