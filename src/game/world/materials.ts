/**
 * The few shaders that draw the whole scenery: things that stand (kit.ts), plants and people, the ground
 * and the water (the road has its own file). They read light that was baked at the start (bake.ts), so a
 * pixel costs two to five texture reads instead of the dozens of a standard material with shadows.
 */
import * as THREE from 'three';
import { OPEN_HEIGHT } from './kit';
import { ROAD_FRAG, ROAD_VERT } from './roadShader';
import { DECL, HAZE, OUT, lin, type WorldUniforms } from './shared';
import type { WorldStyle } from './style';
import { SURF } from './walls';

const HASH = /* glsl */ `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}`;

// ------------------------------------------------------------------ things that stand

const KIT_VERT = /* glsl */ `
${DECL}${HAZE}
attribute vec4 tint, info;
varying vec3 vLight, vTint, vN, vRay;
varying vec4 vFog;
varying vec2 vUv;
varying float vGlow, vSnow;
flat varying vec3 vLook;
void main() {
  vec3 n = normalize(normal);
  // at its foot a thing has the light of the ground beside it, higher up that of the open sky
  float open = info.w / 255.0;
  vec3 lm = lightLod(position.xz + n.xz * 1.5, 1.0);
  lm.rg = mix(lm.rg, vec2(1.0), smoothstep(0.03, 0.85, open));
  vLight = uSun * lm.r * cloudShade(position.xz) * max(dot(n, uSunDir), 0.0);
  vLight += mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5) * (0.28 + 0.72 * lm.g);
  vLight += uLamp * lm.b * (1.0 - open * 0.85) * (0.62 - 0.3 * n.y);
  #ifdef NIGHT
  vLight += textureLod(tNeon, mapUv(position.xz + n.xz * 4.0), 1.0).rgb * (1.0 - open * 0.75) * 0.8;
  #endif
  vTint = toLinear(tint.rgb);
  vGlow = tint.a;
  vSnow = uSnow * smoothstep(0.3, 0.75, n.y) * smoothstep(0.12, 0.5, lm.g);
  vN = n;
  vRay = position - cameraPosition;
  vUv = uv;
  vLook = info.xyz * vec3(1.0, 1.0, 1.0 / 255.0);
  vFog = haze(position);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const KIT_FRAG = /* glsl */ `
${DECL}${HASH}
uniform sampler2DArray tWalls;
uniform float uGlow, uLit;
varying vec3 vLight, vTint, vN, vRay;
varying vec4 vFog;
varying vec2 vUv;
varying float vGlow, vSnow;
flat varying vec3 vLook;
void main() {
  vec4 t = texture(tWalls, vec3(vUv * 0.25, vLook.x));
  vec3 paint = t.rgb * vTint;
  vec3 col = mix(paint, SNOW, vSnow) * vLight;
  float facade = step(0.5, vLook.x) * step(vLook.x, ${SURF.LAST_FACADE}.5);
  float glass = facade * t.a * (1.0 - vSnow);
  float gloss = max(glass, vLook.z);
  if (gloss > 0.01) {
    vec3 v = normalize(vRay), n = normalize(vN);
    float f = 1.0 - min(abs(dot(v, n)), 1.0);
    f *= f;
    vec3 r = reflect(v, n);
    col = mix(col, textureLod(tSky, vec3(r.x, abs(r.y) + 0.04, r.z), 1.0).rgb, gloss * (0.3 + 0.7 * f * f));
  }
  #ifdef LIT
  if (glass > 0.01) {
    // every window has its own light; smaller than a pixel they become an even shimmer
    vec2 cell = floor(vUv);
    float r = hash(cell + vLook.y * 7.0);
    float px = max(fwidth(vUv.x), fwidth(vUv.y));
    float share = vLook.x == ${SURF.shop}.0 ? 1.0 : uLit;
    float on = mix(step(1.0 - share, r) * (0.45 + 0.9 * fract(r * 57.0)), share * 0.85, smoothstep(0.3, 0.9, px));
    vec3 warm = mix(vec3(1.0, 0.68, 0.36), vec3(0.78, 0.9, 1.0), step(0.78, fract(r * 91.0)));
    col += warm * on * glass * uGlow * (vLook.x == ${SURF.shop}.0 ? 0.2 : 0.16);
  }
  #endif
  // signs shine where they are painted to, everything else as a whole
  col += paint * vGlow * mix(1.0, t.a, step(${SURF.signs}.0 - 0.5, vLook.x)) * uGlow;
  ${OUT}
}`;

// ------------------------------------------------------------------ plants

/** layers of plant shapes: wood, leaves (frayed at their edges), feathers of a palm, plain colour of the shape */
export const PLANT = { wood: 0, leaf: 1, feather: 2, plain: 3, person: 4 } as const;
/** people: numbers that tell the shader what it draws (they are the brightness of a plant's inside, too), and their shoulders (m) */
export const PERSON = { clothes: 245, skin: 247, hair: 249, shoulder: 1.4 } as const;

const PLANT_VERT = /* glsl */ `
${DECL}${HAZE}
attribute vec4 tint, info;
/** x, y, z, size */
attribute vec4 iPos;
/** turn, a random number, width of the shape, free */
attribute vec4 iLook;
attribute vec3 iTint;
varying vec3 vLight, vTint, vN, vRay;
varying vec4 vFog;
varying vec2 vUv;
flat varying float vLayer;
varying float vSnow;
void main() {
  float c = cos(iLook.x), s = sin(iLook.x);
  vec3 p = position;
  #ifndef DEPTH
  // people: two of five stand there and watch, the others wave and jump
  if (info.x > 3.5) {
    float calm = step(iLook.y, 0.4);
    float beat = uTime * (4.2 + 2.6 * iLook.y) + iLook.y * 60.0;
    float arm = info.z / 255.0 * (p.y - ${PERSON.shoulder.toFixed(1)});
    p.x += arm * (1.0 - calm) * (0.34 * sin(beat) + 0.12 * sign(p.x));
    p.y += (1.0 - calm) * 0.13 * max(0.0, sin(beat * 1.5)) - calm * arm * 1.85;
    p.x *= 1.0 - 0.16 * calm * step(0.01, arm);
  }
  #endif
  p *= iPos.w * vec3(iLook.z, 1.0, iLook.z);
  p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
  vec3 n = normalize(vec3(normal.x * c + normal.z * s, normal.y, -normal.x * s + normal.z * c));
  float h = info.w / 255.0 * ${OPEN_HEIGHT}.0 * iPos.w;
  vec3 w = iPos.xyz + p;
  vLayer = info.x;
  vUv = uv + iLook.y * 3.7;
  #ifndef DEPTH
  // the whole plant leans with the gusts, its leaves tremble
  float gust = 0.55 + 0.45 * sin(uTime * 1.3 + (w.x + w.z) * 0.045 + iLook.y * 4.0);
  w.xz += uWind.xy * uWind.z * gust * h * h * 0.006 * info.z / 255.0;
  if (info.x > 0.5 && info.x < 2.5) w += n * sin(uTime * (2.2 + uWind.z * 3.0) + dot(position, vec3(2.1, 1.7, 2.6)) + iLook.y * 20.0) * 0.05 * uWind.z * iPos.w;
  // leaves: light comes around and through them, the inside of the crown stays dark
  float l = dot(n, uSunDir);
  bool leaf = info.x > 0.5 && info.x < 2.5;
  vec3 ray = w - cameraPosition;
  float back = leaf ? pow(max(dot(normalize(ray), uSunDir), 0.0), 4.0) * 0.35 : 0.0;
  float inner = info.y / 255.0;
  vec3 lm = lightLod(w.xz, 3.0);
  vec3 sun = uSun * cloudShade(w.xz) * ((leaf ? max(l * 0.8 + 0.2, 0.0) : max(l, 0.0)) * inner + back);
  // (its own shadow lies at its foot: only what is dark all around counts)
  sun *= leaf ? 1.0 : smoothstep(0.0, 0.35, lm.r + h * 0.02);
  vLight = sun + mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5) * (0.35 + 0.65 * inner) + uLamp * lm.b * (0.75 - 0.35 * n.y) * max(0.0, 1.0 - h * 0.06);
  #ifdef NIGHT
  vLight += textureLod(tNeon, mapUv(w.xz), 2.0).rgb * 0.7 * max(0.2, 1.0 - h * 0.06);
  #endif
  vTint = toLinear(tint.rgb);
  if (leaf) vTint *= toLinear(iTint) * 1.9;
  else if (info.x > 2.5) vTint = mix(vTint, toLinear(iTint), tint.a);
  if (info.x > 3.5 && info.y < ${PERSON.clothes + 1}.0 && tint.a < 0.5) {
    // dark trousers, jeans, light ones
    float what = fract(iLook.y * 5.17);
    vTint = what > 0.55 ? vec3(0.05, 0.085, 0.17) : what < 0.18 ? vec3(0.24, 0.19, 0.12) : vTint;
  } else if (info.x > 3.5 && info.y > ${PERSON.clothes + 1}.0) {
    float who = fract(iLook.y * 7.31);
    vec3 skin = mix(vec3(1.0), vec3(0.3, 0.22, 0.18), smoothstep(0.55, 0.95, who));
    // dark, brown, fair hair; or a cap in the colour of the coat
    vec3 hair = mix(vec3(0.012, 0.009, 0.007), vec3(0.16, 0.085, 0.035), smoothstep(0.3, 0.0, who));
    vTint = info.y < ${PERSON.skin + 1}.0 ? vTint * skin : fract(iLook.y * 13.7) > 0.72 ? toLinear(iTint) : hair;
  }
  vSnow = uSnow * smoothstep(leaf ? 0.05 : 0.45, leaf ? 0.65 : 0.8, n.y) * (info.x > 2.5 ? 0.0 : 0.92);
  vN = n;
  vRay = ray;
  vFog = haze(w);
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const PLANT_FRAG = /* glsl */ `
${DECL}
varying vec3 vLight, vTint, vN, vRay;
varying vec4 vFog;
varying vec2 vUv;
flat varying float vLayer;
varying float vSnow;
void main() {
  vec4 d = texture(tDetail, vUv);
  vec3 alb = vTint;
  if (vLayer > 0.5 && vLayer < 2.5) {
    #ifdef FRAYED
    // where the crown turns away from the eye only single leaves are left of it
    float face = abs(dot(normalize(vN), normalize(vRay)));
    if (vLayer < 1.5 && face < 0.62 * d.b + 0.16 * d.g) discard;
    #endif
    alb *= 0.62 + 0.5 * d.g + 0.42 * (d.b - 0.4);
  } else if (vLayer < 0.5) alb *= 0.7 + 0.6 * d.g;
  vec3 col = mix(alb, SNOW, clamp(vSnow * (0.65 + 0.9 * d.g), 0.0, 1.0)) * vLight;
  ${OUT}
}`;

// ------------------------------------------------------------------ the ground

const GROUND_VERT = /* glsl */ `
${DECL}${HAZE}
/** rock, sand, pavement, which of the two colours of the open ground */
attribute vec4 kind;
varying vec3 vPos, vN;
varying vec4 vKind, vFog;
varying float vCloud;
void main() {
  vPos = position;
  vN = normal;
  vKind = kind;
  vCloud = cloudShade(position.xz);
  vFog = haze(position);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const GROUND_FRAG = /* glsl */ `
${DECL}
uniform vec3 uGrassA, uGrassB, uSoil, uRock, uSand, uPave, uLitterA, uLitterB;
uniform float uLitter, uStrata, uFlowers;
varying vec3 vPos, vN;
varying vec4 vKind, vFog;
varying float vCloud;
void main() {
  vec2 p = vPos.xz;
  vec3 n = normalize(vN);
  vec4 wide = texture(tDetail, p * 0.0173);
  vec4 fine = texture(tDetail, p * 0.171);
  float rough = wide.g - 0.5 + (fine.g - 0.5) * 0.5;
  // open ground: two colours in wide patches, bare soil here and there
  vec3 alb = mix(uGrassA, uGrassB, clamp(vKind.w + (wide.a - 0.5) * 1.3 + rough * 0.5, 0.0, 1.0));
  alb *= 0.66 + 0.4 * fine.g + 0.28 * fine.r;
  alb = mix(alb, uSoil * (0.75 + 0.5 * fine.r), smoothstep(0.24, 0.42, rough + wide.a * 0.12) * 0.6);
  if (uFlowers > 0.0) {
    // flowers in patches of one colour
    float spot = smoothstep(0.5, 0.75, texture(tDetail, p * 0.39).b) * smoothstep(0.5, 0.62, wide.g);
    vec3 bloom = mix(vec3(0.95, 0.82, 0.2), mix(vec3(0.9, 0.3, 0.42), vec3(0.95, 0.93, 0.98), step(0.53, wide.a)), step(0.46, wide.a));
    alb = mix(alb, bloom, spot * uFlowers * (1.0 - vKind.z));
  }
  alb = mix(alb, uSand * (0.86 + 0.2 * fine.g + 0.1 * fine.r), smoothstep(0.35, 0.6, vKind.y + rough * 0.4));
  float steep = 1.0 - n.y;
  float rock = smoothstep(0.2, 0.34, steep + vKind.x * 0.4 + rough * 0.22);
  if (rock > 0.0) {
    // rock: layers along its height
    vec4 r = texture(tDetail, vec2((p.x + p.y) * 0.06, vPos.y * 0.085));
    float layer = texture(tDetail, vec2(p.x * 0.002 + p.y * 0.0017, vPos.y * 0.034)).g;
    vec3 stone = uRock * (0.58 + 0.5 * r.g + 0.22 * fine.r);
    stone *= mix(1.0, 0.62 + 0.8 * layer, uStrata);
    alb = mix(alb, stone, rock);
  }
  // pavement: large slabs
  if (vKind.z > 0.01) {
    float on = smoothstep(0.4, 0.6, vKind.z + rough * 0.12);
    vec2 slab = p / 3.0;
    vec2 e = abs(fract(slab) - 0.5), px = fwidth(slab);
    float near = clamp(1.0 - max(px.x, px.y) * 3.0, 0.0, 1.0);
    float joint = max(smoothstep(0.484 - px.x, 0.5, e.x), smoothstep(0.484 - px.y, 0.5, e.y)) * near;
    float shade = fract(sin(dot(floor(slab), vec2(12.9898, 78.233))) * 43758.5453);
    alb = mix(alb, uPave * (0.84 + 0.12 * fine.r + 0.14 * wide.g + 0.07 * shade * near) * (1.0 - 0.4 * joint), on);
  }
  #ifdef OPEN
  vec3 lm = vec3(1.0, 1.0, 0.0);
  #else
  vec2 uv = mapUv(p);
  vec3 lm = beyond(texture(tLight, uv).rgb, uv);
  #endif
  if (uLitter > 0.0) {
    float leaf = fine.b;
    float much = uLitter * (0.25 + 0.9 * wide.g);
    alb = mix(alb, mix(uLitterA, uLitterB, smoothstep(0.5, 0.9, leaf)), smoothstep(1.0 - much, 1.03 - much, leaf) * step(0.2, leaf) * (1.0 - rock));
  }
  // snow lies where it is not too steep and the sky is open
  float snow = uSnow * smoothstep(0.62, 0.8, n.y + rough * 0.3) * smoothstep(0.1, 0.45, lm.g + rough * 0.2);
  alb = mix(alb, SNOW * (0.88 + 0.14 * wide.g + 0.05 * fine.r), snow * 0.96);
  alb *= 1.0 - uWet * 0.32;
  vec3 col = alb * (uSun * lm.r * vCloud * max(dot(n, uSunDir), 0.0) + mix(uAmbGround, uAmbSky, n.y * 0.5 + 0.5) * (0.2 + 0.8 * lm.g) + uLamp * lm.b);
  #ifdef NIGHT
  #ifndef OPEN
  col += alb * texture(tNeon, uv).rgb;
  #endif
  #endif
  ${OUT}
}`;

// ------------------------------------------------------------------ water

const WATER_VERT = /* glsl */ `
${DECL}${HAZE}
varying vec3 vPos;
varying vec4 vFog;
varying float vCloud;
void main() {
  vPos = position;
  vCloud = cloudShade(position.xz);
  vFog = haze(position);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const WATER_FRAG = /* glsl */ `
${DECL}
uniform sampler2D tWaves, tDepth;
uniform vec3 uDeep, uShallow;
uniform float uIce, uSea;
varying vec3 vPos;
varying vec4 vFog;
varying float vCloud;
void main() {
  vec2 p = vPos.xz;
  vec2 uv = mapUv(p);
  vec3 ray = vPos - cameraPosition;
  float dist = length(ray);
  vec3 v = ray / dist;
  vec2 e = abs(uv - 0.5);
  float inside = 1.0 - smoothstep(0.47, 0.498, max(e.x, e.y));
  float depth = mix(8.0, texture(tDepth, uv).r * 8.0, inside);
  vec3 a = texture(tWaves, p * 0.021 + vec2(uTime * 0.011, uTime * 0.007)).rgb;
  vec3 b = texture(tWaves, p * 0.087 - vec2(uTime * 0.021, -uTime * 0.017)).rgb;
  vec2 w = (a.rg - 0.5) * 0.8 + (b.rg - 0.5) * 0.9;
  // far away the waves are smaller than a pixel
  vec3 n = normalize(vec3(w.x, 1.6 + dist * 0.004, w.y));
  vec3 lm = beyond(texture(tLight, uv).rgb, uv);
  float f = 1.0 - clamp(-dot(v, n), 0.0, 1.0);
  f = 0.03 + 0.97 * f * f * f * f * f;
  vec3 r = reflect(v, n);
  r.y = abs(r.y) + 0.01;
  vec3 sky = textureLod(tSky, r, 1.5).rgb;
  float sun = lm.r * vCloud;
  vec3 light = uSun * sun * max(uSunDir.y, 0.15) + uAmbSky * (0.3 + 0.7 * lm.g) + uLamp * lm.b * 0.5;
  vec3 body = mix(uShallow, uDeep, 1.0 - exp(-depth * 0.55)) * light;
  vec3 col = mix(body, sky * mix(0.55, 1.0, lm.g), f);
  float spark = clamp(dot(normalize(r), uSunDir), 0.0, 1.0);
  col += uSun * sun * (pow(spark, 420.0) * 9.0 + pow(spark, 48.0) * 0.16) * (1.0 - uIce);
  #ifdef NIGHT
  col += texture(tNeon, uv + w * 0.004).rgb * (0.12 + f) * 0.5;
  #endif
  // foam along the shore, and on the crests of the sea
  float wash = depth + (b.b - 0.5) * 1.1 + sin(uTime * 0.7 + p.x * 0.05 + p.y * 0.04) * 0.22 * uSea;
  float foam = smoothstep(0.75, 0.2, wash) * smoothstep(0.0, 0.1, depth) + uSea * smoothstep(0.74, 0.84, a.b * 0.6 + b.b * 0.5) * 0.5;
  col = mix(col, vec3(0.86) * light, clamp(foam, 0.0, 1.0) * 0.7 * (1.0 - uIce));
  if (uIce > 0.0) {
    vec4 d1 = texture(tDetail, p * 0.019);
    vec4 d2 = texture(tDetail, p * 0.11);
    float crack = smoothstep(0.02, 0.004, abs(d1.a - 0.5 + (d2.g - 0.5) * 0.1));
    vec3 ice = mix(uDeep * 1.15, vec3(0.8, 0.9, 1.0), 0.18 + crack * 0.5);
    ice = mix(ice, SNOW, smoothstep(0.42, 0.6, d1.g + (d2.g - 0.5) * 0.3) * 0.9);
    col = mix(col, ice * light + sky * f * 0.4, uIce);
  }
  ${OUT}
}`;

// ------------------------------------------------------------------ for baking

const DEPTH_VERT = /* glsl */ `
varying float vY;
void main() {
  vY = position.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

export interface RoadMarks {
  lap: number;
  /** distance between two rows of the starting grid */
  grid: number;
  /** start and end of the jump's ramp, start and end of the gap */
  jump: [number, number, number, number];
  oval: [number, number];
}

const one = () => {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};

export class Materials {
  readonly kit: THREE.ShaderMaterial;
  readonly plant: THREE.ShaderMaterial;
  readonly plantFar: THREE.ShaderMaterial;
  readonly ground: THREE.ShaderMaterial;
  /** ground above a tunnel: the light baked for the place belongs to the road below */
  readonly cover: THREE.ShaderMaterial;
  readonly road: THREE.ShaderMaterial;
  readonly water: THREE.ShaderMaterial;
  readonly depth: THREE.ShaderMaterial;
  readonly depthPlant: THREE.ShaderMaterial;
  readonly height: THREE.ShaderMaterial;
  private readonly blank = one();

  constructor(style: WorldStyle, shared: WorldUniforms, walls: THREE.Texture, waves: THREE.Texture, depthMap: THREE.Texture, marks: RoadMarks, sides: THREE.Texture | null, sea: boolean, rings: THREE.Texture | null) {
    const night: Record<string, string> = style.night ? { NIGHT: '' } : {};
    const lit: Record<string, string> = style.lights > 0 ? { LIT: '' } : {};
    const litter = style.litter ?? ['#000000', '#000000'];
    const make = (vertexShader: string, fragmentShader: string, own: Record<string, THREE.IUniform> = {}, defines: Record<string, string> = {}, more: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared, ...own }, defines: { ...night, ...defines }, ...more });
    this.kit = make(KIT_VERT, KIT_FRAG, { tWalls: { value: walls }, uGlow: { value: style.night ? 4.6 : 0.5 + style.lights * 3 }, uLit: { value: style.night ? 0.42 : style.lights * 0.4 } }, lit);
    this.plant = make(PLANT_VERT, PLANT_FRAG, {}, { FRAYED: '' }, { side: THREE.DoubleSide });
    this.plantFar = make(PLANT_VERT, PLANT_FRAG, {}, {}, { side: THREE.DoubleSide });
    const ground = {
      uGrassA: { value: lin(style.ground[0]) },
      uGrassB: { value: lin(style.ground[1]) },
      uSoil: { value: lin(style.soil) },
      uRock: { value: lin(style.rock) },
      uSand: { value: lin(style.sand) },
      uPave: { value: lin(style.pave) },
      uLitterA: { value: lin(litter[0]) },
      uLitterB: { value: lin(litter[1]) },
      uLitter: { value: style.litterAmount * 0.8 },
      uStrata: { value: style.place === 'desert' ? 1 : 0.35 },
      uFlowers: { value: style.season === 'spring' ? 0.9 : style.season === 'summer' && (style.place === 'nature' || style.place === 'alpine') ? 0.45 : 0 },
    };
    this.ground = make(GROUND_VERT, GROUND_FRAG, ground);
    this.cover = make(GROUND_VERT, GROUND_FRAG, ground, { OPEN: '' });
    const shine: Record<string, string> = style.wet > 0 || style.snow > 0 ? { SHINE: '' } : {};
    if (sides && 'SHINE' in shine) shine.SIDES = '';
    if (rings) shine.RAIN = '';
    this.road = make(
      ROAD_VERT,
      ROAD_FRAG,
      {
        uRoad: { value: lin(style.road) },
        uLine: { value: lin(style.line) },
        uEdge: { value: lin(style.edge) },
        uCurbA: { value: lin(style.curbs[0]) },
        uCurbB: { value: lin(style.curbs[1]) },
        uLitterA: { value: lin(litter[0]) },
        uLitterB: { value: lin(litter[1]) },
        uLitter: { value: style.litterAmount },
        uWarn: { value: lin('#f5b81c') },
        uBoost: { value: lin('#27c4ff') },
        uLap: { value: marks.lap },
        uGrid: { value: marks.grid },
        uJump: { value: new THREE.Vector4(...marks.jump) },
        uOval: { value: new THREE.Vector2(...marks.oval) },
        tCars: { value: this.blank },
        uCarsMat: { value: new THREE.Matrix4() },
        uCarsPx: { value: new THREE.Vector2(1, 1) },
        uShadowOn: { value: 0 },
        uHead: { value: new THREE.Vector4(0, 0, 0, 1) },
        uHeadPower: { value: 0 },
        tWaves: { value: waves },
        tSide: { value: sides },
        tRings: { value: rings },
      },
      shine,
    );
    this.water = make(WATER_VERT, WATER_FRAG, { tWaves: { value: waves }, tDepth: { value: depthMap }, uDeep: { value: lin(style.water) }, uShallow: { value: lin(style.shallow) }, uIce: { value: style.snow * (sea ? 0.25 : 1) }, uSea: { value: sea ? 1 : 0 } });
    const blind = 'void main() { gl_FragColor = vec4(1.0); }';
    this.depth = new THREE.ShaderMaterial({ vertexShader: DEPTH_VERT, fragmentShader: blind, colorWrite: false, side: THREE.DoubleSide });
    this.depthPlant = new THREE.ShaderMaterial({ vertexShader: PLANT_VERT, fragmentShader: blind, uniforms: { ...shared }, defines: { DEPTH: '' }, colorWrite: false, side: THREE.DoubleSide });
    this.height = new THREE.ShaderMaterial({ vertexShader: DEPTH_VERT, fragmentShader: 'varying float vY; void main() { gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }', side: THREE.DoubleSide, toneMapped: false });
  }

  dispose() {
    for (const m of [this.kit, this.plant, this.plantFar, this.ground, this.cover, this.road, this.water, this.depth, this.depthPlant, this.height]) m.dispose();
    this.blank.dispose();
  }
}
