/**
 * The races behind the main menu: the menu film (scripts/art/film.ts), without sound, in a loop. One
 * player is kept for the whole visit (App.tsx mounts it outside of the screens): it pauses while another
 * page is open and goes on at once when the menu comes back, instead of being loaded anew. A watch
 * looks after it: a film that stands still although it should run is started again, then loaded again,
 * then replaced by the next file, and only when nothing helps by its still. A device that cannot keep up
 * with the big film gets the smaller one. Players who asked for less motion or to save data see the
 * still from the start.
 */
import { useEffect, useRef, useState } from 'react';
import { MENU_STILL, playableFilms, reducedMotion, savingData, unloadFilm } from './films';

/** the film is looked at this often (ms); after this many looks without a new picture it counts as stuck */
const LOOK_EVERY = 400;
const STUCK_AFTER = 5;
/** of so many pictures this part may be dropped before the film is too big for the device */
const COUNT = 400;
const DROPPED = 0.35;

export default function MenuFilm({ on }: { on: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const [calm] = useState(reducedMotion);
  const [still, setStill] = useState(() => calm || savingData());
  const [shown, setShown] = useState(false);
  const wanted = useRef(on);
  const start = useRef<(() => void) | null>(null);

  useEffect(() => {
    const v = video.current;
    if (!v || still) return;
    const files = playableFilms('menu');
    let file = 0;
    let alive = true;
    const running = () => wanted.current && !document.hidden;
    const play = () => {
      if (!alive || !running()) return;
      v.play().catch((e: unknown) => {
        // a start cut short by a pause or a new file is no failure; a browser that forbids films is
        if (alive && e instanceof DOMException && e.name === 'NotAllowedError') setStill(true);
      });
    };
    /** pictures shown and dropped when the counting began */
    let count: { all: number; dropped: number } | null = null;
    const load = (n: number, at = 0) => {
      file = n;
      count = null;
      v.src = files[n];
      if (at) v.currentTime = at;
      play();
    };
    const tooBig = () => {
      const q = v.getVideoPlaybackQuality?.();
      if (!q || file > 0 || files.length < 2) return false;
      count ??= { all: q.totalVideoFrames, dropped: q.droppedVideoFrames };
      const all = q.totalVideoFrames - count.all;
      if (all < COUNT) return false;
      const dropped = q.droppedVideoFrames - count.dropped;
      count = null;
      return dropped > all * DROPPED;
    };
    const next = () => {
      if (!alive) return;
      if (file + 1 < files.length) load(file + 1);
      else setStill(true);
    };
    const onPlaying = () => setShown(true);
    const onVisibility = () => (document.hidden ? v.pause() : play());
    v.muted = v.defaultMuted = true;
    v.addEventListener('playing', onPlaying);
    v.addEventListener('error', next);
    document.addEventListener('visibilitychange', onVisibility);
    load(0);

    let last = -1;
    let looks = 0;
    let good = 0;
    let cures = 0;
    const watch = window.setInterval(() => {
      if (!running()) {
        last = -1;
        looks = 0;
        count = null;
        return;
      }
      if (v.currentTime !== last) {
        last = v.currentTime;
        looks = 0;
        if (tooBig()) load(file + 1, v.currentTime);
        // ten seconds of good running: whatever was wrong is over
        if (++good > 25) cures = 0;
        return;
      }
      if (v.paused) play();
      // a slow connection that still delivers is not stuck
      if (++looks < (v.readyState < 3 && v.networkState === 2 ? STUCK_AFTER * 4 : STUCK_AFTER)) return;
      looks = good = 0;
      cures++;
      if (cures === 1) {
        v.pause();
        play();
      } else if (cures === 2) load(file);
      else next();
    }, LOOK_EVERY);

    start.current = () => (wanted.current ? play() : v.pause());
    return () => {
      alive = false;
      start.current = null;
      clearInterval(watch);
      v.removeEventListener('playing', onPlaying);
      v.removeEventListener('error', next);
      document.removeEventListener('visibilitychange', onVisibility);
      unloadFilm(v);
    };
  }, [still]);

  useEffect(() => {
    wanted.current = on;
    start.current?.();
  }, [on]);

  return (
    <div aria-hidden data-film={still ? 'still' : 'film'} className={`pointer-events-none fixed inset-0 overflow-hidden bg-black ${on ? '' : 'invisible'}`}>
      {/* the cars drive on the right, beside the menu: a narrow screen shows that part of the picture */}
      <img src={MENU_STILL} alt="" draggable={false} className={`film-lift absolute inset-0 h-full w-full object-cover object-[72%_50%] ${still && !calm ? 'animate-kenburns' : ''}`} />
      {!still && (
        <video
          ref={video}
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
          className={`film-lift absolute inset-0 h-full w-full object-cover object-[72%_50%] transition-opacity duration-700 ${shown ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
      {/* the menu stays readable: darker on the left where it stands (all over on narrow screens), at the top and the bottom */}
      <div className="absolute inset-0 bg-black/50 lg:bg-transparent lg:bg-gradient-to-r lg:from-black/85 lg:via-black/45 lg:to-black/0" />
      <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/70 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-[45%] bg-gradient-to-t from-black from-25% to-transparent" />
      {/* the game's colours over the film, the lens and a fine line pattern */}
      <div className="absolute inset-0 bg-gradient-to-br from-fuchsia-700/30 via-transparent to-cyan-500/20 mix-blend-soft-light" />
      <div className="absolute inset-0 [background:radial-gradient(ellipse_at_center,transparent_55%,rgba(0,0,0,.6)_100%)]" />
      <div className="absolute inset-0 opacity-[0.045] [background:repeating-linear-gradient(0deg,#fff_0_1px,transparent_1px_3px)]" />
    </div>
  );
}
