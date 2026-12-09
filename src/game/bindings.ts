/**
 * Controls: what every key and gamepad button does. Players can change the keyboard keys and the
 * gamepad buttons in the settings; the bindings are saved with the profile.
 */

export const ACTIONS = [
  'throttle', 'brake', 'left', 'right', 'drift',
  'use', 'useFwd', 'useBack', 'slotPrev', 'slotNext', 'flip', 'slot1', 'slot2', 'slot3',
  'pause', 'mirrors',
] as const;
export type Action = (typeof ACTIONS)[number];

/** keyboard: KeyboardEvent.code values (the physical key, so any keyboard layout works) */
export type KeyBindings = Record<Action, string[]>;
/** gamepad (standard mapping): button index per action, -1 = none */
export type PadBindings = Record<Action, number>;

export interface Bindings {
  keys: KeyBindings;
  pad: PadBindings;
}

export const DEFAULT_BINDINGS: Bindings = {
  keys: {
    throttle: ['KeyW'],
    brake: ['KeyS'],
    left: ['KeyA'],
    right: ['KeyD'],
    drift: ['ShiftLeft', 'ShiftRight'],
    use: ['Space'],
    useFwd: ['ArrowUp'],
    useBack: ['ArrowDown'],
    slotPrev: ['KeyQ', 'ArrowLeft'],
    slotNext: ['KeyE', 'ArrowRight'],
    flip: ['KeyF'],
    slot1: ['Digit1'],
    slot2: ['Digit2'],
    slot3: ['Digit3'],
    pause: ['Escape', 'KeyP'],
    mirrors: ['KeyM'],
  },
  // standard gamepad: 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back, 9 Start, 12–15 d-pad
  pad: {
    throttle: 7,
    brake: 6,
    left: 14,
    right: 15,
    drift: 2,
    use: 0,
    useFwd: 12,
    useBack: 13,
    slotPrev: 4,
    slotNext: 5,
    flip: 1,
    slot1: -1,
    slot2: -1,
    slot3: -1,
    pause: 9,
    mirrors: 3,
  },
};

const isCode = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9]{1,24}$/.test(v);

/** a saved set of bindings, repaired: unknown actions dropped, missing ones back to the default */
export function cleanBindings(v: unknown): Bindings {
  const src = (v && typeof v === 'object' ? v : {}) as Partial<Bindings>;
  const keys = {} as KeyBindings;
  const pad = {} as PadBindings;
  for (const a of ACTIONS) {
    const k = (src.keys as Partial<KeyBindings> | undefined)?.[a];
    keys[a] = Array.isArray(k) ? k.filter(isCode).slice(0, 3) : [...DEFAULT_BINDINGS.keys[a]];
    const b = (src.pad as Partial<PadBindings> | undefined)?.[a];
    pad[a] = typeof b === 'number' && Number.isInteger(b) && b >= -1 && b < 32 ? b : DEFAULT_BINDINGS.pad[a];
  }
  return { keys, pad };
}

/** binds `code` to `action` only (a key does one thing: it is taken away from any other action) */
export function bindKey(b: Bindings, action: Action, code: string): Bindings {
  const keys = { ...b.keys };
  for (const a of ACTIONS) keys[a] = keys[a].filter((c) => c !== code);
  keys[action] = [code, ...keys[action].filter((c) => c !== code)].slice(0, 2);
  return { ...b, keys };
}

export function bindPad(b: Bindings, action: Action, button: number): Bindings {
  const pad = { ...b.pad };
  for (const a of ACTIONS) if (pad[a] === button) pad[a] = -1;
  pad[action] = button;
  return { ...b, pad };
}

/** a readable name for a key code ("KeyQ" → "Q", "ArrowUp" → "↑") */
export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const named: Record<string, string> = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'R-Shift',
    ControlLeft: 'Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'Alt', AltRight: 'R-Alt', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', Backspace: '⌫',
  };
  return named[code] ?? code;
}

const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'D↑', 'D↓', 'D←', 'D→', 'Home'];
export const padLabel = (i: number) => (i < 0 ? '—' : PAD_NAMES[i] ?? `#${i}`);
