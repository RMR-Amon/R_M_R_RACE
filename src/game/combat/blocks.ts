/**
 * The ability pickups: big neon cubes floating over the road with the ability's picture on every
 * side, a glow around them and a lit ring on the road, so a player sees from far away what a block
 * gives. All of them together are three instanced draw calls, however many stand on the track.
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ABILITY_IDS } from './config';
import { drawAbilityIcon, shade, withAbilityIcon } from './icons';
import { ABILITY_INFO } from './info';
import type { PickupState } from './view';

/** edge of a block (m): taller than the cars, so a row reads from far away */
const SIZE = 2.8;
/**
 * The block's centre over the pickup point, and the road under it (the point is 1.4 m up). The lift
 * keeps the lowest corner of the bobbing, tilting block clear of the road. The ring on the road is
 * about where a car takes the pickup (PICKUPS.RADIUS).
 */
const LIFT = 0.65;
const GROUND = -1.32;
const RING = SIZE * 1.28;
/** blocks further away than this (m) are a few pixels: not drawn */
const FAR = 460;
/** the most pickups a track can have */
const MAX = 160;
/** pixels of a block's side */
const FACE = 256;

export class PickupBlocks {
  private readonly blocks: THREE.InstancedMesh;
  private readonly halos: THREE.InstancedMesh;
  private readonly rings: THREE.InstancedMesh;
  private readonly layer: THREE.InstancedBufferAttribute;
  private readonly faces: THREE.DataArrayTexture;
  private readonly colors = ABILITY_IDS.map((a) => new THREE.Color(ABILITY_INFO[a].color));
  /** how far each block has grown back after a respawn (0..1) */
  private readonly grown = new Float32Array(MAX);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private disposed = false;

  constructor(parent: THREE.Object3D, glow: THREE.Texture) {
    this.faces = this.paintFaces();
    const block = new RoundedBoxGeometry(SIZE, SIZE, SIZE, 3, SIZE * 0.1);
    this.layer = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    this.layer.setUsage(THREE.DynamicDrawUsage);
    block.setAttribute('layer', this.layer);
    this.blocks = new THREE.InstancedMesh(
      block,
      new THREE.ShaderMaterial({
        fog: true,
        uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), faces: { value: this.faces }, tint: { value: this.colors } },
        vertexShader: /* glsl */ `
          attribute float layer;
          varying vec2 vUv;
          varying vec3 vN;
          varying vec3 vView;
          flat varying int vLayer;
          #include <fog_pars_vertex>
          void main() {
            vUv = uv;
            vLayer = int(layer + 0.5);
            vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
            vN = normalMatrix * mat3(instanceMatrix) * normal;
            vView = -mvPosition.xyz;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: /* glsl */ `
          precision highp sampler2DArray;
          uniform sampler2DArray faces;
          uniform vec3 tint[${ABILITY_IDS.length}];
          varying vec2 vUv;
          varying vec3 vN;
          varying vec3 vView;
          flat varying int vLayer;
          #include <fog_pars_fragment>
          void main() {
            vec3 icon = texture(faces, vec3(vUv.x, 1.0 - vUv.y, float(vLayer))).rgb;
            vec3 n = normalize(vN);
            float f = 1.0 - abs(dot(n, normalize(vView)));
            // neon behind dark glass: the picture shines, the edges catch its colour
            vec3 c = icon * 1.55 + tint[vLayer] * (f * f * f * 0.7 + 0.03);
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
      }),
      MAX,
    );
    this.halos = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        uniforms: { map: { value: glow } },
        // always turned to the camera
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec3 vColor;
          void main() {
            vUv = uv;
            vColor = instanceColor;
            vec4 mv = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
            mv.xy += position.xy * length(instanceMatrix[0].xyz);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D map;
          varying vec2 vUv;
          varying vec3 vColor;
          void main() {
            float a = texture2D(map, vUv).a;
            gl_FragColor = vec4(vColor * a * a * 0.62, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      MAX,
    );
    const floor = new THREE.PlaneGeometry(2, 2);
    floor.rotateX(-Math.PI / 2);
    this.rings = new THREE.InstancedMesh(
      floor,
      new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec2 vP;
          varying vec3 vColor;
          void main() {
            vP = position.xz;
            vColor = instanceColor;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vP;
          varying vec3 vColor;
          void main() {
            float r = length(vP);
            float w = fwidth(r) + 0.001;
            float ring = smoothstep(0.82 - w, 0.82 + w, r) * (1.0 - smoothstep(0.95 - w, 0.95 + w, r));
            float pool = (1.0 - smoothstep(0.0, 1.0, r)) * 0.5;
            float a = clamp(ring * 0.62 + pool, 0.0, 1.0);
            if (a < 0.01) discard;
            gl_FragColor = vec4(vColor * (1.0 + ring * 0.4), a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
      }),
      MAX,
    );
    for (const o of [this.rings, this.halos, this.blocks]) {
      // they stand all along the road: always partly in view, and cheap to clip on the GPU
      o.frustumCulled = false;
      o.count = 0;
      o.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      parent.add(o);
    }
    // the colour attributes exist from the start: the shaders are compiled with them
    for (const o of [this.rings, this.halos]) for (let i = 0; i < MAX; i++) o.setColorAt(i, this.colors[0]);
  }

  /** the sides of the eight blocks, one layer each; the pictures are drawn in as they arrive */
  private paintFaces() {
    const n = ABILITY_IDS.length;
    const bytes = FACE * FACE * 4;
    const data = new Uint8Array(bytes * n);
    const tex = new THREE.DataArrayTexture(data, FACE, FACE, n);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
    const c = document.createElement('canvas');
    c.width = c.height = FACE;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    const paint = (i: number, img: HTMLImageElement | null) => {
      const color = ABILITY_INFO[ABILITY_IDS[i]].color;
      const g = ctx.createRadialGradient(FACE / 2, FACE / 2, 10, FACE / 2, FACE / 2, FACE * 0.72);
      g.addColorStop(0, shade(color, 0.86));
      g.addColorStop(1, shade(color, 0.955));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, FACE, FACE);
      if (img) drawAbilityIcon(ctx, img, 0, 0, FACE);
      else {
        ctx.lineWidth = 14;
        ctx.strokeStyle = color;
        ctx.strokeRect(9, 9, FACE - 18, FACE - 18);
      }
      data.set(ctx.getImageData(0, 0, FACE, FACE).data, bytes * i);
    };
    ABILITY_IDS.forEach((id, i) => {
      paint(i, null);
      withAbilityIcon(id, (img) => {
        if (this.disposed) return;
        paint(i, img);
        tex.needsUpdate = true;
      });
    });
    tex.needsUpdate = true;
    return tex;
  }

  update(list: readonly PickupState[], time: number, dt: number, eye: THREE.Vector3) {
    let n = 0;
    const count = Math.min(MAX, list.length);
    for (let i = 0; i < count; i++) {
      const k = list[i];
      const g = (this.grown[i] = k.active ? Math.min(1, this.grown[i] + dt * 3) : 0);
      if (g <= 0.01) continue;
      const dx = k.x - eye.x;
      const dz = k.z - eye.z;
      if (dx * dx + dz * dz > FAR * FAR) continue;
      const scale = 1 - (1 - g) ** 3;
      const a = ABILITY_IDS.indexOf(k.ability);
      // the block floats over the road (its bottom stays clear of it) and turns slowly
      const y = k.y + LIFT + Math.sin(time * 2.4 + i) * 0.18;
      this.e.set(Math.sin(time * 1.3 + i) * 0.12, time * 1.1 + i, 0);
      this.m.compose(this.p.set(k.x, y, k.z), this.q.setFromEuler(this.e), this.s.setScalar(scale));
      this.blocks.setMatrixAt(n, this.m);
      this.layer.setX(n, a);
      this.q.identity();
      this.m.compose(this.p, this.q, this.s.setScalar(scale * SIZE * 2.3));
      this.halos.setMatrixAt(n, this.m);
      this.halos.setColorAt(n, this.colors[a]);
      this.m.compose(this.p.set(k.x, k.y + GROUND, k.z), this.q, this.s.setScalar(scale * RING));
      this.rings.setMatrixAt(n, this.m);
      this.rings.setColorAt(n, this.colors[a]);
      n++;
    }
    for (const o of [this.blocks, this.halos, this.rings]) {
      o.count = n;
      o.instanceMatrix.needsUpdate = true;
      if (o.instanceColor) o.instanceColor.needsUpdate = true;
    }
    this.layer.needsUpdate = true;
  }

  dispose() {
    this.disposed = true;
    this.faces.dispose();
    for (const o of [this.blocks, this.halos, this.rings]) {
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
      o.dispose();
    }
  }
}
