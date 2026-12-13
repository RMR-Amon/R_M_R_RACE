/**
 * The intro of the site: a "press to start" screen (the browser lets a film play its sound only after
 * the player did something), then the intro film with its titles. The titles follow the film's own
 * clock, so they stay on their cuts even when the film waits for the network.
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { INTRO_FILM as F } from '../data/introFilm';
import { t, useLang } from '../i18n';
import { INTRO_STILL, filmSource, unloadFilm } from './films';

type Phase = 'gate' | 'wait' | 'film' | 'out';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 0 → 1 between `a` and `a + d` */
const ramp = (x: number, a: number, d: number) => clamp01((x - a) / d);
const easeOut = (k: number) => 1 - (1 - k) ** 3;

/** the words on the cuts (INTRO_FILM.words gives their times) */
const WORDS = ['intro.w1', 'intro.w2', 'intro.w3'] as const;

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

  const finish = useCallback(() => {
    if (ended.current) return;
    ended.current = true;
    setPhase('out');
    video.current?.pause();
    onLeave();
    window.setTimeout(onDone, 500);
  }, [onLeave, onDone]);

  // the film loads while the start screen is up; it is dropped when the intro goes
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
          {F.words.map(([at, len], i) => (
            <Word key={i} time={time} at={at} len={len} text={t(WORDS[i % WORDS.length])} tone={i} />
          ))}
          <Logo time={time} fade={outro} />

          {/* cinema bars; the bottom one carries the controls */}
          <div className="pointer-events-none absolute inset-x-0 top-0 bg-black" style={{ height: `${bars * 9}vh` }} />
          <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black px-4 sm:px-8" style={{ height: `${Math.max(bars * 9, 0)}vh`, minHeight: bars > 0.5 ? 44 : 0 }}>
            <div className="absolute inset-x-0 top-0 h-[2px] bg-white/10">
              <div className="h-full bg-gradient-to-r from-pink-500 via-fuchsia-400 to-cyan-300" style={{ width: `${clamp01(time / F.end) * 100}%` }} />
            </div>
            <button onClick={toggleSound} className="rounded-full px-3 py-1 text-xs font-bold uppercase tracking-[0.2em] text-white/55 transition hover:text-white" style={{ opacity: bars }}>
              {sound ? '🔊' : '🔇'}
            </button>
            <button onClick={finish} className="rounded-full px-3 py-1 text-xs font-bold uppercase tracking-[0.3em] text-white/55 transition hover:text-white" style={{ opacity: ramp(time, 0.6, 0.4) }}>
              {t('intro.skip')} ⏭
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

const TONES = [
  'from-yellow-200 via-orange-400 to-rose-500',
  'from-cyan-200 via-sky-400 to-violet-500',
  'from-pink-200 via-fuchsia-400 to-indigo-500',
];

/** a word that hits on a cut: a big number and what it counts */
function Word({ time, at, len, text, tone }: { time: number; at: number; len: number; text: string; tone: number }) {
  const k = time - at;
  if (k < 0 || k > len) return null;
  const e = easeOut(ramp(k, 0, 0.28));
  const leave = ramp(k, len - 0.16, 0.16);
  const o = Math.min(ramp(k, 0, 0.06), 1 - leave);
  const [num, ...rest] = text.split(' ');
  const blur = (1 - e) * 12 + leave * 8;
  const num$: CSSProperties = {
    transform: `translateX(${(1 - e) * -8 + leave * 10}%) skewX(-8deg) scale(${1.5 - 0.5 * e + 0.05 * (k / len)})`,
    filter: `blur(${blur}px) drop-shadow(0 8px 24px rgba(0,0,0,.6))`,
  };
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center" style={{ opacity: o }}>
      <div className={`bg-gradient-to-br ${TONES[tone % TONES.length]} bg-clip-text font-display text-[clamp(4.5rem,17vw,14rem)] leading-none text-transparent`} style={num$}>
        {num}
      </div>
      <div className="mt-1 h-[3px] w-[min(46vw,420px)] origin-center bg-gradient-to-r from-transparent via-white to-transparent" style={{ transform: `scaleX(${easeOut(ramp(k, 0.05, 0.4))})`, opacity: 0.8 }} />
      <div
        className="mt-3 font-display text-[clamp(1.1rem,3.4vw,2.6rem)] uppercase text-white drop-shadow-[0_3px_10px_rgba(0,0,0,.85)]"
        style={{ letterSpacing: `${1.1 - 0.8 * e}em`, transform: `translateY(${(1 - e) * 30}%)`, filter: `blur(${blur * 0.6}px)` }}
      >
        {rest.join(' ')}
      </div>
    </div>
  );
}

/** the title: hits with the big chord, a light sweeps over it, the tagline comes in under it */
function Logo({ time, fade }: { time: number; fade: number }) {
  const k = time - F.logo;
  if (k < -0.05) return null;
  const e = easeOut(ramp(k, 0, 0.45));
  const blur = 16 * (1 - easeOut(ramp(k, 0, 0.35)));
  const sweep = ramp(k, 0.35, 0.9);
  const burst = ramp(k, 0, 0.7);
  const line = (text: string, colors: string, shadow: string) => (
    <span className="relative block">
      <span className={`bg-gradient-to-br ${colors} bg-clip-text text-transparent ${shadow}`}>{text}</span>
      {/* the light sweep */}
      <span
        aria-hidden
        className="absolute inset-0 bg-clip-text text-transparent"
        style={{
          backgroundImage: 'linear-gradient(110deg, transparent 42%, rgba(255,255,255,.95) 50%, transparent 58%)',
          backgroundSize: '250% 100%',
          backgroundPosition: `${150 - 250 * sweep}% 0`,
          opacity: sweep > 0 && sweep < 1 ? 1 : 0,
        }}
      >
        {text}
      </span>
    </span>
  );
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center" style={{ opacity: Math.min(ramp(k, 0, 0.1), fade) }}>
      <div
        className="absolute h-[60vmin] w-[60vmin] rounded-full bg-[radial-gradient(circle,rgba(255,255,255,.9),rgba(244,114,182,.45)_35%,transparent_70%)]"
        style={{ opacity: 1 - burst, transform: `scale(${0.5 + 1.8 * easeOut(burst)})` }}
      />
      <h1
        className="relative text-center font-display text-[clamp(4rem,15vw,12rem)] leading-[0.88]"
        style={{ transform: `scale(${1 + 0.45 * (1 - e)})`, filter: `blur(${blur}px)`, letterSpacing: `${0.25 * (1 - e) + 0.02}em` }}
      >
        {line('R_M_R', 'from-yellow-200 via-orange-400 to-rose-500', 'drop-shadow-[0_6px_0_rgba(127,29,29,.6)]')}
        {line('RACE', 'from-cyan-200 via-sky-400 to-violet-500', 'drop-shadow-[0_6px_0_rgba(30,27,75,.8)]')}
      </h1>
      <div className="relative mt-5 flex items-center gap-4" style={{ opacity: ramp(k, 0.65, 0.4) }}>
        <span className="h-px w-[12vw] max-w-[160px] bg-gradient-to-r from-transparent to-white/70" />
        <span className="font-display text-xs uppercase text-white/90 sm:text-base" style={{ letterSpacing: `${0.9 - 0.45 * easeOut(ramp(k, 0.65, 0.8))}em` }}>
          {t('menu.tagline')}
        </span>
        <span className="h-px w-[12vw] max-w-[160px] bg-gradient-to-l from-transparent to-white/70" />
      </div>
    </div>
  );
}
