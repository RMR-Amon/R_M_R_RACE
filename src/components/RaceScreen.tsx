import { forwardRef, useEffect, useRef, useState, type ReactNode } from 'react';
import { Game, type MirrorViews } from '../game/engine';
import { COMBAT_RULES } from '../game/combat/config';
import { ABILITY_INFO, abilityName, abilityUse } from '../game/combat/info';
import AbilityIcon from './AbilityIcon';
import { DEFAULT_BINDINGS, keyLabel, padLabel, type Action, type Bindings } from '../game/bindings';
import { getCar } from '../data/cars';
import { getMap, mapName } from '../data/maps';
import { lapText } from '../data/rating';
import { t, useLang } from '../i18n';
import type { BodyType, CombatHud, FeedItem, HudState, RaceConfig, RaceResult, SlotHud, StandingRow } from '../game/types';
import type { FireDir, Input } from '../game/input';
import type { TouchControlsMode } from '../store/save';
import { standingsWindow } from '../game/standingsWindow';
import { nextFrame } from '../game/frame';
import { FullscreenButton } from './ui';
import Icon from './Icon';
import { RaceLoading } from './RaceLoading';
import { CoachPraise, CoachTalk, CoachTask, LESSON_KEYS, partOf, type Device } from './Coach';
import { EXAM } from '../data/training';

interface Props {
  config: RaceConfig;
  muted: boolean;
  onToggleSound: () => void;
  mirrors: boolean;
  onToggleMirrors: () => void;
  onFinish: (r: RaceResult) => void;
  onExit: () => void;
  onRestart: () => void;
  /** phones / tablets: ◀ ▶ buttons or a steering wheel */
  touchControls: TouchControlsMode;
  onTouchControls: (m: TouchControlsMode) => void;
  /** the training: a chapter is done (true: for the first time); its last chapter begins */
  onTrained?: (chapter: number) => boolean;
  onExam?: () => void;
}

const fmtTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const ms = Math.floor((t * 100) % 100);
  return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(2, '0')}`;
};

const useIsTouch = () => {
  const [touch] = useState(
    () => typeof window !== 'undefined' && (window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0),
  );
  return touch;
};

/** phones in landscape: little height, so the side panels get fewer rows */
const useShortScreen = () => {
  const query = '(orientation: landscape) and (max-height: 540px)';
  const [short, setShort] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setShort(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return short;
};

export default function RaceScreen({
  config,
  muted,
  onToggleSound,
  mirrors,
  onToggleMirrors,
  onFinish,
  onExit,
  onRestart,
  touchControls,
  onTouchControls,
  onTrained,
  onExam,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const minimap = useRef<HTMLCanvasElement>(null);
  const mirrorLeft = useRef<HTMLDivElement>(null);
  const mirrorRear = useRef<HTMLDivElement>(null);
  const mirrorRight = useRef<HTMLDivElement>(null);
  const toggleMirrorsRef = useRef(onToggleMirrors);
  toggleMirrorsRef.current = onToggleMirrors;
  const gameRef = useRef<Game | null>(null);
  /** the loading screen: 'on' while the race is built, 'leaving' while it fades out, 'failed' when it cannot be built */
  const [loading, setLoading] = useState<'on' | 'leaving' | 'off' | 'failed'>('on');
  const loadBar = useRef<HTMLDivElement>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;
  const trainedRef = useRef({ onTrained, onExam });
  trainedRef.current = { onTrained, onExam };
  const [prize, setPrize] = useState(false);
  const touch = useIsTouch();
  const [fingers] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
  const short = useShortScreen();
  useLang();

  // the training: the coach talks, shows a part of the screen, or watches an exercise
  const coach = hud?.coach ?? null;
  const talking = !!coach && (coach.state === 'read' || coach.state === 'over');
  const part = coach ? partOf(coach) : null;
  /** nothing but the picture and the card of the coach */
  const bare = talking && !part;
  /** in the lessons the screen shows what has been explained, and no places: nobody races */
  const lesson = coach && coach.chapter < EXAM ? coach : null;
  const tour = lesson?.lesson === 'hud';
  const begun = !lesson || lesson.chapter > 0 || tour;
  const mirrorsNow = talking ? part === 'mirrors' : mirrors && begun;
  const mirrorsRef = useRef(mirrorsNow);
  mirrorsRef.current = mirrorsNow;

  useEffect(() => {
    const views: MirrorViews = { left: mirrorLeft.current!, rear: mirrorRear.current!, right: mirrorRight.current! };
    let game: Game | null = null;
    let left = false;
    let fade = 0;
    const begin = async () => {
      // the loading screen answers the click at once, then the work begins
      await nextFrame();
      if (left) return;
      game = new Game(
        host.current!,
        minimap.current,
        config,
        {
          onHud: setHud,
          onFinish: (r) => finishRef.current(r),
          onPauseRequest: () => {
            pausedRef.current = !pausedRef.current;
            setPaused(pausedRef.current);
          },
          onToggleMirrors: () => toggleMirrorsRef.current(),
          onChapter: (n) => setPrize(trainedRef.current.onTrained?.(n) ?? false),
          onExam: () => trainedRef.current.onExam?.(),
        },
        views,
        mirrorsRef.current,
        true,
      );
      gameRef.current = game;
      const ready = await game.load((share) => {
        if (loadBar.current) loadBar.current.style.transform = `scaleX(${Math.max(0.02, share)})`;
      });
      if (!ready) return;
      if (location.search.includes('debug')) (window as unknown as { __game: Game }).__game = game;
      setLoading('leaving');
      fade = window.setTimeout(() => setLoading('off'), 350);
    };
    setLoading('on');
    begin().catch((e) => {
      console.error('[race] loading failed', e);
      if (!left) setLoading('failed');
    });
    return () => {
      left = true;
      clearTimeout(fade);
      game?.dispose();
      gameRef.current = null;
    };
  }, [config]);

  useEffect(() => {
    gameRef.current?.setPaused(paused);
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    gameRef.current?.setMirrors(mirrorsNow);
  }, [mirrorsNow]);

  const battle = config.mode.kind === 'battle';
  /** combat race and score attack are decided by the score, the race by the finishing order */
  const byScore = config.mode.kind !== 'race';
  const online = !!config.net;
  const netHud = hud?.net ?? null;
  const c = hud?.combat ?? null;
  const live = !!hud && hud.phase !== 'intro';
  const input = gameRef.current?.input ?? null;
  const selectSlot = (i: number) => input?.selectSlot(i);
  const bindings = config.bindings ?? DEFAULT_BINDINGS;
  const device: Device = { kind: input?.gamepad ? 'pad' : touch && fingers ? 'touch' : 'keys', bindings, steering: touchControls };
  /** the buttons an exercise needs */
  const needed = coach?.state === 'try' ? LESSON_KEYS[coach.lesson] : undefined;
  const coachDoes = (what: 'again' | 'skip') => {
    gameRef.current?.coach?.[what]();
    setPaused(false);
  };

  return (
    <div className="relative h-[100dvh] w-full touch-none select-none overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" />
      {loading !== 'off' && (
        <RaceLoading config={config} bar={loadBar} leaving={loading === 'leaving'}>
          {loading === 'failed' && (
            <>
              <p className="text-sm text-white/85 sm:text-base">{t('load.failed')}</p>
              <button onClick={onExit} className="btn-primary mt-3">{online ? t('pause.leaveMatch') : t('pause.menu')}</button>
            </>
          )}
        </RaceLoading>
      )}

      {/* -------- full-screen states: under the HUD, over the 3D view */}
      {c && c.critical && c.disabled <= 0 && <div className="pointer-events-none absolute inset-0 animate-pulse shadow-[inset_0_0_130px_rgba(239,68,68,.55)]" />}
      {c?.shocked && <div className="pointer-events-none absolute inset-0 bg-cyan-300/10 shadow-[inset_0_0_120px_rgba(34,211,238,.7)]" />}
      {c?.incoming && <div className="pointer-events-none absolute inset-0 animate-pulse shadow-[inset_0_0_110px_rgba(239,68,68,.45)]" />}
      {hud && hud.boost > 0 && <div className="pointer-events-none absolute inset-0 shadow-[inset_0_0_140px_rgba(251,191,36,.35)]" />}
      {c && c.disabled > 0 && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center bg-black/35 backdrop-grayscale">
          <div className="animate-pop rounded-2xl bg-black/60 px-5 py-3 text-center ring-2 ring-rose-400/70">
            <div className="font-display text-xl text-rose-200 sm:text-3xl">{t('hud.disabled')}</div>
            <div className="font-display text-3xl tabular-nums text-white sm:text-5xl">{c.disabled.toFixed(1)}</div>
          </div>
        </div>
      )}

      {/* -------- top HUD */}
      <div className={`pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2 sm:p-4 [padding-top:max(0.5rem,env(safe-area-inset-top))] ${live ? '' : 'invisible'}`}>
        <div className="flex min-w-0 flex-col gap-2">
          {hud && !bare && (!lesson || tour) && <PlaceBox hud={hud} battle={battle} byScore={byScore} record={config.recordLap} />}
          {/* (the task of a lesson stands here on a phone held upright) */}
          {lesson && !tour && <div className="h-20 sm:hidden short:hidden" />}
          {c && !bare && <Feed items={c.feed} max={short ? 2 : 4} />}
        </div>

        <div className="flex flex-col items-end gap-2">
          <div className="pointer-events-auto flex gap-2">
            {netHud && <NetChip rtt={netHud.rtt} conn={netHud.conn} rx={netHud.rxHz} tx={netHud.txHz} />}
            {/* phones / tablets keep only the pause button here: mirrors, sound and full screen are in the pause menu */}
            {!touch && (
              <>
                <button
                  onClick={onToggleMirrors}
                  title={t('hud.mirrors')}
                  className={`hud-btn grid place-items-center rounded-xl ring-1 ${mirrors ? 'bg-sky-500/40 ring-sky-300/60' : 'bg-black/45 ring-white/15'}`}
                >
                  <Icon id="mirror" />
                </button>
                <button onClick={onToggleSound} aria-label={t('settings.sound')} className="hud-btn grid place-items-center rounded-xl bg-black/45 ring-1 ring-white/15">
                  <Icon id={muted ? 'muted' : 'sound'} />
                </button>
                <FullscreenButton className="hud-btn grid place-items-center rounded-xl bg-black/45 text-base text-white ring-1 ring-white/15" />
              </>
            )}
            <button
              onClick={() => setPaused(true)}
              aria-label={t('pause.title')}
              className={`${touch ? 'tc-pause' : 'hud-btn'} grid place-items-center rounded-xl bg-black/45 text-sm font-black ring-1 ring-white/15`}
            >
              ❚❚
            </button>
          </div>
          {/* a phone held sideways: the list stands beside the map, below it is the thumb on the gas */}
          <div className={short && touch ? 'flex flex-row-reverse items-start gap-2' : 'flex flex-col items-end gap-2'}>
            <div data-coach="map" className={`rounded-2xl bg-black/35 p-1 ring-1 ring-white/15 sm:p-1.5 ${bare || !begun ? 'invisible' : ''}`}>
              <canvas ref={minimap} className="minimap" />
            </div>
            {hud && !bare && (!lesson || tour) && <Leaderboard rows={hud.standings} short={short} touch={touch} />}
          </div>
        </div>
      </div>

      {/* -------- top centre: rear-view camera + side mirrors, lock-on warning */}
      <div className="pointer-events-none absolute inset-x-0 top-2 flex flex-col items-center gap-1.5 sm:top-3 sm:gap-2 [padding-top:env(safe-area-inset-top)]">
        {/* during the intro the frames are laid out but invisible: the engine sizes and draws the mirror views before the countdown */}
        <div data-coach="mirrors" className={`flex items-start gap-1.5 sm:gap-2.5 ${!mirrorsNow ? 'hidden' : live ? '' : 'invisible'}`}>
          <MirrorFrame ref={mirrorLeft} className="mirror-side mt-1" />
          <MirrorFrame ref={mirrorRear} label={t('hud.rear')} className="mirror-rear" />
          <MirrorFrame ref={mirrorRight} className="mirror-side mt-1" />
        </div>
        {coach?.state === 'try' && <CoachTask coach={coach} device={device} onAgain={() => coachDoes('again')} onSkip={() => coachDoes('skip')} />}
        {c?.incoming && live && <LockWarning {...c.incoming} />}
        {c && c.rocket !== null && live && <OwnRocket left={c.rocket} />}
      </div>

      {/* -------- bottom: speed, health, shield, the three ability slots */}
      {hud && c && (
        <div
          className={`pointer-events-none absolute z-10 flex flex-col items-center gap-1.5 ${
            touch ? 'speedo-touch left-1/2 -translate-x-1/2' : 'bottom-4 left-1/2 -translate-x-1/2 sm:bottom-5'
          } ${live && !bare ? '' : 'invisible'}`}
        >
          {touch && <Speedo hud={hud} touch />}
          {begun && <CombatBar c={c} touch={touch} short={short} bindings={bindings} pad={!!input?.gamepad} onSelect={selectSlot} hint={coach?.state === 'try' && coach.lesson === 'slots' ? 2 : -1} />}
        </div>
      )}
      {hud && !touch && !bare && (
        <div className="pointer-events-none absolute bottom-5 right-5 text-right">
          <Speedo hud={hud} touch={false} />
        </div>
      )}

      {/* -------- intro: drivers walk to their cars */}
      {hud?.phase === 'intro' && (
        <>
          {/* like the caption of a broadcast: below, where it hides nobody's face */}
          <div className="pointer-events-none absolute bottom-[11.5vh] left-4 max-w-[70vw] animate-fadeIn sm:left-10">
            <div className="kicker text-[10px] sm:text-xs">{mapName(getMap(config.mapId))}</div>
            <div className="mt-1 border-l-4 border-brand-400 pl-3 font-display text-lg leading-tight text-white text-shadow sm:text-3xl short:text-xl">{t('hud.ready')}</div>
          </div>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[9vh] bg-black" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[9vh] bg-black" />
          <button
            onClick={() => gameRef.current?.skipIntro()}
            className="btn-ghost absolute bottom-[11vh] right-4 z-20 !py-2 text-sm"
          >
            {t('hud.skip')}
          </button>
        </>
      )}

      {/* -------- countdown + toasts */}
      {hud && hud.phase === 'countdown' && hud.countdown > 0 && !talking && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span key={hud.countdown} className="animate-pop font-display text-[clamp(4.5rem,24vmin,12rem)] leading-none text-white text-outline">
            {hud.countdown}
          </span>
        </div>
      )}
      {hud && <Toast text={hud.message} id={hud.messageId} />}

      {/* -------- multiplayer: waiting for the other players to load / connection trouble */}
      {netHud?.waiting && hud?.phase === 'countdown' && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <span className="flex animate-pulse items-center gap-3 rounded-2xl bg-black/55 px-5 py-3 text-center font-display text-xl text-white ring-1 ring-white/20 sm:text-3xl">
            <Icon id="clock" className="h-6 w-6 sm:h-8 sm:w-8" /> {t('hud.waiting')}
          </span>
        </div>
      )}
      {netHud?.conn === 'reconnecting' && (
        <div className="pointer-events-none absolute inset-x-0 top-[38%] flex justify-center px-4">
          <span className="flex animate-pulse items-center gap-2.5 rounded-2xl bg-amber-500/90 px-4 py-2 text-center font-display text-base text-black ring-2 ring-white/70 sm:text-xl">
            <Icon id="lan" bold className="h-5 w-5 sm:h-6 sm:w-6" /> {t('hud.reconnecting')}
          </span>
        </div>
      )}

      {/* -------- touch controls */}
      {touch && gameRef.current && !talking && (
        <TouchControls
          input={gameRef.current.input}
          mode={touchControls}
          slot={c && c.abilities ? c.slots[c.selected] ?? null : null}
          fires={!lesson || lesson.chapter > 1}
          hint={needed}
        />
      )}

      {/* -------- the training: the coach's card, his praise, and black while the cars are put into place */}
      {coach && (
        <>
          {talking && (
            <CoachTalk
              coach={coach}
              device={device}
              prize={prize}
              paused={paused}
              onNext={() => gameRef.current?.coach?.next()}
              onSkip={() => gameRef.current?.coach?.skip()}
              onLeave={onExit}
            />
          )}
          {coach.state === 'done' && <CoachPraise lesson={coach.lesson} />}
          <div className={`pointer-events-none absolute inset-0 z-[35] bg-black transition-opacity duration-200 ${coach.dark ? '' : 'opacity-0'}`} />
        </>
      )}

      {/* -------- pause */}
      {paused && (
        <div className="absolute inset-0 z-40 grid place-items-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm">
          <div className="panel w-full max-w-sm animate-pop space-y-3 p-5 text-center sm:p-6">
            <h2 className="font-display text-4xl">{t('pause.title')}</h2>
            <button onClick={() => setPaused(false)} className="btn-primary w-full">{t('pause.resume')}</button>
            {coach ? (
              <>
                {coach.state === 'try' && <button onClick={() => coachDoes('again')} className="btn-ghost w-full">{t('tr.retry')}</button>}
                {coach.state !== 'over' && lesson && <button onClick={() => coachDoes('skip')} className="btn-ghost w-full">{t('tr.skip')}</button>}
              </>
            ) : (
              !online && <button onClick={onRestart} className="btn-ghost w-full">{t('pause.restart')}</button>
            )}
            <button onClick={onExit} className="btn-ghost w-full">{online ? t('pause.leaveMatch') : t(config.training === undefined ? 'pause.menu' : 'tr.toMenu')}</button>
            {touch && (
              <div className="space-y-2 pt-1 text-left">
                <div className="grid grid-cols-2 gap-2">
                  {(['arrows', 'wheel'] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => onTouchControls(m)}
                      className={`flex items-center justify-center gap-2 rounded-2xl px-3 py-2.5 text-sm font-bold ring-2 transition ${
                        touchControls === m ? 'bg-white/20 ring-pink-400' : 'bg-white/5 ring-white/10'
                      }`}
                    >
                      {m === 'arrows' ? '◀ ▶' : <Icon id="race" />} {t(m === 'arrows' ? 'settings.touchArrows' : 'settings.touchWheel')}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={onToggleMirrors}
                    className={`grid place-items-center rounded-2xl py-2.5 ring-2 ${mirrors ? 'bg-sky-500/35 ring-sky-300/60' : 'bg-white/5 ring-white/10'}`}
                    aria-label={t('hud.mirrors')}
                  >
                    <Icon id="mirror" className="h-6 w-6" />
                  </button>
                  <button onClick={onToggleSound} className="grid place-items-center rounded-2xl bg-white/5 py-2.5 ring-2 ring-white/10" aria-label={t('settings.sound')}>
                    <Icon id={muted ? 'muted' : 'sound'} className="h-6 w-6" />
                  </button>
                  <FullscreenButton className="grid place-items-center rounded-2xl bg-white/5 py-2.5 text-xl text-white ring-2 ring-white/10" />
                </div>
              </div>
            )}
            <p className="pt-2 text-xs text-white/50">{online ? t('pause.onlineHint') : touch ? t('pause.touchHint') : t('pause.hint')}</p>
          </div>
        </div>
      )}
    </div>
  );
}

const MirrorFrame = forwardRef<HTMLDivElement, { className: string; label?: string }>(function MirrorFrame({ className, label }, ref) {
  // the 3D view is rendered by the engine into this rectangle; the div only draws the frame
  return (
    <div ref={ref} className={`relative rounded-lg ring-[3px] ring-zinc-900/90 shadow-[0_4px_14px_rgba(0,0,0,.5),inset_0_0_0_1px_rgba(255,255,255,.35)] ${className}`}>
      {label && (
        <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-zinc-900/90 px-2 text-[9px] font-extrabold uppercase tracking-widest text-white/70 sm:text-[10px]">
          {label}
        </span>
      )}
    </div>
  );
});

function NetChip({ rtt, conn, rx, tx }: { rtt: number; conn: string; rx: number; tx: number }) {
  const bad = conn !== 'open';
  const tone = bad ? 'bg-amber-500/60 ring-amber-200/70' : rtt < 0 || rtt > 150 ? 'bg-rose-500/45 ring-rose-300/50' : rtt > 60 ? 'bg-amber-400/40 ring-amber-200/50' : 'bg-emerald-500/35 ring-emerald-300/50';
  return (
    <span className={`hud-btn grid w-auto place-items-center rounded-xl px-2 font-mono text-[10px] font-bold ring-1 sm:text-xs ${tone}`} style={{ width: 'auto' }}>
      {bad ? <Icon id="lan" bold className="h-4 w-4" /> : `${Math.max(0, rtt)}ms`}
      {!bad && <span className="hidden font-normal opacity-80 sm:inline">↓{rx}/s ↑{tx}/s</span>}
    </span>
  );
}

/** place (or score), lap / time left, race time, the score and the running combo */
function PlaceBox({ hud, battle, byScore, record }: { hud: HudState; battle: boolean; byScore: boolean; record?: number }) {
  const c = hud.combat;
  return (
    <div data-coach="place" className="w-fit rounded-2xl bg-black/45 px-2.5 py-1.5 ring-1 ring-white/15 sm:px-4 sm:py-2 short:px-2.5 short:py-1">
      {battle ? (
        <div className="flex items-baseline gap-2">
          <span className="font-display text-2xl tabular-nums text-amber-300 sm:text-5xl short:text-3xl">{hud.points}</span>
          <span className="text-xs font-bold uppercase text-white/60">{t('hud.points')}</span>
        </div>
      ) : (
        <div className="flex items-baseline gap-1">
          <span className="font-display text-3xl leading-none text-white sm:text-6xl short:text-3xl">{hud.place}</span>
          <span className="font-display text-base text-white/60 sm:text-2xl short:text-lg">/{hud.total}</span>
          {/* in a combat race the score decides the place: show it right next to it */}
          {byScore && (
            <span className="ml-2 flex items-center gap-1 font-display text-lg tabular-nums text-amber-300 sm:text-2xl short:text-lg">
              <Icon id="star" bold className="h-[.8em] w-[.8em]" /> {hud.points}
            </span>
          )}
        </div>
      )}
      <div className="mt-0.5 flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-white/70 sm:text-sm short:text-[11px]">
        {battle && <Icon id="clock" className="h-[1.15em] w-[1.15em]" />}
        {battle ? fmtTime(hud.timeLeft).slice(0, -3) : t('hud.lap', { lap: hud.lap, laps: hud.laps })}
      </div>
      {!battle && <div className="font-mono text-[11px] text-white/60 sm:text-sm short:text-[11px]">{fmtTime(hud.time)}</div>}
      {!battle && !byScore && (hud.bestLap || record) && (
        <div className="whitespace-nowrap text-[10px] font-bold text-white/60 sm:text-xs short:text-[10px]">
          {t(hud.bestLap ? 'hud.bestLap' : 'hud.record')} <span className="font-mono text-amber-200">{lapText(hud.bestLap || record!)}</span>
        </div>
      )}
      {!byScore && c.abilities && (
        <div className="flex items-center gap-1 font-display text-xs tabular-nums text-amber-200/90 sm:text-sm">
          <Icon id="star" bold className="h-[.9em] w-[.9em]" /> {hud.points}
        </div>
      )}
      {c.combo > 0 && (
        <div key={c.combo} className="mt-1 w-fit animate-pop rounded-full bg-gradient-to-r from-amber-400 to-pink-500 px-2 py-0.5 font-display text-[11px] text-black sm:text-sm">
          {t('hud.combo', { m: c.comboMul.toFixed(1) })}
        </div>
      )}
    </div>
  );
}

/** what just happened: points scored (with the combo), damage taken, pickups */
function Feed({ items, max }: { items: FeedItem[]; max: number }) {
  if (!items.length) return null;
  const tone: Record<FeedItem['tone'], string> = {
    good: 'bg-emerald-500/25 ring-emerald-300/40',
    bad: 'bg-rose-600/35 ring-rose-300/40',
    info: 'bg-sky-500/25 ring-sky-300/40',
  };
  return (
    <div className="flex max-w-[46vw] flex-col gap-1 sm:max-w-xs">
      {items.slice(0, max).map((f, i) => (
        <div
          key={f.id}
          className={`flex w-fit max-w-full animate-slideUp items-center gap-2 rounded-xl px-2 py-0.5 text-xs font-bold text-white ring-1 sm:text-sm ${tone[f.tone]}`}
          style={{ opacity: 1 - i * 0.18 }}
        >
          {f.ability && <AbilityIcon id={f.ability} className="h-5 w-5 shrink-0 sm:h-6 sm:w-6" />}
          {f.pts ? <span className="font-display tabular-nums text-amber-200">+{f.pts}</span> : null}
          <span className="truncate">{f.text}</span>
        </div>
      ))}
    </div>
  );
}

/** a tiny side view of the car's class, in its own colours */
const CAR_PATH: Record<BodyType, string> = {
  f1: 'M1 9 L4 8 L12 7 L15 5 L18 5 L20 7 L27 7 L27 3 L31 3 L31 9 Z',
  gt: 'M2 10 L3 7 L10 6 L13 3 L21 3 L25 6 L30 7 L30 10 Z',
  proto: 'M1 10 L2 8 L11 7 L14 4 L19 4 L22 6 L29 6 L29 3 L31 3 L31 10 Z',
  rally: 'M2 10 L2 7 L8 6 L11 2 L22 2 L25 6 L30 7 L30 10 Z',
  hyper: 'M1 10 L3 8 L12 6 L16 3 L22 4 L31 7 L31 10 Z',
};
function CarIcon({ carId }: { carId: string }) {
  const car = getCar(carId);
  return (
    <svg viewBox="0 0 32 14" className="h-3 w-7 shrink-0" aria-hidden>
      <path d={CAR_PATH[car.body] ?? CAR_PATH.gt} fill={car.color} stroke={car.accent} strokeWidth="0.8" />
      <circle cx="8" cy="10.5" r="2.6" fill="#0b0f17" stroke="#cbd5e1" strokeWidth="0.7" />
      <circle cx="24" cy="10.5" r="2.6" fill="#0b0f17" stroke="#cbd5e1" strokeWidth="0.7" />
    </svg>
  );
}

/** the live leaderboard on the right: place, avatar and name, car, score, health (and shield) */
function Leaderboard({ rows, short, touch }: { rows: StandingRow[]; short: boolean; touch: boolean }) {
  const me = rows.findIndex((r) => r.isPlayer);
  const shown = short ? standingsWindow(rows.length, me, 4, 1) : touch ? standingsWindow(rows.length, me, 6, 2) : standingsWindow(rows.length, me);
  return (
    <div data-coach="list" className={`overflow-hidden rounded-2xl bg-black/55 ring-1 ring-white/10 ${short ? 'w-40' : 'w-48 sm:w-60'}`}>
      {shown.map((i, k) => {
        if (i < 0) {
          return (
            <div key={`gap${k}`} className="px-3 text-center text-xs leading-3 text-white/40">
              ⋯
            </div>
          );
        }
        const s = rows[i];
        const hp = Math.max(0, Math.min(100, s.hp));
        return (
          <div
            key={s.id}
            className={`flex items-center gap-1.5 px-2 ${short ? 'py-0.5 text-[11px]' : 'py-1 text-xs sm:text-sm'} ${
              s.isPlayer ? 'bg-white/20 font-black ring-1 ring-inset ring-amber-300/70' : 'text-white/85'
            }`}
          >
            <span className="w-4 shrink-0 text-right font-display tabular-nums text-white/60">{s.place}</span>
            <span className="shrink-0">{s.avatar ?? '🏎️'}</span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1">
                <span className="truncate" style={{ color: s.isPlayer ? undefined : `color-mix(in srgb, ${s.color} 45%, white)` }}>
                  {s.name}
                </span>
                {s.offline && (
                  <span title={t('hud.offline')} className="text-amber-300">
                    <Icon id="lan" bold className="h-3.5 w-3.5" />
                  </span>
                )}
                {s.finished && <Icon id="flag" className="h-3.5 w-3.5" />}
              </span>
              {/* health, with the shield drawn over it */}
              <span className="relative mt-0.5 block h-1 w-full overflow-hidden rounded-full bg-white/15">
                <span
                  className={`absolute inset-y-0 left-0 rounded-full ${hp > 50 ? 'bg-emerald-400' : hp > 25 ? 'bg-amber-400' : 'bg-rose-500'}`}
                  style={{ width: `${hp}%` }}
                />
                {s.shield > 0 && <span className="absolute inset-y-0 left-0 rounded-full bg-white" style={{ width: `${Math.min(100, s.shield)}%`, height: '50%' }} />}
              </span>
            </span>
            {!short && <CarIcon carId={s.carId} />}
            <span className="w-10 shrink-0 text-right font-display tabular-nums text-amber-300">{s.points}</span>
          </div>
        );
      })}
    </div>
  );
}

/** a rocket is after the player: how far it is and the seconds until it destroys itself */
function LockWarning({ dist, front, left }: { dist: number; front: boolean; left: number }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-red-600/85 px-4 py-1.5 ring-2 ring-white/80 shadow-[0_0_30px_rgba(239,68,68,.8)]">
      <div className="text-center">
        <div className="animate-pulse font-display text-sm text-white sm:text-xl">{t('hud.lock', { d: dist })}</div>
        <div className="text-[11px] font-bold text-white/90 sm:text-sm">{t(front ? 'hud.lockHintFront' : 'hud.lockHint')}</div>
      </div>
      <div data-rocket-in className="w-[2.6em] text-center font-display text-2xl leading-none tabular-nums text-white sm:text-4xl">{left.toFixed(1)}</div>
    </div>
  );
}

/** the player's own rocket is on its way: its countdown */
function OwnRocket({ left }: { left: number }) {
  const full = COMBAT_RULES.SHUNT.LIFE;
  return (
    <div className="flex items-center gap-2 rounded-full bg-black/60 py-1 pl-1.5 pr-3 ring-1 ring-white/25" title={t('hud.rocket')}>
      <AbilityIcon id="shunt" className="h-7 w-7 sm:h-8 sm:w-8" />
      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-white/20 sm:w-28">
        <span className={`block h-full rounded-full ${left <= 3 ? 'bg-rose-400' : 'bg-white'}`} style={{ width: `${Math.min(100, (left / full) * 100)}%` }} />
      </span>
      <span data-rocket-out className={`w-[2.2em] text-right font-display text-lg leading-none tabular-nums sm:text-2xl ${left <= 3 ? 'text-rose-300' : 'text-white'}`}>
        {left.toFixed(1)}
      </span>
    </div>
  );
}

/** speed, gear and the states that change how the car drives */
function Speedo({ hud, touch }: { hud: HudState; touch: boolean }) {
  const c = hud.combat;
  return (
    <div data-coach="speed" className={touch ? 'text-center' : 'text-right'}>
      <div className={`flex items-baseline gap-1 ${touch ? 'justify-center' : 'justify-end'}`}>
        <span data-speed className={`font-display tabular-nums text-outline ${touch ? 'text-3xl short:text-3xl' : 'text-4xl sm:text-6xl short:text-4xl'} ${hud.boost > 0 ? 'text-amber-300' : 'text-white'}`}>
          {hud.speedKmh}
        </span>
        <span className="text-sm font-bold text-white/70">{t('hud.kmh')}</span>
        {hud.phase !== 'intro' && (
          <span className="ml-1 grid h-8 w-8 place-items-center rounded-xl bg-black/50 font-display text-lg text-white ring-1 ring-white/20 sm:h-9 sm:w-9 sm:text-xl" title={t('hud.gear')}>
            {hud.speedKmh < 1 && hud.gear === 1 ? 'N' : hud.gear}
          </span>
        )}
      </div>
      {hud.difficulty === 'impossible' && (
        <div className={`mb-1 text-xs font-black uppercase tracking-wider ${hud.mistakes > 3 ? 'text-rose-400' : 'text-white/80'}`}>
          {t('hud.mistakes', { n: hud.mistakes })}
        </div>
      )}
      <div className={`flex flex-wrap gap-1.5 text-xs font-bold ${touch ? 'justify-center' : 'justify-end'}`}>
        {hud.drift > 0.08 && (
          <span className={`rounded-full px-2 py-0.5 text-black ${hud.drift >= 0.55 ? 'bg-orange-400' : 'bg-white/70'}`}>
            {t('hud.drift', { n: Math.round(hud.drift * 100) })}
          </span>
        )}
        {hud.boost > 0 && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-black">{t('hud.nitro')}</span>}
        {c.shocked && <span className="rounded-full bg-cyan-300 px-2 py-0.5 text-black">{t('hud.shocked')}</span>}
        {c.critical && <span className="animate-pulse rounded-full bg-rose-500 px-2 py-0.5 text-white">{t('hud.critical')}</span>}
      </div>
    </div>
  );
}

/** health and shield bars, the three ability slots, the selected one and its direction */
function CombatBar({
  c,
  touch,
  short,
  bindings,
  pad,
  onSelect,
  hint,
}: {
  c: CombatHud;
  touch: boolean;
  short: boolean;
  bindings: Bindings;
  pad: boolean;
  onSelect: (i: number) => void;
  /** the slot the coach asks for */
  hint: number;
}) {
  const hp = Math.max(0, Math.min(1, c.hp / c.hpMax));
  const sh = c.shieldMax > 0 ? Math.max(0, Math.min(1, c.shield / c.shieldMax)) : 0;
  const sel = c.slots[c.selected] ?? null;
  const key = (a: keyof Bindings['keys']) => (pad ? padLabel(bindings.pad[a]) : bindings.keys[a][0] ? keyLabel(bindings.keys[a][0]) : '—');
  const barW = touch ? (short ? 'w-40' : 'w-44') : 'w-56 sm:w-64';
  return (
    <div className="flex flex-col items-center gap-1">
      {/* health */}
      <div data-coach="health" className={`${barW} rounded-full bg-black/55 p-[3px] ring-1 ring-white/20`} title={t('hud.health')}>
        <div className="relative h-2.5 overflow-hidden rounded-full bg-white/10 sm:h-3">
          <div
            className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-200 ${
              c.disabled > 0 ? 'bg-zinc-500' : hp > 0.5 ? 'bg-gradient-to-r from-emerald-500 to-lime-400' : hp > 0.25 ? 'bg-gradient-to-r from-amber-500 to-yellow-300' : 'animate-pulse bg-gradient-to-r from-rose-600 to-red-400'
            }`}
            style={{ width: `${hp * 100}%` }}
          />
          {sh > 0 && (
            <div
              className={`absolute inset-x-0 top-0 h-1/2 rounded-full ${c.shieldRear ? 'bg-white/70' : 'bg-white shadow-[0_0_8px_#fff]'}`}
              style={{ width: `${sh * 100}%` }}
            />
          )}
        </div>
      </div>
      <div className={`flex ${barW} justify-between px-1 text-[10px] font-bold uppercase tracking-wider text-white/80 sm:text-[11px]`}>
        <span>
          {t('hud.hp')} {Math.ceil(c.hp)}
        </span>
        {c.shield > 0 && (
          <span className="flex items-center gap-1 text-white">
            <AbilityIcon id="shield" className="h-4 w-4" />
            {c.shieldRear ? `${t('hud.rearShield')} ` : ''}
            {Math.ceil(c.shield)}
          </span>
        )}
      </div>

      {/* the three slots */}
      {c.abilities && (
        <div data-coach="slots" className="flex flex-col items-center gap-1">
          <div className="pointer-events-auto mt-1 flex items-end gap-1.5 sm:gap-2">
            {c.slots.map((s, i) => (
              <Slot key={i} slot={s} index={i} selected={i === c.selected} dir={c.dir} touch={touch} onSelect={() => onSelect(i)} hint={i === hint} />
            ))}
          </div>
          {sel && !short && (
            <div className="max-w-[18rem] text-center text-[11px] leading-tight text-white text-outline sm:text-xs">
              <span className="font-black uppercase tracking-wider">
                {abilityName(sel.ability)} · {c.dir > 0 ? `▲ ${t('hud.fwd')}` : `▼ ${t('hud.back')}`}
              </span>
              {!touch && <span className="block text-white/70">{abilityUse(sel.ability, c.dir)}</span>}
            </div>
          )}
          {!touch && (
            <div className="text-[10px] font-bold text-white/55 text-outline sm:text-[11px]">
              {t('hud.keys', { prev: key('slotPrev'), next: key('slotNext'), flip: key('flip'), use: key('use') })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Slot({ slot, index, selected, dir, touch, onSelect, hint }: { slot: SlotHud | null; index: number; selected: boolean; dir: 1 | -1; touch: boolean; onSelect: () => void; hint: boolean }) {
  const info = slot ? ABILITY_INFO[slot.ability] : null;
  const waiting = !!slot && slot.wait > 0.05;
  const size = touch ? 'h-12 w-12 text-2xl short:h-11 short:w-11' : 'h-14 w-14 text-3xl sm:h-16 sm:w-16 sm:text-4xl';
  return (
    <button
      type="button"
      onPointerDown={(e) => {
        // select on touch-down: a tap mid-race must not wait for the click
        e.preventDefault();
        onSelect();
      }}
      title={slot ? `${abilityName(slot.ability)} — ${abilityUse(slot.ability, dir)}${slot.oldest ? ` · ${t('hud.replaceNext')}` : ''}` : t('hud.empty')}
      className={`relative grid ${size} place-items-center rounded-2xl ring-[3px] transition ${
        selected ? 'z-10 scale-110 bg-white/25 ring-yellow-300' : slot ? 'bg-black/45 ring-white/25' : 'border-2 border-dashed border-white/25 bg-black/25 ring-transparent'
      } ${hint ? 'tc-hint' : ''}`}
      style={selected && info ? { boxShadow: `0 0 22px ${info.color}` } : undefined}
    >
      {slot ? <AbilityIcon id={slot.ability} className="h-[82%] w-[82%]" dim={waiting} /> : <span className="text-base text-white/30">{index + 1}</span>}
      {/* recharging: seconds left */}
      {waiting && (
        <span className="absolute inset-0 grid place-items-center rounded-2xl bg-black/45 font-display text-sm text-white">
          {slot!.wait.toFixed(1)}
        </span>
      )}
      {/* an ability with several uses (three bullets): one bar for each use left */}
      {slot && slot.max > 1 && (
        <span data-charges={slot.charges} className="absolute inset-x-1.5 -bottom-1 flex gap-[3px]">
          {Array.from({ length: slot.max }, (_, i) => (
            <span
              key={i}
              className={`h-1.5 flex-1 rounded-full ring-1 ring-black/70 transition sm:h-2 ${i < slot.charges ? '' : 'opacity-40'}`}
              style={i < slot.charges ? { background: info!.color, boxShadow: `0 0 8px ${info!.color}` } : { background: '#27272a' }}
            />
          ))}
        </span>
      )}
      {/* the next pickup replaces this one */}
      {slot?.oldest && (
        <span aria-hidden className="absolute -left-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-zinc-700 ring-2 ring-black/60">
          <svg viewBox="0 0 10 10" className="h-3 w-3" fill="none" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8.3 5 A3.3 3.3 0 1 1 7.1 2.45 M7.4 0.9 V2.7 H5.6" />
          </svg>
        </span>
      )}
      {/* the direction of the selected slot, in the free corner (an SVG arrow: the display font has no arrows) */}
      {selected && slot && (
        <span
          aria-hidden
          className={`absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full ring-2 ring-black/60 ${dir > 0 ? 'bg-emerald-300' : 'bg-violet-300'}`}
        >
          <svg viewBox="0 0 10 10" className="h-3 w-3">
            <path d={dir > 0 ? 'M5 1.2 L9.2 8.4 H0.8 Z' : 'M5 8.8 L9.2 1.6 H0.8 Z'} fill="#0b0b0f" />
          </svg>
        </span>
      )}
    </button>
  );
}

function Toast({ text, id }: { text: string; id: number }) {
  // (a second line: the time of a lap)
  const [head, more] = text.split('\n');
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!id) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), more ? 2600 : 1600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (!visible || !text) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[26%] flex justify-center px-4">
      <span key={id} className="animate-pop rounded-2xl bg-black/50 px-4 py-1.5 text-center font-display text-xl text-white text-outline ring-1 ring-white/20 sm:px-5 sm:py-2 sm:text-4xl short:text-2xl">
        {head}
        {more && <span className="block text-base tabular-nums text-amber-300 sm:text-2xl short:text-lg">{more}</span>}
      </span>
    </div>
  );
}

type Ctl = 'left' | 'right' | 'gas' | 'brake' | 'fireFwd' | 'fireBack';
/** the button on the screen that does it */
const TOUCH_FOR: Partial<Record<Action, Ctl>> = { throttle: 'gas', brake: 'brake', drift: 'brake', left: 'left', right: 'right', useFwd: 'fireFwd', useBack: 'fireBack' };
const CTL_SLOP = 12; // px around a button that still counts as pressing it (fingers are not precise)
/** the wheel turns this far each way (degrees) for full steering lock */
const WHEEL_LOCK = 110;
/** inner part of the wheel where the finger's angle is too unsteady to steer with */
const WHEEL_DEAD_R = 0.2;

/**
 * On-screen controls for phones and tablets. Left: the two ability buttons (use the selected slot
 * ahead / behind) above either ◀ ▶ buttons or a steering wheel; right: ▲ gas above ▼ brake. Brake +
 * steering at speed drifts (there is no separate drift button). The slot itself is chosen by tapping
 * it in the slot bar.
 *
 * One native touch handler for the whole layer tracks every finger separately: any number of controls
 * can be held at once, a finger can slide from one button to another (the wheel keeps its finger until
 * it is lifted), and the browser never turns a press into scrolling, zooming, a long-press menu or
 * text selection.
 */
function TouchControls({ input, mode, slot, fires, hint }: { input: Input; mode: TouchControlsMode; slot: SlotHud | null; /** the two ability buttons are there */ fires: boolean; /** what an exercise needs: these buttons light up */ hint?: readonly Action[] }) {
  const lit = new Set(hint?.map((a) => TOUCH_FOR[a]));
  const layer = useRef<HTMLDivElement>(null);
  const wheelRef = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<ReadonlySet<Ctl>>(new Set());

  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    /** finger → the button it holds; the wheel finger is tracked separately */
    const fingers = new Map<number, Ctl | null>();
    let wheelFinger: number | null = null;
    let lastAngle = 0;
    let rot = 0;
    let spring = 0;
    let shown = '';

    const setWheel = (deg: number) => {
      rot = Math.max(-WHEEL_LOCK, Math.min(WHEEL_LOCK, deg));
      const w = wheelRef.current;
      if (w) w.style.transform = `rotate(${rot.toFixed(1)}deg)`;
      const v = rot / WHEEL_LOCK;
      input.touchSteer = Math.abs(v) < 0.04 ? 0 : v;
    };
    // a released wheel returns to the centre by itself, like a real one
    const springBack = () => {
      cancelAnimationFrame(spring);
      let last = performance.now();
      const step = (now: number) => {
        if (wheelFinger !== null) return;
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        const next = rot * Math.exp(-14 * dt);
        setWheel(Math.abs(next) < 0.5 ? 0 : next);
        if (rot !== 0) spring = requestAnimationFrame(step);
      };
      spring = requestAnimationFrame(step);
    };
    const wheelGeom = () => {
      const w = wheelRef.current;
      if (!w) return null;
      const r = w.getBoundingClientRect();
      return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, rad: r.width / 2 };
    };
    const onWheel = (x: number, y: number) => {
      const g = wheelGeom();
      return !!g && Math.hypot(x - g.cx, y - g.cy) <= g.rad + CTL_SLOP;
    };
    const turnWheel = (x: number, y: number) => {
      const g = wheelGeom();
      if (!g) return;
      const dx = x - g.cx;
      const dy = y - g.cy;
      const a = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (Math.hypot(dx, dy) < g.rad * WHEEL_DEAD_R) {
        lastAngle = a;
        return;
      }
      let d = a - lastAngle;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      lastAngle = a;
      // screen y points down, so a clockwise turn (to the right) makes the angle grow
      setWheel(rot + d);
    };

    const hit = (x: number, y: number): Ctl | null => {
      let best: Ctl | null = null;
      let bestD = Infinity;
      for (const b of el.querySelectorAll<HTMLElement>('[data-ctl]')) {
        const r = b.getBoundingClientRect();
        const dx = Math.max(r.left - x, 0, x - r.right);
        const dy = Math.max(r.top - y, 0, y - r.bottom);
        const d = Math.hypot(dx, dy);
        if (d <= CTL_SLOP && d < bestD) {
          bestD = d;
          best = b.dataset.ctl as Ctl;
        }
      }
      return best;
    };
    const apply = () => {
      const on = new Set<Ctl>();
      for (const c of fingers.values()) if (c) on.add(c);
      const tc = input.touch;
      tc.left = on.has('left');
      tc.right = on.has('right');
      tc.gas = on.has('gas');
      tc.brake = on.has('brake');
      const key = [...on].sort().join();
      if (key !== shown) {
        shown = key;
        setHeld(on);
      }
    };
    const fireDir = (c: Ctl | null): FireDir | 0 => (c === 'fireFwd' ? 1 : c === 'fireBack' ? -1 : 0);
    const press = (id: number, x: number, y: number, start: boolean) => {
      if (id === wheelFinger) {
        turnWheel(x, y);
        return;
      }
      const before = fingers.get(id) ?? null;
      const now = hit(x, y);
      // a new finger on the wheel takes it over (only one hand steers)
      if (!now && start && mode === 'wheel' && wheelFinger === null && onWheel(x, y)) {
        cancelAnimationFrame(spring);
        wheelFinger = id;
        fingers.delete(id);
        const g = wheelGeom()!;
        lastAngle = (Math.atan2(y - g.cy, x - g.cx) * 180) / Math.PI;
        return;
      }
      fingers.set(id, now);
      const dir = fireDir(now);
      if (dir && fireDir(before) !== dir) input.fire(dir);
    };
    const lift = (id: number) => {
      if (id === wheelFinger) {
        wheelFinger = null;
        springBack();
      }
      fingers.delete(id);
    };
    const onTouch = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
      for (const t of Array.from(e.changedTouches)) {
        if (e.type === 'touchend' || e.type === 'touchcancel') lift(t.identifier);
        else press(t.identifier, t.clientX, t.clientY, e.type === 'touchstart');
      }
      // a lost touchend (the system took the finger) must not leave a pedal stuck
      if (e.type !== 'touchmove') {
        const alive = (id: number) => Array.from(e.touches).some((t) => t.identifier === id);
        for (const id of [...fingers.keys()]) if (!alive(id)) fingers.delete(id);
        if (wheelFinger !== null && wheelFinger >= 0 && !alive(wheelFinger)) lift(wheelFinger);
      }
      apply();
    };
    // mouse / pen on touch laptops
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const id = -1 - e.pointerId;
      if (e.type === 'pointerdown') el.setPointerCapture(e.pointerId);
      if (e.type === 'pointerup' || e.type === 'pointercancel') lift(id);
      else if (e.type === 'pointerdown' || e.buttons) press(id, e.clientX, e.clientY, e.type === 'pointerdown');
      apply();
    };
    const release = () => {
      fingers.clear();
      if (wheelFinger !== null) {
        wheelFinger = null;
        springBack();
      }
      apply();
    };
    const opts = { passive: false } as const;
    const touchTypes = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const;
    const pointerTypes = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;
    for (const ty of touchTypes) el.addEventListener(ty, onTouch, opts);
    for (const ty of pointerTypes) el.addEventListener(ty, onPointer);
    const noMenu = (e: Event) => e.preventDefault();
    el.addEventListener('contextmenu', noMenu);
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', release);
    return () => {
      for (const ty of touchTypes) el.removeEventListener(ty, onTouch);
      for (const ty of pointerTypes) el.removeEventListener(ty, onPointer);
      el.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', release);
      cancelAnimationFrame(spring);
      release();
      input.touchSteer = 0;
    };
  }, [input, mode]);

  const ready = !!slot && slot.wait <= 0.05;
  const icon = slot ? <AbilityIcon id={slot.ability} className="h-[1.25em] w-[1.25em]" /> : <span>·</span>;
  const pad = 'grid place-items-center font-display text-white ring-2 shadow-lg transition-transform';
  const btn = (c: Ctl, cls: string, label: ReactNode) => (
    <div data-ctl={c} className={`${pad} ${cls} ${held.has(c) ? 'scale-90 brightness-125 !ring-white/80' : lit.has(c) ? 'tc-hint' : ''}`}>
      {label}
    </div>
  );
  const fire = (c: 'fireFwd' | 'fireBack') => {
    const fwd = c === 'fireFwd';
    return btn(
      c,
      `tc-fire rounded-2xl leading-none ${
        ready
          ? fwd
            ? 'bg-fuchsia-500/60 ring-yellow-200/80 shadow-[0_0_22px_rgba(217,70,239,.75)]'
            : 'bg-violet-600/60 ring-yellow-200/80 shadow-[0_0_22px_rgba(124,58,237,.75)]'
          : 'bg-black/35 opacity-60 ring-white/20'
      }`,
      <span className="flex flex-col items-center gap-1">
        <span className="flex items-center gap-1 text-[clamp(18px,5vmin,28px)]">
          {icon}
          <span className="text-[0.7em]">{fwd ? '▲' : '▼'}</span>
        </span>
        <span className="text-[clamp(9px,2.4vmin,12px)] uppercase tracking-wider">{t(fwd ? 'touch.fireFwd' : 'touch.fireBack')}</span>
      </span>,
    );
  };
  return (
    <div
      ref={layer}
      data-touch-layer
      className="touch-controls absolute inset-x-0 bottom-0 flex touch-none select-none items-end justify-between px-3 pt-3 [gap:var(--tc-gap)] [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))] [padding-left:max(0.75rem,env(safe-area-inset-left))] [padding-right:max(0.75rem,env(safe-area-inset-right))]"
    >
      <div className="flex flex-col items-center [gap:var(--tc-gap)]">
        {fires && (
          <div className={`flex [gap:var(--tc-gap)] ${mode === 'wheel' ? 'tc-fire-row-wheel' : ''}`}>
            {fire('fireBack')}
            {fire('fireFwd')}
          </div>
        )}
        {mode === 'wheel' ? (
          <div ref={wheelRef} data-wheel className={`tc-wheel rounded-full ${lit.has('left') && !held.size ? 'tc-hint' : ''}`}>
            <SteeringWheel />
          </div>
        ) : (
          <div className="flex [gap:var(--tc-gap)]">
            {btn('left', 'tc-arrow rounded-full bg-white/15 ring-white/30 text-[clamp(26px,7vmin,40px)]', '◀')}
            {btn('right', 'tc-arrow rounded-full bg-white/15 ring-white/30 text-[clamp(26px,7vmin,40px)]', '▶')}
          </div>
        )}
      </div>
      <div className="flex flex-col items-center [gap:var(--tc-gap)]">
        {btn(
          'gas',
          'tc-pedal rounded-full bg-emerald-500/55 ring-emerald-200/50',
          <span className="flex flex-col items-center leading-none">
            <span className="text-[clamp(28px,8vmin,46px)]">▲</span>
            <span className="mt-0.5 text-[clamp(10px,2.6vmin,14px)]">{t('touch.gas')}</span>
          </span>,
        )}
        {btn(
          'brake',
          'tc-pedal rounded-full bg-rose-600/55 ring-rose-200/50',
          <span className="flex flex-col items-center leading-none">
            <span className="text-[clamp(28px,8vmin,46px)]">▼</span>
            <span className="mt-0.5 text-[clamp(10px,2.6vmin,14px)]">{t('touch.brake')}</span>
          </span>,
        )}
      </div>
    </div>
  );
}

/** a sporty three-spoke steering wheel (SVG, rotated as a whole by the touch handler) */
function SteeringWheel() {
  return (
    <svg viewBox="-100 -100 200 200" className="h-full w-full drop-shadow-[0_6px_14px_rgba(0,0,0,.55)]" aria-hidden>
      <defs>
        <radialGradient id="sw-rim" cx="0" cy="-30%" r="120%">
          <stop offset="0" stopColor="#4b5563" />
          <stop offset="0.6" stopColor="#1f2937" />
          <stop offset="1" stopColor="#0b0f17" />
        </radialGradient>
        <linearGradient id="sw-hub" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#374151" />
          <stop offset="1" stopColor="#111827" />
        </linearGradient>
      </defs>
      {/* translucent centre so the road stays visible through the wheel */}
      <circle r="84" fill="rgba(15,23,42,.18)" />
      {/* rim with grips */}
      <circle r="84" fill="none" stroke="url(#sw-rim)" strokeWidth="22" />
      <circle r="84" fill="none" stroke="rgba(255,255,255,.18)" strokeWidth="2" strokeDasharray="3 9" />
      <circle r="95" fill="none" stroke="rgba(255,255,255,.25)" strokeWidth="1.5" />
      <circle r="73" fill="none" stroke="rgba(0,0,0,.45)" strokeWidth="1.5" />
      {/* top-centre marker shows how far the wheel is turned */}
      <rect x="-6" y="-96" width="12" height="22" rx="3" fill="#f97316" />
      {/* spokes */}
      <path d="M -74 8 L -22 2 L -18 22 L -70 30 Z" fill="url(#sw-hub)" stroke="rgba(255,255,255,.15)" strokeWidth="1.5" />
      <path d="M 74 8 L 22 2 L 18 22 L 70 30 Z" fill="url(#sw-hub)" stroke="rgba(255,255,255,.15)" strokeWidth="1.5" />
      <path d="M -14 26 L 14 26 L 10 76 L -10 76 Z" fill="url(#sw-hub)" stroke="rgba(255,255,255,.15)" strokeWidth="1.5" />
      {/* hub */}
      <circle r="28" fill="url(#sw-hub)" stroke="rgba(255,255,255,.25)" strokeWidth="2" />
      <circle r="17" fill="#0b0f17" stroke="#f97316" strokeWidth="2.5" />
      <text y="6" textAnchor="middle" fontSize="15" fontWeight="900" fill="#fb923c" fontFamily="Russo One, sans-serif">
        R
      </text>
    </svg>
  );
}
