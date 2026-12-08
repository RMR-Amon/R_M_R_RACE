/**
 * Which rows of the race standings the HUD shows. Small fields show everybody; big ones (up to
 * NET.MAX_PLAYERS cars) show the leaders and the player's neighbourhood, so the panel never covers
 * half the screen.
 */
const STANDINGS_ROWS = 8;
const STANDINGS_TOP = 3;

/** indices of the rows to show, in order; -1 marks a gap ("⋯") */
export function standingsWindow(count: number, playerIndex: number, rows = STANDINGS_ROWS, top = STANDINGS_TOP): number[] {
  if (count <= rows) return Array.from({ length: count }, (_, i) => i);
  const span = rows - top;
  // centred on the player, kept inside the list and below the leaders
  const from = Math.max(top, Math.min(count - span, (playerIndex < 0 ? top : playerIndex) - Math.floor(span / 2)));
  const out: number[] = [];
  for (let i = 0; i < top; i++) out.push(i);
  if (from > top) out.push(-1);
  for (let i = from; i < from + span; i++) out.push(i);
  return out;
}
