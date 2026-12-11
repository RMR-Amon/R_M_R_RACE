import { ABILITY_ICON } from '../game/combat/icons';
import { abilityName } from '../game/combat/info';
import type { AbilityId } from '../game/combat/config';

/** an ability's neon icon (the same picture the pickup blocks on the road carry) */
export default function AbilityIcon({ id, className = 'h-8 w-8', dim = false }: { id: AbilityId; className?: string; dim?: boolean }) {
  return <img src={ABILITY_ICON[id]} alt={abilityName(id)} draggable={false} className={`${className} select-none object-contain ${dim ? 'opacity-40 grayscale' : ''}`} />;
}
