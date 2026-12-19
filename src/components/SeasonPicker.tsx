/**
 * The four seasons as cards, each over a short film of its weather (scripts/art/film.ts winter autumn spring
 * summer): snow in the Alps, rain in the forest, petals in the spring wind, the summer sun. Seasons a place
 * does not have are shown but cannot be picked.
 */
import { useEffect, useRef } from 'react';
import { seasonsOf } from '../data/maps';
import { SEASON_IDS, SEASON_INFO, seasonDesc, seasonName, type SeasonId } from '../data/seasons';
import { t } from '../i18n';
import type { ThemeId } from '../game/types';
import Icon from './Icon';
import { reducedMotion, savingData, seasonFilm, unloadFilm } from './films';

interface Props {
  mapId: string;
  theme: ThemeId;
  value: SeasonId;
  onPick: (s: SeasonId) => void;
  compact?: boolean;
}

/**
 * The weather of a season: its film, playing while it can be seen (or its still, where films should not
 * play: less motion wanted, data being saved, or `still`).
 */
export function SeasonFilm({ id, still = false, className = '' }: { id: SeasonId; still?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const moving = !still && !reducedMotion() && !savingData();
  const f = seasonFilm(id);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = v.defaultMuted = true;
    // (the source is set here, not as an attribute: the clean-up takes it away again, and an effect that
    // runs once more must bring it back)
    v.src = f.src;
    let seen = false;
    const sync = () => (seen && !document.hidden ? void v.play().catch(() => undefined) : v.pause());
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      sync();
    });
    io.observe(v);
    document.addEventListener('visibilitychange', sync);
    return () => {
      io.disconnect();
      document.removeEventListener('visibilitychange', sync);
      unloadFilm(v);
    };
  }, [moving, f.src]);
  if (!moving) return <img src={f.still} alt="" draggable={false} className={className} />;
  return <video ref={ref} poster={f.still} loop muted playsInline preload="metadata" disablePictureInPicture aria-hidden className={className} />;
}

export default function SeasonPicker({ mapId, theme, value, onPick, compact }: Props) {
  const has = seasonsOf(mapId, theme);
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {SEASON_IDS.map((id) => {
        const off = !has.includes(id);
        const on = value === id && !off;
        return (
          <button
            type="button"
            key={id}
            disabled={off}
            data-season={id}
            aria-pressed={on}
            onClick={() => onPick(id)}
            className={`group relative isolate overflow-hidden rounded-2xl bg-ink-2 text-left ring-2 transition disabled:cursor-not-allowed ${compact ? 'h-[4.75rem]' : 'h-32 sm:h-40'} ${
              on ? 'ring-white' : 'ring-white/10 hover:ring-white/45'
            }`}
          >
            <SeasonFilm id={id} still={off} className={`absolute inset-0 -z-10 h-full w-full object-cover transition duration-700 ${off ? 'opacity-40 grayscale' : 'group-hover:scale-105'}`} />
            {/* the words stand on a shade, whatever the weather */}
            <span className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
            {on && (
              <span className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-white text-ink shadow-lg">
                <Icon id="check" bold className="h-3.5 w-3.5" />
              </span>
            )}
            <span className={`flex h-full flex-col justify-end ${compact ? 'p-2.5' : 'p-3'}`}>
              <span className="flex items-center gap-2">
                <span style={{ color: SEASON_INFO[id].accent }} className="drop-shadow-[0_1px_3px_rgba(0,0,0,.9)]">
                  <Icon id={id} bold className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
                </span>
                <span className={`text-shadow font-display uppercase leading-none ${compact ? 'text-sm' : 'text-base sm:text-lg'}`}>{seasonName(id)}</span>
              </span>
              {(!compact || off) && (
                <span className={`text-shadow mt-1 line-clamp-2 leading-snug text-white/80 ${compact ? 'text-[11px]' : 'text-xs'}`}>{off ? t('season.none') : seasonDesc(id)}</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
