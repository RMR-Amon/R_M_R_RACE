/** What the pages of the multiplayer share: who plays, the car and looks the others see, notices and errors. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Icon, { type IconId } from '../Icon';
import { Avatar, PlayerName } from '../PlayerCard';
import { myPhotoSrc } from '../profilePhotos';
import { Modal } from '../ui';
import { GAME_VERSION, NET, PROTOCOL_VERSION, SITE_URL } from '../../net/config';
import { buildInfo, compatWith } from '../../net/compat';
import { openLink, useDesktopRelease } from '../../net/releases';
import { lanMode } from '../../net/lanService';
import { garageImport } from '../../store/save';
import { t, type TKey } from '../../i18n';
import { levelOf } from '../../data/progress';
import { net, savedSession, type NetFatal, type Notice } from '../../net/session';
import type { Profile } from '../../net/protocol';
import type { SaveData } from '../../store/save';

export const playerName = (save: SaveData) => save.netName.trim() || t('mp.defaultName');

/** who plays: the name, photo and light come from the profile; a click opens it */
export function PlayerBar({ save, onProfile }: { save: SaveData; onProfile: () => void }) {
  const me = profileFromSave(save);
  return (
    <button onClick={onProfile} data-player-bar className="group flex w-full items-center gap-3 rounded-2xl bg-ink-2 p-3 text-left ring-1 ring-white/10 transition hover:ring-white/35">
      <Avatar profile={me} src={myPhotoSrc(save.photo)} size={48} className="m-0.5" />
      <span className="min-w-0 flex-1 leading-tight">
        <span className="kicker block !tracking-[0.16em]">{t('mp.playAs')}</span>
        <PlayerName name={me.name} style={me.nameStyle} level={me.level} className="block truncate font-display text-lg" />
        <span className="text-[11px] font-bold text-white/50">{t('profile.level', { n: me.level })}</span>
      </span>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/[0.07] text-white/60 transition group-hover:bg-brand-600 group-hover:text-white" title={t('menu.profile')}>
        <Icon id="edit" className="h-4 w-4" />
      </span>
    </button>
  );
}

/** what can be done on a page, as a wide button; `main`: the one the eye should find first */
/** `flat`: the top of a card that holds more (no frame of its own) */
export function ActionButton({ icon, title, sub, main, flat, disabled, onClick }: { icon: IconId; title: string; sub: string; main?: boolean; flat?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`group relative flex w-full items-center gap-3.5 overflow-hidden p-3.5 text-left transition disabled:pointer-events-none disabled:opacity-45 ${
        flat
          ? 'hover:bg-white/[0.05]'
          : main
            ? 'rounded-2xl bg-gradient-to-br from-orange-500 to-rose-600 ring-1 ring-orange-200/60 hover:brightness-110'
            : 'rounded-2xl bg-ink-2 ring-1 ring-white/10 hover:bg-ink-3 hover:ring-white/35'
      }`}
    >
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${main ? 'bg-black/30' : 'bg-white/[0.07] text-brand-300'}`}>
        <Icon id={icon} className="h-6 w-6" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-lg uppercase leading-tight">{title}</span>
        <span className={`mt-0.5 block text-xs leading-snug ${main ? 'text-white/80' : 'text-white/55'}`}>{sub}</span>
      </span>
      <Icon id="next" className="h-5 w-5 opacity-40 transition group-hover:translate-x-1 group-hover:opacity-100" />
    </button>
  );
}

/** a line over a page: something went wrong, or can be done */
export function Banner({ tone = 'bad', icon, title, text, children }: { tone?: 'bad' | 'info'; icon?: IconId; title: string; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`flex animate-slideUp flex-wrap items-center gap-3 rounded-2xl px-4 py-3 ring-1 ${tone === 'bad' ? 'bg-rose-500/10 ring-rose-400/40' : 'bg-white/[0.06] ring-white/20'}`}>
      <Icon id={icon ?? (tone === 'bad' ? 'warn' : 'refresh')} className={`h-6 w-6 ${tone === 'bad' ? 'text-rose-300' : 'text-white/60'}`} />
      {/* (on a narrow screen the buttons go under the text instead of squeezing it) */}
      <div className="min-w-[12rem] flex-1">
        <div className="font-display text-base leading-tight">{title}</div>
        {text && <p className="mt-0.5 text-sm text-white/70">{text}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2 sm:ml-auto">{children}</div>}
    </div>
  );
}

/** "you were just in a room": offered after a reload or a crash */
export function RejoinBar({ onLobby }: { onLobby: () => void }) {
  const [canRejoin, setCanRejoin] = useState(() => !!savedSession());
  if (!canRejoin) return null;
  return (
    <Banner tone="info" title={t('mp.rejoin')}>
      <button className="btn-ghost !px-4 !py-2 !text-sm" onClick={() => setCanRejoin(false)}>
        {t('mp.cancel')}
      </button>
      <button
        className="btn-primary !px-4 !py-2 !text-sm"
        onClick={() => {
          if (net.resumeSaved()) onLobby();
          else setCanRejoin(false);
        }}
      >
        {t('mp.rejoinBtn')}
      </button>
    </Banner>
  );
}

/** this page has its own storage (a LAN host's page): the cars bought on the website are not here yet */
export const garageElsewhere = () => {
  const m = lanMode();
  return m === 'served' || m === 'dev';
};

/** the website sends the garage back to this page (needs internet for a moment) */
export function fetchGarageFromSite() {
  window.location.assign(`${SITE_URL}#rmr-export=${encodeURIComponent(`${location.protocol}//${location.host}/`)}`);
}

/**
 * LAN page: brings the cars bought on the website into this page's garage, so they can be picked in
 * the lobby. Also confirms an import that just happened.
 */
export function GarageImport({ save, compact = false }: { save: SaveData; compact?: boolean }) {
  const [done] = useState(garageImport);
  if (!garageElsewhere()) return null;
  const button = (
    <button onClick={fetchGarageFromSite} className="btn-ghost w-full !py-2 !text-xs sm:!text-sm">
      <Icon id="garage" className="h-4 w-4" /> {t('garage.import')}
    </button>
  );
  if (compact) return button;
  return (
    <section className="panel space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2 font-display text-base">
        {t('garage.mine', { n: save.owned.length })}
        {done && <span className="rounded-md bg-emerald-400/90 px-2 py-0.5 text-xs text-black">{t('garage.imported', { n: done.added })}</span>}
      </div>
      <p className="text-xs text-white/55">{t('garage.importHint')}</p>
      {button}
    </section>
  );
}

/** what other players see of us: name, car, paint, driver and the looks of the profile */
export function profileFromSave(save: SaveData): Profile {
  return {
    name: playerName(save),
    carId: save.selectedCar,
    paint: save.paints[save.selectedCar] ?? null,
    look: save.driver,
    uid: save.uid,
    avatar: save.avatar,
    level: levelOf(save.xp),
    perks: save.perks,
    nameStyle: save.nameStyle || undefined,
    cardStyle: save.cardStyle || undefined,
    glow: save.glow || undefined,
    photo: save.photo || undefined,
    stats: { races: save.races, wins: save.wins, hits: save.hits, km: Math.round(save.distance / 1000), story: save.storyDone },
  };
}

export function errorText(code: NetFatal, detail?: string) {
  // "room full" names the occupancy when the server sends it (e.g. "20/20")
  if (code === 'roomFull' && detail) return t('err.roomFullN', { detail });
  // hosts from before 2.0 do not say which version they run
  if (code === 'versionUpdateHost' && !detail) return t('err.versionUpdateHostOld', { mine: GAME_VERSION });
  return t(`err.${code}` as TKey, { detail: detail || '?', mine: GAME_VERSION });
}

/** why a room of the LAN list cannot be joined from this game */
export function incompatText(room: { version: string; proto?: number; content?: string }) {
  const c = compatWith(buildInfo(PROTOCOL_VERSION), { ver: room.version, proto: room.proto, content: room.content || undefined });
  return c === 'updateSelf' ? t('mp.incompatNewer') : c === 'updateOther' ? t('mp.incompatOlder') : t('mp.incompatOther');
}

export function PingBadge({ ms }: { ms: number }) {
  if (ms < 0) return <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white/50">— ms</span>;
  const tone = ms < 60 ? 'bg-emerald-400/20 text-emerald-300 ring-emerald-400/40' : ms <= NET.MAX_START_PING ? 'bg-amber-400/20 text-amber-200 ring-amber-300/40' : 'bg-rose-500/25 text-rose-200 ring-rose-400/50';
  const bars = ms < 60 ? 3 : ms <= NET.MAX_START_PING ? 2 : 1;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ring-1 ${tone}`}>
      <span className="flex items-end gap-[2px]" aria-hidden>
        {[1, 2, 3].map((b) => (
          <span key={b} className={`w-[3px] rounded-sm ${b <= bars ? 'bg-current' : 'bg-white/20'}`} style={{ height: 3 + b * 3 }} />
        ))}
      </span>
      {t('lobby.ping', { ms })}
    </span>
  );
}

/** short-lived toasts for lobby / room notices */
export function NoticeToasts({ notices }: { notices: Notice[] }) {
  const [visible, setVisible] = useState<Notice[]>([]);
  // every toast has its own timer: a newer notice must not cancel the older one's
  const timers = useRef(new Map<number, number>());
  useEffect(() => {
    const last = notices[notices.length - 1];
    if (!last || timers.current.has(last.id)) return;
    setVisible((v) => [...v.slice(-2), last]);
    timers.current.set(
      last.id,
      window.setTimeout(() => setVisible((v) => v.filter((x) => x.id !== last.id)), 3500),
    );
  }, [notices]);
  useEffect(() => {
    const all = timers.current;
    return () => {
      all.forEach((id) => clearTimeout(id));
      all.clear();
    };
  }, []);
  if (!visible.length) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex flex-col items-center gap-2 px-4">
      {visible.map((n) => (
        <div key={n.id} className="animate-pop rounded-2xl bg-black/70 px-4 py-2 text-sm font-bold ring-1 ring-white/20 backdrop-blur">
          {t(`notice.${n.key}` as TKey, { name: n.name ?? '' })}
        </div>
      ))}
    </div>
  );
}

export function ErrorModal({ code, detail, onClose }: { code: NetFatal; detail?: string; onClose: () => void }) {
  return (
    <Modal onClose={onClose} label={t('err.title')} className="max-w-sm space-y-4 p-6 text-center">
      <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-rose-500/15 text-rose-300 ring-1 ring-rose-400/40">
        <Icon id="warn" className="h-8 w-8" />
      </span>
      <h2 className="font-display text-2xl uppercase">{t('err.title')}</h2>
      <p className="text-white/80">{errorText(code, detail)}</p>
      {code === 'versionUpdateSelf' && <UpdateLink />}
      <button onClick={onClose} className="btn-primary w-full">
        {t('common.close')}
      </button>
    </Modal>
  );
}

/** "this game is too old": the newest desktop release, when one is published */
function UpdateLink() {
  const rel = useDesktopRelease();
  if (rel.state !== 'ready') return null;
  return (
    <button onClick={() => openLink(rel.release.url)} className="btn-ghost w-full !py-2 text-sm">
      {t('mp.webDownload', { v: rel.release.version })}
    </button>
  );
}
