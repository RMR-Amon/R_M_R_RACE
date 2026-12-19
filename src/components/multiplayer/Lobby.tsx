/**
 * The room before a race. On the left everybody who is in it, each card in the light its player chose; on
 * the right what will be driven, the own car and the way to invite others. At the bottom: ready, or start.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import Icon, { type IconId } from '../Icon';
import { Modal, Page, ScreenShell, TopBar, TrackThumb } from '../ui';
import { CarPicture } from '../CarPicture';
import { PlacePhoto } from '../MapCard';
import { PlayerCard, PlayerWindow } from '../PlayerCard';
import { myPhotoSrc, photoSrc } from '../profilePhotos';
import { ErrorModal, GarageImport, NoticeToasts, PingBadge, errorText, profileFromSave } from './common';
import { MODE_ICON } from '../match';
import { RoomForm, Seats, matchMap, matchPlace } from './rooms';
import { CARS, getCar, paintedCar } from '../../data/cars';
import { getMap } from '../../data/maps';
import { seasonName } from '../../data/seasons';
import { stockUp } from '../../game/cars/works';
import { NET } from '../../net/config';
import { serviceHost, shareAddress, useRooms } from '../../net/lanService';
import { LanAddress, copyText } from './LanAddress';
import { inviteLink } from '../../net/online';
import { net, useNet } from '../../net/session';
import { t, useLang } from '../../i18n';
import type { PlayerInfo, RoomState } from '../../net/protocol';
import type { SaveData } from '../../store/save';

interface Props {
  save: SaveData;
  update: (fn: (s: SaveData) => SaveData) => void;
  /** left / kicked / room closed: back to the multiplayer menu */
  onExit: () => void;
  /** the own profile; the place in the room stays */
  onProfile: () => void;
}

/** empty places drawn in the player list; more are summed up in one card */
const SHOWN_FREE_SLOTS = 3;

export default function Lobby({ save, update, onExit, onProfile }: Props) {
  useLang();
  const view = useNet();
  const room = view.room;
  const me = room?.players.find((p) => p.id === view.you);
  const isHost = !!room && room.hostId === view.you;
  const [dialog, setDialog] = useState<'close' | 'settings' | 'car' | null>(null);
  /** the player whose window is open, and the card it stands beside */
  const [open, setOpen] = useState<{ id: number; card: HTMLElement } | null>(null);

  // my car / name / driver go to the room whenever they change here, in the garage or in the profile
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

  // everybody's car is got ready in the background: the race finds them finished
  const cars = JSON.stringify(room?.players.map((p) => [p.carId, p.paint]) ?? []);
  useEffect(() => {
    const list = JSON.parse(cars) as [string, PlayerInfo['paint']][];
    stockUp(
      list.map(([id, paint]) => paintedCar(getCar(id), paint ?? undefined)),
      save.quality,
    );
  }, [cars, save.quality]);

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

  const leave = () => {
    net.leave();
    onExit();
  };

  if (!room || !me || view.phase === 'connecting') {
    return (
      <ScreenShell>
        <div className="grid min-h-full place-items-center p-6 text-center">
          <div className="space-y-4">
            <div className="mx-auto h-14 w-14 animate-spin rounded-full border-4 border-white/15 border-t-brand-400" />
            <div className="font-display text-2xl">{t('mp.connecting')}</div>
            <button className="btn-ghost" onClick={leave}>
              {t('mp.cancel')}
            </button>
          </div>
        </div>
      </ScreenShell>
    );
  }

  const { settings, players } = room;
  const free = Math.max(0, settings.maxPlayers - players.length);
  /** free places drawn as cards (the last one sums up the rest) */
  const freeShown = Math.min(free, SHOWN_FREE_SLOTS);
  const photoOf = (p: PlayerInfo) => (p.id === view.you ? myPhotoSrc(save.photo) : photoSrc(p.photo, view.photos[p.id]));
  const canKick = (p: PlayerInfo) => isHost && p.id !== view.you;
  const shown = open && players.find((p) => p.id === open.id);

  return (
    <ScreenShell
      bar={
        <TopBar
          title={room.kind === 'quick' ? t('on.quick') : settings.name}
          sub={room.kind ? t('on.title') : t('on.lanLink')}
          onBack={leave}
          backLabel={t('lobby.leave')}
          right={<ConnChip conn={view.conn} rtt={view.rtt} />}
        />
      }
      foot={<BottomBar room={room} isHost={isHost} ready={me.ready} onClose={() => setDialog('close')} />}
    >
      <Page className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.9fr)_minmax(21rem,1fr)] lg:gap-7">
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h2 className="font-display text-lg uppercase tracking-wide sm:text-xl">{t('lobby.title')}</h2>
            <Seats n={players.length} max={settings.maxPlayers} />
            {free === 0 && <span className="rounded-md bg-brand-600 px-2 py-0.5 text-[11px] font-black uppercase tracking-wide">{t('lobby.full')}</span>}
            <span className="ml-auto text-sm font-bold text-white/55">{t('lobby.readyCount', { n: players.filter((p) => p.ready || p.host).length, max: players.length })}</span>
          </div>
          {/* every player's car, in the order they line up at the start; big rooms get smaller cards */}
          <div className={`grid grid-cols-2 gap-3 sm:gap-4 ${players.length + freeShown > 9 ? 'sm:grid-cols-4' : 'sm:grid-cols-3'}`}>
            {players.map((p, i) => (
              <PlayerCard
                key={p.id}
                player={p}
                src={photoOf(p)}
                dim={p.status !== 'online'}
                onOpen={(card) => setOpen((o) => (o?.id === p.id ? null : { id: p.id, card }))}
                corner={<CardCorner player={p} n={i + 1} me={p.id === view.you} canKick={canKick(p)} />}
                foot={<ReadyLine player={p} />}
              />
            ))}
            {/* a few free places are drawn; the rest is one card (a 20-player room would show 18 empty ones) */}
            {Array.from({ length: freeShown - (free > SHOWN_FREE_SLOTS ? 1 : 0) }, (_, i) => (
              <FreeCard key={`free${i}`} text={t('lobby.freeSlot')} />
            ))}
            {free > SHOWN_FREE_SLOTS && <FreeCard text={t('lobby.moreFree', { n: free - (SHOWN_FREE_SLOTS - 1) })} />}
          </div>
        </section>

        <aside className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <MatchPanel room={room} onChange={isHost ? () => setDialog('settings') : undefined} />
          <MyCar save={save} onChange={() => setDialog('car')} onProfile={onProfile} garage={!room.kind && me.status !== 'reconnecting' && save.owned.length < CARS.length} />
          <Invite room={room} />
        </aside>
      </Page>

      {open && shown && (
        <PlayerWindow
          player={shown}
          src={photoOf(shown)}
          anchor={open.card}
          onClose={() => setOpen(null)}
          extra={
            <div className="flex items-center justify-between gap-2">
              <PingBadge ms={shown.ping} />
              {canKick(shown) && (
                <button onClick={() => net.kick(shown.id)} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-black text-rose-100 ring-1 ring-rose-400/40 transition hover:bg-rose-500/40">
                  <Icon id="close" className="h-3.5 w-3.5" bold /> {t('lobby.kick')}
                </button>
              )}
            </div>
          }
        />
      )}

      {view.warn && <WarnToast code={view.warn.code} detail={view.warn.detail} id={view.warn.id} />}
      <NoticeToasts notices={view.notices} />

      {dialog === 'settings' && isHost && (
        <RoomForm
          title={t('lobby.settings')}
          action={t('common.save')}
          value={settings}
          fallbackName={settings.name}
          minPlayers={Math.max(NET.MIN_PLAYERS, players.length)}
          access={!room.kind ? 'lan' : room.lists ? 'online' : 'none'}
          disabled={room.status !== 'lobby'}
          onClose={() => setDialog(null)}
          onSave={(s) => {
            net.setSettings(s);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'car' && <CarPicker save={save} update={update} onClose={() => setDialog(null)} />}
      {dialog === 'close' && (
        <Modal onClose={() => setDialog(null)} label={t('lobby.closeConfirm')} className="max-w-sm space-y-5 p-6 text-center">
          <p className="font-display text-xl">{t('lobby.closeConfirm')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-ghost" onClick={() => setDialog(null)}>
              {t('mp.cancel')}
            </button>
            <button
              className="btn-primary !px-3 !text-sm"
              onClick={() => {
                net.closeRoom();
                onExit();
              }}
            >
              {t('lobby.close')}
            </button>
          </div>
        </Modal>
      )}
    </ScreenShell>
  );
}

// ------------------------------------------------------------------------------------------ players

/** over the car on a player's card: the place in the list, the ping and (host) the way out */
function CardCorner({ player: p, n, me, canKick }: { player: PlayerInfo; n: number; me: boolean; canKick: boolean }) {
  return (
    <>
      <span className="absolute left-1.5 top-1.5 flex items-center gap-1">
        <span className="rounded-md bg-black/60 px-1.5 py-0.5 font-display text-[11px] tabular-nums text-white/85 ring-1 ring-white/10">{n}</span>
        {me && <span className="rounded-md bg-brand-600 px-1.5 py-0.5 text-[10px] font-black uppercase">{t('lobby.you')}</span>}
      </span>
      <span className="absolute right-1.5 top-1.5">
        <PingBadge ms={p.ping} />
      </span>
      {canKick && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            net.kick(p.id);
          }}
          title={t('lobby.kick')}
          aria-label={`${t('lobby.kick')}: ${p.name}`}
          className="absolute bottom-1.5 right-1.5 grid h-7 w-7 place-items-center rounded-lg bg-black/55 text-rose-200 ring-1 ring-rose-400/40 transition hover:bg-rose-500/50"
        >
          <Icon id="close" className="h-3.5 w-3.5" bold />
        </button>
      )}
    </>
  );
}

/** the line under a card: host, ready or not, connection lost */
function ReadyLine({ player: p }: { player: PlayerInfo }) {
  const [text, tone, icon]: [string, string, IconId | null] =
    p.status !== 'online'
      ? [t('lobby.reconnecting'), 'animate-pulse bg-amber-400/25 text-amber-100', null]
      : p.host
        ? [t('lobby.hostBadge'), 'bg-amber-400/20 text-amber-200', 'crown']
        : p.ready
          ? [t('lobby.ready'), 'bg-emerald-500 text-black', 'check']
          : [t('lobby.notReady'), 'bg-white/[0.08] text-white/60', null];
  return (
    <div className={`flex h-7 shrink-0 items-center justify-center gap-1.5 px-2 text-[11px] font-black uppercase leading-none tracking-wider ${tone}`}>
      {icon && <Icon id={icon} className="h-3.5 w-3.5" bold />}
      {text}
    </div>
  );
}

/** an empty place in the room, as tall as a player's card */
function FreeCard({ text }: { text: string }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-dashed border-white/15 bg-white/[0.02] text-center text-xs text-white/35">
      <div className="grid aspect-[16/10] place-items-center">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-white/[0.05]">
          <Icon id="plus" className="h-6 w-6" />
        </span>
      </div>
      <div className="flex min-h-[4.9rem] flex-1 items-start justify-center px-2">{text}</div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ the match

/** what will be driven: the place, the mode and the rules; the host changes it in a window */
function MatchPanel({ room, onChange }: { room: RoomState; onChange?: () => void }) {
  const s = room.settings;
  const battle = s.mode === 'battle';
  const facts: [IconId, string, ReactNode][] = [
    [s.season, t('setup.season'), seasonName(s.season)],
    battle ? ['clock', t('setup.duration'), t('setup.min', { n: s.minutes })] : ['refresh', t('setup.laps'), s.laps],
    ['star', t('setup.items'), s.items ? t('common.on') : t('common.off')],
    ['users', t('mp.maxPlayers'), s.maxPlayers],
  ];
  return (
    <section className="panel overflow-hidden" data-match>
      <div className="relative h-44 sm:h-48">
        <PlacePhoto id={matchPlace(s)} />
        <span className="absolute inset-0 bg-gradient-to-t from-ink-2 via-ink/25 to-ink/30" aria-hidden />
        {!battle && (
          <span className="absolute right-3 top-3 grid h-20 w-24 place-items-center rounded-xl bg-black/50 p-1.5 ring-1 ring-white/20 backdrop-blur-[2px]">
            <TrackThumb map={getMap(s.mapId)} className="h-full w-full" />
          </span>
        )}
        <div className="absolute inset-x-4 bottom-3">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-brand-600 px-2 py-1 text-xs font-black uppercase tracking-wide">
            <Icon id={MODE_ICON[s.mode]} className="h-4 w-4" /> {t(`mode.${s.mode}`)}
          </span>
          <div className="mt-1.5 truncate font-display text-2xl uppercase leading-tight text-shadow">{matchMap(s)}</div>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-4">
        {facts.map(([icon, label, value]) => (
          <div key={label} className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/[0.07] text-brand-300">
              <Icon id={icon} />
            </span>
            <span className="min-w-0 leading-tight">
              <dt className="truncate text-[11px] text-white/50">{label}</dt>
              <dd className="truncate font-display text-base">{value}</dd>
            </span>
          </div>
        ))}
      </dl>
      <div className="border-t border-white/10 px-4 py-3">
        {onChange ? (
          <button onClick={onChange} disabled={room.status !== 'lobby'} data-change-match className="btn-ghost w-full !py-2 !text-sm">
            <Icon id="settings" className="h-4 w-4" /> {t('lobby.change')}
          </button>
        ) : (
          <p className="text-center text-xs text-white/50">{room.kind === 'quick' ? t('on.autoSettings') : t('lobby.onlyHost')}</p>
        )}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------ the own car

function MyCar({ save, onChange, onProfile, garage }: { save: SaveData; onChange: () => void; onProfile: () => void; garage: boolean }) {
  const car = paintedCar(getCar(save.selectedCar), save.paints[save.selectedCar]);
  return (
    <section className="panel space-y-3 p-4">
      <div className="flex items-center gap-3">
        <CarPicture
          car={car}
          fit="contain"
          className="aspect-[16/10] w-36 shrink-0 rounded-xl"
          backdrop={`radial-gradient(ellipse 60% 20% at 50% 82%, ${car.color}70, transparent 70%), linear-gradient(180deg, #2a2150, #0f0b22)`}
        />
        <div className="min-w-0">
          <h2 className="kicker !tracking-[0.14em]">{t('lobby.yourCar')}</h2>
          <div className="mt-1 font-display text-lg leading-tight">{car.name}</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={onChange} data-change-car className="btn-ghost !px-2 !py-2 !text-xs">
          <Icon id="garage" className="h-4 w-4" /> {t('lobby.changeCar')}
        </button>
        <button onClick={onProfile} className="btn-ghost !px-2 !py-2 !text-xs">
          <Icon id="user" className="h-4 w-4" /> {t('menu.profile')}
        </button>
      </div>
      {garage && <GarageImport save={save} compact />}
    </section>
  );
}

/** every car the player owns */
function CarPicker({ save, update, onClose }: { save: SaveData; update: Props['update']; onClose: () => void }) {
  return (
    <Modal onClose={onClose} label={t('lobby.changeCar')} className="max-w-4xl">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-white/10 bg-ink-2/95 px-4 py-3 backdrop-blur sm:px-6">
        <h2 className="min-w-0 flex-1 truncate font-display text-xl uppercase sm:text-2xl">{t('lobby.changeCar')}</h2>
        <span className="text-sm text-white/50">{t('garage.mine', { n: save.owned.length })}</span>
        <button onClick={onClose} aria-label={t('common.close')} className="icon-btn !h-9 !w-9">
          <Icon id="close" className="h-4 w-4" />
        </button>
      </header>
      <div className="grid grid-cols-2 gap-2.5 p-4 sm:grid-cols-3 sm:p-6 lg:grid-cols-4" data-car-picker>
        {CARS.filter((c) => save.owned.includes(c.id)).map((c) => {
          const active = save.selectedCar === c.id;
          return (
            <button
              key={c.id}
              title={c.name}
              aria-pressed={active}
              onClick={() => {
                update((s) => ({ ...s, selectedCar: c.id }));
                onClose();
              }}
              className={`min-w-0 overflow-hidden rounded-xl text-left ring-2 transition ${active ? 'bg-brand-600/30 ring-brand-400' : 'bg-white/5 ring-white/10 hover:bg-white/10 hover:ring-white/40'}`}
            >
              <CarPicture car={paintedCar(c, save.paints[c.id])} className="aspect-[16/9]" />
              <span className="flex items-center gap-1.5 px-2.5 py-2 font-display text-xs">
                <span className="truncate">{c.name}</span>
                {active && <Icon id="check" className="ml-auto h-4 w-4 text-brand-300" bold />}
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------ inviting

/** how the others find this room: Quick Play fills itself; a code and a link online; the address in a LAN */
function Invite({ room }: { room: RoomState }) {
  if (room.kind === 'quick') {
    return (
      <section className="panel flex items-start gap-3 p-4 text-sm text-white/65">
        <Icon id="globe" className="h-6 w-6 shrink-0 text-brand-300" /> {room.fill ? t('on.fillLobby', { n: room.settings.maxPlayers }) : t('on.quickLobby')}
      </section>
    );
  }
  return (
    <section className="panel space-y-3 p-4 sm:col-span-2 lg:col-span-1">
      <h2 className="font-display text-base uppercase tracking-wide">{t('lobby.inviteTitle')}</h2>
      {room.kind ? room.code && <InviteCode code={room.code} /> : <InviteLan code={room.code} />}
    </section>
  );
}

/** online room: the code and a link for friends anywhere */
function InviteCode({ code }: { code: string }) {
  const [copied, setCopied] = useState<'code' | 'link' | 'failed' | null>(null);
  const copy = async (what: 'code' | 'link') => {
    setCopied((await copyText(what === 'code' ? code : inviteLink(code))) ? what : 'failed');
    window.setTimeout(() => setCopied(null), 2000);
  };
  return (
    <>
      <p className="text-sm text-white/60">{t('on.inviteHint')}</p>
      <code className="block select-text rounded-xl bg-black/40 px-3 py-2.5 text-center font-display text-3xl tracking-[0.28em] text-amber-300 ring-1 ring-white/15">{code}</code>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => void copy('code')} className="btn-ghost !px-2 !py-2 !text-xs">
          <Icon id="copy" className="h-4 w-4" /> {copied === 'code' ? t('mp.copied') : t('mp.copy')}
        </button>
        <button onClick={() => void copy('link')} className="btn-ghost !px-2 !py-2 !text-xs">
          <Icon id="link" className="h-4 w-4" /> {copied === 'link' ? t('mp.copied') : t('on.copyLink')}
        </button>
      </div>
      {copied === 'failed' && <p className="text-sm text-amber-200">{t('on.copyFailed')}</p>}
    </>
  );
}

function InviteLan({ code }: { code?: string }) {
  const w = useRooms();
  // the room may live on another computer than the one this page came from
  const host = net.host;
  const address = !host || host === serviceHost() ? shareAddress(w.self) : host;
  return (
    <>
      {code && (
        <p className="flex items-center gap-2 rounded-xl bg-amber-400/10 px-3 py-2 text-sm font-bold ring-1 ring-amber-300/30">
          <Icon id="lock" className="h-4 w-4 text-amber-200" /> {t('lobby.code')}: <span className="font-display text-xl tracking-[0.3em] text-amber-300">{code}</span>
        </p>
      )}
      <p className="text-sm text-white/60">{t('lobby.invite')}</p>
      {address && <LanAddress address={address} />}
    </>
  );
}

// ------------------------------------------------------------------------------------------ the bar at the bottom

/** "Ann, Bob, Cid, Dan +15": a full room's list would fill the bar */
function names(list: { name: string }[], shown = 4) {
  const head = list.slice(0, shown).map((p) => p.name).join(', ');
  return list.length > shown ? `${head} +${list.length - shown}` : head;
}

/** why the host cannot start yet (the host server checks the same rules) */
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
  const [tone, text]: [string, ReactNode] = starting
    ? ['animate-pulse font-bold text-amber-200', t('lobby.starting')]
    : room.kind === 'quick'
      ? ['', <StartCountdown key="c" startAt={room.startAt} min={room.min ?? NET.MIN_PLAYERS} fill={room.fill ? [room.players.length, room.settings.maxPlayers] : undefined} />]
      : isHost
        ? blocker
          ? ['', blocker]
          : ['font-bold text-emerald-300', t('lobby.allReady')]
        : ['', t('lobby.waitHost')];
  return (
    <div className="flex items-center justify-end gap-2.5 sm:gap-3">
      <div className={`mr-auto line-clamp-2 min-w-0 flex-1 text-xs leading-snug text-white/65 sm:text-base ${tone}`}>{text}</div>
      {isHost ? (
        <>
          <button onClick={onClose} aria-label={t('lobby.close')} className="btn-ghost !px-3 !py-2.5 !text-sm sm:!px-4">
            <Icon id="close" className="h-4 w-4" /> <span className="hidden sm:inline">{t('lobby.close')}</span>
          </button>
          <button onClick={() => net.start()} disabled={!!blocker || starting} data-start className="btn-primary sm:!px-10 sm:!text-xl">
            {t('lobby.start')}
          </button>
        </>
      ) : (
        <button onClick={() => net.setReady(!ready)} disabled={starting} data-ready className={ready ? 'btn-ghost' : 'btn-primary sm:!px-10 sm:!text-xl'}>
          {ready ? t('lobby.unready') : t('lobby.readyBtn')}
        </button>
      )}
    </div>
  );
}

/** quick play: the server starts the race by itself */
/** `fill`: a room for a set number of players, [here, wanted] */
function StartCountdown({ startAt, min, fill }: { startAt?: number; min: number; fill?: [number, number] }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(timer);
  }, []);
  if (!startAt) return <span>{fill ? t('on.waitFill', { n: fill[0], max: fill[1] }) : t('on.waitPlayers', { n: min })}</span>;
  const sec = Math.max(0, Math.ceil((startAt - net.serverNow()) / 1000));
  return (
    <span className="font-display text-lg text-amber-200">
      {t('on.startsIn')} <b className="tabular-nums text-white">{sec}</b>
    </span>
  );
}

function ConnChip({ conn, rtt }: { conn: string; rtt: number }) {
  if (conn === 'reconnecting') {
    return <span className="animate-pulse rounded-lg bg-amber-400/25 px-3 py-1 text-xs font-bold text-amber-100 ring-1 ring-amber-300/40">{t('on.connLost')}</span>;
  }
  return <PingBadge ms={rtt} />;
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
      <div className="animate-pop rounded-xl bg-rose-600/95 px-4 py-2 text-sm font-bold ring-1 ring-white/30">{errorText(code as never, detail)}</div>
    </div>
  );
}
