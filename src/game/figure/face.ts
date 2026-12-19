/**
 * The driver's head without a helmet. Skin and eyes are one material, brows and lashes lie on them as a thin
 * see-through layer, the hair is a third one. The tone of the skin, the colour of hair and eyes are the player's.
 */
import * as THREE from 'three';
import type { DriverLook } from '../types';
import { CROWN, mohawkColor } from './gear';
import { NOISE, TILT, VARYINGS, VERTEX, shade } from './glsl';

const url = (name: string) => new URL(`../../assets/driver/${name}.webp`, import.meta.url).href;

/** pictures of skin and hair: loaded once, shared by all drivers */
const pictures = new Map<string, THREE.Texture>();
const coming = new Map<string, Promise<void>>();
function picture(name: string) {
  let t = pictures.get(name);
  if (!t) {
    t = new THREE.Texture();
    t.flipY = false;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    pictures.set(name, t);
  }
  return t;
}
/**
 * A picture the browser has unpacked in the background: an <img> would be unpacked while it goes to the
 * graphics chip, a twentieth of a second of standstill for each (the alpha stays as it is: hair).
 */
const unpacked = (src: string): Promise<ImageBitmap | HTMLImageElement> =>
  typeof createImageBitmap === 'undefined'
    ? new THREE.ImageLoader().loadAsync(src)
    : new THREE.ImageBitmapLoader()
        .setOptions({ imageOrientation: 'none', premultiplyAlpha: 'none' })
        .loadAsync(src)
        .catch(() => new THREE.ImageLoader().loadAsync(src));

function load(name: string): Promise<void> {
  let p = coming.get(name);
  if (!p) {
    const t = picture(name);
    p = unpacked(url(name))
      .then((img) => {
        t.image = img;
        t.needsUpdate = true;
      })
      .catch(() => void coming.delete(name));
    coming.set(name, p);
  }
  return p;
}

/** takes them off the graphics chip; they go there again when they are next seen */
export const freePictures = () => pictures.forEach((t) => t.dispose());

/** the tones a player can choose: which skin was photographed, what makes it that tone, the colour of the eyes */
const TONES: Record<string, [name: 'face-light' | 'face-dark', tint: string, eye: string]> = {
  '#ffdbac': ['face-light', '#ffffff', '#5f8199'],
  '#f1c27d': ['face-light', '#f0d9c4', '#6d4b2a'],
  '#e0ac69': ['face-light', '#d9b794', '#5a3a1e'],
  '#c68642': ['face-light', '#b58c68', '#472c17'],
  '#8d5524': ['face-dark', '#ffffff', '#33200f'],
  '#5c3a21': ['face-dark', '#ab968c', '#26170c'],
};
const toneOf = (skin: string) => TONES[skin.toLowerCase()] ?? TONES['#f1c27d'];

/** haircuts; `buzz`: only a shadow on the skin */
export const CUTS = ['short01', 'short02', 'short04', 'buzz'] as const;
export type Cut = (typeof CUTS)[number];

/** everything the bare head of this driver needs */
export function loadFace(look: DriverLook, cut: Cut): Promise<unknown> {
  return Promise.all([load(toneOf(look.skin)[0]), ...(cut === 'buzz' ? [] : [load(`hair-${cut}`)])]);
}

/** light goes a little way through skin: it ends softly, red last */
const SKIN_LIGHT = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
  'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
  /* glsl */ `
  vec3 through = gSkin * vec3(0.34, 0.14, 0.08);
  vec3 soft = saturate((dot(geometryNormal, directLight.direction) + through) / ((1.0 + through) * (1.0 + through)));
  reflectedLight.directDiffuse += soft * directLight.color * BRDF_Lambert(material.diffuseColor);`,
);

export function faceMaterial(look: DriverLook): THREE.MeshStandardMaterial {
  const [name, tint, eye] = toneOf(look.skin);
  const m = new THREE.MeshStandardMaterial({ map: picture(name), roughness: 0.5, metalness: 0 });
  const has = (a: DriverLook['accessories'][number]) => look.accessories.includes(a);
  const uniforms = {
    uTint: { value: new THREE.Color(tint) },
    uHair: { value: new THREE.Color(look.hair) },
    uEye: { value: new THREE.Color(eye) },
    // the skin a mohawk grows from; under a cap the hair covers all of it
    uStrip: { value: new THREE.Color(mohawkColor(look.hair)) },
    uMohawk: { value: has('mohawk') ? 1 : 0 },
    uDense: { value: has('cap') ? 1 : 0 },
  };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', VERTEX.head).replace('#include <begin_vertex>', VERTEX.main);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uTint;\nuniform vec3 uHair;\nuniform vec3 uEye;\nuniform vec3 uStrip;\nuniform float uMohawk;\nuniform float uDense;\nfloat gSkin;\n${VARYINGS}\n${NOISE}\n${TILT}`)
      .replace('#include <lights_physical_pars_fragment>', SKIN_LIGHT)
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        bool eye = vInfo.x > 1.5;
        gSkin = eye ? 0.0 : 1.0;
        float px = 0.6 * length(fwidth(vRest));
        float bumps = 0.0;
        float wet = 0.48;
        if (eye) {
          // white of the eye, iris with its fibres and dark rim, pupil
          vec2 e = vMapUv * 2.0 - 1.0;
          float r = length(e), a = atan(e.y, e.x);
          float fibres = noise(vec3(cos(a) * 16.0, sin(a) * 16.0, r * 5.0)) * 0.7 + noise(vec3(cos(a) * 44.0, sin(a) * 44.0, r * 9.0)) * 0.5;
          vec3 iris = uEye * (0.35 + 1.5 * fibres) * mix(1.5, 0.7, smoothstep(0.15, 0.38, r));
          iris *= 1.0 - 0.8 * smoothstep(0.32, 0.405, r);
          vec3 white = mix(vec3(0.60, 0.565, 0.54), vec3(0.50, 0.28, 0.24), smoothstep(0.55, 0.95, r));
          vec3 c = mix(white, iris, 1.0 - smoothstep(0.385, 0.43, r));
          c = mix(c, vec3(0.003), 1.0 - smoothstep(0.135, 0.165, r));
          // the upper lid and its lashes throw a shadow
          diffuseColor.rgb = c * (1.0 - 0.6 * smoothstep(0.05, 0.42, e.y));
          wet = 0.05;
        } else {
          vec3 skin = diffuseColor.rgb;
          diffuseColor.rgb = skin * uTint;
          // pores, and what the photo says about small wrinkles
          float near = clamp(1.5 - px * 1800.0, 0.0, 1.0);
          bumps = dot(skin, vec3(0.3, 0.6, 0.1)) * 0.0016 + near * 0.00011 * noise(vRest * 1500.0);
          // forehead, nose and lips shine a little more than the cheeks
          wet = 0.5 - 0.1 * exp(-pow(vRest.x / 0.024, 2.0)) + 0.06 * noise(vRest * 420.0);
          // where hair grows: its stubble, denser away from the edge
          float grows = smoothstep(0.18, 0.75, vInfo.z / 255.0 + 0.22 * (noise(vRest * 260.0) - 0.5));
          float stubble = mix(mix(0.72, 0.45 + 0.55 * noise(vRest * vec3(1100.0, 700.0, 1100.0)), near), 1.0, uDense);
          diffuseColor.rgb = mix(diffuseColor.rgb, uHair * 0.55 + diffuseColor.rgb * 0.06, grows * stubble * 0.92);
          float turn = atan(vRest.y - 1.69, vRest.z - 0.045);
          turn += turn < -1.6 ? 6.2832 : 0.0;
          float strip = smoothstep(0.0165, 0.0095, abs(vRest.x) + 0.008 * (noise(vRest * 900.0) - 0.5)) * smoothstep(0.52, 0.64, turn) * smoothstep(3.32, 3.16, turn);
          diffuseColor.rgb = mix(diffuseColor.rgb, uStrip * (0.16 + 0.2 * noise(vRest * 1300.0)), strip * uMohawk);
          wet = mix(wet, 0.7, grows);
        }`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = wet;')
      .replace('#include <normal_fragment_maps>', 'normal = tilted(-vViewPosition, normal, bumps, faceDirection);')
      .replace('#include <aomap_fragment>', shade(0.4));
  };
  m.customProgramCacheKey = () => 'face';
  return m;
}

/** brows in the colour of the hair, dark lashes */
export function browMaterial(look: DriverLook): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: picture(toneOf(look.skin)[0]), roughness: 0.8, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
  const uniforms = { uHair: { value: new THREE.Color(look.hair).multiplyScalar(0.4) } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', VERTEX.head).replace('#include <begin_vertex>', VERTEX.main);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uHair;\n${VARYINGS}`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vInfo.x < 1.5 ? uHair + 0.003 : vec3(0.008, 0.006, 0.005);\ndiffuseColor.a *= vInfo.x < 1.5 ? 0.92 : 1.0;');
  };
  m.customProgramCacheKey = () => 'brows';
  return m;
}

const UNDER_CROWN = /* glsl */ `
  // pressed flat by the crown that sits on it
  vec2 mid = vec2(${CROWN.at[0].toFixed(4)}, ${CROWN.at[2].toFixed(4)});
  float far = length((transformed.xz - mid) / vec2(${CROWN.rx.toFixed(4)}, ${CROWN.rz.toFixed(4)}));
  float most = mix(1.4, 0.975, smoothstep(${(CROWN.at[1] - 0.034).toFixed(4)}, ${(CROWN.at[1] - 0.001).toFixed(4)}, rest.y));
  transformed.xz = mid + (transformed.xz - mid) * min(1.0, most / max(far, 1e-4));
  transformed.y = min(transformed.y, ${(CROWN.at[1] + 0.006).toFixed(4)} + 0.034 * sqrt(max(0.0, 1.0 - far * far)));`;

/** `under`: what is worn over it. What would come through a cap is left out, a crown presses it flat */
export function hairMaterial(look: DriverLook, cut: Cut, under: 'cap' | 'crown' | null = null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: picture(`hair-${cut}`), color: look.hair, roughness: 0.42, metalness: 0, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', VERTEX.head).replace('#include <begin_vertex>', VERTEX.main + (under === 'crown' ? UNDER_CROWN : ''));
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${VARYINGS}\n${TILT}`)
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec4 strand = texture2D(map, vMapUv);
        ${under === 'cap' ? 'if (vRest.y > 1.688 + 0.16 * (vRest.z - 0.045)) discard;' : ''}
        // only how light a strand is comes from the picture, its colour is the player's
        float light = dot(strand.rgb, vec3(0.3, 0.6, 0.1)) * 6.0;
        diffuseColor = vec4((diffuseColor.rgb + 0.006) * (0.2 + 0.8 * light * light), strand.a);`,
      )
      .replace('#include <normal_fragment_maps>', 'normal = tilted(-vViewPosition, normal, light * 0.0016, faceDirection);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness + 0.25 * (1.0 - light);')
      .replace('#include <aomap_fragment>', shade(0.4));
  };
  m.customProgramCacheKey = () => `hair ${under ?? ''}`;
  return m;
}
