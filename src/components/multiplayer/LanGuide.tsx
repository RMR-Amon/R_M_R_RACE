import { useState, type ReactNode } from 'react';
import Icon, { type IconId } from '../Icon';
import { Page } from '../ui';
import { NET } from '../../net/config';
import { lanUrl } from '../../net/lanService';
import { t } from '../../i18n';
import { exportGarage, type SaveData } from '../../store/save';
import { openLink, useDesktopRelease } from '../../net/releases';

const LAST_KEY = 'rmr-lan-address';

const lastAddress = () => {
  try {
    return localStorage.getItem(LAST_KEY) ?? '';
  } catch {
    return '';
  }
};

/**
 * Shown when the game was opened from a normal website (Netlify, HTTPS). Such a page cannot see or
 * join LAN rooms, so nothing is searched or faked here: the player opens the organizer's own
 * address, which is an ordinary page navigation.
 */
export function LanGuide({ save }: { save: SaveData }) {
  const [value, setValue] = useState(lastAddress);
  const [bad, setBad] = useState(false);
  const open = () => {
    const url = lanUrl(value);
    if (!url) {
      setBad(true);
      return;
    }
    try {
      localStorage.setItem(LAST_KEY, value.trim());
    } catch {
      /* storage blocked */
    }
    // the LAN page has its own storage: the garage (bought cars, paint, driver) travels along
    window.location.assign(`${url}#rmr-import=${exportGarage(save)}`);
  };
  return (
    <Page width="max-w-4xl" className="space-y-5">
      <section className="panel grid animate-slideUp gap-6 p-5 sm:p-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:items-center">
        <div className="flex items-start gap-4">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-brand-500/25 text-brand-200 ring-1 ring-brand-400/50">
            <Icon id="lan" className="h-8 w-8" />
          </span>
          <div>
            <h2 className="font-display text-xl uppercase leading-tight sm:text-2xl">{t('mp.webTitle')}</h2>
            <p className="mt-1.5 text-sm text-white/65">{t('mp.webText')}</p>
          </div>
        </div>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            open();
          }}
        >
          <label htmlFor="lan-address" className="kicker block">
            {t('mp.webAddress')}
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="lan-address"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setBad(false);
              }}
              placeholder={`192.168.1.100:${NET.HTTP_PORT}`}
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={bad}
              className={`min-w-0 flex-1 rounded-xl bg-white/10 px-4 py-2.5 font-mono text-lg outline-none ring-1 placeholder:text-white/30 focus:ring-2 ${bad ? 'ring-rose-400 focus:ring-rose-400' : 'ring-white/15 focus:ring-brand-400'}`}
            />
            <button type="submit" className="btn-primary" disabled={!value.trim()}>
              {t('mp.webOpen')}
            </button>
          </div>
          {bad && <p className="text-sm text-rose-300">{t('mp.webBad')}</p>}
          <p className="text-xs text-white/50">{t('mp.webOpenHint')}</p>
        </form>
      </section>

      <div className="grid gap-5 sm:grid-cols-2">
        <Guide icon="users" title={t('mp.webPlayers')}>
          <Steps list={[t('mp.webPlayer1'), t('mp.webPlayer2'), t('mp.webPlayer3')]} />
        </Guide>
        <HostSteps />
      </div>
      <p className="text-center text-xs text-white/45">{t('mp.webWhy')}</p>
    </Page>
  );
}

function Guide({ icon, title, children }: { icon: IconId; title: string; children: ReactNode }) {
  return (
    <section className="panel space-y-3.5 p-5 text-sm text-white/70">
      <h3 className="flex items-center gap-2.5 font-display text-base uppercase text-white">
        <Icon id={icon} className="h-6 w-6 text-brand-300" /> {title}
      </h3>
      {children}
    </section>
  );
}

const Steps = ({ list }: { list: ReactNode[] }) => (
  <ol className="space-y-2.5">
    {list.map((x, i) => (
      <li key={i} className="flex gap-3">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-white/10 font-display text-xs text-white">{i + 1}</span>
        <span className="pt-0.5 leading-snug">{x}</span>
      </li>
    ))}
  </ol>
);

/**
 * What the organizer needs: the desktop app when a release is published (one download, the LAN
 * server starts by itself), otherwise the project with Node.js.
 */
function HostSteps() {
  const rel = useDesktopRelease();
  const code = (text: string) => <code className="select-text rounded bg-white/10 px-1.5 py-0.5 font-mono text-white/90">{text}</code>;
  return (
    <Guide icon="crown" title={t('mp.webHost')}>
      {rel.state === 'ready' ? (
        <>
          <button onClick={() => openLink(rel.release.url)} className="btn-primary w-full !py-2.5 !text-sm">
            <Icon id="download" className="h-5 w-5" /> {t('mp.webDownload', { v: rel.release.version })}
            {rel.release.sizeMb > 0 && <span className="opacity-70">· {rel.release.sizeMb} MB</span>}
          </button>
          <Steps list={[t('mp.webApp1'), t('mp.webApp2'), t('mp.webApp3')]} />
          <p className="text-xs text-white/45">{t('mp.webAppNote')}</p>
        </>
      ) : (
        <>
          <Steps
            list={[
              t('mp.webNode1'),
              <>
                {t('mp.webNode2')}
                {rel.state === 'none' && rel.source && (
                  <>
                    {' '}
                    <button onClick={() => openLink(rel.source!)} className="font-bold text-brand-300 underline underline-offset-2">
                      GitHub
                    </button>
                  </>
                )}
              </>,
              <>
                {t('mp.webNode3')} {code('npm install')} → {code('npm start')}
              </>,
              t('mp.webHost3'),
            ]}
          />
          {rel.state === 'none' && <p className="text-xs text-white/45">{t('mp.webNoApp')}</p>}
        </>
      )}
    </Guide>
  );
}
