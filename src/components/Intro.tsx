/**
 * The intro of the site: a "press to start" screen (the browser lets a film play its sound only after
 * the player did something), then the intro film with its titles. The titles follow the film's own
 * clock, so they stay on their cuts even when the film waits for the network.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { getCar } from '../data/cars';
import { INTRO_FILM as F } from '../data/introFilm';
import { t, useLang } from '../i18n';
import { INTRO_STILL, filmSource, unloadFilm } from './films';
import Icon from './Icon';
import Logo from './Logo';

type Phase = 'gate' | 'wait' | 'film' | 'out';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 0 → 1 between `a` and `a + d` */
const ramp = (x: number, a: number, d: number) => clamp01((x - a) / d);
const easeOut = (k: number) => 1 - (1 - k) ** 3;

/**
 * `onLeave`: the intro starts to fade out (the menu can be put under it); `onDone`: it is gone.
 */
export default function Intro({ muted, onLeave, onDone }: { muted: boolean; onLeave: () => void; onDone: () => void }) {
  useLang();
  const video = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>('gate');
  const [time, setTime] = useState(0);
  const [sound, setSound] = useState(!muted);
  const ended = useRef(false);
  /** the film's own clock: the logo flies together on it */
  const clock = useCallback(() => video.current?.currentTime ?? 0, []);

  const finish = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    setPhase('out');
    video.current?.pause();
    onLeave();
    window.setTimeout(onDone, 500);
  }, [onLeave, onDone]);

  // the film loads while the start screen is up (the title's logo gets ready meanwhile); it is dropped when the intro goes
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.src = filmSource('intro');
    return () => unloadFilm(v);
  }, []);

  const start = useCallback(async () => {
    const v = video.current;
    if (!v || ended.current) return;
    setPhase(v.readyState >= 3 ? 'film' : 'wait');
    v.muted = !sound;
    v.volume = 0.85;
    v.currentTime = 0;
    // a film that does not start within a few seconds is not worth the wait
    const slow = window.setTimeout(finish, 9000);
    try {
      await v.play();
    } catch {
      try {
        v.muted = true;
        setSound(false);
        await v.play();
      } catch {
        window.clearTimeout(slow);
        finish();
        return;
      }
    }
    window.clearTimeout(slow);
    setPhase('film');
  }, [finish, sound]);

  // the titles run on the film's clock
  useEffect(() => {
    if (phase !== 'film') return;
    let raf = 0;
    const tick = () => {
      const v = video.current;
      if (v) {
        setTime(v.currentTime);
        if (v.ended || v.currentTime >= F.end - 0.06) {
          finish();
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase, finish]);

  // any key starts it; Esc, Enter or Space skip it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // shortcuts of the browser and the system (reload, full screen, developer tools) stay theirs
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab' || /^F\d{1,2}$/.test(e.key)) return;
      if (phase === 'gate') {
        e.preventDefault();
        if (e.key === 'Escape') finish();
        else void start();
      } else if (phase !== 'out' && (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        finish();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, start, finish]);

  const toggleSound = () => {
    const v = video.current;
    if (!v) return;
    v.muted = !v.muted;
    setSound(!v.muted);
  };

  const playing = phase === 'film' || phase === 'out';
  // the titles leave with the last picture
  const outro = 1 - ramp(time, F.end - 1.3, 0.8);
  const bars = easeOut(ramp(time, 0.05, 0.6));

  return (
    <div data-intro className={`fixed inset-0 z-[100] select-none overflow-hidden bg-black text-white transition-opacity duration-500 ${phase === 'out' ? 'opacity-0' : 'opacity-100'}`}>
      <video
        ref={video}
        playsInline
        preload="auto"
        disablePictureInPicture
        onError={finish}
        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${playing ? 'opacity-100' : 'opacity-0'}`}
      />

      {playing && (
        <>
          {/* the lens: darker corners and a fine line pattern */}
          <div className="pointer-events-none absolute inset-0 [background:radial-gradient(ellipse_at_center,transparent_58%,rgba(0,0,0,.5)_100%)]" />
          <div className="pointer-events-none absolute inset-0 opacity-[0.05] [background:repeating-linear-gradient(0deg,#fff_0_1px,transparent_1px_3px)]" />

          <Presents time={time} />
          {F.parts.map((p, i) => (
            <PartTitle key={i} time={time} at={p.at} len={p.len} no={i + 1} name={p.name || t('intro.f1')} cars={p.cars.map((id) => (p.name ? getCar(id).name.replace(`${p.name} `, '') : getCar(id).name))} />
          ))}
        </>
      )}

      {/* from the start screen on, unseen until its time: its logo gets ready there, not during the film (skipped
          there, it goes at once) */}
      {(phase !== 'out' || time > 0) && <Title time={time} fade={outro} clock={clock} />}

      {playing && (
        <>
          {/* cinema bars; the bottom one carries the controls */}
          <div className="pointer-events-none absolute inset-x-0 top-0 bg-black" style={{ height: `${bars * 9}vh` }} />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black px-4 sm:px-8" style={{ height: `${Math.max(bars * 9, 0)}vh`, minHeight: bars > 0.5 ? 44 : 0 }}>
            <div className="absolute inset-x-0 top-0 h-[2px] bg-white/10">
              <div className="h-full bg-gradient-to-r from-[#ff6a1f] to-[#ee1c2e]" style={{ width: `${clamp01(time / F.end) * 100}%` }} />
            </div>
            <button onClick={toggleSound} aria-label={t(sound ? 'intro.mute' : 'intro.unmute')} className="rounded-full p-2 text-white/55 transition hover:text-white" style={{ opacity: bars }}>
              <Icon id={sound ? 'sound' : 'muted'} className="h-4 w-4" />
            </button>
            <button onClick={finish} className="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-[0.3em] text-white/55 transition hover:text-white" style={{ opacity: ramp(time, 0.6, 0.4) }}>
              {t('intro.skip')} <Icon id="next" className="h-4 w-4" />
            </button>
          </div>
        </>
      )}

      {(phase === 'gate' || phase === 'wait') && <Gate wait={phase === 'wait'} sound={sound} onStart={() => void start()} onSkip={finish} />}
    </div>
  );
}

function Gate({ wait, sound, onStart, onSkip }: { wait: boolean; sound: boolean; onStart: () => void; onSkip: () => void }) {
  return (
    <div onClick={wait ? undefined : onStart} className={`absolute inset-0 grid cursor-pointer place-items-center transition-opacity duration-300 ${wait ? 'bg-black' : ''}`}>
      {!wait && (
        <>
          <img src={INTRO_STILL} alt="" draggable={false} className="absolute inset-0 h-full w-full animate-kenburns object-cover opacity-40 blur-[1px]" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(0,0,0,.25),rgba(0,0,0,.85)_75%)]" />
          <div className="absolute inset-0 opacity-[0.06] [background:repeating-linear-gradient(0deg,#fff_0_1px,transparent_1px_3px)]" />
        </>
      )}
      {wait ? (
        <div className="h-12 w-12 animate-spin rounded-full border-4 border-white/10 border-t-pink-400" />
      ) : (
        <div className="relative flex flex-col items-center px-6 text-center">
          <span className="relative mb-5 block h-px w-[min(70vw,520px)] overflow-hidden bg-white/15">
            <span className="absolute inset-y-0 w-1/3 animate-streak bg-gradient-to-r from-transparent via-white to-transparent" />
          </span>
          <span className="animate-breath font-display text-xl uppercase tracking-[0.35em] sm:text-3xl">{t('intro.press')}</span>
          <span className="relative mt-5 block h-px w-[min(70vw,520px)] overflow-hidden bg-white/15">
            <span className="absolute inset-y-0 w-1/3 animate-streak bg-gradient-to-r from-transparent via-white to-transparent [animation-delay:1.1s]" />
          </span>
          {sound && <span className="mt-4 text-xs font-bold uppercase tracking-[0.25em] text-white/45">{t('intro.sound')}</span>}
        </div>
      )}
      {/* also while the film is still loading: a slow connection is no reason to wait */}
      <button
        onClick={(e) => {
          e.stopPropagation();
          onSkip();
        }}
        className="absolute bottom-5 right-5 rounded-full px-4 py-2 text-xs font-bold uppercase tracking-[0.25em] text-white/50 ring-1 ring-white/15 transition hover:bg-white/10 hover:text-white sm:bottom-8 sm:right-8"
      >
        {t('intro.toMenu')} →
      </button>
    </div>
  );
}

/** "R_M_R presents" over the first shot */
function Presents({ time }: { time: number }) {
  const o = Math.min(ramp(time, 0.75, 0.35), 1 - ramp(time, 1.65, 0.3));
  if (o <= 0) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[20vh] text-center" style={{ opacity: o }}>
      <span className="font-display text-sm uppercase text-white/85 drop-shadow-[0_2px_8px_rgba(0,0,0,.8)] sm:text-lg" style={{ letterSpacing: `${0.9 - 0.3 * ramp(time, 0.75, 1.2)}em` }}>
        {t('intro.presents')}
      </span>
    </div>
  );
}

/** a part of the film says whose cars these are: low on the left, beside the cars, not over them */
function PartTitle({ time, at, len, no, name, cars }: { time: number; at: number; len: number; no: number; name: string; cars: string[] }) {
  const k = time - at;
  if (k < 0 || k > len) return null;
  const e = easeOut(ramp(k, 0, 0.32));
  const leave = ramp(k, len - 0.2, 0.2) ** 2;
  const line: CSSProperties = { transform: `scaleX(${easeOut(ramp(k, 0.06, 0.45)) * (1 - leave)})` };
  return (
    <div className="pointer-events-none absolute bottom-[calc(9vh+3.5vh)] left-[4.5vw] right-[4.5vw] uppercase text-white" style={{ opacity: Math.min(ramp(k, 0, 0.08), 1 - leave) }}>
      <div className="flex items-center gap-3" style={{ transform: `translateX(${(1 - e) * -14}%)` }}>
        <span className="-skew-x-[14deg] bg-gradient-to-r from-[#ff6a1f] to-[#ee1c2e] px-3 py-0.5 font-display text-[clamp(.75rem,1.5vw,1.2rem)] leading-snug">
          <span className="block skew-x-[14deg] tabular-nums">0{no}</span>
        </span>
        <span className="h-[3px] w-[min(30vw,24rem)] origin-left bg-gradient-to-r from-[#ee1c2e] to-transparent" style={line} />
      </div>
      <div
        className="mt-1 whitespace-nowrap font-display text-[clamp(2.2rem,min(8.4vw,17vh),8.5rem)] leading-[1.02]"
        style={{
          transform: `translateX(${(1 - e) * -22 + leave * 8}%) skewX(-14deg)`,
          transformOrigin: 'left bottom',
          filter: `blur(${(1 - e) * 10 + leave * 6}px) drop-shadow(0 6px 18px rgba(0,0,0,.55))`,
        }}
      >
        {name}
      </div>
      <div
        className="mt-1 text-[clamp(.7rem,1.45vw,1.2rem)] font-extrabold tracking-[.2em] text-white/85 drop-shadow-[0_2px_8px_rgba(0,0,0,.9)]"
        style={{ opacity: ramp(k, 0.18, 0.25), transform: `translateX(${(1 - easeOut(ramp(k, 0.14, 0.4))) * -5}%)` }}
      >
        {cars.join('  ·  ')}
      </div>
    </div>
  );
}

/**
 * The title: flies together over the last shot, and when it is whole the big chord hits and the logo lives
 * on from the pose it landed in (Logo.tsx, on the film's clock). Without motion it simply appears with the chord.
 */
function Title({ time, fade, clock }: { time: number; fade: number; clock: () => number }) {
  const calm = useMemo(() => matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const k = time - F.logo;
  // in place, unseen, from the start of the film: the logo gets ready while the film runs and costs it no picture later
  const shown = time >= (calm ? F.logo : F.build) - 0.05;
  const whole = k >= 0;
  const burst = ramp(k, 0, 0.7);
  const punch = whole ? 1 - easeOut(ramp(k, 0, 0.45)) : 0;
  return (
    // above the cars of the last shot
    <div className={`pointer-events-none absolute inset-x-0 bottom-[10vh] top-0 flex flex-col items-center justify-center ${shown ? '' : 'invisible'}`} style={{ opacity: calm ? Math.min(ramp(k, 0, 0.3), fade) : fade }}>
      {whole && (
        <div
          className="absolute h-[60vmin] w-[60vmin] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,.9),rgba(244,114,182,.45)_35%,transparent_70%)]"
          style={{ opacity: 1 - burst, transform: `scale(${0.5 + 1.8 * easeOut(burst)})` }}
        />
      )}
      <h1 className="relative w-[min(78vw,118vh,60rem)]" style={{ transform: `scale(${1 + 0.04 * punch})` }}>
        <Logo className="w-full" film={clock} />
      </h1>
    </div>
  );
}
