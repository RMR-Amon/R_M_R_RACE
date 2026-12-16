import type { ReactNode, RefObject } from 'react';
import { PlacePhoto } from './MapCard';
import { getMap, mapDesc, mapName, seasonFor } from '../data/maps';
import { SEASON_INFO, seasonName } from '../data/seasons';
import { t } from '../i18n';
import type { RaceConfig } from '../game/types';

/**
 * Shown while a race is being built (Game.load): the place it goes to and how far it is. `bar` is moved
 * by the race screen directly, without drawing the page again at every step. `children` stand in its
 * place when there is something else to say (the race cannot be loaded).
 */
export function RaceLoading({ config, bar, leaving, children }: { config: RaceConfig; bar: RefObject<HTMLDivElement>; leaving: boolean; children?: ReactNode }) {
  const map = getMap(config.mapId);
  const place = map.arena ? config.theme : map.theme;
  const season = seasonFor(map.id, place, config.season);
  return (
    <div data-race-loading className={`absolute inset-0 z-30 overflow-hidden bg-black transition-opacity duration-300 ${leaving ? 'pointer-events-none opacity-0' : ''}`}>
      <PlacePhoto id={map.arena ? 'arena' : place} className="scale-105 animate-fadeIn" />
      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-black/30" />
      <div className="absolute inset-x-0 bottom-0 mx-auto max-w-5xl px-6 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-10 sm:pb-14 short:pb-6">
        <div className="text-sm font-bold text-white/80 sm:text-base">
          {SEASON_INFO[season].emoji} {seasonName(season)}
        </div>
        <div className="font-display text-4xl uppercase leading-none text-shadow sm:text-7xl short:text-4xl">{mapName(map)}</div>
        <p className="mt-2 line-clamp-2 max-w-2xl text-sm text-white/75 sm:mt-3 sm:text-base short:line-clamp-1">{mapDesc(map)}</p>
        {children ? (
          <div className="mt-4 sm:mt-6">{children}</div>
        ) : (
          <>
            <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/15 sm:mt-6 sm:h-2.5" role="progressbar" aria-label={t('load.track')}>
              <div ref={bar} className="h-full w-full origin-left rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-pink-500 transition-transform duration-200 ease-out" style={{ transform: 'scaleX(0.02)' }} />
            </div>
            <div className="mt-2 text-xs font-bold uppercase tracking-widest text-white/60">{t('load.track')}</div>
          </>
        )}
      </div>
    </div>
  );
}
