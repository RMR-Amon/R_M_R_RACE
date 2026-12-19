/**
 * The films made with the game itself (scripts/art/film.ts): the intro at the start of the site and the
 * loop of races behind the main menu. Each comes in 1080p with 60 pictures a second and in 720p with 30
 * (VP9 in WebM), and as an MP4 for the browsers without VP9; a still of each is shown where a film
 * cannot play. Every season has a small loop of its weather too, behind its card.
 */
import type { SeasonId } from '../data/seasons';
import type { SaveData } from '../store/save';

const INTRO_1080 = new URL('../assets/video/intro-1080.webm', import.meta.url).href;
const INTRO_720 = new URL('../assets/video/intro-720.webm', import.meta.url).href;
const INTRO_MP4 = new URL('../assets/video/intro-720.mp4', import.meta.url).href;
const MENU_1080 = new URL('../assets/video/menu-1080.webm', import.meta.url).href;
const MENU_720 = new URL('../assets/video/menu-720.webm', import.meta.url).href;
const MENU_MP4 = new URL('../assets/video/menu-720.mp4', import.meta.url).href;
export const INTRO_STILL = new URL('../assets/video/intro.jpg', import.meta.url).href;
export const MENU_STILL = new URL('../assets/video/menu.jpg', import.meta.url).href;

const SEASON_FILMS: Record<SeasonId, { webm: string; mp4: string; still: string }> = {
  winter: {
    webm: new URL('../assets/video/season-winter.webm', import.meta.url).href,
    mp4: new URL('../assets/video/season-winter.mp4', import.meta.url).href,
    still: new URL('../assets/video/season-winter.jpg', import.meta.url).href,
  },
  autumn: {
    webm: new URL('../assets/video/season-autumn.webm', import.meta.url).href,
    mp4: new URL('../assets/video/season-autumn.mp4', import.meta.url).href,
    still: new URL('../assets/video/season-autumn.jpg', import.meta.url).href,
  },
  spring: {
    webm: new URL('../assets/video/season-spring.webm', import.meta.url).href,
    mp4: new URL('../assets/video/season-spring.mp4', import.meta.url).href,
    still: new URL('../assets/video/season-spring.jpg', import.meta.url).href,
  },
  summer: {
    webm: new URL('../assets/video/season-summer.webm', import.meta.url).href,
    mp4: new URL('../assets/video/season-summer.mp4', import.meta.url).href,
    still: new URL('../assets/video/season-summer.jpg', import.meta.url).href,
  },
};
let vp9: boolean | undefined;

/** the loop of a season's weather (640 × 360, 30 pictures a second): the file this browser plays, and its still */
export function seasonFilm(id: SeasonId) {
  vp9 ??= document.createElement('video').canPlayType('video/webm; codecs="vp9"') !== '';
  const f = SEASON_FILMS[id];
  return { src: vp9 ? f.webm : f.mp4, still: f.still };
}

type Connection = { saveData?: boolean; effectiveType?: string };

/** the player asked the browser to save data, or the connection is slow */
export function savingData() {
  const c = (navigator as Navigator & { connection?: Connection }).connection;
  return !!c && (c.saveData === true || /(^|slow-)2g$|^3g$/.test(c.effectiveType ?? ''));
}

export function reducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** a phone or a tablet: often on mobile data, and a small screen needs no 1080p film behind a menu */
const handheld = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;

/** what the browser says about the big films: can this device show them without dropping pictures? */
let strong = true;
void navigator.mediaCapabilities
  ?.decodingInfo({ type: 'file', video: { contentType: 'video/webm; codecs="vp09.00.41.08"', width: 1920, height: 1080, bitrate: 8_000_000, framerate: 60 } })
  .then((r) => (strong = r.supported && r.smooth))
  .catch(() => undefined);

/** the files in the order they are tried: 1080p where the screen shows it and the device keeps up, 720p, the MP4 */
export function filmSources(film: 'intro' | 'menu') {
  const px = Math.max(window.screen.width, window.screen.height) * (window.devicePixelRatio || 1);
  const big = px >= 1700 && strong && !handheld() && !savingData();
  const intro = film === 'intro';
  const webm = `video/webm; codecs="vp9${intro ? ', opus' : ''}"`;
  return [
    ...(big ? [{ src: intro ? INTRO_1080 : MENU_1080, type: webm }] : []),
    { src: intro ? INTRO_720 : MENU_720, type: webm },
    { src: intro ? INTRO_MP4 : MENU_MP4, type: `video/mp4; codecs="avc1.640028${intro ? ', mp4a.40.2' : ''}"` },
  ];
}

/**
 * The files this browser plays, the best first (the MP4 when it says it can play neither). They are
 * given to the video as its `src`, so that a film can be stopped and its download dropped by taking the
 * address away again.
 */
export function playableFilms(film: 'intro' | 'menu') {
  const list = filmSources(film);
  const probe = document.createElement('video');
  const ok = list.filter((s) => probe.canPlayType(s.type) !== '');
  return (ok.length ? ok : list.slice(-1)).map((s) => s.src);
}

export const filmSource = (film: 'intro' | 'menu') => playableFilms(film)[0];

/** stops a film and lets the browser drop what it loaded */
export function unloadFilm(v: HTMLVideoElement) {
  v.pause();
  v.removeAttribute('src');
  v.load();
}

const SEEN = 'rmr-intro-seen';

/**
 * The intro plays once per visit when the site opens on the main menu. Not for tests and debugging
 * (?debug, a browser driven by a program), not for players who asked for less motion or to save data;
 * ?intro shows it anyway.
 */
export function introWanted(save: SaveData) {
  const q = new URLSearchParams(location.search);
  if (q.has('intro')) return true;
  if (!save.siteIntro || q.has('debug') || navigator.webdriver) return false;
  if (reducedMotion() || savingData()) return false;
  try {
    return !sessionStorage.getItem(SEEN);
  } catch {
    return true;
  }
}

export function introDone() {
  try {
    sessionStorage.setItem(SEEN, '1');
  } catch {
    /* private mode: it may show again on the next visit */
  }
}
