/**
 * R_M_R Race online — Worker entry point.
 *
 *   GET /health              is the service up (and is the free quota left)?
 *   GET, POST /rating…       boards and places, new results                    → Rating (one object)
 *   WS  /matchmaking         Quick Play queue, list of rooms, online counter   → Matchmaker (one object)
 *   WS  /room/<32 hex>       one lobby + race                                  → GameRoom (one object per room)
 *
 * The Worker itself only checks the request and passes it on; it keeps no state.
 */
import { GAME_ID, GAME_VERSION, ONLINE_PROTOCOL } from '../../src/net/config';
import { CONTENT_HASH } from '../../src/net/compat';
import { errorCode, isLimitError, refuseSocket, settings, type Env } from './env';
import { regionOf } from './region';

export { GameRoom } from './gameRoom';
export { Matchmaker } from './matchmaker';
export { Rating } from './rating';

const json = (data: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra } });

/** only the game's own website(s); requests without an Origin are not browsers and are refused */
export function originAllowed(origin: string | null, env: Env): boolean {
  if (!origin) return false;
  return (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(origin);
}

/** a message with 60 results has about 7 KB */
const MAX_RATING_BODY = 20_000;

/** the rating is asked with ordinary requests ("simple" ones: no second request for permission) */
async function rating(req: Request, url: URL, env: Env, cors: Record<string, string>): Promise<Response> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'local';
  const store = env.RATING.get(env.RATING.idFromName('global'));
  const q = url.searchParams;
  let answer: object | 'rateLimit' | null = null;
  try {
    if (req.method === 'POST' && url.pathname === '/rating') {
      const text = Number(req.headers.get('content-length')) > MAX_RATING_BODY ? '' : await req.text();
      let body: unknown = null;
      try {
        if (text.length <= MAX_RATING_BODY) body = JSON.parse(text);
      } catch {
        /* not JSON */
      }
      if (body) answer = await store.send(ip, body);
    } else if (req.method === 'GET') {
      if (url.pathname === '/rating') answer = await store.board(ip, q.get('board'), q.get('id'), q.get('n'));
      else if (url.pathname === '/rating/mine') answer = await store.standing(ip, q.get('id'), q.get('level'));
      else return json({ error: 'notFound' }, 404, cors);
    } else return json({ error: 'method' }, 405, cors);
  } catch (e) {
    console.error('rating', e instanceof Error ? e.message : String(e));
    return isLimitError(e) ? json({ error: 'SERVICE_LIMIT_REACHED' }, 503, cors) : json({ error: 'serverError' }, 500, cors);
  }
  if (answer === 'rateLimit') return json({ error: 'rateLimit' }, 429, cors);
  return answer ? json(answer, 200, cors) : json({ error: 'badMessage' }, 400, cors);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const origin = req.headers.get('origin');
    const allowed = originAllowed(origin, env);
    const socket = req.headers.get('upgrade')?.toLowerCase() === 'websocket';
    const cfg = settings(env);

    // inspection for the automatic tests (DEBUG = 1 only)
    const dbg = cfg.debug ? /^\/debug\/(info|crash|rows)\/([0-9a-f]{32})$/.exec(url.pathname) : null;
    if (dbg) {
      try {
        if (dbg[1] === 'rows') return json(await env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global')).debugRows());
        return json(await env.ROOMS.get(env.ROOMS.idFromName(dbg[2])).debug(dbg[1] as 'info' | 'crash'));
      } catch (e) {
        return json({ error: String(e) }, 500);
      }
    }

    if (!socket) {
      const cors: Record<string, string> = allowed ? { 'access-control-allow-origin': origin!, vary: 'origin' } : {};
      if (url.pathname === '/rating' || url.pathname.startsWith('/rating/')) return allowed ? rating(req, url, env, cors) : json({ error: 'badOrigin' }, 403);
      if (req.method !== 'GET') return json({ error: 'method' }, 405);
      if (url.pathname !== '/health' && url.pathname !== '/') return json({ error: 'notFound' }, 404);
      const simulate = cfg.debug && url.searchParams.has('simulateQuota');
      if (simulate) return json({ ok: false, error: 'SERVICE_LIMIT_REACHED' }, 503, cors);
      return json({ ok: true, game: GAME_ID, proto: ONLINE_PROTOCOL, version: GAME_VERSION, content: CONTENT_HASH, origin: allowed }, 200, cors);
    }

    if (!allowed) return refuseSocket('badOrigin');
    const ip = req.headers.get('cf-connecting-ip') ?? 'local';
    try {
      if (cfg.debug && url.searchParams.has('simulateQuota')) throw new Error('Exceeded allowed duration in Durable Objects free tier.');
      const headers = new Headers(req.headers);
      headers.set('x-rmr-ip', ip);
      headers.set('x-rmr-near', regionOf(req.cf as IncomingRequestCfProperties | undefined));
      const inner = new Request(req, { headers });
      if (url.pathname === '/matchmaking') return await env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global')).fetch(inner);
      const m = /^\/room\/([0-9a-f]{32})$/.exec(url.pathname);
      if (m) return await env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(inner);
      return refuseSocket('roomNotFound');
    } catch (e) {
      // the daily Free limits of Durable Objects show up here: say so instead of just failing
      console.error('durable object error', e instanceof Error ? e.message : String(e));
      return refuseSocket(errorCode(e));
    }
  },
} satisfies ExportedHandler<Env>;
