/**
 * The player's name. It lives in the profile and nowhere else: lobbies, races and the rating show it, none
 * of them asks for it. A player without a name is asked once, where others are about to see them.
 */
import { useEffect, useState } from 'react';
import Icon from './Icon';
import { Modal } from './ui';
import { t } from '../i18n';
import { cleanName } from '../net/protocol';
import type { SaveData } from '../store/save';

export const NAME_MAX = 16;
const NAME_MIN = 2;

interface Props {
  save: SaveData;
  update: (fn: (s: SaveData) => SaveData) => void;
}

/** the field with its button: the new name counts when it is saved (button, Enter) */
export function NameEditor({ save, update, onSaved, autoFocus }: Props & { onSaved?: () => void; autoFocus?: boolean }) {
  const [draft, setDraft] = useState(save.netName);
  const [saved, setSaved] = useState(false);
  useEffect(() => setDraft(save.netName), [save.netName]);
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), 1800);
    return () => clearTimeout(timer);
  }, [saved]);
  const name = cleanName(draft, NAME_MAX, '');
  const short = Array.from(name).length < NAME_MIN;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (short) return;
        setDraft(name);
        setSaved(true);
        if (name !== save.netName) update((s) => ({ ...s, netName: name }));
        onSaved?.();
      }}
    >
      <div className="flex gap-2">
        <input
          id="player-name"
          value={draft}
          maxLength={NAME_MAX}
          placeholder={t('mp.defaultName')}
          aria-label={t('profile.name')}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setDraft(e.target.value)}
          className="min-w-0 flex-1 rounded-xl bg-white/10 px-4 py-2.5 font-display text-lg outline-none ring-1 ring-white/15 placeholder:text-white/30 focus:ring-2 focus:ring-brand-400"
        />
        <button type="submit" disabled={short || (name === save.netName && !onSaved)} className="btn-primary shrink-0 !px-4 !py-2 !text-sm">
          {saved ? <Icon id="check" bold /> : t('common.save')}
        </button>
      </div>
      <p className="mt-2 text-xs text-white/50">{t('profile.nameHint', { min: NAME_MIN, max: NAME_MAX })}</p>
    </form>
  );
}

/** asks a player who has no name yet; "later" goes on without one */
export function NamePrompt({ save, update, onClose }: Props & { onClose: () => void }) {
  return (
    <Modal onClose={onClose} label={t('name.title')} className="max-w-md p-6">
      <div className="flex items-center gap-3">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-brand-500/25 text-brand-200 ring-1 ring-brand-400/50">
          <Icon id="user" className="h-6 w-6" />
        </span>
        <div>
          <h2 className="font-display text-2xl uppercase leading-tight">{t('name.title')}</h2>
          <p className="text-sm text-white/65">{t('name.text')}</p>
        </div>
      </div>
      <div className="mt-5">
        <NameEditor save={save} update={update} onSaved={onClose} autoFocus />
      </div>
      <button onClick={onClose} className="mt-3 w-full py-1 text-center text-sm font-bold text-white/50 transition hover:text-white">
        {t('name.later')}
      </button>
    </Modal>
  );
}
