/**
 * Rooms to play in, the same for the local network and online: the card of a room in the list, the window
 * with the settings of the match, the window that asks for the code of a private room.
 */
import { useState, type ReactNode } from 'react';
import Icon from '../Icon';
import { Label, MODE_ICON, ModePicker } from '../match';
import { Choice, Modal } from '../ui';
import { MapTile, PlacePhoto, PlacePicker } from '../MapCard';
import SeasonPicker from '../SeasonPicker';
import { ARENA_MAP, RACE_MAPS, getMap, mapName, seasonFor, themeName } from '../../data/maps';
import { seasonName, type SeasonId } from '../../data/seasons';
import { NET } from '../../net/config';
import { CODE_LENGTH, type ListedRoom, type RoomSettings } from '../../net/protocol';
import { t } from '../../i18n';
import type { ThemeId } from '../../game/types';

type Match = Pick<RoomSettings, 'mode' | 'mapId' | 'theme' | 'season' | 'laps' | 'minutes'>;

/** the place whose photo stands for a match */
export const matchPlace = (s: Match): ThemeId => (s.mode === 'battle' ? s.theme : getMap(s.mapId).theme);
export const matchMap = (s: Match) => (s.mode === 'battle' ? `${mapName(ARENA_MAP)} · ${themeName(s.theme)}` : mapName(getMap(s.mapId)));
export const matchLength = (s: Match) => (s.mode === 'battle' ? t('setup.min', { n: s.minutes }) : t('res.laps', { n: s.laps }));

/** a match in one line: "Race · Tashkent · Winter · 3 laps" */
export const matchLabel = (s: Match) => [t(`mode.${s.mode}`), matchMap(s), seasonName(s.season), matchLength(s)].join(' · ');

export const DEFAULT_SETTINGS: RoomSettings = {
  name: '',
  maxPlayers: 8,
  mode: 'race',
  mapId: RACE_MAPS[0].id,
  theme: RACE_MAPS[0].theme,
  season: RACE_MAPS[0].seasons[0],
  laps: 3,
  minutes: 3,
  items: true,
  private: false,
};

// ------------------------------------------------------------------------------------------ the list

/** taken and free places as a row of marks, with the numbers beside it */
export function Seats({ n, max }: { n: number; max: number }) {
  return (
    <span className="inline-flex items-center gap-2" aria-label={`${n}/${max}`}>
      <span className="flex gap-[3px]" aria-hidden>
        {Array.from({ length: max }, (_, i) => (
          <i key={i} className={`h-2.5 w-[5px] -skew-x-12 ${i < n ? 'bg-brand-400' : 'bg-white/15'}`} />
        ))}
      </span>
      <span className="font-display text-sm leading-none tabular-nums">
        {n}/{max}
      </span>
    </span>
  );
}

export function Badge({ children, tone = 'plain', title }: { children: ReactNode; tone?: 'plain' | 'good' | 'warn' | 'bad'; title?: string }) {
  const cls = { plain: 'bg-white/10 text-white/65', good: 'bg-emerald-400/15 text-emerald-200', warn: 'bg-amber-400/20 text-amber-100', bad: 'bg-rose-500/25 text-rose-100' }[tone];
  return (
    <span title={title} className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold leading-tight ${cls}`}>
      {children}
    </span>
  );
}

interface RoomCardProps {
  room: ListedRoom;
  index: number;
  /** this game cannot enter (another version, not reachable): the badges say why */
  blocked?: boolean;
  /** quick play: the server's own room */
  quick?: boolean;
  badges?: ReactNode;
  onJoin: () => void;
}

/** a room in the list; a click anywhere on it joins */
export function RoomCard({ room: r, index, blocked, quick, badges, onJoin }: RoomCardProps) {
  const full = r.players >= r.max;
  const busy = r.status !== 'lobby';
  const off = full || busy || !!blocked;
  return (
    <article
      data-room={r.name}
      style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
      className={`group relative flex min-h-[6.75rem] animate-slideUp overflow-hidden rounded-2xl bg-ink-2 ring-1 ring-white/10 transition ${off ? '' : 'hover:bg-ink-3 hover:ring-brand-400/70'}`}
    >
      <div className={`slant-l relative w-24 shrink-0 overflow-hidden sm:w-40 ${off ? 'grayscale-[.7]' : ''}`}>
        <PlacePhoto id={matchPlace(r)} className="transition duration-500 group-hover:scale-105" />
        <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25" aria-hidden />
        <span className="absolute bottom-2 left-2 grid h-8 w-8 place-items-center rounded-lg bg-brand-600 text-white shadow-lg" title={t(`mode.${r.mode}`)}>
          <Icon id={MODE_ICON[r.mode]} className="h-5 w-5" />
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 py-3 pl-2 pr-3 sm:pl-3 sm:pr-4">
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="truncate font-display text-base leading-tight sm:text-lg">{quick ? t('on.quick') : r.name}</h3>
          {r.private && (
            <span title={t('mp.private')} className="text-amber-200">
              <Icon id="lock" className="h-4 w-4" />
            </span>
          )}
        </div>
        <p className="line-clamp-2 text-xs text-white/60 sm:line-clamp-1">
          {!quick && <b className="font-bold text-white/85">{r.hostName} · </b>}
          {matchLabel(r)}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Seats n={r.players} max={r.max} />
          {busy ? <Badge tone="warn">{t(`mp.status.${r.status}`)}</Badge> : <Badge tone="good">{t('mp.status.lobby')}</Badge>}
          {badges}
        </div>
      </div>
      <div className="flex items-center pr-3 sm:pr-4">
        <button type="button" onClick={onJoin} disabled={off} className="btn-primary !px-3.5 !py-2 !text-xs after:absolute after:-inset-[100vmax] after:content-[''] sm:!px-5 sm:!py-2.5 sm:!text-sm">
          {full ? t('mp.full') : t('mp.join')}
        </button>
      </div>
    </article>
  );
}

/** the list is empty: what to do about it */
export function NoRooms({ title, hint, live }: { title: string; hint: string; live?: string }) {
  return (
    <div className="panel grid animate-slideUp place-items-center gap-3 px-6 py-10 text-center sm:py-14">
      <span className="relative grid h-20 w-20 place-items-center text-brand-300">
        <span className="absolute inset-0 animate-ping rounded-full bg-brand-500/20" aria-hidden />
        <span className="absolute inset-3 animate-ping rounded-full bg-brand-500/20 [animation-delay:400ms]" aria-hidden />
        <Icon id="flag" className="relative h-9 w-9" />
      </span>
      <div className="font-display text-2xl uppercase">{title}</div>
      {live && <div className="kicker !text-emerald-300">{live}</div>}
      <p className="max-w-md text-sm text-white/60">{hint}</p>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ the settings

const seats = [2, 3, 4, 6, 8, 10, 12, 16, NET.MAX_PLAYERS];

/** everything the host decides about a match */
export function RoomSettingsForm({ value, onChange, minPlayers = NET.MIN_PLAYERS, access = 'lan' }: {
  value: RoomSettings;
  onChange: (s: RoomSettings) => void;
  minPlayers?: number;
  /** who can enter: a LAN room, an online room, or an online server that only makes private rooms */
  access?: 'lan' | 'online' | 'none';
}) {
  const place = (v: RoomSettings) => (v.mode === 'battle' ? { mapId: 'arena', theme: v.theme } : { mapId: v.mapId, theme: getMap(v.mapId).theme });
  const set = (patch: Partial<RoomSettings>) => {
    const v = { ...value, ...patch };
    const p = place(v);
    onChange({ ...v, season: seasonFor(p.mapId, p.theme, v.season as SeasonId) });
  };
  const places = seats.includes(value.maxPlayers) ? seats : [...seats, value.maxPlayers].sort((a, b) => a - b);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
      <div className="space-y-6">
        <section>
          <Label>{t('mp.mode')}</Label>
          <ModePicker value={value.mode} onPick={(mode) => set({ mode, items: mode === 'race' ? value.items : true })} />
        </section>

        {value.mode !== 'battle' ? (
          <section>
            <Label>{t('mp.map')}</Label>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
              {RACE_MAPS.map((m) => (
                <MapTile key={m.id} map={m} active={m.id === value.mapId} onPick={() => set({ mapId: m.id, theme: m.theme })} compact />
              ))}
            </div>
          </section>
        ) : (
          <section>
            <Label>{t('setup.arenaTheme')}</Label>
            <PlacePicker value={value.theme} onPick={(theme) => set({ theme })} compact />
          </section>
        )}

        <section>
          <Label>{t('setup.season')}</Label>
          <SeasonPicker {...place(value)} value={value.season} onPick={(season) => set({ season })} compact />
        </section>
      </div>

      <div className="space-y-6">
        <section>
          <label htmlFor="room-name" className="kicker mb-2 block">
            {t('mp.roomName')}
          </label>
          <input
            id="room-name"
            value={value.name}
            maxLength={24}
            onChange={(e) => set({ name: e.target.value })}
            placeholder={t('mp.roomNamePlaceholder')}
            className="w-full rounded-xl bg-white/10 px-4 py-2.5 font-bold outline-none ring-1 ring-white/15 placeholder:text-white/35 focus:ring-2 focus:ring-brand-400"
          />
        </section>
        <section>
          <Label>{t('mp.maxPlayers')}</Label>
          <Choice value={value.maxPlayers} onPick={(n) => set({ maxPlayers: n })} options={places.filter((n) => n >= minPlayers).map((n) => ({ id: n, label: n }))} />
        </section>
        {value.mode !== 'battle' ? (
          <section>
            <Label>{t('setup.laps')}</Label>
            <Choice value={value.laps} onPick={(n) => set({ laps: n })} options={[1, 2, 3, 4, 5].map((n) => ({ id: n, label: n }))} />
          </section>
        ) : (
          <section>
            <Label>{t('setup.duration')}</Label>
            <Choice value={value.minutes} onPick={(n) => set({ minutes: n })} options={[1, 2, 3, 5, 7, 10].map((n) => ({ id: n, label: t('setup.min', { n }) }))} />
          </section>
        )}
        <section>
          <Label>{t('setup.items')}</Label>
          {value.mode === 'race' ? (
            <Choice
              value={value.items ? 'on' : 'off'}
              onPick={(v) => set({ items: v === 'on' })}
              options={[
                { id: 'on', label: t('common.on') },
                { id: 'off', label: t('common.off') },
              ]}
            />
          ) : (
            <p className="rounded-xl bg-white/5 px-3 py-2 text-xs text-white/60 ring-1 ring-white/10">{t('setup.itemsAlways')}</p>
          )}
        </section>
        {access !== 'none' && (
          <section>
            <Label>{t('mp.access')}</Label>
            <Choice
              value={value.private ? 'private' : 'public'}
              onPick={(v) => set({ private: v === 'private' })}
              options={[
                { id: 'public', label: t('mp.public') },
                { id: 'private', label: t('mp.private') },
              ]}
            />
            <p className="mt-2 text-xs text-white/55">{value.private ? t(access === 'lan' ? 'mp.privateHint' : 'on.privateHint') : access === 'online' ? t('on.publicHint') : t('mp.publicHint')}</p>
          </section>
        )}
      </div>
    </div>
  );
}

interface RoomFormProps {
  title: string;
  /** the button that takes the settings over */
  action: string;
  value: RoomSettings;
  /** the name a room gets when the field is left empty */
  fallbackName: string;
  onSave: (s: RoomSettings) => void;
  onClose: () => void;
  minPlayers?: number;
  access?: 'lan' | 'online' | 'none';
  disabled?: boolean;
  /** above the button: why it cannot be pressed */
  note?: ReactNode;
}

/** the window around the settings: to make a room, and for the host to change it later */
export function RoomForm({ title, action, value, fallbackName, onSave, onClose, minPlayers, access, disabled, note }: RoomFormProps) {
  const [draft, setDraft] = useState(value);
  return (
    <Modal onClose={onClose} label={title} className="max-w-6xl">
      <form
        data-room-form
        onSubmit={(e) => {
          e.preventDefault();
          if (!disabled) onSave({ ...draft, name: draft.name.trim() || fallbackName });
        }}
      >
        <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-white/10 bg-ink-2/95 px-4 py-3 backdrop-blur sm:px-6">
          <h2 className="min-w-0 flex-1 truncate font-display text-xl uppercase tracking-wide sm:text-2xl">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className="icon-btn !h-9 !w-9">
            <Icon id="close" className="h-4 w-4" />
          </button>
        </header>
        <div className="px-4 py-5 sm:px-6">
          <RoomSettingsForm value={draft} onChange={setDraft} minPlayers={minPlayers} access={access} />
        </div>
        <footer className="sticky bottom-0 z-10 border-t border-white/10 bg-ink-2/95 px-4 py-3 backdrop-blur sm:px-6">
          {note && <div className="mb-3 text-sm text-rose-200">{note}</div>}
          <div className="flex items-center gap-4">
            <p className="min-w-0 flex-1 text-xs text-white/60 sm:text-sm">{matchLabel(draft)}</p>
            <button type="submit" disabled={disabled} className="btn-primary shrink-0">
              {action}
            </button>
          </div>
        </footer>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------ private rooms

/** asks for the code of a private room: four digits in the local network, six characters online */
export function CodePrompt({ kind, onCancel, onEnter }: { kind: 'lan' | 'online'; onCancel: () => void; onEnter: (code: string) => void }) {
  const [code, setCode] = useState('');
  const length = kind === 'lan' ? 4 : CODE_LENGTH;
  const clean = (v: string) => (kind === 'lan' ? v.replace(/\D/g, '') : v.toUpperCase().replace(/[^A-Z0-9]/g, '')).slice(0, length);
  return (
    <Modal onClose={onCancel} label={t('mp.codeTitle')} className="max-w-sm p-6">
      <form
        className="space-y-4 text-center"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.length === length) onEnter(code);
        }}
      >
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-400/15 text-amber-200 ring-1 ring-amber-300/40">
          <Icon id="lock" className="h-7 w-7" />
        </span>
        <h2 className="font-display text-2xl uppercase">{t('mp.codeTitle')}</h2>
        <p className="text-sm text-white/70">{t(kind === 'lan' ? 'mp.codePrompt' : 'on.codePrompt')}</p>
        <input
          autoFocus
          value={code}
          onChange={(e) => setCode(clean(e.target.value))}
          inputMode={kind === 'lan' ? 'numeric' : 'text'}
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          aria-label={t('mp.codeTitle')}
          className="w-full rounded-xl bg-white/10 py-3 text-center font-display text-3xl tracking-[0.35em] outline-none ring-1 ring-white/20 placeholder:text-white/25 focus:ring-2 focus:ring-brand-400"
          placeholder={'•'.repeat(length)}
        />
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={onCancel} className="btn-ghost">
            {t('mp.cancel')}
          </button>
          <button type="submit" className="btn-primary" disabled={code.length !== length}>
            {t('mp.enter')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
