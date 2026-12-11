import { seasonsOf } from '../data/maps';
import { SEASON_IDS, SEASON_INFO, seasonDesc, seasonName, type SeasonId } from '../data/seasons';
import { t } from '../i18n';
import type { ThemeId } from '../game/types';

interface Props {
  mapId: string;
  theme: ThemeId;
  value: SeasonId;
  onPick: (s: SeasonId) => void;
  compact?: boolean;
}

/** the four seasons; those a place does not have are shown but cannot be picked */
export default function SeasonPicker({ mapId, theme, value, onPick, compact }: Props) {
  const has = seasonsOf(mapId, theme);
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {SEASON_IDS.map((id) => {
        const off = !has.includes(id);
        const s = SEASON_INFO[id];
        return (
          <button
            type="button"
            key={id}
            disabled={off}
            data-season={id}
            onClick={() => onPick(id)}
            className={`overflow-hidden rounded-2xl text-left ring-4 transition ${value === id ? 'ring-white' : 'ring-transparent hover:ring-white/30'} disabled:opacity-35 disabled:hover:ring-transparent`}
          >
            <div className={`flex items-center gap-2 bg-gradient-to-br px-3 ${compact ? 'py-1.5' : 'py-3'} ${s.gradient}`}>
              <span className={compact ? 'text-xl' : 'text-3xl'}>{s.emoji}</span>
              <span className="text-outline font-display text-base">{seasonName(id)}</span>
            </div>
            <div className="bg-black/40 px-3 py-2 text-xs text-white/65">{off ? t('season.none') : seasonDesc(id)}</div>
          </button>
        );
      })}
    </div>
  );
}
