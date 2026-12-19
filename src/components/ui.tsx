import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Icon, { type IconId } from './Icon';
import type { MapDef } from '../data/maps';
import { enterFullscreen, exitFullscreen, fullscreenSupported, fullscreenUseful, useFullscreen } from '../fullscreen';
import { fmtNum, t } from '../i18n';

/**
 * Full-screen toggle for phones and tablets (hidden on computers and in the installed app).
 * Where the browser cannot do it (iPhone Safari) it explains how to add the game to the home screen.
 */
export function FullscreenButton({ className = '' }: { className?: string }) {
  const on = useFullscreen();
  const [help, setHelp] = useState(false);
  if (!fullscreenUseful()) return null;
  const click = () => {
    if (on) void exitFullscreen();
    else if (fullscreenSupported()) void enterFullscreen().then((ok) => ok || setHelp(true));
    else setHelp(true);
  };
  return (
    <>
      <button type="button" onClick={click} className={className} aria-label={t(on ? 'fs.exit' : 'fs.enter')} title={t(on ? 'fs.exit' : 'fs.enter')}>
        <svg viewBox="0 0 24 24" className="h-[1.1em] w-[1.1em]" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          {on ? <path d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6" /> : <path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6" />}
        </svg>
      </button>
      {help && (
        <Modal onClose={() => setHelp(false)} label={t('fs.helpTitle')} className="max-w-sm space-y-3 p-5 text-left">
          <h2 className="font-display text-2xl">{t('fs.helpTitle')}</h2>
          <p className="text-sm text-white/80">{t('fs.helpIntro')}</p>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm">
            <li>{t('fs.help1')}</li>
            <li>{t('fs.help2')}</li>
            <li>{t('fs.help3')}</li>
          </ol>
          <button type="button" onClick={() => setHelp(false)} className="btn-primary w-full">{t('fs.ok')}</button>
        </Modal>
      )}
    </>
  );
}

export function CoinBadge({ coins, className = '' }: { coins: number; className?: string }) {
  return (
    <div data-coins={coins} className={`flex items-center gap-2 rounded-full bg-black/40 py-1.5 pl-1.5 pr-4 ring-1 ring-amber-300/40 ${className}`}>
      <span className="grid h-7 w-7 place-items-center rounded-full bg-gradient-to-b from-yellow-300 to-amber-500 text-sm font-black text-amber-900 shadow-inner">
        $
      </span>
      <span className="font-display text-lg tabular-nums text-amber-200">{Number.isFinite(coins) ? fmtNum(coins) : '∞'}</span>
    </div>
  );
}

export function StatBar({ label, value, color = 'from-cyan-400 to-blue-500' }: { label: string; value: number; color?: string }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="truncate text-[11px] font-bold uppercase tracking-wider text-white/60">{label}</span>
        <span className="font-display text-sm leading-none text-white/85">{value}</span>
      </div>
      <div className="flex h-2 gap-[3px]">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="h-full flex-1 overflow-hidden rounded-sm bg-white/10">
            <div className={`h-full bg-gradient-to-r ${color}`} style={{ width: `${Math.max(0, Math.min(1, value - i)) * 100}%` }} />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * A screen of the menu. The bar at the top and the foot at the bottom keep their own place and height;
 * only what lies between them scrolls, so nothing is ever hidden under the navigation. `fit`: the page
 * itself does not scroll at all and its parts scroll on their own (the garage).
 */
export function ScreenShell({ bar, foot, fit = false, children }: { bar?: ReactNode; foot?: ReactNode; fit?: boolean; children: ReactNode }) {
  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-ink">
      <div className="backdrop pointer-events-none absolute inset-0" aria-hidden />
      {bar && <header className="relative z-20 shrink-0">{bar}</header>}
      <main className={`relative min-h-0 flex-1 ${fit ? 'overflow-hidden' : 'overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-thin'}`}>{children}</main>
      {foot && (
        <footer className="relative z-20 shrink-0 border-t border-white/10 bg-ink/85 py-3 safe-x [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="mx-auto max-w-7xl px-4 sm:px-8">{foot}</div>
        </footer>
      )}
    </div>
  );
}

/** the content of a screen: the same distance to the bar, the edges and the foot everywhere */
export function Page({ children, className = '', width = 'max-w-7xl' }: { children: ReactNode; className?: string; width?: string }) {
  return <div className={`mx-auto ${width} px-4 pb-10 pt-5 sm:px-8 sm:pb-12 sm:pt-7 ${className}`}>{children}</div>;
}

export function TopBar({ title, sub, onBack, backLabel, right }: { title: ReactNode; sub?: ReactNode; onBack: () => void; backLabel?: string; right?: ReactNode }) {
  return (
    <div className="border-b border-white/10 bg-ink/80 safe-x [padding-top:env(safe-area-inset-top)]">
      <div className="mx-auto grid min-h-[3.5rem] max-w-7xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 sm:min-h-[4.75rem] sm:grid-cols-[minmax(0,1fr)_minmax(0,auto)_minmax(0,1fr)] sm:px-8 sm:py-3 short:min-h-0 short:py-1.5">
        <div className="flex min-w-0 justify-start">
          <button type="button" onClick={onBack} className="btn-ghost shrink-0 !px-3 !py-1.5 text-sm sm:!px-4 sm:!py-2">
            ←<span className="hidden sm:inline"> {backLabel ?? t('common.back')}</span>
          </button>
        </div>
        <div className="min-w-0 text-center">
          <h1 className="truncate font-display text-lg uppercase tracking-wider sm:text-3xl short:text-xl">{title}</h1>
          {sub && <div className="truncate text-[11px] text-white/55 sm:text-sm short:text-xs">{sub}</div>}
        </div>
        <div className="flex min-w-0 justify-end">{right}</div>
      </div>
    </div>
  );
}

/**
 * A window over the whole game. It is drawn at the end of the document, not inside the page that opens
 * it: blurred panels and moving cards would otherwise catch it and put it in the wrong place. Escape
 * and a click beside it close it; what is taller than the screen scrolls inside.
 */
export function Modal({ onClose, label, children, className = 'max-w-lg p-5 sm:p-6' }: { onClose?: () => void; label?: string; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // an input of the window that took the focus keeps it
    if (!box.current?.contains(before)) box.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !close.current) return;
      e.stopPropagation();
      close.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div data-modal className="fixed inset-0 z-[80] flex animate-fadeIn items-center justify-center bg-black/65 backdrop-blur-sm safe-all" onClick={() => onClose?.()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`modal-box max-h-full w-full animate-pop overflow-y-auto overscroll-contain outline-none scrollbar-thin ${className}`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** the sections of a page. `slim`: many of them; on a phone only the open one keeps its words beside the icon */
export function Tabs<T extends string>({ tabs, value, onPick, className = '', slim }: { tabs: readonly { id: T; label: string; icon?: IconId }[]; value: T; onPick: (id: T) => void; className?: string; slim?: boolean }) {
  return (
    <div role="tablist" className={`flex gap-1 overflow-x-auto border-b border-white/10 scrollbar-none ${className}`}>
      {tabs.map((x) => (
        <button key={x.id} type="button" role="tab" data-tab={x.id} aria-selected={x.id === value} aria-label={x.label} onClick={() => onPick(x.id)} className={`tab ${x.id === value ? 'tab-on' : slim ? 'flex-1 justify-center sm:flex-none' : ''}`}>
          {x.icon && <Icon id={x.icon} className={slim ? 'h-5 w-5 sm:h-4 sm:w-4' : 'h-4 w-4'} />}
          <span className={slim && x.id !== value ? 'hidden sm:inline' : ''}>{x.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Row of round colour buttons */
export function Swatches({ colors, value, onPick }: { colors: string[]; value: string; onPick: (c: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {colors.map((c) => (
        <button
          type="button"
          key={c}
          onClick={() => onPick(c)}
          aria-label={c}
          className={`h-8 w-8 rounded-full ring-2 transition sm:h-9 sm:w-9 ${value.toLowerCase() === c.toLowerCase() ? 'scale-110 ring-white' : 'ring-white/15 hover:ring-white/50'}`}
          style={{ background: c }}
        />
      ))}
    </div>
  );
}

/** Pill-style option buttons (single choice) */
export function Choice<T extends string | number>({
  options,
  value,
  onPick,
  className = '',
}: {
  options: { id: T; label: ReactNode; sub?: ReactNode }[];
  value: T;
  onPick: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap gap-2.5 ${className}`}>
      {options.map((o) => (
        <button
          type="button"
          key={String(o.id)}
          onClick={() => onPick(o.id)}
          className={`rounded-xl px-3 py-2 text-left ring-2 transition sm:rounded-2xl sm:px-4 sm:py-2.5 ${
            value === o.id ? 'bg-gradient-to-b from-orange-400 to-rose-600 ring-white' : 'bg-white/5 ring-white/10 hover:bg-white/10'
          }`}
        >
          <div className="font-display text-sm sm:text-base">{o.label}</div>
          {o.sub && <div className="max-w-[16rem] text-xs text-white/70">{o.sub}</div>}
        </button>
      ))}
    </div>
  );
}

/** SVG outline of a track for map cards */
export function TrackThumb({ map, className = '' }: { map: MapDef; className?: string }) {
  if (map.oval) {
    const { a, b } = map.oval;
    return (
      <svg viewBox={`${-a - 30} ${-b - 30} ${a * 2 + 60} ${b * 2 + 60}`} className={className} preserveAspectRatio="xMidYMid meet">
        <ellipse cx={0} cy={0} rx={a + 8} ry={b + 8} fill="rgba(0,0,0,.45)" />
        <ellipse cx={0} cy={0} rx={a} ry={b} fill="white" />
        <ellipse cx={0} cy={0} rx={a * 0.55} ry={b * 0.55} fill="none" stroke="rgba(0,0,0,.3)" strokeWidth={4} strokeDasharray="14 14" />
        <circle cx={0} cy={0} r={16} fill="#facc15" stroke="#111" strokeWidth={5} />
      </svg>
    );
  }
  const xs = map.points.map((p) => p[0]);
  const zs = map.points.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const pad = 60;
  const vb = `${minX - pad} ${minZ - pad} ${maxX - minX + pad * 2} ${maxZ - minZ + pad * 2}`;
  // smooth closed path through the control points (Catmull-Rom → Bézier)
  const pts = map.points;
  const n = pts.length;
  let d = `M ${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C ${c1[0]} ${c1[1]}, ${c2[0]} ${c2[1]}, ${p2[0]} ${p2[1]}`;
  }
  return (
    <svg viewBox={vb} className={className} preserveAspectRatio="xMidYMid meet">
      <path d={d} fill="none" stroke="rgba(0,0,0,.45)" strokeWidth={map.width * 1.6} strokeLinejoin="round" />
      <path d={d} fill="none" stroke="white" strokeWidth={map.width * 0.9} strokeLinejoin="round" />
      <path d={d} fill="none" stroke="rgba(0,0,0,.35)" strokeWidth={4} strokeDasharray="18 18" />
      <circle cx={pts[0][0]} cy={pts[0][1]} r={map.width * 0.8} fill="#facc15" stroke="#111" strokeWidth={6} />
    </svg>
  );
}
