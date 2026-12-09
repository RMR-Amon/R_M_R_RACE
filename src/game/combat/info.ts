/**
 * How the abilities look to the player: colour and the texts of both directions. The pictures are
 * vector glyphs (icons.ts), drawn by components/AbilityIcon.tsx in menus and the HUD and onto the
 * pickup blocks on the road. Shared by the HUD, the pickups and the profile page.
 */
import { t, type TKey } from '../../i18n';
import { ABILITY_IDS, type AbilityId } from './config';

export const ABILITY_INFO: Record<AbilityId, { color: string }> = {
  shunt: { color: '#ef4444' },
  barge: { color: '#f97316' },
  bolt: { color: '#facc15' },
  repair: { color: '#22c55e' },
  shock: { color: '#06b6d4' },
  shield: { color: '#3b82f6' },
  mine: { color: '#a855f7' },
  nitro: { color: '#ec4899' },
};

export const ABILITY_LIST: readonly AbilityId[] = ABILITY_IDS;

export const abilityName = (a: AbilityId) => t(`ab.${a}` as TKey);
/** what the ability does when used forward / backward */
export const abilityUse = (a: AbilityId, dir: 1 | -1) => t(`ab.${a}.${dir > 0 ? 'fwd' : 'back'}` as TKey);
