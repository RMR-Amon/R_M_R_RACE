/**
 * The main menu. Over the film stand the living logo, four big slanted tiles (what to play, and the garage
 * with the player's car) and a row with the other pages; at the top the player, the coins and the switches.
 * One arrangement for every screen: the tiles stand in one row, on a phone held upright in two.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { CarPicture } from './CarPicture';
import Icon, { type IconId } from './Icon';
import Logo from './Logo';
import { PlayerName } from './PlayerCard';
import { myPhotoSrc } from './profilePhotos';
import { Choice, CoinBadge, FullscreenButton, Modal } from './ui';
import { CARS, getCar, paintedCar } from '../data/cars';
import { RACE_MAPS } from '../data/maps';
import { levelOf, levelProgress } from '../data/progress';
import { LANGS, t, useLang } from '../i18n';
import { GAME_VERSION } from '../net/config';
import type { SaveData, TouchControlsMode } from '../store/save';
import type { Quality } from '../game/types';

const PICTURE = {
  story: new URL('../assets/info/drift.webp', import.meta.url).href,
  race: new URL('../assets/info/race.webp', import.meta.url).href,
  multiplayer: new URL('../assets/info/combat.webp', import.meta.url).href,
};

interface Props {
  save: SaveData;
  update: (fn: (s: SaveData) => SaveData) => void;
  onPlay: () => void;
  onStory: () => void;
  onGarage: () => void;
  onMultiplayer: () => void;
  onProfile: () => void;
  onInfo: () => void;
  onToggleSound: () => void;
  onRating?: () => void;
  onTraining?: () => void;
}

export default function MainMenu({ save, update, onPlay, onStory, onGarage, onMultiplayer, onProfile, onInfo, onToggleSound, onRating, onTraining }: Props) {
  useLang();
  const [settings, setSettings] = useState(false);
  const car = paintedCar(getCar(save.selectedCar), save.paints[save.selectedCar]);
  return (
    <div className="relative h-full w-full overflow-y-auto overflow-x-hidden scrollbar-none">
      <div className="menu safe-x mx-auto flex min-h-full max-w-[100rem] flex-col">
        <header className="flex items-center justify-between gap-2 px-4 pt-3 sm:px-8 sm:pt-5 short:pt-2">
          <PlayerChip save={save} onOpen={onProfile} />
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <CoinBadge coins={save.coins} className="mr-0.5 sm:mr-1" />
            <FullscreenButton className="icon-btn" />
            <button onClick={onToggleSound} className="icon-btn hidden sm:grid" aria-label={t('settings.sound')} aria-pressed={!save.muted}>
              <Icon id={save.muted ? 'muted' : 'sound'} />
            </button>
            <button onClick={() => setSettings(true)} data-settings className="icon-btn" aria-label={t('settings.title')}>
              <Icon id="settings" />
            </button>
          </div>
        </header>

        {/* the logo takes what the tiles leave free */}
        <h1 className="menu-logo min-h-[9rem] flex-1 px-4 sm:px-8 short:min-h-[6rem]">
          <Logo className="animate-fadeIn" />
        </h1>

        <nav className="px-4 sm:px-8 short:pb-2.5" aria-label="R_M_R">
          <div className="tiles">
            <Tile main title={t('menu.story')} sub={t('menu.storySub', { n: Math.min(10, Math.floor(save.storyDone / 10) + 1) })} picture={PICTURE.story} onClick={onStory} delay={0}>
              <span className="mt-2 flex items-center gap-2 text-[11px] font-black tabular-nums short:mt-1">
                <span className="h-1.5 w-24 overflow-hidden bg-black/45 sm:w-32">
                  <span className="block h-full bg-white" style={{ width: `${save.storyDone}%` }} />
                </span>
                {save.storyDone}/100
              </span>
            </Tile>
            <Tile title={t('menu.play')} sub={t('menu.playSub', { n: RACE_MAPS.length })} picture={PICTURE.race} onClick={onPlay} delay={60} />
            <Tile title={t('menu.multiplayer')} sub={t('menu.multiplayerSub')} picture={PICTURE.multiplayer} onClick={onMultiplayer} delay={120} />
            <Tile
              title={t('menu.garage')}
              sub={car.name}
              onClick={onGarage}
              delay={180}
              behind={
                <CarPicture
                  car={car}
                  fit="contain"
                  className="tile-car"
                  backdrop={`radial-gradient(ellipse 58% 22% at 50% 80%, ${car.color}90, transparent 70%)`}
                  imgClassName="drop-shadow-[0_12px_12px_rgba(0,0,0,.75)]"
                />
              }
            >
              <span className="mt-1 block text-[11px] font-black tabular-nums text-white/60">{t('menu.carsOwned', { n: save.owned.length, all: CARS.length })}</span>
            </Tile>
          </div>

          <div className="mt-2.5 flex items-stretch gap-2 sm:mt-3 sm:gap-2.5 short:mt-2">
            {onRating && <NavButton icon="rating" label={t('menu.rating')} onClick={onRating} />}
            {onTraining && <NavButton icon="training" label={t('menu.training')} onClick={onTraining} hot={save.races === 0} />}
            <NavButton icon="user" label={t('menu.profile')} onClick={onProfile} />
            <NavButton icon="info" label={t('menu.info')} onClick={onInfo} />
            <span className="ml-auto hidden items-center gap-5 text-sm text-white/60 lg:flex">
              <span>
                {t('menu.races')} <b className="ml-1 font-display text-base text-white">{save.races}</b>
              </span>
              <span>
                {t('menu.wins')} <b className="ml-1 font-display text-base text-white">{save.wins}</b>
              </span>
            </span>
          </div>
        </nav>

        <footer className="px-4 pb-2 pt-2 text-right font-display text-[10px] tracking-widest text-white/35 sm:px-8 sm:pb-3 short:hidden">
          R_M_R · {GAME_VERSION}
        </footer>
      </div>

      {settings && <Settings save={save} update={update} onToggleSound={onToggleSound} onClose={() => setSettings(false)} />}
    </div>
  );
}

/** who is playing: photo, name, level and how far the next one is; opens the profile */
function PlayerChip({ save, onOpen }: { save: SaveData; onOpen: () => void }) {
  const level = levelOf(save.xp);
  const photo = myPhotoSrc(save.photo);
  return (
    <button onClick={onOpen} aria-label={t('menu.profile')} className="group flex min-w-0 items-center gap-2.5 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-white sm:gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-gradient-to-br from-ink-3 to-ink text-2xl ring-2 ring-white/25 transition group-hover:ring-white/60 sm:h-14 sm:w-14 sm:text-3xl short:h-10 short:w-10 short:text-2xl">
        {photo ? <img src={photo} alt="" draggable={false} className="h-full w-full object-cover" /> : save.avatar}
      </span>
      <span className="min-w-0 leading-tight">
        <PlayerName name={save.netName.trim() || t('mp.defaultName')} style={save.nameStyle} level={level} className="block max-w-[8rem] truncate font-display text-base sm:max-w-[14rem] sm:text-xl short:text-base" />
        <span className="mt-1 flex items-center gap-2">
          <span className="h-1.5 w-16 overflow-hidden bg-white/20 sm:w-28">
            <span className="block h-full bg-gradient-to-r from-brand-500 to-brand-300" style={{ width: `${level >= 999 ? 100 : Math.round(levelProgress(save.xp) * 100)}%` }} />
          </span>
          <span className="whitespace-nowrap text-[10px] font-black uppercase tracking-wider text-white/75 sm:text-[11px]">{t('profile.level', { n: level })}</span>
        </span>
      </span>
    </button>
  );
}

interface TileProps {
  title: string;
  sub: string;
  /** the one the eye should find first */
  main?: boolean;
  picture?: string;
  /** instead of a picture */
  behind?: ReactNode;
  delay: number;
  onClick: () => void;
  children?: ReactNode;
}

/** one of the big tiles: slanted like the letters of the logo */
function Tile({ title, sub, main, picture, behind, delay, onClick, children }: TileProps) {
  return (
    <button onClick={onClick} className={`tile ${main ? 'tile-main' : ''}`} style={{ '--delay': `${delay}ms` } as CSSProperties}>
      <span className="tile-in">
        {picture && <img src={picture} alt="" draggable={false} className="tile-picture" />}
        {behind}
        <span className="tile-shade" />
        <span className="tile-text">
          <span className="block font-display text-[15px] uppercase leading-tight tracking-wide sm:text-xl xl:text-2xl short:text-base">{title}</span>
          <span className="mt-0.5 block truncate text-[11px] font-bold text-white/80 sm:text-sm short:text-[11px]">{sub}</span>
          {children}
        </span>
        <span className="tile-go" aria-hidden>
          <Icon id="next" bold className="h-4 w-4 sm:h-5 sm:w-5" />
        </span>
      </span>
    </button>
  );
}

function NavButton({ icon, label, onClick, hot }: { icon: IconId; label: string; onClick: () => void; hot?: boolean }) {
  return (
    <button onClick={onClick} className="nav-btn relative">
      <Icon id={icon} className="h-5 w-5 text-brand-300" />
      <span className="truncate">{label}</span>
      {hot && (
        <span className="absolute -right-1 -top-1 flex h-3 w-3" aria-hidden>
          <span className="absolute inset-0 animate-ping rounded-full bg-brand-400" />
          <span className="relative h-3 w-3 rounded-full bg-brand-400 ring-2 ring-ink" />
        </span>
      )}
    </button>
  );
}

const Switch = ({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) => (
  <button onClick={onClick} aria-pressed={on} className="flex w-full items-center justify-between gap-3 rounded-xl bg-white/5 px-4 py-3 text-left ring-1 ring-white/10 transition hover:bg-white/10">
    <span className="font-bold">{label}</span>
    <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? 'bg-brand-500' : 'bg-white/15'}`}>
      <span className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${on ? 'left-6' : 'left-1'}`} />
    </span>
    <span className="sr-only">{on ? t('common.on') : t('common.off')}</span>
  </button>
);

function Settings({ save, update, onToggleSound, onClose }: { save: SaveData; update: Props['update']; onToggleSound: () => void; onClose: () => void }) {
  useLang();
  return (
    <Modal onClose={onClose} label={t('settings.title')} className="max-w-xl p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-2xl uppercase tracking-wide sm:text-3xl">{t('settings.title')}</h2>
        <button onClick={onClose} className="icon-btn" aria-label={t('common.close')}>
          <Icon id="close" />
        </button>
      </div>
      <div className="mt-5 space-y-5">
        <section>
          <h3 className="kicker mb-2">{t('settings.language')}</h3>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {LANGS.map((l) => (
              <button
                key={l.id}
                onClick={() => update((s) => ({ ...s, lang: l.id }))}
                aria-pressed={save.lang === l.id}
                className={`flex items-center justify-center gap-2 rounded-xl px-2 py-2.5 text-sm font-bold ring-2 transition ${
                  save.lang === l.id ? 'bg-brand-500/25 ring-brand-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'
                }`}
              >
                <span className="text-lg">{l.flag}</span>
                {l.name}
              </button>
            ))}
          </div>
        </section>
        <section>
          <h3 className="kicker mb-2">{t('settings.quality')}</h3>
          <Choice<Quality>
            value={save.quality}
            onPick={(q) => update((s) => ({ ...s, quality: q }))}
            options={(['low', 'medium', 'high'] as const).map((q) => ({ id: q, label: t(`quality.${q}`) }))}
          />
          <p className="mt-2 text-xs text-white/50">{t('settings.qualityHint')}</p>
        </section>
        <section>
          <h3 className="kicker mb-2">{t('settings.touch')}</h3>
          <Choice<TouchControlsMode>
            value={save.touchControls}
            onPick={(m) => update((s) => ({ ...s, touchControls: m }))}
            options={[
              { id: 'arrows', label: t('settings.touchArrows') },
              { id: 'wheel', label: t('settings.touchWheel') },
            ]}
          />
          <p className="mt-2 text-xs text-white/50">{t('settings.touchHint')}</p>
        </section>
        <section className="space-y-2">
          <Switch label={t('settings.sound')} on={!save.muted} onClick={onToggleSound} />
          {(['mirrors', 'intro', 'siteIntro'] as const).map((k) => (
            <Switch key={k} label={t(`settings.${k}`)} on={save[k]} onClick={() => update((s) => ({ ...s, [k]: !s[k] }))} />
          ))}
        </section>
      </div>
      <button onClick={onClose} className="btn-primary mt-5 w-full">
        {t('common.close')}
      </button>
    </Modal>
  );
}
