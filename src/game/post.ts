/**
 * From the scene to the screen
 * ----------------------------
 * 1. The scene is drawn into a texture. The materials already do the tone mapping, so the texture holds
 *    screen colours: several samples per pixel then smooth an edge against a bright sky properly, and 8
 *    bits are enough.
 * 2. Glow (medium / high): bright light sources spread through a small chain of shrinking copies.
 * 3. One pass fills the canvas: edges are smoothed, textures sharpened, glow and the colours of the map
 *    are added, and the edges of the picture blur with the speed.
 *
 * The canvas always has the full resolution of the screen. When the graphics chip cannot keep up
 * (see governor.ts) only the scene is drawn smaller: into a corner of its texture, so a change of the
 * size costs nothing, and the last pass enlarges it without visible pixels.
 */
import * as THREE from 'three';
import { Lens } from './lens';
import { compiled } from './shaders';
import type { SeasonId } from '../data/seasons';
import type { Quality } from './types';

// The brightest light a surface may send to the camera. Without a limit a highlight can leave the number
// range, and one such pixel used to turn the whole screen black through the glow.
THREE.ShaderChunk.opaque_fragment = THREE.ShaderChunk.opaque_fragment.replace('vec4( outgoingLight, diffuseColor.a )', 'vec4( min( outgoingLight, vec3( 40.0 ) ), diffuseColor.a )');

/** glow: how many copies, each half as large as the one before (the first is a quarter of the picture) */
const GLOW_STEPS = 5;

const VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

const HEAD = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;
/** the picture, the part of the texture it fills, the last coordinate inside it and the size of a pixel */
uniform sampler2D tMap;
uniform vec2 uPart;
uniform vec2 uLast;
uniform vec2 uPixel;
float lum( vec3 c ) { return dot( c, vec3( 0.299, 0.587, 0.114 ) ); }
`;

const GLOW_FIRST = /* glsl */ `${HEAD}
/** the light behind a screen colour (0 for everything that does not shine by itself) */
vec3 light( vec2 p ) {
  vec3 c = textureLod( tMap, min( p, uLast ), 0.0 ).rgb;
  float top = max( c.r, max( c.g, c.b ) );
  // a white surface in full sun reaches about 0.89
  float on = smoothstep( 0.9, 0.975, top );
  c *= c;
  // the tone mapping bleaches strong colours: neon keeps its own in the glow
  c -= min( c.r, min( c.g, c.b ) ) * 0.5;
  return c * on * ( 0.55 + 1.6 * smoothstep( 0.95, 1.0, top ) );
}
void main() {
  vec2 uv = vUv * uPart;
  // four reads between the pixels cover the 4 x 4 pixels under this one
  outColor = vec4( 0.25 * ( light( uv - uPixel ) + light( uv + uPixel ) + light( uv + uPixel * vec2( 1.0, -1.0 ) ) + light( uv + uPixel * vec2( -1.0, 1.0 ) ) ), 1.0 );
}`;

const GLOW_DOWN = /* glsl */ `${HEAD}
vec3 t( float x, float y ) { return textureLod( tMap, min( vUv * uPart + uPixel * vec2( x, y ), uLast ), 0.0 ).rgb; }
void main() {
  // 13 reads (five overlapping boxes): small lights move through the chain without flicker
  vec3 c = t( 0.0, 0.0 ) * 0.125;
  c += ( t( -1.0, -1.0 ) + t( 1.0, -1.0 ) + t( -1.0, 1.0 ) + t( 1.0, 1.0 ) ) * 0.125;
  c += ( t( -2.0, 0.0 ) + t( 2.0, 0.0 ) + t( 0.0, -2.0 ) + t( 0.0, 2.0 ) ) * 0.0625;
  c += ( t( -2.0, -2.0 ) + t( 2.0, -2.0 ) + t( -2.0, 2.0 ) + t( 2.0, 2.0 ) ) * 0.03125;
  outColor = vec4( c, 1.0 );
}`;

const GLOW_UP = /* glsl */ `${HEAD}
uniform float uGain;
vec3 t( float x, float y ) { return textureLod( tMap, min( vUv * uPart + uPixel * vec2( x, y ), uLast ), 0.0 ).rgb; }
void main() {
  vec3 c = t( 0.0, 0.0 ) * 4.0;
  c += ( t( -1.0, 0.0 ) + t( 1.0, 0.0 ) + t( 0.0, -1.0 ) + t( 0.0, 1.0 ) ) * 2.0;
  c += t( -1.0, -1.0 ) + t( 1.0, -1.0 ) + t( -1.0, 1.0 ) + t( 1.0, 1.0 );
  outColor = vec4( c * ( uGain / 16.0 ), 1.0 );
}`;

/** the colours of the map */
const GRADE = /* glsl */ `
uniform float uSaturation;
uniform float uContrast;
/** added to the dark parts / multiplied into the bright ones */
uniform vec3 uShadows;
uniform vec3 uLights;
vec3 grade( vec3 c ) {
  float l = lum( c );
  c = mix( vec3( l ), c, uSaturation );
  c = mix( c, c * c * ( 3.0 - 2.0 * c ), uContrast );
  return ( c + uShadows * ( 1.0 - l ) * ( 1.0 - l ) ) * mix( vec3( 1.0 ), uLights, l );
}`;

/** a mirror picture into its frame */
const COPY = /* glsl */ `${HEAD}${GRADE}
void main() {
  outColor = vec4( grade( textureLod( tMap, min( vUv * uPart, uLast ), 0.0 ).rgb ), 1.0 );
}`;

const PRESENT = /* glsl */ `${HEAD}${GRADE}
uniform float uSharp;
uniform float uRush;
uniform float uAspect;
#if AIR > 0
/** x how much of the sky is open above the car, y strength of the gust, z its side (-1 from the right), w speed */
uniform vec4 uAir;
#endif
#if AIR > 1
uniform float uTime;
float hash1( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
#endif
#if AIR == 1
/** the drops of rain on the glass (lens.ts) */
uniform sampler2D tLens;
#endif
#if AIR == 2
float ice( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash1( i ), hash1( i + vec2( 1.0, 0.0 ) ), f.x ), mix( hash1( i + vec2( 0.0, 1.0 ) ), hash1( i + 1.0 ), f.x ), f.y );
}
#endif
#ifdef GLOW
uniform sampler2D tGlow;
uniform vec2 uGlowPart;
uniform vec2 uGlowLast;
uniform float uGlow;
#endif

vec3 tap( vec2 p ) { return textureLod( tMap, clamp( p, vec2( 0.0 ), uLast ), 0.0 ).rgb; }

#ifdef EDGES
const float STEP[ 6 ] = float[ 6 ]( 1.0, 1.5, 2.0, 2.0, 4.0, 8.0 );
#endif

/** the picture at p: along an edge the stairs are blended away, elsewhere the texture is sharpened */
vec3 look( vec2 p ) {
  vec2 px = uPixel;
  vec3 m = tap( p );
  vec3 n = tap( p + vec2( 0.0, px.y ) );
  vec3 s = tap( p - vec2( 0.0, px.y ) );
  vec3 e = tap( p + vec2( px.x, 0.0 ) );
  vec3 w = tap( p - vec2( px.x, 0.0 ) );
  vec3 lo = min( m, min( min( n, s ), min( e, w ) ) );
  vec3 top = max( m, max( max( n, s ), max( e, w ) ) );
  vec3 room = ( top - lo ) * 0.2;
  vec3 c = clamp( m + ( m - ( n + s + e + w ) * 0.25 ) * uSharp, lo - room, top + room );
  // one way out at the end: an early return in here makes the D3D shader compiler (Windows) warn
  // "use of potentially uninitialized variable", and three.js puts that into the console
  #ifdef EDGES
  float lm = lum( m ), ln = lum( n ), ls = lum( s ), le = lum( e ), lw = lum( w );
  float hi = max( lm, max( max( ln, ls ), max( le, lw ) ) );
  float range = hi - min( lm, min( min( ln, ls ), min( le, lw ) ) );
  if ( range > max( 0.045, hi * 0.11 ) ) {
    float lnw = lum( tap( p + vec2( -px.x, px.y ) ) );
    float lne = lum( tap( p + px ) );
    float lsw = lum( tap( p - px ) );
    float lse = lum( tap( p + vec2( px.x, -px.y ) ) );
    float across = abs( lnw + lsw - 2.0 * lw ) + 2.0 * abs( ln + ls - 2.0 * lm ) + abs( lne + lse - 2.0 * le );
    float along = abs( lnw + lne - 2.0 * ln ) + 2.0 * abs( le + lw - 2.0 * lm ) + abs( lsw + lse - 2.0 * ls );
    bool lying = across >= along;
    float l1 = lying ? ls : lw;
    float l2 = lying ? ln : le;
    float g1 = abs( l1 - lm ), g2 = abs( l2 - lm );
    bool first = g1 >= g2;
    float grad = 0.25 * max( g1, g2 );
    float mid = 0.5 * ( lm + ( first ? l1 : l2 ) );
    // from the middle of the edge both ways until it ends
    vec2 side = ( lying ? vec2( 0.0, px.y ) : vec2( px.x, 0.0 ) ) * ( first ? -1.0 : 1.0 );
    vec2 dir = lying ? vec2( px.x, 0.0 ) : vec2( 0.0, px.y );
    vec2 p1 = p + side * 0.5 - dir, p2 = p + side * 0.5 + dir;
    float e1 = lum( tap( p1 ) ) - mid, e2 = lum( tap( p2 ) ) - mid;
    bool d1 = abs( e1 ) >= grad, d2 = abs( e2 ) >= grad;
    for ( int i = 1; i < 6; i ++ ) {
      if ( d1 && d2 ) break;
      if ( ! d1 ) { p1 -= dir * STEP[ i ]; e1 = lum( tap( p1 ) ) - mid; d1 = abs( e1 ) >= grad; }
      if ( ! d2 ) { p2 += dir * STEP[ i ]; e2 = lum( tap( p2 ) ) - mid; d2 = abs( e2 ) >= grad; }
    }
    float a1 = lying ? p.x - p1.x : p.y - p1.y;
    float a2 = lying ? p2.x - p.x : p2.y - p.y;
    float shift = 0.5 - min( a1, a2 ) / ( a1 + a2 );
    if ( ( ( a1 < a2 ? e1 : e2 ) < 0.0 ) == ( lm < mid ) ) shift = 0.0;
    // details thinner than a pixel
    float around = ( 2.0 * ( ln + ls + le + lw ) + lnw + lne + lsw + lse ) / 12.0;
    float thin = smoothstep( 0.0, 1.0, clamp( abs( around - lm ) / range, 0.0, 1.0 ) );
    c = tap( p + side * max( shift, thin * thin * 0.6 ) );
  }
  #endif
  return c;
}

void main() {
  vec2 at = vUv;
  #if AIR == 1
  vec4 wet = textureLod( tLens, vUv, 0.0 );
  at += wet.xy * vec2( 1.0 / uAspect, 1.0 );
  // the film of water between the drops: out of focus towards the edges, the middle with the road stays clear
  float film = 0.72 * uAir.x * smoothstep( 0.16, 0.85, length( ( vUv - 0.5 ) * vec2( uAspect, 1.0 ) ) ) * ( 1.0 - wet.w );
  vec2 q = at * uPart, b = uPixel * 2.2;
  vec3 wide4 = film > 0.03 ? ( tap( q + b ) + tap( q - b ) + tap( q + vec2( b.x, -b.y ) ) + tap( q + vec2( -b.x, b.y ) ) ) * 0.25 : vec3( 0.0 );
  // (where the picture is soft anyway its edges need no care)
  vec3 c = mix( film > 0.4 ? tap( q ) : look( q ), wide4, film > 0.03 ? film : 0.0 );
  c = c * ( 1.0 - 0.55 * max( -wet.z, 0.0 ) ) + max( wet.z, 0.0 ) * ( 0.1 + 0.4 * lum( c ) );
  #else
  vec3 c = look( at * uPart );
  #endif
  float noise = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  // speed: the edges of the picture stream outwards, the car and the road ahead stay sharp
  vec2 from = vUv - vec2( 0.5, 0.47 );
  vec2 wide = from * vec2( uAspect, 1.0 );
  float rush = uRush * smoothstep( 0.12, 0.95, dot( wide, wide ) );
  if ( rush > 0.002 ) {
    vec3 sum = vec3( 0.0 );
    for ( int i = 0; i < 5; i ++ ) sum += tap( ( vUv - from * rush * ( float( i ) + noise ) * 0.2 ) * uPart );
    c = mix( c, sum * 0.2, min( 1.0, rush * 40.0 ) * 0.85 );
  }
  #ifdef GLOW
  c += textureLod( tGlow, min( vUv * uGlowPart, uGlowLast ), 0.0 ).rgb * uGlow * ( 1.0 - c * 0.8 );
  #endif
  #if AIR == 2
  {
    // frost creeps in from the corners of the glass
    vec2 o = abs( vUv - 0.5 ) * 2.0;
    float edge = max( pow( o.x, 5.0 ), pow( o.y, 6.0 ) ) + 0.6 * pow( o.x * o.y, 3.0 );
    if ( edge > 0.12 ) {
      vec2 q = vUv * vec2( uAspect, 1.0 );
      float n = ice( q * 9.0 ) * 0.5 + abs( ice( q * 26.0 + 5.0 ) - 0.5 ) + abs( ice( q * 70.0 ) - 0.5 ) * 0.5;
      c = mix( c, vec3( 0.86, 0.93, 1.0 ) * ( 0.45 + 0.55 * lum( c ) + 0.12 * n ), smoothstep( 0.42, 1.25, edge * 0.9 + n * 0.5 - 0.1 ) * 0.62 * ( 0.4 + 0.6 * uAir.x ) );
    }
  }
  #elif AIR == 3
  if ( uAir.y * uAir.x > 0.02 ) {
    // gusts of wind: thin pale streaks race across in the direction they push the car
    float way = uAir.z < 0.0 ? -1.0 : 1.0;
    float streaks = 0.0;
    for ( int i = 0; i < 2; i ++ ) {
      float fi = float( i );
      vec2 q = vec2( vUv.x * uAspect * way, vUv.y + sin( vUv.x * 5.0 + uTime * 1.3 + fi * 2.0 ) * 0.018 );
      float row = floor( q.y * ( 34.0 + fi * 23.0 ) );
      float h = hash1( vec2( row, fi * 9.0 + floor( uTime * 0.7 + hash1( vec2( row, 3.0 ) ) ) ) );
      float x = fract( q.x * 0.45 - uTime * ( 1.1 + h * 1.2 ) + h * 7.0 );
      float y = abs( fract( q.y * ( 34.0 + fi * 23.0 ) ) - 0.5 ) * 2.0;
      streaks += step( 0.72, h ) * smoothstep( 0.0, 0.5, x ) * smoothstep( 0.62, 0.5, x ) * smoothstep( 0.5, 0.0, y );
    }
    c = mix( c, vec3( 1.0 ), min( 1.0, streaks ) * 0.34 * uAir.y * uAir.x );
  }
  #endif
  // noise of less than one step hides the bands of a smooth sky
  outColor = vec4( grade( c ) + ( noise - 0.5 ) / 255.0, 1.0 );
}`;

/** the look of a map: how the finished picture is coloured */
export interface Grade {
  saturation?: number;
  /** 0 as it is .. 1 strong */
  contrast?: number;
  /** light added to the dark parts (screen values, small) */
  shadows?: [number, number, number];
  /** factor for the bright parts */
  lights?: [number, number, number];
}

/** a texture of which only a part is used: the size follows the governor without new textures */
interface Plate {
  rt: THREE.WebGLRenderTarget;
  w: number;
  h: number;
}

type Uniforms = Record<string, THREE.IUniform>;

const picture = (): Uniforms => ({
  tMap: { value: null },
  uPart: { value: new THREE.Vector2(1, 1) },
  uLast: { value: new THREE.Vector2(1, 1) },
  uPixel: { value: new THREE.Vector2(1, 1) },
});

function pass(fragmentShader: string, uniforms: Uniforms, defines: Record<string, string> = {}, add = false) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader,
    uniforms,
    defines,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: add ? THREE.CustomBlending : THREE.NoBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  });
}

/**
 * A texture for the scene or a mirror: screen colours, 8 bits. three.js does the tone mapping in the
 * materials only for the canvas and for targets marked like those of a headset.
 */
export function sceneTarget(samples: number) {
  // plain 8 bits: the materials write finished screen colours, the chip must not convert them again
  const rt = new THREE.WebGLRenderTarget(1, 1, { colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', samples });
  (rt as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
  return rt;
}

export class PostFX {
  /** pixels the scene is drawn with */
  readonly size = new THREE.Vector2(1, 1);
  private readonly main: Plate;
  private readonly glow: Plate[] = [];
  private readonly first = pass(GLOW_FIRST, picture());
  private readonly down = pass(GLOW_DOWN, picture());
  private readonly up = pass(GLOW_UP, { ...picture(), uGain: { value: 0.85 } }, {}, true);
  private readonly present: THREE.RawShaderMaterial;
  private readonly copy: THREE.RawShaderMaterial;
  /** the last pass with the other way of smoothing edges: never drawn, it only keeps that shader ready */
  private other: THREE.RawShaderMaterial | null = null;
  /** rain on the glass (autumn) */
  private lens: Lens | null = null;
  private time = 0;
  private readonly colours: Uniforms = {
    uSaturation: { value: 1 },
    uContrast: { value: 0 },
    uShadows: { value: new THREE.Vector3(0, 0, 0) },
    uLights: { value: new THREE.Vector3(1, 1, 1) },
  };
  private readonly tri = new THREE.BufferGeometry();
  private readonly quad: THREE.Mesh;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private cw = 1;
  private ch = 1;
  private scale = 1;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    private readonly quality: Quality,
    samples: number,
  ) {
    this.main = { rt: sceneTarget(samples), w: 1, h: 1 };
    const defines: Record<string, string> = { AIR: '0' };
    if (quality !== 'low') {
      defines.GLOW = '';
      for (let i = 0; i < GLOW_STEPS; i++) this.glow.push({ rt: new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }), w: 1, h: 1 });
    }
    if (samples < 4) defines.EDGES = '';
    this.present = pass(
      PRESENT,
      {
        ...picture(),
        ...this.colours,
        tGlow: { value: this.glow[0]?.rt.texture ?? null },
        uGlowPart: { value: new THREE.Vector2(1, 1) },
        uGlowLast: { value: new THREE.Vector2(1, 1) },
        uGlow: { value: quality === 'high' ? 0.4 : 0.34 },
        uSharp: { value: 0.3 },
        uRush: { value: 0 },
        uTime: { value: 0 },
        tLens: { value: null },
        uAir: { value: new THREE.Vector4(1, 0, 1, 0) },
        uAspect: { value: 1 },
      },
      defines,
    );
    this.copy = pass(COPY, { ...picture(), ...this.colours });
    // one triangle that covers the whole target
    this.tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new THREE.Mesh(this.tri, this.present);
    this.quad.frustumCulled = false;
  }

  /** where the scene is drawn: shaders are compiled for it before the race */
  get target() {
    return this.main.rt;
  }

  /** compiles the shaders of the whole chain in the background, also the one that `setLevel` may change to */
  warm() {
    const defines = { ...this.present.defines };
    if ('EDGES' in defines) delete defines.EDGES;
    else defines.EDGES = '';
    this.other?.dispose();
    this.other = pass(PRESENT, {}, defines);
    const all = new THREE.Scene().add(...[this.first, this.down, this.up, this.present, this.other, this.copy].map((m) => new THREE.Mesh(this.tri, m)));
    if (this.lens) all.add(this.lens.sample);
    return compiled(this.renderer, all, this.cam);
  }

  setGrade(g: Grade) {
    this.colours.uSaturation.value = g.saturation ?? 1;
    this.colours.uContrast.value = g.contrast ?? 0;
    (this.colours.uShadows.value as THREE.Vector3).fromArray(g.shadows ?? [0, 0, 0]);
    (this.colours.uLights.value as THREE.Vector3).fromArray(g.lights ?? [1, 1, 1]);
  }

  /** what the season does to the glass: drops of rain, frost, streaks of wind */
  setSeason(s: SeasonId) {
    const kind = { summer: 0, autumn: 1, winter: 2, spring: 3 }[s];
    this.present.defines.AIR = String(kind);
    this.present.needsUpdate = true;
    if (kind !== 1 || this.lens) return;
    this.lens = new Lens(this.quality === 'high' ? 320 : this.quality === 'medium' ? 240 : 150);
    this.present.uniforms.tLens.value = this.lens.texture;
  }

  /** `open`: 0 in a tunnel; `gust` 0..1 towards the right (`side` > 0) or the left; `speed` 0..1 */
  setAir(time: number, open: number, gust: number, side: number, speed: number) {
    const sky = Math.min(1, open * 1.3);
    this.present.uniforms.uTime.value = time % 600;
    (this.present.uniforms.uAir.value as THREE.Vector4).set(sky, gust, side, speed);
    this.lens?.update(Math.min(0.05, time - this.time), sky, speed);
    this.time = time;
  }

  /** 0..1: how strongly the edges of the picture stream past */
  setRush(v: number) {
    this.present.uniforms.uRush.value = v * 0.05;
  }

  /** the canvas, in real pixels */
  setSize(w: number, h: number) {
    if (w === this.cw && h === this.ch) return;
    this.cw = w;
    this.ch = h;
    this.main.rt.setSize(w, h);
    let gw = w;
    let gh = h;
    this.glow.forEach((g, i) => {
      gw = Math.ceil(gw / (i ? 2 : 4));
      gh = Math.ceil(gh / (i ? 2 : 4));
      g.rt.setSize(gw, gh);
    });
    this.lens?.setSize(w, h);
    this.present.uniforms.uAspect.value = w / h;
    this.layout();
  }

  /** how large the scene is drawn (share of the canvas) and how many samples a pixel has */
  setLevel(scale: number, samples: number) {
    if (samples !== this.main.rt.samples) {
      this.main.rt.samples = samples;
      this.main.rt.dispose();
      const edges = samples < 4;
      if (edges !== 'EDGES' in this.present.defines) {
        if (edges) this.present.defines.EDGES = '';
        else delete this.present.defines.EDGES;
        this.present.needsUpdate = true;
      }
    }
    this.scale = scale;
    this.layout();
  }

  private layout() {
    const fit = (p: Plate, w: number, h: number) => {
      p.w = Math.min(p.rt.width, Math.max(1, w));
      p.h = Math.min(p.rt.height, Math.max(1, h));
      p.rt.viewport.set(0, 0, p.w, p.h);
      p.rt.scissor.set(0, 0, p.w, p.h);
      p.rt.scissorTest = p.w < p.rt.width || p.h < p.rt.height;
    };
    let w = Math.round(this.cw * this.scale);
    let h = Math.round(this.ch * this.scale);
    fit(this.main, w, h);
    this.size.set(this.main.w, this.main.h);
    this.glow.forEach((g, i) => {
      w = Math.ceil(w / (i ? 2 : 4));
      h = Math.ceil(h / (i ? 2 : 4));
      fit(g, w, h);
    });
    const u = this.present.uniforms;
    // a smaller picture is enlarged: it gets more sharpening
    u.uSharp.value = 0.3 + (1 - this.scale) * 1.4;
    const g = this.glow[0];
    if (!g) return;
    (u.uGlowPart.value as THREE.Vector2).set(g.w / g.rt.width, g.h / g.rt.height);
    (u.uGlowLast.value as THREE.Vector2).set((g.w - 0.5) / g.rt.width, (g.h - 0.5) / g.rt.height);
  }

  private draw(mat: THREE.RawShaderMaterial, from: Plate, to: THREE.WebGLRenderTarget | null) {
    const u = mat.uniforms;
    const { rt, w, h } = from;
    u.tMap.value = rt.texture;
    (u.uPart.value as THREE.Vector2).set(w / rt.width, h / rt.height);
    (u.uLast.value as THREE.Vector2).set((w - 0.5) / rt.width, (h - 0.5) / rt.height);
    (u.uPixel.value as THREE.Vector2).set(1 / rt.width, 1 / rt.height);
    this.quad.material = mat;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.quad, this.cam);
  }

  render() {
    const r = this.renderer;
    r.setRenderTarget(this.main.rt);
    r.render(this.scene, this.camera);
    const auto = r.autoClear;
    r.autoClear = false;
    const g = this.glow;
    if (g.length) {
      this.draw(this.first, this.main, g[0].rt);
      for (let i = 1; i < g.length; i++) this.draw(this.down, g[i - 1], g[i].rt);
      for (let i = g.length - 1; i > 0; i--) this.draw(this.up, g[i], g[i - 1].rt);
    }
    this.lens?.render(r, this.cam);
    this.draw(this.present, this.main, null);
    r.autoClear = auto;
  }

  /** a mirror texture into the viewport that is set on the canvas */
  blit(rt: THREE.WebGLRenderTarget) {
    const auto = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.draw(this.copy, { rt, w: rt.width, h: rt.height }, null);
    this.renderer.autoClear = auto;
  }

  dispose() {
    for (const p of [this.main, ...this.glow]) p.rt.dispose();
    this.lens?.dispose();
    for (const m of [this.first, this.down, this.up, this.present, this.copy, this.other]) m?.dispose();
    this.tri.dispose();
  }
}
