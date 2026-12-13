/**
 * A small WebM (Matroska) writer for the films: one VP9 picture track and an optional Opus sound
 * track, with a cluster at every key frame and the cues in front of the clusters, so a player can jump
 * (and loop) without reading the whole file first.
 */

export interface Chunk {
  data: Uint8Array;
  /** microseconds */
  ts: number;
  key: boolean;
}

export interface SoundTrack {
  chunks: Chunk[];
  /** the OpusHead the encoder gave, if any */
  desc: Uint8Array | null;
}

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

/** an element ID as it is written (the IDs below already carry their length marker) */
function idBytes(id: number): number[] {
  const out: number[] = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) out.unshift(v % 256);
  return out;
}

/** a data size; `len` fixes the number of bytes (8 for the big elements) */
function sizeBytes(n: number, len?: number): number[] {
  let l = len ?? 1;
  if (!len) while (n >= 2 ** (7 * l) - 1) l++;
  const out = new Array<number>(l).fill(0);
  let v = n;
  for (let i = l - 1; i >= 0; i--) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  out[0] |= 1 << (8 - l);
  return out;
}

function el(id: number, body: Bytes[] | Bytes, bigSize = false): Uint8Array {
  const data = Array.isArray(body) && body.length && typeof body[0] !== 'number' ? concat(body as Bytes[]) : (body as Bytes);
  return concat([idBytes(id), sizeBytes(data.length, bigSize ? 8 : undefined), data]);
}

function uintBytes(v: number, len?: number): number[] {
  const out: number[] = [];
  let x = v;
  do {
    out.unshift(x % 256);
    x = Math.floor(x / 256);
  } while (x > 0);
  if (len) while (out.length < len) out.unshift(0);
  return out;
}

const uint = (id: number, v: number, len?: number) => el(id, uintBytes(v, len));
const str = (id: number, s: string) => el(id, [...new TextEncoder().encode(s)]);
function float(id: number, v: number) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v);
  return el(id, b);
}

const ID = {
  EBML: 0x1a45dfa3,
  EBMLVersion: 0x4286,
  EBMLReadVersion: 0x42f7,
  EBMLMaxIDLength: 0x42f2,
  EBMLMaxSizeLength: 0x42f3,
  DocType: 0x4282,
  DocTypeVersion: 0x4287,
  DocTypeReadVersion: 0x4285,
  Segment: 0x18538067,
  SeekHead: 0x114d9b74,
  Seek: 0x4dbb,
  SeekID: 0x53ab,
  SeekPosition: 0x53ac,
  Info: 0x1549a966,
  TimecodeScale: 0x2ad7b1,
  Duration: 0x4489,
  MuxingApp: 0x4d80,
  WritingApp: 0x5741,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackUID: 0x73c5,
  TrackType: 0x83,
  FlagLacing: 0x9c,
  CodecID: 0x86,
  CodecPrivate: 0x63a2,
  CodecDelay: 0x56aa,
  SeekPreRoll: 0x56bb,
  DefaultDuration: 0x23e383,
  Video: 0xe0,
  PixelWidth: 0xb0,
  PixelHeight: 0xba,
  Audio: 0xe1,
  SamplingFrequency: 0xb5,
  Channels: 0x9f,
  Cues: 0x1c53bb6b,
  CuePoint: 0xbb,
  CueTime: 0xb3,
  CueTrackPositions: 0xb7,
  CueTrack: 0xf7,
  CueClusterPosition: 0xf1,
  Cluster: 0x1f43b675,
  Timecode: 0xe7,
  SimpleBlock: 0xa3,
};

/** the Opus head of a stereo stream at 48 kHz */
function opusHead(preSkip: number) {
  const b = new Uint8Array(19);
  b.set(new TextEncoder().encode('OpusHead'), 0);
  const v = new DataView(b.buffer);
  b[8] = 1;
  b[9] = 2;
  v.setUint16(10, preSkip, true);
  v.setUint32(12, 48000, true);
  v.setInt16(16, 0, true);
  b[18] = 0;
  return b;
}

function block(track: number, rel: number, key: boolean, data: Uint8Array) {
  const head = [0x80 | track, (rel >> 8) & 0xff, rel & 0xff, key ? 0x80 : 0];
  return el(ID.SimpleBlock, [head, data]);
}

export function muxWebm(video: { chunks: Chunk[]; width: number; height: number; fps: number }, sound: SoundTrack | null, durationMs: number): Uint8Array {
  const v = [...video.chunks].sort((a, b) => a.ts - b.ts);
  if (!v.length || !v[0].key) throw new Error('webm: the film must start with a key frame');
  const a = sound ? [...sound.chunks].sort((x, y) => x.ts - y.ts) : [];
  const ms = (us: number) => Math.round(us / 1000);

  // ---- clusters: one per key frame
  const starts: number[] = [];
  v.forEach((c, i) => {
    if (c.key) starts.push(i);
  });
  const clusters: { time: number; bytes: Uint8Array }[] = [];
  let ai = 0;
  for (let s = 0; s < starts.length; s++) {
    const from = starts[s];
    const to = s + 1 < starts.length ? starts[s + 1] : v.length;
    const time = ms(v[from].ts);
    const next = to < v.length ? ms(v[to].ts) : Infinity;
    const items: { t: number; order: number; bytes: Uint8Array }[] = [];
    for (let i = from; i < to; i++) items.push({ t: ms(v[i].ts), order: 0, bytes: block(1, ms(v[i].ts) - time, v[i].key, v[i].data) });
    while (ai < a.length && (ms(a[ai].ts) < next || s === starts.length - 1)) {
      const t = Math.max(time, ms(a[ai].ts));
      items.push({ t, order: 1, bytes: block(2, t - time, true, a[ai].data) });
      ai++;
    }
    items.sort((x, y) => x.t - y.t || x.order - y.order);
    for (const it of items) if (it.t - time > 32767) throw new Error('webm: a cluster is too long');
    clusters.push({ time, bytes: el(ID.Cluster, [uint(ID.Timecode, time), ...items.map((x) => x.bytes)], true) });
  }

  // ---- head
  const info = el(ID.Info, [uint(ID.TimecodeScale, 1_000_000), float(ID.Duration, durationMs), str(ID.MuxingApp, 'rmr-film'), str(ID.WritingApp, 'rmr-film')]);
  const tracks: Uint8Array[] = [
    el(ID.TrackEntry, [
      uint(ID.TrackNumber, 1),
      uint(ID.TrackUID, 1),
      uint(ID.TrackType, 1),
      uint(ID.FlagLacing, 0),
      str(ID.CodecID, 'V_VP9'),
      uint(ID.DefaultDuration, Math.round(1e9 / video.fps)),
      el(ID.Video, [uint(ID.PixelWidth, video.width), uint(ID.PixelHeight, video.height)]),
    ]),
  ];
  if (sound && a.length) {
    const head = sound.desc && sound.desc.length >= 19 && new TextDecoder().decode(sound.desc.subarray(0, 8)) === 'OpusHead' ? sound.desc : opusHead(312);
    const preSkip = new DataView(head.buffer, head.byteOffset).getUint16(10, true);
    tracks.push(
      el(ID.TrackEntry, [
        uint(ID.TrackNumber, 2),
        uint(ID.TrackUID, 2),
        uint(ID.TrackType, 2),
        uint(ID.FlagLacing, 0),
        str(ID.CodecID, 'A_OPUS'),
        el(ID.CodecPrivate, head),
        uint(ID.CodecDelay, Math.round((preSkip / 48000) * 1e9)),
        uint(ID.SeekPreRoll, 80_000_000),
        el(ID.Audio, [float(ID.SamplingFrequency, 48000), uint(ID.Channels, 2)]),
      ]),
    );
  }
  const trackBytes = el(ID.Tracks, tracks);

  // the cues and the seek head have numbers of a fixed size: their own size does not depend on them
  const cues = (base: number) => {
    let pos = base;
    const points: Uint8Array[] = [];
    for (const c of clusters) {
      points.push(el(ID.CuePoint, [uint(ID.CueTime, c.time, 8), el(ID.CueTrackPositions, [uint(ID.CueTrack, 1), uint(ID.CueClusterPosition, pos, 8)])]));
      pos += c.bytes.length;
    }
    return el(ID.Cues, points);
  };
  const seekHead = (infoAt: number, tracksAt: number, cuesAt: number) =>
    el(ID.SeekHead, [
      el(ID.Seek, [el(ID.SeekID, idBytes(ID.Info)), uint(ID.SeekPosition, infoAt, 8)]),
      el(ID.Seek, [el(ID.SeekID, idBytes(ID.Tracks)), uint(ID.SeekPosition, tracksAt, 8)]),
      el(ID.Seek, [el(ID.SeekID, idBytes(ID.Cues)), uint(ID.SeekPosition, cuesAt, 8)]),
    ]);
  const seekLen = seekHead(0, 0, 0).length;
  const cuesLen = cues(0).length;
  const infoAt = seekLen;
  const tracksAt = infoAt + info.length;
  const cuesAt = tracksAt + trackBytes.length;
  const clustersAt = cuesAt + cuesLen;
  const body = concat([seekHead(infoAt, tracksAt, cuesAt), info, trackBytes, cues(clustersAt), ...clusters.map((c) => c.bytes)]);

  const ebml = el(ID.EBML, [
    uint(ID.EBMLVersion, 1),
    uint(ID.EBMLReadVersion, 1),
    uint(ID.EBMLMaxIDLength, 4),
    uint(ID.EBMLMaxSizeLength, 8),
    str(ID.DocType, 'webm'),
    uint(ID.DocTypeVersion, 4),
    uint(ID.DocTypeReadVersion, 2),
  ]);
  return concat([ebml, idBytes(ID.Segment), sizeBytes(body.length, 8), body]);
}
