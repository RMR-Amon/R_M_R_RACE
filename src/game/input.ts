import { DEFAULT_BINDINGS, type Action, type Bindings } from './bindings';
import { firstGamepad } from './gamepad';

/** which way an ability goes: forward (the default) or backward */
export type FireDir = 1 | -1;

/** combat commands from the keyboard, a gamepad or the touch buttons, handled once by the engine */
export type CombatCommand =
  | { k: 'use'; dir: FireDir | 0 } // 0 = in the direction currently selected
  | { k: 'slot'; i: number }
  | { k: 'prev' }
  | { k: 'next' }
  | { k: 'flip' };

/**
 * Unified keyboard + gamepad + touch input. Keys and gamepad buttons come from the player's bindings
 * (bindings.ts). Default keyboard: W A S D drive, Shift drifts, Q / E (← / →) switch the slot,
 * F turns the direction around, Space uses the selected slot, ↑ / ↓ use it forward / backward at once.
 */
export class Input {
  /** analog steering from touch (-1..1, the steering wheel), overrides keys when non-zero */
  touchSteer = 0;
  private keys = new Set<string>();
  private commands: CombatCommand[] = [];
  private bindings: Bindings = DEFAULT_BINDINGS;
  /** key code → action (rebuilt when the bindings change) */
  private byKey = new Map<string, Action>();
  /** gamepad: analog values and buttons held at the last poll */
  private pad = { steer: 0, throttle: 0, brake: 0, drift: false, held: new Set<number>(), active: false };
  onPause: (() => void) | null = null;
  onMirrors: (() => void) | null = null;

  constructor(bindings?: Bindings) {
    this.setBindings(bindings ?? DEFAULT_BINDINGS);
  }

  setBindings(b: Bindings) {
    this.bindings = b;
    this.byKey.clear();
    for (const [action, codes] of Object.entries(b.keys) as [Action, string[]][]) for (const c of codes) this.byKey.set(c, action);
  }

  private act(a: Action) {
    switch (a) {
      case 'use':
        this.commands.push({ k: 'use', dir: 0 });
        break;
      case 'useFwd':
        this.commands.push({ k: 'use', dir: 1 });
        break;
      case 'useBack':
        this.commands.push({ k: 'use', dir: -1 });
        break;
      case 'slotPrev':
        this.commands.push({ k: 'prev' });
        break;
      case 'slotNext':
        this.commands.push({ k: 'next' });
        break;
      case 'flip':
        this.commands.push({ k: 'flip' });
        break;
      case 'slot1':
      case 'slot2':
      case 'slot3':
        this.commands.push({ k: 'slot', i: Number(a.slice(4)) - 1 });
        break;
      case 'pause':
        this.onPause?.();
        break;
      case 'mirrors':
        this.onMirrors?.();
        break;
      default:
        break;
    }
  }

  private onDown = (e: KeyboardEvent) => {
    const a = this.byKey.get(e.code);
    if (a || ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if (a) this.act(a);
  };
  private onUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };
  private onBlur = () => {
    this.keys.clear();
  };

  private held(a: Action) {
    for (const c of this.bindings.keys[a]) if (this.keys.has(c)) return true;
    return false;
  }

  /** reads the first connected gamepad (called once per frame by the engine) */
  pollGamepad() {
    const gp = firstGamepad();
    const pad = this.pad;
    if (!gp) {
      pad.active = false;
      pad.steer = pad.throttle = pad.brake = 0;
      pad.drift = false;
      pad.held.clear();
      return;
    }
    const b = this.bindings.pad;
    const val = (i: number) => (i >= 0 && gp.buttons[i] ? gp.buttons[i].value || (gp.buttons[i].pressed ? 1 : 0) : 0);
    const x = gp.axes[0] ?? 0;
    const stick = Math.abs(x) < 0.15 ? 0 : (x - Math.sign(x) * 0.15) / 0.85;
    pad.steer = Math.max(-1, Math.min(1, stick + val(b.right) - val(b.left)));
    pad.throttle = val(b.throttle);
    pad.brake = val(b.brake);
    pad.drift = val(b.drift) > 0.5;
    // buttons fire their action once when pressed
    const now = new Set<number>();
    gp.buttons.forEach((btn, i) => {
      if (btn.pressed) now.add(i);
    });
    for (const i of now) {
      if (pad.held.has(i)) continue;
      for (const [action, button] of Object.entries(b) as [Action, number][]) {
        if (button === i && !['throttle', 'brake', 'left', 'right', 'drift'].includes(action)) this.act(action);
      }
    }
    pad.held = now;
    pad.active = pad.active || now.size > 0 || stick !== 0;
  }

  /** touch buttons write directly */
  touch = { left: false, right: false, gas: false, brake: false };

  /** a touch / HUD button: use the selected slot (forward, backward or in the selected direction) */
  fire(dir: FireDir | 0 = 0) {
    this.commands.push({ k: 'use', dir });
  }

  selectSlot(i: number) {
    this.commands.push({ k: 'slot', i });
  }

  flip() {
    this.commands.push({ k: 'flip' });
  }

  /** the commands given since the last call */
  consumeCommands(): CombatCommand[] {
    if (!this.commands.length) return NONE;
    const c = this.commands;
    this.commands = [];
    return c;
  }

  /** any "use" since the last call (the intro is skipped with it) */
  consumeAny(): boolean {
    const any = this.commands.some((c) => c.k === 'use');
    this.commands = [];
    return any;
  }

  get steer() {
    if (this.touchSteer !== 0) return this.touchSteer;
    const l = this.held('left') || this.touch.left;
    const r = this.held('right') || this.touch.right;
    const keys = (r ? 1 : 0) - (l ? 1 : 0);
    return keys || this.pad.steer;
  }
  get throttle() {
    return this.held('throttle') || this.touch.gas ? 1 : this.pad.throttle > 0.1 ? this.pad.throttle : 0;
  }
  /** touch has no drift button: holding the brake while steering slides the car (a handbrake turn) */
  get drift() {
    const touchSteering = this.touch.left || this.touch.right || Math.abs(this.touchSteer) > 0.25;
    return this.held('drift') || this.pad.drift || (this.touch.brake && touchSteering);
  }
  get brake() {
    return this.held('brake') || this.touch.brake ? 1 : this.pad.brake > 0.1 ? this.pad.brake : 0;
  }
  /** a gamepad has been used in this race (the HUD shows its button names) */
  get gamepad() {
    return this.pad.active;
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

const NONE: CombatCommand[] = [];
