/**
 * The WebSocket of a match in a thread of its own.
 *
 * The page draws the game: while a frame is being drawn nothing else runs there, so a message (or the
 * answer to a ping) used to wait up to a whole frame and the ping jumped with the frame rate. Here a
 * small worker holds the socket and notes when each message really arrived; the page gets that moment
 * together with the message. Where workers are not available (or a content security policy forbids
 * starting one from its own text) the socket stays on the page.
 */

export interface Wire {
  /** false until the socket is open and after it closed */
  readonly open: boolean;
  /** bytes that have not left yet */
  readonly waiting: number;
  send(data: string | ArrayBuffer): void;
  /** no handler is called any more */
  close(): void;
}

export interface WireHandlers {
  onOpen(): void;
  /** `at`: when it arrived (performance.now() of the page) */
  onMessage(data: string | ArrayBuffer, at: number): void;
  onClose(): void;
}

/** runs in the worker; plain JavaScript, because it is started from its own text */
const WORKER = `
let ws = null;
const wait = () => postMessage({ k: 'w', n: ws ? ws.bufferedAmount : 0 });
postMessage({ k: 'r' });
onmessage = (e) => {
  const m = e.data;
  if (m.k === 'open') {
    try { ws = new WebSocket(m.url); } catch (err) { postMessage({ k: 'c' }); return; }
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => postMessage({ k: 'o' });
    ws.onmessage = (ev) => {
      const at = performance.timeOrigin + performance.now();
      if (typeof ev.data === 'string') postMessage({ k: 'm', d: ev.data, at });
      else postMessage({ k: 'm', d: ev.data, at }, [ev.data]);
    };
    ws.onclose = () => postMessage({ k: 'c' });
  } else if (m.k === 's') {
    if (!ws || ws.readyState !== 1) return;
    // never queue stale car states behind a stalled socket
    if (typeof m.d !== 'string' && ws.bufferedAmount > 16384) return wait();
    ws.send(m.d);
    if (ws.bufferedAmount > 16384) wait();
  } else if (m.k === 'x') {
    if (ws) { ws.onopen = ws.onmessage = ws.onclose = null; try { ws.close(1000); } catch (err) {} }
    close();
  }
};
`;

let source: string | null = null;
/** this page could not start the worker once: it is not tried again */
let refused = false;

class WorkerWire implements Wire {
  private up = false;
  private queued = 0;
  private done = false;
  /** the worker said it runs */
  private ready = false;
  /** it could not start: the socket is on the page after all */
  private page: PageWire | null = null;

  constructor(
    private readonly worker: Worker,
    url: string,
    h: WireHandlers,
  ) {
    // Depending on the browser a refused worker throws in `new Worker` (see openWire) or reports an
    // error here before it ever said a word.
    worker.onerror = (e) => {
      e.preventDefault();
      if (this.done || this.page) return;
      if (!this.ready) {
        refused = true;
        this.done = true;
        worker.terminate();
        this.page = new PageWire(url, h);
        return;
      }
      this.close();
      h.onClose();
    };
    worker.onmessage = (e: MessageEvent<{ k: string; d: string | ArrayBuffer; at: number; n: number }>) => {
      if (this.done) return;
      const m = e.data;
      if (m.k === 'r') this.ready = true;
      else if (m.k === 'm') {
        // the two threads count from different moments; never later than now
        const now = performance.now();
        h.onMessage(m.d, Math.min(now, m.at - performance.timeOrigin));
      } else if (m.k === 'o') {
        this.up = true;
        h.onOpen();
      } else if (m.k === 'c') {
        this.up = false;
        this.close();
        h.onClose();
      } else if (m.k === 'w') this.queued = m.n;
    };
    worker.postMessage({ k: 'open', url });
  }

  get open() {
    return this.page ? this.page.open : this.up;
  }

  get waiting() {
    return this.page ? this.page.waiting : this.queued;
  }

  send(data: string | ArrayBuffer) {
    if (this.page) this.page.send(data);
    else if (this.up) this.worker.postMessage({ k: 's', d: data });
  }

  close() {
    if (this.page) return this.page.close();
    if (this.done) return;
    this.done = true;
    this.up = false;
    // (the worker says goodbye to the server and ends itself)
    this.worker.postMessage({ k: 'x' });
  }
}

class PageWire implements Wire {
  private readonly ws: WebSocket;

  constructor(url: string, h: WireHandlers) {
    const ws = (this.ws = new WebSocket(url));
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => h.onOpen();
    ws.onmessage = (ev) => h.onMessage(ev.data, performance.now());
    ws.onclose = () => h.onClose();
  }

  get open() {
    return this.ws.readyState === WebSocket.OPEN;
  }

  get waiting() {
    return this.ws.bufferedAmount;
  }

  send(data: string | ArrayBuffer) {
    if (this.open && (typeof data === 'string' || this.waiting < 16384)) this.ws.send(data);
  }

  close() {
    const ws = this.ws;
    ws.onclose = ws.onmessage = ws.onopen = null;
    try {
      ws.close(1000);
    } catch {
      /* ignore */
    }
  }
}

/** opens a socket; throws when the address itself is not allowed */
export function openWire(url: string, h: WireHandlers): Wire {
  let worker: Worker | null = null;
  if (!refused && typeof Worker !== 'undefined') {
    try {
      source ??= URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
      worker = new Worker(source);
    } catch {
      refused = true;
      worker = null;
    }
  }
  return worker ? new WorkerWire(worker, url, h) : new PageWire(url, h);
}
