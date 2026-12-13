import { useState } from 'react';
import { CarPicture } from './CarPicture';
import MenuFilm from './MenuFilm';
import { Choice, CoinBadge, FullscreenButton } from './ui';
import { getCar, paintedCar } from '../data/cars';
import { LANGS, t, useLang, type TKey } from '../i18n';
import type { SaveData, TouchControlsMode } from '../store/save';
import type { CarDef, Quality } from '../game/types';
import { levelOf } from '../data/progress';

interface Props {
  save: SaveData;
  update: (fn: (s: SaveData) => SaveData) => void;
  onPlay: () => void;
  onStory: () => void;
  onGarage: () => void;
  onMultiplayer: () => void;
  onProfile: () => void;
  onToggleSound: () => void;
}

export default function MainMenu({ save, update, onPlay, onStory, onGarage, onMultiplayer, onProfile, onToggleSound }: Props) {
  useLang();
  const [settings, setSettings] = useState(false);
  const car = paintedCar(getCar(save.selectedCar), save.paints[save.selectedCar]);
  return (
    <div className="relative h-full w-full overflow-y-auto overflow-x-hidden bg-black scrollbar-thin">
      {/* races behind the menu */}
      <MenuFilm />
      <div className="relative mx-auto flex min-h-[100dvh] max-w-7xl flex-col px-4 pb-6 pt-4 sm:px-8">
        <header className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <CoinBadge coins={save.coins} />
            {/* the profile: avatar, name and level */}
            <button
              onClick={onProfile}
              aria-label={t('menu.profile')}
              className="flex min-w-0 items-center gap-2 rounded-full bg-white/10 py-1 pl-1 pr-3 ring-1 ring-white/15 transition hover:bg-white/15"
            >
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-pink-500/50 to-violet-600/50 text-lg">{save.avatar}</span>
              <span className="min-w-0 text-left leading-tight">
                <span className="block max-w-[7rem] truncate text-sm font-black sm:max-w-[10rem]">{save.netName.trim() || t('mp.defaultName')}</span>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-200">{t('profile.level', { n: levelOf(save.xp) })}</span>
              </span>
            </button>
          </div>
          <div className="flex gap-2">
            <FullscreenButton className="btn-ghost grid place-items-center !px-2.5 !py-1.5 text-lg sm:!px-3 sm:!py-2 sm:text-xl" />
            <button onClick={() => setSettings(true)} className="btn-ghost !px-2.5 !py-1.5 text-lg sm:!px-3 sm:!py-2 sm:text-xl" aria-label={t('menu.settings')}>
              ⚙️
            </button>
            <button onClick={onToggleSound} className="btn-ghost !px-2.5 !py-1.5 text-lg sm:!px-3 sm:!py-2 sm:text-xl" aria-label="sound">
              {save.muted ? '🔇' : '🔊'}
            </button>
          </div>
        </header>

        <div className="grid flex-1 items-center gap-6 py-4 lg:grid-cols-2 short:grid-cols-[1.25fr_1fr] short:gap-3 short:py-1">
          <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
            <p className="mb-2 animate-slideUp rounded-full bg-white/10 px-4 py-1 text-xs font-extrabold uppercase tracking-[0.3em] text-pink-200 ring-1 ring-white/15">
              {t('menu.tagline')}
            </p>
            <h1 className="animate-slideUp font-display text-5xl leading-[0.9] sm:text-7xl lg:text-8xl short:text-5xl">
              <Shiny text="R_M_R" colors="from-yellow-200 via-orange-400 to-rose-500" shadow="drop-shadow-[0_6px_0_rgba(127,29,29,.6)]" />
              <Shiny text="RACE" colors="from-cyan-200 via-sky-400 to-violet-500" shadow="drop-shadow-[0_6px_0_rgba(30,27,75,.8)]" delay="0.12s" />
            </h1>
            <p className="mt-3 max-w-md animate-slideUp text-sm text-white/75 drop-shadow-[0_2px_6px_rgba(0,0,0,.8)] sm:mt-4 sm:text-lg short:hidden">{t('menu.desc')}</p>

            <div className="mt-6 flex w-full max-w-sm flex-col gap-3 sm:mt-8 sm:gap-4 short:mt-3 short:gap-2">
              <button onClick={onStory} className="btn-primary w-full text-lg sm:!py-3.5 sm:text-xl">
                {t('menu.story')}
              </button>
              <div className="grid grid-cols-2 gap-3">
                <button onClick={onPlay} className="btn-ghost w-full text-sm sm:text-base">
                  {t('menu.play')}
                </button>
                <button onClick={onGarage} className="btn-ghost w-full text-sm sm:text-base">
                  {t('menu.garage')}
                </button>
              </div>
              <button
                onClick={onMultiplayer}
                className="btn-ghost w-full bg-gradient-to-r from-sky-500/25 to-violet-600/25 text-sm ring-sky-300/40 sm:text-base"
              >
                {t('menu.multiplayer')}
              </button>
            </div>

            <div className="mt-5 flex flex-wrap justify-center gap-4 text-xs text-white/65 drop-shadow-[0_1px_4px_rgba(0,0,0,.9)] sm:mt-6 sm:gap-6 sm:text-sm short:mt-3">
              <span>
                🏁 {t('menu.races')}: <b className="text-white">{save.races}</b>
              </span>
              <span>
                🏆 {t('menu.wins')}: <b className="text-white">{save.wins}</b>
              </span>
              <span>
                📖 <b className="text-white">{save.storyDone}</b>/100
              </span>
            </div>
          </div>

          <div className="flex justify-center lg:justify-end lg:self-end short:self-center">
            <CarCard car={car} onGarage={onGarage} />
          </div>
        </div>

        <footer className="text-center text-xs text-white/45">
          <span className="hidden sm:inline">{t('menu.controls')} · </span>
          <span className="font-display tracking-wider text-white/60">© R_M_R</span>
        </footer>
      </div>

      {settings && <Settings save={save} update={update} onClose={() => setSettings(false)} />}
    </div>
  );
}

/** a line of the title; a light runs over it every few seconds */
function Shiny({ text, colors, shadow, delay }: { text: string; colors: string; shadow: string; delay?: string }) {
  return (
    <span className="relative block">
      <span className={`bg-gradient-to-br ${colors} bg-clip-text text-transparent ${shadow}`}>{text}</span>
      <span
        aria-hidden
        className="absolute inset-0 animate-sweep bg-clip-text motion-reduce:hidden text-transparent [background-image:linear-gradient(110deg,transparent_42%,rgba(255,255,255,.9)_50%,transparent_58%)] [background-size:250%_100%]"
        style={delay ? { animationDelay: delay } : undefined}
      >
        {text}
      </span>
    </span>
  );
}

/** the player's car over the film; it opens the garage */
function CarCard({ car, onGarage }: { car: CarDef; onGarage: () => void }) {
  return (
    <button
      onClick={onGarage}
      className="group relative w-full max-w-[22rem] animate-slideUp overflow-hidden rounded-3xl bg-black/35 p-3 text-left ring-1 ring-white/15 backdrop-blur-md transition hover:bg-black/50 hover:ring-pink-400/60 short:max-w-[17rem] short:p-2"
    >
      <span className="flex items-center justify-between gap-2 px-1">
        <span className="text-[10px] font-black uppercase tracking-[0.3em] text-pink-200/85">{t('lobby.yourCar')}</span>
        <span className="shrink-0 rounded-full bg-white/10 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-white/80 ring-1 ring-white/15 transition group-hover:bg-pink-500/35 group-hover:text-white">
          {t('menu.garage')} →
        </span>
      </span>
      <CarPicture
        car={car}
        fit="contain"
        className="aspect-[16/9]"
        backdrop={`radial-gradient(ellipse 58% 20% at 50% 80%, ${car.color}80, transparent 70%)`}
        imgClassName="drop-shadow-[0_14px_14px_rgba(0,0,0,.7)] transition duration-500 group-hover:scale-[1.05]"
      />
      <span className="block px-1 font-display text-lg leading-tight sm:text-xl">{car.name}</span>
      <span className="block px-1 text-[10px] font-black uppercase tracking-[0.2em] text-white/50">
        {t(`body.${car.body}` as TKey)} · {car.year}
      </span>
    </button>
  );
}

function Settings({ save, update, onClose }: { save: SaveData; update: Props['update']; onClose: () => void }) {
  useLang();
  const toggle = (key: 'mirrors' | 'intro' | 'siteIntro') => update((s) => ({ ...s, [key]: !s[key] }));
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="panel max-h-[92dvh] w-full max-w-lg animate-pop space-y-4 overflow-y-auto p-5 sm:space-y-5 sm:p-6" onClick={(e) => e.stopPropagation()}>
        <h2 className="font-display text-3xl">{t('settings.title')}</h2>
        <section>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-white/60">{t('settings.language')}</h3>
          <div className="grid grid-cols-2 gap-2">
            {LANGS.map((l) => (
              <button
                key={l.id}
                onClick={() => update((s) => ({ ...s, lang: l.id }))}
                className={`flex items-center gap-2 rounded-2xl px-3 py-2.5 font-bold ring-2 transition ${
                  save.lang === l.id ? 'bg-white/20 ring-pink-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'
                }`}
              >
                <span className="text-xl">{l.flag}</span>
                {l.name}
              </button>
            ))}
          </div>
        </section>
        <section>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-white/60">{t('settings.quality')}</h3>
          <Choice<Quality>
            value={save.quality}
            onPick={(q) => update((s) => ({ ...s, quality: q }))}
            options={(['low', 'medium', 'high'] as const).map((q) => ({ id: q, label: t(`quality.${q}`) }))}
          />
          <p className="mt-2 text-xs text-white/50">{t('settings.qualityHint')}</p>
        </section>
        <section>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-white/60">{t('settings.touch')}</h3>
          <Choice<TouchControlsMode>
            value={save.touchControls}
            onPick={(m) => update((s) => ({ ...s, touchControls: m }))}
            options={[
              { id: 'arrows', label: `◀ ▶ ${t('settings.touchArrows')}` },
              { id: 'wheel', label: `🛞 ${t('settings.touchWheel')}` },
            ]}
          />
          <p className="mt-2 text-xs text-white/50">{t('settings.touchHint')}</p>
        </section>
        <section className="space-y-2">
          {(['mirrors', 'intro', 'siteIntro'] as const).map((k) => (
            <button key={k} onClick={() => toggle(k)} className="flex w-full items-center justify-between rounded-2xl bg-white/5 px-4 py-3 ring-1 ring-white/10 hover:bg-white/10">
              <span className="font-bold">{t(`settings.${k}`)}</span>
              <span className={`rounded-full px-3 py-0.5 text-sm font-black ${save[k] ? 'bg-emerald-400 text-black' : 'bg-white/15 text-white/70'}`}>
                {save[k] ? t('common.on') : t('common.off')}
              </span>
            </button>
          ))}
        </section>
        <button onClick={onClose} className="btn-primary w-full">
          {t('common.close')}
        </button>
      </div>
    </div>
  );
}
