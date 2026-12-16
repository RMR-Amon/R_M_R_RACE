import { renderVoice, type LoopGroup, type RenderOptions, type Voice } from './synth';

/** computes engine voices beside the game, so that no frame of the race waits for them (see bank.ts) */
export interface Order {
  key: string;
  id: string;
  voice: Voice;
  options: RenderOptions;
}
export interface Delivery {
  key: string;
  /** one range of engine speeds is ready */
  group?: LoopGroup;
  /** that was the last one */
  done?: boolean;
}

const post = (self as unknown as { postMessage(m: Delivery, transfer?: Transferable[]): void }).postMessage.bind(self);

self.onmessage = (e: MessageEvent<Order>) => {
  const { key, id, voice, options } = e.data;
  renderVoice(id, voice, options, (group) => post({ key, group }, [...group.on, ...group.off].map((b) => b.buffer as ArrayBuffer)));
  post({ key, done: true });
};
