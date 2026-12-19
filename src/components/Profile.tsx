import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CoinBadge, Page, ScreenShell, Tabs, TopBar } from './ui';
import AbilityIcon from './AbilityIcon';
import Glow from './Glow';
import Icon from './Icon';
import { NameEditor } from './NameEditor';
import PhotoEditor from './PhotoEditor';
import { PlayerCard } from './PlayerCard';
import { GAME_PHOTOS, myPhotoSrc } from './profilePhotos';
import { profileFromSave } from './multiplayer/common';
import { fmtNum, t, useLang, type TKey } from '../i18n';
import type { SaveData } from '../store/save';
import { ownPhoto, setOwnPhoto } from '../store/photo';
import { CARD_STYLES, GLOWS, NAME_STYLES, PHOTO_IDS, cleanCardStyle, cleanGlow, cleanNameStyle, isOwnPhoto, photoIdOf } from '../data/profileLook';
import { AVATARS } from '../net/protocol';
import { ratingId, ratingTag } from '../net/ratingApi';
import { levelOf, levelProgress, xpForLevel } from '../data/progress';
import { ABILITY_IDS, PERKS, PERK_SLOTS, cleanPerks, type PerkId } from '../game/combat/config';
import { abilityName, abilityUse } from '../game/combat/info';
import { ACTIONS, DEFAULT_BINDINGS, bindKey, bindPad, keyLabel, padLabel, type Action } from '../game/bindings';
import { firstGamepad } from '../game/gamepad';

interface Props {
  save: SaveData;
  update: (fn: (s: SaveData) => SaveData) => void;
  onBack: () => void;
}

const perkAbility = (id: PerkId) => PERKS.find((p) => p.id === id)?.ability;

type Tab = 'player' | 'look' | 'perks' | 'controls';

/**
 * The player's profile: who they are (name, photo, statistics, last matches), how they look to the others
 * (style of the name and the card, the light around it), the perks taken into races and the controls.
 * Everything is kept in the local save; what others see goes to the host when joining a room. The card
 * at the side always shows the result, also of a light that is only tried on.
 */
export default function Profile({ save, update, onBack }: Props) {
  useLang();
  const [tab, setTab] = useState<Tab>('player');
  /** a light that was not bought yet, shown on the card to look at */
  const [trying, setTrying] = useState<string | null>(null);
  const lv = levelOf(save.xp);
  const prog = levelProgress(save.xp);
  const top = lv >= 999;
  const me = profileFromSave(save);
  const tabs = [
    { id: 'player', label: t('profile.tabPlayer'), icon: 'user' },
    { id: 'look', label: t('profile.tabLook'), icon: 'star' },
    { id: 'perks', label: t('profile.tabPerks'), icon: 'target' },
    { id: 'controls', label: t('profile.controls'), icon: 'settings' },
  ] as const;

  return (
    <ScreenShell bar={<TopBar title={t('profile.title')} onBack={onBack} right={<CoinBadge coins={save.coins} />} />}>
      <Page width="max-w-6xl" className="grid gap-6 lg:grid-cols-[18.5rem_minmax(0,1fr)]">
        {/* (self-start on every screen: a stretched column would give the card, which fills its box, all of the height) */}
        <aside className="mx-auto w-full max-w-[18.5rem] space-y-4 self-start lg:sticky lg:top-7">
          <PlayerCard
            player={{ ...me, glow: trying ?? me.glow }}
            src={myPhotoSrc(save.photo)}
            foot={<div className="bg-emerald-400 px-2 py-1 text-center text-[11px] font-black uppercase tracking-wider text-black">{t('lobby.ready')}</div>}
          />
          <p className="pt-1 text-center text-xs text-white/50">{trying ? t('profile.trying', { name: t(`glow.${trying}` as TKey) }) : t('profile.card')}</p>
          <div className="panel p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-display text-2xl">{t('profile.level', { n: lv })}</span>
              <span className="text-right text-xs font-bold text-white/60">{top ? t('profile.maxLevel') : t('profile.xp', { xp: fmtNum(save.xp), next: fmtNum(xpForLevel(lv + 1)) })}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden bg-white/10">
              <div className="h-full bg-gradient-to-r from-brand-600 to-brand-300" style={{ width: `${top ? 100 : Math.round(prog * 100)}%` }} />
            </div>
            <div className="mt-2 truncate text-[11px] text-white/40">
              {t('rt.yourCode')}: <b className="font-mono text-white/70">{ratingTag(ratingId(save.ratingKey))}</b>
            </div>
          </div>
        </aside>

        <div className="min-w-0">
          <Tabs
            tabs={tabs}
            value={tab}
            onPick={(id) => {
              setTab(id);
              setTrying(null);
            }}
          />
          <div className="mt-5 space-y-5">
            {tab === 'player' && <PlayerTab save={save} update={update} />}
            {tab === 'look' && <LookTab save={save} update={update} name={me.name} level={lv} trying={trying} onTry={setTrying} />}
            {tab === 'perks' && <Perks save={save} update={update} />}
            {tab === 'controls' && <Controls save={save} update={update} />}
          </div>
        </div>
      </Page>
    </ScreenShell>
  );
}

/** the name, the photo, the numbers and the last matches */
function PlayerTab({ save, update }: { save: SaveData; update: Props['update'] }) {
  return (
    <>
      <Block title={t('profile.name')}>
        <NameEditor save={save} update={update} />
      </Block>

      <Photos save={save} update={update} />

      <Block title={t('profile.avatar')} hint={t('profile.avatarHint')}>
        <div className="flex flex-wrap gap-2">
          {AVATARS.map((a) => (
            <button
              key={a}
              onClick={() => update((s) => ({ ...s, avatar: a }))}
              aria-pressed={save.avatar === a}
              className={`grid h-11 w-11 place-items-center rounded-xl text-2xl ring-2 transition ${save.avatar === a ? 'scale-110 bg-white/20 ring-brand-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'}`}
            >
              {a}
            </button>
          ))}
        </div>
      </Block>

      <section>
        <h2 className="kicker mb-3">{t('profile.stats')}</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <Stat label={t('profile.races')} value={fmtNum(save.races)} />
          <Stat label={t('profile.wins')} value={fmtNum(save.wins)} />
          <Stat label={t('profile.winRate')} value={`${save.races ? Math.round((save.wins / save.races) * 100) : 0}%`} />
          <Stat label={t('profile.hits')} value={fmtNum(save.hits)} />
          <Stat label={t('profile.distance')} value={t('profile.km', { n: (save.distance / 1000).toFixed(1) })} />
        </div>
      </section>

      <section>
        <h2 className="kicker mb-3">{t('profile.history')}</h2>
        {save.history.length === 0 ? (
          <p className="panel p-4 text-sm text-white/55">{t('profile.noHistory')}</p>
        ) : (
          <div className="panel divide-y divide-white/5 overflow-hidden">
            {save.history.map((h) => (
              <div key={h.at} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                <span className="w-24 shrink-0 text-xs text-white/50">{new Date(h.at).toLocaleDateString()}</span>
                <span className="min-w-0 flex-1 truncate font-bold">
                  {t(h.mode === 'combat' ? 'mode.combat' : h.mode === 'battle' ? 'mode.battle' : 'mode.race')} · {h.map}
                  {h.online && <span className="ml-2 rounded-full bg-sky-500/25 px-2 py-0.5 text-[10px] uppercase text-sky-200">{t('profile.online')}</span>}
                </span>
                <span className="font-display">
                  {t('res.place', { n: h.place })}
                  <span className="text-white/45">/{h.total}</span>
                </span>
                <span className="flex w-20 items-center justify-end gap-1 font-display text-amber-300">
                  <Icon id="star" bold className="h-3.5 w-3.5" />
                  {h.score}
                </span>
                <span className="w-24 text-right text-xs font-bold text-emerald-300">{t('res.xp', { n: h.xp })}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

/** the styles of the name and the card (opened by the level) and the light around the card (bought) */
function LookTab({ save, update, name, level, trying, onTry }: { save: SaveData; update: Props['update']; name: string; level: number; trying: string | null; onTry: (id: string | null) => void }) {
  return (
    <>
      <Block title={t('profile.glow')} hint={t('profile.glowHint')}>
        <div className="grid grid-cols-2 gap-x-5 gap-y-6 px-2 py-3 sm:grid-cols-3 xl:grid-cols-4">
          {GLOWS.map((g) => {
            const own = g.price === 0 || save.ownedGlows.includes(g.id);
            const on = cleanGlow(save.glow) === g.id;
            return (
              <button
                key={g.id}
                data-glow={g.id}
                aria-pressed={on}
                onClick={() => {
                  if (!own) return onTry(trying === g.id ? null : g.id);
                  onTry(null);
                  update((s) => ({ ...s, glow: g.id === 'none' ? '' : g.id }));
                }}
                className={`rounded-2xl text-left outline-none transition focus-visible:ring-2 focus-visible:ring-white ${trying === g.id ? 'scale-[1.04]' : 'hover:scale-[1.02]'}`}
              >
                <Glow id={g.id}>
                  <span className={`flex h-[5.6rem] flex-col justify-between rounded-2xl bg-gradient-to-b from-ink-3 to-ink p-3 ${g.price ? '' : 'ring-1 ring-white/15'}`}>
                    <span className="flex items-start justify-between gap-2">
                      <span className="font-display text-sm leading-tight">{t(`glow.${g.id}` as TKey)}</span>
                      {on && (
                        <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-400 text-black">
                          <Icon id="check" bold className="h-3 w-3" />
                        </span>
                      )}
                    </span>
                    {own ? (
                      <span className={`text-[11px] font-black uppercase tracking-wider ${on ? 'text-emerald-300' : 'text-white/45'}`}>{t(on ? 'profile.onNow' : 'profile.owned')}</span>
                    ) : (
                      <span className="flex items-center gap-1.5 font-display text-sm text-amber-200">
                        <Icon id="lock" className="h-3.5 w-3.5 text-white/60" /> {fmtNum(g.price)}
                      </span>
                    )}
                  </span>
                </Glow>
              </button>
            );
          })}
        </div>
        {trying && <BuyGlow id={trying} save={save} update={update} onDone={() => onTry(null)} />}
      </Block>

      <Block title={t('profile.nameStyle')}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {NAME_STYLES.map((s) => (
            <Look key={s.id} on={cleanNameStyle(save.nameStyle, level) === s.id} from={s.level} level={level} onPick={() => update((x) => ({ ...x, nameStyle: s.id }))} className="bg-white/5 px-3 py-2 hover:bg-white/10">
              <span className={`name-${s.id} block truncate font-display text-lg leading-tight`}>{name}</span>
              <span className="block text-[11px] font-bold text-white/55">{t(`look.${s.id}` as TKey)}</span>
            </Look>
          ))}
        </div>
      </Block>

      <Block title={t('profile.cardStyle')}>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:grid-cols-5">
          {CARD_STYLES.map((s) => (
            <Look key={s.id} on={cleanCardStyle(save.cardStyle, level) === s.id} from={s.level} level={level} onPick={() => update((x) => ({ ...x, cardStyle: s.id }))} className={`pcard card-${s.id} h-20 overflow-hidden`}>
              <span className="pcard-wall absolute inset-0 mix-blend-screen" aria-hidden />
              <span className="absolute inset-x-0 bottom-0 bg-black/45 px-2 py-1 text-center font-display text-xs">{t(`look.${s.id}` as TKey)}</span>
            </Look>
          ))}
        </div>
      </Block>
    </>
  );
}

/** the light that is being tried on: its price, or how many coins are missing */
function BuyGlow({ id, save, update, onDone }: { id: string; save: SaveData; update: Props['update']; onDone: () => void }) {
  const price = GLOWS.find((g) => g.id === id)?.price ?? 0;
  const missing = price - save.coins;
  return (
    <div className="mt-2 flex animate-slideUp flex-wrap items-center gap-3 rounded-xl bg-black/45 p-3 ring-1 ring-amber-300/40">
      <span className="min-w-0 flex-1 font-display">{t(`glow.${id}` as TKey)}</span>
      <button onClick={onDone} className="btn-ghost !px-4 !py-2 !text-sm">
        {t('mp.cancel')}
      </button>
      <button
        data-buy-glow={id}
        disabled={missing > 0}
        onClick={() => {
          update((s) => (s.coins < price || s.ownedGlows.includes(id) ? s : { ...s, coins: s.coins - price, ownedGlows: [...s.ownedGlows, id], glow: id }));
          onDone();
        }}
        className="btn-primary !px-5 !py-2 !text-sm"
      >
        {missing > 0 ? t('profile.needCoins', { n: fmtNum(missing) }) : t('profile.buyGlow', { n: fmtNum(price) })}
      </button>
    </div>
  );
}

/** what the player takes into races */
function Perks({ save, update }: { save: SaveData; update: Props['update'] }) {
  const [full, setFull] = useState(false);
  const toggle = (id: PerkId) => {
    setFull(false);
    if (save.perks.includes(id)) {
      update((s) => ({ ...s, perks: s.perks.filter((p) => p !== id) }));
      return;
    }
    // one perk per ability: a perk of the same ability replaces the old one
    const ability = perkAbility(id);
    const rest = save.perks.filter((p) => perkAbility(p) !== ability);
    if (rest.length >= PERK_SLOTS) {
      setFull(true);
      return;
    }
    update((s) => ({ ...s, perks: cleanPerks([...rest, id]) }));
  };
  return (
    <section>
      <h2 className="font-display text-lg uppercase tracking-wider text-white/80">
        {t('profile.perks')}{' '}
        <span className="text-amber-300">
          {save.perks.length}/{PERK_SLOTS}
        </span>
      </h2>
      <p className="mb-3 text-sm text-white/60">{t('profile.perksHint', { n: PERK_SLOTS })}</p>
      {full && <p className="mb-3 rounded-xl bg-amber-400/15 px-4 py-2 text-sm font-bold text-amber-200 ring-1 ring-amber-300/40">{t('profile.perksFull', { n: PERK_SLOTS })}</p>}
      <div className="grid gap-3">
        {ABILITY_IDS.map((a) => (
          <div key={a} className="panel p-3">
            <div className="mb-2 flex items-center gap-3">
              <AbilityIcon id={a} className="h-11 w-11 shrink-0" />
              <div className="min-w-0">
                <div className="font-display text-lg leading-tight">{abilityName(a)}</div>
                <div className="text-[11px] leading-tight text-white/55">
                  ▲ {abilityUse(a, 1)}
                  <br />▼ {abilityUse(a, -1)}
                </div>
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              {PERKS.filter((p) => p.ability === a).map((p) => {
                const on = save.perks.includes(p.id);
                return (
                  <button
                    key={p.id}
                    onClick={() => toggle(p.id)}
                    aria-pressed={on}
                    className={`rounded-xl px-2.5 py-2 text-left ring-2 transition ${on ? 'bg-brand-500/25 ring-brand-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'}`}
                  >
                    <div className="text-sm font-black">
                      {on ? '✓ ' : ''}
                      {t(`perk.${p.id}` as TKey)}
                    </div>
                    <div className="text-[11px] leading-tight text-white/60">{t(`perk.${p.id}.d` as TKey)}</div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** one thing about the player that can be changed */
function Block({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="panel p-4 sm:p-5">
      <h2 className="kicker">{title}</h2>
      {hint && <p className="mt-1 text-xs text-white/45">{hint}</p>}
      <div className="mt-2.5">{children}</div>
    </section>
  );
}

/** a style to pick; one that is not open yet says from which level it is */
function Look({ on, from, level, onPick, className, children }: { on: boolean; from: number; level: number; onPick: () => void; className: string; children: ReactNode }) {
  const locked = from > level;
  return (
    <button
      onClick={onPick}
      disabled={locked}
      aria-pressed={on}
      className={`relative min-w-0 rounded-2xl text-left transition ${on ? 'ring-2 ring-brand-400 ring-offset-2 ring-offset-ink' : 'ring-1 ring-white/10'} ${className}`}
    >
      {children}
      {locked && (
        <span className="absolute inset-0 grid place-items-center rounded-2xl bg-ink/70 text-center text-[11px] font-black text-white/85">
          <span className="flex flex-col items-center gap-1">
            <Icon id="lock" bold className="h-4 w-4" />
            {t('profile.fromLevel', { n: from })}
          </span>
        </span>
      )}
    </button>
  );
}

/** the photo: one of the game's, one from the device (cut to a circle) or none */
function Photos({ save, update }: { save: SaveData; update: Props['update'] }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const own = ownPhoto();
  const pick = (photo: string) => update((s) => ({ ...s, photo }));
  const ring = (on: boolean) => `relative h-16 w-16 shrink-0 overflow-hidden rounded-full transition ${on ? 'scale-105 ring-4 ring-brand-400' : 'ring-2 ring-white/15 hover:ring-white/50'}`;
  return (
    <Block title={t('profile.photo')} hint={t('profile.photoHint')}>
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={() => input.current?.click()} className="btn-primary !px-4 !py-2.5 !text-sm">
          <Icon id="plus" bold className="h-4 w-4" /> {t('profile.upload')}
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) setFile(f);
          }}
        />
        <button onClick={() => pick('')} title={t('profile.noPhoto')} aria-label={t('profile.noPhoto')} aria-pressed={!save.photo} className={`${ring(!save.photo)} grid place-items-center bg-gradient-to-br from-brand-500/40 to-brand-700/40 text-3xl`}>
          {save.avatar}
        </button>
        {own && (
          <button onClick={() => pick(photoIdOf(own))} title={t('profile.ownPhoto')} aria-label={t('profile.ownPhoto')} aria-pressed={isOwnPhoto(save.photo)} className={ring(isOwnPhoto(save.photo))}>
            <img src={own} alt="" draggable={false} className="h-full w-full object-cover" />
          </button>
        )}
        {PHOTO_IDS.map((id, i) => (
          <button key={id} onClick={() => pick(id)} aria-label={`${t('profile.photo')} ${i + 1}`} aria-pressed={save.photo === id} className={ring(save.photo === id)}>
            <img src={GAME_PHOTOS[id]} alt="" draggable={false} loading="lazy" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
      {file && (
        <PhotoEditor
          file={file}
          onClose={() => setFile(null)}
          onSave={(data) => {
            if (setOwnPhoto(data)) pick(photoIdOf(data));
            setFile(null);
          }}
        />
      )}
    </Block>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="panel p-3 text-center">
      <div className="font-display text-2xl tabular-nums">{value}</div>
      <div className="text-[11px] font-bold uppercase tracking-wider text-white/55">{label}</div>
    </div>
  );
}

/** keyboard and gamepad bindings: click an entry, then press the key / button */
function Controls({ save, update }: { save: SaveData; update: Props['update'] }) {
  const [wait, setWait] = useState<{ kind: 'key' | 'pad'; action: Action } | null>(null);
  const [noPad, setNoPad] = useState(false);

  // keyboard capture
  useEffect(() => {
    if (!wait) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setWait(null);
        return;
      }
      if (wait.kind !== 'key') return;
      update((s) => ({ ...s, bindings: bindKey(s.bindings, wait.action, e.code) }));
      setWait(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [wait, update]);

  // gamepad capture: the first button that goes down after the request
  useEffect(() => {
    if (!wait || wait.kind !== 'pad') return;
    let raf = 0;
    let before: Set<number> | null = null;
    const poll = () => {
      const gp = firstGamepad();
      setNoPad(!gp);
      if (gp) {
        const down = new Set<number>();
        gp.buttons.forEach((b, i) => b.pressed && down.add(i));
        if (before) {
          for (const i of down) {
            if (before.has(i)) continue;
            update((s) => ({ ...s, bindings: bindPad(s.bindings, wait.action, i) }));
            setWait(null);
            return;
          }
        }
        before = down;
      }
      raf = requestAnimationFrame(poll);
    };
    raf = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(raf);
  }, [wait, update]);

  const b = save.bindings;
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg uppercase tracking-wider text-white/80">{t('profile.controls')}</h2>
        <button onClick={() => update((s) => ({ ...s, bindings: DEFAULT_BINDINGS }))} className="btn-ghost !px-4 !py-2 text-sm">
          {t('profile.resetControls')}
        </button>
      </div>
      {wait && (
        <p className="mb-3 animate-pulse rounded-2xl bg-brand-500/20 px-4 py-2 text-sm font-bold ring-1 ring-brand-400/50">
          {t(`ctl.${wait.action}` as TKey)}: {wait.kind === 'key' ? t('profile.pressKey') : noPad ? t('profile.noPad') : t('profile.pressButton')}
        </p>
      )}
      <div className="panel overflow-hidden">
        <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 border-b border-white/10 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-white/50">
          <span />
          <span className="w-32 text-center">{t('profile.keyboard')}</span>
          <span className="w-24 text-center">{t('profile.gamepad')}</span>
        </div>
        {ACTIONS.map((a, i) => {
          const keyOn = wait?.kind === 'key' && wait.action === a;
          const padOn = wait?.kind === 'pad' && wait.action === a;
          return (
            <div key={a} className={`grid grid-cols-[1fr_auto_auto] items-center gap-x-3 px-4 py-1.5 text-sm ${i % 2 ? 'bg-white/[0.03]' : ''}`}>
              <span className="font-bold">{t(`ctl.${a}` as TKey)}</span>
              <button
                onClick={() => setWait({ kind: 'key', action: a })}
                className={`w-32 rounded-xl px-2 py-1 text-center font-mono text-xs ring-1 transition ${keyOn ? 'bg-brand-500/40 ring-brand-300' : 'bg-white/10 ring-white/15 hover:bg-white/15'}`}
              >
                {keyOn ? '…' : b.keys[a].length ? b.keys[a].map(keyLabel).join(' / ') : '—'}
              </button>
              <button
                onClick={() => setWait({ kind: 'pad', action: a })}
                className={`w-24 rounded-xl px-2 py-1 text-center font-mono text-xs ring-1 transition ${padOn ? 'bg-brand-500/40 ring-brand-300' : 'bg-white/10 ring-white/15 hover:bg-white/15'}`}
              >
                {padOn ? '…' : padLabel(b.pad[a])}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
