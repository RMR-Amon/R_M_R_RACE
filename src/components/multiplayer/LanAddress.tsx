import { useMemo, useState } from 'react';
import Icon from '../Icon';
import { qrMatrix } from '../../net/qr';
import { t } from '../../i18n';

/** clipboard API needs a secure context — on http://192.168.x.x the classic way still works */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (window.isSecureContext && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const el = document.createElement('textarea');
  el.value = text;
  el.setAttribute('readonly', '');
  // must be selectable although the page disables selection
  el.style.cssText = 'position:fixed;left:0;top:0;opacity:0;user-select:text;-webkit-user-select:text';
  document.body.appendChild(el);
  el.focus();
  el.select();
  el.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  el.remove();
  return ok;
}

function QrCode({ text }: { text: string }) {
  const m = useMemo(() => qrMatrix(text), [text]);
  if (!m) return null;
  const q = 4;
  const n = m.length + q * 2;
  let d = '';
  m.forEach((row, r) => row.forEach((on, c) => on && (d += `M${c + q} ${r + q}h1v1h-1z`)));
  return (
    <svg viewBox={`0 0 ${n} ${n}`} className="h-auto w-full max-w-[220px] rounded-xl bg-white" shapeRendering="crispEdges" role="img" aria-label={text}>
      <path d={d} fill="#000" />
    </svg>
  );
}

/** the address players open in their browser: big, copyable, with a QR code for phones */
export function LanAddress({ address }: { address: string }) {
  const url = `http://${address}`;
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no');
  const [qr, setQr] = useState(false);
  const copy = async () => {
    setCopied((await copyText(url)) ? 'yes' : 'failed');
    window.setTimeout(() => setCopied('no'), 2000);
  };
  return (
    <div className="space-y-2">
      <code className="block select-text break-all rounded-xl bg-black/40 px-3 py-2.5 text-center font-mono text-base text-amber-200 ring-1 ring-white/15">{url}</code>
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => void copy()} className="btn-ghost !px-2 !py-2 !text-xs">
          <Icon id={copied === 'yes' ? 'check' : 'copy'} className="h-4 w-4" /> {copied === 'yes' ? t('mp.copied') : copied === 'failed' ? t('mp.copyFailed') : t('mp.copy')}
        </button>
        <button onClick={() => setQr((v) => !v)} className="btn-ghost !px-2 !py-2 !text-xs" aria-expanded={qr}>
          <Icon id="phone" className="h-4 w-4" /> {qr ? t('mp.qrHide') : t('mp.qr')}
        </button>
      </div>
      {qr && (
        <div className="grid animate-slideUp justify-items-center pt-1 text-center">
          <QrCode text={`${url}/`} />
          <p className="mt-2 max-w-xs text-xs text-white/55">{t('mp.qrHint')}</p>
        </div>
      )}
    </div>
  );
}
