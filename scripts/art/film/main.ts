/**
 * The film page, opened by scripts/art/film.ts in the test browser on the graphics chip. It races two
 * cars with the game itself, films them with the cameras of the edit (edit.ts, director.ts) and encodes
 * the films with the browser's own encoders (WebCodecs): VP9 in WebM, H.264 in MP4, the intro with its
 * sound (sound.ts).
 *
 * The page drives the game picture by picture. Every frame of the film is the average of SUB pictures
 * over half the frame time (a 180° shutter), each drawn with the camera shifted by a fraction of a
 * pixel: real motion blur and smooth edges, which a game cannot afford while it is played.
 */
import type * as THREE from 'three';
import { Game } from '../../../src/game/engine';
import { setDetail, type CarModel } from '../../../src/game/carModel';
import type { Track } from '../../../src/game/track';
import { getCar } from '../../../src/data/cars';
import { getMap } from '../../../src/data/maps';
import { DEFAULT_LOOK } from '../../../src/data/cosmetics';
import type { RaceConfig } from '../../../src/game/types';
import { EDITS, type Edit, type Moment, type Place, type Shot } from './edit';
import { Director, type Car, type Ground } from './director';
import { muxWebm, type Chunk } from './webm';
import { muxMp4 } from './mp4';
import { renderSound, type FrameSample } from './sound';

// the game must not run by itself: every picture is asked for
window.requestAnimationFrame = (() => 0) as typeof window.requestAnimationFrame;
window.cancelAnimationFrame = () => undefined;

const W = 1920;
const H = 1080;
const FPS = 30;
const SHUTTER = 0.5;
/** a key frame at least this often (seconds), and on every cut */
const KEY_EVERY = 4;

/** the files of a film: size and target bit rate */
const OUTPUTS: Record<string, { file: string; w: number; h: number; kind: 'webm' | 'mp4'; rate: number }[]> = {
  intro: [
    // wet roads at night (many small reflections) need the bits
    { file: 'intro-1080.webm', w: 1920, h: 1080, kind: 'webm', rate: 5_000_000 },
    { file: 'intro-720.webm', w: 1280, h: 720, kind: 'webm', rate: 2_600_000 },
    { file: 'intro-720.mp4', w: 1280, h: 720, kind: 'mp4', rate: 3_600_000 },
  ],
  menu: [
    // the menu film fills the screen for a long time: lower rates showed blocks on buildings passing by
    { file: 'menu-1080.webm', w: 1920, h: 1080, kind: 'webm', rate: 4_200_000 },
    { file: 'menu-720.webm', w: 1280, h: 720, kind: 'webm', rate: 2_000_000 },
    { file: 'menu-720.mp4', w: 1280, h: 720, kind: 'mp4', rate: 2_800_000 },
  ],
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ease = (u: number) => {
  const k = Math.max(0, Math.min(1, u));
  return k * k * (3 - 2 * k);
};

/** low-discrepancy sub-pixel offsets (-0.5..0.5) */
function halton(i: number, base: number) {
  let f = 1;
  let r = 0;
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r - 0.5;
}

// ------------------------------------------------------------------------------------- accumulation

/** adds pictures in linear light (float), then writes their average with the grade of the film */
class Accum {
  readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly src: WebGLTexture;
  /** two float targets: the sum is read from one while the next sum is written into the other */
  private readonly tex: [WebGLTexture, WebGLTexture];
  private readonly fbs: [WebGLFramebuffer, WebGLFramebuffer];
  private readonly add: WebGLProgram;
  private readonly out: WebGLProgram;
  /** the target that holds the sum, -1: nothing yet */
  private cur = -1;
  private seed = 0;

  constructor(w: number, h: number) {
    this.canvas.width = w;
    this.canvas.height = h;
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('no WebGL2');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float render targets');
    this.gl = gl;
    const texture = () => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    this.src = texture();
    const target = (): [WebGLTexture, WebGLFramebuffer] => {
      const t = texture();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('float target not complete');
      return [t, fb];
    };
    const a = target();
    const b = target();
    this.tex = [a[0], b[0]];
    this.fbs = [a[1], b[1]];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const vs = `#version 300 es
      out vec2 uv;
      void main() {
        vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
        uv = p;
        gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
      }`;
    this.add = this.program(
      vs,
      `#version 300 es
      precision highp float;
      in vec2 uv;
      uniform sampler2D src;
      uniform sampler2D sum;
      uniform float first;
      out vec4 o;
      vec3 lin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
      void main() {
        vec4 s = first > 0.5 ? vec4(0.0) : texture(sum, uv);
        o = s + vec4(lin(texture(src, uv).rgb), 1.0);
      }`,
    );
    this.out = this.program(
      vs,
      `#version 300 es
      precision highp float;
      in vec2 uv;
      uniform sampler2D sum;
      uniform float fade;
      uniform float flash;
      uniform float seed;
      uniform vec2 size;
      out vec4 o;
      vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      void main() {
        vec4 a = texture(sum, uv);
        vec3 c = a.rgb / max(a.a, 1.0);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        // the grade: cool shadows, warm lights, a little more bite in the middle
        c *= mix(vec3(0.95, 1.0, 1.07), vec3(1.0), smoothstep(0.0, 0.18, l));
        c *= mix(vec3(1.0), vec3(1.05, 1.0, 0.93), smoothstep(0.3, 1.2, l));
        vec3 k = clamp(c, 0.0, 1.0);
        c = mix(c, k * k * (3.0 - 2.0 * k), 0.12 * (1.0 - smoothstep(0.6, 1.0, l)));
        // the lens darkens towards the corners
        vec2 q = (uv - 0.5) * vec2(size.x / size.y, 1.0);
        c *= 1.0 - 0.3 * smoothstep(0.45, 1.15, length(q));
        c = mix(c, vec3(1.0), flash);
        c *= fade;
        vec3 s = srgb(clamp(c, 0.0, 1.0));
        // dither against bands in the dark sky
        s += (hash(gl_FragCoord.xy + seed) + hash(gl_FragCoord.yx + seed * 1.37) - 1.0) / 255.0;
        o = vec4(s, 1.0);
      }`,
    );
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindVertexArray(gl.createVertexArray());
  }

  private program(vs: string, fs: string) {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'program');
    return p;
  }

  begin() {
    this.cur = -1;
  }

  /** adds the picture now on `img` */
  push(img: HTMLCanvasElement) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.src);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    const first = this.cur < 0;
    // the first sum goes into target 0 (target 1 is bound, but not read); then they take turns
    const read = first ? 1 : this.cur;
    const write = first ? 0 : 1 - this.cur;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbs[write]);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.add);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[read]);
    gl.uniform1i(gl.getUniformLocation(this.add, 'src'), 0);
    gl.uniform1i(gl.getUniformLocation(this.add, 'sum'), 1);
    gl.uniform1f(gl.getUniformLocation(this.add, 'first'), first ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.cur = write;
  }

  /** the average onto the canvas: `fade` 0 is black, `flash` 1 is white */
  resolve(fade: number, flash: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    if (fade <= 0.001 || this.cur < 0) {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    gl.useProgram(this.out);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[this.cur]);
    gl.uniform1i(gl.getUniformLocation(this.out, 'sum'), 1);
    gl.uniform1f(gl.getUniformLocation(this.out, 'fade'), fade);
    gl.uniform1f(gl.getUniformLocation(this.out, 'flash'), flash);
    gl.uniform1f(gl.getUniformLocation(this.out, 'seed'), (this.seed = (this.seed + 17.13) % 1000));
    gl.uniform2f(gl.getUniformLocation(this.out, 'size'), this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

// ------------------------------------------------------------------------------------------- encoding

interface VideoOut {
  file: string;
  kind: 'webm' | 'mp4';
  w: number;
  h: number;
  enc: VideoEncoder;
  chunks: Chunk[];
  desc: Uint8Array | null;
  error: Error | null;
}

const bytes = (b: AllowSharedBufferSource): Uint8Array =>
  b instanceof ArrayBuffer ? new Uint8Array(b.slice(0)) : new Uint8Array((b as ArrayBufferView).buffer.slice((b as ArrayBufferView).byteOffset, (b as ArrayBufferView).byteOffset + (b as ArrayBufferView).byteLength));

async function videoOut(o: (typeof OUTPUTS)['menu'][number]): Promise<VideoOut> {
  const tries: VideoEncoderConfig[] =
    o.kind === 'webm'
      ? [{ codec: 'vp09.00.40.08', width: o.w, height: o.h, bitrate: o.rate, framerate: FPS, bitrateMode: 'variable' as const, latencyMode: 'quality' as const }]
      : ['avc1.640028', 'avc1.4d0028', 'avc1.42e01f'].map((codec) => ({
          codec,
          width: o.w,
          height: o.h,
          bitrate: o.rate,
          framerate: FPS,
          bitrateMode: 'variable' as const,
          latencyMode: 'quality' as const,
          avc: { format: 'avc' as const },
        }));
  let config: VideoEncoderConfig | null = null;
  for (const c of tries) {
    const s = await VideoEncoder.isConfigSupported(c).catch(() => null);
    if (s?.supported) {
      config = c;
      break;
    }
  }
  if (!config) throw new Error(`${o.file}: no encoder`);
  const out: VideoOut = { file: o.file, kind: o.kind, w: o.w, h: o.h, enc: null as unknown as VideoEncoder, chunks: [], desc: null, error: null };
  out.enc = new VideoEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      out.chunks.push({ data, ts: chunk.timestamp, key: chunk.type === 'key' });
      const d = meta?.decoderConfig?.description;
      if (d && !out.desc) out.desc = bytes(d);
    },
    error: (e) => (out.error = e instanceof Error ? e : new Error(String(e))),
  });
  out.enc.configure(config);
  console.log(`[film] ${o.file}: ${config.codec} ${o.w}x${o.h} ${(o.rate / 1e6).toFixed(1)} Mbit/s`);
  return out;
}

interface AudioOut {
  chunks: Chunk[];
  desc: Uint8Array | null;
}

// WebCodecs for sound (Chrome has it): not in TypeScript's DOM library yet
interface SoundEncoderConfig {
  codec: string;
  sampleRate: number;
  numberOfChannels: number;
  bitrate?: number;
  opus?: { complexity?: number };
  aac?: { format: 'aac' | 'adts' };
}
interface EncodedSoundChunk {
  byteLength: number;
  timestamp: number;
  copyTo(dst: Uint8Array): void;
}
declare global {
  class AudioData {
    constructor(init: { format: 'f32-planar'; sampleRate: number; numberOfFrames: number; numberOfChannels: number; timestamp: number; data: BufferSource });
    close(): void;
  }
  class AudioEncoder {
    constructor(init: { output: (chunk: EncodedSoundChunk, meta?: { decoderConfig?: { description?: AllowSharedBufferSource } }) => void; error: (e: unknown) => void });
    static isConfigSupported(c: SoundEncoderConfig): Promise<{ supported?: boolean }>;
    readonly encodeQueueSize: number;
    configure(c: SoundEncoderConfig): void;
    encode(d: AudioData): void;
    flush(): Promise<void>;
    close(): void;
  }
}

async function encodeAudio(buf: AudioBuffer, codec: 'opus' | 'mp4a.40.2'): Promise<AudioOut | null> {
  const config: SoundEncoderConfig = {
    codec,
    sampleRate: buf.sampleRate,
    numberOfChannels: 2,
    bitrate: codec === 'opus' ? 128_000 : 160_000,
    ...(codec === 'opus' ? { opus: { complexity: 10 } } : { aac: { format: 'aac' as const } }),
  };
  const ok = await AudioEncoder.isConfigSupported(config).catch(() => null);
  if (!ok?.supported) {
    console.log(`[film] audio ${codec}: not supported here`);
    return null;
  }
  const out: AudioOut = { chunks: [], desc: null };
  let error: unknown = null;
  const enc = new AudioEncoder({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      out.chunks.push({ data, ts: chunk.timestamp, key: true });
      const d = meta?.decoderConfig?.description;
      if (d && !out.desc) out.desc = bytes(d);
    },
    error: (e) => (error = e),
  });
  enc.configure(config);
  const n = buf.length;
  const step = 4800;
  const l = buf.getChannelData(0);
  const r = buf.getChannelData(1);
  for (let i = 0; i < n; i += step) {
    const k = Math.min(step, n - i);
    const data = new Float32Array(k * 2);
    data.set(l.subarray(i, i + k), 0);
    data.set(r.subarray(i, i + k), k);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: buf.sampleRate, numberOfFrames: k, numberOfChannels: 2, timestamp: Math.round((i / buf.sampleRate) * 1e6), data });
    enc.encode(ad);
    ad.close();
    while (enc.encodeQueueSize > 8) await sleep(1);
  }
  await enc.flush();
  enc.close();
  if (error) throw error;
  return out;
}

async function save(name: string, data: Blob | Uint8Array) {
  const r = await fetch(`/__film/save?name=${encodeURIComponent(name)}`, { method: 'POST', body: data });
  if (!r.ok) throw new Error(`save ${name}: ${r.status}`);
}

// ----------------------------------------------------------------------------------------- the race

/* eslint-disable @typescript-eslint/no-explicit-any */
type Racer = Car & { params: { maxSpeed: number }; model: CarModel; tag: any; seated: boolean; driver: any; detail: number; invulnT: number; vx: number; vz: number };

function placeD(tr: Track, p: Place) {
  if (p.at === 'jump') return tr.gap!.rampStart - p.m;
  if (p.at === 'tunnel') return tr.tunnels[0].d0 - p.m;
  return tr.bridge!.d0 - p.m;
}

class Take {
  readonly g: Game;
  private readonly G: any;
  readonly tr: Track;
  readonly A: Racer;
  readonly B: Racer;
  readonly cam: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly director: Director;
  private clock: number;
  private readonly render: () => void;
  /** film time handed to the camera (shot time) */
  filmNow = 0;
  shooting = false;

  constructor(stage: HTMLElement, m: Moment) {
    const map = getMap(m.map);
    const cfg: RaceConfig = {
      mapId: m.map,
      theme: map.theme,
      season: m.season,
      mode: { kind: 'race', laps: 99 },
      carId: m.cars[0],
      difficulty: 'hard',
      opponents: 1,
      items: false,
      driver: DEFAULT_LOOK,
      rival: { carId: m.cars[1], name: 'B', look: { ...DEFAULT_LOOK, suit: '#1d4ed8', suitAccent: '#f8fafc', helmet: '#0f172a' } },
      intro: false,
      quality: 'high',
    };
    const g = new Game(stage, null, cfg, { onHud: () => undefined, onFinish: () => undefined, onPauseRequest: () => undefined }, null, false);
    const G = g as any;
    this.g = g;
    this.G = G;
    g.autopilot = true;
    // the best picture, always: no governor, every car with all its parts
    G.gov.enabled = false;
    G.gov.level.samples = Math.min(4, G.gov.best ?? 4);
    G.gov.level.scale = 1;
    G.applyLevel();
    G.carDetail = () => {
      for (const r of G.racers) {
        r.detail = 0;
        setDetail(r.model, 0);
        if (r.seated) r.driver.root.visible = true;
      }
    };
    // no speed streaks of the player's view, no slips, no short cuts: the film keeps to the road
    G.post.setRush(0);
    G.post.setRush = () => undefined;
    G.diff = { ...G.diff, shortcut: 0, slips: 0, wobble: 0 };
    // no barricades on the road (their wreckage would fly through the shots) and nothing on the lens
    for (const b of G.track.barriers) b.brokenT = 1e9;
    for (const m of G.scenery.barriers) m.visible = false;
    G.post.setSeason('summer');
    G.countdown = 1.001;
    for (const r of G.racers) {
      if (r.tag) {
        r.tag.sprite.parent?.remove(r.tag.sprite);
        r.tag.dispose();
        r.tag = null;
      }
    }
    this.tr = G.track;
    this.A = G.player;
    this.B = G.racers.find((r: Racer) => r !== G.player);
    this.cam = G.camera;
    this.canvas = G.renderer.domElement;
    this.clock = G.last;
    const real = G.post.render.bind(G.post);
    this.render = real;
    const land = G.scenery?.land;
    const ground: Ground | null = land ? { height: (x, z) => land.height(x, z), waterY: land.waterY } : null;
    this.director = new Director(this.tr, ground);
    g.cine = (cam) => {
      if (this.shooting) this.director.place(cam, this.filmNow);
      else this.parkCamera(cam);
    };

    const d0 = typeof m.at === 'number' ? m.at : placeD(this.tr, m.at);
    this.put(this.A, d0, m.lanes[0]);
    this.put(this.B, d0 - m.gap, m.lanes[1]);
  }

  private put(r: Racer, d: number, lat: number) {
    this.G.respawnAt(r, d, lat);
    const v = r.params.maxSpeed * 0.82;
    r.speed = v;
    r.vx = Math.sin(r.heading) * v;
    r.vz = Math.cos(r.heading) * v;
    r.invulnT = 0;
  }

  /** while nothing is filmed the camera waits behind the first car (the world around it stays awake) */
  private parkCamera(cam: THREE.PerspectiveCamera) {
    const a = this.A;
    cam.position.set(a.x - Math.sin(a.heading) * 12, a.y + 4, a.z - Math.cos(a.heading) * 12);
    cam.lookAt(a.x, a.y + 1, a.z);
  }

  /** the race goes on for `dt` seconds; `draw`: the game draws its picture */
  tick(dt: number, draw: boolean) {
    const G = this.G;
    G.post.render = draw ? this.render : () => undefined;
    this.clock += Math.max(1e-4, dt) * 1000;
    G.frame(this.clock);
  }

  /** race seconds that are not filmed */
  run(s: number) {
    const was = this.shooting;
    this.shooting = false;
    for (let t = 0; t < s - 1e-6; t += 1 / 60) this.tick(Math.min(1 / 60, s - t), false);
    this.shooting = was;
  }

  /** the race goes on unseen until the first car is at track distance `d` */
  runUntil(d: number) {
    const tr = this.tr;
    for (let i = 0; i < 60 * 30; i++) {
      const left = tr.ahead(this.A.lastD, d);
      if (left > tr.length / 2 || left < 0.3) return;
      this.tick(Math.min(1 / 60, left / Math.max(10, this.A.speed)), false);
    }
    throw new Error('the car never got there');
  }

  /** where a car is in the picture, for the sound */
  sample(r: Racer) {
    const p = this.cam.position.clone().set(r.x, r.y + 0.6, r.z);
    const dist = p.distanceTo(this.cam.position);
    p.project(this.cam);
    return { dist, x: p.z < 1 ? Math.max(-1.5, Math.min(1.5, p.x)) : 0, speed: Math.abs(r.speed) / r.params.maxSpeed, air: r.airborne };
  }

  dispose() {
    this.g.dispose();
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ------------------------------------------------------------------------------------------- a film

interface Summary {
  files: { name: string; size: number }[];
  seconds: number;
  frames: number;
}

function filmLength(e: Edit) {
  let t = e.lead;
  for (const m of e.moments) t += m.shots.reduce((s, x) => s + x.len, 0) + (m.hold ?? 0);
  return t;
}

async function shoot(name: string, opts: { preview?: boolean; sub?: number; moments?: number[] } = {}): Promise<Summary> {
  const edit = EDITS[name];
  if (!edit) throw new Error(`no film ${name}`);
  const started = performance.now();
  const preview = !!opts.preview;
  const SUB = opts.sub ?? (preview ? 4 : 8);
  const E = SHUTTER / FPS;
  const total = filmLength(edit);
  const N = Math.round(total * FPS);
  const stage = document.getElementById('stage')!;
  const accum = new Accum(W, H);
  const small = document.createElement('canvas');
  small.width = 1280;
  small.height = 720;
  const sctx = small.getContext('2d')!;
  sctx.imageSmoothingQuality = 'high';
  const outs = preview ? [] : await Promise.all(OUTPUTS[name].map(videoOut));
  const tele: FrameSample[] = [];
  const files: Summary['files'] = [];
  let n = 0;

  const writeFrame = async (key: boolean) => {
    const ts = Math.round((n * 1e6) / FPS);
    const duration = Math.round(1e6 / FPS);
    const needSmall = outs.some((o) => o.w !== W);
    if (needSmall) sctx.drawImage(accum.canvas, 0, 0, 1280, 720);
    for (const o of outs) {
      if (o.error) throw o.error;
      while (o.enc.encodeQueueSize > 3) await sleep(2);
      const f = new VideoFrame(o.w === W ? accum.canvas : small, { timestamp: ts, duration });
      o.enc.encode(f, { keyFrame: key || n % (FPS * KEY_EVERY) === 0 });
      f.close();
    }
    if (n % FPS === 0) console.log(`[film] ${name}: ${(n / FPS).toFixed(0)} s of ${total.toFixed(1)} (${((performance.now() - started) / 1000).toFixed(0)} s)`);
    n++;
  };
  const black = async (until: number) => {
    while (n < N && n / FPS < until - 1e-6) {
      tele.push({ t: n / FPS, pace: 1, shot: null, cut: false, fade: 0, cars: null, engines: null });
      if (!preview) {
        accum.begin();
        accum.resolve(0, 0);
        await writeFrame(false);
      } else n++;
    }
  };

  let t = edit.lead;
  await black(t);
  for (let mi = 0; mi < edit.moments.length; mi++) {
    const m = edit.moments[mi];
    const mStart = t;
    const mEnd = t + m.shots.reduce((s, x) => s + x.len, 0);
    const skipMoment = opts.moments && !opts.moments.includes(mi);
    if (skipMoment) {
      // a preview of other moments: this one is left out
      t = mEnd + (m.hold ?? 0);
      while (n < N && n / FPS < t - 1e-6) n++;
      continue;
    }
    const take = new Take(stage, m);
    const engines: [string, string] = [getCar(m.cars[0]).engine, getCar(m.cars[1]).engine];
    // a preview puts three pictures of every shot of the moment on one sheet
    const sheet = preview ? document.createElement('canvas') : null;
    if (sheet) {
      sheet.width = 1920;
      sheet.height = 360 * m.shots.length;
    }
    try {
      take.run(m.warm);
      for (let si = 0; si < m.shots.length; si++) {
        const shot: Shot = m.shots[si];
        const sStart = t;
        const sEnd = t + shot.len;
        if (shot.until) take.runUntil(placeD(take.tr, shot.until));
        if (shot.skip) take.run(shot.skip);
        take.director.start(shot, take.A, take.B);
        take.shooting = true;
        let cur = Number.NaN;
        let pace = shot.pace ?? 1;
        let cutFrame = true;
        let stillDone = false;
        const previewAt = [0.04, 0.5, 0.94].map((u) => Math.floor((sStart + u * shot.len) * FPS + 1e-6));
        while (n < N && n / FPS < sEnd - 1e-6) {
          const t0 = n / FPS;
          const tc = t0 + E / 2;
          const want = !preview || previewAt.includes(n);
          if (Number.isNaN(cur)) cur = t0 - sStart + (0.5 * E) / SUB - 1 / 480;
          accum.begin();
          for (let k = 0; k < SUB; k++) {
            const ts = t0 - sStart + ((k + 0.5) * E) / SUB;
            const df = Math.max(1e-4, ts - cur);
            cur = ts;
            const target = shot.slowAir && (take.A.airborne || take.B.airborne) ? shot.slowAir : (shot.pace ?? 1);
            pace += (target - pace) * (1 - Math.exp(-df * 9));
            if (!want && k > 0) {
              // a frame the preview does not need: the race goes on without pictures
              take.tick(df * pace, false);
              continue;
            }
            take.filmNow = ts;
            take.cam.setViewOffset(W, H, halton(k + 1 + (n % 7) * SUB, 2), halton(k + 1 + (n % 7) * SUB, 3), W, H);
            take.tick(df * pace, want);
            if (want) accum.push(take.canvas);
          }
          const fade = Math.min(m.fadeIn > 0 ? ease((tc - mStart) / m.fadeIn) : 1, m.fadeOut > 0 ? ease((mEnd - tc) / m.fadeOut) : 1);
          const fl = shot.flash ? Math.max(0, 1 - (tc - sStart) / shot.flash) ** 2 : 0;
          if (want) accum.resolve(fade, fl);
          tele.push({ t: t0, pace, shot: shot.kind, cut: cutFrame, fade, cars: [take.sample(take.A), take.sample(take.B)], engines });
          if (!stillDone && shot.still !== undefined && (t0 - sStart) / shot.len >= shot.still && !preview) {
            stillDone = true;
            sctx.drawImage(accum.canvas, 0, 0, 1280, 720);
            const jpg = await new Promise<Blob>((r) => small.toBlob((b) => r(b!), 'image/jpeg', 0.86));
            await save(`${edit.name}.jpg`, jpg);
            files.push({ name: `${edit.name}.jpg`, size: jpg.size });
          }
          if (preview) {
            if (want && sheet) sheet.getContext('2d')!.drawImage(accum.canvas, previewAt.indexOf(n) * 640, si * 360, 640, 360);
            n++;
          } else await writeFrame(cutFrame);
          cutFrame = false;
        }
        take.shooting = false;
        take.cam.clearViewOffset();
        t = sEnd;
      }
      if (sheet) {
        const jpg = await new Promise<Blob>((r) => sheet.toBlob((b) => r(b!), 'image/jpeg', 0.85));
        await save(`preview-${edit.name}-${mi}.jpg`, jpg);
      }
    } finally {
      take.dispose();
    }
    t = mEnd + (m.hold ?? 0);
    await black(t);
  }
  await black(total + 1);

  if (!preview) {
    let audio: { opus: AudioOut | null; aac: AudioOut | null } = { opus: null, aac: null };
    if (edit.sound) {
      const buf = await renderSound(tele, N / FPS);
      audio = { opus: await encodeAudio(buf, 'opus'), aac: await encodeAudio(buf, 'mp4a.40.2') };
      console.log(`[film] sound: opus ${audio.opus?.chunks.length ?? 0} packets, aac ${audio.aac?.chunks.length ?? 0}`);
    }
    for (const o of outs) {
      await o.enc.flush();
      o.enc.close();
      if (o.error) throw o.error;
      const ms = (N / FPS) * 1000;
      const data =
        o.kind === 'webm'
          ? muxWebm({ chunks: o.chunks, width: o.w, height: o.h, fps: FPS }, audio.opus, ms)
          : muxMp4({ chunks: o.chunks, width: o.w, height: o.h, fps: FPS, avcC: o.desc }, audio.aac, ms);
      await save(o.file, data);
      files.push({ name: o.file, size: data.byteLength });
    }
  }
  return { files, seconds: Math.round((performance.now() - started) / 1000), frames: N };
}

declare global {
  interface Window {
    filmReady: boolean;
    film: typeof shoot;
  }
}

window.film = shoot;
window.filmReady = true;
