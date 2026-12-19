/**
 * The surface the cars drive on. Lines, curbs, the starting grid and the arrows of the ramps are formulas
 * of the distance along the road and the offset from its middle: they stay sharp at any distance and need
 * no pictures. Seasons lie on top of it: puddles, snow worn away by tyres, leaves and petals.
 */
import { CURB_W } from '../track';
import { PUDDLE, RINGS } from './detail';
import { DECL, HAZE, OUT } from './shared';

/** what a strip of road is: the circuit, a shortcut, a launch ramp, a boost strip, the tip of an island, the arena */
export const ROAD = { main: 0, side: 1, ramp: 2, pad: 3, gore: 4, arena: 5 } as const;

/** pictures of what stands along both sides of the road (sides.ts) reach this high, at this distance from its edge */
export const SIDE_HEIGHT = 60;
export const SIDE_OFF = 13;

export const ROAD_VERT = /* glsl */ `
${DECL}${HAZE}
/** main road: distance, offset from the middle, half width of the road, 1 = with a curb */
attribute vec4 road;
/** direction of the road, what it is */
attribute vec3 way;
varying vec3 vPos, vRay;
varying vec4 vRoad, vFog;
varying vec2 vWay;
varying float vCloud;
flat varying float vMode;
void main() {
  vPos = position;
  vRay = position - cameraPosition;
  vRoad = road;
  vWay = way.xy;
  vMode = way.z;
  vCloud = cloudShade(position.xz);
  vFog = haze(position);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

export const ROAD_FRAG = /* glsl */ `
${DECL}
#include <packing>
uniform vec3 uRoad, uLine, uEdge, uCurbA, uCurbB, uLitterA, uLitterB, uWarn, uBoost;
uniform float uLitter, uLap, uGrid, uShadowOn, uHeadPower;
/** start and end of the jump's ramp, start and end of the gap */
uniform vec4 uJump;
uniform vec2 uOval;
uniform sampler2D tCars, tWaves, tSide;
#ifdef RAIN
uniform highp sampler3D tRings;
const float LEVEL = 128.0 / 255.0;
const mat2 TURN = mat2(0.8, 0.6, -0.6, 0.8);
#endif
uniform mat4 uCarsMat;
uniform vec2 uCarsPx;
/** the player's headlights: x, z, direction */
uniform vec4 uHead;
varying vec3 vPos, vRay;
varying vec4 vRoad, vFog;
varying vec2 vWay;
varying float vCloud;
flat varying float vMode;

/** a painted line of width w around 0, smooth over a pixel */
float line(float x, float w, float px) { return clamp((w * 0.5 - abs(x)) / px + 0.5, 0.0, 1.0) * min(1.0, w / px); }
/** every other half of a period */
float stripes(float x, float period, float px) {
  float t = abs(fract(x / period) - 0.5) * period;
  return mix(clamp((t - period * 0.25) / px + 0.5, 0.0, 1.0), 0.5, smoothstep(0.2, 0.7, px / period));
}
float carShade(vec3 p) {
  vec3 s = (uCarsMat * vec4(p, 1.0)).xyz;
  vec2 e = abs(s.xy - 0.5);
  if (max(e.x, e.y) > 0.49 || s.z > 1.0) return 1.0;
  s.z -= 0.0006;
  vec2 q = s.xy / uCarsPx - 0.5, f = fract(q);
  vec2 b = (floor(q) + 0.5) * uCarsPx;
  vec4 d = vec4(
    unpackRGBAToDepth(texture(tCars, b)), unpackRGBAToDepth(texture(tCars, b + vec2(uCarsPx.x, 0.0))),
    unpackRGBAToDepth(texture(tCars, b + vec2(0.0, uCarsPx.y))), unpackRGBAToDepth(texture(tCars, b + uCarsPx)));
  vec4 l = step(vec4(s.z), d);
  return mix(1.0, mix(mix(l.x, l.y, f.x), mix(l.z, l.w, f.x), f.y), smoothstep(0.49, 0.44, max(e.x, e.y)));
}

void main() {
  float d = vRoad.x, lat = vRoad.y, hw = vRoad.z;
  float pd = max(fwidth(d), 1e-4), pl = max(fwidth(lat), 1e-4);
  vec2 xz = vPos.xz;
  vec4 fine = texture(tDetail, xz * 0.29);
  vec4 wide = texture(tDetail, xz * 0.023);
  vec2 uv = mapUv(xz);
  vec3 lm = texture(tLight, uv).rgb;
  float al = abs(lat);
  // asphalt: small stones, patches, and the dark bands the tyres leave
  vec3 alb = uRoad * (0.7 + 0.36 * fine.r + 0.34 * wide.g);
  float glow = 0.0;
  float paint = 0.0;
  float curb = 0.0;
  if (vMode < 1.5) {
    float tyres = smoothstep(2.6, 0.4, abs(al - 4.6)) + 0.7 * smoothstep(2.2, 0.3, abs(al - 11.0));
    alb *= 1.0 - 0.2 * tyres * (0.4 + wide.a);
    // cracks filled with tar
    float crack = abs(wide.a - 0.5 + (fine.g - 0.5) * 0.05);
    alb *= 1.0 - 0.3 * smoothstep(0.012, 0.003, crack) * smoothstep(0.45, 0.6, wide.g) * clamp(1.0 - pd * 2.0, 0.0, 1.0);
    vec3 white = uLine * (0.72 + 0.4 * wide.g);
    float worn = 0.72 + 0.28 * smoothstep(0.3, 0.6, fine.r + wide.g * 0.3);
    if (vMode < 0.5) {
      float dash = clamp((2.5 - abs(fract(d / 12.0) - 0.5) * 12.0) / pd + 0.5, 0.0, 1.0);
      dash = mix(dash, 0.42, smoothstep(3.0, 8.0, pd));
      paint = max(line(al - hw * 0.5, 0.24, pl), line(lat, 0.24, pl)) * dash;
      alb = mix(alb, white, paint * worn * 0.9);
      float side = line(al - hw + 0.75, 0.3, pl);
      alb = mix(alb, uEdge * (0.75 + 0.35 * wide.g), side * worn);
      paint = max(paint, side);
      // start: the chequered line and the boxes of the grid
      float from = d > uLap * 0.5 ? d - uLap : d;
      if (from > -110.0 && from < 4.0) {
        if (abs(from) < 1.6 + pd) {
          vec2 q = vec2(lat, from) / 0.8;
          float ch = mod(floor(q.x) + floor(q.y), 2.0);
          alb = mix(alb, vec3(mix(0.03, 0.82, mix(ch, 0.5, clamp(pd * 0.9, 0.0, 1.0)))), clamp((1.6 - abs(from)) / pd + 0.5, 0.0, 1.0));
          paint = 1.0;
        } else if (from < -6.0 && al < hw) {
          // boxes at 7 m to both sides of the middle, the cars stand 12 m behind the line and farther
          float row = fract((-from - 12.0 + 3.4) / uGrid) * uGrid;
          float off = abs(al - 7.0);
          float front = line(row - 0.2, 0.22, pd) * step(off, 2.0);
          float sides = line(off - 1.9, 0.2, pl) * step(row, 2.2);
          alb = mix(alb, white, max(front, sides) * 0.9 * step(-from, 100.0));
        }
      }
      // the ramp of the jump: arrows that point to the lip, and a hard edge on both banks
      // (an arrow is a line of equal d + |lat|: its tip, in the middle of the road, is ahead of its ends)
      if (d > uJump.x - 1.0 && d < uJump.w + 4.0) {
        if (d < uJump.y + 1.0) {
          float on = clamp((d - uJump.x) / pd, 0.0, 1.0);
          float arrow = stripes(d + al * 0.45, 5.0, pd + pl * 0.45);
          alb = mix(alb, mix(vec3(0.03), uWarn, arrow) * (0.75 + 0.35 * fine.r), on * step(al, hw));
          paint = max(paint, on);
        }
        float lip = max(clamp((1.3 - abs(d - uJump.y + 1.3)) / pd + 0.5, 0.0, 1.0), clamp((1.3 - abs(d - uJump.w - 1.3)) / pd + 0.5, 0.0, 1.0));
        alb = mix(alb, mix(vec3(0.03), uWarn, stripes(lat + d, 2.4, pl + pd)), lip);
      }
    } else {
      float side = line(al - hw + 0.4, 0.22, pl);
      alb = mix(alb, white, side * worn);
      float dash = clamp((1.5 - abs(fract(d / 8.0) - 0.5) * 8.0) / pd + 0.5, 0.0, 1.0);
      alb = mix(alb, white, line(lat, 0.18, pl) * mix(dash, 0.37, smoothstep(2.0, 5.0, pd)) * worn * 0.8);
    }
    // the curb: painted blocks, a little brighter towards the outside
    curb = clamp((al - hw) / pl + 0.5, 0.0, 1.0) * step(0.5, vRoad.w);
    if (curb > 0.0) {
      vec3 block = mix(uCurbA, uCurbB, stripes(d, 4.0, pd));
      float off = (al - hw) / ${CURB_W.toFixed(1)};
      block *= (0.74 + 0.3 * wide.g + 0.1 * fine.r) * (0.86 + 0.14 * smoothstep(0.0, 0.25, off));
      alb = mix(alb, block, curb);
    }
  } else if (vMode < 2.5) {
    // a launch ramp: arrows up to its lip
    alb = mix(vec3(0.035), uWarn, stripes(d + al * 0.6, 3.0, pd + pl * 0.6)) * (0.75 + 0.35 * fine.r);
    paint = 1.0;
  } else if (vMode < 3.5) {
    // a boost strip: arrows of light that point and run ahead, sharp at the tip and fading behind
    // (hw: half its width, vRoad.w: its length)
    float rim = min(hw - al, min(d, vRoad.w - d));
    float run = fract(uTime * 2.1 - (d + al * 0.75) / 3.5);
    float arrow = smoothstep(0.0, 0.16, run) * smoothstep(0.62, 0.3, run);
    arrow = mix(arrow, 0.4, smoothstep(0.8, 2.4, pd));
    alb = vec3(0.025, 0.03, 0.04);
    glow = max(arrow, smoothstep(0.42, 0.3, rim) * 0.9) * smoothstep(0.0, 0.08, rim);
    paint = 1.0;
  } else if (vMode < 4.5) {
    // the tip of an island: hatched
    alb = mix(alb, uLine * (0.7 + 0.4 * wide.g), stripes(d + lat, 3.2, pd + pl) * 0.85);
  } else {
    // the arena: two rings, a circle in the middle
    vec2 q = xz / uOval;
    float k = length(q), px = max(fwidth(k), 1e-5);
    float r = length(xz), pr = max(fwidth(r), 1e-4);
    paint = max(max(line(k - 0.55, 0.008, px), line(k - 0.88, 0.006, px)), max(line(r - 16.0, 0.5, pr), line(r - 14.6, 0.18, pr)));
    vec2 cell = abs(fract(xz / 12.0) - 0.5) * 12.0;
    alb *= 1.0 - 0.18 * max(line(cell.x - 5.97, 0.07, pl), line(cell.y - 5.97, 0.07, pd));
    alb = mix(alb, uLine * (0.7 + 0.4 * wide.g), paint * 0.9);
    float off = (k - 1.0) * min(uOval.x, uOval.y) + ${CURB_W.toFixed(1)};
    curb = clamp(off / pr + 0.5, 0.0, 1.0);
    if (curb > 0.0) alb = mix(alb, mix(uCurbA, uCurbB, stripes(atan(q.y, q.x) * 135.0, 4.0, pr)) * (0.74 + 0.3 * wide.g), curb);
  }
  float open = smoothstep(0.08, 0.4, lm.g);
  if (uLitter > 0.0 && vMode != 3.0) {
    // leaves and petals: swept to the edges
    float much = uLitter * (0.06 + 0.5 * smoothstep(hw * 0.45, hw + 1.5, al) + 0.5 * smoothstep(0.52, 0.75, wide.g)) * open;
    float leaf = fine.b;
    alb = mix(alb, mix(uLitterA, uLitterB, smoothstep(0.5, 0.95, leaf)), smoothstep(1.0 - much, 1.03 - much, leaf) * step(0.25, leaf) * 0.95);
  }
  float ice = 0.0;
  if (uSnow > 0.0 && vMode != 3.0) {
    // driven snow: deep at the edges, worn down to dark ice where the cars run
    float lanes = smoothstep(2.4, 0.5, abs(al - 4.6)) + 0.75 * smoothstep(2.0, 0.4, abs(al - 11.0));
    float deep = 0.52 + 0.75 * smoothstep(hw - 5.0, hw + 0.8, al) + (wide.g - 0.5) * 1.5 + (fine.g - 0.5) * 0.4 - lanes * 0.62;
    float cover = smoothstep(0.3, 0.75, deep) * open * uSnow * mix(1.0, 0.45, max(paint, curb) * step(1.5, vMode));
    alb = mix(alb, SNOW * (0.74 + 0.2 * wide.g + 0.1 * fine.r), cover * 0.93);
    ice = (1.0 - cover) * open;
    alb = mix(alb, alb * 0.8 + vec3(0.03, 0.04, 0.055), ice);
  }
  // light
  float sun = lm.r * vCloud;
  if (uShadowOn > 0.5) sun *= carShade(vPos);
  vec3 light = uSun * sun * max(uSunDir.y, 0.0) + uAmbSky * (0.16 + 0.84 * lm.g) + uLamp * lm.b;
  #ifdef NIGHT
  light += texture(tNeon, uv).rgb;
  #endif
  if (uHeadPower > 0.0) {
    vec2 q = xz - uHead.xy;
    float f = dot(q, uHead.zw), l = abs(dot(q, vec2(uHead.w, -uHead.z)));
    float wideAt = max(l - 1.0, 0.0) / (1.2 + max(f, 0.0) * 0.2);
    light += vec3(1.0, 0.95, 0.84) * smoothstep(1.5, 9.0, f) * exp(-max(f, 0.0) * 0.045 - wideAt * wideAt) * uHeadPower;
  }
  vec3 col = alb * light;
  #ifdef SHINE
  {
    // a wet or icy road mirrors the sky and what stands beside it
    float pool = uWet * smoothstep(${PUDDLE.from.toFixed(2)}, ${PUDDLE.full.toFixed(2)}, wide.a + (wide.g - 0.5) * 0.25) * open * (1.0 - curb);
    float film = max(uWet * mix(0.3, 1.0, open), ice * 0.75);
    vec2 rip = vec2(0.0);
    if (pool > 0.0) rip = (texture(tWaves, xz * 0.55 + vec2(uTime * 0.31, uTime * 0.17)).rg + texture(tWaves, xz * 0.43 - vec2(uTime * 0.23, -uTime * 0.29)).rg - 1.0) * 0.13;
    // drops fall into it
    vec2 hit = vec2(0.0);
    #ifdef RAIN
    // (two films of different size, turned against each other: nothing repeats)
    vec2 p1 = xz * ${(1 / RINGS.size).toFixed(4)}, p2 = TURN * xz * ${(1.43 / RINGS.size).toFixed(4)};
    hit = texture(tRings, vec3(p1, uTime * ${(1 / RINGS.loop).toFixed(3)}), -1.5).rg - LEVEL;
    hit += (texture(tRings, vec3(p2, uTime * ${(1.17 / RINGS.loop).toFixed(3)} + 0.4), -1.5).rg - LEVEL) * TURN;
    hit *= 4.0 * open * smoothstep(40.0, 12.0, length(vRay));
    #endif
    vec2 tilt = mix(vec2(fine.r - 0.5, fine.g - 0.5) * 0.11 + hit * 0.16, rip + hit * 0.34, pool);
    vec3 n = normalize(vec3(tilt.x, 1.0, tilt.y));
    vec3 v = normalize(vRay);
    float f = 1.0 - clamp(-dot(v, n), 0.0, 1.0);
    f = 0.035 + 0.965 * f * f * f * f * f;
    vec3 r = reflect(v, n);
    r.y = max(abs(r.y), 0.01);
    vec3 seen = textureLod(tSky, r, mix(3.5, 1.2, pool)).rgb * (0.12 + 0.88 * lm.g) * (1.0 + 1.5 * uFlash);
    #ifdef SIDES
    if (vMode < 0.5) {
      // what stands along the road, as a picture unrolled along both sides
      float across = dot(r.xz, vec2(-vWay.y, vWay.x));
      float b = (across > 0.0 ? 1.0 : -1.0) * (hw + ${SIDE_OFF.toFixed(1)});
      float t = (b - lat) / (abs(across) < 1e-3 ? 1e-3 : across);
      float up = r.y * t;
      if (up < ${SIDE_HEIGHT.toFixed(1)}) {
        float along = (d + dot(r.xz, vWay) * t) / uLap;
        float row = sqrt(clamp(up / ${SIDE_HEIGHT.toFixed(1)}, 0.0, 0.98)) * 0.484 + 0.008 + (across > 0.0 ? 0.5 : 0.0);
        vec4 s = textureLod(tSide, vec2(along, row), mix(2.2, 0.8, pool));
        seen = mix(seen, s.rgb * s.rgb * 5.0, s.a * open);
      }
    }
    #endif
    col *= 1.0 - film * mix(0.36, 0.52, pool);
    col += seen * f * film * mix(0.62, 1.0, pool);
  }
  #endif
  col += uBoost * glow * 3.4;
  ${OUT}
}`;
