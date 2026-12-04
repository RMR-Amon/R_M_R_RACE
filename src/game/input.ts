/** which way an attack goes: forward (the default) or back at the nearest rival behind */
export type FireDir = 1 | -1;

/**
 * Unified keyboard + touch input state.
 * Keyboard: the car is driven only with W A S D (Shift = drift); the arrows are the weapon keys:
 * ↑ fires forward, ↓ fires backward, Space fires forward too.
 */
export class Input {
  left = false;
  right = false;
  up = false;
  down = false;
  /** analog steering from touch (-1..1, the steering wheel), overrides keys when non-zero */
  touchSteer = 0;
  private fireQueued: FireDir | 0 = 0;
  private keys = new Set<string>();
  onPause: (() => void) | null = null;
  onMirrors: (() => void) | null = null;

  private onDown = (e: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'Space' || e.code === 'ArrowUp') this.fireQueued = 1;
    else if (e.code === 'ArrowDown') this.fireQueued = -1;
    if (e.code === 'Escape' || e.code === 'KeyP') this.onPause?.();
    if (e.code === 'KeyM') this.onMirrors?.();
    this.sync();
  };
  private onUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    this.sync();
  };
  private onBlur = () => {
    this.keys.clear();
    this.sync();
  };

  private sync() {
    const k = this.keys;
    // KeyboardEvent.code is the physical key, so this works with any keyboard layout
    this.left = k.has('KeyA');
    this.right = k.has('KeyD');
    this.up = k.has('KeyW');
    this.down = k.has('KeyS');
    this.driftKey = k.has('ShiftLeft') || k.has('ShiftRight');
  }

  driftKey = false;

  /** touch buttons write directly */
  touch = { left: false, right: false, gas: false, brake: false };

  /** queues an attack; forward unless told otherwise */
  fire(dir: FireDir = 1) {
    this.fireQueued = dir;
  }

  /** the queued attack direction (0 = none) */
  consumeFire(): FireDir | 0 {
    const f = this.fireQueued;
    this.fireQueued = 0;
    return f;
  }

  get steer() {
    if (this.touchSteer !== 0) return this.touchSteer;
    const l = this.left || this.touch.left;
    const r = this.right || this.touch.right;
    return (r ? 1 : 0) - (l ? 1 : 0);
  }
  get throttle() {
    return this.up || this.touch.gas ? 1 : 0;
  }
  /** touch has no drift button: holding the brake while steering slides the car (a handbrake turn) */
  get drift() {
    const touchSteering = this.touch.left || this.touch.right || Math.abs(this.touchSteer) > 0.25;
    return this.driftKey || (this.touch.brake && touchSteering);
  }
  get brake() {
    return this.down || this.touch.brake ? 1 : 0;
  }

  attach() {
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.onBlur);
  }
  detach() {
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
