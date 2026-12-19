/** The light a player bought, around whatever stands inside: a lobby card, the picture of it in the profile. */
import type { ReactNode } from 'react';
import { cleanGlow } from '../data/profileLook';
import './glow.css';

export default function Glow({ id, className = '', children }: { id?: string; className?: string; children: ReactNode }) {
  const glow = cleanGlow(id);
  return (
    <div className={`glow glow-${glow} ${className}`}>
      {glow !== 'none' && (
        <>
          <span className="glow-halo" aria-hidden />
          <span className="glow-ring" aria-hidden>
            <i />
          </span>
        </>
      )}
      {children}
      {glow === 'vip' && (
        <span className="glow-shine" aria-hidden>
          <i />
        </span>
      )}
    </div>
  );
}

/** the classes of the same light around a round photo */
export const glowDot = (id?: string) => `glow-dot glow-${cleanGlow(id)}`;
