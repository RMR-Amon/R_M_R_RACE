/**
 * The races behind the main menu: the menu film (scripts/art/film.ts), without sound, in a loop. It
 * goes on from where it was when the menu is opened again. Players who asked for less motion or to
 * save data, and browsers that do not let it play, see its still instead.
 */
import { useEffect, useRef, useState } from 'react';
import { MENU_STILL, filmSource, reducedMotion, savingData, unloadFilm } from './films';

/** where the film was when the menu closed */
let resumeAt = 0;

export default function MenuFilm() {
  const video = useRef<HTMLVideoElement>(null);
  const [calm] = useState(reducedMotion);
  const [still, setStill] = useState(() => calm || savingData());
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const v = video.current;
    if (!v || still) return;
    let alive = true;
    v.muted = v.defaultMuted = true;
    v.src = filmSource('menu');
    const play = () => {
      v.play().catch((e: unknown) => {
        // a start cut short by a pause is no failure; anything else (no autoplay, no codec) is
        if (alive && !(e instanceof DOMException && e.name === 'AbortError')) setStill(true);
      });
    };
    const resume = () => {
      if (resumeAt > 0 && resumeAt < v.duration - 0.5) v.currentTime = resumeAt;
    };
    const onPlaying = () => setShown(true);
    const onError = () => {
      if (alive) setStill(true);
    };
    // a hidden tab does not need the film running
    const onVisibility = () => (document.hidden ? v.pause() : play());
    v.addEventListener('loadedmetadata', resume, { once: true });
    v.addEventListener('playing', onPlaying);
    v.addEventListener('error', onError);
    document.addEventListener('visibilitychange', onVisibility);
    if (!document.hidden) play();
    return () => {
      alive = false;
      if (v.currentTime > 0) resumeAt = v.currentTime;
      v.removeEventListener('loadedmetadata', resume);
      v.removeEventListener('playing', onPlaying);
      v.removeEventListener('error', onError);
      document.removeEventListener('visibilitychange', onVisibility);
      unloadFilm(v);
    };
  }, [still]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden bg-black">
      <img src={MENU_STILL} alt="" draggable={false} className={`absolute inset-0 h-full w-full object-cover ${still && !calm ? 'animate-kenburns' : ''}`} />
      {!still && (
        <video
          ref={video}
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ${shown ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
      {/* the menu stays readable: darker on the left where it stands (all over on narrow screens), at the top and the bottom */}
      <div className="absolute inset-0 bg-black/50 lg:bg-transparent lg:bg-gradient-to-r lg:from-black/85 lg:via-black/45 lg:to-black/0" />
      <div className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/70 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 to-transparent" />
      {/* the game's colours over the film, the lens and a fine line pattern */}
      <div className="absolute inset-0 bg-gradient-to-br from-fuchsia-700/30 via-transparent to-cyan-500/20 mix-blend-soft-light" />
      <div className="absolute inset-0 [background:radial-gradient(ellipse_at_center,transparent_55%,rgba(0,0,0,.6)_100%)]" />
      <div className="absolute inset-0 opacity-[0.045] [background:repeating-linear-gradient(0deg,#fff_0_1px,transparent_1px_3px)]" />
    </div>
  );
}
