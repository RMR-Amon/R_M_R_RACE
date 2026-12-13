/**
 * A small MP4 writer for the films (for browsers without WebM): one H.264 picture track and an optional
 * AAC sound track. The index (moov) comes first, so a browser can start playing before the file is
 * loaded; the samples follow in one-second chunks, picture and sound in turn.
 */
import type { Chunk, SoundTrack } from './webm';

type Bytes = Uint8Array | number[];

function concat(parts: Bytes[]): Uint8Array {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const u8 = (v: number) => [v & 0xff];
const u16 = (v: number) => [(v >> 8) & 0xff, v & 0xff];
const u24 = (v: number) => [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
const u32 = (v: number) => [(v >>> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const zeros = (n: number) => new Array<number>(n).fill(0);

function box(type: string, ...parts: Bytes[]): Uint8Array {
  const body = concat(parts);
  return concat([u32(body.length + 8), ascii(type), body]);
}

const full = (type: string, version: number, flags: number, ...parts: Bytes[]) => box(type, u8(version), u24(flags), ...parts);

/** the unit matrix of the track headers */
const MATRIX = [...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)];

/** an MPEG-4 descriptor: tag, length, body */
function desc(tag: number, ...parts: Bytes[]): Uint8Array {
  const body = concat(parts);
  if (body.length > 127) throw new Error('mp4: descriptor too long');
  return concat([u8(tag), u8(body.length), body]);
}

interface Track {
  id: number;
  scale: number;
  delta: number;
  sizes: number[];
  keys: number[] | null;
  /** first sample of every chunk and their number */
  chunks: { first: number; count: number; offset: number }[];
  entry: Uint8Array;
  handler: 'vide' | 'soun';
  width: number;
  height: number;
}

function stbl(t: Track) {
  const n = t.sizes.length;
  const stsc: number[] = [];
  let entries = 0;
  let last = -1;
  t.chunks.forEach((c, i) => {
    if (c.count === last) return;
    stsc.push(...u32(i + 1), ...u32(c.count), ...u32(1));
    entries++;
    last = c.count;
  });
  return box(
    'stbl',
    full('stsd', 0, 0, u32(1), t.entry),
    full('stts', 0, 0, u32(1), u32(n), u32(t.delta)),
    ...(t.keys ? [full('stss', 0, 0, u32(t.keys.length), t.keys.flatMap((k) => u32(k + 1)))] : []),
    full('stsc', 0, 0, u32(entries), stsc),
    full('stsz', 0, 0, u32(0), u32(n), t.sizes.flatMap(u32)),
    full('stco', 0, 0, u32(t.chunks.length), t.chunks.flatMap((c) => u32(c.offset))),
  );
}

function trak(t: Track, movieMs: number) {
  const dur = t.sizes.length * t.delta;
  const video = t.handler === 'vide';
  return box(
    'trak',
    full('tkhd', 0, 3, u32(0), u32(0), u32(t.id), u32(0), u32(movieMs), zeros(8), u16(0), u16(0), u16(video ? 0 : 0x0100), u16(0), MATRIX, u32(t.width * 65536), u32(t.height * 65536)),
    box(
      'mdia',
      full('mdhd', 0, 0, u32(0), u32(0), u32(t.scale), u32(dur), u16(0x55c4), u16(0)),
      full('hdlr', 0, 0, u32(0), ascii(t.handler), zeros(12), ascii(video ? 'VideoHandler' : 'SoundHandler'), [0]),
      box(
        'minf',
        video ? full('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0)) : full('smhd', 0, 0, u16(0), u16(0)),
        box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
        stbl(t),
      ),
    ),
  );
}

function avc1(width: number, height: number, avcC: Uint8Array) {
  return box(
    'avc1',
    zeros(6),
    u16(1),
    zeros(16),
    u16(width),
    u16(height),
    u32(0x00480000),
    u32(0x00480000),
    u32(0),
    u16(1),
    zeros(32),
    u16(0x0018),
    u16(0xffff),
    box('avcC', avcC),
  );
}

/** the AAC sample entry; `asc` is the AudioSpecificConfig */
function mp4a(asc: Uint8Array, rate: number) {
  const esds = full(
    'esds',
    0,
    0,
    desc(
      0x03,
      u16(0),
      u8(0),
      desc(0x04, u8(0x40), u8(0x15), u24(0), u32(rate), u32(rate), desc(0x05, asc)),
      desc(0x06, u8(0x02)),
    ),
  );
  return box('mp4a', zeros(6), u16(1), zeros(8), u16(2), u16(16), u16(0), u16(0), u32(48000 * 65536), esds);
}

export function muxMp4(
  video: { chunks: Chunk[]; width: number; height: number; fps: number; avcC: Uint8Array | null },
  sound: SoundTrack | null,
  durationMs: number,
): Uint8Array {
  if (!video.avcC) throw new Error('mp4: the encoder gave no avcC');
  const v = video.chunks;
  for (let i = 1; i < v.length; i++) if (v[i].ts <= v[i - 1].ts) throw new Error('mp4: pictures out of order (B-frames?)');
  if (!v[0].key) throw new Error('mp4: the film must start with a key frame');
  const a = sound?.chunks ?? [];
  const withSound = a.length > 0 && !!sound?.desc;

  // one-second chunks, picture first
  type Piece = { track: 0 | 1; from: number; to: number };
  const pieces: Piece[] = [];
  const seconds = Math.ceil(durationMs / 1000) + 1;
  let vi = 0;
  let ai = 0;
  for (let s = 0; s < seconds; s++) {
    const end = (s + 1) * 1e6;
    const v0 = vi;
    while (vi < v.length && v[vi].ts < end) vi++;
    if (vi > v0) pieces.push({ track: 0, from: v0, to: vi });
    if (withSound) {
      const a0 = ai;
      while (ai < a.length && a[ai].ts < end) ai++;
      if (ai > a0) pieces.push({ track: 1, from: a0, to: ai });
    }
  }
  if (vi < v.length) pieces.push({ track: 0, from: vi, to: v.length });
  if (withSound && ai < a.length) pieces.push({ track: 1, from: ai, to: a.length });

  const vt: Track = {
    id: 1,
    scale: video.fps * 1000,
    delta: 1000,
    sizes: v.map((c) => c.data.length),
    keys: v.flatMap((c, i) => (c.key ? [i] : [])),
    chunks: [],
    entry: avc1(video.width, video.height, video.avcC),
    handler: 'vide',
    width: video.width,
    height: video.height,
  };
  const at: Track | null = withSound
    ? { id: 2, scale: 48000, delta: 1024, sizes: a.map((c) => c.data.length), keys: null, chunks: [], entry: mp4a(sound!.desc!, 160_000), handler: 'soun', width: 0, height: 0 }
    : null;

  const ftyp = box('ftyp', ascii('isom'), u32(512), ascii('isom'), ascii('iso2'), ascii('avc1'), ascii('mp41'));
  const moov = (offsets: number[]) => {
    vt.chunks = [];
    if (at) at.chunks = [];
    pieces.forEach((p, i) => (p.track === 0 ? vt : at!).chunks.push({ first: p.from, count: p.to - p.from, offset: offsets[i] ?? 0 }));
    return box(
      'moov',
      full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(Math.round(durationMs)), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(at ? 3 : 2)),
      trak(vt, Math.round(durationMs)),
      ...(at ? [trak(at, Math.round(durationMs))] : []),
    );
  };
  // the index has the same size whatever the offsets are
  const moovLen = moov([]).length;
  const offsets: number[] = [];
  let pos = ftyp.length + moovLen + 8;
  for (const p of pieces) {
    offsets.push(pos);
    const list = p.track === 0 ? v : a;
    for (let i = p.from; i < p.to; i++) pos += list[i].data.length;
  }
  const mdatBody: Uint8Array[] = [];
  for (const p of pieces) {
    const list = p.track === 0 ? v : a;
    for (let i = p.from; i < p.to; i++) mdatBody.push(list[i].data);
  }
  const mdatLen = pos - (ftyp.length + moovLen);
  return concat([ftyp, moov(offsets), u32(mdatLen), ascii('mdat'), ...mdatBody]);
}
