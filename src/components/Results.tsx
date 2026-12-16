import { useEffect, useState } from 'react';
import { CoinBadge, ScreenShell } from './ui';
import { STORY } from '../data/story';
import { t, useLang } from '../i18n';
import type { RaceResult } from '../game/types';
import type { ProgressGain } from '../App';

interface Props {
  result: RaceResult;
  /** experience the race gave (and a new level) */
  gain?: ProgressGain | null;
  totalCoins: number;
  /** story only: was the level's goal reached */
  passed: boolean | null;
  /** LAN match: "again" returns to the lobby, "menu" leaves the room */
  online?: boolean;
  onAgain: () => void;
  onNext: (() => void) | null;
  onStory: (() => void) | null;
  onMenu: () => void;
  onGarage: () => void;
}

const fmt = (s: number) => {
  const m = Math.floor(s / 60);
  const sec = (s % 60).toFixed(2).padStart(5, '0');
  return `${m}:${sec}`;
};

const MEDAL = ['🥇', '🥈', '🥉'];

export default function Results({ result, gain = null, totalCoins, passed, online = false, onAgain, onNext, onStory, onMenu, onGarage }: Props) {
  useLang();
  /** combat race and score attack: the score decides the places */
  const byScore = result.mode.kind !== 'race';
  const me = result.rows.find((r) => r.isPlayer);
  const [shown, setShown] = useState(0);

  // count-up animation for the coin reward
  useEffect(() => {
    const target = result.playerCoins;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / 1400);
      setShown(Math.round(target * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [result.playerCoins]);

  const place = result.playerPlace;
  const title = place === 1 ? t('res.win') : place <= 3 ? t('res.podium') : t('res.finish');
  const level = result.storyLevel ? STORY[result.storyLevel - 1] : null;

  return (
    <ScreenShell>
      <div className="mx-auto flex min-h-full max-w-3xl flex-col items-center px-4 py-8 sm:px-8 [padding-top:max(2rem,env(safe-area-inset-top))] short:py-4">
        <div className="flex w-full justify-end">
          <CoinBadge coins={totalCoins} />
        </div>
        <div className="mt-2 animate-pop text-6xl sm:text-8xl short:text-5xl">{MEDAL[place - 1] ?? '🏁'}</div>
        <h1 className="mt-2 animate-slideUp bg-gradient-to-b from-yellow-200 to-orange-500 bg-clip-text text-center font-display text-4xl text-transparent sm:text-7xl short:text-4xl">
          {title}
        </h1>
        <p className="mt-1 text-center text-white/60">
          {online && '🌐 '}
          {result.mapName} ·{' '}
          {result.mode.kind === 'battle'
            ? t('res.battle')
            : `${result.mode.kind === 'combat' ? `${t('res.combat')} · ` : ''}${t('res.laps', { n: result.mode.laps })}`}{' '}
          ·{' '}
          {t('res.place', { n: place })}
          {!online && ` · ${t('res.mistakes', { n: result.mistakes })}`}
        </p>

        {level && passed !== null && (
          <div
            className={`mt-5 w-full animate-slideUp rounded-3xl p-4 text-center ring-2 ${
              passed ? 'bg-emerald-500/20 ring-emerald-400' : 'bg-rose-500/15 ring-rose-400'
            }`}
          >
            <div className="font-display text-2xl">{passed ? '✅ ' + t('res.levelDone', { n: level.n }) : '❌ ' + t('res.levelFail', { n: level.n })}</div>
            {!passed && <div className="text-sm text-white/70">{level.duel ? t('res.needWin') : t('res.needPlace', { n: level.needPlace })}</div>}
          </div>
        )}

        <div className="panel mt-6 flex w-full animate-slideUp flex-col items-center gap-1 bg-gradient-to-br from-amber-400/20 to-orange-600/10 p-6">
          <span className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200/80">{t('res.reward')}</span>
          <div className="flex items-center gap-3">
            <span className="grid h-12 w-12 animate-floaty place-items-center rounded-full bg-gradient-to-b from-yellow-300 to-amber-500 text-2xl font-black text-amber-900 shadow-[0_0_30px_rgba(251,191,36,.7)]">
              $
            </span>
            <span className="font-display text-5xl tabular-nums text-amber-200 sm:text-6xl">+{shown}</span>
          </div>
          <span className="text-center text-xs text-white/50">{t('res.rewardHint')}</span>
          {gain && (
            <span className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <span className="rounded-full bg-emerald-400/20 px-3 py-1 text-sm font-black text-emerald-200 ring-1 ring-emerald-300/40">{t('res.xp', { n: gain.xp })}</span>
              {gain.levelUp && <span className="animate-pop rounded-full bg-gradient-to-r from-amber-300 to-pink-500 px-3 py-1 text-sm font-black text-black">{t('res.levelUp', { n: gain.levelUp })}</span>}
            </span>
          )}
        </div>

        {/* a race: the player's score by category (in the combat modes only hits and kills count) */}
        {me?.score && !byScore && (
          <div className="mt-4 grid w-full grid-cols-4 gap-2 text-center">
            {(
              [
                [t('res.racing'), me.score.racing, 'text-sky-300'],
                [t('res.combatPts'), me.score.combat, 'text-rose-300'],
                [t('res.skill'), me.score.skill, 'text-violet-300'],
                [t('res.points'), me.points, 'text-amber-300'],
              ] as const
            ).map(([label, v, tone]) => (
              <div key={label} className="panel px-2 py-2">
                <div className={`font-display text-xl tabular-nums sm:text-2xl ${tone}`}>{Math.round(v)}</div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-white/55">{label}</div>
              </div>
            ))}
          </div>
        )}

        <div className="panel mt-6 w-full overflow-hidden">
          <div className="grid grid-cols-[2.5rem_1fr_auto_auto] gap-x-3 border-b border-white/10 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-white/50">
            <span>#</span>
            <span>{t('res.racer')}</span>
            <span className="text-right">{byScore ? t('res.points') : t('res.time')}</span>
            <span className="w-16 text-right">{t('res.coins')}</span>
          </div>
          {result.rows.map((r, i) => (
            <div
              key={r.name + i}
              style={{ animationDelay: `${200 + Math.min(i, 10) * 90}ms` }}
              className={`grid animate-slideUp grid-cols-[2.5rem_1fr_auto_auto] items-center gap-x-3 px-4 ${result.rows.length > 10 ? 'py-1.5' : 'py-2.5'} ${
                r.isPlayer ? 'bg-white/15' : i % 2 ? 'bg-white/[0.03]' : ''
              }`}
            >
              <span className="font-display text-xl">{MEDAL[r.place - 1] ?? r.place}</span>
              <span className="flex min-w-0 items-center gap-2">
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: r.color }} />
                <span className="min-w-0">
                  <span className={`block truncate ${r.isPlayer ? 'font-black' : 'font-bold'}`}>{r.name}</span>
                  <span className="block truncate text-xs text-white/50">
                    {r.carName} · 🎯 {r.hits}
                  </span>
                </span>
              </span>
              <span className="text-right font-mono text-sm">
                {byScore ? (
                  <b className="font-display text-lg text-amber-300">{r.points}</b>
                ) : r.time !== null ? (
                  <>
                    {fmt(r.time)}
                    <span className="block text-[11px] text-amber-300/80">⭐ {r.points}</span>
                  </>
                ) : (
                  'DNF'
                )}
              </span>
              <span className="w-16 text-right font-bold text-amber-200">+{r.coins}</span>
            </div>
          ))}
        </div>

        <div className="mt-8 grid w-full gap-3 sm:grid-cols-3">
          {onNext ? (
            <button onClick={onNext} className="btn-primary sm:col-span-3">
              {t('res.next')}
            </button>
          ) : null}
          <button onClick={onAgain} className={onNext ? 'btn-ghost' : 'btn-primary'}>
            {online ? t('res.lobby') : t('res.again')}
          </button>
          {online ? null : onStory ? (
            <button onClick={onStory} className="btn-ghost">
              {t('res.story')}
            </button>
          ) : (
            <button onClick={onGarage} className="btn-ghost">
              {t('res.garage')}
            </button>
          )}
          <button onClick={onMenu} className={online ? 'btn-ghost sm:col-span-2' : 'btn-ghost'}>
            {online ? t('res.leave') : t('res.menu')}
          </button>
        </div>
      </div>
    </ScreenShell>
  );
}
