/** Players from anywhere: the rooms of all players to join, an own room, Quick Play, a friend's code. */
import { useEffect, useState } from 'react';
import Icon from '../Icon';
import { Page, ScreenShell, TopBar } from '../ui';
import { ActionButton, Banner, ErrorModal, PlayerBar, RejoinBar, playerName, profileFromSave } from './common';
import { MODES, MODE_ICON } from '../match';
import { CodePrompt, DEFAULT_SETTINGS, NoRooms, RoomCard, RoomForm } from './rooms';
import { CODE_LENGTH, cleanCode, type LobbyInfo, type MatchMode } from '../../net/protocol';
import { net, useNet } from '../../net/session';
import { forgetInviteCode, inviteCode, online, onlineRoomUrl, quickSize, useOnline, type OnlineView } from '../../net/online';
import { t, useLang } from '../../i18n';
import type { SaveData } from '../../store/save';

interface Props {
  save: SaveData;
  onBack: () => void;
  onLobby: () => void;
  onProfile: () => void;
  /** local network play (secondary) */
  onLan: () => void;
}

export default function OnlineMenu({ save, onBack, onLobby, onProfile, onLan }: Props) {
  useLang();
  const o = useOnline();
  const view = useNet();
  const [code, setCode] = useState(() => inviteCode() ?? '');
  const [create, setCreate] = useState(false);
  const ready = o.state === 'online' && o.phase === 'idle';
  useEffect(() => forgetInviteCode, []);

  // a seat was found: take it
  useEffect(() => {
    if (!o.match) return;
    const m = online.takeMatch();
    if (!m) return;
    net.joinTicket(onlineRoomUrl(m.roomId), m.roomId, m.ticket, profileFromSave(save));
    onLobby();
  }, [o.match, save, onLobby]);

  const back = () => {
    if (o.phase !== 'idle') online.cancel();
    onBack();
  };
  const roomName = t('mp.roomOf', { name: playerName(save) });

  return (
    <ScreenShell bar={<TopBar title={t('on.title')} onBack={back} right={<OnlineBadge o={o} />} />}>
      <Page className="space-y-5">
        <RejoinBar onLobby={onLobby} />
        {(o.state === 'offline' || o.state === 'limit') && (
          <Banner title={o.state === 'limit' ? t('on.limitTitle') : t('on.offlineTitle')} text={o.state === 'limit' ? t('err.serviceLimit') : t('on.offlineHint')}>
            <button className="btn-ghost !px-4 !py-2 !text-sm" onClick={() => online.reconnect()}>
              <Icon id="refresh" className="h-4 w-4" /> {t('on.retry')}
            </button>
          </Banner>
        )}

        {o.phase === 'searching' ? (
          <Searching o={o} />
        ) : (
          <div className="grid items-start gap-5 lg:grid-cols-[22rem_minmax(0,1fr)] lg:gap-x-7">
            <div className="space-y-3">
              <PlayerBar save={save} onProfile={onProfile} />
              <ActionButton main icon="plus" title={t('mp.create')} sub={t('mp.startHint')} disabled={!ready} onClick={() => setCreate(true)} />
              <QuickPlay o={o} ready={ready} />
              <form
                className="rounded-2xl bg-ink-2 p-3.5 ring-1 ring-white/10"
                onSubmit={(e) => {
                  e.preventDefault();
                  const c = cleanCode(code);
                  if (c && ready) online.joinPrivate(c);
                }}
              >
                <label htmlFor="room-code" className="flex items-center gap-2 font-display text-base uppercase leading-tight">
                  <Icon id="key" className="h-5 w-5 text-brand-300" /> {t('on.join')}
                </label>
                <div className="mt-2.5 flex gap-2">
                  <input
                    id="room-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH))}
                    autoCapitalize="characters"
                    autoCorrect="off"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={'•'.repeat(CODE_LENGTH)}
                    className="min-w-0 flex-1 rounded-xl bg-white/10 px-2 py-2 text-center font-display text-xl tracking-[0.28em] outline-none ring-1 ring-white/20 placeholder:text-white/25 focus:ring-2 focus:ring-brand-400"
                  />
                  <button type="submit" className="btn-primary !px-4 !py-2 !text-sm" disabled={!ready || !cleanCode(code)}>
                    {t('on.joinBtn')}
                  </button>
                </div>
                <p className="mt-2 text-xs text-white/50">{t('on.joinSub')}</p>
              </form>
              <button onClick={onLan} className="flex w-full items-center justify-center gap-2 rounded-xl py-2 text-sm font-bold text-white/55 transition hover:bg-white/[0.06] hover:text-white">
                <Icon id="lan" className="h-4 w-4" /> {t('on.lanLink')}
              </button>
            </div>
            <Rooms o={o} ready={ready} />
          </div>
        )}
      </Page>

      {create && (
        <RoomForm
          title={t('mp.create')}
          action={o.phase === 'creating' ? t('mp.connecting') : t('mp.createBtn')}
          value={{ ...DEFAULT_SETTINGS, maxPlayers: Math.min(DEFAULT_SETTINGS.maxPlayers, o.max), private: !o.lists, name: roomName }}
          fallbackName={roomName}
          access={o.lists ? 'online' : 'none'}
          disabled={!ready}
          onClose={() => setCreate(false)}
          onSave={(s) => online.create(s)}
        />
      )}
      {view.phase === 'ended' && view.fatal ? (
        <ErrorModal code={view.fatal.code} detail={view.fatal.detail} onClose={() => net.dismiss()} />
      ) : (
        o.error && <ErrorModal code={o.error.code} detail={o.error.detail} onClose={() => online.dismissError()} />
      )}
    </ScreenShell>
  );
}

/** players in a race of `n` (0 = any number) */
const sizeLabel = (n: number) => (n === 0 ? t('on.sizeAny') : n === 2 ? '1×1' : String(n));
const sizeHint = (n: number) => (n === 0 ? t('on.quickSub') : n === 2 ? t('on.quickDuel') : t('on.quickFor', { n }));

/** Quick Play; a server that can choose also asks for how many players (and shows who waits for which) */
function QuickPlay({ o, ready }: { o: OnlineView; ready: boolean }) {
  const [size, setSize] = useState(quickSize);
  const sizes = o.sizes;
  const pick = sizes?.some((s) => s.n === size) ? size : 0;
  const everybody = sizes?.reduce((a, s) => a + s.wait, 0) ?? 0;
  return (
    <div className="overflow-hidden rounded-2xl bg-ink-2 ring-1 ring-white/10" data-quick>
      <ActionButton flat icon="race" title={t('on.quick')} sub={sizes ? sizeHint(pick) : t('on.quickSub')} disabled={!ready} onClick={() => online.quickPlay(pick)} />
      {sizes && (
        <div className="border-t border-white/10 px-3.5 pb-3.5 pt-2.5">
          <div id="quick-size" className="mb-2 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-white/50">
            <Icon id="users" className="h-3.5 w-3.5" /> {t('on.size')}
          </div>
          <div role="radiogroup" aria-labelledby="quick-size" className="flex gap-1.5">
            {sizes.map(({ n, wait }) => {
              // somebody who does not mind can go with any of them
              const k = n ? wait : everybody;
              return (
                <button
                  key={n}
                  role="radio"
                  aria-checked={pick === n}
                  data-size={n}
                  title={k ? t('on.sizeWait', { n: k }) : undefined}
                  onClick={() => setSize(n)}
                  className={`relative min-w-0 rounded-lg py-2 font-display text-sm uppercase leading-none transition ${n ? 'flex-1' : 'flex-none px-3'} ${
                    pick === n ? 'bg-brand-600 text-white ring-1 ring-brand-300/60' : 'bg-white/[0.07] text-white/65 hover:bg-white/15 hover:text-white'
                  }`}
                >
                  <span className="block truncate">{sizeLabel(n)}</span>
                  {k > 0 && (
                    <span className="absolute -right-1 -top-1.5 min-w-[1.05rem] rounded-full bg-emerald-400 px-1 font-body text-[10px] font-black leading-[1.05rem] text-ink ring-2 ring-ink-2" aria-hidden>
                      {k}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/** rooms that can be entered come first, the fullest of them at the top */
const order = (r: LobbyInfo) => (r.status !== 'lobby' ? 2 : r.players >= r.max ? 1 : 0);

/** every room of the service */
function Rooms({ o, ready }: { o: OnlineView; ready: boolean }) {
  const [mode, setMode] = useState<MatchMode | 'all'>('all');
  const [askCode, setAskCode] = useState(false);
  const all = o.lobbies ?? [];
  const list = all.filter((r) => mode === 'all' || r.mode === mode).sort((a, b) => order(a) - order(b) || b.players - a.players);
  const chip = (id: MatchMode | 'all') => {
    const n = id === 'all' ? all.length : all.filter((r) => r.mode === id).length;
    return (
      <button
        key={id}
        aria-pressed={mode === id}
        onClick={() => setMode(id)}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-black uppercase tracking-wide transition ${mode === id ? 'bg-brand-600 text-white' : 'bg-white/[0.07] text-white/60 hover:bg-white/15 hover:text-white'}`}
      >
        {id !== 'all' && <Icon id={MODE_ICON[id]} className="h-4 w-4" />}
        {id === 'all' ? t('on.all') : t(`mode.${id}`)}
        <span className="opacity-60">{n}</span>
      </button>
    );
  };
  return (
    <section className="min-w-0 space-y-4" data-room-list>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <h2 className="mr-auto font-display text-lg uppercase tracking-wide sm:text-xl">
          {t('on.lobbies')} <span className="text-white/45">({all.length})</span>
        </h2>
        {o.lists && <div className="flex max-w-full gap-1.5 overflow-x-auto scrollbar-none">{(['all', ...MODES] as const).map(chip)}</div>}
      </div>
      {o.state === 'online' && !o.lists ? (
        <Banner tone="info" title={t('on.lobbies')} text={t('on.listLater')} />
      ) : list.length ? (
        <div className="grid gap-3">
          {list.map((r, i) => (
            <RoomCard key={r.id} room={r} quick={r.quick} index={i} blocked={!ready} onJoin={() => (r.private ? setAskCode(true) : online.enter(r.id))} />
          ))}
        </div>
      ) : o.lobbies ? (
        <NoRooms title={t('on.noLobbies')} hint={t('on.noLobbiesHint')} />
      ) : (
        <div className="space-y-3" aria-hidden>
          {[0, 1, 2].map((i) => (
            <div key={i} className={`h-[6.75rem] rounded-2xl bg-white/[0.04] ${o.state === 'connecting' ? 'animate-pulse' : ''}`} style={{ opacity: 1 - i * 0.3 }} />
          ))}
        </div>
      )}
      {askCode && (
        <CodePrompt
          kind="online"
          onCancel={() => setAskCode(false)}
          onEnter={(c) => {
            setAskCode(false);
            online.joinPrivate(c);
          }}
        />
      )}
    </section>
  );
}

function OnlineBadge({ o }: { o: OnlineView }) {
  const ok = o.state === 'online';
  const bad = o.state === 'offline' || o.state === 'limit';
  const cls = ok ? 'bg-emerald-400/15 text-emerald-200 ring-emerald-400/40' : bad ? 'bg-rose-500/20 text-rose-200 ring-rose-400/40' : 'bg-white/10 text-white/70 ring-white/20';
  return (
    <span className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-bold ring-1 ${cls}`}>
      <span className={`h-2 w-2 rounded-full ${ok ? 'animate-pulse bg-emerald-400' : bad ? 'bg-rose-400' : 'animate-pulse bg-amber-300'}`} />
      {ok && o.players !== null ? t('on.players', { n: o.players }) : t(`on.state.${o.state}`)}
    </span>
  );
}

function Searching({ o }: { o: OnlineView }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(performance.now()), 500);
    return () => clearInterval(timer);
  }, []);
  const sec = Math.max(0, Math.floor((now - o.since) / 1000));
  // those who can share a room with this player: the same number, or any
  const wait = (n: number) => o.sizes?.find((s) => s.n === n)?.wait ?? 0;
  const found = o.sizes && o.size ? wait(o.size) + wait(0) : o.searching;
  return (
    <section className="panel mx-auto grid max-w-2xl animate-slideUp place-items-center gap-4 p-6 text-center sm:p-12">
      <span className="relative grid h-24 w-24 place-items-center text-brand-300">
        <span className="absolute inset-0 animate-ping rounded-full bg-brand-500/20" aria-hidden />
        <span className="absolute inset-4 animate-ping rounded-full bg-brand-500/20 [animation-delay:400ms]" aria-hidden />
        <Icon id="search" className="relative h-10 w-10" />
      </span>
      <h2 className="font-display text-2xl uppercase sm:text-3xl">{t('on.searching')}</h2>
      <div className="flex flex-wrap justify-center gap-2 text-sm font-bold">
        <span className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-1.5">
          <Icon id="users" className="h-4 w-4" /> {t('on.found', { n: Math.max(1, found), min: o.size || o.min })}
        </span>
        {o.size > 0 && (
          <span className="flex items-center gap-2 rounded-lg bg-brand-600/30 px-3 py-1.5 ring-1 ring-brand-300/40">
            <Icon id="flag" className="h-4 w-4" /> {o.size === 2 ? t('on.quickDuelShort') : t('on.raceFor', { n: o.size })}
          </span>
        )}
        <span className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-1.5 tabular-nums">
          <Icon id="clock" className="h-4 w-4" /> {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}
        </span>
      </div>
      {o.state !== 'online' && <p className="text-sm text-amber-200">{t('on.state.connecting')}</p>}
      <p className="max-w-md text-sm text-white/60">{o.size > 2 ? t('on.searchHintFill') : t('on.searchHint')}</p>
      <button onClick={() => online.cancel()} className="btn-ghost">
        <Icon id="close" className="h-4 w-4" /> {t('on.cancelSearch')}
      </button>
    </section>
  );
}

/** the site was built without a backend address: say so instead of pretending to search */
export function OnlineNotConfigured() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-5 sm:px-8 sm:pt-7">
      <Banner tone="info" title={t('on.title')} text={t('on.notConfigured')} />
    </div>
  );
}
