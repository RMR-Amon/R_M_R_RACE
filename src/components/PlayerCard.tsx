/** How a player is shown outside of the race: photo, name, the card in the lobby and the window with their numbers. */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CarPicture } from './CarPicture';
import AbilityIcon from './AbilityIcon';
import Glow, { glowDot } from './Glow';
import Icon from './Icon';
import { getCar, paintedCar } from '../data/cars';
import { cleanCardStyle, cleanNameStyle } from '../data/profileLook';
import { PERKS } from '../game/combat/config';
import { fmtNum, t, type TKey } from '../i18n';
import type { Profile } from '../net/protocol';
import type { CarDef } from '../game/types';

/** round photo of a player in their light; without one the avatar on the colours of the car and a dot in the colour of the helmet */
export function Avatar({ profile, src, size = 44, className = '' }: { profile: Profile; src?: string | null; size?: number; className?: string }) {
  const car = getCar(profile.carId);
  const color = profile.paint?.color ?? car.color;
  const accent = profile.paint?.accent ?? car.accent;
  const initial = Array.from(profile.name.trim())[0]?.toUpperCase() ?? '?';
  return (
    <span
      className={`relative grid shrink-0 place-items-center rounded-full font-display text-white ${glowDot(profile.glow)} ${className}`}
      style={{ width: size, height: size, background: `linear-gradient(135deg, ${color}, ${accent})`, fontSize: size * 0.42 }}
    >
      {src ? (
        <img src={src} alt="" draggable={false} className="h-full w-full rounded-full object-cover" />
      ) : profile.avatar ? (
        <span style={{ fontSize: size * 0.52, lineHeight: 1 }}>{profile.avatar}</span>
      ) : (
        <span className="text-outline">{initial}</span>
      )}
      {!src && (
        <span
          className="absolute bottom-0 right-0 rounded-full ring-2 ring-ink"
          style={{ width: size * 0.26, height: size * 0.26, background: profile.look.helmet }}
          aria-hidden
        />
      )}
    </span>
  );
}

/** a name in the style its player chose */
export function PlayerName({ name, style, level, className = '' }: { name: string; style?: string; level: number; className?: string }) {
  return <span className={`name-${cleanNameStyle(style, level)} ${className}`}>{name}</span>;
}

export function LevelBadge({ level, className = '' }: { level: number; className?: string }) {
  return (
    <span className={`shrink-0 rounded-full bg-amber-400/20 px-1.5 text-[10px] font-black tabular-nums text-amber-200 ring-1 ring-amber-300/30 ${className}`} title={t('profile.level', { n: level })}>
      ★{level}
    </span>
  );
}

/** a showroom behind a car: a light from above, the wall, the floor (colours of the card) and the car's colour on it */
const showroom = (car: CarDef) =>
  [
    `radial-gradient(ellipse 56% 16% at 50% 80%, ${car.color}75, transparent 70%)`,
    'radial-gradient(ellipse 75% 55% at 50% -8%, rgba(255,255,255,.17), transparent 62%)',
    'linear-gradient(180deg, var(--wall1) 0%, var(--wall2) 60%, var(--floor1) 60.4%, var(--floor2) 100%)',
  ].join(', ');

export interface CardProps {
  player: Profile;
  src?: string | null;
  /** over the picture of the car: place in the list, ping, buttons */
  corner?: ReactNode;
  /** the line at the bottom */
  foot?: ReactNode;
  dim?: boolean;
  delay?: number;
  onOpen?: (card: HTMLElement) => void;
}

/** a player in the room: the car on their card, who drives it and what the foot says; around it shines the light they chose */
export function PlayerCard({ player: p, src, corner, foot, dim, delay = 0, onOpen }: CardProps) {
  const car = paintedCar(getCar(p.carId), p.paint ?? undefined);
  const style = cleanCardStyle(p.cardStyle, p.level);
  const open = onOpen && ((e: { currentTarget: HTMLElement }) => onOpen(e.currentTarget));
  return (
    <Glow id={p.glow} className={`h-full min-w-0 ${dim ? 'opacity-60' : ''}`}>
      <div
        data-player-card={p.name}
        {...(open && {
          role: 'button',
          tabIndex: 0,
          'aria-label': t('lobby.showPlayer', { name: p.name }),
          onClick: open,
          onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
            if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              open(e);
            }
          },
        })}
        style={{ animationDelay: `${delay}ms` }}
        className={`pcard card-${style} relative flex h-full min-w-0 flex-col overflow-hidden rounded-2xl text-left outline-none transition ${
          open ? 'cursor-pointer hover:brightness-110 focus-visible:ring-2 focus-visible:ring-white' : ''
        }`}
      >
        <CarPicture car={car} fit="contain" backdrop={showroom(car)} className="aspect-[16/10]" imgClassName="drop-shadow-[0_10px_10px_rgba(0,0,0,.65)]">
          <span className="pcard-wall pointer-events-none absolute inset-x-0 top-0 h-[60%] mix-blend-screen" aria-hidden />
          {style === 'vip' && (
            <span className="absolute bottom-1.5 left-1.5 rounded-md bg-gradient-to-b from-yellow-200 to-amber-500 px-1.5 py-0.5 font-display text-[10px] leading-none tracking-widest text-black shadow">VIP</span>
          )}
          {corner}
        </CarPicture>
        <div className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2">
          <Avatar profile={p} src={src} size={36} />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="flex items-center gap-1.5">
              <PlayerName name={p.name} style={p.nameStyle} level={p.level} className="truncate font-display text-sm" />
              <LevelBadge level={p.level} />
            </div>
            <div className="truncate text-[11px] text-white/60">{car.name}</div>
          </div>
        </div>
        {foot}
      </div>
    </Glow>
  );
}

/**
 * The small window beside a player's card. It stands to the right of the card, or on the other side /
 * below when there is no room, and closes with Escape, a click elsewhere or when the page moves.
 */
export function PlayerWindow({ player: p, src, anchor, onClose, extra }: { player: Profile; src?: string | null; anchor: HTMLElement; onClose: () => void; extra?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number; from: string } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const car = paintedCar(getCar(p.carId), p.paint ?? undefined);

  useLayoutEffect(() => {
    const place = () => {
      const el = box.current;
      if (!el) return;
      const r = anchor.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const gap = 10;
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const clampY = (y: number) => Math.max(gap, Math.min(vh - h - gap, y));
      const clampX = (x: number) => Math.max(gap, Math.min(vw - w - gap, x));
      if (r.right + gap + w <= vw - gap) setAt({ left: r.right + gap, top: clampY(r.top), from: 'left center' });
      else if (r.left - gap - w >= gap) setAt({ left: r.left - gap - w, top: clampY(r.top), from: 'right center' });
      else {
        const below = r.bottom + gap + h <= vh - gap;
        setAt({ left: clampX(r.left + r.width / 2 - w / 2), top: below ? r.bottom + gap : clampY(r.top - gap - h), from: below ? 'top center' : 'bottom center' });
      }
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, p]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close.current();
    };
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) close.current();
    };
    const onScroll = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) close.current();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      anchor.focus?.({ preventScroll: true });
    };
  }, [anchor]);

  const s = p.stats;
  const style = cleanCardStyle(p.cardStyle, p.level);
  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={p.name}
      data-player-window
      style={{ left: at?.left ?? 0, top: at?.top ?? 0, transformOrigin: at?.from, visibility: at ? 'visible' : 'hidden' }}
      className={`pcard card-${style} fixed z-[70] max-h-[calc(100dvh-20px)] w-[min(19rem,calc(100vw-20px))] animate-fadeIn overflow-y-auto rounded-3xl p-4 scrollbar-thin`}
    >
      <div className="flex items-center gap-3">
        <Avatar profile={p} src={src} size={68} />
        <div className="min-w-0 flex-1">
          <PlayerName name={p.name} style={p.nameStyle} level={p.level} className="block truncate font-display text-xl leading-tight" />
          <div className="mt-1 text-xs font-black uppercase tracking-wider text-amber-200">★ {t('profile.level', { n: p.level })}</div>
        </div>
        <button onClick={onClose} aria-label={t('common.close')} className="grid h-8 w-8 shrink-0 place-items-center self-start rounded-full bg-black/35 text-sm ring-1 ring-white/15 hover:bg-white/15">
          <Icon id="close" className="h-4 w-4" />
        </button>
      </div>
      <div className="mt-3 flex items-center gap-2 rounded-2xl bg-black/30 p-2 ring-1 ring-white/10">
        <CarPicture car={car} className="aspect-[16/9] w-24 shrink-0 rounded-xl" />
        <div className="min-w-0 leading-tight">
          <div className="font-display text-sm">{car.name}</div>
          <div className="text-[11px] text-white/55">
            {t(`body.${car.body}` as TKey)} · {car.year}
          </div>
        </div>
      </div>
      {s ? (
        <div className="mt-3 grid grid-cols-3 gap-1.5 text-center">
          {(
            [
              [t('profile.races'), fmtNum(s.races)],
              [t('profile.wins'), fmtNum(s.wins)],
              [t('profile.winRate'), `${s.races ? Math.round((s.wins / s.races) * 100) : 0}%`],
              [t('profile.hits'), fmtNum(s.hits)],
              [t('profile.distance'), t('profile.km', { n: fmtNum(s.km) })],
              [t('profile.storyDone'), `${s.story}/100`],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-xl bg-black/30 px-1 py-1.5 ring-1 ring-white/10">
              <div className="truncate font-display text-sm tabular-nums">{value}</div>
              <div className="truncate text-[9px] font-bold uppercase tracking-wide text-white/55">{label}</div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 rounded-xl bg-black/30 px-3 py-2 text-xs text-white/60 ring-1 ring-white/10">{t('lobby.noStats')}</p>
      )}
      {p.perks.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {p.perks.map((id) => {
            const def = PERKS.find((x) => x.id === id);
            return def ? (
              <span key={id} className="flex items-center gap-1 rounded-full bg-black/30 py-0.5 pl-0.5 pr-2 text-[11px] font-bold ring-1 ring-white/10">
                <AbilityIcon id={def.ability} className="h-5 w-5" />
                {t(`perk.${id}` as TKey)}
              </span>
            ) : null;
          })}
        </div>
      )}
      {extra && <div className="mt-3">{extra}</div>}
    </div>,
    document.body,
  );
}
