/**
 * Cuts a photo from the device for the profile: the player moves and zooms it behind a round window;
 * what is inside is saved as a small square picture (it is shown round everywhere). The file never
 * leaves the device here.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from './ui';
import Icon from './Icon';
import { PHOTO_MAX, PHOTO_PX, isPhotoData } from '../data/profileLook';
import { t } from '../i18n';

/** the edge of the round window on the screen (CSS pixels) and the sharpness it is drawn with */
const VIEW = 264;
const RES = 2;
/** large photos are made smaller once, so that moving them stays smooth */
const WORK_PX = 1600;
const ZOOM_MAX = 5;

/** the picture in a file, upright (browsers turn it the way the camera says) and not larger than needed */
async function readPhoto(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, WORK_PX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d')!;
    g.fillStyle = '#12101f';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface View {
  /** centre of the window in the photo (its pixels, after the turn) and how many times it is enlarged */
  x: number;
  y: number;
  zoom: number;
  /** quarter turns */
  turn: number;
}

export default function PhotoEditor({ file, onSave, onClose }: { file: File; onSave: (data: string) => void; onClose: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [bad, setBad] = useState(false);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1, turn: 0 });

  useEffect(() => {
    let alive = true;
    readPhoto(file).then(
      (c) => {
        if (!alive) return;
        setPhoto(c);
        setView({ x: c.width / 2, y: c.height / 2, zoom: 1, turn: 0 });
      },
      () => alive && setBad(true),
    );
    return () => {
      alive = false;
    };
  }, [file]);

  /** size of the photo after its turn; edge of the window in its pixels */
  const dims = useCallback((v: View) => {
    const w = photo?.width ?? 1;
    const h = photo?.height ?? 1;
    const [tw, th] = v.turn % 2 ? [h, w] : [w, h];
    return { tw, th, edge: Math.min(tw, th) / v.zoom };
  }, [photo]);

  /** the window never leaves the photo */
  const hold = useCallback((v: View): View => {
    const zoom = Math.max(1, Math.min(ZOOM_MAX, v.zoom));
    const { tw, th, edge } = dims({ ...v, zoom });
    return { ...v, zoom, x: Math.max(edge / 2, Math.min(tw - edge / 2, v.x)), y: Math.max(edge / 2, Math.min(th - edge / 2, v.y)) };
  }, [dims]);

  const paint = useCallback((g: CanvasRenderingContext2D, px: number, v: View) => {
    if (!photo) return;
    const { tw, th, edge } = dims(v);
    const k = px / edge;
    g.save();
    g.fillStyle = '#12101f';
    g.fillRect(0, 0, px, px);
    g.imageSmoothingQuality = 'high';
    g.translate(px / 2 - (v.x - tw / 2) * k, px / 2 - (v.y - th / 2) * k);
    g.rotate((v.turn * Math.PI) / 2);
    g.scale(k, k);
    g.drawImage(photo, -photo.width / 2, -photo.height / 2);
    g.restore();
  }, [photo, dims]);

  useEffect(() => {
    const g = canvas.current?.getContext('2d');
    if (g) paint(g, VIEW * RES, view);
  }, [paint, view]);

  // moving with the mouse or a finger, zooming with the wheel or two fingers
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const spread = () => {
    const [a, b] = [...fingers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const move = (e: React.PointerEvent) => {
    const f = fingers.current.get(e.pointerId);
    if (!f) return;
    const before = spread();
    const dx = (e.clientX - f.x) / fingers.current.size;
    const dy = (e.clientY - f.y) / fingers.current.size;
    f.x = e.clientX;
    f.y = e.clientY;
    const after = spread();
    const box = canvas.current!.clientWidth;
    setView((v) => {
      const { edge } = dims(v);
      return hold({ ...v, x: v.x - (dx * edge) / box, y: v.y - (dy * edge) / box, zoom: before && after ? (v.zoom * after) / before : v.zoom });
    });
  };
  const up = (e: React.PointerEvent) => fingers.current.delete(e.pointerId);

  // the page must not scroll under the wheel: React's own listener cannot stop that
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) => hold({ ...v, zoom: v.zoom * Math.exp(-e.deltaY * 0.0015) }));
    };
    c.addEventListener('wheel', onWheel, { passive: false });
    return () => c.removeEventListener('wheel', onWheel);
  }, [hold]);

  const turn = () =>
    setView((v) => {
      const { tw, th } = dims(v);
      // the same spot of the photo stays in the middle
      return hold({ ...v, turn: (v.turn + 1) % 4, x: th / 2 - (v.y - th / 2), y: tw / 2 + (v.x - tw / 2) });
    });

  const save = () => {
    const c = document.createElement('canvas');
    c.width = c.height = PHOTO_PX;
    const g = c.getContext('2d');
    if (!g) return setBad(true);
    paint(g, PHOTO_PX, view);
    // as good as fits into the size that travels through a LAN room
    for (const type of ['image/webp', 'image/jpeg'])
      for (let q = 0.9; q > 0.25; q -= 0.1) {
        const data = c.toDataURL(type, q);
        if (data.startsWith(`data:${type}`) && data.length <= PHOTO_MAX && isPhotoData(data)) return onSave(data);
      }
    setBad(true);
  };

  return (
    <Modal onClose={onClose} label={t('profile.photo')} className="max-w-sm space-y-4 p-5 text-center">
      <h2 className="font-display text-2xl">{t('profile.crop')}</h2>
      {bad ? (
        <p className="rounded-2xl bg-rose-500/15 px-4 py-6 text-sm font-bold text-rose-100 ring-1 ring-rose-400/40">{t('profile.photoBad')}</p>
      ) : (
        <>
          <div className="relative mx-auto overflow-hidden rounded-3xl bg-black/50" style={{ width: VIEW, height: VIEW }}>
            <canvas
              ref={canvas}
              width={VIEW * RES}
              height={VIEW * RES}
              data-photo-crop
              className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              }}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
            />
            {/* what falls outside of the circle is dark */}
            <div className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_200px_rgba(10,7,26,.72)] ring-2 ring-white/90" />
            {!photo && <div className="absolute inset-0 m-auto h-10 w-10 animate-spin rounded-full border-4 border-white/15 border-t-pink-400" />}
          </div>
          <p className="text-xs text-white/60">{t('profile.cropHint')}</p>
          <div className="flex items-center gap-3">
            <span className="text-white/70">
              <Icon id="zoom" />
            </span>
            <input
              type="range"
              min={1}
              max={ZOOM_MAX}
              step={0.01}
              value={view.zoom}
              aria-label={t('profile.cropHint')}
              onChange={(e) => {
                const zoom = Number(e.target.value);
                setView((v) => hold({ ...v, zoom }));
              }}
              className="min-w-0 flex-1 accent-pink-500"
            />
            <button onClick={turn} className="btn-ghost !px-3 !py-1.5 text-sm">
              ↻ {t('profile.turn')}
            </button>
          </div>
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={onClose} className="btn-ghost !px-3 !py-2.5 text-sm">
          {t('mp.cancel')}
        </button>
        <button onClick={save} disabled={!photo || bad} className="btn-primary !px-3 !py-2.5 !text-sm">
          {t('profile.savePhoto')}
        </button>
      </div>
    </Modal>
  );
}
