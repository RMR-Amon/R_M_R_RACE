import { useEffect, useRef, useState, type ReactNode } from 'react';
import AbilityIcon from './AbilityIcon';
import { CarPicture } from './CarPicture';
import Logo from './Logo';
import { PlacePhoto } from './MapCard';
import { PlayerCard } from './PlayerCard';
import { SeasonFilm } from './SeasonPicker';
import Icon, { type IconId } from './Icon';
import { profileFromSave } from './multiplayer/common';
import { myPhotoSrc } from './profilePhotos';
import { SHOTS, type ShotId } from './infoShots';
import { MENU_STILL } from './films';
import { ScreenShell, TopBar } from './ui';
import { CARS, carDesc, gameKmh } from '../data/cars';
import { ENGINE_FACTS } from '../data/engineFacts';
import { RACE_MAPS, mapDesc, mapName, seasonsOf } from '../data/maps';
import { LICENCE_LINKS, PLACES, type PlaceId } from '../data/places';
import { RECORDINGS } from '../data/recordings';
import { SEASON_IDS, SEASON_INFO, seasonDesc, seasonName } from '../data/seasons';
import { PERK_SLOTS } from '../game/combat/config';
import { ABILITY_INFO, ABILITY_LIST, abilityName, abilityUse } from '../game/combat/info';
import { ACTIONS, keyLabel, padLabel, type Action } from '../game/bindings';
import type { CarDef } from '../game/types';
import { fmtNum, t, useLang, type TKey } from '../i18n';
import { NET } from '../net/config';
import type { SaveData } from '../store/save';

const PARTS = ['about', 'cars', 'places', 'modes', 'track', 'abilities', 'controls', 'progress', 'authors'] as const;
type Part = (typeof PARTS)[number];
const CLASSES: CarDef['body'][] = ['rally', 'gt', 'proto', 'hyper', 'f1'];

/** everything there is to know about the game, in blocks with pictures */
export default function Info({ save, onBack }: { save: SaveData; onBack: () => void }) {
  useLang();
  const body = useRef<HTMLDivElement>(null);
  const chips = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<Part>('about');

  // the block that is being read is marked in the row of links
  useEffect(() => {
    const root = body.current?.closest('main');
    if (!root) return;
    const seen = () => {
      const line = root.getBoundingClientRect().top + root.clientHeight * 0.3;
      let now: Part = PARTS[0];
      for (const p of PARTS) {
        const el = document.getElementById(`info-${p}`);
        if (el && el.getBoundingClientRect().top <= line) now = p;
      }
      // the last block may be too short to reach the line
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4) now = PARTS[PARTS.length - 1];
      setAt(now);
    };
    seen();
    root.addEventListener('scroll', seen, { passive: true });
    return () => root.removeEventListener('scroll', seen);
  }, []);
  useEffect(() => {
    const row = chips.current;
    const chip = row?.querySelector<HTMLElement>(`[data-part="${at}"]`);
    if (row && chip) row.scrollTo({ left: chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2, behavior: 'smooth' });
  }, [at]);

  const go = (p: Part) => document.getElementById(`info-${p}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <ScreenShell
      bar={
        <>
          <TopBar title={t('info.title')} onBack={onBack} />
          <nav className="border-b border-white/10 bg-ink/80 safe-x">
            <div ref={chips} className="relative mx-auto flex max-w-7xl gap-2 overflow-x-auto px-3 py-2 scrollbar-none sm:px-8 lg:justify-center">
              {PARTS.map((p) => (
                <button
                  key={p}
                  data-part={p}
                  onClick={() => go(p)}
                  aria-current={at === p}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-extrabold transition ${at === p ? 'bg-white text-ink-2' : 'bg-white/[0.07] text-white/75 hover:bg-white/15 hover:text-white'}`}
                >
                  {t(`info.nav.${p}`)}
                </button>
              ))}
            </div>
          </nav>
        </>
      }
    >
      <div ref={body} className="mx-auto max-w-7xl space-y-6 px-4 pb-12 pt-5 sm:space-y-8 sm:px-8 sm:pt-7">
        <About />
        <Cars />
        <Block id="places" lead={t('info.places')}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {RACE_MAPS.map((m) => (
              <PhotoCard
                key={m.id}
                id={m.theme}
                title={mapName(m)}
                text={mapDesc(m)}
                note={
                  <span className="mt-1 flex gap-1.5" aria-label={seasonsOf(m.id, m.theme).map(seasonName).join(', ')}>
                    {seasonsOf(m.id, m.theme).map((s) => (
                      <span key={s} title={seasonName(s)} className="grid h-6 w-6 place-items-center rounded-full bg-black/45 ring-1 ring-white/15" style={{ color: SEASON_INFO[s].accent }}>
                        <Icon id={s} bold className="h-3.5 w-3.5" />
                      </span>
                    ))}
                  </span>
                }
              />
            ))}
          </div>
          <h3 className="mt-7 font-display text-xl">{t('info.seasons')}</h3>
          <p className="mt-1 max-w-3xl text-white/70">{t('info.seasons.d')}</p>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {SEASON_IDS.map((s) => (
              <figure key={s} className="overflow-hidden rounded-2xl bg-black/30 ring-1 ring-white/10">
                <div className="relative aspect-video">
                  <SeasonFilm id={s} className="absolute inset-0 h-full w-full object-cover" />
                  <span className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent to-60%" aria-hidden />
                  <figcaption className="absolute bottom-2.5 left-3 flex items-center gap-2">
                    <span style={{ color: SEASON_INFO[s].accent }} className="drop-shadow-[0_1px_3px_rgba(0,0,0,.9)]">
                      <Icon id={s} bold className="h-5 w-5" />
                    </span>
                    <span className="text-shadow font-display text-lg uppercase leading-none">{seasonName(s)}</span>
                  </figcaption>
                </div>
                <p className="px-3 py-2.5 text-sm text-white/75">{seasonDesc(s)}</p>
              </figure>
            ))}
          </div>
        </Block>
        <Block id="modes">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Shot id="story" title={t('info.m.story')} text={t('info.m.story.d')} />
            <Shot id="race" title={t('mode.race')} text={t('info.m.race.d')} />
            <Shot id="combat" title={t('mode.combat')} text={t('mode.combatSub')} />
            <Shot id="battle" title={t('mode.battle')} text={t('mode.battleSub')} />
            <Shot id="online" title={t('info.m.online')} text={t('info.m.online.d', { q: t('on.quick') })} />
            <Shot id="lan" title={t('info.m.lan')} text={t('info.m.lan.d')} />
          </div>
        </Block>
        <Block id="track">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {(['boost', 'jump', 'cut', 'tunnel', 'wall', 'drift'] as const).map((id) => (
              <Shot key={id} id={id} title={t(`info.t.${id}`)} text={t(`info.t.${id}.d`)} />
            ))}
          </div>
        </Block>
        <Block id="abilities" lead={t('info.abilities')}>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {ABILITY_LIST.map((a) => (
              <div key={a} className="rounded-2xl bg-black/30 p-3.5 ring-1 ring-white/10" style={{ boxShadow: `inset 0 2px 0 ${ABILITY_INFO[a].color}` }}>
                <div className="flex items-center gap-3">
                  <AbilityIcon id={a} className="h-12 w-12" />
                  <span className="font-display text-lg">{abilityName(a)}</span>
                </div>
                <dl className="mt-2.5 space-y-1.5 text-sm text-white/75">
                  <div className="flex gap-2">
                    <dt className="text-amber-300">▲</dt>
                    <dd>{abilityUse(a, 1)}</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="text-sky-300">▼</dt>
                    <dd>{abilityUse(a, -1)}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
          <p className="mt-4 flex items-start gap-2 text-white/70">
            <span className="mt-0.5 text-rose-400">
              <Icon id="heart" bold className="h-4 w-4" />
            </span>
            {t('info.hp')}
          </p>
        </Block>
        <Controls save={save} />
        <Progress save={save} />
        <Authors />
      </div>
    </ScreenShell>
  );
}

function Block({ id, lead, children }: { id: Part; lead?: ReactNode; children: ReactNode }) {
  return (
    <section id={`info-${id}`} className="panel scroll-mt-4 p-4 sm:p-6">
      <h2 className="flex items-center gap-3 font-display text-2xl uppercase tracking-wide sm:text-3xl">
        <span className="h-6 w-2.5 -skew-x-12 bg-gradient-to-b from-orange-400 to-rose-600" aria-hidden />
        {t(`info.nav.${id}`)}
      </h2>
      {lead && <p className="mt-2 max-w-3xl text-white/75">{lead}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function About() {
  const facts: [number, TKey][] = [
    [CARS.length, 'info.fact.cars'],
    [RACE_MAPS.length, 'info.fact.places'],
    [SEASON_IDS.length, 'info.fact.seasons'],
    [100, 'info.fact.levels'],
    [ABILITY_LIST.length, 'info.fact.abilities'],
    [NET.MAX_PLAYERS, 'info.fact.players'],
  ];
  return (
    <section id="info-about" className="relative scroll-mt-4 overflow-hidden rounded-3xl ring-1 ring-white/15">
      <img src={MENU_STILL} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-r from-ink/95 via-ink/75 to-ink/25" />
      <div className="relative p-5 sm:p-9">
        <Logo still className="w-full max-w-[17rem] sm:max-w-[24rem]" />
        <p className="mt-5 max-w-2xl text-shadow sm:text-lg">{t('info.about1')}</p>
        <p className="mt-2 max-w-2xl text-white/85 text-shadow sm:text-lg">{t('info.about2', { n: NET.MAX_PLAYERS })}</p>
        <div className="mt-6 grid max-w-4xl grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {facts.map(([n, k]) => (
            <div key={k} className="rounded-2xl bg-black/50 px-3 py-2.5 ring-1 ring-white/15">
              <div className="font-display text-3xl leading-none">{n}</div>
              <div className="mt-1 text-xs font-bold leading-tight text-white/70">{t(k)}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function engineLine(id: string) {
  const e = ENGINE_FACTS[id];
  if (!e) return '';
  return [`${e.layout} · ${t('info.litres', { n: fmtNum(e.litres) })}`, e.diesel && t('info.diesel'), e.turbo && t('info.turbo'), e.hybrid && t('info.hybrid')].filter(Boolean).join(' · ');
}

function Cars() {
  const [cls, setCls] = useState<CarDef['body']>('f1');
  return (
    <Block id="cars" lead={t('info.cars')}>
      <div className="flex flex-wrap gap-2">
        {CLASSES.map((c) => (
          <button
            key={c}
            onClick={() => setCls(c)}
            aria-pressed={cls === c}
            className={`rounded-xl px-3.5 py-2 font-display text-sm ring-2 transition ${cls === c ? 'bg-gradient-to-b from-orange-400 to-rose-600 ring-white' : 'bg-white/5 ring-white/10 hover:bg-white/10'}`}
          >
            {t(`body.${c}` as TKey)}
          </button>
        ))}
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {CARS.filter((c) => c.body === cls).map((c) => (
          <article key={c.id} className="overflow-hidden rounded-2xl bg-black/30 ring-1 ring-white/10">
            <CarPicture car={c} className="aspect-[16/9]">
              <span className="absolute left-2 top-2 rounded-lg bg-black/60 px-2 py-0.5 font-display text-xs">#{c.rank + 1}</span>
              <span className="absolute right-2 top-2 rounded-lg bg-black/60 px-2 py-0.5 font-display text-xs">
                {gameKmh(c)} {t('hud.kmh')}
              </span>
            </CarPicture>
            <div className="p-3.5">
              <h3 className="font-display text-lg leading-tight">{c.name}</h3>
              <p className="text-xs font-bold text-amber-200/90">
                {c.year} · {engineLine(c.id)} · {t('info.realKmh', { v: c.realKmh })}
              </p>
              <p className="mt-1.5 text-sm text-white/70">{carDesc(c)}</p>
            </div>
          </article>
        ))}
      </div>
    </Block>
  );
}

function PhotoCard({ id, title, text, note }: { id: PlaceId; title: string; text: string; note: ReactNode }) {
  return (
    <div className="relative flex min-h-[13rem] flex-col justify-end overflow-hidden rounded-2xl ring-1 ring-white/10">
      <PlacePhoto id={id} />
      <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-transparent" aria-hidden />
      <div className="relative p-3.5">
        <div className="font-display text-lg leading-tight text-shadow">{title}</div>
        {note}
        <p className="mt-1 text-sm text-white/85 text-shadow">{text}</p>
      </div>
    </div>
  );
}

/** a picture of the game and what it shows */
function Shot({ id, title, text }: { id: ShotId; title: string; text: string }) {
  return (
    <figure className="overflow-hidden rounded-2xl bg-black/30 ring-1 ring-white/10">
      <img src={SHOTS[id]} alt="" loading="lazy" draggable={false} className="aspect-[16/9] w-full bg-white/5 object-cover" />
      <figcaption className="p-3.5">
        <div className="font-display text-lg leading-tight">{title}</div>
        <p className="mt-1 text-sm text-white/75">{text}</p>
      </figcaption>
    </figure>
  );
}

const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="inline-grid min-w-[2rem] place-items-center rounded-lg border-b-2 border-black/40 bg-white/15 px-2 py-0.5 font-display text-sm ring-1 ring-white/20">{children}</kbd>
);

function Controls({ save }: { save: SaveData }) {
  const b = save.bindings;
  const rows = (has: (a: Action) => boolean, keys: (a: Action) => ReactNode) => (
    <dl className="space-y-1.5">
      {ACTIONS.filter(has).map((a) => (
        <div key={a} className="flex items-center justify-between gap-3 border-b border-white/5 pb-1.5 last:border-0">
          <dt className="text-sm text-white/75">{t(`ctl.${a}` as TKey)}</dt>
          <dd className="flex shrink-0 gap-1.5">{keys(a)}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <Block id="controls" lead={t('info.c.change')}>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/10">
          <h3 className="mb-3 flex items-center gap-2 font-display text-lg">
            <span className="text-brand-300">
              <Icon id="keyboard" />
            </span>
            {t('info.c.keys')}
          </h3>
          {rows((a) => b.keys[a].length > 0, (a) => b.keys[a].slice(0, 2).map((k) => <Key key={k}>{keyLabel(k)}</Key>))}
        </div>
        <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/10">
          <h3 className="mb-3 flex items-center gap-2 font-display text-lg">
            <span className="text-brand-300">
              <Icon id="pad" />
            </span>
            {t('info.c.pad')}
          </h3>
          {rows((a) => b.pad[a] >= 0, (a) => <Key>{padLabel(b.pad[a])}</Key>)}
        </div>
        <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/10">
          <h3 className="mb-3 flex items-center gap-2 font-display text-lg">
            <span className="text-brand-300">
              <Icon id="phone" />
            </span>
            {t('info.c.phone')}
          </h3>
          <img src={SHOTS.phone} alt="" loading="lazy" draggable={false} className="w-full rounded-xl bg-white/5 ring-1 ring-white/15" />
          <p className="mt-3 text-sm text-white/75">{t('settings.touchHint')}</p>
        </div>
      </div>
    </Block>
  );
}

function Progress({ save }: { save: SaveData }) {
  const tiles: [IconId, string, TKey, string][] = [
    ['coins', 'text-amber-300', 'info.p.coins', t('info.p.coins.d')],
    ['star', 'text-amber-200', 'info.p.level', t('info.p.level.d')],
    ['puzzle', 'text-emerald-300', 'profile.perks', t('info.p.perks.d', { n: PERK_SLOTS })],
    ['card', 'text-sky-300', 'info.p.look', t('info.p.look.d')],
  ];
  return (
    <Block id="progress">
      <div className="grid items-center gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="grid gap-3 sm:grid-cols-2">
          {tiles.map(([icon, tint, title, text]) => (
            <div key={title} className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/10">
              <h3 className="flex items-center gap-2 font-display text-lg">
                <span className={tint}>
                  <Icon id={icon} />
                </span>
                {t(title)}
              </h3>
              <p className="mt-1 text-sm text-white/75">{text}</p>
            </div>
          ))}
        </div>
        <div className="mx-auto w-full max-w-[16rem]">
          <PlayerCard player={profileFromSave(save)} src={myPhotoSrc(save.photo)} foot={null} />
        </div>
      </div>
    </Block>
  );
}

function Link({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="font-bold text-sky-300 underline-offset-2 hover:underline">
      {children}
    </a>
  );
}

function Authors() {
  return (
    <Block id="authors" lead={t('info.authors')}>
      <div className="grid gap-4 text-sm lg:grid-cols-3">
        <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/10">
          <h3 className="mb-2 font-display text-lg">{t('info.a.photos')}</h3>
          <ul className="space-y-1.5 text-white/70">
            {Object.entries(PLACES).map(([id, p]) => (
              <li key={id}>
                <Link href={p.link}>{p.title}</Link> — {p.author}, <Link href={LICENCE_LINKS[p.licence]}>{p.licence}</Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/10">
          <h3 className="mb-2 font-display text-lg">{t('info.a.sounds')}</h3>
          <p className="mb-2 text-white/60">{t('info.a.sounds.d')}</p>
          <ul className="space-y-1.5 text-white/70">
            {RECORDINGS.map((r) => (
              <li key={r.link}>
                <Link href={r.link}>{r.title}</Link> — {r.author}, {r.licence}
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-2xl bg-black/30 p-4 ring-1 ring-white/10">
          <h3 className="mb-2 font-display text-lg">{t('info.a.fonts')}</h3>
          <ul className="space-y-1.5 text-white/70">
            <li>
              <Link href="https://fonts.google.com/specimen/Nunito">Nunito</Link>, <Link href="https://fonts.google.com/specimen/Russo+One">Russo One</Link> — SIL Open Font License 1.1
            </li>
            <li>
              <Link href="https://threejs.org/">three.js</Link>, <Link href="https://react.dev/">React</Link> — MIT
            </li>
          </ul>
          <h3 className="mb-2 mt-4 font-display text-lg">{t('info.a.driver')}</h3>
          <ul className="space-y-1.5 text-white/70">
            <li>
              <Link href="https://www.makehumancommunity.org/">MakeHuman Community</Link> — {t('info.a.driver.d')}, <Link href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</Link>
            </li>
            <li>
              {t('info.a.suit')} <Link href="https://files.makehumancommunity.org/asset_packs/suits03/suits03_cc-by.zip">elvs_race_suit_male1</Link> — Elvaerwyn, CC BY
            </li>
          </ul>
        </div>
      </div>
    </Block>
  );
}
