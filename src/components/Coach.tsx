/**
 * What the player sees of the coach (src/game/coach.ts): the card he talks from while the time stands still,
 * the light on the part of the screen he means, the task while it is tried, and the end of a chapter.
 * A key in a text (`[throttle]`) becomes the key, the gamepad button or the button on the screen that this
 * player really has.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Icon from './Icon';
import TierBadge from './TierBadge';
import { SEASON_IDS, SEASON_INFO, seasonName } from '../data/seasons';
import { CHAPTERS, CHAPTER_COINS, EXAM, TOUR, type CoachHud, type LessonId, type ScreenPart } from '../data/training';
import { keyLabel, padLabel, type Action, type Bindings } from '../game/bindings';
import { t, type TKey } from '../i18n';
import type { TouchControlsMode } from '../store/save';

/** what the player drives with, for the names of the buttons */
export interface Device {
  kind: 'keys' | 'pad' | 'touch';
  bindings: Bindings;
  steering: TouchControlsMode;
}

/** what is pressed in an exercise: named beside the task; on a touch screen these buttons light up */
export const LESSON_KEYS: Partial<Record<LessonId, readonly Action[]>> = {
  gas: ['throttle'],
  steer: ['left', 'right'],
  brake: ['brake'],
  back: ['brake'],
  drift: ['left', 'right', 'drift'],
  slots: ['slotPrev', 'slotNext'],
  nitro: ['useFwd', 'useBack'],
  bolt: ['useFwd'],
  shunt: ['useFwd'],
  mine: ['useBack'],
  barge: ['useFwd'],
  shock: ['useFwd'],
  shield: ['useFwd'],
  dodge: ['left', 'right', 'drift'],
  repair: ['useFwd'],
};
/** these lessons are explained differently when there are buttons on the screen */
const TOUCH_TEXT: readonly string[] = ['drift', 'slots', 'nitro'];

/** the part of the screen a lesson is about */
export function partOf(c: CoachHud): ScreenPart | null {
  if (c.state !== 'read') return null;
  if (c.lesson === 'hud') return TOUR[c.page] ?? null;
  return c.lesson === 'slots' || c.lesson === 'nitro' ? 'slots' : c.lesson === 'repair' ? 'health' : null;
}

// (the keys of the lessons' texts are put together here; a missing one would show its own name)
const say = (key: string, params?: Record<string, string | number>) => t(key as TKey, params);
const has = (key: string) => say(key) !== key;

const TURN = { up: 0, right: 90, down: 180, left: 270 } as const;
function Arrow({ to }: { to: keyof typeof TURN }) {
  return (
    <svg viewBox="0 0 10 10" className="h-[.75em] w-[.75em] shrink-0" style={{ rotate: `${TURN[to]}deg` }} aria-hidden>
      <path d="M5 1.2 9.2 8.4H.8Z" fill="currentColor" />
    </svg>
  );
}

/** a button as this player has it */
function buttonName(a: Action, d: Device): ReactNode {
  if (d.kind === 'touch') {
    const wheel = d.steering === 'wheel';
    switch (a) {
      case 'throttle':
        return <><Arrow to="up" /> {t('touch.gas')}</>;
      case 'brake':
      case 'drift':
        return <><Arrow to="down" /> {t('touch.brake')}</>;
      case 'left':
      case 'right':
        return wheel ? <><Icon id="race" className={`h-[1.15em] w-[1.15em] ${a === 'left' ? '-rotate-45' : 'rotate-45'}`} bold /> <Arrow to={a} /></> : <Arrow to={a} />;
      case 'useFwd':
        return <><Arrow to="up" /> {t('touch.fireFwd')}</>;
      case 'useBack':
        return <><Arrow to="down" /> {t('touch.fireBack')}</>;
    }
  }
  if (d.kind === 'pad' && d.bindings.pad[a] >= 0) return padLabel(d.bindings.pad[a]);
  const code = d.bindings.keys[a][0];
  if (!code) return '—';
  const arrow = /^Arrow(Up|Down|Left|Right)$/.exec(code);
  return arrow ? <Arrow to={arrow[1].toLowerCase() as keyof typeof TURN} /> : keyLabel(code);
}

function Cap({ children, small }: { children: ReactNode; small?: boolean }) {
  return (
    <kbd className={`mx-[.15em] inline-flex items-center justify-center gap-[.25em] whitespace-nowrap rounded-md bg-gradient-to-b from-white to-[#ddd8ee] align-middle font-display leading-none text-ink shadow-[0_2px_0_#8f88ad,0_3px_6px_rgba(0,0,0,.45)] ${small ? 'h-6 min-w-[1.5rem] px-1.5 text-xs' : 'h-[1.6em] min-w-[1.6em] px-[.4em] text-[.82em]'}`}>
      {children}
    </kbd>
  );
}

/** a text of the coach with the buttons of this player in it */
function Words({ text, device }: { text: string; device: Device }) {
  return <>{text.split(/\[(\w+)\]/).map((x, i) => (i % 2 ? <Cap key={i}>{buttonName(x as Action, device)}</Cap> : x))}</>;
}

/** light on one part of the screen; `dim`: everything else gets dark */
function Spot({ part, dim }: { part: ScreenPart; dim: boolean }) {
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => {
    let raf = 0;
    const look = () => {
      raf = requestAnimationFrame(look);
      const r = document.querySelector(`[data-coach="${part}"]`)?.getBoundingClientRect();
      const now = r && r.width > 4 ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null;
      setBox((b) => (b?.x === now?.x && b?.y === now?.y && b?.w === now?.w && b?.h === now?.h ? b : now));
    };
    look();
    return () => cancelAnimationFrame(raf);
  }, [part]);
  if (!box) return dim ? <div className="pointer-events-none absolute inset-0 bg-ink/65" /> : null;
  const pad = 9;
  return (
    <div
      data-spot={part}
      className="coach-spot pointer-events-none absolute rounded-2xl"
      style={{ left: box.x - pad, top: box.y - pad, width: box.w + pad * 2, height: box.h + pad * 2, boxShadow: dim ? '0 0 0 200vmax rgba(8, 6, 24, .68)' : undefined }}
    />
  );
}

/** how far the chapter has come: one mark for every lesson */
function Steps({ coach, all = false }: { coach: CoachHud; all?: boolean }) {
  return (
    <span className="flex gap-1" aria-hidden>
      {Array.from({ length: coach.of }, (_, i) => (
        <span key={i} className={`h-1.5 w-3 -skew-x-12 sm:w-5 ${all || i < coach.n ? 'bg-brand-400' : i === coach.n ? 'bg-white' : 'bg-white/20'}`} />
      ))}
    </span>
  );
}

const MODE_PICTURE = {
  race: new URL('../assets/info/race.webp', import.meta.url).href,
  combat: new URL('../assets/info/combat.webp', import.meta.url).href,
  battle: new URL('../assets/info/battle.webp', import.meta.url).href,
};

/** the words before the last race have nothing to point at on the road: a small picture says the same */
function Figure({ lesson }: { lesson: LessonId }) {
  const box = 'flex items-center gap-2.5 rounded-xl bg-white/[0.07] px-3 py-2 ring-1 ring-white/10 short:py-1.5';
  if (lesson === 'modes')
    return (
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {(['race', 'combat', 'battle'] as const).map((m) => (
          <div key={m} className="relative aspect-[16/9] overflow-hidden rounded-xl ring-1 ring-white/15 short:aspect-[16/6]">
            <img src={MODE_PICTURE[m]} alt="" draggable={false} className="h-full w-full object-cover" />
            <span className="absolute inset-0 bg-gradient-to-t from-ink/90 to-transparent" />
            <span className="absolute inset-x-2 bottom-1.5 flex items-center gap-1.5 font-display text-[11px] leading-tight sm:text-sm">
              <Icon id={m === 'race' ? 'flag' : m === 'combat' ? 'target' : 'swords'} className="hidden h-4 w-4 text-brand-300 sm:block" />
              {t(`mode.${m}`)}
            </span>
          </div>
        ))}
      </div>
    );
  if (lesson === 'points')
    return (
      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        {([['target', 1, 'tr.hit'], ['warn', 3, 'tr.kill']] as const).map(([icon, n, key]) => (
          <div key={key} className={box}>
            <Icon id={icon} className="h-6 w-6 text-brand-300" />
            <span className="min-w-0 flex-1 text-sm font-bold leading-tight sm:text-base">{t(key)}</span>
            <span className="font-display text-2xl tabular-nums text-amber-300 sm:text-3xl">+{n}</span>
          </div>
        ))}
      </div>
    );
  if (lesson === 'weather')
    return (
      <div className="grid grid-cols-4 gap-1.5 sm:gap-3">
        {SEASON_IDS.map((s) => (
          <div key={s} className={`grid place-items-center gap-1 rounded-xl bg-gradient-to-br py-2 text-center font-display text-[11px] text-ink sm:py-3 sm:text-sm short:grid-flow-col short:justify-center short:gap-2 short:py-1.5 ${SEASON_INFO[s].gradient}`}>
            <Icon id={s} bold className="h-6 w-6 sm:h-8 sm:w-8 short:h-5 short:w-5" />
            {seasonName(s)}
          </div>
        ))}
      </div>
    );
  if (lesson === 'reward')
    return (
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <span className={`${box} font-display text-lg text-amber-200`}>
          <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-b from-yellow-300 to-amber-500 text-sm font-black text-amber-900">$</span>+120
        </span>
        <span className={`${box} font-display text-lg text-emerald-200`}>{t('res.xp', { n: 45 })}</span>
        <span className={box}>
          {(['bronze', 'silver', 'gold', 'legend'] as const).map((x) => (
            <TierBadge key={x} tier={x} className="h-7 w-7" />
          ))}
        </span>
      </div>
    );
  return null;
}

interface TalkProps {
  coach: CoachHud;
  device: Device;
  /** the chapter that has just been finished brought coins (only the first time) */
  prize: boolean;
  onNext: () => void;
  onSkip: () => void;
  /** to the list of chapters */
  onLeave: () => void;
  /** the pause menu is open: keys belong to it */
  paused: boolean;
}

/** the time stands still: the coach explains, or the chapter is finished */
export function CoachTalk({ coach, device, prize, onNext, onSkip, onLeave, paused }: TalkProps) {
  const next = useRef(onNext);
  next.current = onNext;
  const open = (coach.state === 'read' || coach.state === 'over') && !paused;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
      e.preventDefault();
      if (!e.repeat) next.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const part = partOf(coach);
  const chapter = CHAPTERS[coach.chapter];
  const l = coach.lesson;
  // the card keeps away from what it speaks about
  const high = part === 'speed' || part === 'health' || part === 'slots';
  const title = say(`tr.${l}.t`);
  const touch = device.kind === 'touch';
  const text =
    l === 'hud'
      ? say(`tr.hud.${part}${part === 'mirrors' && touch ? 'M' : ''}`)
      : say(`tr.${l}.${touch && TOUCH_TEXT.includes(l) ? 'm' : 'x'}`);
  const last = coach.chapter === EXAM && coach.n === coach.of - 1;
  // (a button that was clicked does not keep the keyboard: the key that fires would press it again)
  const keep = { onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault() };

  return (
    <>
      {coach.state === 'read' && (
        <div data-coach-card={l} className={`pointer-events-none absolute inset-0 z-30 flex justify-center safe-all ${high ? 'items-start' : 'items-end'}`}>
          {part ? <Spot part={part} dim={l === 'hud' || l === 'slots'} /> : <div className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/10 to-ink/25" />}
          <section
            key={`${coach.chapter}${l}${coach.page}`}
            role="dialog"
            aria-label={title}
            className="pointer-events-auto relative w-full max-w-2xl animate-slideUp overflow-hidden rounded-3xl bg-ink-2/95 px-4 pb-4 pt-5 shadow-[0_24px_60px_rgba(0,0,0,.6)] ring-1 ring-white/15 sm:mb-4 sm:px-7 sm:pb-6 sm:pt-7 short:mb-0 short:max-w-3xl short:px-5 short:pb-3.5 short:pt-4"
          >
            <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-orange-400 via-rose-500 to-brand-700" aria-hidden />
            <div className="flex items-center justify-between gap-3">
              <span className="kicker min-w-0 truncate">
                {t('tr.lesson', { n: coach.n + 1, of: coach.of })}
                <span className="hidden sm:inline"> · {say(`tr.${chapter.id}`)}</span>
              </span>
              <Steps coach={coach} />
            </div>
            <h2 className="mt-1.5 font-display text-2xl uppercase leading-tight sm:text-4xl short:mt-1 short:text-2xl">
              {title}
              {l === 'hud' && (
                <span className="ml-2 font-display text-sm tabular-nums text-white/45 sm:text-lg">
                  {coach.page + 1}/{TOUR.length}
                </span>
              )}
            </h2>
            <p className="mt-2 text-[15px] leading-relaxed text-white/90 sm:text-lg sm:leading-relaxed short:mt-1 short:text-sm short:leading-relaxed">
              <Words text={text} device={device} />
            </p>
            {coach.chapter === EXAM && !last && (
              <div className="mt-3 sm:mt-4 short:mt-2">
                <Figure lesson={l} />
              </div>
            )}
            {coach.task && (
              <p className="mt-3 flex items-center gap-2.5 rounded-xl bg-white/[0.07] px-3 py-2 text-sm font-bold ring-1 ring-white/10 sm:mt-4 sm:text-base short:mt-2 short:py-1.5 short:text-sm">
                <Icon id="target" className="h-5 w-5 text-brand-300" />
                <span>
                  <span className="text-brand-200">{t('tr.task')}:</span> {say(`tr.${l}.g`)}
                </span>
              </p>
            )}
            <div className="mt-4 flex items-center justify-between gap-3 sm:mt-5 short:mt-2.5">
              <button {...keep} onClick={onSkip} data-coach-skip className="-ml-2 rounded-lg px-2 py-2 text-left text-sm font-bold text-white/55 transition hover:text-white">
                {coach.chapter === EXAM ? '' : t('tr.skip')}
              </button>
              <button {...keep} onClick={onNext} data-coach-next className="btn-primary shrink-0 short:!py-2 short:!text-base">
                {last ? t('tr.toStart') : coach.task ? t('tr.try') : t('tr.next')}
                <Icon id="next" bold className="h-5 w-5" />
              </button>
            </div>
          </section>
        </div>
      )}

      {coach.state === 'over' && (
        <div data-coach-over={chapter.id} className="absolute inset-0 z-30 grid animate-fadeIn place-items-center overflow-y-auto bg-ink/75 safe-all">
          <section className="relative w-full max-w-md animate-pop overflow-hidden rounded-3xl bg-ink-2 p-6 text-center shadow-[0_24px_60px_rgba(0,0,0,.6)] ring-1 ring-white/15 sm:p-8 short:p-4">
            <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-orange-400 via-rose-500 to-brand-700" aria-hidden />
            <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-emerald-400 text-ink shadow-[0_0_40px_rgba(52,211,153,.6)] sm:h-20 sm:w-20 short:h-12 short:w-12">
              <Icon id="check" bold className="h-9 w-9 sm:h-11 sm:w-11 short:h-7 short:w-7" />
            </span>
            <h2 className="mt-4 font-display text-2xl leading-tight sm:text-3xl short:mt-2 short:text-xl">{t('tr.chapterDone', { name: say(`tr.${chapter.id}`) })}</h2>
            {prize && (
              <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-amber-400/15 py-1.5 pl-1.5 pr-4 font-display text-lg text-amber-200 ring-1 ring-amber-300/40 short:mt-2 short:py-1">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-b from-yellow-300 to-amber-500 text-sm font-black text-amber-900">$</span>
                {t('tr.prize', { n: CHAPTER_COINS })}
              </p>
            )}
            <div className="mt-5 space-y-2.5 short:mt-3 short:space-y-2">
              <button {...keep} onClick={onNext} data-coach-next className="btn-primary w-full short:!py-2">
                {t('tr.nextChapter', { name: say(`tr.${CHAPTERS[coach.chapter + 1]?.id ?? 'exam'}`) })}
              </button>
              <button {...keep} onClick={onLeave} data-coach-leave className="btn-ghost w-full short:!py-1.5">
                {t('tr.toMenu')}
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

/** the exercise runs: what to do, how much of it is done, and why the last try did not count */
export function CoachTask({ coach, device, onAgain, onSkip }: { coach: CoachHud; device: Device; onAgain: () => void; onSkip: () => void }) {
  const l = coach.lesson;
  const keys = device.kind === 'touch' ? null : LESSON_KEYS[l];
  const why = has(`tr.${l}.a`) ? `tr.${l}.a` : 'tr.again';
  const small = 'pointer-events-auto grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/10 text-white/80 ring-1 ring-white/10 transition hover:bg-white/20 hover:text-white sm:h-9 sm:w-9';
  return (
    <section
      key={l}
      data-coach-task={l}
      aria-live="polite"
      className="w-[min(40rem,calc(100vw-7.2rem))] animate-slideUp self-start overflow-hidden rounded-2xl bg-ink-2/85 ring-1 ring-white/20 sm:w-auto sm:min-w-[25rem] sm:self-center short:w-auto short:min-w-[18rem] short:self-center [margin-left:0.5rem] sm:[margin-left:0] short:[margin-left:0]"
    >
      <div className="flex items-center gap-2.5 px-3 py-2 sm:gap-3 sm:px-4 short:py-1.5">
        <Icon id="target" className="hidden h-6 w-6 text-brand-300 sm:block" />
        <div className="min-w-0 flex-1">
          <div className="font-display text-sm leading-snug sm:text-lg short:text-sm">{say(`tr.${l}.g`)}</div>
          {coach.failed && <div className="mt-0.5 text-xs font-bold text-amber-300 sm:text-sm short:text-xs">{say(why)}</div>}
        </div>
        {coach.count && (
          <span className="shrink-0 font-display text-lg tabular-nums text-white sm:text-2xl">
            {coach.count[0]}
            <span className="text-white/45">/{coach.count[1]}</span>
          </span>
        )}
        {keys && (
          <span className="hidden shrink-0 items-center sm:flex">
            {keys.map((a) => (
              <Cap key={a} small>
                {buttonName(a, device)}
              </Cap>
            ))}
          </span>
        )}
        <span className="flex shrink-0 gap-1.5">
          <button onMouseDown={(e) => e.preventDefault()} onClick={onAgain} className={small} title={t('tr.retry')} aria-label={t('tr.retry')}>
            <Icon id="refresh" className="h-4 w-4" />
          </button>
          <button onMouseDown={(e) => e.preventDefault()} onClick={onSkip} className={small} title={t('tr.skip')} aria-label={t('tr.skip')}>
            <Icon id="next" className="h-4 w-4" />
          </button>
        </span>
      </div>
      <div className="h-1.5 bg-white/10">
        <div className="h-full origin-left bg-gradient-to-r from-orange-400 to-rose-500 transition-transform duration-150" style={{ transform: `scaleX(${coach.share})` }} />
      </div>
    </section>
  );
}

/** it worked */
export function CoachPraise({ lesson }: { lesson: LessonId }) {
  return (
    <div data-coach-done={lesson} className="pointer-events-none absolute inset-x-0 top-[24%] z-20 flex justify-center px-4">
      <span className="flex animate-pop items-center gap-3 rounded-full bg-emerald-500/90 py-2 pl-2 pr-6 font-display text-2xl text-white shadow-[0_0_60px_rgba(52,211,153,.55)] ring-2 ring-white/70 sm:gap-4 sm:py-3 sm:pl-3 sm:pr-9 sm:text-5xl short:py-1.5 short:text-2xl">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-white text-emerald-600 sm:h-16 sm:w-16 short:h-9 short:w-9">
          <Icon id="check" bold className="h-6 w-6 sm:h-10 sm:w-10 short:h-6 short:w-6" />
        </span>
        {t('tr.great')}
      </span>
    </div>
  );
}
