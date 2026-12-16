import { useState } from 'react';
import { Choice, CoinBadge, Page, ScreenShell, TopBar, TrackThumb } from './ui';
import { ARENA_MAP, RACE_MAPS, mapDesc, mapName, seasonFor } from '../data/maps';
import type { SeasonId } from '../data/seasons';
import { MapCard, PlacePhoto, PlacePicker } from './MapCard';
import SeasonPicker from './SeasonPicker';
import { getCar, paintedCar } from '../data/cars';
import { CarPicture } from './CarPicture';
import { t, useLang, type TKey } from '../i18n';
import type { SaveData } from '../store/save';
import type { Difficulty, RaceConfig, ThemeId } from '../game/types';
import { PERKS } from '../game/combat/config';
import AbilityIcon from './AbilityIcon';

/** bots to race against (the grid holds 15 cars) */
const OPPONENTS = [1, 3, 5, 7, 9, 11, 14];

/** what the player chooses here; App adds car paint, driver and settings */
export type RaceSetup = Pick<RaceConfig, 'mapId' | 'theme' | 'season' | 'mode' | 'difficulty' | 'opponents' | 'items'>;

interface Props {
  save: SaveData;
  onBack: () => void;
  onGarage: () => void;
  /** opens the profile, where the perks are chosen */
  onProfile: () => void;
  onDifficulty: (d: Difficulty) => void;
  onStart: (cfg: RaceSetup) => void;
}

type SetupMode = 'race' | 'combat' | 'battle';

const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'impossible'];
const DIFF_STYLE: Record<Difficulty, string> = {
  easy: 'from-emerald-400/30 to-teal-600/30 ring-emerald-300',
  medium: 'from-sky-400/30 to-indigo-600/30 ring-sky-300',
  hard: 'from-orange-400/30 to-rose-600/30 ring-orange-300',
  impossible: 'from-fuchsia-500/40 to-black ring-fuchsia-400',
};
const DIFF_ICON: Record<Difficulty, string> = { easy: '🙂', medium: '😎', hard: '😤', impossible: '😈' };

export default function Setup({ save, onBack, onGarage, onProfile, onDifficulty, onStart }: Props) {
  useLang();
  const [mode, setMode] = useState<SetupMode>('race');
  const [mapId, setMapId] = useState(RACE_MAPS[0].id);
  const [laps, setLaps] = useState(3);
  const [arenaTheme, setArenaTheme] = useState<ThemeId>('tashkent');
  const [wanted, setWanted] = useState<SeasonId | undefined>();
  const [minutes, setMinutes] = useState(3);
  const [opponents, setOpponents] = useState(5);
  const [items, setItems] = useState(true);
  const difficulty = save.difficulty;
  const car = paintedCar(getCar(save.selectedCar), save.paints[save.selectedCar]);

  // the season stays chosen from map to map; a place without it shows itself as it is known
  const here = mode === 'battle' ? ({ mapId: 'arena', theme: arenaTheme } as const) : { mapId, theme: RACE_MAPS.find((x) => x.id === mapId)!.theme };
  const season = seasonFor(here.mapId, here.theme, wanted);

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
        <div className="flex items-center justify-between gap-3">
          <button onClick={onGarage} className="flex min-w-0 items-center gap-3 rounded-2xl bg-white/5 px-3 py-2 ring-1 ring-white/10 hover:bg-white/10">
            <CarPicture car={car} className="-my-1 h-11 w-20 shrink-0 rounded-lg" />
            <span className="min-w-0 text-left">
              <span className="block text-[10px] uppercase tracking-widest text-white/50">{t('setup.car')}</span>
              <span className="block truncate font-display text-sm">{car.name}</span>
            </span>
          </button>
          <button onClick={start} className="btn-primary shrink-0 text-base sm:!px-8 sm:text-xl">
            {t('setup.start')}
          </button>
        </div>
      }
    >
      <Page className="space-y-6">
        {/* mode */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {(
            [
              ['race', t('mode.race'), t('mode.raceSub')],
              ['combat', t('mode.combat'), t('mode.combatSub')],
              ['battle', t('mode.battle'), t('mode.battleSub')],
            ] as const
          ).map(([id, title, sub]) => (
            <button
              key={id}
              onClick={() => setMode(id)}
              className={`rounded-2xl p-3 text-left ring-2 transition sm:p-5 ${
                mode === id ? 'bg-gradient-to-br from-pink-500/30 to-violet-600/30 ring-pink-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'
              }`}
            >
              <div className="font-display text-xl sm:text-2xl">{title}</div>
              <div className="text-xs text-white/60 sm:text-sm">{sub}</div>
            </button>
          ))}
        </div>

        {/* difficulty */}
        <section>
          <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('setup.difficulty')}</h2>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {DIFFS.map((d) => (
              <button
                key={d}
                onClick={() => onDifficulty(d)}
                className={`rounded-2xl bg-gradient-to-br p-3 text-left ring-2 transition sm:p-4 ${
                  difficulty === d ? DIFF_STYLE[d] : 'from-white/5 to-white/5 ring-white/10 hover:from-white/10 hover:to-white/10'
                }`}
              >
                <div className="flex items-center gap-2 font-display text-lg">
                  <span className="text-2xl">{DIFF_ICON[d]}</span>
                  {t(`diff.${d}`)}
                </div>
                <div className="mt-1 text-xs text-white/65">{t(`diff.${d}Hint`)}</div>
              </button>
            ))}
          </div>
        </section>

        {/* perks taken into the race (chosen in the profile) */}
        <section className="panel flex flex-wrap items-center gap-3 p-3 sm:p-4">
          <h2 className="font-display text-lg uppercase tracking-wider text-white/80">{t('setup.perks')}</h2>
          <div className="flex min-w-0 flex-1 flex-wrap gap-2">
            {save.perks.length ? (
              save.perks.map((id) => {
                const def = PERKS.find((p) => p.id === id);
                return def ? (
                  <span key={id} className="flex items-center gap-1.5 rounded-full bg-white/10 py-1 pl-1 pr-3 text-sm font-bold ring-1 ring-white/15">
                    <AbilityIcon id={def.ability} className="h-6 w-6" />
                    {t(`perk.${id}` as TKey)}
                  </span>
                ) : null;
              })
            ) : (
              <span className="text-sm text-white/50">{t('setup.perksNone')}</span>
            )}
          </div>
          <button onClick={onProfile} className="btn-ghost !px-4 !py-2 text-sm">
            {t('setup.perksEdit')}
          </button>
        </section>

        {mode !== 'battle' ? (
          <>
            <section>
              <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('setup.track')}</h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {RACE_MAPS.map((m, i) => (
                  <MapCard key={m.id} map={m} active={m.id === mapId} onPick={() => setMapId(m.id)} delay={i * 50} />
                ))}
              </div>
            </section>
            <section>
              <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('setup.season')}</h2>
              <SeasonPicker {...here} value={season} onPick={setWanted} />
            </section>
            <div className="grid gap-6 lg:grid-cols-3">
              <section>
                <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('setup.laps')}</h2>
                <Choice value={laps} onPick={setLaps} options={[1, 2, 3, 4, 5].map((n) => ({ id: n, label: n }))} />
              </section>
              <section>
                <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('setup.opponents')}</h2>
                <Choice value={opponents} onPick={setOpponents} options={OPPONENTS.map((n) => ({ id: n, label: n }))} />
              </section>
              <section>
                <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('setup.items')}</h2>
                {mode === 'race' ? (
                  <Choice
                    value={items ? 'on' : 'off'}
                    onPick={(v) => setItems(v === 'on')}
                    options={[
                      { id: 'on', label: t('common.on') },
                      { id: 'off', label: t('common.off') },
                    ]}
                  />
                ) : (
                  <p className="rounded-2xl bg-white/5 px-4 py-3 text-sm text-white/60 ring-1 ring-white/10">{t('setup.itemsAlways')}</p>
                )}
              </section>
            </div>
          </>
        ) : (
          <>
            <section className="panel grid gap-4 p-4 sm:grid-cols-[260px_1fr] sm:p-6">
              <div className="relative h-44 overflow-hidden rounded-2xl ring-1 ring-white/15">
                <PlacePhoto id="arena" />
                <span className="absolute inset-0 bg-black/25" aria-hidden />
                <TrackThumb map={ARENA_MAP} className="absolute inset-x-8 inset-y-6 h-[calc(100%-48px)] w-[calc(100%-64px)] opacity-85" />
              </div>
              <div>
                <h3 className="font-display text-2xl">{mapName(ARENA_MAP)}</h3>
                <p className="mt-1 text-white/70">{mapDesc(ARENA_MAP)}</p>
                <ul className="mt-3 space-y-1 text-sm text-white/60">
                  <li>{t('setup.rule1')}</li>
                  <li>{t('setup.rule2')}</li>
                  <li>{t('setup.rule3')}</li>
                </ul>
              </div>
            </section>
            <section>
              <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('setup.arenaTheme')}</h2>
              <PlacePicker value={arenaTheme} onPick={setArenaTheme} />
            </section>
            <section>
              <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('setup.season')}</h2>
              <SeasonPicker {...here} value={season} onPick={setWanted} />
            </section>
            <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
              <section>
                <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">
                  {t('setup.duration')}: <span className="text-amber-300">{t('setup.min', { n: minutes })}</span>
                </h2>
                <div className="flex flex-wrap gap-2">
                  {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                    <button
                      key={n}
                      onClick={() => setMinutes(n)}
                      className={`h-10 w-10 rounded-xl font-display text-lg ring-2 transition sm:h-12 sm:w-12 sm:rounded-2xl sm:text-xl ${
                        minutes === n ? 'bg-gradient-to-b from-orange-400 to-rose-600 ring-white' : 'bg-white/5 ring-white/10 hover:bg-white/10'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </section>
              <section>
                <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('setup.opponents')}</h2>
                <Choice value={opponents} onPick={setOpponents} options={OPPONENTS.map((n) => ({ id: n, label: n }))} />
              </section>
            </div>
          </>
        )}
      </Page>
    </ScreenShell>
  );
}
