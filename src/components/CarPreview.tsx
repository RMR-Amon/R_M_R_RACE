import { useEffect, useRef, useState } from 'react';
import { nextFrame } from '../game/frame';
import { useCarThumb } from './carThumbs';
import { showroom, showroomOpen } from './showroom';
import type { CarDef, DriverLook, Quality } from '../game/types';

interface Props {
  car: CarDef;
  /** driver shown in the seat (car view) or standing on the turntable (driver view) */
  driver?: DriverLook;
  view?: 'car' | 'driver';
  helmet?: boolean;
  /** driver view: 0 = from head to foot, 1 = only the head */
  zoom?: number;
  quality?: Quality;
  className?: string;
  /** auto-rotation speed (rad/s) */
  spin?: number;
}

/** The turntable of the garage (showroom.ts) in its place on the page. Until it is ready the car's picture stands there */
export default function CarPreview({ car, driver, view = 'car', helmet = false, zoom = 0, quality = 'high', className = '', spin = 0.6 }: Props) {
  const host = useRef<HTMLDivElement>(null);

  const [room, setRoom] = useState<ReturnType<typeof showroom> | null>(() => (showroomOpen() ? showroom() : null));
  const [drawn, setDrawn] = useState(() => !!room?.drawn);
  const picture = useCarThumb(car);

  // opened before the game had time to prepare it: the page first, opening it takes a moment
  useEffect(() => {
    if (room) return;
    let left = false;
    void nextFrame().then(() => !left && setRoom(showroom()));
    return () => {
      left = true;
    };
  }, [room]);

  useEffect(() => {
    const el = host.current!;
    room?.attach(el);
    return () => room?.detach(el);
  }, [room]);

  // a new model only when what is shown actually changes
  const lookKey = driver ? JSON.stringify(driver) : '';
  useEffect(() => {
    if (!room) return;
    room.spin = spin;
    void room.show({ car, driver, view, helmet, zoom, quality }).then(() => setDrawn(room.drawn));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, car.id, car.color, car.accent, lookKey, view, helmet, zoom, quality, spin]);

  return (
    <div className={`touch-none ${className}`}>
      <div className="relative h-full w-full">
        <div ref={host} className="absolute inset-0" />
        {view === 'car' && picture && (
          <img src={picture} alt="" draggable={false} className={`pointer-events-none absolute inset-0 m-auto w-3/5 max-w-md transition-opacity duration-300 ${drawn ? 'opacity-0' : ''}`} />
        )}
      </div>
    </div>
  );
}
