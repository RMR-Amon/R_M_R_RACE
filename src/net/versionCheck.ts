/**
 * Turns a "version" refusal into a message that says who has to update: this game, the LAN host or
 * the online server. Browser side only.
 */
import { buildInfo, cleanBuild, compareVersions, compatWith, type BuildInfo } from './compat';
import { GAME_VERSION, ONLINE_PROTOCOL, PROTOCOL_VERSION } from './config';

/** LAN refusals */
export type LanVersionFatal = 'versionUpdateSelf' | 'versionUpdateHost' | 'versionDifferent';
/** online refusals */
export type OnlineVersionFatal = 'onlineVersion' | 'onlineServerOld' | 'onlineMismatch';

/** LAN: the host answers "version" together with its own build (hosts before 2.0 send nothing: older) */
export function lanVersionFatal(build: unknown): { code: LanVersionFatal; detail: string } {
  const b = cleanBuild(build);
  const c = compatWith(buildInfo(PROTOCOL_VERSION), b ?? {});
  const code = c === 'updateSelf' ? 'versionUpdateSelf' : c === 'updateOther' ? 'versionUpdateHost' : 'versionDifferent';
  return { code, detail: b?.ver ?? '' };
}

/**
 * Online: the site (this page) and the server are updated separately. A server that does not send
 * its build is asked through /health; a server older than the page means the server is not updated
 * yet — reloading the page would not help, so the player is told so.
 */
export async function onlineVersionFatal(build: unknown, httpBase: string | null): Promise<{ code: OnlineVersionFatal; detail: string }> {
  let b: Partial<BuildInfo> | null = cleanBuild(build);
  if (!b && httpBase) {
    try {
      const r = await fetch(`${httpBase}/health`, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      const j = (await r.json()) as Record<string, unknown>;
      if (typeof j.version === 'string' && typeof j.proto === 'number') {
        b = { ver: j.version.slice(0, 16), proto: j.proto, content: typeof j.content === 'string' ? j.content : undefined };
      }
    } catch {
      /* the server's version stays unknown */
    }
  }
  if (!b) return { code: 'onlineMismatch', detail: '' };
  const mine = buildInfo(ONLINE_PROTOCOL);
  const c = compatWith(mine, b);
  const ver = b.ver ?? '';
  // the server's protocol is older than ours even if its number says otherwise: still the server
  if (c === 'updateOther' || (typeof b.proto === 'number' && b.proto < mine.proto)) return { code: 'onlineServerOld', detail: ver };
  if (c === 'updateSelf' || compareVersions(ver, GAME_VERSION) > 0) return { code: 'onlineVersion', detail: ver };
  return { code: 'onlineMismatch', detail: ver };
}
