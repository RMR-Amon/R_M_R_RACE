/** The cape: laid round the neck and over the shoulders, held by a golden chain, falling to the calves in folds that sway */
import * as THREE from 'three';
import { markTexture } from './cloth';
import { Soup, type P3 } from './soup';

export interface Cape {
  /** both hang on the bone of the chest, in the figure's own measure */
  mesh: THREE.Mesh;
  /** clasps and chain, of the material of the suit (cloth.ts) */
  clasps: THREE.BufferGeometry;
  /** t: seconds; back: how far it streams out behind (0 = it hangs, 1 = a brisk walk) */
  move(t: number, back: number): void;
}

const lerp = THREE.MathUtils.lerp;
const mix = (a: P3, b: P3, t: number): P3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/**
 * The lines it falls along, at five places from the middle of the back (0) to its edge on the shoulder (1):
 * over the shoulder, where it leaves the body, below that, the hem. (The suit is 8 mm further in.)
 */
const LINES: [over: P3, ridge: P3, below: P3, hem: P3][] = [
  [[0, 1.46, -0.088], [0, 1.39, -0.102], [0, 1.24, -0.132], [0, 0.34, -0.17]],
  [[0.06, 1.465, -0.086], [0.062, 1.395, -0.101], [0.066, 1.24, -0.128], [0.09, 0.34, -0.175]],
  [[0.11, 1.485, -0.066], [0.124, 1.41, -0.093], [0.135, 1.27, -0.124], [0.18, 0.34, -0.172]],
  [[0.15, 1.532, -0.04], [0.188, 1.452, -0.08], [0.216, 1.325, -0.122], [0.265, 0.345, -0.158]],
  [[0.155, 1.526, 0.022], [0.23, 1.482, -0.022], [0.276, 1.4, -0.1], [0.345, 0.36, -0.13]],
];
/** share of its length that lies on the shoulders */
const SHOULDERS = 0.2;

const smooth = (p: P3[], t: number) => {
  const v = new THREE.CatmullRomCurve3(p.map((q) => new THREE.Vector3(...q))).getPoint(t);
  return [v.x, v.y, v.z] as P3;
};

/** u: -1..1 from the right shoulder to the left one, v: 0..1 from the neck to the hem */
function place(u: number, v: number): P3 {
  const s = Math.abs(u);
  const a = s * 2.05;
  const neck: P3 = [Math.sin(a) * 0.086, 1.512 + 0.018 * THREE.MathUtils.smoothstep(s, 0, 0.5), 0.012 - Math.cos(a) * 0.053];
  const [over, ridge, below, hem] = [0, 1, 2, 3].map((k) => smooth(LINES.map((l) => l[k]), s));
  let p: P3;
  if (v < SHOULDERS) {
    const t = v / SHOULDERS;
    p = mix(mix(neck, over, t), mix(over, ridge, t), t);
  } else {
    const t = (v - SHOULDERS) / (1 - SHOULDERS);
    const low: P3 = [lerp(ridge[0], hem[0], 0.7), 0.76, hem[2] + 0.012];
    const [q0, q1, q2] = [mix(ridge, below, t), mix(below, low, t), mix(low, hem, t)];
    p = mix(mix(q0, q1, t), mix(q1, q2, t), t);
  }
  return [p[0] * Math.sign(u || 1), p[1], p[2]];
}

function claspsAndChain() {
  const s = new Soup();
  const m = (at: P3, turn: THREE.Quaternion, size: P3) => new THREE.Matrix4().compose(new THREE.Vector3(...at), turn, new THREE.Vector3(...size));
  for (const side of [1, -1]) {
    const out = new THREE.Vector3(side * 0.45, 0.62, 0.64).normalize();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), out);
    const at: P3 = [side * 0.0795, 1.5195, 0.0455];
    s.paint('#f2b632', 0.22, 1).solid(new THREE.CylinderGeometry(0.0135, 0.0155, 0.005, 28), m(at, turn, [1, 1, 1]));
    s.paint('#f7cf6a', 0.16, 1).solid(new THREE.TorusGeometry(0.0115, 0.0018, 8, 28).rotateX(Math.PI / 2), m([at[0] + out.x * 0.0026, at[1] + out.y * 0.0026, at[2] + out.z * 0.0026], turn, [1, 1, 1]));
    s.paint('#b50e26', 0.06, 0.25).solid(new THREE.SphereGeometry(0.0078, 16, 10), m([at[0] + out.x * 0.002, at[1] + out.y * 0.002, at[2] + out.z * 0.002], turn, [1, 0.55, 1]));
  }
  // the chain hangs in front of the collar from one clasp to the other
  const half: P3[] = [[0, 1.459, 0.1425], [0.032, 1.469, 0.118], [0.06, 1.49, 0.083], [0.0785, 1.516, 0.053]];
  const way = new THREE.CatmullRomCurve3([...half.slice(1).reverse().map(([x, y, z]) => new THREE.Vector3(-x, y, z)), ...half.map((p) => new THREE.Vector3(...p))]);
  const links = 30;
  const [to, side, turn, roll] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Quaternion()];
  for (let i = 0; i < links; i++) {
    const t = (i + 0.5) / links;
    const c = way.getPointAt(t);
    way.getTangentAt(t, to);
    side.set(0, 0, 1);
    turn.setFromRotationMatrix(new THREE.Matrix4().makeBasis(to, side.clone().cross(to).normalize(), to.clone().cross(side.clone().cross(to)).normalize()));
    roll.setFromAxisAngle(new THREE.Vector3(1, 0, 0), i % 2 ? 0.9 : -0.6);
    s.paint('#f2b632', 0.2, 1).solid(new THREE.TorusGeometry(0.0042, 0.0012, 6, 12), m([c.x, c.y, c.z], turn.multiply(roll), [1.18, 0.82, 1]));
  }
  return s.geometry();
}

export function makeCape(color: string): Cape {
  const [nu, nv] = [60, 32];
  const [p, du, dv, uv, idx]: number[][] = [[], [], [], [], []];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const [u, v] = [(i / nu) * 2 - 1, j / nv];
      const at = place(u, v);
      p.push(...at);
      uv.push(i / nu, v);
      // how the place changes by a hundredth of u and v: the folds bend the normals
      const [a, b] = [place(Math.max(-1, u - 0.02), v), place(Math.min(1, u + 0.02), v)];
      const [c, d] = [place(u, Math.max(0, v - 0.01)), place(u, Math.min(1, v + 0.01))];
      const [ku, kv] = [0.02 / (Math.min(1, u + 0.02) - Math.max(-1, u - 0.02)), 0.01 / (Math.min(1, v + 0.01) - Math.max(0, v - 0.01))];
      for (let k = 0; k < 3; k++) {
        du.push((b[k] - a[k]) * ku);
        dv.push((d[k] - c[k]) * kv);
      }
      if (i < nu && j < nv) {
        const o = j * (nu + 1) + i;
        idx.push(o, o + 1, o + nu + 1, o + 1, o + nu + 2, o + nu + 1);
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => (i % 3 === 2 ? -1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('du', new THREE.Float32BufferAttribute(du, 3));
  g.setAttribute('dv', new THREE.Float32BufferAttribute(dv, 3));
  g.setIndex(idx);
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0, side: THREE.DoubleSide });
  const u = { uT: { value: 0 }, uBack: { value: 0 } };
  const wave = /* glsl */ `
    uniform float uT, uBack;
    /** folds that begin at the shoulders and open towards the hem; they sway, the wind lifts them */
    float fold(vec2 uv) {
      float x = uv.x * 2.0 - 1.0, v = uv.y;
      float bend = x * 13.0 + sin(v * 2.6 + uT * 0.6) * 0.5 + 0.8 * sin(x * 4.0);
      return sin(bend) * 0.62 + sin(bend * 1.9 + 1.7 + uT * 0.35) * 0.3 * (1.0 - 0.4 * v);
    }
    vec3 hang(vec2 uv, vec3 p) {
      float x = uv.x * 2.0 - 1.0, v = uv.y;
      float free = smoothstep(0.1, 1.0, v), w = max(0.0, (v - 0.2) / 0.8);
      float f = fold(uv);
      p.z += f * (0.004 * smoothstep(0.03, 0.2, v) + 0.04 * free * free) - 0.012 * w * sin(uT * 1.3 - v * 2.0);
      p.x += f * 0.012 * free + 0.014 * w * sin(uT * 0.9 + v * 3.0);
      p.z -= uBack * w * w * (0.46 + 0.05 * sin(uT * 7.0 - v * 5.0 + x * 2.0));
      p.y += uBack * w * w * 0.12;
      return p;
    }`;
  const bend = (s: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\n${wave}\nattribute vec3 du, dv;\nvarying vec2 vCape;\nvarying float vFold;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = hang(uv, position);\nvCape = uv;\nvFold = fold(uv) * smoothstep(0.05, 0.7, uv.y);');
  };
  m.onBeforeCompile = (s) => {
    bend(s);
    s.uniforms.tMark = { value: markTexture() };
    // the normal from two neighbours on the cloth
    s.vertexShader = s.vertexShader.replace(
      '#include <beginnormal_vertex>',
      /* glsl */ `
      vec3 c0 = hang(uv, position), c1 = hang(uv + vec2(0.01, 0.0), position + du), c2 = hang(uv + vec2(0.0, 0.01), position + dv);
      vec3 objectNormal = normalize(cross(c1 - c0, c2 - c0));`,
    );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tMark;\nvarying vec2 vCape;\nvarying float vFold;\nfloat gGold;')
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        // outside the colour of the player with golden edges and the mark of the team on the back, inside dark silk
        vec2 px = fwidth(vCape);
        float side = min(vCape.x, 1.0 - vCape.x);
        gGold = max(smoothstep(0.962 - px.y, 0.962 + px.y, vCape.y), smoothstep(0.016 + px.x, 0.016 - px.x, side));
        gGold = max(gGold, smoothstep(0.016 + px.y, 0.016 - px.y, vCape.y));
        gGold = max(gGold, smoothstep(0.0032 + px.y, 0.0032, abs(vCape.y - 0.95)) * step(0.016, side));
        vec2 at = vec2((1.0 - vCape.x - 0.5) / 0.62 + 0.5, 1.0 - (vCape.y - 0.385) / 0.066);
        if (at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) gGold = max(gGold, gl_FrontFacing ? texture2D(tMark, at).r : 0.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.49, 0.12), gGold);
        if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb * 0.12, diffuseColor.rgb * 0.4, gGold);
        // it is darker in its folds
        diffuseColor.rgb *= 0.78 + 0.22 * smoothstep(0.8, -0.6, gl_FrontFacing ? vFold : -vFold);`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.32, gGold);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = 0.75 * gGold;');
  };
  m.customProgramCacheKey = () => 'cape';
  const mesh = new THREE.Mesh(g, m);
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = bend;
  depth.customProgramCacheKey = () => 'cape';
  mesh.customDepthMaterial = depth;
  return {
    mesh,
    clasps: claspsAndChain(),
    move(t, back) {
      u.uT.value = t;
      u.uBack.value = back;
    },
  };
}
