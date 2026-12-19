/**
 * Multiplayer: the online page on the website, the local network page on pages that came from a LAN server.
 * Both are arranged alike: who plays and what can be done on the left, the rooms to join on the right.
 */
import { useEffect, useMemo, useState } from 'react';
import Icon from '../Icon';
import { NamePrompt } from '../NameEditor';
import { Page, ScreenShell, TopBar } from '../ui';
import { ActionButton, Banner, ErrorModal, GarageImport, PlayerBar, RejoinBar, incompatText, playerName, profileFromSave } from './common';
import { Badge, CodePrompt, DEFAULT_SETTINGS, NoRooms, RoomCard, RoomForm } from './rooms';
import { NET } from '../../net/config';
import { createUrl, lanMode, probeHost, roomUrl, rooms, shareAddress, useRooms } from '../../net/lanService';
import { desktopApi, takeJoinHost, useDesktopLan } from '../../net/desktop';
import { LanAddress } from './LanAddress';
import { LanGuide } from './LanGuide';
import OnlineMenu, { OnlineNotConfigured } from './OnlineMenu';
import { onlineAvailable } from '../../net/online';
import { net, useNet } from '../../net/session';
import { t, useLang } from '../../i18n';
import type { DiscoveredRoom, HostInfo } from '../../net/protocol';
import type { SaveData } from '../../store/save';

interface Props {
  save: SaveData;
  update: (fn: (s: SaveData) => SaveData) => void;
  onBack: () => void;
  /** a create / join / rejoin was started: show the lobby */
  onLobby: () => void;
  onProfile: () => void;
}

/** the page a player left for a lobby or their profile is the one they come back to */
let onLanPage = false;

export default function MultiplayerMenu(props: Props) {
  const [lan, setLan] = useState(onLanPage);
  const [askName, setAskName] = useState(() => !props.save.netName.trim());
  const show = (v: boolean) => {
    onLanPage = v;
    setLan(v);
  };
  const online = onlineAvailable();
  return (
    <>
      {online && !lan ? <OnlineMenu {...props} onLan={() => show(true)} /> : <LanMenu {...props} onBack={online ? () => show(false) : props.onBack} />}
      {askName && <NamePrompt save={props.save} update={props.update} onClose={() => setAskName(false)} />}
    </>
  );
}

function LanMenu({ save, onBack, onLobby, onProfile }: Props) {
  useLang();
  const view = useNet();
  const w = useRooms();
  const [create, setCreate] = useState(false);

  if (lanMode() === 'unsupported') {
    return (
      <ScreenShell bar={<TopBar title={t('on.lanLink')} onBack={onBack} />}>
        {!onlineAvailable() && <OnlineNotConfigured />}
        <LanGuide save={save} />
      </ScreenShell>
    );
  }

  const join = (room: DiscoveredRoom, code?: string) => {
    net.join(roomUrl(room), room.roomId, profileFromSave(save), code);
    onLobby();
  };
  const roomName = t('mp.roomOf', { name: playerName(save) });

  return (
    <ScreenShell bar={<TopBar title={t('on.lanLink')} onBack={onBack} right={<ServiceBadge />} />}>
      <Page className="space-y-5">
        <RejoinBar onLobby={onLobby} />
        <div className="grid items-start gap-5 lg:grid-cols-[22rem_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-7">
          <div className="space-y-3">
            <PlayerBar save={save} onProfile={onProfile} />
            <ActionButton main icon="plus" title={t('mp.create')} sub={t('mp.startHint')} onClick={() => setCreate(true)} />
          </div>
          <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <FindRooms onJoin={join} />
          </div>
          <div className="space-y-5">
            <LanServerPanel />
            <GarageImport save={save} />
          </div>
        </div>
      </Page>

      {create && (
        <RoomForm
          title={t('mp.create')}
          action={t('mp.createBtn')}
          value={{ ...DEFAULT_SETTINGS, name: roomName }}
          fallbackName={roomName}
          disabled={w.state !== 'online'}
          note={w.state !== 'online' ? offlineHint() : undefined}
          onClose={() => setCreate(false)}
          onSave={(s) => {
            net.create(createUrl(), s, profileFromSave(save));
            onLobby();
          }}
        />
      )}
      {view.phase === 'ended' && view.fatal && <ErrorModal code={view.fatal.code} detail={view.fatal.detail} onClose={() => net.dismiss()} />}
    </ScreenShell>
  );
}

/** the LAN server this page is connected to: real status, address for the players, who is here */
function LanServerPanel() {
  const w = useRooms();
  const desk = useDesktopLan();
  const api = desktopApi();
  const [busy, setBusy] = useState(false);
  const online = w.state === 'online';
  const self = online ? w.self : null;
  const address = shareAddress(self);
  // only the optional desktop app can start / stop the server from the game
  const toggle = async () => {
    if (!api || !desk) return;
    setBusy(true);
    try {
      if (desk.running) {
        net.leave();
        await api.stopLan();
      } else await api.startLan();
    } finally {
      setBusy(false);
    }
  };
  const status = online ? t('mp.server.running') : w.state === 'connecting' ? t('mp.service.connecting') : api ? t('mp.server.stopped') : t('mp.server.lost');
  const others = self ? self.interfaces.filter((i) => `${i.address}:${self.port}` !== address) : [];
  return (
    <section className="panel space-y-3 p-4" data-lan-server>
      <div className="flex items-center gap-2.5">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${online ? 'animate-pulse bg-emerald-400' : w.state === 'connecting' ? 'bg-amber-300' : 'bg-rose-400'}`} />
        <div className="min-w-0 flex-1 font-display text-base">
          {t('mp.server.title')}: {status}
        </div>
      </div>
      {self && (
        <div className="flex flex-wrap gap-1.5">
          <Badge>{t('mp.server.players', { n: self.players })}</Badge>
          <Badge>{t('mp.server.rooms', { n: self.roomCount })}</Badge>
        </div>
      )}
      {api && (
        <button onClick={() => void toggle()} disabled={busy || !desk} className={`w-full !py-2 !text-sm ${desk?.running ? 'btn-ghost' : 'btn-primary'}`}>
          {desk?.running ? t('mp.server.stop') : t('mp.server.start')}
        </button>
      )}
      {self &&
        (address ? (
          <>
            <p className="text-sm text-white/65">{t('mp.server.address')}</p>
            <LanAddress address={address} />
            {others.length > 0 && (
              <p className="break-words text-xs text-white/45">
                {t('mp.server.other')} {others.map((i) => `${i.name}: ${i.address}:${self.port}`).join(' · ')}
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-amber-200">{t('mp.server.noNetwork')}</p>
        ))}
      {self && !self.discovery && <p className="text-sm text-amber-200">{t('mp.discoveryOff')}</p>}
      {self && <FirewallNote self={self} />}
      {!online && desk?.error && <p className="text-sm text-rose-300">{t('mp.server.error', { e: desk.error })}</p>}
    </section>
  );
}

/**
 * The panel says "running" either way, but Windows Firewall of the server's computer may keep every
 * other device out: say so where the organizer looks, with what to do about it.
 */
function FirewallNote({ self }: { self: HostInfo }) {
  const fw = self.firewall;
  // a device that did get in proves the way is open, whatever the rules look like
  if (!fw || self.remoteSeen) return null;
  if (fw.tcp === 'open') return fw.udp === 'open' ? null : <p className="text-sm text-amber-200">{t('mp.fw.udp')}</p>;
  const kind = t(`mp.fw.net.${fw.profile}`);
  const fix = fw.managed ? t('mp.fw.managed', { tcp: self.port, udp: NET.DISCOVERY_PORT }) : lanMode() === 'desktop' ? t('mp.fw.fixDesktop') : t('mp.fw.fix');
  return (
    <div className="space-y-1.5 rounded-xl bg-rose-500/15 p-3 text-sm text-rose-100 ring-1 ring-rose-400/40">
      <p className="flex gap-2 font-bold">
        <Icon id="warn" /> <span>{t('mp.fw.title')}</span>
      </p>
      <p>{t('mp.fw.body', { net: fw.network ? `${fw.network}, ${kind}` : kind })}</p>
      <p>{fix}</p>
    </div>
  );
}

function ServiceBadge() {
  const w = useRooms();
  const cls =
    w.state === 'online'
      ? 'bg-emerald-400/15 text-emerald-200 ring-emerald-400/40'
      : w.state === 'offline'
        ? 'bg-rose-500/20 text-rose-200 ring-rose-400/40'
        : 'bg-white/10 text-white/70 ring-white/20';
  return (
    // (a phone shows the dot alone: the title needs the room, and the page tells the state in words below)
    <span title={t(`mp.service.${w.state}`)} className={`flex items-center gap-1.5 rounded-lg px-2 py-2 text-xs font-bold ring-1 sm:px-2.5 sm:py-1 ${cls}`}>
      <span className={`h-2 w-2 rounded-full ${w.state === 'online' ? 'animate-pulse bg-emerald-400' : w.state === 'offline' ? 'bg-rose-400' : 'bg-white/60'}`} />
      <span className="sr-only sm:not-sr-only">{t(`mp.service.${w.state}`)}</span>
    </span>
  );
}

/** what to do when the LAN server does not answer depends on where this page came from */
function offlineHint() {
  const mode = lanMode();
  return mode === 'desktop' ? t('mp.serviceOfflineDesktop') : mode === 'served' ? t('mp.serverLostHint') : t('mp.serviceOfflineHint');
}

/** the rooms of this network; those of a host given by its address join the list */
function FindRooms({ onJoin }: { onJoin: (r: DiscoveredRoom, code?: string) => void }) {
  const w = useRooms();
  const [spin, setSpin] = useState(false);
  // rmrrace://join?host=… hands over a host to connect to
  const [ip, setIp] = useState(() => takeJoinHost() ?? '');
  const [probe, setProbe] = useState<{ busy: boolean; rooms: DiscoveredRoom[]; error: string | null }>({ busy: false, rooms: [], error: null });
  const [askCode, setAskCode] = useState<DiscoveredRoom | null>(null);

  const refresh = () => {
    rooms.refresh();
    setSpin(true);
    window.setTimeout(() => setSpin(false), 700);
  };

  // the host given by address; its rooms are refreshed like the discovered ones
  const [target, setTarget] = useState(() => ip.trim());
  const search = () => {
    const next = ip.trim();
    if (!next) return;
    setProbe({ busy: true, rooms: [], error: null });
    setTarget('');
    // a new value restarts the polling even when the address is the same
    window.setTimeout(() => setTarget(next), 0);
  };
  useEffect(() => {
    if (!target) return;
    let alive = true;
    let timer = 0;
    const poll = async () => {
      let next: typeof probe;
      try {
        const list = await probeHost(target);
        next = { busy: false, rooms: list, error: list.length ? null : t('mp.ipNoRooms', { ip: target }) };
      } catch {
        next = { busy: false, rooms: [], error: t('mp.ipFail', { ip: target }) };
      }
      if (!alive) return;
      setProbe(next);
      timer = window.setTimeout(() => void poll(), 3000);
    };
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [target]);

  // rooms found by IP are merged with the LAN list (without duplicates)
  const list = useMemo(() => {
    const seen = new Set(w.rooms.map((r) => r.sid + r.roomId));
    return [...w.rooms, ...probe.rooms.filter((r) => !seen.has(r.sid + r.roomId))];
  }, [w.rooms, probe.rooms]);

  return (
    <section className="space-y-4">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto font-display text-lg uppercase tracking-wide sm:text-xl">
          {t('mp.rooms')} <span className="text-white/45">({list.length})</span>
        </h2>
        <button onClick={refresh} className="btn-ghost !px-3.5 !py-2 !text-sm">
          <Icon id="refresh" className={`h-4 w-4 ${spin ? 'animate-spin' : ''}`} /> {t('mp.refresh')}
        </button>
      </div>

      {(w.state === 'offline' || w.state === 'stopped') && <Banner title={t('mp.serviceOffline')} text={offlineHint()} />}

      {list.length ? (
        <div className="grid gap-3">
          {list.map((r, i) => (
            <RoomCard key={r.sid + r.roomId} room={r} index={i} {...reach(r)} onJoin={() => (r.private ? setAskCode(r) : onJoin(r))} />
          ))}
        </div>
      ) : (
        w.state === 'online' && <NoRooms title={t('mp.noRooms')} hint={t('mp.noRoomsHint')} live={w.self?.discovery ? t('mp.discoveryActive') : undefined} />
      )}

      <div className="panel grid gap-4 p-4 sm:p-5 md:grid-cols-2">
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            search();
          }}
        >
          <label htmlFor="host-address" className="kicker block">
            {t('mp.byIp')}
          </label>
          <div className="flex gap-2">
            <input
              id="host-address"
              value={ip}
              onChange={(e) => setIp(e.target.value)}
              placeholder={`192.168.1.20:${NET.HTTP_PORT}`}
              inputMode="url"
              className="min-w-0 flex-1 rounded-xl bg-white/10 px-3 py-2 font-mono text-sm outline-none ring-1 ring-white/15 placeholder:text-white/30 focus:ring-2 focus:ring-brand-400"
            />
            <button type="submit" className="btn-ghost !px-4 !py-2 !text-sm" disabled={probe.busy}>
              {probe.busy ? '…' : t('mp.search')}
            </button>
          </div>
          {probe.error && <p className="text-sm text-rose-300">{probe.error}</p>}
        </form>
        <div>
          <div className="kicker mb-2">{t('mp.tips')}</div>
          <ul className="space-y-1 text-xs leading-snug text-white/60">
            {[t('mp.tip1'), t('mp.tip2'), t('mp.tip3'), t('mp.tip4')].map((x) => (
              <li key={x} className="flex gap-2">
                <i className="mt-1.5 h-1 w-2.5 shrink-0 -skew-x-12 bg-brand-400" aria-hidden />
                {x}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {askCode && <CodePrompt kind="lan" onCancel={() => setAskCode(null)} onEnter={(code) => onJoin(askCode, code)} />}
    </section>
  );
}

/** can this page enter a room: the same build, and the host answers */
function reach(r: DiscoveredRoom) {
  const check = rooms.check(r);
  return {
    blocked: !r.compatible || (!!check && !check.ok),
    badges: (
      <>
        <Badge tone={r.compatible ? 'plain' : 'bad'}>
          v{r.version}
          {!r.compatible && ` · ${incompatText(r)}`}
        </Badge>
        <Badge tone={!check ? 'plain' : check.ok ? 'good' : 'bad'} title={r.address ? `${r.address}:${r.port}` : ''}>
          {!check ? t('mp.check.wait') : check.ok ? `${t('mp.check.ok')} · ${check.ping} ms` : t('mp.check.bad')}
        </Badge>
        {r.address && (
          <span className="hidden font-mono text-[11px] text-white/40 md:inline">
            {r.address}:{r.port}
          </span>
        )}
      </>
    ),
  };
}
