/** Shader code shared by the materials of the driver */

/** soft random numbers in space */
export const NOISE = /* glsl */ `
float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}`;

/** tilts a normal as the height h (metres) of the surface says; `view`: the point as the camera sees it */
export const TILT = /* glsl */ `
vec3 tilted(vec3 view, vec3 n, float h, float face) {
  vec3 sx = dFdx(view), sy = dFdy(view);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}`;

/** the attributes every material of the figure needs, handed on to its pixels */
export const VERTEX = {
  head: '#include <common>\nattribute vec3 rest;\nattribute vec4 info;\nvarying vec3 vRest;\nvarying vec4 vInfo;',
  main: '#include <begin_vertex>\nvRest = rest;\nvInfo = info;',
};
export const VARYINGS = 'varying vec3 vRest;\nvarying vec4 vInfo;';

/** soft shadows of the figure itself; `floor`: how much of the direct light is left where it is closest */
export const shade = (floor: number) => /* glsl */ `
  float open = vInfo.y / 255.0;
  open = open * open * (3.0 - 2.0 * open);
  reflectedLight.indirectDiffuse *= open;
  reflectedLight.indirectSpecular *= open;
  reflectedLight.directDiffuse *= mix(${floor.toFixed(2)}, 1.0, open);`;
