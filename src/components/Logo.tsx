/**
 * The logo: R M R with the cars inside its letters. The picture is cut into layers (scripts/art/logo.ts)
 * that stand one behind the other in a small stage with real depth (logoStage.ts). The stage sways slowly
 * and follows the mouse a little, a light runs over the letters, comets race along the two arcs, the neon
 * breathes, the headlights blink, the squares of the flags turn over and the lines of light rush by: all
 * drawn by the graphics chip into one canvas (logoGL.ts).
 *
 * `still`: one flat picture, for places where it stands small; also where the canvas cannot be had (no
 * WebGL 2, or one drawn by software) and where less motion is asked for. `film`: the intro's clock. On it
 * the logo first flies together, in a canvas over the whole window (its plates come from far), and when the
 * title hits it lives on from the very pose it landed in.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { INTRO_FILM as F } from '../data/introFilm';
import { H, W } from './logoStage';
import { LogoRenderer, MARGIN_X, MARGIN_Y } from './logoGL';
import './logo.css';

const LOGO_STILL = new URL('../assets/logo/logo.webp', import.meta.url).href;

/** the canvas reaches beyond the box of the picture: what moves out of it still shows */
const CANVAS = {
  position: 'absolute',
  left: `${(-100 * MARGIN_X) / W}%`,
  top: `${(-100 * MARGIN_Y) / H}%`,
  width: `${(100 * (W + 2 * MARGIN_X)) / W}%`,
  height: `${(100 * (H + 2 * MARGIN_Y)) / H}%`,
  opacity: '0',
  transition: 'opacity 0.35s ease-out',
};

function Logo({ className = '', style, still = false, film }: { className?: string; style?: CSSProperties; still?: boolean; film?: () => number }) {
  const root = useRef<HTMLDivElement>(null);
  const [flat, setFlat] = useState(() => still || matchMedia('(prefers-reduced-motion: reduce)').matches);
  const clock = useRef(film);
  clock.current = film;

  useEffect(() => {
    const box = root.current;
    if (flat || !box) return;
    // a canvas of its own for every renderer: a context once dropped cannot be had again from its canvas
    const el = Object.assign(document.createElement('canvas'), { ariaHidden: 'true' });
    Object.assign(el.style, CANVAS);
    box.append(el);
    let r: LogoRenderer;
    try {
      r = new LogoRenderer(el, () => setFlat(true), clock.current ? () => clock.current?.() ?? F.end : null);
    } catch {
      el.remove();
      setFlat(true);
      return;
    }
    // the intro's covers the window, wherever the box stands in it (in the box's own px: a scale above it counts)
    const place = () => {
      const rect = box.getBoundingClientRect();
      const bw = box.offsetWidth;
      if (!rect.width || !bw) return;
      const k = bw / rect.width;
      const [left, top, w, h] = [-rect.left * k, -rect.top * k, window.innerWidth * k, window.innerHeight * k];
      Object.assign(el.style, { left: `${left}px`, top: `${top}px`, width: `${w}px`, height: `${h}px` });
      r.aim(((bw / 2 - left) / w) * 2 - 1, 1 - ((box.offsetHeight / 2 - top) / h) * 2, (2 * bw) / W / w, (2 * bw) / W / h);
    };
    const ro = clock.current ? new ResizeObserver(place) : null;
    if (ro) {
      ro.observe(box);
      window.addEventListener('resize', place);
    }
    // the mouse turns it a little (a finger does not: it would turn away under it)
    const fine = matchMedia('(pointer: fine)').matches;
    const move = (e: PointerEvent) => r.look((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    if (fine) window.addEventListener('pointermove', move, { passive: true });
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('pointermove', move);
      r.dispose();
      el.remove();
    };
  }, [flat]);

  if (flat) {
    // (the intro's shows when its title hits)
    const later = film && film() < F.logo ? 'invisible' : '';
    return <img src={LOGO_STILL} alt="R_M_R" draggable={false} className={`block ${still ? '' : 'lg'} ${later} ${className}`} style={{ aspectRatio: `${W} / ${H}`, ...style }} />;
  }
  return (
    <div ref={root} role="img" aria-label="R_M_R" data-logo className={`lg ${className}`} style={{ aspectRatio: `${W} / ${H}`, ...style }} />
  );
}

export default Logo;
