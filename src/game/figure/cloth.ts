/**
 * The driver's clothes: suit, gloves, boots, belt and the hood under the helmet are one material. Where a
 * point lies on the figure as it was modelled decides its colour: panels, piping, seams, zip, marks. They
 * are worked out for every pixel, so their edges stay sharp however near the camera comes.
 */
import * as THREE from 'three';
import layers from '../../assets/logo/layers.json';
import type { DriverLook } from '../types';
import { makeCanvas } from '../textures';
import type { FigureData } from './data';
import { NOISE, TILT, VARYINGS, VERTEX, shade } from './glsl';
import { Rig } from './pose';

/** the letters of the logo, white on black, 4 : 1 */
let marks: THREE.Texture | null = null;
const MARK = { x: 58, y: 166, w: 1484, h: 371 };
export function markTexture() {
  if (marks) return marks;
  const c = makeCanvas(1024, 256);
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#fff';
  for (const shapes of Object.values(layers.letters as Record<string, number[][][]>))
    for (const s of shapes) {
      g.beginPath();
      for (const [x, y] of s) g.lineTo(((x - MARK.x) / MARK.w) * 1024, ((y - MARK.y) / MARK.h) * 256);
      g.fill();
    }
  marks = new THREE.CanvasTexture(c);
  marks.anisotropy = 8;
  return marks;
}

/** takes the letters off the graphics chip; they go there again when they are next seen */
export const freeMarks = () => marks?.dispose();

const num = (x: number) => x.toFixed(5);
const vec = (v: THREE.Vector3) => `vec3(${num(v.x)}, ${num(v.y)}, ${num(v.z)})`;

/** where the limbs are on the figure as modelled, for the shader (its left side; the right one is mirrored) */
function places(d: FigureData) {
  const rig = new Rig(d);
  const at = (n: string) => rig.at(n);
  const { along, thumb, back } = rig.palm(1);
  const list: Record<string, THREE.Vector3> = {
    SHOULDER: at('armL'),
    ELBOW: at('foreL'),
    WRIST: at('handL'),
    HIP: at('thighL'),
    KNEE: at('shinL'),
    ANKLE: at('footL'),
    TOE: at('toeL'),
    NECK: at('neck'),
    ALONG: along,
    THUMB: thumb,
    BACK: back,
  };
  return Object.entries(list)
    .map(([k, v]) => `const vec3 ${k} = ${vec(v)};`)
    .join('\n');
}

const SHADER = /* glsl */ `
uniform vec3 uSuit;
uniform vec3 uAccent;
uniform vec3 uBelt;
uniform sampler2D tMark;
${VARYINGS}
varying vec3 vPlain;

/** metres a pixel covers: the softness of every edge */
float gPx;
float in_(float d) { return smoothstep(-gPx, gPx, d); }
float band(float d, float w) { return in_(w - abs(d)); }
/** a groove or a ridge */
float bump(float d, float w) { d /= w; return exp(-d * d); }
/** what is too fine for a pixel fades out */
float fine(float size) { return clamp(1.6 - gPx * 3.2 / size, 0.0, 1.0); }

${NOISE}
${TILT}

struct Cloth { vec3 color; float rough; float metal; float h; };

/** the mark, its middle at o, so wide; x to the reader's right */
float mark(vec2 p, vec2 o, float w) {
  vec2 u = (p - o) / vec2(w, w * 0.25) + 0.5;
  if (u.x < 0.0 || u.y < 0.0 || u.x > 1.0 || u.y > 1.0) return 0.0;
  return smoothstep(0.35, 0.65, textureLod(tMark, u, log2(max(1.0, gPx * 1400.0 / w))).r);
}

const vec3 INK = vec3(0.012, 0.0125, 0.0145);
const vec3 PALE = vec3(0.86, 0.86, 0.84);
const vec3 STEEL = vec3(0.62, 0.63, 0.65);

void seam(inout Cloth c, float d, float fineness) {
  c.h -= 0.0011 * bump(d, 0.0016);
  // two rows of stitches beside it
  float s = bump(abs(d) - 0.0045, 0.0009) * fineness;
  c.h -= 0.0005 * s;
  c.color *= 1.0 - 0.28 * bump(d, 0.0013) - 0.12 * s;
}

Cloth suit(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  float left = sign(p.x);
  vec3 base = uSuit * 0.8, second = uAccent * 0.82;
  Cloth c = Cloth(base, 0.78, 0.0, 0.0);
  float stitches = fine(0.0018);
  // piping that shows on every suit: pale, or dark where the suit is pale itself
  float lum = dot(uSuit, vec3(0.3, 0.6, 0.1)), lum2 = dot(uAccent, vec3(0.3, 0.6, 0.1));
  vec3 pipe = lum > 0.45 || lum2 > 0.6 ? INK * 2.0 : PALE * 0.9;
  vec3 trim = lum < 0.03 ? uAccent * 0.25 + 0.016 : INK * 1.2;
  vec3 print = lum > 0.35 ? INK : PALE;
  vec3 print2 = lum2 > 0.35 ? INK : PALE;

  // ---- along the arm: s from the shoulder; round it: the outer side, the front
  vec3 a1 = normalize(ELBOW - SHOULDER), a2 = normalize(WRIST - ELBOW);
  vec3 o1 = normalize(vec3(-a1.y, a1.x, 0.0));
  vec3 o2 = normalize(o1 - a2 * dot(o1, a2));
  float armhole = q.x - 0.178 - max(0.16 * (q.y - 1.36), 0.9 * (1.30 - q.y));
  if (armhole > 0.0 && q.y > 1.0) {
    bool fore = dot(q - ELBOW, normalize(a1 + a2)) > 0.0;
    vec3 from = fore ? ELBOW : SHOULDER, ax = fore ? a2 : a1, o = fore ? o2 : o1;
    float upper = distance(SHOULDER, ELBOW), whole = upper + distance(ELBOW, WRIST);
    float s = dot(q - from, ax) + (fore ? upper : 0.0);
    float fr = dot(q - from, cross(o, ax)), side = dot(q - from, o);
    float ang = atan(fr, side);
    // the colour of the shoulder runs down the outside in a point
    float yoke = 0.052 + 0.183 * pow(0.5 + 0.5 * cos(ang), 2.3) - s;
    c.color = mix(c.color, second, in_(yoke));
    c.color = mix(c.color, pipe, band(yoke + 0.0045, 0.0028));
    seam(c, yoke, stitches);
    // below it a fine line, the stretch panel inside the elbow, the knitted cuff
    float line = abs(ang) * 0.044 - 0.0045;
    c.color = mix(c.color, second, in_(-line) * in_(s - 0.262));
    float inside = 0.052 - length(vec2((s - upper) * 0.62, (3.14159 - abs(ang)) * 0.045));
    c.color = mix(c.color, trim, in_(inside));
    c.h += 0.0008 * in_(inside) * cos(s * 760.0) * fine(0.008);
    seam(c, inside, stitches);
    float cuff = s - (whole - 0.03);
    float knit = in_(cuff);
    c.color = mix(c.color, trim, knit);
    c.h += knit * 0.0006 * cos(ang * 46.0) * fine(0.004);
    seam(c, cuff, stitches);
    // the mark on the upper arm, read from the side
    float m = mark(vec2(fr * left, -s), vec2(0.0, -0.088), 0.085) * step(0.0, side);
    c.color = mix(c.color, print2, m);
    seam(c, armhole, stitches * in_(1.40 - q.y));
  } else if (q.y > 1.0) {
    // ---- the body: the shoulders up to the raglan seam in the second colour, dark sides, zip, marks
    float back = step(p.z, 0.0);
    float yoke = dot(vec2(q.x - 0.056, q.y - 1.485), vec2(0.8125, 0.5830));
    c.color = mix(c.color, second, in_(yoke));
    c.color = mix(c.color, pipe, band(yoke + 0.0045, 0.0028));
    seam(c, yoke, stitches);
    // the dark sides: narrow under the arm, wide at the ribs, narrow again at the belt
    float flank = 0.020 + 0.030 * smoothstep(1.37, 1.21, q.y) - 0.034 * smoothstep(1.20, 1.035, q.y) - abs(q.z + 0.006);
    flank = min(flank, (q.x - 0.06) * 0.6);
    flank = min(flank, -yoke - 0.010);
    c.color = mix(c.color, trim, in_(flank));
    c.color = mix(c.color, second, band(flank + 0.0075, 0.0034) * in_(-yoke - 0.008));
    c.h += in_(flank) * 0.0006 * cos(q.y * 520.0) * fine(0.012);
    seam(c, flank, stitches);
    // ribs of the stretch panel in the small of the back
    float ribs = back * in_(min(0.088 - q.x, 0.046 - abs(q.y - 1.112)));
    c.h += ribs * 0.0010 * cos(q.y * 700.0) * fine(0.009);
    c.color *= 1.0 - 0.12 * ribs;
    // the zip under its flap
    float flap = p.x + 0.012;
    if (p.z > 0.0) {
      seam(c, flap - 0.026, stitches);
      c.color *= 1.0 - 0.3 * bump(flap - 0.026, 0.0012);
    }
    // the marks: on the chest below the shoulders, larger on the back
    float m = back > 0.5 ? mark(vec2(-p.x, p.y), vec2(0.0, 1.325), 0.26) : mark(p.xy, vec2(0.0, 1.335), 0.235);
    c.color = mix(c.color, print, m);
    c.h += m * 0.0003;
    // straps on the shoulders, strong enough to lift the driver out by them
    float strap = max(abs(q.z + 0.004) - 0.019, abs(q.x - 0.131) - 0.040);
    strap = max(strap, 1.43 - q.y);
    c.color = mix(c.color, trim, in_(-strap));
    c.h += 0.0020 * smoothstep(0.002, -0.002, strap);
    c.color = mix(c.color, trim + 0.16, bump(strap + 0.0045, 0.0008) * stitches);
    // the collar: a soft band around the neck, its edge in the second colour
    float depth = q.z > 0.022 ? 0.094 : 0.062;
    float collar = (1.0 - length(vec2(q.x / 0.069, (q.z - 0.022) / depth))) * 0.066;
    collar = min(collar, q.y - 1.482);
    c.color = mix(c.color, trim, in_(collar));
    c.color = mix(c.color, second, band(q.y - 1.5525, 0.0026) * in_(collar));
    c.h += in_(collar) * 0.0004 * cos(q.y * 1500.0) * fine(0.004);
    seam(c, collar, stitches);
  } else {
    // ---- along the leg: the outer side carries the colour
    float t = clamp((HIP.y - q.y) / (HIP.y - KNEE.y), 0.0, 2.0);
    vec3 ax = q.y > KNEE.y ? mix(HIP, KNEE, t) : mix(KNEE, ANKLE, (KNEE.y - q.y) / (KNEE.y - ANKLE.y));
    vec2 w = q.xz - ax.xz;
    float ang = atan(w.y, w.x);
    float stripe = 0.020 + 0.016 * smoothstep(0.95, 0.60, q.y) + 0.03 * smoothstep(0.55, 0.25, q.y) - abs(ang - 0.1) * 0.072;
    float sweep = 0.285 + 0.11 * cos(ang - 0.1) - q.y;
    float area = max(stripe, sweep);
    c.color = mix(c.color, second, in_(area));
    c.color = mix(c.color, pipe, band(area + 0.0045, 0.0028));
    seam(c, area, stitches);
    // stretch panels behind the knees and between the legs
    float inner = min(0.030 - abs(abs(ang) - 3.14159) * 0.075, (0.84 - q.y) * 0.35);
    inner = max(inner, 0.05 - length(vec2((q.y - KNEE.y) * 0.8, (ang + 1.75) * 0.06)));
    inner = min(inner, -area - 0.01);
    c.color = mix(c.color, trim, in_(inner));
    c.h += in_(inner) * 0.0008 * cos(q.y * 620.0) * fine(0.01);
    seam(c, inner, stitches);
    // a padded piece over the knee
    float pad = 0.082 - length(vec2(q.y - KNEE.y - 0.01, max(0.0, abs(ang - 1.45) - 0.35) * 0.095));
    seam(c, pad, stitches * in_(-area));
    c.h += 0.0012 * smoothstep(-0.002, 0.004, pad) * in_(-area - 0.004);
    // the mark down the thigh
    float m = mark(vec2(0.71 - q.y, (0.1 - ang) * 0.075 * left), vec2(0.0), 0.155) * step(abs(ang), 1.2);
    c.color = mix(c.color, print2, m * in_(area));
    seam(c, q.y - 0.145, stitches);
  }
  // the cloth: a fine twill, soft dents
  float twill = sin((p.x + p.y + p.z * 0.5) * 5200.0) * sin((p.x - p.y + p.z * 0.5) * 5200.0);
  c.h += 0.00007 * twill * fine(0.0012);
  c.color *= 1.0 + 0.05 * twill * fine(0.0012);
  c.h += 0.0020 * (noise(p * 24.0) - 0.5) + 0.0008 * (noise(p * 61.0) - 0.5);
  c.color *= 0.93 + 0.12 * noise(p * 13.0);
  return c;
}

Cloth glove(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z) - WRIST;
  float u = dot(q, ALONG), v = dot(q, THUMB);
  float back = vInfo.z / 255.0, finger = vInfo.w / 255.0;
  float stitches = fine(0.0015);
  // dark suede; the back of the hand in the second colour
  Cloth c = Cloth(INK * 1.7, 0.92, 0.0, 0.0);
  float up = smoothstep(0.50, 0.62, back);
  vec3 second = uAccent * 0.8;
  float hand = 1.0 - smoothstep(0.0, 0.03, finger);
  float plate = min(min(u - 0.012, 0.094 - u), 0.036 - abs(v - 0.001) - 0.10 * max(0.0, 0.05 - u));
  float on = in_(plate) * up * hand;
  c.color = mix(c.color, second, on);
  c.rough = mix(c.rough, 0.66, on);
  c.h += 0.0011 * smoothstep(-0.0012, 0.0012, plate) * up * hand;
  c.color = mix(c.color, INK * 1.4, bump(plate - 0.004, 0.0007) * up * hand * 0.8);
  // a strip of the same along every finger, ribs over its joints
  float strip = min(min(finger - 0.10, 0.80 - finger) * 0.075, (back - 0.80) * 0.03);
  c.color = mix(c.color, second, in_(strip) * step(0.03, finger));
  c.h += 0.0007 * smoothstep(-0.001, 0.001, strip) * step(0.03, finger);
  float ribs = up * (hand * in_(min(u - 0.094, 0.110 - u)) + step(0.03, finger) * bump(finger - 0.46, 0.10));
  c.h += ribs * 0.0007 * cos((hand > 0.5 ? u : finger * 0.085) * 1500.0) * fine(0.005);
  // the palm grips: a fine print of rubber
  vec2 g = fract(vec2(u + v, u - v) * 230.0) - 0.5;
  float grip = smoothstep(0.30, 0.18, length(g)) * (1.0 - smoothstep(0.30, 0.42, back)) * fine(0.0045);
  c.color += grip * 0.018;
  c.rough -= grip * 0.35;
  c.h += grip * 0.0003;
  // the seams are sewn outside, along the fingers and the edge of the hand
  c.h += 0.0009 * bump(back - 0.46, 0.05) * step(0.004, u) * stitches;
  c.color *= 1.0 - 0.25 * bump(back - 0.46, 0.03) * step(0.004, u);
  // the wrist is drawn in, a strap over it, then the cuff in the colour of the suit's shoulders
  float cuff = -0.014 - u;
  c.color = mix(c.color, second, in_(cuff));
  c.color = mix(c.color, INK * 1.6, in_(-0.0465 - u));
  seam(c, cuff, stitches);
  seam(c, -0.0465 - u, stitches);
  float strap = 0.010 - abs(u + 0.004);
  c.color = mix(c.color, INK * 2.2, in_(strap));
  c.h += 0.0012 * smoothstep(-0.001, 0.001, strap);
  float m = mark(vec2(-v * sign(p.x), -u), vec2(0.0, 0.031), 0.052) * up;
  c.color = mix(c.color, dot(uAccent, vec3(0.3, 0.6, 0.1)) > 0.35 ? INK : PALE, m);
  c.h += 0.0006 * (noise(p * 130.0) - 0.5);
  return c;
}

Cloth boot(vec3 p) {
  vec3 q = vec3(abs(p.x), p.y, p.z);
  vec3 f = normalize(vec3(TOE.x - ANKLE.x, 0.0, TOE.z - ANKLE.z));
  float u = dot(q - ANKLE, f), v = dot(q - ANKLE, vec3(f.z, 0.0, -f.x)), y = q.y;
  // dark suede, smooth leather round the heel and over the toes
  Cloth c = Cloth(INK * 1.9, 0.86, 0.0, 0.0);
  float stitches = fine(0.0015);
  vec3 second = uAccent * 0.8;
  float heel = min(0.060 - abs(y - 0.044) * 0.9, 0.012 - u - 0.5 * (y - 0.03));
  float cap = min(u - 0.150 + 0.9 * max(0.0, y - 0.03), 1.0);
  float smooth_ = in_(max(heel, cap));
  c.color = mix(c.color, INK * 1.3, smooth_);
  c.rough = mix(c.rough, 0.42, smooth_);
  seam(c, heel, stitches);
  seam(c, cap, stitches);
  // a fine sweep of the second colour along the side
  float sweep = 0.0025 + 0.008 * smoothstep(0.10, 0.0, u) - abs(y - 0.036 - 0.34 * max(0.0, 0.085 - u)) * 0.9;
  sweep = min(sweep, min(u - 0.002, min(0.130 - u, 0.078 - y)));
  float on = in_(sweep) * smoothstep(0.014, 0.018, abs(v));
  c.color = mix(c.color, second, on);
  c.rough = mix(c.rough, 0.5, on);
  seam(c, sweep, 0.0);
  // the tongue with its laces
  float tongue = min(0.019 - abs(v), min(u - 0.030, 0.118 - u));
  float on2 = in_(tongue) * step(0.05, y);
  float row = cos(u * 330.0);
  c.h += on2 * 0.0014 * smoothstep(0.2, 0.9, row) * fine(0.008);
  c.color = mix(c.color, INK * 4.5, on2 * smoothstep(0.35, 0.75, row));
  // a strap over the ankle, its edges in the second colour
  float strap = 0.013 - abs(y - 0.112 + 0.28 * u);
  c.color = mix(c.color, INK * 1.4, in_(strap));
  c.color = mix(c.color, second, band(strap - 0.0025, 0.0011));
  c.h += 0.0014 * smoothstep(-0.001, 0.001, strap);
  // the thin rubber sole, turned up at the heel
  float sole = 0.012 + 0.016 * smoothstep(-0.030, -0.055, u) + 0.004 * smoothstep(0.14, 0.2, u) - y;
  float s = in_(sole);
  c.color = mix(c.color, vec3(0.03), s);
  c.rough = mix(c.rough, 0.88, s);
  seam(c, sole, 0.0);
  c.h += 0.0004 * (noise(p * 90.0) - 0.5);
  return c;
}

Cloth hoodCloth(vec3 p) {
  float a = atan(p.x, p.z - 0.04);
  return Cloth(PALE * 0.9, 0.9, 0.0, 0.0005 * cos(a * 95.0) * fine(0.004) + 0.001 * (noise(p * 60.0) - 0.5));
}

Cloth beltCloth(vec3 p) {
  float tape = cos(p.y * 900.0) * cos((atan(p.x, p.z)) * 420.0);
  float buckle = max(abs(p.x) - 0.026, abs(p.y - 1.018) - 0.021);
  float b = in_(-buckle) * step(0.0, p.z);
  Cloth c = Cloth(INK * 1.6, 0.7, 0.0, 0.0003 * tape * fine(0.005) * (1.0 - b));
  c.color = mix(c.color, STEEL, b);
  c.rough = mix(c.rough, 0.32, b);
  c.metal = b;
  c.h += 0.002 * smoothstep(0.0015, -0.0015, buckle) * step(0.0, p.z);
  return c;
}

Cloth strapCloth(vec3 p) {
  // webbing: ribs across, thicker edges sewn along both sides
  float e = abs(vInfo.z / 255.0 - 0.5) * 2.0, near = fine(0.0016);
  float ribs = sin((p.y + p.z) * 3600.0);
  Cloth c = Cloth(uBelt * (0.72 + 0.10 * ribs * near), 0.62, 0.0, 0.00012 * ribs * near);
  float hem = smoothstep(0.80, 0.86, e);
  c.h += 0.0005 * hem;
  c.color *= 1.0 - 0.35 * bump(e - 0.79, 0.035);
  // a pale thread along the middle of each edge
  c.color = mix(c.color, uBelt * 0.5 + 0.12, 0.6 * bump(e - 0.91, 0.02) * near);
  return c;
}

Cloth carbonCloth(vec3 p) {
  vec2 w = vec2(p.x + p.z, p.y + p.z * 0.4) * 420.0;
  float over = step(0.5, fract((floor(w.x) + floor(w.y)) * 0.5)) * fine(0.0035);
  return Cloth(vec3(0.016 + 0.016 * over), 0.34, 0.3, 0.0);
}

Cloth knitCloth(vec3 p) {
  // knitted: rows of loops, two stripes near the ends of every turn
  float u = vInfo.z / 255.0, v = vInfo.w / 255.0, near = fine(0.004);
  vec2 g = vec2(u * 26.0, (p.y * 1.3 + p.z) * 260.0);
  float loops = abs(sin(g.x * 3.14159)) * (0.65 + 0.35 * sin(g.y * 2.0 + 3.14159 * floor(g.x)));
  float stripe = in_(0.04 - abs(v - 0.86)) + in_(0.04 - abs(v - 0.70));
  vec3 other = dot(uAccent, vec3(0.3, 0.6, 0.1)) > 0.35 ? uSuit * 0.8 : PALE;
  vec3 col = mix(uAccent * 0.78, other, min(1.0, stripe));
  return Cloth(col * mix(0.86, 0.62 + 0.42 * loops, near), 0.94, 0.0, 0.0012 * loops * near);
}

Cloth capCloth(vec3 p, int kind) {
  // a cap of six sewn pieces, the name on its front; rows of stitches along the brim
  vec3 second = uAccent * 0.8;
  vec3 other = dot(uAccent, vec3(0.3, 0.6, 0.1)) > 0.35 ? INK : PALE;
  float st = fine(0.0016);
  Cloth c = Cloth(second, 0.85, 0.0, 0.0);
  if (kind == 13) {
    float d = length(vec2(p.x * 0.92, p.z - 0.075));
    c.color = mix(uSuit * 0.8, second * 0.6, dot(uSuit - uAccent, uSuit - uAccent) < 0.01 ? 1.0 : 0.0);
    float row = fract(d / 0.0085) - 0.5;
    c.h -= 0.0004 * bump(row * 0.0085, 0.0009) * st;
    c.color *= 1.0 - 0.2 * bump(row * 0.0085, 0.0007) * st;
  } else {
    float a = atan(p.x, p.z - 0.048), part = 1.0471976;
    float r = length(vec2(p.x, p.z - 0.048));
    float e = (abs(fract(a / part) - 0.5) - 0.5) * part * r;
    seam(c, e, st);
    // holes for the air, the button on top
    vec2 hole = vec2((fract(a / part) - 0.5) * part * r, p.y - 1.762);
    float o = length(hole) - 0.0022;
    c.color = mix(c.color, c.color * 0.35, in_(-o));
    c.h += 0.0004 * bump(o - 0.0008, 0.0008) * st;
    if (p.z > 0.06) c.color = mix(c.color, other, mark(p.xy, vec2(0.0, 1.728), 0.072));
    c.color = mix(c.color, uSuit * 0.8, in_(0.0085 - r) * step(1.77, p.y));
  }
  float twill = sin((p.x + p.y) * 4200.0) * sin((p.x - p.y + p.z) * 4200.0);
  c.h += 0.00006 * twill * fine(0.0015);
  return c;
}

// one way out: with a return in every branch the compiler of Direct3D cannot tell that the result is always set
Cloth cloth(vec3 p) {
  int kind = int(vInfo.x + 0.5);
  Cloth c = Cloth(vPlain, vInfo.z / 255.0, vInfo.w / 255.0, 0.0);
  if (kind == 0) c = suit(p);
  else if (kind == 1) c = glove(p);
  else if (kind == 2) c = boot(p);
  else if (kind == 3) c = hoodCloth(p);
  else if (kind == 4) c = beltCloth(p);
  else if (kind == 6) c = strapCloth(p);
  else if (kind == 7) c = carbonCloth(p);
  else if (kind == 8) c = knitCloth(p);
  else if (kind == 12 || kind == 13) c = capCloth(p, kind);
  else if (kind == 9) c = Cloth(STEEL, 0.3, 1.0, 0.0);
  else if (kind == 10) c = Cloth(vec3(0.95, 0.62, 0.18), 0.2, 1.0, 0.0);
  else if (kind == 11) c = Cloth(vec3(0.62, 0.016, 0.016), 0.4, 0.0, 0.0);
  return c;
}

`;

/** the cloth of one driver, and the belts of the seat (`userData.belt` is their colour). Everything is measured on the figure as modelled */
export function clothMaterial(d: FigureData, look: Pick<DriverLook, 'suit' | 'suitAccent'>): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0 });
  const uniforms = { uSuit: { value: new THREE.Color(look.suit) }, uAccent: { value: new THREE.Color(look.suitAccent) }, uBelt: { value: new THREE.Color('#c81e1e') } };
  m.userData.belt = uniforms.uBelt.value;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { tMark: { value: markTexture() } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `${VERTEX.head}\nattribute vec3 plain;\nvarying vec3 vPlain;`).replace('#include <begin_vertex>', `${VERTEX.main}\nvPlain = plain;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${places(d)}\n${SHADER}`)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        gPx = 0.6 * length(fwidth(vRest));
        Cloth worn = cloth(vRest);
        diffuseColor.rgb = worn.color;`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = worn.rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = worn.metal;')
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
        normal = tilted(-vViewPosition, normal, worn.h, faceDirection);
        // cloth is lighter where it is seen along its surface
        diffuseColor.rgb *= 1.0 + 0.5 * (1.0 - worn.metal) * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 3.0);`,
      )
      .replace('#include <aomap_fragment>', shade(0.45));
  };
  m.customProgramCacheKey = () => 'cloth';
  return m;
}

