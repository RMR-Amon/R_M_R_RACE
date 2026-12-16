import { renderVoice, type LoopGroup, type RenderOptions } from './synth';
import { voiceOf } from './voices';
import type { Delivery, Order } from './worker';

/** the loops of an engine voice, ready for the browser's audio thread */
export interface BankGroup {
  perCycle: number;
  rpm: number[];
  /** channels: one per engine speed with the throttle open, then (if any) the same with it closed */
  buffer: AudioBuffer;
  closed: boolean;
}
export type Bank = BankGroup[];

/** the rate the buffers are labelled with; the real one follows from the engine speed (see player.ts) */
export const LOOP_RATE = 48000;

/** the player's own engine in full, the ones of other cars shorter and without the closed throttle */
export type Detail = 'full' | 'near';

const weak = () => typeof navigator !== 'undefined' && (navigator.hardwareConcurrency ?? 8) <= 4;
const options = (d: Detail): RenderOptions =>
  d === 'full' ? { size: weak() ? 32768 : 65536, density: 5, overrun: true, top: 15500 } : { size: weak() ? 16384 : 32768, density: 4, overrun: false, top: 11000 };

interface Entry {
  bank: Promise<Bank>;
  used: number;
}
const cache = new Map<string, Entry>();
/** voices kept after a race: the next one often has some of the same cars */
const KEEP = 10;
let clock = 0;

function toBuffer(g: LoopGroup): BankGroup {
  const all = [...g.on, ...g.off];
  const buffer = new AudioBuffer({ numberOfChannels: all.length, length: all[0].length, sampleRate: LOOP_RATE });
  all.forEach((d, i) => buffer.copyToChannel(d, i));
  return { perCycle: g.perCycle, rpm: g.rpm, buffer, closed: g.off.length > 0 };
}

// ------------------------------------------------------------------------------------------------ worker
let worker: Worker | null | undefined;
const waiting = new Map<string, { order: Order; groups: LoopGroup[]; done: (g: LoopGroup[]) => void }>();

/** without a worker (a very old or a locked-down browser) the page computes the voice itself */
function alone(key: string) {
  const w = waiting.get(key);
  if (!w) return;
  waiting.delete(key);
  setTimeout(() => w.done(renderVoice(w.order.id, w.order.voice, { ...w.order.options, size: 16384, density: 4 })), 0);
}

function start(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<Delivery>) => {
      const w = waiting.get(e.data.key);
      if (!w) return;
      if (e.data.group) w.groups.push(e.data.group);
      if (e.data.done) {
        waiting.delete(e.data.key);
        w.done(w.groups);
      }
    };
    worker.onerror = () => {
      worker = null;
      for (const key of [...waiting.keys()]) alone(key);
    };
  } catch {
    worker = null;
  }
  return worker;
}

/** the loops of a car's engine; computed once and kept for the next race */
export function loadBank(id: string, detail: Detail): Promise<Bank> {
  const key = `${id}:${detail}`;
  const had = cache.get(key);
  if (had) {
    had.used = ++clock;
    return had.bank;
  }
  const order: Order = { key, id, voice: voiceOf(id), options: options(detail) };
  const bank = new Promise<LoopGroup[]>((done) => {
    waiting.set(key, { order, groups: [], done });
    const w = start();
    if (w) w.postMessage(order);
    else alone(key);
  }).then((g) => g.map(toBuffer));
  cache.set(key, { bank, used: ++clock });
  if (cache.size > KEEP) {
    const old = [...cache].filter(([k]) => k !== key).sort((a, b) => a[1].used - b[1].used)[0];
    cache.delete(old[0]);
  }
  return bank;
}
