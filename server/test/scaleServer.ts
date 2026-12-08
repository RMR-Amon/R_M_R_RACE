/**
 * The host server of `npm run test:scale`, in its own process: its CPU, event-loop delay and memory
 * are then measured without the 20 scripted players that run in the test process, and the test can
 * freeze it (a stall) without freezing the players. Controlled over the fork() IPC channel.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { startServer } from '../index';
import { setLogLevel } from '../log';

export type ScaleCmd =
  | { cmd: 'reset' }
  | { cmd: 'stats' }
  | { cmd: 'room'; id: string }
  | { cmd: 'stall'; ms: number }
  | { cmd: 'close' };

export interface ScaleStats {
  cpuPct: number;
  loopP99: number;
  loopMax: number;
  heapMB: number;
  rooms: number;
  players: number;
}

export interface ScaleRoom {
  exists: boolean;
  status?: string;
  hostId?: number;
  players?: { id: number; name: string; status: string; connected: boolean }[];
  matchCars?: number;
}

setLogLevel((process.env.RMR_LOG as 'info') ?? 'warn');
const gc = (globalThis as { gc?: () => void }).gc;

const srv = await startServer({ port: Number(process.env.SCALE_PORT), udpPort: Number(process.env.SCALE_UDP) });
const loop = monitorEventLoopDelay({ resolution: 5 });
loop.enable();
let cpu0 = process.cpuUsage();
let t0 = performance.now();

process.on('message', async (raw) => {
  const m = raw as ScaleCmd & { rid: number };
  const reply = (data: unknown) => process.send!({ rid: m.rid, data });
  switch (m.cmd) {
    case 'reset':
      cpu0 = process.cpuUsage();
      t0 = performance.now();
      loop.reset();
      return reply(null);
    case 'stats': {
      const cpu = process.cpuUsage(cpu0);
      const secs = (performance.now() - t0) / 1000;
      gc?.();
      const stats: ScaleStats = {
        cpuPct: ((cpu.user + cpu.system) / 1e6 / secs) * 100,
        loopP99: loop.percentile(99) / 1e6,
        loopMax: loop.max / 1e6,
        heapMB: process.memoryUsage().heapUsed / 1048576,
        rooms: srv.manager.rooms.size,
        players: srv.players(),
      };
      return reply(stats);
    }
    case 'room': {
      const r = srv.manager.get(m.id);
      const info: ScaleRoom = r
        ? {
            exists: true,
            status: r.status,
            hostId: r.hostId,
            players: [...r.players.values()].map((p) => ({ id: p.id, name: p.profile.name, status: p.status, connected: !!p.peer })),
            matchCars: r.match?.size,
          }
        : { exists: false };
      return reply(info);
    }
    case 'stall': {
      // a frozen process: no timers, no socket reads
      const end = performance.now() + m.ms;
      while (performance.now() < end) {
        /* busy */
      }
      return reply(null);
    }
    case 'close':
      await srv.close();
      reply(null);
      setTimeout(() => process.exit(0), 50);
      return;
  }
});

// times the server sends (e.g. the green light) are on this process's clock; the test converts them
process.send!({ ready: srv.port, origin: performance.timeOrigin });
