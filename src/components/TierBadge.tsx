/** The medals of the rating (data/rating.ts, TIERS) as shields: the higher the medal, the richer the sign on it. */
import { useId, type ReactNode } from 'react';
import type { Tier } from '../data/rating';
import { t } from '../i18n';

/** light, middle and dark colour of the metal */
const METAL: Record<Tier, readonly [string, string, string]> = {
  bronze: ['#ffd2ae', '#c9743d', '#5f2b10'],
  silver: ['#ffffff', '#a9b6c8', '#475369'],
  gold: ['#fff6bf', '#f7b718', '#7d4b02'],
  platinum: ['#e9fffb', '#4fd3c6', '#0d5257'],
  diamond: ['#eaf3ff', '#5b9dff', '#1f2f9c'],
  legend: ['#fff0c9', '#f5387f', '#4c1096'],
};

/** text in the colour of a medal */
export const TIER_TEXT: Record<Tier, string> = {
  bronze: 'text-[#eba77c]',
  silver: 'text-[#cfd8e5]',
  gold: 'text-[#fcd34d]',
  platinum: 'text-[#7ee8de]',
  diamond: 'text-[#93c0ff]',
  legend: 'text-[#ff86b3]',
};

export const tierName = (tier: Tier) => t(`tier.${tier}`);

const STAR = 'm24 15.5 2.9 6.1 6.7.9-4.9 4.6 1.2 6.6-5.9-3.2-5.9 3.2 1.2-6.6-4.9-4.6 6.7-.9z';
const SIGN: Record<Tier, (light: string, dark: string) => ReactNode> = {
  bronze: (l) => <path d="m15.5 29 8.5-7 8.5 7" fill="none" stroke={l} strokeWidth="4.2" strokeLinejoin="miter" />,
  silver: (l) => <path d="m15.5 25 8.5-7 8.5 7M15.5 34l8.5-7 8.5 7" fill="none" stroke={l} strokeWidth="4" strokeLinejoin="miter" />,
  gold: (l) => <path d={STAR} fill={l} />,
  platinum: (l) => (
    <>
      <path d={STAR} fill={l} transform="translate(5.3 1.2) scale(.78)" />
      <path d="m15 32 9 6.2 9-6.2" fill="none" stroke={l} strokeWidth="3.2" />
    </>
  ),
  diamond: (l, d) => (
    <>
      <path d="m14 21.5 4.6-6h10.8l4.6 6-10 13.5z" fill={l} />
      <path d="M14 21.5h20M18.6 15.5l1.6 6L24 35l3.8-13.5 1.6-6" fill="none" stroke={d} strokeWidth="1.1" strokeLinejoin="round" opacity=".55" />
    </>
  ),
  legend: (l) => <path d="m13.2 18.4 5.6 4.2L24 14l5.2 8.6 5.6-4.2-2.4 12.2H15.6zM15.9 33h16.2v3H15.9z" fill={l} />,
};

export default function TierBadge({ tier, className = 'h-7 w-7', off }: { tier: Tier; className?: string; off?: boolean }) {
  const id = useId().replace(/:/g, '');
  const [light, mid, dark] = METAL[tier];
  return (
    <svg viewBox="0 0 48 52" className={`shrink-0 ${off ? 'opacity-25 grayscale' : ''} ${className}`} role="img" aria-label={tierName(tier)}>
      <defs>
        <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={light} />
          <stop offset=".5" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
      </defs>
      <path d="M24 1 45 7.5v18.7C45 38.6 35.6 47 24 51 12.4 47 3 38.6 3 26.2V7.5z" fill={`url(#${id}a)`} />
      <path d="M24 5.6 41 10.8v15.4c0 10-7.4 16.8-17 20.4-9.6-3.6-17-10.4-17-20.4V10.8z" fill={`url(#${id}b)`} />
      {/* the light falls from the left: two facets */}
      <path d="M24 5.6v41C14.4 43 7 36.2 7 26.2V10.8z" fill="#fff" opacity=".16" />
      <path d="M7 10.8 24 5.6l17 5.2-17 5z" fill="#fff" opacity=".18" />
      {SIGN[tier](light, dark)}
    </svg>
  );
}
