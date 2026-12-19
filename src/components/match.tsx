/** What a race is put together from, the same on the race page and in the settings of a room: the modes, the level of the bots, the places of the story. */
import type { ReactNode } from 'react';
import Icon, { type IconId } from './Icon';
import { t } from '../i18n';
import type { Difficulty } from '../game/types';
import type { MatchMode } from '../net/protocol';

export const MODES: readonly MatchMode[] = ['race', 'combat', 'battle'];
export const MODE_ICON: Record<MatchMode, IconId> = { race: 'flag', combat: 'target', battle: 'swords' };

/** the heading of one part; `note`: what is chosen there, or what it is good for */
export function Label({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-3">
      <h2 className="kicker">{children}</h2>
      {note && <span className="min-w-0 truncate text-right text-xs font-bold text-white/60">{note}</span>}
    </div>
  );
}

export function ModePicker({ value, onPick }: { value: MatchMode; onPick: (m: MatchMode) => void }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      {MODES.map((id) => {
        const on = value === id;
        return (
          <button
            type="button"
            key={id}
            data-mode={id}
            aria-pressed={on}
            onClick={() => onPick(id)}
            className={`flex items-center gap-3 rounded-xl p-3 text-left ring-2 transition ${on ? 'bg-brand-600/30 ring-brand-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'}`}
          >
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${on ? 'bg-brand-500' : 'bg-white/10'}`}>
              <Icon id={MODE_ICON[id]} />
            </span>
            <span className="min-w-0">
              <span className="block font-display text-base leading-tight">{t(`mode.${id}`)}</span>
              <span className="mt-0.5 block text-[11px] leading-tight text-white/55">{t(`mode.${id}Sub`)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

export const LEVELS: readonly Difficulty[] = ['easy', 'medium', 'hard', 'impossible'];

const LEVEL_LOOK: Record<Difficulty, { mark: string; on: string }> = {
  easy: { mark: 'bg-emerald-400', on: 'bg-emerald-500/20 ring-emerald-400' },
  medium: { mark: 'bg-sky-400', on: 'bg-sky-500/20 ring-sky-400' },
  hard: { mark: 'bg-orange-400', on: 'bg-orange-500/20 ring-orange-400' },
  impossible: { mark: 'bg-fuchsia-400', on: 'bg-fuchsia-500/25 ring-fuchsia-400' },
};

/** how good the bots are, as one to four rising marks */
export function LevelMark({ level, className = 'h-4' }: { level: Difficulty; className?: string }) {
  const n = LEVELS.indexOf(level);
  return (
    <span className={`inline-flex shrink-0 items-end gap-[3px] ${className}`} aria-hidden>
      {LEVELS.map((id, i) => (
        <i key={id} className={`w-[5px] -skew-x-12 ${i <= n ? LEVEL_LOOK[level].mark : 'bg-white/15'}`} style={{ height: `${46 + i * 18}%` }} />
      ))}
    </span>
  );
}

export function LevelPicker({ value, onPick }: { value: Difficulty; onPick: (d: Difficulty) => void }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        {LEVELS.map((d) => (
          <button
            type="button"
            key={d}
            data-level={d}
            aria-pressed={value === d}
            onClick={() => onPick(d)}
            className={`flex min-w-0 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left ring-2 transition ${value === d ? LEVEL_LOOK[d].on : 'bg-white/5 ring-white/10 hover:bg-white/10'}`}
          >
            <LevelMark level={d} />
            <span className="min-w-0 truncate font-display text-sm sm:text-base">{t(`diff.${d}`)}</span>
          </button>
        ))}
      </div>
      <p className="mt-2 text-xs leading-snug text-white/60">{t(`diff.${value}Hint`)}</p>
    </>
  );
}

/** one of a few numbers or words, side by side in a row of their own */
export function Segments<T extends string | number>({ options, value, onPick, label }: { options: readonly { id: T; label: ReactNode }[]; value: T; onPick: (v: T) => void; label?: string }) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-xl bg-black/30 p-1 ring-1 ring-white/10">
      {options.map((o) => (
        <button
          type="button"
          key={String(o.id)}
          aria-pressed={value === o.id}
          onClick={() => onPick(o.id)}
          className={`min-w-0 flex-1 rounded-lg px-1 py-2 text-center font-display text-sm leading-none transition sm:text-base ${
            value === o.id ? 'bg-gradient-to-b from-orange-400 to-rose-600 text-white shadow-lg' : 'text-white/65 hover:bg-white/10 hover:text-white'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
