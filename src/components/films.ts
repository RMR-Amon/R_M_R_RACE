/**
 * The films made with the game itself (scripts/art/film.ts): the intro at the start of the site and the
 * loop of races behind the main menu. Each comes in 1080p and 720p (VP9 in WebM) and as an MP4 for the
 * browsers without VP9; a still of each is shown where a film cannot play.
 */
import type { SaveData } from '../store/save';

const INTRO_1080 = new URL('../assets/video/intro-1080.webm', import.meta.url).href;
const INTRO_720 = new URL('../assets/video/intro-720.webm', import.meta.url).href;
const INTRO_MP4 = new URL('../assets/video/intro-720.mp4', import.meta.url).href;
const MENU_1080 = new URL('../assets/video/menu-1080.webm', import.meta.url).href;
const MENU_720 = new URL('../assets/video/menu-720.webm', import.meta.url).href;
const MENU_MP4 = new URL('../assets/video/menu-720.mp4', import.meta.url).href;
export const INTRO_STILL = new URL('../assets/video/intro.jpg', import.meta.url).href;
export const MENU_STILL = new URL('../assets/video/menu.jpg', import.meta.url).href;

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

/** the files in the order they are tried: the picture size this screen can show, then the MP4 */
export function filmSources(film: 'intro' | 'menu') {
  const px = Math.max(window.screen.width, window.screen.height) * (window.devicePixelRatio || 1);
  const big = px >= 1700 && !handheld() && !savingData();
  const sound = film === 'intro';
  const webm = film === 'intro' ? (big ? INTRO_1080 : INTRO_720) : big ? MENU_1080 : MENU_720;
  return [
    { src: webm, type: `video/webm; codecs="vp9${sound ? ', opus' : ''}"` },
    { src: film === 'intro' ? INTRO_MP4 : MENU_MP4, type: `video/mp4; codecs="avc1.640028${sound ? ', mp4a.40.2' : ''}"` },
  ];
}

/**
 * The file this browser plays (the MP4 when it says it can play neither). Given to the video as its
 * `src`, so that a film can be stopped and its download dropped by taking the address away again.
 */
export function filmSource(film: 'intro' | 'menu') {
  const list = filmSources(film);
  const probe = document.createElement('video');
  return (list.find((s) => probe.canPlayType(s.type) !== '') ?? list[list.length - 1]).src;
}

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
