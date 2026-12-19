/**
 * The rating: the player's own results on every map, in every mode and on every level, with the medal and
 * the place each of them has, and the lists of all players (the whole world, or the local network).
 * The rules are in data/rating.ts, the talking in net/rating.ts.
 */
import { useState, type ReactNode } from 'react';
import Icon, { type IconId } from './Icon';
import { PlacePhoto } from './MapCard';
import { Avatar, LevelBadge, PlayerName } from './PlayerCard';
import { CarPicture } from './CarPicture';
import { NamePrompt } from './NameEditor';
import { photoSrc, myPhotoSrc } from './profilePhotos';
import TierBadge, { TIER_TEXT, tierName } from './TierBadge';
import { Page, ScreenShell, Tabs, TopBar } from './ui';
import { Banner, profileFromSave } from './multiplayer/common';
import { MODE_ICON } from './match';
import { getCar } from '../data/cars';
import { DEFAULT_LOOK } from '../data/cosmetics';
import { RACE_MAPS, getMap, mapName } from '../data/maps';
import { seasonName } from '../data/seasons';
import { STORY } from '../data/story';
import {
  BATTLE_MINUTES,
  RATED_LEVELS,
  TIERS,
  bestOf,
  boardId,
  goalOf,
  isTime,
  lapText,
  leagueOf,
  parseBoard,
  storyBoard,
  tierOf,
  totalPoints,
  type RatedLevel,
  type Rec,
} from '../data/rating';
import { COUNT_MAX, ratingId, ratingTag, type BoardPage, type RatingRow } from '../net/ratingApi';
import { rating, ratingHomes, useBoard, useRating, useStanding, type RatingHome } from '../net/rating';
import { fmtNum, t, useLang } from '../i18n';
import type { SaveData } from '../store/save';
import type { MatchMode } from '../net/protocol';

/** what to drive for a result: the page that sets up a race opens with it */
export interface RaceWish {
  mode: MatchMode;
  mapId?: string;
  minutes?: number;
  level: RatedLevel | 'any';
}

interface Props {
  save: SaveData;
  update: (fn: (s: SaveData) => SaveData) => void;
  onBack: () => void;
  onRace: (w: RaceWish) => void;
  onStory: () => void;
}

type Tab = 'me' | 'all' | 'race' | 'combat' | 'battle' | 'story';
type Level = RatedLevel | 'any';

const LEVELS: readonly Level[] = ['any', ...RATED_LEVELS];
export const ratedLevelName = (l: Level) => (l === 'any' ? t('rt.anyLevel') : l === 'mp' ? t('rt.mp') : t(`diff.${l}`));

/** a value as its board shows it: a time, points, levels of the story */
export function ratedValue(board: string, v: number): string {
  const b = parseBoard(board);
  if (b && isTime(b)) return lapText(v);
  return board === storyBoard('all') ? `${v}/${STORY.length}` : fmtNum(v);
}

const placeText = (place: number) => (place > COUNT_MAX ? `${fmtNum(COUNT_MAX)}+` : fmtNum(place));

/** small buttons, one of them is chosen */
function Chips<T extends string | number>({ items, value, onPick, name, label }: { items: readonly T[]; value: T; onPick: (v: T) => void; name: (v: T) => string; label: string }) {
  return (
    <div role="group" aria-label={label} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 py-1 scrollbar-none">
      {items.map((x) => (
        <button
          key={x}
          type="button"
          data-chip={x}
          aria-pressed={x === value}
          onClick={() => onPick(x)}
          className={`shrink-0 rounded-lg px-3 py-1.5 font-display text-xs uppercase tracking-wide ring-1 transition sm:text-sm ${
            x === value ? 'bg-brand-600 text-white ring-brand-300/70' : 'bg-white/[0.06] text-white/65 ring-white/10 hover:bg-white/[0.13] hover:text-white'
          }`}
        >
          {name(x)}
        </button>
      ))}
    </div>
  );
}

export default function Rating({ save, update, onBack, onRace, onStory }: Props) {
  useLang();
  const view = useRating();
  const homes = ratingHomes();
  const [tab, setTab] = useState<Tab>('me');
  const [level, setLevel] = useState<Level>('any');
  const [mapId, setMapId] = useState(RACE_MAPS[0].id);
  const [minutes, setMinutes] = useState(3);
  const [story, setStory] = useState<number | 'all'>('all');
  const [picked, setPicked] = useState<RatingHome | null>(null);
  const [naming, setNaming] = useState(false);
  // until the player chooses: the world, unless only the network answers
  const home = picked ?? (homes.length > 1 && view.state.world && view.state.world !== 'ok' && view.state.lan === 'ok' ? 'lan' : (homes[0] ?? null));
  const id = ratingId(save.ratingKey);
  const board =
    tab === 'race' || tab === 'combat' ? boardId(tab, mapId, level) : tab === 'battle' ? boardId('battle', minutes, level) : tab === 'story' ? storyBoard(story) : 'all';
  const wish: RaceWish | null = tab === 'race' || tab === 'combat' ? { mode: tab, mapId, level } : tab === 'battle' ? { mode: 'battle', minutes, level } : null;
  const open = (to: Tab, what: { mapId?: string; minutes?: number } = {}) => {
    if (what.mapId) setMapId(what.mapId);
    if (what.minutes) setMinutes(what.minutes);
    setTab(to);
  };

  const tabs = [
    { id: 'me', label: t('rt.tabMe'), icon: 'user' },
    { id: 'all', label: t('rt.tabAll'), icon: 'rating' },
    { id: 'race', label: t('mode.race'), icon: MODE_ICON.race },
    { id: 'combat', label: t('mode.combat'), icon: MODE_ICON.combat },
    { id: 'battle', label: t('mode.battle'), icon: MODE_ICON.battle },
    { id: 'story', label: t('story.title'), icon: 'story' },
  ] as const;

  return (
    <ScreenShell
      bar={
        <TopBar
          title={t('rt.title')}
          onBack={onBack}
          right={
            homes.length > 1 ? (
              <div role="group" aria-label={t('rt.title')} className="flex rounded-xl bg-black/40 p-1 ring-1 ring-white/10">
                {homes.map((h) => (
                  <button
                    key={h}
                    data-home={h}
                    aria-pressed={h === home}
                    onClick={() => setPicked(h)}
                    className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 font-display text-xs uppercase tracking-wide transition sm:text-sm ${h === home ? 'bg-brand-600 text-white' : 'text-white/55 hover:text-white'}`}
                  >
                    <Icon id={h === 'world' ? 'globe' : 'lan'} className="h-4 w-4" />
                    <span className="hidden sm:inline">{t(h === 'world' ? 'rt.world' : 'rt.lan')}</span>
                  </button>
                ))}
              </div>
            ) : homes.length === 1 ? (
              <span className="flex items-center gap-2 text-xs font-bold text-white/60 sm:text-sm">
                <Icon id={homes[0] === 'world' ? 'globe' : 'lan'} className="h-4 w-4" />
                <span className="hidden sm:inline">{t(homes[0] === 'world' ? 'rt.world' : 'rt.lan')}</span>
              </span>
            ) : null
          }
        />
      }
    >
      <Page>
        <Tabs tabs={tabs} value={tab} onPick={setTab} slim />
        <div className="mt-5 space-y-5">
          {!save.netName.trim() && (
            <Banner tone="info" icon="user" title={t('rt.nameTitle')} text={t('rt.nameText')}>
              <button onClick={() => setNaming(true)} className="btn-primary !px-5 !py-2 !text-sm">
                {t('rt.nameButton')}
              </button>
            </Banner>
          )}
          {tab === 'me' ? (
            <Mine save={save} id={id} home={home} level={level} onLevel={setLevel} onOpen={open} onRace={onRace} onStory={onStory} />
          ) : (
            <div className={tab === 'race' || tab === 'combat' ? 'grid gap-5 lg:grid-cols-[16.5rem_minmax(0,1fr)]' : 'space-y-5'}>
              {(tab === 'race' || tab === 'combat') && <MapList mode={tab} level={level} save={save} value={mapId} onPick={setMapId} />}
              <div className="min-w-0 space-y-4">
                {tab !== 'all' && tab !== 'story' && <Chips items={LEVELS} value={level} onPick={setLevel} name={ratedLevelName} label={t('setup.difficulty')} />}
                {tab === 'battle' && <Chips items={BATTLE_MINUTES} value={minutes} onPick={setMinutes} name={(n) => t('setup.min', { n })} label={t('setup.duration')} />}
                {tab === 'story' && <StoryPicker save={save} value={story} onPick={setStory} />}
                <BoardView key={`${home}${board}`} board={board} home={home} id={id} save={save} onDrive={wish ? () => onRace(wish) : tab === 'story' ? onStory : undefined} />
              </div>
            </div>
          )}
        </div>
      </Page>
      {naming && <NamePrompt save={save} update={update} onClose={() => setNaming(false)} />}
    </ScreenShell>
  );
}

// ------------------------------------------------------------------------------------------ a list of players

/** why a list cannot be shown now */
function HomeNotice({ state, onRetry }: { state: 'offline' | 'old' | null; onRetry?: () => void }) {
  return (
    <Banner tone={state === 'offline' ? 'bad' : 'info'} title={t(state === 'old' ? 'rt.old' : 'rt.offline')} text={t(state === 'old' ? 'rt.oldText' : 'rt.offlineText')}>
      {state === 'offline' && onRetry && (
        <button onClick={onRetry} className="btn-ghost !px-4 !py-2 !text-sm">
          <Icon id="refresh" className="h-4 w-4" /> {t('rt.retry')}
        </button>
      )}
    </Banner>
  );
}

/** the player's own row when no list can be fetched */
function ownRow(save: SaveData, id: string, board: string): RatingRow | null {
  const b = parseBoard(board);
  if (!b) return null;
  let rec: Rec | null = save.records[board] ?? null;
  if (b.mode === 'all') {
    const v = totalPoints(Object.entries(save.records));
    rec = v ? { v, at: Date.now() } : null;
  } else if (b.level === 'any' && b.mode !== 'story') rec = bestOf(save.records, b.mode, b.place, 'any');
  return rec ? { id, name: save.netName.trim() || t('mp.defaultName'), level: profileFromSave(save).level, avatar: save.avatar, photo: save.photo, nameStyle: save.nameStyle, cardStyle: save.cardStyle, glow: save.glow, ...rec, place: 0 } : null;
}

function BoardView({ board, home, id, save, onDrive }: { board: string; home: RatingHome | null; id: string; save: SaveData; onDrive?: () => void }) {
  const { data, state, reload } = useBoard(home, board, id);
  const failed = !home ? 'offline' : state === 'offline' || state === 'old' ? state : null;
  const page: BoardPage | null = data;
  const rows = page?.rows ?? [];
  const mine = page ? page.me : failed ? ownRow(save, id, board) : null;
  const podium = rows.length >= 3 ? rows.slice(0, 3) : [];
  const rest = rows.slice(podium.length);
  const far = mine && !rows.some((r) => r.id === mine.id) ? mine : null;
  const how = board !== 'all' && board !== storyBoard('all');
  const b = parseBoard(board)!;
  const title =
    b.mode === 'all' ? t('rt.tabAll') : b.mode === 'story' ? (b.place === 'all' ? t('rt.levelsDone') : t('story.level', { n: b.place })) : b.mode === 'battle' ? `${t('mode.battle')} · ${t('setup.min', { n: b.place })}` : mapName(getMap(b.place));
  const sub = b.mode === 'all' ? t('rt.allHint') : b.mode === 'race' ? t('rt.bestLap') : b.mode === 'story' ? (b.place === 'all' ? t('story.title') : mapName(getMap(STORY[Number(b.place) - 1].mapId))) : t('rt.bestPoints');

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-2xl uppercase leading-tight sm:text-3xl">{title}</h2>
          <p className="mt-1 max-w-3xl text-sm text-white/60">
            {sub}
            {page && page.total > 0 && ` · ${t('rt.players', { n: placeText(page.total) })}`}
          </p>
        </div>
        {onDrive && (
          <button onClick={onDrive} className="btn-primary !px-5 !py-2.5 !text-sm">
            <Icon id="race" className="h-4 w-4" /> {t('rt.drive')}
          </button>
        )}
      </div>

      {how && <Goals board={board} mine={mine?.v ?? null} />}
      {failed && <HomeNotice state={failed} onRetry={reload} />}

      {podium.length > 0 && <Podium rows={podium} board={board} me={id} />}
      {(rest.length > 0 || far) && (
        <ol className="overflow-hidden rounded-2xl bg-ink-2 ring-1 ring-white/10">
          {rest.map((r, i) => (
            <PlayerRow key={r.id} row={r} board={board} me={r.id === id} delay={i} />
          ))}
          {far && rows.length > 0 && <li className="border-t border-white/10 py-1 text-center font-display leading-none tracking-[0.4em] text-white/30">···</li>}
          {far && <PlayerRow row={far} board={board} me delay={rest.length} own={failed !== null} save={save} />}
        </ol>
      )}
      {!rows.length && !far && (
        <div className="panel grid animate-slideUp place-items-center gap-3 px-6 py-12 text-center">
          {state === 'loading' && home ? (
            <span className="h-10 w-10 animate-spin rounded-full border-4 border-white/15 border-t-brand-400" aria-label={t('rt.loading')} />
          ) : (
            <>
              <Icon id="rating" className="h-12 w-12 text-amber-300/80" />
              <div className="font-display text-2xl uppercase">{t('rt.empty')}</div>
              <p className="max-w-md text-sm text-white/60">{t('rt.emptyText')}</p>
            </>
          )}
        </div>
      )}
    </>
  );
}

const profileOf = (r: RatingRow) => ({
  name: r.name,
  carId: r.car ?? 'f2002',
  paint: null,
  look: DEFAULT_LOOK,
  uid: r.id,
  avatar: r.avatar,
  level: r.level,
  perks: [],
  photo: r.photo,
  nameStyle: r.nameStyle,
  cardStyle: r.cardStyle,
  glow: r.glow,
});

const Tag = ({ id }: { id: string }) => (
  <span className="shrink-0 font-mono text-[10px] font-bold text-white/35" title={t('rt.tagHint')}>
    {ratingTag(id)}
  </span>
);

/** the first three: the winner stands higher, in the middle */
function Podium({ rows, board, me }: { rows: RatingRow[]; board: string; me: string }) {
  const look = [
    { order: 'sm:order-2', car: 'sm:h-36', metal: 'from-yellow-200 to-amber-500', line: 'ring-amber-300/60', size: 84 },
    { order: 'sm:order-1', car: 'sm:h-24', metal: 'from-white to-slate-400', line: 'ring-slate-300/40', size: 56 },
    { order: 'sm:order-3', car: 'sm:h-24', metal: 'from-orange-200 to-orange-700', line: 'ring-orange-300/35', size: 56 },
  ];
  const cars = board !== 'all' && rows.every((r) => r.car);
  return (
    <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:items-end sm:gap-4">
      {rows.map((r, i) => {
        const l = look[i];
        return (
          <li key={r.id} data-place={r.place} className={`${l.order} min-w-0 animate-slideUp`} style={{ animationDelay: `${i * 90}ms` }}>
            <div className={`relative flex items-center gap-3 overflow-hidden rounded-2xl bg-gradient-to-b from-ink-3 to-ink-2 p-3 ring-1 sm:flex-col sm:gap-2 sm:px-4 sm:pb-4 sm:pt-5 sm:text-center ${l.line} ${r.id === me ? 'ring-2 !ring-brand-400' : ''}`}>
              {i === 0 && <span className="absolute inset-x-0 top-0 h-24 bg-[radial-gradient(ellipse_at_top,rgba(251,191,36,.35),transparent_70%)]" aria-hidden />}
              <span className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-gradient-to-b font-display text-lg text-black sm:absolute sm:left-3 sm:top-3 ${l.metal}`}>{r.place}</span>
              {cars && <CarPicture car={getCar(r.car!)} fit="contain" backdrop="none" className={`hidden w-full sm:block ${l.car}`} imgClassName="drop-shadow-[0_10px_8px_rgba(0,0,0,.6)]" />}
              <span className="sm:hidden">
                <Avatar profile={profileOf(r)} src={photoSrc(r.photo)} size={44} className="m-0.5" />
              </span>
              <span className={`relative hidden sm:block ${cars ? '-mt-7' : ''}`}>
                <Avatar profile={profileOf(r)} src={photoSrc(r.photo)} size={cars ? 46 : l.size} />
              </span>
              <div className="relative min-w-0 flex-1 leading-tight sm:w-full sm:flex-none">
                <div className="flex min-w-0 items-baseline gap-1.5 sm:justify-center">
                  <PlayerName name={r.name} style={r.nameStyle} level={r.level} className="truncate font-display text-base sm:text-lg" />
                  <Tag id={r.id} />
                </div>
                <div className="truncate text-[11px] text-white/55">{board === 'all' ? t('rt.league', { name: tierName(leagueOf(r.v).id) }) : r.car ? getCar(r.car).name : t('profile.level', { n: r.level })}</div>
              </div>
              <Value row={r} board={board} big />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** the result itself with its medal */
function Value({ row: r, board, big }: { row: RatingRow; board: string; big?: boolean }) {
  const b = parseBoard(board)!;
  const tier = b.mode === 'all' ? leagueOf(r.v).id : tierOf(b, r.v);
  return (
    <span className={`relative flex shrink-0 items-center gap-2 font-display tabular-nums ${big ? 'text-lg sm:text-2xl' : 'text-base sm:text-lg'}`}>
      {ratedValue(board, r.v)}
      <TierBadge tier={tier} className={big ? 'h-7 w-7' : 'h-6 w-6'} />
    </span>
  );
}

function PlayerRow({ row: r, board, me, delay, own, save }: { row: RatingRow; board: string; me: boolean; delay: number; own?: boolean; save?: SaveData }) {
  const how = board !== 'all' && board !== storyBoard('all');
  const photo = me && save ? myPhotoSrc(save.photo) : photoSrc(r.photo);
  return (
    <li
      data-place={r.place || undefined}
      data-me={me || undefined}
      style={{ animationDelay: `${Math.min(delay, 12) * 30}ms` }}
      className={`grid animate-slideUp grid-cols-[2.4rem_minmax(0,1fr)_auto] items-center gap-x-2.5 border-t border-white/5 px-3 py-2 first:border-t-0 sm:gap-x-4 sm:px-4 ${how ? 'md:grid-cols-[3rem_minmax(0,1.25fr)_minmax(0,1fr)_6.5rem_auto]' : 'md:grid-cols-[3rem_minmax(0,1fr)_6.5rem_auto]'} ${me ? 'bg-brand-600/25' : 'odd:bg-white/[0.025]'}`}
    >
      <span className={`text-center font-display text-lg tabular-nums ${r.place && r.place <= 3 ? 'text-amber-300' : 'text-white/70'}`}>{own || !r.place ? '—' : placeText(r.place)}</span>
      <span className="flex min-w-0 items-center gap-3">
        <Avatar profile={profileOf(r)} src={photo} size={38} className="m-0.5" />
        <span className="min-w-0 leading-tight">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <PlayerName name={r.name} style={r.nameStyle} level={r.level} className="truncate font-display text-base" />
            <Tag id={r.id} />
            <LevelBadge level={r.level} className="hidden self-center sm:inline" />
          </span>
          <span className="block truncate text-[11px] text-white/50">
            {me && <b className="text-brand-300">{t('rt.you')} · </b>}
            {board === 'all' ? t('rt.league', { name: tierName(leagueOf(r.v).id) }) : !how ? t('profile.level', { n: r.level }) : <span className="md:hidden">{r.car ? getCar(r.car).name : new Date(r.at).toLocaleDateString()}</span>}
            {how && <span className="hidden md:inline">{r.n ? t('res.laps', { n: r.n }) : t('profile.level', { n: r.level })}</span>}
          </span>
        </span>
      </span>
      {how && (
        <span className="hidden min-w-0 items-center gap-2.5 text-sm text-white/75 md:flex">
          {r.car && (
            <>
              <CarPicture car={getCar(r.car)} fit="contain" backdrop="none" className="h-9 w-16 shrink-0" />
              <span className="truncate">{getCar(r.car).name}</span>
            </>
          )}
        </span>
      )}
      <span className="hidden items-center gap-2 text-xs text-white/45 md:flex">
        {how && r.s && (
          <span title={seasonName(r.s)} className="text-white/60">
            <Icon id={r.s} className="h-4 w-4" />
          </span>
        )}
        {new Date(r.at).toLocaleDateString()}
      </span>
      <Value row={r} board={board} />
    </li>
  );
}

/** what the medals of a board take; the ones the player has shine */
function Goals({ board, mine }: { board: string; mine: number | null }) {
  const b = parseBoard(board)!;
  const have = mine === null ? -1 : TIERS.indexOf(tierOf(b, mine));
  return (
    <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 sm:gap-2" aria-label={t('rt.medals')}>
      {TIERS.map((tier, i) => {
        const goal = goalOf(b, tier);
        return (
          <div key={tier} className={`flex min-w-0 items-center gap-1.5 rounded-xl px-1.5 py-1.5 ring-1 sm:gap-2 sm:px-2.5 sm:py-2 ${i === have ? 'bg-white/[0.12] ring-white/40' : 'bg-white/[0.04] ring-white/10'}`}>
            <TierBadge tier={tier} off={i > have} className="h-7 w-7 sm:h-8 sm:w-8" />
            <span className="min-w-0 leading-tight">
              <span className={`block truncate text-[10px] font-black uppercase tracking-wider ${i > have ? 'text-white/45' : TIER_TEXT[tier]}`}>{tierName(tier)}</span>
              <span className="block whitespace-nowrap font-display text-[13px] tabular-nums sm:text-sm">{goal === null ? t('rt.anyResult') : ratedValue(board, goal)}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ choosing a board

/** the maps beside the list of a mode, with the medal the player has on each */
function MapList({ mode, level, save, value, onPick }: { mode: 'race' | 'combat'; level: Level; save: SaveData; value: string; onPick: (id: string) => void }) {
  return (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none lg:mx-0 lg:flex-col lg:gap-1.5 lg:overflow-visible lg:p-0">
      {RACE_MAPS.map((m) => {
        const r = bestOf(save.records, mode, m.id, level);
        const on = m.id === value;
        return (
          <button
            key={m.id}
            data-map={m.id}
            aria-pressed={on}
            onClick={() => onPick(m.id)}
            className={`group relative flex h-16 w-40 shrink-0 items-end overflow-hidden rounded-xl text-left ring-2 transition lg:h-[3.4rem] lg:w-full lg:items-center ${on ? 'ring-brand-400' : 'ring-transparent hover:ring-white/35'}`}
          >
            <PlacePhoto id={m.theme} className="transition duration-500 group-hover:scale-105" />
            <span className={`absolute inset-0 ${on ? 'bg-gradient-to-r from-brand-700/90 via-brand-700/55 to-transparent' : 'bg-gradient-to-r from-black/85 via-black/55 to-black/10'}`} aria-hidden />
            <span className="relative min-w-0 flex-1 px-3 py-1.5 leading-tight">
              <span className="block truncate font-display text-sm text-shadow">{mapName(m)}</span>
              <span className="block truncate font-mono text-[11px] text-white/80 text-shadow">{r ? ratedValue(boardId(mode, m.id, r.level), r.v) : '—'}</span>
            </span>
            {r && <TierBadge tier={tierOf(parseBoard(boardId(mode, m.id, r.level))!, r.v)} className="relative mr-2 h-7 w-7 self-center" />}
          </button>
        );
      })}
    </div>
  );
}

/** the story: how far, or the time of one level */
function StoryPicker({ save, value, onPick }: { save: SaveData; value: number | 'all'; onPick: (v: number | 'all') => void }) {
  const [chapter, setChapter] = useState(value === 'all' ? Math.min(10, Math.ceil((save.storyDone + 1) / 10)) : Math.ceil(value / 10));
  return (
    <div className="space-y-2">
      <Chips items={['all', 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const} value={value === 'all' ? 'all' : chapter} onPick={(v) => (v === 'all' ? onPick('all') : (setChapter(v), onPick((v - 1) * 10 + 1)))} name={(v) => (v === 'all' ? t('rt.levelsDone') : t('story.chapter', { n: v }))} label={t('story.title')} />
      {value !== 'all' && (
        <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
          {STORY.slice((chapter - 1) * 10, chapter * 10).map((l) => {
            const r = save.records[storyBoard(l.n)];
            return (
              <button
                key={l.n}
                data-level={l.n}
                aria-pressed={l.n === value}
                onClick={() => onPick(l.n)}
                className={`flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl font-display ring-2 transition ${l.n === value ? 'bg-brand-600/40 ring-brand-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'}`}
              >
                <span className="leading-none">{l.n}</span>
                {r ? <TierBadge tier={tierOf(parseBoard(storyBoard(l.n))!, r.v)} className="h-5 w-5" /> : <span className="h-5 text-xs leading-5 text-white/25">—</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------------ the player's own rating

/** one result of the player: medal, value, place; an empty one leads to the race that fills it */
function Cell({ icon, label, board, rec, place, onOpen, onDrive }: { icon: IconId; label: string; board: string; rec: Rec | null; place?: { place: number; total: number }; onOpen: () => void; onDrive: () => void }) {
  const b = parseBoard(board)!;
  return (
    <button
      type="button"
      data-board={board}
      onClick={rec ? onOpen : onDrive}
      className="group/cell flex min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-white/[0.05] px-2.5 py-2 text-left ring-1 ring-white/10 transition hover:bg-white/[0.11] hover:ring-white/30"
    >
      {rec ? <TierBadge tier={tierOf(b, rec.v)} className="h-9 w-9" /> : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/[0.06] text-white/30"><Icon id={icon} className="h-5 w-5" /></span>}
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-[10px] font-black uppercase tracking-wider text-white/45">{label}</span>
        {rec ? (
          <>
            <span className="block truncate font-display text-[15px] tabular-nums">
              {ratedValue(board, rec.v)}
              {!isTime(b) && <span className="ml-1 text-[11px] text-white/50">{t('rt.pts')}</span>}
            </span>
            <span className="block truncate text-[11px] text-white/50">{place ? t('rt.placeOf', { place: placeText(place.place), total: placeText(place.total) }) : tierName(tierOf(b, rec.v))}</span>
          </>
        ) : (
          <span className="block truncate text-xs font-bold text-white/45 group-hover/cell:text-brand-300">{t('rt.drive')} →</span>
        )}
      </span>
    </button>
  );
}

function Mine({ save, id, home, level, onLevel, onOpen, onRace, onStory }: { save: SaveData; id: string; home: RatingHome | null; level: Level; onLevel: (l: Level) => void; onOpen: (tab: Tab, what?: { mapId?: string; minutes?: number }) => void; onRace: (w: RaceWish) => void; onStory: () => void }) {
  const { data, state } = useStanding(home, id, level);
  const named = !!save.netName.trim();
  const failed = !home ? 'offline' : state === 'offline' || state === 'old' ? state : null;
  const places = data?.boards ?? {};
  const me = profileFromSave(save);
  const points = totalPoints(Object.entries(save.records));
  const league = leagueOf(points);
  const next = league.next === null ? null : TIERS[TIERS.indexOf(league.id) + 1];
  const all = places.all;
  const medals = TIERS.map((tier) => ({ tier, n: 0 }));
  let results = 0;
  for (const [b, r] of Object.entries(save.records)) {
    const x = parseBoard(b);
    if (!x || b === storyBoard('all')) continue;
    results++;
    medals[TIERS.indexOf(tierOf(x, r.v))].n++;
  }

  return (
    <>
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-ink-3 to-ink-2 p-4 ring-1 ring-white/15 sm:p-6">
        <span className="absolute -left-16 -top-24 h-72 w-72 rounded-full bg-brand-600/25 blur-3xl" aria-hidden />
        <div className="relative grid items-center gap-5 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="flex min-w-0 items-center gap-4 sm:gap-6">
            <TierBadge tier={league.id} className="h-20 w-20 drop-shadow-[0_8px_18px_rgba(0,0,0,.55)] sm:h-28 sm:w-28" />
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar profile={me} src={myPhotoSrc(save.photo)} size={34} className="m-0.5" />
                <PlayerName name={me.name} style={me.nameStyle} level={me.level} className="truncate font-display text-lg sm:text-xl" />
                <Tag id={id} />
              </div>
              <div className={`mt-1 font-display text-2xl uppercase leading-tight sm:text-4xl ${TIER_TEXT[league.id]}`}>{t('rt.league', { name: tierName(league.id) })}</div>
              <div className="mt-2.5 h-2.5 overflow-hidden rounded-sm bg-black/45">
                <div className="h-full bg-gradient-to-r from-brand-600 to-brand-300 transition-[width] duration-700" style={{ width: `${Math.round(league.progress * 100)}%` }} />
              </div>
              <div className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs font-bold text-white/60">
                <span>
                  <b className="font-display text-sm text-white">{fmtNum(points)}</b> {t('rt.points')}
                </span>
                <span>{next ? t('rt.toNext', { name: tierName(next), n: fmtNum(league.next! - points) }) : t('rt.top')}</span>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5 lg:w-[21rem]">
            <button onClick={() => onOpen('all')} className="rounded-2xl bg-black/30 p-3 text-center ring-1 ring-white/10 transition hover:ring-white/40">
              <span className="block font-display text-3xl tabular-nums">{all ? `${placeText(all.place)}` : '—'}</span>
              <span className="block text-[11px] font-bold uppercase tracking-wider text-white/55">{t(home === 'lan' ? 'rt.placeLan' : 'rt.placeWorld')}</span>
              {all && <span className="block text-[11px] text-white/40">{t('rt.of', { n: placeText(all.total) })}</span>}
            </button>
            <div className="rounded-2xl bg-black/30 p-3 text-center ring-1 ring-white/10">
              <span className="block font-display text-3xl tabular-nums">{results}</span>
              <span className="block text-[11px] font-bold uppercase tracking-wider text-white/55">{t('rt.results')}</span>
              <span className="mt-1 flex flex-wrap justify-center gap-x-2 gap-y-0.5">
                {medals.filter((m) => m.n).map((m) => (
                  <span key={m.tier} className="flex items-center gap-0.5 text-[11px] font-bold text-white/70">
                    <TierBadge tier={m.tier} className="h-4 w-4" />
                    {m.n}
                  </span>
                ))}
              </span>
            </div>
          </div>
        </div>
      </section>

      {failed && named && <HomeNotice state={failed} onRetry={() => rating.sync(undefined, 0)} />}

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-xl uppercase tracking-wide">{t('rt.maps')}</h2>
          <Chips items={LEVELS} value={level} onPick={onLevel} name={ratedLevelName} label={t('setup.difficulty')} />
        </div>
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {RACE_MAPS.map((m, i) => (
            <article key={m.id} className="relative flex animate-slideUp overflow-hidden rounded-2xl bg-ink-2 ring-1 ring-white/10" style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}>
              <div className="slant-l relative w-28 shrink-0 sm:w-36">
                <PlacePhoto id={m.theme} />
                <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/10 to-transparent" aria-hidden />
                <span className="absolute bottom-2 left-2.5 right-6 font-display text-sm leading-tight text-shadow sm:text-base">{mapName(m)}</span>
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2 p-2.5 xl:flex-row">
                {(['race', 'combat'] as const).map((mode) => (
                  <Cell
                    key={mode}
                    icon={MODE_ICON[mode]}
                    label={mode === 'race' ? t('rt.bestLap') : t('mode.combat')}
                    board={boardId(mode, m.id, level)}
                    rec={bestOf(save.records, mode, m.id, level)}
                    place={places[boardId(mode, m.id, level)]}
                    onOpen={() => onOpen(mode, { mapId: m.id })}
                    onDrive={() => onRace({ mode, mapId: m.id, level })}
                  />
                ))}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-3 font-display text-xl uppercase tracking-wide">{t('mode.battle')}</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {BATTLE_MINUTES.map((n) => (
            <Cell
              key={n}
              icon={MODE_ICON.battle}
              label={t('setup.min', { n })}
              board={boardId('battle', n, level)}
              rec={bestOf(save.records, 'battle', n, level)}
              place={places[boardId('battle', n, level)]}
              onOpen={() => onOpen('battle', { minutes: n })}
              onDrive={() => onRace({ mode: 'battle', minutes: n, level })}
            />
          ))}
        </div>
      </section>

      <StoryLine save={save} place={places[storyBoard('all')]} onOpen={() => onOpen('story')} onStory={onStory} />
      <p className="text-center text-xs text-white/40">
        {t('rt.allHint')} {named && t('rt.seen')}
      </p>
    </>
  );
}

/** the story as one line: levels passed, the medals of their times, the place */
function StoryLine({ save, place, onOpen, onStory }: { save: SaveData; place?: { place: number; total: number }; onOpen: () => void; onStory: () => void }): ReactNode {
  const done = save.records[storyBoard('all')]?.v ?? 0;
  return (
    <section>
      <h2 className="mb-3 font-display text-xl uppercase tracking-wide">{t('story.title')}</h2>
      <div className="flex flex-col gap-4 rounded-2xl bg-ink-2 p-4 ring-1 ring-white/10 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-display text-2xl tabular-nums">
              {done}
              <span className="text-base text-white/45">/{STORY.length}</span>
            </span>
            <span className="text-xs font-bold text-white/55">{place ? t('rt.placeOf', { place: placeText(place.place), total: placeText(place.total) }) : t('rt.levelsDone')}</span>
          </div>
          {/* a mark for every level, in the colour of its medal */}
          <div className="mt-2 flex h-5 gap-px sm:gap-[2px]" aria-hidden>
            {STORY.map((l) => {
              const r = save.records[storyBoard(l.n)];
              const tier = r && tierOf(parseBoard(storyBoard(l.n))!, r.v);
              return <i key={l.n} className={`h-full min-w-0 flex-1 -skew-x-12 ${tier ? `${TIER_TEXT[tier]} bg-current` : l.n <= done ? 'bg-brand-600/70' : 'bg-white/10'}`} />;
            })}
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={onOpen} className="btn-ghost flex-1 !px-4 !py-2 !text-sm">
            {t('rt.times')}
          </button>
          <button onClick={onStory} className="btn-primary flex-1 !px-4 !py-2 !text-sm">
            {t('rt.drive')}
          </button>
        </div>
      </div>
    </section>
  );
}
