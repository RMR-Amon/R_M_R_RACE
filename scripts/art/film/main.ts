/**
 * The film page, opened by scripts/art/film.ts in the test browser on the graphics chip. It races the
 * cars of the edit (edit.ts) with the game itself (take.ts), films them with its cameras (director.ts)
 * and encodes the films with the browser's own encoders (WebCodecs): VP9 in WebM, H.264 in MP4, the
 * intro with its sound (sound.ts).
 *
 * The page drives the game picture by picture. Every frame of the film is the average of many pictures,
 * spread over the time the shutter is open, over the pixel and over the opening of the lens: real motion
 * blur, smooth edges and depth of field, which a game cannot afford while it is played. The shutter of
 * the 60 frames per second never closes; the smaller files take every second frame of them, which gives
 * 30 frames per second with the 180° shutter of a film camera.
 */
import { EDITS, type Edit, type Shot } from './edit';
import { loadDrivers } from '../../../src/game/driver';
import { Accum } from './accum';
import { Take, halton } from './take';
import { muxWebm, type Chunk } from './webm';
import { muxMp4 } from './mp4';
import { renderSound, type FrameSample } from './sound';

// the game must not run by itself: every picture is asked for
window.requestAnimationFrame = (() => 0) as typeof window.requestAnimationFrame;
window.cancelAnimationFrame = () => undefined;

const W = 1920;
const H = 1080;
const FPS = 60;
/** pictures per frame (scenes with many small lights take more, see Shot.fine) */
const SUB = 64;
/** a key frame at least this often (seconds), and on every cut */
const KEY_EVERY = 4;

interface Output {
  file: string;
  w: number;
  h: number;
  kind: 'webm' | 'mp4';
  /** every how many frames of the film */
  every: number;
  /** bits per second */
  rate: number;
}

/** the files of a film: size and target bit rate */
const OUTPUTS: Record<string, Output[]> = {
  intro: [
    { file: 'intro-1080.webm', w: 1920, h: 1080, kind: 'webm', every: 1, rate: 7_000_000 },
    { file: 'intro-720.webm', w: 1280, h: 720, kind: 'webm', every: 2, rate: 2_800_000 },
    { file: 'intro-720.mp4', w: 1280, h: 720, kind: 'mp4', every: 2, rate: 3_600_000 },
  ],
  menu: [
    { file: 'menu-1080.webm', w: 1920, h: 1080, kind: 'webm', every: 1, rate: 4_800_000 },
    { file: 'menu-720.webm', w: 1280, h: 720, kind: 'webm', every: 2, rate: 2_200_000 },
    { file: 'menu-720.mp4', w: 1280, h: 720, kind: 'mp4', every: 2, rate: 2_800_000 },
  ],
  // the loops behind the cards of the seasons: small, they play four at a time
  ...Object.fromEntries(
    (['winter', 'autumn', 'spring', 'summer'] as const).map((id) => [
      id,
      [
        { file: `season-${id}.webm`, w: 640, h: 360, kind: 'webm', every: 2, rate: 900_000 },
        { file: `season-${id}.mp4`, w: 640, h: 360, kind: 'mp4', every: 2, rate: 1_100_000 },
      ] satisfies Output[],
    ]),
  ),
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ease = (u: number) => {
  const k = Math.max(0, Math.min(1, u));
  return k * k * (3 - 2 * k);
};

/** points of a disc, evenly spread; `turn` gives every frame its own pattern */
function disc(k: number, n: number, turn: number): [number, number] {
  const r = Math.sqrt((k + 0.5) / n);
  const a = (k + turn) * 2.399963 + turn * 1.7;
  return [Math.cos(a) * r, Math.sin(a) * r];
}

// ------------------------------------------------------------------------------------------- encoding

interface VideoOut {
  o: Output;
  enc: VideoEncoder;
  chunks: Chunk[];
  desc: Uint8Array | null;
  error: Error | null;
}

const bytes = (b: AllowSharedBufferSource): Uint8Array =>
  b instanceof ArrayBuffer ? new Uint8Array(b.slice(0)) : new Uint8Array((b as ArrayBufferView).buffer.slice((b as ArrayBufferView).byteOffset, (b as ArrayBufferView).byteOffset + (b as ArrayBufferView).byteLength));

function configs(o: Output): VideoEncoderConfig[] {
  const base = { width: o.w, height: o.h, bitrate: o.rate, framerate: FPS / o.every, bitrateMode: 'variable' as const, latencyMode: 'quality' as const };
  if (o.kind === 'webm') return [{ codec: o.h > 720 ? 'vp09.00.41.08' : 'vp09.00.31.08', ...base }, { codec: 'vp09.00.51.08', ...base }];
  return ['avc1.640028', 'avc1.4d0028', 'avc1.42e01f'].map((codec) => ({ codec, ...base, avc: { format: 'avc' as const } }));
}

async function videoOut(o: Output, list = configs(o)): Promise<VideoOut> {
  let config: VideoEncoderConfig | null = null;
  for (const c of list) {
    const s = await VideoEncoder.isConfigSupported(c).catch(() => null);
    if (s?.supported) {
      config = c;
      break;
    }
  }
  if (!config) throw new Error(`${o.file}: no encoder`);
  const out: VideoOut = { o, enc: null as unknown as VideoEncoder, chunks: [], desc: null, error: null };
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
  console.log(`[film] ${o.file}: ${config.codec} ${o.w}x${o.h} ${FPS / o.every} fps ${(o.rate / 1e6).toFixed(1)} Mbit/s`);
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
    bitrate: codec === 'opus' ? 160_000 : 192_000,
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

/** the sound as a WAV file, to look at it outside */
function wav(buf: AudioBuffer) {
  const n = buf.length;
  const out = new DataView(new ArrayBuffer(44 + n * 4));
  const text = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  out.setUint32(4, 36 + n * 4, true);
  text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 2, true);
  out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * 4, true);
  out.setUint16(32, 4, true);
  out.setUint16(34, 16, true);
  text(36, 'data');
  out.setUint32(40, n * 4, true);
  const ch = [buf.getChannelData(0), buf.getChannelData(1)];
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) out.setInt16(44 + i * 4 + c * 2, Math.max(-1, Math.min(1, ch[c][i])) * 32767, true);
  return new Uint8Array(out.buffer);
}

const picture = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', q));

// ------------------------------------------------------------------------------------------- a film

interface Summary {
  files: { name: string; size: number }[];
  seconds: number;
  frames: number;
}

interface Options {
  /** three pictures of every shot on one sheet, nothing is encoded */
  preview?: boolean;
  /** the preview also keeps every picture in full size */
  full?: boolean;
  /** a trial of the sound alone */
  soundOnly?: boolean;
  sub?: number;
  moments?: number[];
  /** other bit rates than those of OUTPUTS, by file name */
  rates?: Record<string, number>;
}

const lengthOf = (shots: Shot[]) => shots.reduce((s, x) => s + x.len, 0);

function filmLength(e: Edit) {
  return e.moments.reduce((t, m) => t + lengthOf(m.shots) + (m.hold ?? 0), e.lead);
}

async function shoot(name: string, opts: Options = {}): Promise<Summary> {
  const edit = EDITS[name];
  if (!edit) throw new Error(`no film ${name}`);
  const started = performance.now();
  const preview = !!opts.preview;
  const quiet = preview || !!opts.soundOnly;
  const E = 1 / FPS;
  const total = filmLength(edit);
  const N = Math.round(total * FPS);
  const stage = document.getElementById('stage')!;
  const accum = new Accum(W, H);
  // the smaller files are drawn from the big picture, once per size and frame
  const smaller = new Map<string, { c: HTMLCanvasElement; g: CanvasRenderingContext2D; n: number }>();
  const shrink = (w: number, h: number) => {
    let s = smaller.get(`${w}x${h}`);
    if (!s) {
      const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const g = c.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      smaller.set(`${w}x${h}`, (s = { c, g, n: -1 }));
    }
    if (s.n !== n) {
      s.g.drawImage(accum.canvas, 0, 0, w, h);
      s.n = n;
    }
    return s.c;
  };
  const outs = quiet ? [] : await Promise.all(OUTPUTS[name].map((o) => videoOut({ ...o, rate: opts.rates?.[o.file] ?? o.rate })));
  const tele: FrameSample[] = [];
  const files: Summary['files'] = [];
  let n = 0;
  let keyDue = false;

  const writeFrame = async (key: boolean) => {
    const ts = Math.round((n * 1e6) / FPS);
    keyDue ||= key || n % (FPS * KEY_EVERY) === 0;
    for (const out of outs) {
      const { o, enc } = out;
      if (out.error) throw out.error;
      if (n % o.every) continue;
      while (enc.encodeQueueSize > 3) await sleep(2);
      const f = new VideoFrame(o.w === W ? accum.canvas : shrink(o.w, o.h), { timestamp: ts, duration: Math.round((1e6 * o.every) / FPS) });
      enc.encode(f, { keyFrame: keyDue || key });
      f.close();
    }
    // a cut on an odd frame: the files with every second frame get their key frame with the next one
    if (n % 2 === 0) keyDue = false;
    if (n % FPS === 0) console.log(`[film] ${name}: ${(n / FPS).toFixed(0)} s of ${total.toFixed(1)} (${((performance.now() - started) / 1000).toFixed(0)} s)`);
    n++;
  };
  const black = async (until: number) => {
    while (n < N && n / FPS < until - 1e-6) {
      tele.push({ t: n / FPS, pace: 1, shot: null, cut: false, fade: 0, cars: null, moment: -1, pops: [] });
      if (quiet) {
        n++;
        continue;
      }
      accum.begin();
      accum.resolve(0, 0);
      await writeFrame(false);
    }
  };

  await loadDrivers();
  let t = edit.lead;
  await black(t);
  for (let mi = 0; mi < edit.moments.length; mi++) {
    const m = edit.moments[mi];
    const mStart = t;
    const mEnd = t + lengthOf(m.shots);
    if (opts.moments && !opts.moments.includes(mi)) {
      // a preview of other moments: this one is left out
      t = mEnd + (m.hold ?? 0);
      while (n < N && n / FPS < t - 1e-6) n++;
      continue;
    }
    const take = new Take(stage, m, { w: W, h: H });
    // a preview puts three pictures of every shot of the moment on one sheet
    const sheet = preview ? document.createElement('canvas') : null;
    if (sheet) {
      sheet.width = 1920;
      sheet.height = 360 * m.shots.length;
    }
    let drawn = 0;
    let drawMs = 0;
    try {
      take.run(m.warm, true);
      for (let si = 0; si < m.shots.length; si++) {
        const shot = m.shots[si];
        const sub = Math.max(1, Math.round((opts.sub ?? SUB) * (shot.fine ?? 1)));
        const sStart = t;
        const sEnd = t + shot.len;
        if (shot.until !== undefined) take.runUntil(shot.until);
        if (shot.skip) take.run(shot.skip);
        take.start(shot);
        let cur = Number.NaN;
        let pace = shot.pace ?? 1;
        let cutFrame = true;
        let stillDone = false;
        const previewAt = [0.05, 0.5, 0.94].map((u) => Math.floor((sStart + u * shot.len) * FPS + 1e-6));
        while (n < N && n / FPS < sEnd - 1e-6) {
          const t0 = n / FPS;
          const want = !opts.soundOnly && (!preview || previewAt.includes(n));
          if (Number.isNaN(cur)) cur = t0 - sStart + (0.5 * E) / sub - 1 / 480;
          accum.begin();
          const began = performance.now();
          if (want) take.reflect();
          // the points of the lens are visited in another order than the moments of the shutter
          const stride = [7, 5, 11, 13].find((s) => sub % s !== 0) ?? 1;
          const turn = (n * 0.618034) % 1;
          for (let k = 0; k < sub; k++) {
            const ts = t0 - sStart + ((k + 0.5) * E) / sub;
            const df = Math.max(1e-4, ts - cur);
            const flying = take.cars.some((c) => c.airborne);
            const target = shot.slowAir && flying ? shot.slowAir : (shot.pace ?? 1);
            if (!want) {
              // a frame that is not looked at: the race goes on without pictures, in larger steps
              if (k % 6 !== 5 && k !== sub - 1) continue;
            }
            cur = ts;
            pace += (target - pace) * (1 - Math.exp(-df * 9));
            take.shotNow = ts;
            take.filmNow = sStart + ts;
            take.aim(disc((k * stride) % sub, sub, turn), [halton(k + 1 + (n % 7) * sub, 2) - 0.5, halton(k + 1 + (n % 7) * sub, 3) - 0.5]);
            take.tick(df * pace, want);
            if (want) accum.push(take.canvas);
          }
          const tc = t0 + E / 2;
          const fade = Math.min(m.fadeIn > 0 ? ease((tc - mStart) / m.fadeIn) : 1, m.fadeOut > 0 ? ease((mEnd - tc) / m.fadeOut) : 1);
          const fl = shot.flash ? Math.max(0, 1 - (tc - sStart) / shot.flash) ** 2 : 0;
          if (want) {
            accum.resolve(fade, fl, m.light?.gain ?? 1);
            drawn++;
            drawMs += performance.now() - began;
          }
          tele.push({ t: t0, pace, shot: shot.kind, cut: cutFrame, fade, cars: take.sample(), moment: mi, pops: take.popped.splice(0) });
          if (!stillDone && shot.still !== undefined && (t0 - sStart) / shot.len >= shot.still && !quiet) {
            stillDone = true;
            // as large as the largest file of the film
            const big = Math.max(...OUTPUTS[name].map((o) => o.w));
            const jpg = await picture(big < W ? shrink(big, Math.round((big * H) / W)) : accum.canvas, 0.86);
            await save(`${edit.name}.jpg`, jpg);
            files.push({ name: `${edit.name}.jpg`, size: jpg.size });
          }
          if (quiet) {
            if (want && sheet) {
              const i = previewAt.indexOf(n);
              sheet.getContext('2d')!.drawImage(accum.canvas, i * 640, si * 360, 640, 360);
              if (opts.full) await save(`preview-${edit.name}-${mi}-${si}${'abc'[i]}.jpg`, await picture(accum.canvas, 0.93));
            }
            n++;
          } else await writeFrame(cutFrame);
          cutFrame = false;
        }
        take.stop();
        t = sEnd;
      }
      if (sheet) await save(`preview-${edit.name}-${mi}.jpg`, await picture(sheet, 0.88));
    } finally {
      take.dispose();
    }
    if (drawn) console.log(`[film] ${name}, moment ${mi} (${m.map}): ${(drawMs / drawn).toFixed(0)} ms per frame`);
    t = mEnd + (m.hold ?? 0);
    await black(t);
  }
  await black(total + 1);

  if (!preview) {
    let audio: { opus: AudioOut | null; aac: AudioOut | null } = { opus: null, aac: null };
    if (edit.sound) {
      const buf = await renderSound(tele, N / FPS, 1 / FPS);
      if (opts.soundOnly) {
        await save(`preview-${edit.name}.wav`, wav(buf));
        for (const part of ['cars', 'score'] as const) await save(`preview-${edit.name}-${part}.wav`, wav(await renderSound(tele, N / FPS, 1 / FPS, part)));
        return { files, seconds: Math.round((performance.now() - started) / 1000), frames: N };
      }
      audio = { opus: await encodeAudio(buf, 'opus'), aac: await encodeAudio(buf, 'mp4a.40.2') };
      console.log(`[film] sound: opus ${audio.opus?.chunks.length ?? 0} packets, aac ${audio.aac?.chunks.length ?? 0}`);
    }
    for (const out of outs) {
      const { o } = out;
      await out.enc.flush();
      out.enc.close();
      if (out.error) throw out.error;
      const ms = (N / FPS) * 1000;
      const video = { chunks: out.chunks, width: o.w, height: o.h, fps: FPS / o.every };
      const data = o.kind === 'webm' ? muxWebm(video, audio.opus, ms) : muxMp4({ ...video, avcC: out.desc }, audio.aac, ms);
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
