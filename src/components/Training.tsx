/** The training: its four chapters, what has been done, and where to go on (data/training.ts). */
import Icon from './Icon';
import { CoinBadge, Page, ScreenShell, TopBar } from './ui';
import { CHAPTERS, CHAPTER_COINS, nextChapter, type ChapterId } from '../data/training';
import { t, useLang } from '../i18n';
import type { SaveData } from '../store/save';

const PICTURE: Record<ChapterId, string> = {
  drive: new URL('../assets/info/drift.webp', import.meta.url).href,
  track: new URL('../assets/info/jump.webp', import.meta.url).href,
  fight: new URL('../assets/info/combat.webp', import.meta.url).href,
  exam: new URL('../assets/info/race.webp', import.meta.url).href,
};

interface Props {
  save: SaveData;
  onBack: () => void;
  onStart: (chapter: number) => void;
}

export default function Training({ save, onBack, onStart }: Props) {
  useLang();
  const done = save.trained.length;
  const all = done === CHAPTERS.length;
  const next = nextChapter(save.trained);
  return (
    <ScreenShell bar={<TopBar title={t('tr.title')} onBack={onBack} right={<CoinBadge coins={save.coins} />} />}>
      <Page className="flex min-h-full flex-col justify-center">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between sm:gap-10">
          <div className="max-w-2xl">
            <div className="flex items-center gap-3">
              <span className="flex gap-1.5" aria-hidden>
                {CHAPTERS.map((c, i) => (
                  <span key={c.id} className={`h-2 w-7 -skew-x-12 sm:w-9 ${save.trained.includes(i) ? 'bg-emerald-400' : i === next && !all ? 'bg-white' : 'bg-white/15'}`} />
                ))}
              </span>
              <span className="kicker">{t('tr.progress', { n: done, all: CHAPTERS.length })}</span>
            </div>
            <p className="mt-3 text-base leading-relaxed text-white/80 sm:text-lg sm:leading-relaxed">{t('tr.lead')}</p>
          </div>
          <button data-training-start onClick={() => onStart(next)} className="btn-primary shrink-0 !px-7 !py-3.5 sm:!text-xl">
            {all ? t('tr.repeat') : done ? t('tr.goOn') : t('tr.begin')}
            <Icon id="next" bold className="h-5 w-5" />
          </button>
        </div>

        <ol className="mt-7 grid gap-4 sm:mt-9 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4">
          {CHAPTERS.map((c, i) => {
            const ok = save.trained.includes(i);
            const now = i === next && !all;
            return (
              <li key={c.id} className="animate-slideUp" style={{ animationDelay: `${i * 70}ms` }}>
                <button
                  data-chapter={c.id}
                  onClick={() => onStart(i)}
                  className={`group relative flex h-full w-full flex-col overflow-hidden rounded-3xl bg-ink-2 text-left outline-none ring-1 transition hover:ring-2 hover:ring-brand-300/70 focus-visible:ring-2 focus-visible:ring-white ${now ? 'ring-2 ring-brand-400' : 'ring-white/10'}`}
                >
                  <span className="relative block aspect-[16/8] w-full overflow-hidden sm:aspect-[16/10]">
                    <img src={PICTURE[c.id]} alt="" draggable={false} className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                    <span className="absolute inset-0 bg-gradient-to-t from-ink-2 via-ink-2/10 to-transparent" />
                    <span className="absolute -bottom-3 left-4 font-display text-7xl leading-none text-white/90 text-shadow sm:text-8xl" aria-hidden>
                      {i + 1}
                    </span>
                    {ok && (
                      <span className="absolute right-3 top-3 flex items-center gap-1.5 rounded-full bg-emerald-400 py-1 pl-1.5 pr-3 text-xs font-black text-ink">
                        <Icon id="check" bold className="h-3.5 w-3.5" /> {t('tr.done')}
                      </span>
                    )}
                  </span>
                  <span className="flex flex-1 flex-col px-4 pb-4 pt-5">
                    <span className="font-display text-xl uppercase leading-tight sm:text-2xl">{t(`tr.${c.id}`)}</span>
                    <span className="mt-1.5 flex-1 text-sm leading-snug text-white/65">{t(`tr.${c.id}Sub`)}</span>
                    <span className="mt-4 flex items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs font-bold">
                      <span className="flex items-center gap-1.5 text-white/60">
                        <Icon id={c.id === 'exam' ? 'flag' : 'training'} className="h-4 w-4" />
                        {c.id === 'exam' ? t('tr.oneLap') : t('tr.lessons', { n: c.lessons.length })}
                      </span>
                      {!ok && <span className="font-display text-sm text-amber-200">{t('tr.prize', { n: CHAPTER_COINS })}</span>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </Page>
    </ScreenShell>
  );
}
