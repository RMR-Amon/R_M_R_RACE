import { useEffect, useState, type ReactNode } from 'react';
import Icon, { type IconId } from './Icon';
import { PlacePhoto } from './MapCard';
import TierBadge, { tierName } from './TierBadge';
import { CoinBadge, Page, ScreenShell } from './ui';
import { ratedLevelName, ratedValue } from './Rating';
import { MODE_ICON } from './match';
import { getMap, seasonFor } from '../data/maps';
import { seasonName } from '../data/seasons';
import { STORY } from '../data/story';
import { isTime, nextTier, parseBoard, tierOf } from '../data/rating';
import { useRating, type RatingHome } from '../net/rating';
import { fmtNum, t, useLang } from '../i18n';
import type { RaceConfig, RaceResult, ResultRow } from '../game/types';
import type { ProgressGain } from '../App';

interface Props {
  result: RaceResult;
  config: RaceConfig;
  /** experience the race gave (and a new level), results for the rating */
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

/** the colours of the first three places */
const METAL = ['from-yellow-200 to-amber-500', 'from-white to-slate-400', 'from-orange-200 to-orange-700'];

/** a button of the lower row: on phones only the main one keeps its words */
function FootButton({ icon, label, main, onClick }: { icon: IconId; label: string; main?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} title={label} className={`${main ? 'btn-primary' : 'btn-ghost'} !px-4 !py-2.5 !text-sm sm:!px-6 sm:!text-base`}>
      <Icon id={icon} className="h-5 w-5" />
      <span className={main ? '' : 'hidden sm:inline'}>{label}</span>
    </button>
  );
}

export default function Results({ result, config, gain = null, totalCoins, passed, online = false, onAgain, onNext, onStory, onMenu, onGarage }: Props) {
  useLang();
  /** combat race and score attack: the score decides the places */
  const byScore = result.mode.kind !== 'race';
  const me = result.rows.find((r) => r.isPlayer);
  const place = result.playerPlace;
  const title = place === 1 ? t('res.win') : place <= 3 ? t('res.podium') : t('res.finish');
  const level = result.storyLevel ? STORY[result.storyLevel - 1] : null;
  const theme = config.mode.kind === 'battle' ? config.theme : getMap(config.mapId).theme;
  const season = seasonFor(config.mapId, config.theme, config.season);
  const details = [
    t(`mode.${config.mode.kind}`),
    config.mode.kind === 'battle' ? t('setup.min', { n: Math.round(config.mode.duration / 60) }) : t('res.laps', { n: config.mode.laps }),
    seasonName(season),
    ...(online ? [t('rt.mp')] : [t(`diff.${config.difficulty}`), ...(byScore ? [] : [t('res.mistakes', { n: result.mistakes })])]),
  ];

  return (
    <ScreenShell
      foot={
        <div className="flex items-center gap-2 sm:gap-3">
          <FootButton icon="back" label={online ? t('res.leave') : t('res.menu')} onClick={onMenu} />
          {!online && (onStory ? <FootButton icon="story" label={t('res.story')} onClick={onStory} /> : <FootButton icon="garage" label={t('res.garage')} onClick={onGarage} />)}
          <span className="flex-1" />
          <FootButton icon={online ? 'users' : 'refresh'} label={online ? t('res.lobby') : t('res.again')} main={!onNext} onClick={onAgain} />
          {onNext && <FootButton icon="next" label={t('res.next')} main onClick={onNext} />}
        </div>
      }
    >
      <Page width="max-w-6xl" className="space-y-4 short:!pt-3 sm:space-y-5">
        {/* the place, on the photo of where it was */}
        <section className="relative animate-slideUp overflow-hidden rounded-3xl ring-1 ring-white/15">
          <PlacePhoto id={config.mode.kind === 'battle' ? 'arena' : theme} />
          <span className="absolute inset-0 bg-gradient-to-r from-ink via-ink/75 to-ink/15" aria-hidden />
          <span className="absolute inset-0 bg-gradient-to-t from-ink/80 to-transparent" aria-hidden />
          <div className="absolute right-3 top-3 sm:right-4 sm:top-4">
            <CoinBadge coins={totalCoins} />
          </div>
          <div className="relative flex min-h-[10.5rem] items-end gap-4 p-4 sm:min-h-[13.5rem] sm:gap-6 sm:p-7 short:min-h-[7.5rem]">
            <span className="flex shrink-0 animate-pop flex-col items-center">
              <span className={`bg-gradient-to-b bg-clip-text font-display text-[5.5rem] leading-[.82] text-transparent drop-shadow-[0_6px_14px_rgba(0,0,0,.6)] sm:text-[8.5rem] short:text-7xl ${METAL[place - 1] ?? 'from-white to-white/50'}`}>{place}</span>
            </span>
            <div className="min-w-0 flex-1 pb-1">
              <div className="kicker !text-white/75">{t('res.place', { n: place })}</div>
              <h1 className="font-display text-3xl uppercase leading-tight text-shadow sm:text-6xl short:text-3xl">{title}</h1>
              <p className="mt-1 flex items-center gap-2 text-sm font-bold text-white/85 text-shadow sm:text-base">
                <Icon id={MODE_ICON[config.mode.kind]} className="h-4 w-4 text-brand-300" />
                <span className="min-w-0">
                  {result.mapName} <span className="font-normal text-white/60">· {details.join(' · ')}</span>
                </span>
              </p>
            </div>
          </div>
          {gain?.exam !== undefined && (
            <div className="relative flex items-center gap-3 bg-emerald-500/25 px-4 py-3 sm:px-7">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-400 text-black">
                <Icon id="training" bold className="h-4 w-4" />
              </span>
              <span className="font-display text-lg sm:text-xl">{t('tr.allDone')}</span>
              {gain.exam > 0 && <span className="font-display text-amber-200">{t('tr.prize', { n: gain.exam })}</span>}
            </div>
          )}
          {level && passed !== null && (
            <div className={`relative flex items-center gap-3 px-4 py-3 sm:px-7 ${passed ? 'bg-emerald-500/25' : 'bg-rose-600/30'}`}>
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-black ${passed ? 'bg-emerald-400' : 'bg-rose-400'}`}>
                <Icon id={passed ? 'check' : 'close'} bold className="h-4 w-4" />
              </span>
              <span className="font-display text-lg sm:text-xl">{passed ? t('res.levelDone', { n: level.n }) : t('res.levelFail', { n: level.n })}</span>
              {!passed && <span className="text-sm text-white/75">{level.duel ? t('res.needWin') : t('res.needPlace', { n: level.needPlace })}</span>}
            </div>
          )}
        </section>

        <div className="grid items-start gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_23rem]">
          <div className="order-2 space-y-4 lg:order-1">
            <Table rows={result.rows} byScore={byScore} />
            {/* a race: the player's score by category (in the combat modes only hits and kills count) */}
            {me?.score && !byScore && (
              <div className="grid grid-cols-4 gap-2 text-center">
                {(
                  [
                    [t('res.racing'), me.score.racing, 'text-sky-300'],
                    [t('res.combatPts'), me.score.combat, 'text-rose-300'],
                    [t('res.skill'), me.score.skill, 'text-violet-300'],
                    [t('res.points'), me.points, 'text-amber-300'],
                  ] as const
                ).map(([label, v, tone]) => (
                  <div key={label} className="panel min-w-0 px-2 py-2.5">
                    <div className={`font-display text-xl tabular-nums sm:text-2xl ${tone}`}>{Math.round(v)}</div>
                    <div className="truncate text-[10px] font-bold uppercase tracking-wider text-white/55">{label}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="order-1 space-y-4 lg:order-2">
            {gain?.runs.map((r) => <RunCard key={r.run.b} {...r} />)}
            <Reward coins={result.playerCoins} gain={gain} />
          </div>
        </div>
      </Page>
    </ScreenShell>
  );
}

/** a result of the race as the rating counts it: the medal, how it compares, the place it brought */
function RunCard({ run, old, better }: ProgressGain['runs'][number]) {
  const view = useRating();
  const b = parseBoard(run.b)!;
  const next = nextTier(b, better || !old ? run.v : old.v);
  const diff = old ? run.v - old.v : 0;
  const unit = (v: number) => (isTime(b) ? (v / 1000).toFixed(3) : fmtNum(v));
  const label = b.mode === 'race' ? t('rt.bestLap') : b.mode === 'story' ? t('rt.levelTime') : t(`mode.${b.mode as 'combat' | 'battle'}`);
  const lines: ReactNode[] = [];
  for (const h of ['world', 'lan'] as RatingHome[])
    for (const [board, name] of [
      [run.b, b.level === 'any' ? t('story.level', { n: b.place }) : ratedLevelName(b.level)],
      ['all', t('rt.tabAll')],
    ] as const) {
      const p = view.places[h]?.[board];
      if (!p) continue;
      const up = p.before === null ? 0 : p.before - p.place;
      lines.push(
        <li key={h + board} className="flex animate-slideUp items-center gap-2 text-sm">
          <Icon id={h === 'world' ? 'globe' : 'lan'} className="h-4 w-4 text-white/45" />
          <span className="min-w-0 flex-1 truncate text-white/65">{name}</span>
          {up > 0 && <b className="text-emerald-300">▲{up}</b>}
          <b className="font-display tabular-nums">{t('rt.placeOf', { place: fmtNum(p.place), total: fmtNum(p.total) })}</b>
        </li>,
      );
    }
  return (
    <section data-run={run.b} className={`relative animate-slideUp overflow-hidden rounded-3xl p-4 ring-1 ${better ? 'bg-gradient-to-br from-amber-400/25 via-ink-3 to-ink-2 ring-amber-300/55' : 'bg-ink-2 ring-white/10'}`}>
      <div className="flex items-center gap-4">
        <TierBadge tier={tierOf(b, run.v)} className={`h-16 w-16 ${better ? 'animate-pop' : ''}`} />
        <div className="min-w-0 flex-1 leading-tight">
          <div className={`text-[11px] font-black uppercase tracking-[0.16em] ${better ? 'text-amber-200' : 'text-white/50'}`}>{better ? (old ? t('rt.record') : t('rt.first')) : label}</div>
          <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 font-display text-3xl tabular-nums">
            {ratedValue(run.b, run.v)}
            {!isTime(b) && <span className="text-sm text-white/50">{t('rt.pts')}</span>}
            {old && diff !== 0 && <span className={`text-base ${better ? 'text-emerald-300' : 'text-rose-300'}`}>{`${diff > 0 ? '+' : '−'}${unit(Math.abs(diff))}`}</span>}
          </div>
          <div className="mt-0.5 text-xs text-white/60">{better ? label : t('rt.yourBest', { v: ratedValue(run.b, old?.v ?? run.v) })}</div>
        </div>
      </div>
      {next && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-black/30 px-3 py-2 text-xs font-bold text-white/70">
          <TierBadge tier={next.tier} className="h-5 w-5" />
          {t('rt.toMedal', { name: tierName(next.tier), v: ratedValue(run.b, next.v) })}
        </div>
      )}
      {lines.length > 0 && <ul className="mt-3 space-y-1.5 border-t border-white/10 pt-3">{lines}</ul>}
    </section>
  );
}

/** coins and experience; the coins are counted up */
function Reward({ coins, gain }: { coins: number; gain: ProgressGain | null }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / 1400);
      setShown(Math.round(coins * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [coins]);
  return (
    <section className="panel animate-slideUp bg-gradient-to-br from-amber-400/15 to-transparent p-4">
      <div className="kicker">{t('res.reward')}</div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-b from-yellow-300 to-amber-500 text-xl font-black text-amber-900 shadow-[0_0_24px_rgba(251,191,36,.55)]">$</span>
        <span className="font-display text-4xl tabular-nums text-amber-200">+{fmtNum(shown)}</span>
        {gain && <span className="ml-auto rounded-lg bg-emerald-400/15 px-2.5 py-1 text-sm font-black text-emerald-200 ring-1 ring-emerald-300/35">{t('res.xp', { n: gain.xp })}</span>}
      </div>
      {gain?.levelUp && <div className="mt-3 animate-pop rounded-xl bg-gradient-to-r from-orange-400 to-rose-600 px-3 py-2 text-center font-display">{t('res.levelUp', { n: gain.levelUp })}</div>}
      <p className="mt-2.5 text-xs text-white/45">{t('res.rewardHint')}</p>
    </section>
  );
}

/** everybody in the race, in the order they came in */
function Table({ rows, byScore }: { rows: ResultRow[]; byScore: boolean }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-ink-2 ring-1 ring-white/10">
      <div className="grid grid-cols-[2.4rem_minmax(0,1fr)_auto_4rem] gap-x-3 border-b border-white/10 px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-white/50 sm:px-4">
        <span className="text-center">#</span>
        <span>{t('res.racer')}</span>
        <span className="text-right">{byScore ? t('res.points') : t('res.time')}</span>
        <span className="text-right">{t('res.coins')}</span>
      </div>
      {rows.map((r, i) => (
        <div
          key={r.name + i}
          data-result={r.name}
          style={{ animationDelay: `${150 + Math.min(i, 10) * 70}ms` }}
          className={`grid animate-slideUp grid-cols-[2.4rem_minmax(0,1fr)_auto_4rem] items-center gap-x-3 border-t border-white/5 px-3 first:border-t-0 sm:px-4 ${rows.length > 8 ? 'py-1.5' : 'py-2.5'} ${r.isPlayer ? 'bg-brand-600/25' : 'odd:bg-white/[0.025]'}`}
        >
          <span className={`grid h-8 w-8 place-items-center justify-self-center rounded-lg font-display ${METAL[r.place - 1] ? `bg-gradient-to-b text-black ${METAL[r.place - 1]}` : 'bg-white/[0.07] text-white/70'}`}>{r.place}</span>
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="h-8 w-1.5 shrink-0 -skew-x-12" style={{ background: r.color }} aria-hidden />
            <span className="min-w-0 leading-tight">
              <span className={`block truncate ${r.isPlayer ? 'font-black' : 'font-bold'}`}>{r.name}</span>
              <span className="flex items-center gap-1 truncate text-xs text-white/50">
                <span className="truncate">{r.carName}</span>
                {r.hits > 0 && (
                  <span className="flex shrink-0 items-center gap-0.5">
                    · <Icon id="target" className="h-3 w-3" /> {r.hits}
                  </span>
                )}
              </span>
            </span>
          </span>
          <span className="text-right font-display text-base tabular-nums">
            {byScore ? (
              <b className="text-lg text-amber-300">{r.points}</b>
            ) : r.time !== null ? (
              <>
                {fmt(r.time)}
                <span className="flex items-center justify-end gap-1 text-[11px] text-amber-300/80">
                  <Icon id="star" className="h-3 w-3" /> {r.points}
                </span>
              </>
            ) : (
              <span className="text-white/45">DNF</span>
            )}
          </span>
          <span className="text-right font-bold tabular-nums text-amber-200">+{fmtNum(r.coins)}</span>
        </div>
      ))}
    </div>
  );
}
