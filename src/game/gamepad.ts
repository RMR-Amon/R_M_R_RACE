/**
 * Gamepads are read only after the browser has announced one: 'gamepadconnected' fires when a pad is
 * plugged in or, if it already was, when one of its buttons is first pressed on this page. With no
 * pad nothing is polled. Chromium warns on every navigator.getGamepads() call in a page served over
 * plain http (a LAN guest opens http://192.168.x.x), and polling it every frame for nobody is waste.
 */
const pads = new Set<number>();

if (typeof window !== 'undefined') {
  // registered when the app loads, so a pad that wakes up in the menus is already known in the race
  window.addEventListener('gamepadconnected', (e) => pads.add(e.gamepad.index));
  window.addEventListener('gamepaddisconnected', (e) => pads.delete(e.gamepad.index));
}

/** the first connected gamepad, or null (without calling the Gamepad API when none was announced) */
export function firstGamepad(): Gamepad | null {
  if (!pads.size || typeof navigator === 'undefined' || !navigator.getGamepads) return null;
  return Array.from(navigator.getGamepads()).find((p) => p && p.connected) ?? null;
}
