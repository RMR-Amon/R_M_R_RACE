/**
 * How the abilities look to the player: the colour of each (the neon of its icon, see icons.ts) and
 * the texts of both directions. Shared by the HUD, the pickups, the effects and the profile page.
 */
import { t, type TKey } from '../../i18n';
import { ABILITY_IDS, type AbilityId } from './config';

export const ABILITY_INFO: Record<AbilityId, { color: string }> = {
  shunt: { color: '#ff2038' },
  bolt: { color: '#ff2aa8' },
  barge: { color: '#9d3bff' },
  mine: { color: '#ffae19' },
  shock: { color: '#1fb2ff' },
  nitro: { color: '#2fe62a' },
  shield: { color: '#f8fafc' },
  repair: { color: '#f5ee1a' },
};

export const ABILITY_LIST: readonly AbilityId[] = ABILITY_IDS;

export const abilityName = (a: AbilityId) => t(`ab.${a}` as TKey);
/** what the ability does when used forward / backward */
export const abilityUse = (a: AbilityId, dir: 1 | -1) => t(`ab.${a}.${dir > 0 ? 'fwd' : 'back'}` as TKey);
