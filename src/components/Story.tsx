import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CarPicture } from './CarPicture';
import Icon, { type IconId } from './Icon';
import { PlacePhoto } from './MapCard';
import { LevelMark } from './match';
import { CoinBadge, Page, ScreenShell, TopBar, TrackThumb } from './ui';
import { BOSSES, STORY, bossName, chapterText, chapterTitle, type StoryLevel } from '../data/story';
import { getMap, mapName } from '../data/maps';
import { seasonName } from '../data/seasons';
import { getCar } from '../data/cars';
import { fmtNum, t, useLang } from '../i18n';
import type { SaveData } from '../store/save';

interface Props {
  save: SaveData;
  onBack: () => void;
  onPlay: (level: StoryLevel) => void;
}

const CHAPTERS = Array.from({ length: STORY.length / 10 }, (_, i) => i + 1);

/** the story: its chapters, the ten levels of the open one and what the chosen level is like */
export default function Story({ save, onBack, onPlay }: Props) {
  useLang();
  const next = Math.min(STORY.length, save.storyDone + 1);
  const [sel, setSel] = useState(next);
  const [chapter, setChapter] = useState(Math.ceil(next / 10));
  const level = STORY[sel - 1];
  const map = getMap(level.mapId);
  const boss = level.duel ? BOSSES[level.chapter - 1] : null;
  const car = boss && getCar(boss.carId);
  const best = save.storyBest[level.n];
  const unlocked = (n: number) => n <= save.storyDone + 1;
  /** a chapter opens on the level where the player is, or on its first one */
  const pick = (c: number) => {
    setChapter(c);
    setSel(next > (c - 1) * 10 && next <= c * 10 ? next : (c - 1) * 10 + 1);
  };
  // on a phone the chapters are a strip: the open one is brought into view
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = strip.current?.querySelector<HTMLElement>('[aria-current]');
    if (on && strip.current) strip.current.scrollLeft = on.offsetLeft - (strip.current.clientWidth - on.offsetWidth) / 2;
  }, [chapter]);

  return (
    <ScreenShell
      bar={<TopBar title={t('story.title')} sub={t('story.progress', { n: save.storyDone })} onBack={onBack} right={<CoinBadge coins={save.coins} />} />}
      foot={
        <div className="flex items-center gap-4">
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-[10px] font-black uppercase tracking-widest text-white/50">
              {t('story.chapter', { n: level.chapter })} · {chapterTitle(level.chapter)}
            </div>
            <div className="mt-0.5 truncate font-display text-base sm:text-xl">
              {t('story.level', { n: level.n })} <span className="text-white/55">· {mapName(map)}</span>
            </div>
          </div>
          <button disabled={!unlocked(level.n)} onClick={() => onPlay(level)} data-start className="btn-primary shrink-0 sm:!px-9 sm:!text-xl">
            {t('setup.start')}
            <Icon id="flag" className="h-5 w-5 sm:h-6 sm:w-6" />
          </button>
        </div>
      }
    >
      <Page className="grid items-start gap-5 lg:grid-cols-[15.5rem_minmax(0,1fr)_21rem] lg:gap-6">
        <nav ref={strip} aria-label={t('story.title')} className="relative -mx-4 flex min-w-0 gap-2 overflow-x-auto px-4 py-1 scrollbar-none sm:-mx-8 sm:px-8 lg:mx-0 lg:flex-col lg:gap-1.5 lg:overflow-visible lg:p-0">
          {CHAPTERS.map((c) => {
            const open = unlocked((c - 1) * 10 + 1);
            const done = Math.max(0, Math.min(10, save.storyDone - (c - 1) * 10));
            const on = chapter === c;
            return (
              <button
                key={c}
                disabled={!open}
                aria-current={on || undefined}
                onClick={() => pick(c)}
                title={open ? undefined : t('story.locked')}
                className={`flex w-52 shrink-0 items-center gap-3 rounded-xl px-3 py-2 text-left ring-2 transition disabled:opacity-45 lg:w-full ${on ? 'bg-brand-600/30 ring-brand-400' : 'bg-white/5 ring-white/10 enabled:hover:bg-white/10'}`}
              >
                <span className={`w-8 shrink-0 text-center font-display text-2xl leading-none ${on ? 'text-white' : done === 10 ? 'text-emerald-300' : 'text-white/45'}`}>{c}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-sm leading-tight">{open ? chapterTitle(c) : t('story.chapter', { n: c })}</span>
                  <span className="mt-1.5 flex gap-[3px]" aria-label={`${done}/10`}>
                    {Array.from({ length: 10 }, (_, i) => (
                      <i key={i} className={`h-1.5 flex-1 -skew-x-12 ${i < done ? 'bg-emerald-400' : 'bg-white/15'}`} />
                    ))}
                  </span>
                </span>
                {!open && <Icon id="lock" className="h-4 w-4 text-white/50" />}
              </button>
            );
          })}
        </nav>

        <section className="panel min-w-0 overflow-hidden">
          <div className="relative flex min-h-[9.5rem] flex-col justify-end p-4 sm:min-h-[12rem] sm:p-6">
            <PlacePhoto id={getMap(STORY[chapter * 10 - 1].mapId).theme} />
            <span className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-ink/10" aria-hidden />
            <div className="relative">
              <div className="kicker !text-white/75">{t('story.chapter', { n: chapter })}</div>
              <h2 className="font-display text-2xl uppercase leading-tight text-shadow sm:text-4xl">{chapterTitle(chapter)}</h2>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-white/85 text-shadow sm:text-base">{chapterText(chapter)}</p>
            </div>
          </div>
          <div className="grid grid-cols-5 gap-2 p-4 sm:gap-2.5 sm:p-6">
            {STORY.slice((chapter - 1) * 10, chapter * 10).map((lv) => {
              const open = unlocked(lv.n);
              const done = lv.n <= save.storyDone;
              const place = save.storyBest[lv.n];
              const look =
                sel === lv.n
                  ? 'bg-gradient-to-b from-orange-400 to-rose-600 ring-white'
                  : lv.duel
                    ? 'bg-fuchsia-600/30 ring-fuchsia-400/60 enabled:hover:bg-fuchsia-600/45'
                    : done
                      ? 'bg-emerald-500/15 ring-emerald-400/45 enabled:hover:bg-emerald-500/30'
                      : 'bg-white/5 ring-white/10 enabled:hover:bg-white/10';
              return (
                <button
                  key={lv.n}
                  data-story={lv.n}
                  disabled={!open}
                  aria-pressed={sel === lv.n}
                  onClick={() => setSel(lv.n)}
                  title={open ? undefined : t('story.locked')}
                  className={`relative flex h-16 flex-col items-center justify-center gap-1 rounded-xl font-display text-lg ring-2 transition disabled:opacity-40 sm:h-[5.25rem] sm:text-2xl ${look}`}
                >
                  <span className="leading-none">{lv.n}</span>
                  <span className="grid h-5 place-items-center">
                    {!open ? <Icon id="lock" className="h-4 w-4 text-white/60" /> : place ? <Place n={place} /> : lv.duel ? <Icon id="swords" className="h-4 w-4 text-fuchsia-100" /> : done ? <Icon id="check" bold className="h-4 w-4 text-emerald-300" /> : lv.n === next ? <Icon id="flag" className="h-4 w-4 text-white/80" /> : null}
                  </span>
                  {lv.duel && place && <Icon id="swords" className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-fuchsia-100" />}
                </button>
              );
            })}
          </div>
        </section>

        <aside className={`overflow-hidden rounded-3xl bg-ink-2 ring-1 lg:sticky lg:top-7 ${level.duel ? 'ring-2 ring-fuchsia-400/70' : 'ring-white/15'}`}>
          <div className="relative flex min-h-[9.5rem] flex-col justify-end p-4 sm:p-5">
            <PlacePhoto id={map.theme} />
            <span className="absolute inset-0 bg-gradient-to-t from-ink-2 via-ink-2/45 to-transparent" aria-hidden />
            <span className="absolute right-3 top-3 grid h-16 w-20 place-items-center rounded-xl bg-black/50 p-1 ring-1 ring-white/20">
              <TrackThumb map={map} className="h-full w-full" />
            </span>
            <div className="relative leading-tight">
              <div className="kicker !text-white/80">{level.duel ? t('story.duel') : t('story.level', { n: level.n })}</div>
              <h3 className="font-display text-2xl text-shadow">{mapName(map)}</h3>
            </div>
          </div>
          <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">
            {car && (
              <div className="flex items-center gap-3 rounded-xl bg-fuchsia-600/20 p-2.5 ring-1 ring-fuchsia-400/40">
                <CarPicture car={car} className="h-14 w-24 shrink-0 rounded-lg" />
                <span className="min-w-0 leading-tight">
                  <span className="block text-[11px] font-bold text-white/60">{t('story.rival')}</span>
                  <span className="block truncate font-display text-base">{bossName(level.chapter)}</span>
                  <span className="block truncate text-xs text-white/60">{car.name}</span>
                </span>
              </div>
            )}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Fact icon="refresh" label={t('setup.laps')}>{level.laps}</Fact>
              <Fact icon="users" label={t('setup.opponents')}>{level.opponents}</Fact>
              <Fact icon={level.season} label={t('setup.season')}>{seasonName(level.season)}</Fact>
              <Fact icon="target" label={t('setup.items')}>{level.items ? t('common.on') : t('common.off')}</Fact>
              <Fact icon="race" label={t('setup.difficulty')} wide>
                <span className="inline-flex items-center gap-2">
                  <LevelMark level={level.difficulty} className="h-3.5" /> {t(`diff.${level.difficulty}`)}
                </span>
              </Fact>
            </dl>
            <div className="space-y-2 rounded-xl bg-amber-400/10 p-3 ring-1 ring-amber-300/30">
              <p className="flex items-center gap-2.5 text-sm font-bold text-amber-100">
                <Icon id="flag" className="h-4 w-4 shrink-0" />
                {level.duel ? t('story.goalDuel') : t('story.goal', { n: level.needPlace })}
              </p>
              <p className="flex items-center gap-2.5 text-sm font-bold text-amber-200">
                <Icon id="gift" className="h-4 w-4 shrink-0" />
                {t('story.reward', { n: fmtNum(level.reward) })}
              </p>
            </div>
            {best && (
              <p className="flex items-center gap-2.5 text-sm text-white/65">
                <Place n={best} /> {t('story.best', { n: best })}
              </p>
            )}
          </div>
        </aside>
      </Page>
    </ScreenShell>
  );
}

/** the place a level was finished in: a medal for the first three */
function Place({ n }: { n: number }) {
  const metal = ['from-yellow-100 to-amber-500 text-amber-950', 'from-white to-slate-400 text-slate-900', 'from-orange-200 to-orange-700 text-orange-950'][n - 1];
  return <span className={`grid h-5 min-w-[1.25rem] place-items-center rounded-full px-1 font-display text-[11px] leading-none ${metal ? `bg-gradient-to-b ${metal}` : 'bg-white/25 text-white'}`}>{n}</span>;
}

function Fact({ icon, label, children, wide }: { icon: IconId; label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`flex min-w-0 items-center gap-2.5 ${wide ? 'col-span-2' : ''}`}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/[0.07] text-brand-300">
        <Icon id={icon} className="h-4 w-4" />
      </span>
      <div className="min-w-0 leading-tight">
        <dt className="truncate text-[11px] font-bold text-white/55">{label}</dt>
        <dd className="truncate font-display text-base">{children}</dd>
      </div>
    </div>
  );
}
