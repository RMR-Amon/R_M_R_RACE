/**
 * The published desktop app (GitHub release with the Windows installer). The website offers the
 * download only when such a release really exists; the answer is kept for the session.
 */
import { useEffect, useState } from 'react';
import { DESKTOP_DOWNLOAD_URL, RELEASES_PAGE_URL, RELEASES_REPO } from './config';
import { desktopApi } from './desktop';

export interface DesktopRelease {
  /** "2.0.0" (the tag without its "v") */
  version: string;
  /** the installer */
  url: string;
  /** installer size in MB, 0 when unknown */
  sizeMb: number;
  page: string;
}

/** none: nothing published; `source` is the public project page (null when it is private / unknown) */
type State = { state: 'loading' } | { state: 'none'; source: string | null } | { state: 'ready'; release: DesktopRelease };

const CACHE_KEY = 'rmr-desktop-release';
let pending: Promise<State> | null = null;

async function ask(): Promise<State> {
  try {
    const cached = sessionStorage.getItem(CACHE_KEY);
    if (cached) return JSON.parse(cached) as State;
  } catch {
    /* storage blocked */
  }
  let result: State = { state: 'none', source: null };
  try {
    const r = await fetch(`https://api.github.com/repos/${RELEASES_REPO}/releases/latest`, {
      headers: { accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(6000),
    });
    if (r.ok) {
      const j = (await r.json()) as { tag_name?: string; assets?: { name?: string; size?: number; browser_download_url?: string }[] };
      const exe = j.assets?.find((a) => a.name === 'RMR_Race_Setup.exe' && a.browser_download_url);
      if (exe && typeof j.tag_name === 'string') {
        result = {
          state: 'ready',
          release: {
            version: j.tag_name.replace(/^v/, ''),
            url: exe.browser_download_url ?? DESKTOP_DOWNLOAD_URL,
            sizeMb: exe.size ? Math.round(exe.size / 1048576) : 0,
            page: RELEASES_PAGE_URL,
          },
        };
      }
    }
    if (result.state === 'none') {
      // no installer yet: the project itself can still be downloaded if it is public
      const repo = await fetch(`https://api.github.com/repos/${RELEASES_REPO}`, { signal: AbortSignal.timeout(6000) });
      if (repo.ok) result = { state: 'none', source: `https://github.com/${RELEASES_REPO}` };
    }
  } catch {
    /* offline or rate-limited: no download button, the other instructions stay */
  }
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify(result));
  } catch {
    /* storage blocked */
  }
  return result;
}

/** the latest desktop release, or 'none' when nothing is published (yet) */
export function useDesktopRelease(): State {
  const [s, setS] = useState<State>({ state: 'loading' });
  useEffect(() => {
    let alive = true;
    pending ??= ask();
    void pending.then((v) => alive && setS(v));
    return () => {
      alive = false;
    };
  }, []);
  return s;
}

/** opens a download / page: in the desktop app through the system browser */
export function openLink(url: string) {
  const d = desktopApi();
  if (d) d.openExternal(url);
  else window.open(url, '_blank', 'noopener');
}
