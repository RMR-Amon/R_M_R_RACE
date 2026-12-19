import { useState } from 'react';
import Icon, { type IconId } from './Icon';
import { Label, LevelPicker, MODE_ICON, ModePicker, Segments } from './match';
import TierBadge from './TierBadge';
import { CoinBadge, Page, ScreenShell, TopBar, TrackThumb } from './ui';
import { ARENA_MAP, RACE_MAPS, getMap, mapDesc, mapName, seasonFor } from '../data/maps';
import { boardId, parseBoard, tierOf } from '../data/rating';
import { seasonName, type SeasonId } from '../data/seasons';
import { MapTile, PlacePhoto, PlacePicker } from './MapCard';
import SeasonPicker from './SeasonPicker';
import { getCar, paintedCar } from '../data/cars';
import { CarPicture } from './CarPicture';
import { t, useLang, type TKey } from '../i18n';
import type { SaveData } from '../store/save';
import type { Difficulty, RaceConfig, ThemeId } from '../game/types';
import { PERKS } from '../game/combat/config';
import AbilityIcon from './AbilityIcon';
import { ratedValue, type RaceWish } from './Rating';
import type { MatchMode } from '../net/protocol';

/** bots to race against (the grid holds 15 cars) */
const OPPONENTS = [1, 3, 5, 7, 9, 11, 14];
const LAPS = [1, 2, 3, 4, 5];
const MINUTES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
/** how the score attack works */
const RULES: readonly (readonly [IconId, TKey])[] = [
  [MODE_ICON.combat, 'setup.rule1'],
  ['gift', 'setup.rule2'],
  ['star', 'setup.rule3'],
];

/** what the player chooses here; App adds car paint, driver and settings */
export type RaceSetup = Pick<RaceConfig, 'mapId' | 'theme' | 'season' | 'mode' | 'difficulty' | 'opponents' | 'items'>;

interface Props {
  save: SaveData;
  /** what the rating sent the player to drive */
  wish?: RaceWish | null;
  onBack: () => void;
  onGarage: () => void;
  /** opens the profile, where the perks are chosen */
  onProfile: () => void;
  onDifficulty: (d: Difficulty) => void;
  onStart: (cfg: RaceSetup) => void;
}

export default function Setup({ save, wish, onBack, onGarage, onProfile, onDifficulty, onStart }: Props) {
  useLang();
  const [mode, setMode] = useState<MatchMode>(wish?.mode ?? 'race');
  const [mapId, setMapId] = useState(wish?.mapId ?? RACE_MAPS[0].id);
  const [laps, setLaps] = useState(3);
  const [arenaTheme, setArenaTheme] = useState<ThemeId>('tashkent');
  const [wanted, setWanted] = useState<SeasonId | undefined>();
  const [minutes, setMinutes] = useState(wish?.minutes ?? 3);
  const [opponents, setOpponents] = useState(5);
  const [items, setItems] = useState(true);
  const difficulty = save.difficulty;
  const car = paintedCar(getCar(save.selectedCar), save.paints[save.selectedCar]);

  // the season stays chosen from map to map; a place without it shows itself as it is known
  const battle = mode === 'battle';
  const map = battle ? ARENA_MAP : getMap(mapId);
  const here = { mapId: map.id, theme: battle ? arenaTheme : map.theme };
  const season = seasonFor(here.mapId, here.theme, wanted);
  const length = battle ? t('setup.min', { n: minutes }) : t('res.laps', { n: laps });
  // the player's own result in this very race
  const board = boardId(mode, battle ? minutes : mapId, difficulty);
  const best = save.records[board]?.v;

  const start = () => {
    // combat race and score attack are about the abilities: they are always on there
    const common = { difficulty, opponents, items: mode === 'race' ? items : true, season };
    if (mode !== 'battle') {
      onStart({ ...here, mode: mode === 'combat' ? { kind: 'combat', laps } : { kind: 'race', laps }, ...common });
    } else {
      onStart({ ...here, mode: { kind: 'battle', duration: minutes * 60 }, ...common });
    }
  };

  return (
    <ScreenShell
      bar={<TopBar title={t('setup.title')} onBack={onBack} right={<CoinBadge coins={save.coins} />} />}
      foot={
        <div className="flex items-center justify-between gap-3 sm:gap-6">
          <button onClick={onGarage} className="flex min-w-0 items-center gap-3 rounded-xl bg-white/5 px-3 py-2 ring-1 ring-white/10 transition hover:bg-white/10 hover:ring-white/25">
            <CarPicture car={car} className="-my-1 h-11 w-20 shrink-0 rounded-lg" />
            <span className="min-w-0 text-left">
              <span className="block text-[10px] font-black uppercase tracking-widest text-white/50">{t('setup.car')}</span>
              <span className="block truncate font-display text-sm">{car.name}</span>
            </span>
          </button>
          <p className="ml-auto hidden min-w-0 text-right text-sm leading-snug text-white/60 md:block">
            <b className="block truncate font-display text-base font-normal text-white">{mapName(map)}</b>
            <span className="block truncate">{[t(`mode.${mode}`), seasonName(season), length].join(' · ')}</span>
          </p>
          <button onClick={start} data-start className="btn-primary shrink-0 sm:!px-9 sm:!text-xl">
            {t('setup.start')}
            <Icon id="flag" className="h-5 w-5 sm:h-6 sm:w-6" />
          </button>
        </div>
      }
    >
      <Page className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)] lg:gap-8">
        <div className="min-w-0 space-y-6">
          <section>
            <Label>{t('mp.mode')}</Label>
            <ModePicker value={mode} onPick={setMode} />
          </section>

          {!battle ? (
            <section>
              <Label>{t('setup.track')}</Label>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
                {RACE_MAPS.map((m) => (
                  <MapTile key={m.id} map={m} active={m.id === mapId} onPick={() => setMapId(m.id)} />
                ))}
              </div>
              <About title={mapName(map)} text={mapDesc(map)} board={board} best={best} />
            </section>
          ) : (
            <>
              <section className="panel grid overflow-hidden sm:grid-cols-[15rem_1fr]">
                <div className="relative min-h-[9rem]">
                  <PlacePhoto id={arenaTheme} />
                  <span className="absolute inset-0 bg-ink/35" aria-hidden />
                  <TrackThumb map={ARENA_MAP} className="absolute inset-x-8 inset-y-6 h-[calc(100%-48px)] w-[calc(100%-64px)] opacity-85" />
                </div>
                <div className="p-4 sm:p-5">
                  <h3 className="font-display text-xl sm:text-2xl">{mapName(ARENA_MAP)}</h3>
                  <p className="mt-1 text-sm text-white/70">{mapDesc(ARENA_MAP)}</p>
                  <ul className="mt-3 space-y-1.5 text-sm text-white/70">
                    {RULES.map(([icon, text]) => (
                      <li key={text} className="flex items-center gap-2.5">
                        <Icon id={icon} className="h-4 w-4 text-brand-300" /> {t(text)}
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
              <section>
                <Label>{t('setup.arenaTheme')}</Label>
                <PlacePicker value={arenaTheme} onPick={setArenaTheme} />
                {best !== undefined && <About board={board} best={best} />}
              </section>
            </>
          )}

          <section>
            <Label>{t('setup.season')}</Label>
            <SeasonPicker {...here} value={season} onPick={setWanted} />
          </section>
        </div>

        <aside className="panel space-y-5 p-4 sm:p-5 lg:sticky lg:top-7">
          <section>
            <Label>{t('setup.difficulty')}</Label>
            <LevelPicker value={difficulty} onPick={onDifficulty} />
          </section>
          {battle ? (
            <section>
              <Label note={length}>{t('setup.duration')}</Label>
              <Segments value={minutes} onPick={setMinutes} options={MINUTES.map((n) => ({ id: n, label: n }))} label={t('setup.duration')} />
            </section>
          ) : (
            <section>
              <Label>{t('setup.laps')}</Label>
              <Segments value={laps} onPick={setLaps} options={LAPS.map((n) => ({ id: n, label: n }))} label={t('setup.laps')} />
            </section>
          )}
          <section>
            <Label>{t('setup.opponents')}</Label>
            <Segments value={opponents} onPick={setOpponents} options={OPPONENTS.map((n) => ({ id: n, label: n }))} label={t('setup.opponents')} />
          </section>
          <section>
            <Label>{t('setup.items')}</Label>
            {mode === 'race' ? (
              <Segments
                value={items ? 'on' : 'off'}
                onPick={(v) => setItems(v === 'on')}
                options={[
                  { id: 'on', label: t('common.on') },
                  { id: 'off', label: t('common.off') },
                ]}
                label={t('setup.items')}
              />
            ) : (
              <p className="text-sm text-white/60">{t('setup.itemsAlways')}</p>
            )}
          </section>
          {/* taken into the race; chosen in the profile */}
          <section>
            <Label>{t('setup.perks')}</Label>
            <button onClick={onProfile} className="flex w-full items-center gap-2 rounded-xl bg-white/5 p-2 pl-2.5 text-left ring-1 ring-white/10 transition hover:bg-white/10 hover:ring-white/25">
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
                {save.perks.length ? (
                  save.perks.map((id) => {
                    const def = PERKS.find((p) => p.id === id);
                    return def ? (
                      <span key={id} className="flex items-center gap-1.5 text-sm font-bold">
                        <AbilityIcon id={def.ability} className="h-7 w-7" />
                        {t(`perk.${id}` as TKey)}
                      </span>
                    ) : null;
                  })
                ) : (
                  <span className="py-1 text-sm text-white/50">{t('setup.perksNone')}</span>
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-xs font-bold text-brand-200">
                {t('setup.perksEdit')} <Icon id="next" className="h-3.5 w-3.5" />
              </span>
            </button>
          </section>
        </aside>
      </Page>
    </ScreenShell>
  );
}

/** under the tracks: what the chosen one is like, and the player's best result there */
function About({ title, text, board, best }: { title?: string; text?: string; board: string; best?: number }) {
  const b = parseBoard(board);
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      {text && (
        <p className="min-w-0 flex-1 basis-64 text-sm text-white/65">
          <b className="text-white">{title}.</b> {text}
        </p>
      )}
      {b && best !== undefined && (
        <p className="flex shrink-0 items-center gap-2 text-sm text-white/65">
          <TierBadge tier={tierOf(b, best)} className="h-7 w-6" />
          {t('setup.best')}
          <b className="font-display text-base font-normal tabular-nums text-white">{ratedValue(board, best)}</b>
        </p>
      )}
    </div>
  );
}
