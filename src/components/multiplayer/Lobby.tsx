import { useEffect, useRef, useState } from 'react';
import { ScreenShell } from '../ui';
import { CarPicture } from '../CarPicture';
import { Avatar, ErrorModal, GarageImport, NoticeToasts, PingBadge, RoomSettingsForm, errorText, matchLabel, profileFromSave } from './common';
import { CARS, getCar, paintedCar } from '../../data/cars';
import { NET } from '../../net/config';
import { serviceHost, shareAddress, useRooms } from '../../net/lanService';
import { LanAddress } from './LanAddress';
import { inviteLink } from '../../net/online';
import { net, useNet } from '../../net/session';
import { t, useLang } from '../../i18n';
import type { PlayerInfo, RoomSettings, RoomState } from '../../net/protocol';
import type { CarDef } from '../../game/types';
import type { SaveData } from '../../store/save';

interface Props {
  save: SaveData;
  update: (fn: (s: SaveData) => SaveData) => void;
  /** left / kicked / room closed: back to the multiplayer menu */
  onExit: () => void;
}

/** empty places drawn in the player list; more are summed up in one line */
const SHOWN_FREE_SLOTS = 3;

export default function Lobby({ save, update, onExit }: Props) {
  useLang();
  const view = useNet();
  const room = view.room;
  const me = room?.players.find((p) => p.id === view.you);
  const isHost = !!room && room.hostId === view.you;
  const [confirmClose, setConfirmClose] = useState(false);

  // my car / name / driver go to the room whenever they change here or in the garage
  const lastSent = useRef('');
  useEffect(() => {
    if (view.phase !== 'lobby' || !me) return;
    const p = profileFromSave(save);
    const key = JSON.stringify(p);
    const mine = JSON.stringify({ name: me.name, carId: me.carId, paint: me.paint, look: me.look });
    if (key !== lastSent.current && key !== mine) {
      lastSent.current = key;
      net.setProfile(p);
    }
  }, [save, view.phase, me]);

  if (view.phase === 'ended' && view.fatal) {
    return (
      <ScreenShell>
        <ErrorModal
          code={view.fatal.code}
          detail={view.fatal.detail}
          onClose={() => {
            net.dismiss();
            onExit();
          }}
        />
      </ScreenShell>
    );
  }

  if (!room || !me || view.phase === 'connecting') {
    return (
      <ScreenShell>
        <div className="grid min-h-[100dvh] place-items-center p-6 text-center">
          <div className="space-y-4">
            <div className="mx-auto h-14 w-14 animate-spin rounded-full border-4 border-white/15 border-t-pink-400" />
            <div className="font-display text-2xl">{t('mp.connecting')}</div>
            <button
              className="btn-ghost"
              onClick={() => {
                net.leave();
                onExit();
              }}
            >
              {t('mp.cancel')}
            </button>
          </div>
        </div>
      </ScreenShell>
    );
  }

  const leave = () => {
    net.leave();
    onExit();
  };
  const free = Math.max(0, room.settings.maxPlayers - room.players.length);
  const full = free === 0;
  /** free places drawn as cards (the last one sums up the rest) */
  const freeShown = Math.min(free, SHOWN_FREE_SLOTS);

  return (
    <ScreenShell>
      <div className="sticky top-0 z-20 flex items-center justify-between gap-3 bg-[#0b0820]/75 px-3 py-2 backdrop-blur-md sm:px-8 sm:py-3 [padding-top:max(0.5rem,env(safe-area-inset-top))]">
        <button onClick={leave} className="btn-ghost shrink-0 !px-3 !py-1.5 text-sm sm:!px-4 sm:!py-2">
          ←<span className="hidden sm:inline"> {t('lobby.leave')}</span>
        </button>
        <div className="min-w-0 text-center">
          <h1 className="truncate font-display text-lg uppercase tracking-wider sm:text-3xl">{room.kind === 'quick' ? t('on.quick') : room.settings.name}</h1>
          <div className="truncate text-[11px] text-white/55 sm:text-sm">{matchLabel(room.settings)}</div>
        </div>
        <ConnChip conn={view.conn} rtt={view.rtt} />
      </div>

      <div className="mx-auto grid max-w-7xl gap-5 px-4 pb-36 pt-2 sm:px-8 lg:grid-cols-[1.15fr_1fr]">
        <section className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto font-display text-lg uppercase tracking-wider text-white/80">
              {t('lobby.title')} · <span className="text-amber-300">{t('lobby.count', { n: room.players.length, max: room.settings.maxPlayers })}</span>
            </h2>
            {full && <span className="rounded-full bg-rose-500/25 px-3 py-1 text-xs font-black uppercase tracking-wide text-rose-100 ring-1 ring-rose-400/40">{t('lobby.full')}</span>}
            {room.code && !room.kind && (
              <span className="rounded-2xl bg-white/10 px-3 py-1 font-display text-sm ring-1 ring-white/20">
                🔒 {t('lobby.code')}: <span className="tracking-[0.3em] text-amber-300">{room.code}</span>
              </span>
            )}
          </div>
          {/* every player's car, in the order they line up at the start; big rooms get smaller cards */}
          <div className={`grid gap-2.5 sm:gap-3 ${room.players.length + freeShown > 9 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3'}`}>
            {room.players.map((p, i) => (
              <PlayerCard key={p.id} player={p} n={i + 1} me={p.id === view.you} canKick={isHost && p.id !== view.you} />
            ))}
            {/* a few free places are drawn; the rest is one card (a 20-player room would show 18 empty ones) */}
            {Array.from({ length: freeShown - (free > SHOWN_FREE_SLOTS ? 1 : 0) }, (_, i) => (
              <FreeCard key={`free${i}`} text={t('lobby.freeSlot')} />
            ))}
            {free > SHOWN_FREE_SLOTS && <FreeCard text={t('lobby.moreFree', { n: free - (SHOWN_FREE_SLOTS - 1) })} />}
          </div>
          {room.kind === 'private' && room.code ? <InviteCode code={room.code} /> : room.kind === 'quick' ? <QuickHint /> : <InviteHint />}
        </section>

        <div className="space-y-5">
          <section className="panel space-y-3 p-4 sm:p-5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-lg uppercase tracking-wider text-white/80">{t('lobby.yourCar')}</h2>
              <span className="text-xs text-white/50">{t('garage.mine', { n: save.owned.length })}</span>
            </div>
            {/* every car the player owns, in a grid that wraps (nothing hidden behind a scroll) */}
            <div className="grid max-h-[46vh] grid-cols-2 gap-2 overflow-y-auto pr-1 scrollbar-thin sm:grid-cols-3">
              {CARS.filter((c) => save.owned.includes(c.id)).map((c) => {
                const car = paintedCar(c, save.paints[c.id]);
                const active = save.selectedCar === c.id;
                return (
                  <button
                    key={c.id}
                    onClick={() => update((s) => ({ ...s, selectedCar: c.id }))}
                    title={car.name}
                    className={`min-w-0 overflow-hidden rounded-2xl text-left ring-2 transition ${active ? 'bg-white/20 ring-pink-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'}`}
                  >
                    <CarPicture car={car} className="aspect-[16/9]" />
                    <span className="block truncate px-2 py-1.5 font-display text-xs">{car.name}</span>
                  </button>
                );
              })}
            </div>
            {!room.kind && me.status !== 'reconnecting' && <GarageImport save={save} compact />}
          </section>

          <section className="panel space-y-3 p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg uppercase tracking-wider text-white/80">{t('lobby.settings')}</h2>
              {!isHost && <span className="text-xs text-white/50">{room.kind === 'quick' ? t('on.autoSettings') : t('lobby.onlyHost')}</span>}
            </div>
            <HostSettings key={room.id} room={room} isHost={isHost} />
          </section>
        </div>
      </div>

      <BottomBar room={room} isHost={isHost} ready={me.ready} onClose={() => setConfirmClose(true)} />

      {view.warn && <WarnToast code={view.warn.code} detail={view.warn.detail} id={view.warn.id} />}
      <NoticeToasts notices={view.notices} />

      {confirmClose && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setConfirmClose(false)}>
          <div className="panel w-full max-w-sm animate-pop space-y-4 p-6 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="text-4xl">🚪</div>
            <p className="font-display text-xl">{t('lobby.closeConfirm')}</p>
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-ghost" onClick={() => setConfirmClose(false)}>
                {t('mp.cancel')}
              </button>
              <button
                className="btn-primary"
                onClick={() => {
                  net.closeRoom();
                  onExit();
                }}
              >
                {t('lobby.close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </ScreenShell>
  );
}

/** a showroom behind a car: a light from above, the wall, the floor and the car's colour on it */
const showroom = (car: CarDef) =>
  [
    `radial-gradient(ellipse 56% 16% at 50% 80%, ${car.color}75, transparent 70%)`,
    'radial-gradient(ellipse 75% 55% at 50% -8%, rgba(255,255,255,.17), transparent 62%)',
    'linear-gradient(180deg, #1d1638 0%, #130e29 60%, #0b0919 60.4%, #06050d 100%)',
  ].join(', ');

/** a player in the room: the car first, then who drives it and whether they are ready */
function PlayerCard({ player: p, n, me, canKick }: { player: PlayerInfo; n: number; me: boolean; canKick: boolean }) {
  const car = paintedCar(getCar(p.carId), p.paint ?? undefined);
  const online = p.status === 'online';
  const state = !online
    ? { text: t('lobby.reconnecting'), tone: 'animate-pulse bg-amber-400/25 text-amber-100' }
    : p.host
      ? { text: `👑 ${t('lobby.hostBadge')}`, tone: 'bg-amber-400/15 text-amber-200' }
      : p.ready
        ? { text: `✓ ${t('lobby.ready')}`, tone: 'bg-emerald-400 text-black' }
        : { text: t('lobby.notReady'), tone: 'bg-white/[0.06] text-white/55' };
  return (
    <div
      style={{ animationDelay: `${Math.min(n - 1, 8) * 50}ms` }}
      className={`relative flex min-w-0 animate-slideUp flex-col overflow-hidden rounded-2xl transition ${
        me ? 'bg-white/[0.11] ring-2 ring-pink-400/70' : 'bg-white/[0.05] ring-1 ring-white/10'
      } ${online ? '' : 'opacity-60'}`}
    >
      <CarPicture car={car} fit="contain" backdrop={showroom(car)} className="aspect-[16/10]" imgClassName="drop-shadow-[0_10px_10px_rgba(0,0,0,.65)]">
        <span className="absolute left-1.5 top-1.5 flex items-center gap-1">
          <span className="rounded-md bg-black/60 px-1.5 py-0.5 font-display text-[11px] tabular-nums text-white/85 ring-1 ring-white/10">#{n}</span>
          {me && <span className="rounded-md bg-pink-500/80 px-1.5 py-0.5 text-[10px] font-black uppercase">{t('lobby.you')}</span>}
        </span>
        <span className="absolute right-1.5 top-1.5">
          <PingBadge ms={p.ping} />
        </span>
        {canKick && (
          <button
            onClick={() => net.kick(p.id)}
            title={t('lobby.kick')}
            aria-label={`${t('lobby.kick')}: ${p.name}`}
            className="absolute bottom-1.5 right-1.5 grid h-7 w-7 place-items-center rounded-lg bg-black/55 text-xs font-black text-rose-200 ring-1 ring-rose-400/40 transition hover:bg-rose-500/40"
          >
            ✕
          </button>
        )}
      </CarPicture>
      <div className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-2">
        <Avatar profile={p} size={30} />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="flex items-center gap-1">
            <span className="truncate font-display text-sm">{p.name}</span>
            <span className="shrink-0 rounded-full bg-amber-400/20 px-1.5 text-[10px] font-black tabular-nums text-amber-200 ring-1 ring-amber-300/30" title={t('profile.level', { n: p.level })}>
              ★{p.level}
            </span>
          </div>
          <div className="truncate text-[11px] text-white/55">{car.name}</div>
        </div>
      </div>
      <div className={`px-2 py-1 text-center text-[11px] font-black uppercase tracking-wider ${state.tone}`}>{state.text}</div>
    </div>
  );
}

/** an empty place in the room, as tall as a player's card */
function FreeCard({ text }: { text: string }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border-2 border-dashed border-white/10 text-center text-xs text-white/30">
      <div className="grid aspect-[16/10] place-items-center">
        <span className="grid h-10 w-10 place-items-center rounded-2xl bg-white/5 text-xl">＋</span>
      </div>
      <div className="flex min-h-[4.25rem] flex-1 items-center justify-center px-2 pb-2">{text}</div>
    </div>
  );
}

/** host: edits are sent to the room (debounced); others: read-only */
function HostSettings({ room, isHost }: { room: RoomState; isHost: boolean }) {
  const [draft, setDraft] = useState<RoomSettings>(room.settings);
  const timer = useRef(0);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(room.settings);
  }, [room.settings]);
  const change = (s: RoomSettings) => {
    setDraft(s);
    editing.current = true;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      editing.current = false;
      net.setSettings(s);
    }, 350);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return <RoomSettingsForm compact online={!!room.kind} value={isHost ? draft : room.settings} onChange={change} disabled={!isHost} minPlayers={Math.max(NET.MIN_PLAYERS, room.players.length)} />;
}

/** why the host cannot start yet (the host server checks the same rules) */
/** "Ann, Bob, Cid, Dan +15": a full room's list would fill the bar */
function names(list: { name: string }[], shown = 4) {
  const head = list.slice(0, shown).map((p) => p.name).join(', ');
  return list.length > shown ? `${head} +${list.length - shown}` : head;
}

function startBlocker(room: RoomState): string | null {
  if (room.players.length < NET.MIN_PLAYERS) return t('lobby.needPlayers', { n: NET.MIN_PLAYERS });
  const offline = room.players.filter((p) => p.status !== 'online');
  if (offline.length) return t('lobby.needReady', { names: names(offline) });
  const waiting = room.players.filter((p) => !p.ready);
  if (waiting.length) return t('lobby.needReady', { names: names(waiting) });
  // online rooms do not refuse slow connections (the delay adapts); LAN hosts do
  if (room.kind) return null;
  // a player who just joined has no ping yet: that is not an unstable connection
  const unmeasured = room.players.filter((p) => p.ping < 0);
  if (unmeasured.length) return t('lobby.checkingPing', { names: names(unmeasured) });
  const laggy = room.players.filter((p) => p.ping > NET.MAX_START_PING);
  if (laggy.length) return t('lobby.badPing', { names: names(laggy) });
  return null;
}

function BottomBar({ room, isHost, ready, onClose }: { room: RoomState; isHost: boolean; ready: boolean; onClose: () => void }) {
  const blocker = isHost ? startBlocker(room) : null;
  const starting = room.status !== 'lobby';
  const quick = room.kind === 'quick';
  return (
    <div className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#0b0820]/85 px-4 py-3 backdrop-blur-md sm:px-8 [padding-bottom:max(0.75rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-end gap-3">
        <div className="mr-auto min-w-0 flex-1 text-sm text-white/65">
          {starting ? (
            <span className="animate-pulse font-bold text-amber-200">{t('lobby.starting')}</span>
          ) : quick ? (
            <StartCountdown startAt={room.startAt} min={room.min ?? NET.MIN_PLAYERS} />
          ) : isHost ? (
            blocker ? <span>⏳ {blocker}</span> : <span className="font-bold text-emerald-300">✓ {t('lobby.allReady')}</span>
          ) : (
            <span>{t('lobby.waitHost')}</span>
          )}
        </div>
        {isHost ? (
          <>
            <button onClick={onClose} className="btn-ghost !py-2 text-sm">
              {t('lobby.close')}
            </button>
            <button onClick={() => net.start()} disabled={!!blocker || starting} className="btn-primary text-base sm:!px-8 sm:text-xl">
              {t('lobby.start')}
            </button>
          </>
        ) : (
          <button
            onClick={() => net.setReady(!ready)}
            disabled={starting}
            className={ready ? 'btn-ghost text-base sm:text-lg' : 'btn-primary text-base sm:!px-8 sm:text-xl'}
          >
            {ready ? t('lobby.unready') : t('lobby.readyBtn')}
          </button>
        )}
      </div>
    </div>
  );
}

/** quick play: the server starts the race by itself */
function StartCountdown({ startAt, min }: { startAt?: number; min: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(timer);
  }, []);
  if (!startAt) return <span>⏳ {t('on.waitPlayers', { n: min })}</span>;
  const sec = Math.max(0, Math.ceil((startAt - net.serverNow()) / 1000));
  return (
    <span className="font-display text-lg text-amber-200">
      🚦 {t('on.startsIn')} <b className="tabular-nums text-white">{sec}</b>
    </span>
  );
}

function QuickHint() {
  return <div className="rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-white/60 ring-1 ring-white/10">🌍 {t('on.quickLobby')}</div>;
}

/** private online room: the code and a link for friends anywhere */
function InviteCode({ code }: { code: string }) {
  const [copied, setCopied] = useState<'code' | 'link' | 'failed' | null>(null);
  const copy = async (what: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(what === 'code' ? code : inviteLink(code));
      setCopied(what);
    } catch {
      setCopied('failed');
    }
    window.setTimeout(() => setCopied(null), 2000);
  };
  return (
    <div className="space-y-3 rounded-2xl bg-white/[0.04] px-4 py-4 ring-1 ring-white/10">
      <div className="text-sm text-white/60">🔑 {t('on.inviteHint')}</div>
      <div className="flex flex-wrap items-center gap-3">
        <code className="select-text rounded-2xl bg-black/30 px-4 py-2 font-display text-2xl tracking-[0.3em] text-amber-300 ring-1 ring-white/15 sm:text-3xl">{code}</code>
        <button onClick={() => void copy('code')} className="btn-ghost !py-2 text-sm">
          📋 {copied === 'code' ? t('mp.copied') : t('mp.copy')}
        </button>
        <button onClick={() => void copy('link')} className="btn-ghost !py-2 text-sm">
          🔗 {copied === 'link' ? t('mp.copied') : t('on.copyLink')}
        </button>
      </div>
      {copied === 'failed' && <p className="text-sm text-amber-200">{t('on.copyFailed')}</p>}
    </div>
  );
}

function ConnChip({ conn, rtt }: { conn: string; rtt: number }) {
  if (conn === 'reconnecting') {
    return <span className="animate-pulse rounded-full bg-amber-400/25 px-3 py-1 text-xs font-bold text-amber-100 ring-1 ring-amber-300/40">{t('on.connLost')}</span>;
  }
  return <PingBadge ms={rtt} />;
}

function InviteHint() {
  const w = useRooms();
  // the room may live on another computer than the one this page came from
  const host = net.host;
  const address = !host || host === serviceHost() ? shareAddress(w.self) : host;
  return (
    <div className="space-y-3 rounded-2xl bg-white/[0.04] px-4 py-3 text-sm text-white/60 ring-1 ring-white/10">
      <div>📶 {t('lobby.invite')}</div>
      {address && <LanAddress address={address} />}
    </div>
  );
}

function WarnToast({ code, detail, id }: { code: string; detail?: string; id: number }) {
  const [show, setShow] = useState(true);
  useEffect(() => {
    setShow(true);
    const timer = setTimeout(() => {
      setShow(false);
      net.dismissWarn();
    }, 4000);
    return () => clearTimeout(timer);
  }, [id]);
  if (!show) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4">
      <div className="animate-pop rounded-2xl bg-rose-600/90 px-4 py-2 text-sm font-bold ring-1 ring-white/30">
        {errorText(code as never, detail)}
      </div>
    </div>
  );
}

