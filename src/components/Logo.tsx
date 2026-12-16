/**
 * The game's name as a racing badge, drawn (no font): R_M_R in cut, slanted letters with speed lines,
 * over a red plate that says RACE and ends in a chequered flag. `sweep` drives the light that runs over
 * the letters (0 … 1, the intro's clock); without it the light runs by itself now and then.
 */
import { useId, type CSSProperties } from 'react';

/** letters 100 high; holes are cut by the even-odd rule */
const R = 'M0 100V0H74L92 18V44L78 58L94 100H64L52 64H28V100ZM28 24V42H60L64 38V28L60 24Z';
const M = 'M0 100V0H30L52 40L74 0H104V100H76V46L60 74H44L28 46V100Z';
const A = 'M0 100V22L22 0H74L92 18V100H64V72H28V100ZM28 48H64V28L60 24H34L28 30Z';
const C = 'M18 0H92V26H34L28 32V68L34 74H92V100H18L0 82V18Z';
const E = 'M0 0H88V25H28V38H80V61H28V75H88V100H0Z';

const TOP: [string, number][] = [
  [R, 0],
  [M, 162],
  [R, 334],
];
const DASHES = [102, 274];
const WORD: [string, number][] = [
  [R, 26],
  [A, 114],
  [C, 202],
  [E, 290],
];
const CHECK = 21;

const Letters = ({ of, scale = 1, fill }: { of: [string, number][]; scale?: number; fill?: string }) => (
  <>
    {of.map(([d, x]) => (
      <path key={x} d={d} transform={`translate(${x} 0) scale(${scale})`} fill={fill} fillRule="evenodd" clipRule="evenodd" />
    ))}
  </>
);

export default function Logo({ className = '', sweep, style }: { className?: string; sweep?: number; style?: CSSProperties }) {
  const id = useId().replace(/:/g, '');
  const u = (name: string) => `url(#${id}${name})`;
  return (
    <svg viewBox="0 0 560 236" role="img" aria-label="R_M_R RACE" className={`block overflow-visible ${className}`} style={style}>
      <defs>
        <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.5" stopColor="#f1f3f9" />
          <stop offset="1" stopColor="#a5afc6" />
        </linearGradient>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ff6a1f" />
          <stop offset="0.45" stopColor="#ee1c2e" />
          <stop offset="1" stopColor="#a80a2b" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ff6a1f" stopOpacity="0" />
          <stop offset="1" stopColor="#ff4a1f" />
        </linearGradient>
        <linearGradient id={`${id}l`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        {/* the cut through the letters: the lower part sits a little further back */}
        <clipPath id={`${id}u`}>
          <path d="M-200 -50H700V36L-200 66Z" />
        </clipPath>
        <clipPath id={`${id}d`}>
          <path d="M-200 72L700 42V160H-200Z" />
        </clipPath>
        {/* where the light may be seen: the plate and the letters */}
        <clipPath id={`${id}c`}>
          {TOP.map(([d, x]) => (
            <path key={x} d={d} transform={`translate(${x} 0)`} clipRule="evenodd" />
          ))}
          <path d="M0 116H392V200H0Z" />
        </clipPath>
      </defs>
      <g transform="translate(88 14) skewX(-14)">
        {(
          [
            [-84, 14, 76],
            [-122, 42, 114],
            [-70, 72, 62],
          ] as const
        ).map(([x, y, w]) => (
          <rect key={y} x={x} y={y} width={w} height="7" fill={u('s')} />
        ))}
        {/* the edge of the letters */}
        <g transform="translate(5 6)">
          <Letters of={TOP} fill="#7d0a1c" />
          {DASHES.map((x) => (
            <rect key={x} x={x} y="80" width="52" height="20" fill="#5b0714" />
          ))}
        </g>
        <g clipPath={u('u')}>
          <Letters of={TOP} fill={u('w')} />
        </g>
        <g clipPath={u('d')} transform="translate(-4 0)">
          <Letters of={TOP} fill={u('w')} />
        </g>
        {DASHES.map((x) => (
          <rect key={x} x={x} y="80" width="52" height="20" fill={u('r')} />
        ))}
        {/* the plate */}
        <g transform="translate(0 116)">
          <path d="M5 6H481V90H5Z" fill="#12070d" opacity="0.85" />
          <path d="M0 0H392V84H0Z" fill={u('r')} />
          <path d="M0 0H392V7H0Z" fill="#ffffff" opacity="0.22" />
          {Array.from({ length: 16 }, (_, i) => {
            const col = i % 4;
            const row = Math.floor(i / 4);
            return <rect key={i} x={392 + col * CHECK} y={row * CHECK} width={CHECK + 0.4} height={CHECK + 0.4} fill={(col + row) % 2 ? '#0c0a14' : '#ffffff'} />;
          })}
          <g transform="translate(0 14)">
            <Letters of={WORD} scale={0.56} fill="#ffffff" />
          </g>
        </g>
        <g clipPath={u('c')}>
          <rect
            x="-120"
            y="-10"
            width="110"
            height="220"
            fill={u('l')}
            className={sweep === undefined ? 'logo-sweep' : ''}
            style={sweep === undefined ? undefined : { transform: `translateX(${sweep * 640}px)`, opacity: sweep > 0 && sweep < 1 ? 1 : 0 }}
          />
        </g>
      </g>
    </svg>
  );
}
