import { useEffect, useRef, useState } from 'react';
import CarPreview from './CarPreview';
import { CarPicture } from './CarPicture';
import { garageQuality } from './preload';
import Icon, { type IconId } from './Icon';
import { CoinBadge, ScreenShell, StatBar, Swatches, TopBar } from './ui';
import { CARS, carDesc, gameKmh, getCar, massKg, nextCar, paintedCar, topSpeed, zeroTo100 } from '../data/cars';
import { PHYSICS, kmh } from '../game/physics';
import { ACCESSORIES, HAIR_COLORS, HELMET_COLORS, PAINT_COLORS, SKIN_TONES, SUIT_COLORS, VISOR_COLORS, accessorySlot } from '../data/cosmetics';
import { fmtNum, t, useLang, type TKey } from '../i18n';
import type { SaveData } from '../store/save';
import type { Accessory, DriverLook } from '../game/types';

interface Props {
  save: SaveData;
  update: (fn: (s: SaveData) => SaveData) => void;
  onBack: () => void;
}

type Tab = 'cars' | 'paint' | 'driver';
const TABS: [Tab, TKey, IconId][] = [
  ['cars', 'garage.tabCars', 'garage'],
  ['paint', 'garage.tabPaint', 'paint'],
  ['driver', 'garage.tabDriver', 'helmet'],
];
/** the accessories, photographed on the driver (scripts/art/photos.ts) */
const photoOf = (a: Accessory) => new URL(`../assets/accessories/${a}.webp`, import.meta.url).href;

export default function Garage({ save, update, onBack }: Props) {
  useLang();
  const [tab, setTab] = useState<Tab>('cars');
  const [viewId, setViewId] = useState(save.selectedCar);
  const [helmet, setHelmet] = useState(false);
  /** driver view: 0 = from head to foot, 1 = only the head */
  const [zoom, setZoom] = useState(0);
  const base = getCar(viewId);
  const car = paintedCar(base, save.paints[base.id]);
  const owned = save.owned.includes(base.id);
  const selected = save.selectedCar === base.id;
  // cars are unlocked one after the other: only the next one is for sale
  const next = nextCar(save.owned);
  const isNext = next?.id === base.id;
  const canBuy = isNext && save.coins >= base.price;

  const buy = () => {
    if (owned || !canBuy) return;
    update((s) => (nextCar(s.owned)?.id === base.id && s.coins >= base.price ? { ...s, coins: s.coins - base.price, owned: [...s.owned, base.id], selectedCar: base.id } : s));
  };
  const select = () => update((s) => ({ ...s, selectedCar: base.id }));
  const setPaint = (key: 'color' | 'accent', c: string) =>
    update((s) => ({ ...s, paints: { ...s.paints, [base.id]: { color: car.color, accent: car.accent, [key]: c } } }));
  const resetPaint = () =>
    update((s) => {
      const paints = { ...s.paints };
      delete paints[base.id];
      return { ...s, paints };
    });
  const setLook = (patch: Partial<DriverLook>) => update((s) => ({ ...s, driver: { ...s.driver, ...patch } }));

  const toggleAccessory = (a: Accessory, price: number) => {
    // the camera goes where the change is to be seen
    const slot = accessorySlot(a);
    setHelmet(false);
    setZoom(slot === 'back' ? 0 : slot === 'neck' ? 0.62 : 1);
    update((s) => {
      const wearing = s.driver.accessories.includes(a);
      if (!s.ownedAccessories.includes(a)) {
        if (s.coins < price) return s;
        // buying puts it straight on
        const accessories = [...s.driver.accessories.filter((x) => accessorySlot(x) !== accessorySlot(a)), a];
        return { ...s, coins: s.coins - price, ownedAccessories: [...s.ownedAccessories, a], driver: { ...s.driver, accessories } };
      }
      const accessories = wearing
        ? s.driver.accessories.filter((x) => x !== a)
        : [...s.driver.accessories.filter((x) => accessorySlot(x) !== accessorySlot(a)), a];
      return { ...s, driver: { ...s.driver, accessories } };
    });
  };

  /** the car in view is always somewhere in the visible part of the list when the page opens */
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[data-active=true]')?.scrollIntoView({ block: 'nearest' });
  }, [tab]);

  return (
    <ScreenShell fit bar={<TopBar title={t('garage.title')} onBack={onBack} right={<CoinBadge coins={save.coins} />} />}>
      {/* the page stands still: the car on one side, the lists on the other, and only the lists scroll */}
      <div className="mx-auto grid h-full max-w-7xl grid-rows-[auto_minmax(0,1fr)] gap-3 px-3 pb-3 pt-3 sm:px-8 sm:pb-6 sm:pt-5 lg:grid-cols-[1.25fr_1fr] lg:grid-rows-[minmax(0,1fr)] lg:gap-5 short:grid-cols-[1.1fr_1fr] short:grid-rows-[minmax(0,1fr)] short:px-4 short:py-2">
        {/* showcase */}
        <section className="panel flex min-h-0 flex-col overflow-hidden">
          <div className={`relative ${tab === 'driver' ? 'h-[36dvh]' : 'h-[27dvh] sm:h-[32dvh]'} min-h-[9rem] w-full shrink-0 bg-gradient-to-b from-indigo-950/60 to-black/40 lg:h-auto lg:min-h-0 lg:flex-1 lg:shrink short:h-auto short:min-h-0 short:flex-1 short:shrink`}>
            <CarPreview
              car={car}
              driver={save.driver}
              view={tab === 'driver' ? 'driver' : 'car'}
              helmet={helmet}
              zoom={zoom}
              quality={garageQuality(save)}
              className="absolute inset-0 cursor-grab active:cursor-grabbing"
            />
            {tab !== 'driver' && (
              <span className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/50 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-white/80 ring-1 ring-white/10">
                {t(`body.${base.body}` as TKey)} · {base.year}
              </span>
            )}
            <span className="pointer-events-none absolute right-3 top-3.5 hidden text-xs text-white/50 sm:block short:hidden">{t('garage.rotate')}</span>
          </div>
          {tab === 'driver' ? (
            <div className="grid shrink-0 grid-cols-2 gap-2 p-3 sm:gap-3 sm:p-5 short:p-2.5">
              <button onClick={() => setHelmet((h) => !h)} aria-pressed={helmet} className="btn-ghost flex items-center justify-center gap-2 !px-3 !py-2 text-sm">
                <Icon id="helmet" />
                <span className="truncate">{t(helmet ? 'garage.noHelmet' : 'garage.showHelmet')}</span>
              </button>
              <button onClick={() => setZoom((z) => (z ? 0 : 1))} aria-pressed={zoom > 0} className="btn-ghost flex items-center justify-center gap-2 !px-3 !py-2 text-sm">
                <Icon id={zoom ? 'user' : 'zoom'} />
                <span className="truncate">{t(zoom ? 'garage.wholeFigure' : 'garage.closeUp')}</span>
              </button>
            </div>
          ) : (
            <div className="shrink-0 space-y-2.5 p-3 sm:space-y-3 sm:p-5 short:space-y-1.5 short:p-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="truncate font-display text-xl sm:text-3xl short:text-lg">{base.name}</h2>
                  <div className="truncate text-xs text-white/60 sm:text-sm">
                    {t('garage.maxSpeed', { v: gameKmh(base), n: Math.round(kmh(topSpeed(base) * PHYSICS.NITRO_TOP)) })}
                    <span className="hidden text-white/40 sm:inline"> · {t('garage.realSpeed', { v: base.realKmh })}</span>
                  </div>
                </div>
                {/* the one thing to do with this car: always in the same place, never scrolled away */}
                {owned ? (
                  <button onClick={select} disabled={selected} className={`${selected ? 'btn-ghost !bg-emerald-400/20 !text-emerald-200' : 'btn-primary'} shrink-0 !px-4 !py-2 text-sm disabled:!opacity-100 sm:!px-6 sm:text-base`}>
                    {selected ? t('garage.selected') : t('garage.select')}
                  </button>
                ) : (
                  <button onClick={buy} disabled={!canBuy} className="btn-primary shrink-0 !px-4 !py-2 text-sm sm:!px-6 sm:text-base">
                    {t('garage.buy', { price: fmtNum(base.price) })}
                  </button>
                )}
              </div>
              {!owned && !isNext && next && (
                <p className="flex items-center gap-2 text-sm text-amber-200 short:text-xs">
                  <Icon id="lock" className="h-4 w-4 shrink-0" /> {t('garage.first', { car: next.name })}
                </p>
              )}
              {!owned && isNext && !canBuy && <p className="text-sm text-rose-300 short:text-xs">{t('garage.notEnough', { n: fmtNum(base.price - save.coins) })}</p>}
              <p className="hidden text-sm text-white/70 lg:tall:block">{carDesc(base)}</p>
              <div className="hidden flex-wrap gap-2 text-xs font-bold sm:flex short:hidden">
                {(
                  [
                    ['clock', t('garage.zeroTo100', { v: zeroTo100(base).toFixed(1) })],
                    ['weight', t('garage.mass', { v: fmtNum(massKg(base)) })],
                    ['settings', base.engine.toUpperCase()],
                  ] as const
                ).map(([icon, text]) => (
                  <span key={icon} className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1">
                    <Icon id={icon} className="h-3.5 w-3.5" /> {text}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-x-5 gap-y-1.5 sm:gap-y-2.5 short:hidden">
                <StatBar label={t('stat.speed')} value={base.stats.speed} color="from-rose-400 to-orange-400" />
                <StatBar label={t('stat.accel')} value={base.stats.accel} color="from-amber-300 to-yellow-500" />
                <StatBar label={t('stat.handling')} value={base.stats.handling} color="from-emerald-300 to-teal-500" />
                <StatBar label={t('stat.braking')} value={base.stats.braking} color="from-sky-300 to-blue-500" />
              </div>
            </div>
          )}
        </section>

        {/* the lists */}
        <section className="flex min-h-0 flex-col gap-3 short:gap-2">
          <div role="tablist" className="grid shrink-0 grid-cols-3 gap-2">
            {TABS.map(([id, label, icon]) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`flex items-center justify-center gap-2 rounded-2xl px-2 py-2.5 font-display text-sm ring-2 transition sm:text-base short:py-1.5 short:text-sm ${
                  tab === id ? 'bg-gradient-to-br from-pink-500/40 to-violet-600/40 ring-pink-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'
                }`}
              >
                <Icon id={icon} className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" />
                <span className="truncate">{t(label)}</span>
              </button>
            ))}
          </div>
          <div ref={list} data-garage-list className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain rounded-2xl p-1 scrollbar-thin">
            {tab === 'cars' && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 short:grid-cols-2">
                {CARS.map((c0, i) => {
                  const c = paintedCar(c0, save.paints[c0.id]);
                  const own = save.owned.includes(c.id);
                  const active = c.id === viewId;
                  return (
                    <button
                      key={c.id}
                      data-active={active}
                      onClick={() => setViewId(c.id)}
                      className={`group relative min-w-0 overflow-hidden rounded-2xl p-2 text-left ring-2 transition ${
                        active ? 'bg-white/15 ring-pink-400' : 'bg-white/[0.05] ring-white/10 hover:bg-white/10'
                      }`}
                    >
                      <CarPicture car={c} className="mb-2 aspect-[16/9] rounded-xl" />
                      <div className="truncate font-display text-sm">{c.name}</div>
                      <div className="truncate text-xs text-white/50">
                        {t(`body.${c.body}` as TKey)} · {c.year}
                      </div>
                      <div className="mt-0.5 text-xs font-bold">
                        {save.selectedCar === c.id ? (
                          <span className="text-emerald-300">{t('garage.inGame')}</span>
                        ) : own ? (
                          <span className="text-sky-300">{t('garage.owned')}</span>
                        ) : (
                          <span className="text-amber-300">{fmtNum(c.price)} $</span>
                        )}
                      </div>
                      <span className="absolute left-1.5 top-1.5 rounded-full bg-black/55 px-2 py-0.5 font-display text-[11px] text-white/80">{i + 1}</span>
                      {!own && (
                        <span className={`absolute right-1.5 top-1.5 rounded-full p-1 ${next?.id === c.id ? 'bg-amber-300 text-black' : 'bg-black/55 text-white/70'}`}>
                          <Icon id={next?.id === c.id ? 'key' : 'lock'} className="h-3.5 w-3.5" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {tab === 'paint' && (
              <div className="panel space-y-5 p-4 sm:p-5">
                {owned ? (
                  <>
                    <div>
                      <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-white/60">{t('garage.bodyColor')}</h4>
                      <Swatches colors={PAINT_COLORS} value={car.color} onPick={(c) => setPaint('color', c)} />
                    </div>
                    <div>
                      <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-white/60">{t('garage.accentColor')}</h4>
                      <Swatches colors={PAINT_COLORS} value={car.accent} onPick={(c) => setPaint('accent', c)} />
                    </div>
                    <button onClick={resetPaint} className="btn-ghost w-full !py-2 text-sm">
                      {t('garage.resetPaint')}
                    </button>
                  </>
                ) : (
                  <p className="flex items-center gap-2 text-white/70">
                    <Icon id="lock" className="h-5 w-5 shrink-0" /> {t('garage.paintOwnedOnly')}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  {CARS.filter((c) => save.owned.includes(c.id)).map((c) => (
                    <button
                      key={c.id}
                      data-active={c.id === viewId}
                      onClick={() => setViewId(c.id)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold ring-2 ${c.id === viewId ? 'bg-white/20 ring-pink-400' : 'bg-white/5 ring-white/10'}`}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === 'driver' && (
              <div className="panel space-y-5 p-4 sm:p-5">
                {(
                  [
                    ['garage.skin', 'skin', SKIN_TONES],
                    ['garage.suit', 'suit', SUIT_COLORS],
                    ['garage.suitAccent', 'suitAccent', SUIT_COLORS],
                    ['garage.helmet', 'helmet', HELMET_COLORS],
                    ['garage.visor', 'visor', VISOR_COLORS],
                    ['garage.hair', 'hair', HAIR_COLORS],
                  ] as const
                ).map(([label, key, colors]) => (
                  <div key={key}>
                    <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-white/60">{t(label)}</h4>
                    <Swatches
                      colors={colors}
                      value={save.driver[key]}
                      onPick={(c) => {
                        if (key === 'helmet' || key === 'visor') setHelmet(true);
                        else if (key === 'hair' || key === 'skin') setHelmet(false);
                        setZoom(key === 'suit' || key === 'suitAccent' ? 0 : 1);
                        setLook({ [key]: c });
                      }}
                    />
                  </div>
                ))}
                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-white/60">{t('garage.accessories')}</h4>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {ACCESSORIES.map((a) => {
                      const own = save.ownedAccessories.includes(a.id);
                      const wearing = save.driver.accessories.includes(a.id);
                      const afford = save.coins >= a.price;
                      return (
                        <button
                          key={a.id}
                          disabled={!own && !afford}
                          onClick={() => toggleAccessory(a.id, a.price)}
                          className={`min-w-0 overflow-hidden rounded-2xl text-left ring-2 transition disabled:opacity-40 ${
                            wearing ? 'bg-emerald-500/20 ring-emerald-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'
                          }`}
                        >
                          <img src={photoOf(a.id)} alt="" draggable={false} className="aspect-[4/3] w-full bg-gradient-to-b from-indigo-400/25 to-violet-900/20 object-contain" />
                          <div className="truncate px-3 pt-2 font-bold">{t(`acc.${a.id}` as TKey)}</div>
                          <div className="px-3 pb-2.5 text-xs font-bold">
                            {!own ? (
                              <span className="text-amber-300">{t('garage.buyAcc', { price: fmtNum(a.price) })}</span>
                            ) : wearing ? (
                              <span className="text-emerald-300">✓ {t('garage.takeOff')}</span>
                            ) : (
                              <span className="text-sky-300">{t('garage.wear')}</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </ScreenShell>
  );
}
