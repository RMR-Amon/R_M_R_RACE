import { forwardRef, useEffect, useRef, useState, type ReactNode } from 'react';
import { Game, type MirrorViews } from '../game/engine';
import { ITEM_INFO, ITEM_LIST, itemName } from '../game/items';
import { t, useLang } from '../i18n';
import type { HudState, ItemType, RaceConfig, RaceResult } from '../game/types';
import type { FireDir, Input } from '../game/input';
import type { TouchControlsMode } from '../store/save';
import { standingsWindow } from '../game/standingsWindow';
import { FullscreenButton } from './ui';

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
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const minimap = useRef<HTMLCanvasElement>(null);
  const mirrorLeft = useRef<HTMLDivElement>(null);
  const mirrorRear = useRef<HTMLDivElement>(null);
  const mirrorRight = useRef<HTMLDivElement>(null);
  const toggleMirrorsRef = useRef(onToggleMirrors);
  toggleMirrorsRef.current = onToggleMirrors;
  const mirrorsRef = useRef(mirrors);
  mirrorsRef.current = mirrors;
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;
  const touch = useIsTouch();
  useLang();

  useEffect(() => {
    const views: MirrorViews = { left: mirrorLeft.current!, rear: mirrorRear.current!, right: mirrorRight.current! };
    const game = new Game(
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
      },
      views,
      mirrorsRef.current,
    );
    gameRef.current = game;
    if (location.search.includes('debug')) (window as unknown as { __game: Game }).__game = game;
    return () => {
      game.dispose();
      gameRef.current = null;
    };
  }, [config]);

  useEffect(() => {
    gameRef.current?.setPaused(paused);
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    gameRef.current?.setMirrors(mirrors);
  }, [mirrors]);

  const battle = config.mode.kind === 'battle';
  const online = !!config.net;
  const netHud = hud?.net ?? null;

  return (
    <div className="relative h-[100dvh] w-full touch-none select-none overflow-hidden bg-black">
      <div ref={host} className="absolute inset-0" />

      {/* -------- top HUD */}
      <div className={`pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2 sm:p-4 [padding-top:max(0.5rem,env(safe-area-inset-top))] ${hud?.phase === 'intro' ? 'invisible' : ''}`}>
        <div className="flex flex-col gap-2">
          {hud && (
            <div className="rounded-2xl bg-black/45 px-2.5 py-1.5 ring-1 ring-white/15 backdrop-blur sm:px-4 sm:py-2 short:px-2.5 short:py-1">
              {battle ? (
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-2xl text-amber-300 sm:text-5xl short:text-3xl">{hud.points}</span>
                  <span className="text-xs font-bold uppercase text-white/60">{t('hud.points')}</span>
                </div>
              ) : (
                <div className="flex items-baseline gap-1">
                  <span className="font-display text-3xl leading-none text-white sm:text-6xl short:text-3xl">{hud.place}</span>
                  <span className="font-display text-base text-white/60 sm:text-2xl short:text-lg">/{hud.total}</span>
                </div>
              )}
              <div className="mt-0.5 text-[11px] font-bold uppercase tracking-wider text-white/70 sm:text-sm short:text-[11px]">
                {battle ? `⏱ ${fmtTime(hud.timeLeft).slice(0, -3)}` : t('hud.lap', { lap: hud.lap, laps: hud.laps })}
              </div>
              {!battle && <div className="font-mono text-[11px] text-white/60 sm:text-sm short:text-[11px]">{fmtTime(hud.time)}</div>}
            </div>
          )}
          {hud && <Standings hud={hud} battle={battle} />}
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
                  className={`hud-btn grid place-items-center rounded-xl text-base ring-1 backdrop-blur ${mirrors ? 'bg-sky-500/40 ring-sky-300/60' : 'bg-black/45 ring-white/15'}`}
                >
                  🪞
                </button>
                <button onClick={onToggleSound} className="hud-btn grid place-items-center rounded-xl bg-black/45 text-base ring-1 ring-white/15 backdrop-blur">
                  {muted ? '🔇' : '🔊'}
                </button>
                <FullscreenButton className="hud-btn grid place-items-center rounded-xl bg-black/45 text-base text-white ring-1 ring-white/15 backdrop-blur" />
              </>
            )}
            <button
              onClick={() => setPaused(true)}
              aria-label={t('pause.title')}
              className={`${touch ? 'tc-pause' : 'hud-btn'} grid place-items-center rounded-xl bg-black/45 text-sm font-black ring-1 ring-white/15 backdrop-blur`}
            >
              ❚❚
            </button>
          </div>
          <div className="rounded-2xl bg-black/35 p-1 ring-1 ring-white/15 backdrop-blur sm:p-1.5">
            <canvas ref={minimap} className="minimap" />
          </div>
        </div>
      </div>

      {/* -------- top centre: rear-view camera + side mirrors, missile warning, item slot */}
      <div className="pointer-events-none absolute left-1/2 top-2 flex -translate-x-1/2 flex-col items-center gap-1.5 sm:top-3 sm:gap-2 [padding-top:env(safe-area-inset-top)]">
        <div className={`flex items-start gap-1.5 sm:gap-2.5 ${mirrors && hud?.phase !== 'intro' ? '' : 'hidden'}`}>
          <MirrorFrame ref={mirrorLeft} className="mirror-side mt-1" />
          <MirrorFrame ref={mirrorRear} label={t('hud.rear')} className="mirror-rear" />
          <MirrorFrame ref={mirrorRight} className="mirror-side mt-1" />
        </div>
        {hud?.incoming && <MissileWarning time={hud.incoming.time} dist={hud.incoming.dist} touch={touch} />}
        {hud && hud.phase !== 'intro' && <ItemSlot hud={hud} touch={touch} onUse={() => gameRef.current?.input.fire()} />}
        {hud?.ownMissile != null && (
          <span className="rounded-full bg-black/55 px-3 py-0.5 font-display text-xs text-white ring-1 ring-white/20 sm:text-sm">
            {t('hud.ownMissile', { s: hud.ownMissile.toFixed(1) })}
          </span>
        )}
      </div>
      {hud?.incoming && (
        <div className="pointer-events-none absolute inset-0 animate-pulse shadow-[inset_0_0_120px_rgba(239,68,68,.55)]" />
      )}

      {/* -------- speedometer */}
      {hud && (
        <div className={`pointer-events-none absolute ${touch ? 'speedo-touch left-1/2 -translate-x-1/2' : 'bottom-5 right-5'} text-right`}>
          <div className="flex items-baseline justify-end gap-1">
            <span className={`font-display text-4xl tabular-nums text-outline sm:text-6xl short:text-4xl ${hud.boost > 0 ? 'text-amber-300' : 'text-white'}`}>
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
              😈 {t('hud.mistakes', { n: hud.mistakes })}
            </div>
          )}
          <div className="flex justify-end gap-1.5 text-xs font-bold">
            {hud.drift > 0.08 && (
              <span className={`rounded-full px-2 py-0.5 text-black ${hud.drift >= 0.55 ? 'bg-orange-400' : 'bg-white/70'}`}>
                {t('hud.drift', { n: Math.round(hud.drift * 100) })}
              </span>
            )}
            {hud.fly > 0 && <span className="rounded-full bg-violet-400 px-2 py-0.5 text-black">{t('hud.fly', { s: Math.ceil(hud.fly) })}</span>}
            {hud.boost > 0 && <span className="rounded-full bg-amber-400 px-2 py-0.5 text-black">{t('hud.nitro')}</span>}
            {hud.shield > 0 && <span className="rounded-full bg-sky-400 px-2 py-0.5 text-black">🛡️ {Math.ceil(hud.shield)}с</span>}
            {hud.frozen && <span className="rounded-full bg-cyan-200 px-2 py-0.5 text-black">{t('hud.frozen')}</span>}
          </div>
        </div>
      )}

      {/* -------- intro: drivers walk to their cars */}
      {hud?.phase === 'intro' && (
        <>
          <div className="pointer-events-none absolute inset-x-0 top-[18%] flex justify-center px-4">
            <span className="animate-pop rounded-2xl bg-black/50 px-5 py-2 text-center font-display text-2xl text-white text-outline ring-1 ring-white/20 backdrop-blur sm:px-6 sm:py-3 sm:text-5xl short:text-3xl">
              {t('hud.ready')}
            </span>
          </div>
          <div className="pointer-events-none absolute inset-x-0 top-0 h-[9vh] bg-black" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[9vh] bg-black" />
          <button
            onClick={() => gameRef.current?.skipIntro()}
            className="btn-ghost absolute bottom-[11vh] right-4 z-10 !py-2 text-sm"
          >
            {t('hud.skip')}
          </button>
        </>
      )}

      {/* -------- countdown + toasts */}
      {hud && hud.phase === 'countdown' && hud.countdown > 0 && (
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
          <span className="animate-pulse rounded-2xl bg-black/55 px-5 py-3 text-center font-display text-xl text-white ring-1 ring-white/20 backdrop-blur sm:text-3xl">
            ⏳ {t('hud.waiting')}
          </span>
        </div>
      )}
      {netHud?.conn === 'reconnecting' && (
        <div className="pointer-events-none absolute inset-x-0 top-[38%] flex justify-center px-4">
          <span className="animate-pulse rounded-2xl bg-amber-500/90 px-4 py-2 text-center font-display text-base text-black ring-2 ring-white/70 sm:text-xl">
            📡 {t('hud.reconnecting')}
          </span>
        </div>
      )}
      {hud?.frozen && <div className="pointer-events-none absolute inset-0 bg-cyan-200/20 shadow-[inset_0_0_120px_rgba(165,243,252,.9)]" />}
      {hud && hud.boost > 0 && <div className="pointer-events-none absolute inset-0 shadow-[inset_0_0_140px_rgba(251,191,36,.35)]" />}

      {/* -------- touch controls */}
      {touch && gameRef.current && (
        <TouchControls
          input={gameRef.current.input}
          mode={touchControls}
          item={hud && !hud.rouletting ? hud.item : null}
          charges={hud?.itemCharges ?? 0}
        />
      )}

      {/* -------- pause */}
      {paused && (
        <div className="absolute inset-0 z-40 grid place-items-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm">
          <div className="panel w-full max-w-sm animate-pop space-y-3 p-5 text-center sm:p-6">
            <h2 className="font-display text-4xl">{t('pause.title')}</h2>
            <button onClick={() => setPaused(false)} className="btn-primary w-full">{t('pause.resume')}</button>
            {!online && <button onClick={onRestart} className="btn-ghost w-full">{t('pause.restart')}</button>}
            <button onClick={onExit} className="btn-ghost w-full">{online ? t('pause.leaveMatch') : t('pause.menu')}</button>
            {touch && (
              <div className="space-y-2 pt-1 text-left">
                <div className="grid grid-cols-2 gap-2">
                  {(['arrows', 'wheel'] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => onTouchControls(m)}
                      className={`rounded-2xl px-3 py-2.5 text-center text-sm font-bold ring-2 transition ${
                        touchControls === m ? 'bg-white/20 ring-pink-400' : 'bg-white/5 ring-white/10'
                      }`}
                    >
                      {m === 'arrows' ? '◀ ▶' : '🛞'} {t(m === 'arrows' ? 'settings.touchArrows' : 'settings.touchWheel')}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={onToggleMirrors}
                    className={`rounded-2xl py-2.5 text-xl ring-2 ${mirrors ? 'bg-sky-500/35 ring-sky-300/60' : 'bg-white/5 ring-white/10'}`}
                    aria-label={t('hud.mirrors')}
                  >
                    🪞
                  </button>
                  <button onClick={onToggleSound} className="rounded-2xl bg-white/5 py-2.5 text-xl ring-2 ring-white/10" aria-label="sound">
                    {muted ? '🔇' : '🔊'}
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
    <span className={`hud-btn grid w-auto place-items-center rounded-xl px-2 font-mono text-[10px] font-bold ring-1 backdrop-blur sm:text-xs ${tone}`} style={{ width: 'auto' }}>
      {bad ? '📡' : `${Math.max(0, rtt)}ms`}
      {!bad && <span className="hidden font-normal opacity-80 sm:inline">↓{rx}/s ↑{tx}/s</span>}
    </span>
  );
}

function MissileWarning({ time, dist, touch }: { time: number; dist: number; touch: boolean }) {
  return (
    <div className="animate-pulse rounded-2xl bg-red-600/85 px-4 py-1.5 text-center ring-2 ring-white/80 shadow-[0_0_30px_rgba(239,68,68,.8)]">
      <div className="font-display text-sm text-white sm:text-xl">{t('hud.incoming')}</div>
      <div className="text-[11px] font-bold text-white/90 sm:text-sm">
        {t(touch ? 'hud.incomingSub' : 'hud.incomingSubKb', { d: dist, s: time.toFixed(1) })}
      </div>
    </div>
  );
}

function Standings({ hud, battle }: { hud: HudState; battle: boolean }) {
  const rows = hud.standings;
  const shown = standingsWindow(
    rows.length,
    rows.findIndex((r) => r.isPlayer),
  );
  return (
    <div className="hidden w-44 overflow-hidden rounded-2xl bg-black/40 ring-1 ring-white/10 backdrop-blur sm:block short:hidden">
      {shown.map((i, k) => {
        if (i < 0) {
          return (
            <div key={`gap${k}`} className="px-3 text-center text-xs leading-3 text-white/40">
              ⋯
            </div>
          );
        }
        const s = rows[i];
        return (
        <div
          key={s.id}
          className={`flex items-center gap-2 px-3 py-1 text-sm ${s.isPlayer ? 'bg-white/20 font-black' : 'text-white/80'}`}
        >
          <span className="w-5 font-display tabular-nums text-white/60">{s.place}</span>
          <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/50" style={{ background: s.color }} />
          <span className="flex-1 truncate">{s.name}</span>
          {s.offline && <span title={t('hud.offline')}>📡</span>}
          {battle ? <span className="font-display text-amber-300">{s.points}</span> : s.finished ? <span>🏁</span> : null}
        </div>
        );
      })}
    </div>
  );
}

function ItemSlot({ hud, touch, onUse }: { hud: HudState; touch: boolean; onUse: () => void }) {
  const [spinIdx, setSpinIdx] = useState(0);
  useEffect(() => {
    if (!hud.rouletting) return;
    const t = setInterval(() => setSpinIdx((i) => (i + 1) % ITEM_LIST.length), 70);
    return () => clearInterval(t);
  }, [hud.rouletting]);

  const shown = hud.rouletting ? ITEM_LIST[spinIdx] : hud.item;
  const info = shown ? ITEM_INFO[shown] : null;
  const ready = !!hud.item && !hud.rouletting;

  return (
    <div className={touch ? 'pointer-events-none' : 'pointer-events-auto'}>
      <button
        onClick={onUse}
        className={`item-slot relative grid place-items-center rounded-2xl ring-[3px] backdrop-blur transition ${
          ready ? 'animate-pulse bg-white/25 ring-yellow-300' : 'bg-black/40 ring-white/20'
        }`}
        style={ready && info ? { boxShadow: `0 0 30px ${info.color}` } : undefined}
      >
        {info ? <span className={hud.rouletting ? 'scale-90 opacity-80' : 'animate-pop'}>{info.icon}</span> : <span className="text-2xl text-white/30">?</span>}
        {hud.item === 'ice' && ready && (
          <span className="absolute -bottom-2 -right-2 grid h-7 w-7 place-items-center rounded-full bg-cyan-400 font-display text-sm text-black ring-2 ring-white">
            {hud.itemCharges}
          </span>
        )}
      </button>
      {ready && info && (
        <div className="mt-1 text-center text-[10px] font-extrabold uppercase tracking-wider text-white text-outline sm:text-xs">
          {shown && itemName(shown)}
          {!touch && <span className="text-white/60"> · {t('hud.space')}</span>}
        </div>
      )}
    </div>
  );
}

function Toast({ text, id }: { text: string; id: number }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!id) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 1600);
    return () => clearTimeout(t);
  }, [id]);
  if (!visible || !text) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[26%] flex justify-center px-4">
      <span key={id} className="animate-pop rounded-2xl bg-black/50 px-4 py-1.5 text-center font-display text-xl text-white text-outline ring-1 ring-white/20 backdrop-blur sm:px-5 sm:py-2 sm:text-4xl short:text-2xl">
        {text}
      </span>
    </div>
  );
}

type Ctl = 'left' | 'right' | 'gas' | 'brake' | 'fireFwd' | 'fireBack';
const CTL_SLOP = 12; // px around a button that still counts as pressing it (fingers are not precise)
/** the wheel turns this far each way (degrees) for full steering lock */
const WHEEL_LOCK = 110;
/** inner part of the wheel where the finger's angle is too unsteady to steer with */
const WHEEL_DEAD_R = 0.2;

/**
 * On-screen controls for phones and tablets. Left: the two weapon buttons (fire ahead / fire back)
 * above either ◀ ▶ buttons or a steering wheel; right: ▲ gas above ▼ brake. Brake + steering at speed
 * drifts (there is no separate drift button).
 *
 * One native touch handler for the whole layer tracks every finger separately: any number of controls
 * can be held at once, a finger can slide from one button to another (the wheel keeps its finger until
 * it is lifted), and the browser never turns a press into scrolling, zooming, a long-press menu or
 * text selection.
 */
function TouchControls({ input, mode, item, charges }: { input: Input; mode: TouchControlsMode; item: ItemType | null; charges: number }) {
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

  const ready = !!item;
  const icon = item ? ITEM_INFO[item].icon : '🎯';
  const aimed = item === 'missile' || item === 'ice';
  const pad = 'grid place-items-center font-display text-white ring-2 backdrop-blur-md shadow-lg transition-transform';
  const btn = (c: Ctl, cls: string, label: ReactNode) => (
    <div data-ctl={c} className={`${pad} ${cls} ${held.has(c) ? 'scale-90 brightness-125 !ring-white/80' : ''}`}>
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
          <span className={ready && !aimed && !fwd ? 'opacity-60' : ''}>{icon}</span>
          <span className="text-[0.7em]">{fwd ? '▲' : '▼'}</span>
          {item === 'ice' && <span className="rounded-full bg-cyan-300 px-1.5 text-[0.55em] text-black">{charges}</span>}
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
        <div className={`flex [gap:var(--tc-gap)] ${mode === 'wheel' ? 'tc-fire-row-wheel' : ''}`}>
          {fire('fireBack')}
          {fire('fireFwd')}
        </div>
        {mode === 'wheel' ? (
          <div ref={wheelRef} data-wheel className="tc-wheel">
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
