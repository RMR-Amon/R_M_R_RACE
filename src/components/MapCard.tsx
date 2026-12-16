/** Cards of the maps and places: a photo of the real place behind the name and the outline of the track. */
import { TrackThumb } from './ui';
import { THEMES, mapDesc, mapName, seasonsOf, themeName, type MapDef } from '../data/maps';
import { PLACES, type PlaceId } from '../data/places';
import { SEASON_INFO } from '../data/seasons';
import type { ThemeId } from '../game/types';

/** the photo fills the (positioned) box it is in; `className` adds to it */
export function PlacePhoto({ id, className = '' }: { id: PlaceId; className?: string }) {
  return (
    <img
      key={id}
      src={PLACES[id].photo}
      alt=""
      draggable={false}
      decoding="async"
      className={`absolute inset-0 h-full w-full select-none object-cover ${className}`}
    />
  );
}

const Outline = ({ map, className }: { map: MapDef; className: string }) => (
  <span className={`absolute grid place-items-center rounded-xl bg-black/50 p-1 ring-1 ring-white/20 backdrop-blur-[2px] ${className}`}>
    <TrackThumb map={map} className="h-full w-full" />
  </span>
);

const Tick = ({ className = '' }: { className?: string }) => (
  <span className={`absolute rounded-full bg-white px-2 py-0.5 text-xs font-black text-black shadow-lg ${className}`}>✓</span>
);

const ring = (active: boolean) => (active ? 'ring-white' : 'ring-transparent hover:ring-white/40');

/** a race map, as in the race setup: name, seasons and what the track is like */
export function MapCard({ map, active, onPick, delay = 0 }: { map: MapDef; active: boolean; onPick: () => void; delay?: number }) {
  return (
    <button
      type="button"
      data-map={map.id}
      aria-pressed={active}
      onClick={onPick}
      style={{ animationDelay: `${delay}ms` }}
      className={`group relative flex min-h-[13rem] animate-slideUp flex-col justify-end overflow-hidden rounded-3xl text-left ring-4 transition sm:min-h-[15rem] ${ring(active)} ${active ? 'scale-[1.02]' : ''}`}
    >
      <PlacePhoto id={map.theme} className="transition duration-700 group-hover:scale-105" />
      <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" aria-hidden />
      <Outline map={map} className="right-3 top-3 h-20 w-24" />
      {active && <Tick className="left-3 top-3" />}
      <span className="relative block p-3.5">
        <span className="block font-display text-xl leading-tight text-shadow">{mapName(map)}</span>
        <span className="block text-sm">{seasonsOf(map.id, map.theme).map((s) => SEASON_INFO[s].emoji).join(' ')}</span>
        <span className="mt-1 line-clamp-2 text-xs text-white/80 text-shadow">{mapDesc(map)}</span>
      </span>
    </button>
  );
}

/** the same, small: room settings */
export function MapTile({ map, active, onPick, compact }: { map: MapDef; active: boolean; onPick: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      data-map={map.id}
      aria-pressed={active}
      onClick={onPick}
      className={`group relative flex items-end overflow-hidden rounded-2xl text-left ring-4 transition ${compact ? 'h-[5.25rem]' : 'h-28'} ${ring(active)}`}
    >
      <PlacePhoto id={map.theme} />
      <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" aria-hidden />
      <Outline map={map} className={compact ? 'right-1.5 top-1.5 h-10 w-12' : 'right-2 top-2 h-14 w-16'} />
      {active && <Tick className="left-1.5 top-1.5" />}
      <span className="relative block w-full truncate px-2 pb-1.5 font-display text-xs leading-tight text-shadow sm:text-sm">{mapName(map)}</span>
    </button>
  );
}

/** the places to choose from as the surroundings of the arena */
export function PlacePicker({ value, onPick, compact }: { value: ThemeId; onPick: (id: ThemeId) => void; compact?: boolean }) {
  return (
    <div className={`grid gap-3 ${compact ? 'grid-cols-3 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6'}`}>
      {Object.values(THEMES).map((th) => (
        <button
          type="button"
          key={th.id}
          data-place={th.id}
          aria-pressed={value === th.id}
          onClick={() => onPick(th.id)}
          className={`relative flex items-end overflow-hidden rounded-2xl text-left ring-4 transition ${compact ? 'h-16' : 'h-24'} ${ring(value === th.id)}`}
        >
          <PlacePhoto id={th.id} />
          <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" aria-hidden />
          {value === th.id && <Tick className="right-1.5 top-1.5" />}
          <span className="relative block w-full truncate px-2 pb-1.5 font-display text-xs text-shadow sm:text-sm">{themeName(th.id)}</span>
        </button>
      ))}
    </div>
  );
}
