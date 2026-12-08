/**
 * Client connection to a host server: one WebSocket with
 *  - heartbeat: a ping every second, the connection counts as dead after DEAD_AFTER_MS of silence
 *    (switched-off Wi-Fi does not close a TCP socket by itself);
 *  - clock sync: every pong gives a (round trip, server time) sample, the sample with the smallest
 *    round trip wins, so `serverNow()` is accurate to a few milliseconds on a LAN;
 *  - automatic reconnection for RECONNECT_GRACE_MS with a "resume" hello (session token).
 *
 * Online rooms (`online`) use the same logic with other numbers. Liveness and round trip come from a
 * raw "ping" that the platform answers without waking the room; the clock is synchronised with a few
 * JSON pings after connecting and one every CLOCK_MS.
 */
import { NET, ONLINE, WS_PING, WS_PONG } from './config';
import type { ClientMsg, ServerMsg } from './protocol';

export type ConnState = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** why a connection ended for good */
export type CloseReason = 'unreachable' | 'lost' | 'normal';

export interface ConnHandlers {
  onJson(msg: ServerMsg): void;
  onBinary(view: DataView): void;
  onState(state: ConnState): void;
  onClosed(reason: CloseReason): void;
}

const BACKOFF = [250, 600, 1200, 2000, 2500];

export class Connection {
  state: ConnState = 'connecting';
  /** last measured round trip (ms), -1 until known */
  rtt = -1;
  private ws: WebSocket | null = null;
  private offset = 0;
  private samples: { rtt: number; off: number }[] = [];
  /** LAN: recent round trips; the shown ping is the best of them (a frame being drawn when the pong
   *  arrives delays it by up to 30 ms on a phone, which is not network latency) */
  private recent: number[] = [];
  private lastHeard = 0;
  private lastBeat = performance.now();
  private timer = 0;
  private retryTimer = 0;
  /** limits one attempt: a wrong IP / firewalled port otherwise hangs for 20 s and more */
  private attemptTimer = 0;
  private attempt = 0;
  private dropAt = 0;
  /** set once the server accepted us (only then is a dropped socket worth resuming) */
  private established = false;
  private ended = false;
  private rawAt = 0;
  private clockTimer = 0;
  private clockLeft = 0;

  constructor(
    readonly url: string,
    private readonly h: ConnHandlers,
    /** first hello, and the hello used when reconnecting (null = cannot resume) */
    private readonly hello: (resume: boolean) => ClientMsg | null,
    readonly online = false,
  ) {
    this.open();
    this.timer = window.setInterval(this.beat, online ? ONLINE.PING_MS : NET.PING_MS);
  }

  /** the host accepted the session (welcome received) */
  markEstablished() {
    this.established = true;
    this.attempt = 0;
  }

  serverNow() {
    return performance.now() + this.offset;
  }

  send(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  sendBinary(buf: ArrayBuffer) {
    const ws = this.ws;
    // never queue stale car states behind a stalled socket
    if (ws?.readyState === WebSocket.OPEN && ws.bufferedAmount < 16 * 1024) ws.send(buf);
  }

  close() {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.timer);
    clearTimeout(this.retryTimer);
    clearTimeout(this.attemptTimer);
    clearTimeout(this.clockTimer);
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = ws.onmessage = ws.onerror = ws.onopen = null;
      try {
        ws.close(1000);
      } catch {
        /* ignore */
      }
    }
    this.setState('closed');
  }

  private setState(s: ConnState) {
    if (this.state === s) return;
    this.state = s;
    this.h.onState(s);
  }

  private open() {
    const resume = this.established;
    const hello = this.hello(resume);
    if (!hello) {
      this.finish(resume ? 'lost' : 'unreachable');
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.scheduleRetry();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    clearTimeout(this.attemptTimer);
    this.attemptTimer = window.setTimeout(() => this.drop(ws), this.online ? ONLINE.CONNECT_TIMEOUT_MS : NET.CONNECT_TIMEOUT_MS);
    ws.onopen = () => {
      this.lastHeard = performance.now();
      ws.send(JSON.stringify(hello));
      this.ping();
      if (this.online) {
        this.rawPing(ws);
        this.clockLeft = 4;
        this.clock();
      }
    };
    ws.onmessage = (ev) => {
      this.lastHeard = performance.now();
      if (typeof ev.data === 'string') {
        if (ev.data === WS_PONG) {
          if (this.rawAt) this.rtt = Math.round(performance.now() - this.rawAt);
          this.rawAt = 0;
          return;
        }
        let msg: ServerMsg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.t === 'pong') this.onPong(msg.c, msg.s);
        if (msg.t === 'welcome') {
          clearTimeout(this.attemptTimer);
          this.setState('open');
        }
        this.h.onJson(msg);
      } else if (ev.data instanceof ArrayBuffer) {
        this.h.onBinary(new DataView(ev.data));
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      clearTimeout(this.attemptTimer);
      if (this.ended) return;
      this.scheduleRetry();
    };
    ws.onerror = () => {
      /* followed by onclose */
    };
  }

  private scheduleRetry() {
    if (this.ended) return;
    const now = performance.now();
    if (!this.established) {
      // a first connection gets one more quick try, then the player is told
      if (this.attempt >= 1) return this.finish('unreachable');
    } else {
      if (this.state !== 'reconnecting') this.dropAt = now;
      this.setState('reconnecting');
      if (now - this.dropAt > (this.online ? ONLINE.RECONNECT_GRACE_MS : NET.RECONNECT_GRACE_MS)) return this.finish('lost');
    }
    const wait = BACKOFF[Math.min(this.attempt, BACKOFF.length - 1)];
    this.attempt++;
    this.retryTimer = window.setTimeout(() => this.open(), wait);
  }

  private finish(reason: CloseReason) {
    if (this.ended) return;
    this.close();
    this.h.onClosed(reason);
  }

  /** abandons a socket that does not get anywhere and goes through the retry logic */
  private drop(ws: WebSocket) {
    if (this.ws !== ws || this.ended) return;
    ws.onclose = ws.onmessage = ws.onerror = ws.onopen = null;
    try {
      ws.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
    this.scheduleRetry();
  }

  /** server-initiated end (kicked, room closed, fatal error): no reconnection */
  endQuietly() {
    this.close();
  }

  private beat = () => {
    const now = performance.now();
    // this timer itself ran late (page frozen in the background, phone waking up, a long frame):
    // messages that arrived meanwhile are still queued behind it, so that time is not the host's silence
    const late = now - this.lastBeat - (this.online ? ONLINE.PING_MS : NET.PING_MS);
    this.lastBeat = now;
    if (late > 1000) this.lastHeard += late;
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (now - this.lastHeard > (this.online ? ONLINE.DEAD_AFTER_MS : NET.DEAD_AFTER_MS)) {
      // silent socket (Wi-Fi off, host gone): drop it and go through the reconnect logic
      this.drop(ws);
      return;
    }
    if (this.online) this.rawPing(ws);
    else this.ping();
  };

  private rawPing(ws: WebSocket) {
    this.rawAt = performance.now();
    ws.send(WS_PING);
  }

  /** online: a quick series after connecting, then rarely (these messages count against the quota) */
  private clock() {
    clearTimeout(this.clockTimer);
    this.clockTimer = window.setTimeout(() => {
      if (this.ended || this.ws?.readyState !== WebSocket.OPEN) return;
      this.ping();
      this.clock();
    }, this.clockLeft-- > 0 ? 350 : ONLINE.CLOCK_MS);
  }

  private ping() {
    this.send({ t: 'ping', c: performance.now(), rtt: this.rtt });
  }

  private onPong(c: number, s: number) {
    const now = performance.now();
    const rtt = now - c;
    if (!(rtt >= 0) || rtt > 10000) return;
    if (!this.online) {
      this.recent.push(rtt);
      if (this.recent.length > NET.PING_WINDOW) this.recent.shift();
      this.rtt = Math.round(Math.min(...this.recent));
    }
    this.samples.push({ rtt, off: s + rtt / 2 - now });
    if (this.samples.length > 12) this.samples.shift();
    let best = this.samples[0];
    for (const x of this.samples) if (x.rtt < best.rtt) best = x;
    this.offset = best.off;
  }
}
