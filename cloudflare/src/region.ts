/**
 * Where a room should run. Without a hint the platform puts a new room next to whoever asks for it, and
 * that is the matchmaker, which lives near the first player the game ever had. A room belongs next to
 * the player who opens it: everything the players send goes through it.
 */
const CENTRES: [DurableObjectLocationHint, number, number][] = [
  ['wnam', 37, -120],
  ['enam', 40, -77],
  ['sam', -23, -47],
  ['weur', 50, 4],
  ['eeur', 52, 21],
  ['apac', 1, 104],
  ['apac', 35, 139],
  ['oc', -34, 151],
];
/** the cables of these countries run through Eastern Europe, whatever the map says */
const EAST = new Set(['UZ', 'KZ', 'KG', 'TJ', 'TM', 'RU', 'AZ', 'AM', 'GE', 'BY', 'UA', 'MD', 'TR']);

export function regionOf(cf: { country?: unknown; latitude?: unknown; longitude?: unknown } | undefined): DurableObjectLocationHint | '' {
  if (!cf) return '';
  if (typeof cf.country === 'string' && EAST.has(cf.country)) return 'eeur';
  const lat = Number(cf.latitude);
  const lon = Number(cf.longitude);
  if (cf.latitude === undefined || !Number.isFinite(lat) || !Number.isFinite(lon)) return '';
  const r = Math.PI / 180;
  let best: DurableObjectLocationHint | '' = '';
  let most = -2;
  for (const [id, a, o] of CENTRES) {
    const near = Math.sin(lat * r) * Math.sin(a * r) + Math.cos(lat * r) * Math.cos(a * r) * Math.cos((lon - o) * r);
    if (near > most) {
      most = near;
      best = id;
    }
  }
  return best;
}
