/**
 * Network configuration shared by the browser client and the LAN host server.
 * Changing anything that affects the wire format requires bumping PROTOCOL_VERSION.
 */

/** unique game identifier: discovery packets from other software are ignored */
export const GAME_ID = 'RMR_race';
/**
 * LAN wire protocol. Hosts and players must speak the same protocol and run the same game data
 * (see compat.ts); the version string alone never decides.
 */
export const PROTOCOL_VERSION = 4;
/**
 * online servers and clients must agree on this number. Raise it (and deploy the Worker together with
 * the site) when the messages, the tracks or the cars change; ordinary site updates leave it alone.
 */
export const ONLINE_PROTOCOL = 5;
/** shown in the room list and in version errors */
export const GAME_VERSION = '2.0.0';

/** the desktop app (LAN host for Windows) is published as a GitHub release */
export const RELEASES_REPO = 'RMR-Amon/R_M_R_RACE';
export const DESKTOP_DOWNLOAD_URL = `https://github.com/${RELEASES_REPO}/releases/latest/download/RMR_Race_Setup.exe`;
export const RELEASES_PAGE_URL = `https://github.com/${RELEASES_REPO}/releases/latest`;

/** the public website (a LAN page sends the player there to fetch the cars bought on the site) */
export const SITE_URL = 'https://r-m-r-race.netlify.app/';

export const NET = {
  /** host server: HTTP (game files for phones / other PCs) + WebSocket on the same TCP port */
  HTTP_PORT: 47800,
  /** UDP port for LAN room discovery (broadcast) */
  DISCOVERY_PORT: 47801,

  /** a host announces its rooms this often */
  ANNOUNCE_MS: 1000,
  /** a room that was not heard from for this long is removed from the list (≈3 missed heartbeats) */
  ROOM_TIMEOUT_MS: 3500,
  /** how often the room list is pushed to a browser that watches it */
  ROOM_LIST_PUSH_MS: 1000,

  /** client → host car state rate while the car moves (LAN: plenty of bandwidth, every frame counts) */
  CLIENT_SEND_HZ: 30,
  /** host → clients snapshot rate */
  SNAPSHOT_HZ: 20,
  /** a car that does not change still sends a keyframe this often (keeps the stream alive) */
  KEYFRAME_MS: 1000,
  /** remote cars are drawn this far in the past so there are always two snapshots to blend */
  INTERP_DELAY_MS: 110,
  /** LAN: the delay adapts to the measured jitter, never below this (a quiet Wi-Fi needs ~1 send interval) */
  LAN_INTERP_MIN_MS: 45,
  LAN_INTERP_MAX_MS: 180,
  /** LAN: remote cars are projected forward by up to this much of the one-way latency */
  LAN_PREDICT_MS: 70,
  /** LAN: that projection follows speed changes with this time constant, so a crash or a sudden start never snaps */
  LAN_PREDICT_EASE_MS: 150,
  /** host server: car states are relayed right away, but at most this often per room (coalesced) */
  RELAY_MIN_MS: 8,
  /** when packets stop coming, remote cars are extrapolated for at most this long */
  EXTRAPOLATE_MS: 250,
  /** standings (laps / places / points) are pushed at most this often */
  STANDINGS_MIN_MS: 200,

  /** client ping / clock sync interval (frequent pings also keep Wi-Fi out of power-save) */
  PING_MS: 500,
  /** the shown ping is the best of the last few samples (drops UI / GC stalls of the browser) */
  PING_WINDOW: 6,
  /** a side that has not heard anything for this long treats the connection as dead */
  DEAD_AFTER_MS: 6000,
  /** a dropped player keeps their slot (and car) for this long, so they can reconnect */
  RECONNECT_GRACE_MS: 15000,
  /** one connection attempt (socket open + accepted by the host) may take this long */
  CONNECT_TIMEOUT_MS: 5000,
  /** the first message on a new socket must arrive within this time */
  HELLO_TIMEOUT_MS: 5000,

  /** largest message a client may send to the host */
  MAX_MESSAGE_BYTES: 4096,
  /** per-connection rate limits (messages per second, burst = 2 s worth) */
  RATE_JSON: 24,
  RATE_BINARY: 70,

  MIN_PLAYERS: 2,
  MAX_PLAYERS: 20,
  /** the match does not start while somebody's ping is above this (ms) */
  MAX_START_PING: 300,
  /** every client must build the 3D scene within this time */
  LOAD_TIMEOUT_MS: 25000,
  /** time from "everybody loaded" to the green light (the 3-2-1 countdown) */
  COUNTDOWN_MS: 3600,
  /** after the winner finishes, the others have this long before they are marked DNF */
  FINISH_GRACE_MS: 30000,
  /** checkpoints per lap the server tracks */
  CHECKPOINTS: 8,
} as const;

/** online multiplayer (Cloudflare): values both sides need; the tunable ones live in wrangler.toml */
export const ONLINE = {
  /** a side that has not heard anything for this long treats the connection as dead */
  DEAD_AFTER_MS: 9000,
  /** a dropped player keeps their slot (and car) for this long */
  RECONNECT_GRACE_MS: 30000,
  CONNECT_TIMEOUT_MS: 9000,
  /** liveness ping in a room: answered by the platform without waking (or billing) the room */
  PING_MS: 2500,
  /** the same on the matchmaking socket */
  MENU_PING_MS: 15000,
  /** clock synchronisation inside a room */
  CLOCK_MS: 10000,
  /** car samples one message may carry */
  MAX_BATCH: 4,
  /** remote cars are drawn this far in the past (adapts to the measured network) */
  INTERP_MIN_MS: 120,
  INTERP_MAX_MS: 600,
} as const;

/** raw texts of the platform-answered ping */
export const WS_PING = 'ping';
export const WS_PONG = 'pong';
