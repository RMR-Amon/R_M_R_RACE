import { useEffect, useState } from 'react';
import { ScreenShell, TopBar } from './ui';
import AbilityIcon from './AbilityIcon';
import { t, useLang, type TKey } from '../i18n';
import type { SaveData } from '../store/save';
import { AVATARS } from '../net/protocol';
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

const NAME_MAX = 16;
const perkAbility = (id: PerkId) => PERKS.find((p) => p.id === id)?.ability;

/**
 * The player's profile: name and avatar (what other players see), level and experience, statistics,
 * the last matches, the perks taken into races and the keyboard / gamepad controls. Everything is
 * kept in the local save; the name, avatar, level and perks go to the host when joining a room.
 */
export default function Profile({ save, update, onBack }: Props) {
  useLang();
  const lv = levelOf(save.xp);
  const prog = levelProgress(save.xp);
  const [perkNote, setPerkNote] = useState(false);

  const togglePerk = (id: PerkId) => {
    setPerkNote(false);
    if (save.perks.includes(id)) {
      update((s) => ({ ...s, perks: s.perks.filter((p) => p !== id) }));
      return;
    }
    // one perk per ability: a perk of the same ability replaces the old one
    const ability = perkAbility(id);
    const rest = save.perks.filter((p) => perkAbility(p) !== ability);
    if (rest.length >= PERK_SLOTS) {
      setPerkNote(true);
      return;
    }
    update((s) => ({ ...s, perks: cleanPerks([...rest, id]) }));
  };

  return (
    <ScreenShell>
      <TopBar title={t('profile.title')} onBack={onBack} />
      <div className="mx-auto max-w-6xl space-y-6 px-4 pb-16 sm:px-8">
        {/* ---- who: avatar, name, level */}
        <section className="panel grid gap-5 p-4 sm:grid-cols-[auto_1fr] sm:p-6">
          <div className="grid h-24 w-24 place-items-center rounded-3xl bg-gradient-to-br from-pink-500/40 to-violet-600/40 text-6xl ring-2 ring-white/20 sm:h-28 sm:w-28">
            {save.avatar}
          </div>
          <div className="min-w-0 space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-bold uppercase tracking-wider text-white/60">{t('profile.name')}</span>
              <input
                value={save.netName}
                maxLength={NAME_MAX}
                placeholder={t('mp.defaultName')}
                onChange={(e) => {
                  const v = e.target.value.slice(0, NAME_MAX);
                  update((s) => ({ ...s, netName: v }));
                }}
                className="w-full max-w-sm rounded-2xl bg-white/10 px-4 py-2.5 font-bold outline-none ring-1 ring-white/15 placeholder:text-white/35 focus:ring-2 focus:ring-pink-400"
              />
            </label>
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-display text-2xl">{t('profile.level', { n: lv })}</span>
                <span className="text-xs font-bold text-white/60">{t('profile.xp', { xp: save.xp, next: xpForLevel(lv + 1) })}</span>
              </div>
              <div className="mt-1 h-3 overflow-hidden rounded-full bg-white/10 ring-1 ring-white/10">
                <div className="h-full rounded-full bg-gradient-to-r from-amber-300 to-pink-500" style={{ width: `${Math.round(prog * 100)}%` }} />
              </div>
            </div>
            <div className="text-xs text-white/40">
              {t('profile.id')}: <span className="font-mono">{save.uid}</span>
            </div>
          </div>
          <div className="sm:col-span-2">
            <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-white/60">{t('profile.avatar')}</span>
            <div className="flex flex-wrap gap-2">
              {AVATARS.map((a) => (
                <button
                  key={a}
                  onClick={() => update((s) => ({ ...s, avatar: a }))}
                  className={`grid h-11 w-11 place-items-center rounded-2xl text-2xl ring-2 transition ${save.avatar === a ? 'scale-110 bg-white/20 ring-pink-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'}`}
                >
                  {a}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* ---- statistics */}
        <section>
          <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('profile.stats')}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label={t('profile.races')} value={save.races} />
            <Stat label={t('profile.wins')} value={save.wins} />
            <Stat label={t('profile.winRate')} value={`${save.races ? Math.round((save.wins / save.races) * 100) : 0}%`} />
            <Stat label={t('profile.combatPoints')} value={save.combatPoints} />
            <Stat label={t('profile.distance')} value={t('profile.km', { n: (save.distance / 1000).toFixed(1) })} />
            <Stat label={t('res.combatPts')} value={`🎯 ${save.hits}`} />
          </div>
        </section>

        {/* ---- perks */}
        <section>
          <h2 className="font-display text-lg uppercase tracking-wider text-white/80">
            {t('profile.perks')} <span className="text-amber-300">{save.perks.length}/{PERK_SLOTS}</span>
          </h2>
          <p className="mb-3 text-sm text-white/60">{t('profile.perksHint', { n: PERK_SLOTS })}</p>
          {perkNote && <p className="mb-3 rounded-2xl bg-amber-400/15 px-4 py-2 text-sm font-bold text-amber-200 ring-1 ring-amber-300/40">{t('profile.perksFull', { n: PERK_SLOTS })}</p>}
          <div className="grid gap-3 lg:grid-cols-2">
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
                        onClick={() => togglePerk(p.id)}
                        className={`rounded-xl px-2.5 py-2 text-left ring-2 transition ${on ? 'bg-pink-500/25 ring-pink-400' : 'bg-white/5 ring-white/10 hover:bg-white/10'}`}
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

        <Controls save={save} update={update} />

        {/* ---- the last matches */}
        <section>
          <h2 className="mb-3 font-display text-lg uppercase tracking-wider text-white/80">{t('profile.history')}</h2>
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
                  <span className="font-display">{t('res.place', { n: h.place })}<span className="text-white/45">/{h.total}</span></span>
                  <span className="w-20 text-right font-display text-amber-300">⭐ {h.score}</span>
                  <span className="w-24 text-right text-xs font-bold text-emerald-300">{t('res.xp', { n: h.xp })}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </ScreenShell>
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
        <p className="mb-3 animate-pulse rounded-2xl bg-pink-500/20 px-4 py-2 text-sm font-bold ring-1 ring-pink-400/50">
          {t(`ctl.${wait.action}` as TKey)}: {wait.kind === 'key' ? t('profile.pressKey') : noPad ? t('profile.noPad') : t('profile.pressButton')}
        </p>
      )}
      <div className="panel overflow-hidden">
        <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 border-b border-white/10 px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-white/50">
          <span />
          <span className="w-32 text-center">⌨️ {t('profile.keyboard')}</span>
          <span className="w-24 text-center">🎮 {t('profile.gamepad')}</span>
        </div>
        {ACTIONS.map((a, i) => {
          const keyOn = wait?.kind === 'key' && wait.action === a;
          const padOn = wait?.kind === 'pad' && wait.action === a;
          return (
            <div key={a} className={`grid grid-cols-[1fr_auto_auto] items-center gap-x-3 px-4 py-1.5 text-sm ${i % 2 ? 'bg-white/[0.03]' : ''}`}>
              <span className="font-bold">{t(`ctl.${a}` as TKey)}</span>
              <button
                onClick={() => setWait({ kind: 'key', action: a })}
                className={`w-32 rounded-xl px-2 py-1 text-center font-mono text-xs ring-1 transition ${keyOn ? 'bg-pink-500/40 ring-pink-300' : 'bg-white/10 ring-white/15 hover:bg-white/15'}`}
              >
                {keyOn ? '…' : b.keys[a].length ? b.keys[a].map(keyLabel).join(' / ') : '—'}
              </button>
              <button
                onClick={() => setWait({ kind: 'pad', action: a })}
                className={`w-24 rounded-xl px-2 py-1 text-center font-mono text-xs ring-1 transition ${padOn ? 'bg-pink-500/40 ring-pink-300' : 'bg-white/10 ring-white/15 hover:bg-white/15'}`}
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
