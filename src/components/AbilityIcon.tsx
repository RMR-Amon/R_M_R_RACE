import { ABILITY_GLYPHS, shade } from '../game/combat/icons';
import { ABILITY_INFO, abilityName } from '../game/combat/info';
import type { AbilityId } from '../game/combat/config';

/**
 * An ability's badge as SVG: a dark disc in the ability's colour, a bright rim and the white glyph
 * (the same picture the pickup blocks on the road carry).
 */
export default function AbilityIcon({ id, className = 'h-8 w-8', dim = false }: { id: AbilityId; className?: string; dim?: boolean }) {
  const color = ABILITY_INFO[id].color;
  const dark = shade(color, 0.55);
  return (
    <svg viewBox="0 0 48 48" className={`${className} ${dim ? 'opacity-40 grayscale' : ''}`} role="img" aria-label={abilityName(id)}>
      <circle cx="24" cy="24" r="22.5" fill={dark} />
      <circle cx="24" cy="24" r="20.8" fill="none" stroke={color} strokeWidth="3" />
      <ellipse cx="24" cy="14.5" rx="14" ry="7" fill="#ffffff" opacity="0.12" />
      <g transform="translate(12 12)" strokeLinecap="round" strokeLinejoin="round">
        {ABILITY_GLYPHS[id].map((p, i) =>
          p.mode === 'fill' ? (
            <path key={i} d={p.d} fill={p.cut ? dark : '#ffffff'} />
          ) : (
            <path key={i} d={p.d} fill="none" stroke={p.cut ? dark : '#ffffff'} strokeWidth={p.w ?? 2} />
          ),
        )}
      </g>
    </svg>
  );
}
