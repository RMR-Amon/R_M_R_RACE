/**
 * Shared helpers of the LAN test suites (npm run test:lan, npm run test:scale): scripted players that
 * speak the real protocol over real WebSockets, a driver that moves them along the real track, and
 * the check / report bookkeeping.
 */
import WebSocket from 'ws';
import { trackFor } from '../gameData';
import { GAME_ID, GAME_VERSION, PROTOCOL_VERSION } from '../../src/net/config';
import { gridSpot } from '../../src/game/grid';
import {
  STATE_BYTES,
  decodeSnapshot,
  encodeState,
  newCarState,
  type MatchInfo,
  type Profile,
  type RoomSettings,
  type ServerMsg,
  type StandingInfo,
} from '../../src/net/protocol';

export const results: { name: string; ok: boolean; info: string }[] = [];
export function check(name: string, ok: boolean, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? '  ✔' : '  ✘'} ${name}${info ? ` — ${info}` : ''}`);
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function until(cond: () => boolean, ms: number, step = 20) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await sleep(step);
  }
  return cond();
}

export const LOOK = { skin: '#f1c27d', suit: '#e11d48', suitAccent: '#f8fafc', helmet: '#f8fafc', visor: '#0b1220', hair: '#1c1917', accessories: [] };
export const profile = (name: string, carId = 'f2002'): Profile => ({ name, carId, paint: null, look: LOOK });
export const SETTINGS: RoomSettings = { name: 'Test room', maxPlayers: 8, mode: 'race', mapId: 'city', theme: 'city', laps: 1, minutes: 1, items: true, private: false };

export class Bot {
  msgs: ServerMsg[] = [];
  id = -1;
  token = '';
  roomId = '';
  snaps = 0;
  snapBytes = 0;
  jsonBytes = 0;
  /** bytes this player sent (car states) since the counters were reset */
  sentBytes = 0;
  seenCars = new Set<number>();
  /** updates received per remote car (smoothness: how often each car on screen gets a new state) */
  carUpdates = new Map<number, number>();
  /** longest pause between two snapshots (ms) since the counters were reset */
  maxSnapGap = 0;
  lastSnapAt = 0;
  standings = new Map<number, StandingInfo>();
  n = 0;
  closed = false;
  closeCode = 0;
  private seq = 0;
  private buf = new ArrayBuffer(STATE_BYTES);
  readonly s = newCarState();
  ws!: WebSocket;

  constructor(
    readonly port: number,
    readonly name: string,
    /** source address of the socket (127.0.0.x): the server then sees separate devices, as on a real LAN */
    readonly localAddress?: string,
  ) {}

  /** clears the traffic counters (e.g. at the green light) */
  resetCounters() {
    this.snaps = 0;
    this.snapBytes = 0;
    this.jsonBytes = 0;
    this.sentBytes = 0;
    this.maxSnapGap = 0;
    this.lastSnapAt = 0;
    this.carUpdates.clear();
  }

  open(path = '/play'): Promise<void> {
    return new Promise((resolve, reject) => {
      this.closed = false;
      const ws = new WebSocket(`ws://127.0.0.1:${this.port}${path}`, this.localAddress ? { localAddress: this.localAddress } : undefined);
      this.ws = ws;
      ws.binaryType = 'arraybuffer';
      ws.on('open', () => resolve());
      ws.on('error', reject);
      ws.on('close', (code) => {
        if (this.ws === ws) {
          this.closed = true;
          this.closeCode = code;
        }
      });
      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          const ab = data as ArrayBuffer;
          const now = performance.now();
          if (this.lastSnapAt) this.maxSnapGap = Math.max(this.maxSnapGap, now - this.lastSnapAt);
          this.lastSnapAt = now;
          this.snaps++;
          this.snapBytes += ab.byteLength;
          decodeSnapshot(new DataView(ab), newCarState(), (id) => {
            this.seenCars.add(id);
            this.carUpdates.set(id, (this.carUpdates.get(id) ?? 0) + 1);
          });
          return;
        }
        const text = data.toString();
        this.jsonBytes += text.length;
        const m = JSON.parse(text) as ServerMsg;
        this.msgs.push(m);
        if (m.t === 'welcome') {
          this.id = m.you;
          this.token = m.token;
          this.roomId = m.room.id;
        }
        if (m.t === 'standings') for (const r of m.rows) this.standings.set(r.id, r);
      });
    });
  }

  send(obj: unknown) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }

  cmd(t: string, extra: Record<string, unknown> = {}) {
    this.send({ t, n: ++this.n, ...extra });
  }

  async create(settings: Partial<RoomSettings> = {}, carId = 'f2002') {
    await this.open();
    this.send({ t: 'hello', game: GAME_ID, proto: PROTOCOL_VERSION, ver: GAME_VERSION, join: 'create', settings: { ...SETTINGS, ...settings }, profile: profile(this.name, carId) });
    await this.waitFor((m) => m.t === 'welcome' || m.t === 'error');
    return this;
  }

  async join(roomId: string, code?: string, carId = 'f2002') {
    await this.open();
    this.send({ t: 'hello', game: GAME_ID, proto: PROTOCOL_VERSION, ver: GAME_VERSION, join: 'join', roomId, code, profile: profile(this.name, carId) });
    return this.waitFor((m) => m.t === 'welcome' || m.t === 'error');
  }

  async resume() {
    await this.open();
    this.n = 0;
    this.send({ t: 'hello', game: GAME_ID, proto: PROTOCOL_VERSION, ver: GAME_VERSION, join: 'resume', roomId: this.roomId, token: this.token });
    return this.waitFor((m) => m.t === 'welcome' || m.t === 'error');
  }

  last<T extends ServerMsg['t']>(t: T): Extract<ServerMsg, { t: T }> | undefined {
    for (let i = this.msgs.length - 1; i >= 0; i--) if (this.msgs[i].t === t) return this.msgs[i] as Extract<ServerMsg, { t: T }>;
    return undefined;
  }

  async waitFor(pred: (m: ServerMsg) => boolean, ms = 4000, fromIndex = 0): Promise<ServerMsg | undefined> {
    let found: ServerMsg | undefined;
    await until(() => !!(found = this.msgs.slice(fromIndex).find(pred)), ms);
    return found;
  }

  sendState(t = performance.now()) {
    this.s.t = t;
    this.seq = (this.seq + 1) & 0xffff;
    if (this.ws.readyState !== WebSocket.OPEN) return;
    const bytes = encodeState(this.buf, this.seq, this.s);
    this.sentBytes += bytes.byteLength;
    this.ws.send(bytes);
  }

  kill() {
    this.ws.terminate();
  }

  close() {
    this.ws.close();
  }
}

/** drives bots along the track at constant speeds (like real cars on their lanes) */
export async function drive(
  bots: Bot[],
  match: MatchInfo,
  speeds: number[],
  stop: () => boolean,
  maxMs: number,
  onTick?: (elapsed: number) => void,
  /** states per second each bot sends (browsers on a LAN send NET.CLIENT_SEND_HZ) */
  hz = 20,
) {
  const step = 1000 / hz;
  const track = trackFor(match.mapId);
  const lanes = bots.map((b) => {
    const e = match.roster.find((r) => r.id === b.id)!;
    const spot = gridSpot(track, e.slot, match.roster.length, match.mode === 'battle');
    return { d: spot.d, lat: spot.lat };
  });
  const start = Date.now();
  let last = performance.now();
  // drift-corrected like a browser (plain sleep(50) gives ~16 Hz on Windows)
  let nextAt = performance.now() + step;
  while (!stop() && Date.now() - start < maxMs) {
    await sleep(Math.max(0, nextAt - performance.now()));
    nextAt += step;
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    bots.forEach((b, i) => {
      if (b.closed) return;
      const st = b.standings.get(b.id);
      if (st?.finished) {
        b.sendState(now);
        return;
      }
      lanes[i].d += speeds[i] * dt;
      const p = track.pointAt(lanes[i].d, lanes[i].lat);
      Object.assign(b.s, { x: p.x, z: p.z, y: 0, heading: p.heading, speed: speeds[i], vx: Math.sin(p.heading) * speeds[i], vz: Math.cos(p.heading) * speeds[i], flags: 1 });
      b.sendState(now);
    });
    onTick?.(Date.now() - start);
  }
  return lanes;
}

export async function startMatch(host: Bot, others: Bot[]): Promise<MatchInfo> {
  for (const b of others) b.cmd('ready', { v: true });
  await sleep(2300); // pings get measured by the host (ws ping every 2 s)
  const from = host.msgs.length;
  host.cmd('start');
  const load = (await host.waitFor((m) => m.t === 'load' || m.t === 'error', 5000, from)) as ServerMsg;
  if (load.t !== 'load') throw new Error(`start failed: ${JSON.stringify(load)}`);
  for (const b of [host, ...others]) b.cmd('loaded');
  await Promise.all([host, ...others].map((b) => b.waitFor((m) => m.t === 'go', 5000)));
  return load.match;
}

