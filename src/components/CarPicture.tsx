import type { CSSProperties, ReactNode } from 'react';
import { useCarThumb } from './carThumbs';
import type { CarDef } from '../game/types';

const BODY_ICON: Record<string, string> = { f1: '🏎️', gt: '🏁', proto: '⏱️', rally: '🌲', hyper: '🚀' };

/** the colour plate behind a car picture (also shown alone while the picture is being drawn) */
export const plateOf = (car: CarDef) => `radial-gradient(circle at 50% 70%, ${car.color}55, ${car.accent}22 55%, #0b0f17 100%)`;

/**
 * The car's own 3D model as a picture (carThumbs.ts), in its paint job. While the picture is being
 * drawn the box shows the car's colours and its class icon. `fit` decides whether the picture fills
 * the box (cards) or keeps all of the car in view (a car standing on a backdrop).
 */
export function CarPicture({
  car,
  className = '',
  backdrop,
  fit = 'cover',
  imgClassName = '',
  children,
}: {
  car: CarDef;
  className?: string;
  /** a CSS background behind the car; the colour plate when not given */
  backdrop?: string;
  fit?: 'cover' | 'contain';
  imgClassName?: string;
  children?: ReactNode;
}) {
  const url = useCarThumb(car);
  const style: CSSProperties = { background: backdrop ?? plateOf(car) };
  return (
    <div className={`relative overflow-hidden ${className}`} style={style}>
      {url ? (
        <img
          src={url}
          alt={car.name}
          draggable={false}
          className={`relative h-full w-full animate-fadeIn ${fit === 'cover' ? 'object-cover' : 'object-contain'} ${imgClassName}`}
        />
      ) : (
        <div className="flex h-full items-center justify-center text-3xl opacity-70 drop-shadow">{BODY_ICON[car.body] ?? '🚗'}</div>
      )}
      {children}
    </div>
  );
}
