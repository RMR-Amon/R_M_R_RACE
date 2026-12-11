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
import { openWire, type Wire } from './wire';

export type ConnState = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** why a connection ended for good */
export type CloseReason = 'unreachable' | 'lost' | 'normal';

export interface ConnHandlers {
  onJson(msg: ServerMsg): void;
  /** `at`: when it arrived (performance.now()) */
  onBinary(view: DataView, at: number): void;
  onState(state: ConnState): void;
  onClosed(reason: CloseReason): void;
}

const BACKOFF = [250, 600, 1200, 2000, 2500];

export class Connection {
  state: ConnState = 'connecting';
  /** the steady part of the last round trips (ms), -1 until known */
  rtt = -1;
  private ws: Wire | null = null;
  private offset = 0;
  private samples: { rtt: number; off: number }[] = [];
  /** recent round trips (see steady) */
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

  /** the host's clock now, or at another moment of this page's clock */
  serverNow(at = performance.now()) {
    return at + this.offset;
  }

  send(msg: ClientMsg) {
    if (this.ws?.open) this.ws.send(JSON.stringify(msg));
  }

  sendBinary(buf: ArrayBuffer) {
    const ws = this.ws;
    // never queue stale car states behind a stalled socket
    if (ws?.open) ws.send(buf);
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
    ws?.close();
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
    let ws: Wire;
    try {
      ws = openWire(this.url, {
        onOpen: () => {
          this.lastHeard = performance.now();
          ws.send(JSON.stringify(hello));
          this.ping();
          if (this.online) {
            this.recent.length = 0;
            this.rawPing(ws);
            this.clockLeft = 4;
            this.clock();
          }
        },
        onMessage: (data, at) => this.onMessage(data, at),
        onClose: () => {
          if (this.ws !== ws) return;
          this.ws = null;
          clearTimeout(this.attemptTimer);
          if (!this.ended) this.scheduleRetry();
        },
      });
    } catch {
      this.scheduleRetry();
      return;
    }
    this.ws = ws;
    clearTimeout(this.attemptTimer);
    this.attemptTimer = window.setTimeout(() => this.drop(ws), this.online ? ONLINE.CONNECT_TIMEOUT_MS : NET.CONNECT_TIMEOUT_MS);
  }

  private onMessage(data: string | ArrayBuffer, at: number) {
    if (this.ended) return;
    this.lastHeard = performance.now();
    if (typeof data !== 'string') return this.h.onBinary(new DataView(data), at);
    if (data === WS_PONG) {
      if (this.rawAt) this.steady(at - this.rawAt);
      this.rawAt = 0;
      return;
    }
    let msg: ServerMsg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg.t === 'pong') this.onPong(msg.c, msg.s, at);
    if (msg.t === 'welcome') {
      clearTimeout(this.attemptTimer);
      this.setState('open');
    }
    this.h.onJson(msg);
  }

  /**
   * The ping shown and reported: on a LAN the best of the last round trips (Wi-Fi now and then holds a
   * packet back), online their median, so that a single late answer does not move it. Changes of a
   * millisecond or two are not followed.
   */
  private steady(rtt: number) {
    if (!(rtt >= 0) || rtt > 10000) return;
    this.recent.push(rtt);
    if (this.recent.length > NET.PING_WINDOW) this.recent.shift();
    const list = [...this.recent].sort((a, b) => a - b);
    const v = Math.round(this.online ? list[(list.length - 1) >> 1] : list[0]);
    if (this.rtt < 0 || Math.abs(v - this.rtt) > Math.max(2, this.rtt * 0.04)) this.rtt = v;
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
  private drop(ws: Wire) {
    if (this.ws !== ws || this.ended) return;
    ws.close();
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
    if (!ws?.open) return;
    if (now - this.lastHeard > (this.online ? ONLINE.DEAD_AFTER_MS : NET.DEAD_AFTER_MS)) {
      // silent socket (Wi-Fi off, host gone): drop it and go through the reconnect logic
      this.drop(ws);
      return;
    }
    if (this.online) this.rawPing(ws);
    else this.ping();
  };

  private rawPing(ws: Wire) {
    this.rawAt = performance.now();
    ws.send(WS_PING);
  }

  /** online: a quick series after connecting, then rarely (these messages count against the quota) */
  private clock() {
    clearTimeout(this.clockTimer);
    this.clockTimer = window.setTimeout(() => {
      if (this.ended || !this.ws?.open) return;
      this.ping();
      this.clock();
    }, this.clockLeft-- > 0 ? 350 : ONLINE.CLOCK_MS);
  }

  private ping() {
    this.send({ t: 'ping', c: performance.now(), rtt: this.rtt });
  }

  private onPong(c: number, s: number, at: number) {
    const rtt = at - c;
    if (!(rtt >= 0) || rtt > 10000) return;
    if (!this.online) this.steady(rtt);
    this.samples.push({ rtt, off: s + rtt / 2 - at });
    if (this.samples.length > 12) this.samples.shift();
    let best = this.samples[0];
    for (const x of this.samples) if (x.rtt < best.rtt) best = x;
    this.offset = best.off;
  }
}
