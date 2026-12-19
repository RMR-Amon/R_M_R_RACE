/**
 * The rating (src/data/rating.ts, server/ratingCore.ts): the rules without a server, and the same questions
 * asked over HTTP to whoever keeps a rating, the LAN server (lanTest.ts) and the online service
 * (cloudflare/test/onlineTest.ts).
 */
import crypto from 'node:crypto';
import { CARS } from '../../src/data/cars';
import { RACE_MAPS } from '../../src/data/maps';
import { STORY } from '../../src/data/story';
import {
  BATTLE_MINUTES,
  LEAGUES,
  PAR_LAP,
  RATED_LEVELS,
  TIERS,
  bestOf,
  boardId,
  cleanRecords,
  cleanRun,
  goalOf,
  improvements,
  isBetter,
  isTime,
  lapText,
  leagueOf,
  nextTier,
  parseBoard,
  pointsOf,
  storyBoard,
  tierOf,
  totalPoints,
  withRuns,
  type Run,
} from '../../src/data/rating';
import { ratingId, type BoardPage, type MinePage, type SubmitReply } from '../../src/net/ratingApi';

type Check = (name: string, ok: boolean, info?: string) => void;

const CAR_IDS = CARS.map((c) => c.id);

/** every board there is */
const boards = () => [
  ...RACE_MAPS.flatMap((m) => [...RATED_LEVELS, 'any' as const].flatMap((l) => [boardId('race', m.id, l), boardId('combat', m.id, l)])),
  ...BATTLE_MINUTES.flatMap((n) => [...RATED_LEVELS, 'any' as const].map((l) => boardId('battle', n, l))),
  ...STORY.map((l) => storyBoard(l.n)),
  storyBoard('all'),
];

export function testRatingRules(check: Check) {
  console.log('\n[rating] Boards, medals, points');
  check('every map has a par lap', RACE_MAPS.every((m) => PAR_LAP[m.id] > 30) && Object.keys(PAR_LAP).length === RACE_MAPS.length);
  const all = boards();
  check('every board has a name that is understood', all.every((b) => parseBoard(b) !== null), `${all.length} boards`);
  const wrong = ['', 'race', 'race/tashkent', 'race/nowhere/easy', 'race/tashkent/easy/x', 'race/tashkent/insane', 'battle/0/easy', 'battle/11/easy', 'battle/03/easy', 'story/0', 'story/101', 'story/1/easy', 'combat//easy', 'x'.repeat(50), 7, null];
  check('a wrong name is not', wrong.every((b) => parseBoard(b) === null));
  const medals = all.filter((id) => {
    const b = parseBoard(id)!;
    return TIERS.some((tier, i) => {
      const goal = goalOf(b, tier);
      if (goal === null) return i !== 0;
      const worse = isTime(b) ? goal + 1 : goal - 1;
      return tierOf(b, goal) !== tier || (worse > 0 && tierOf(b, worse) === tier) || nextTier(b, worse)?.tier !== tier;
    });
  });
  check('a medal starts exactly at the value the page shows for it', medals.length === 0, medals.slice(0, 3).join(' '));
  const growing = all.every((id) => {
    const b = parseBoard(id)!;
    const goals = TIERS.slice(1).map((x) => goalOf(b, x)!);
    return goals.every((g, i) => i === 0 || isBetter(b, g, goals[i - 1])) && goals.every((g, i) => i === 0 || pointsOf(b, g) >= pointsOf(b, goals[i - 1]));
  });
  check('better medals ask for more and bring more points', growing);
  check('stronger opponents make the same lap worth more', pointsOf(parseBoard('race/tokyo/impossible')!, 60_000) > pointsOf(parseBoard('race/tokyo/easy')!, 60_000));
  check('a map counts once in a mode, with its best result', totalPoints([['race/tokyo/easy', { v: 60_000 }], ['race/tokyo/hard', { v: 60_000 }]]) === pointsOf(parseBoard('race/tokyo/hard')!, 60_000));
  check('leagues follow each other', LEAGUES.every((l, i) => leagueOf(l.from).id === l.id && (i === 0 || leagueOf(l.from - 1).id === LEAGUES[i - 1].id)));
  check('times are written to the thousandth', lapText(61_234) === '1:01.234' && lapText(49_050) === '0:49.050');

  const now = Date.now();
  const ok = (b: string, v: unknown, more: object = {}) => cleanRun({ b, v, at: now - 1000, ...more }, now, CAR_IDS);
  check('a likely result is taken as it is', ok('race/tashkent/hard', 55_123, { car: CAR_IDS[0], s: 'winter', n: 3 })?.v === 55_123);
  check('a lap no car can drive is refused', ok('race/tashkent/hard', 9_000) === null && ok('story/10', 5_000) === null);
  check('so are broken values', [NaN, -5, 0, 1.5, Infinity, '50000', null].every((v) => ok('race/tashkent/hard', v) === null) && ok('combat/tokyo/easy', 100_000, { n: 3 }) === null && ok('battle/2/easy', 5000) === null);
  check('the lists of all levels are made by the server alone', ok('race/tashkent/any', 55_000) === null && ok('all', 5) === null);
  check('an unknown car and a time in the future are left out', ok('race/tashkent/hard', 55_000, { car: 'ufo', at: now + 1e9 })?.car === undefined && ok('race/tashkent/hard', 55_000, { at: now + 1e9 })!.at <= now);

  const run = (b: string, v: number): Run => ({ b, v, at: now });
  let mine = withRuns({}, [run('race/tokyo/easy', 60_000), run('combat/tokyo/easy', 20)]);
  check('the first results are new ones', Object.keys(mine).length === 2);
  check('a slower lap and fewer points change nothing', withRuns(mine, [run('race/tokyo/easy', 61_000), run('combat/tokyo/easy', 19)]) === mine);
  const better = improvements(mine, [run('race/tokyo/easy', 59_000), run('combat/tokyo/easy', 21)]);
  check('a faster lap and more points do, and the old result is known', better.length === 2 && better[0].old?.v === 60_000);
  mine = withRuns(mine, [run('race/tokyo/hard', 58_000), run('race/tokyo/mp', 62_000)]);
  check('the best of all levels is found, with its level', bestOf(mine, 'race', 'tokyo', 'any')?.v === 58_000 && bestOf(mine, 'race', 'tokyo', 'any')?.level === 'hard');
  check('a damaged list keeps what is whole', Object.keys(cleanRecords({ 'race/tokyo/easy': { v: 60_000, at: 1 }, 'race/x/easy': { v: 1 }, 'story/5': null, 'battle/3/easy': 'x' }, CAR_IDS)).join() === 'race/tokyo/easy' && Object.keys(cleanRecords('nonsense', CAR_IDS)).length === 0);
}

/** `url`: where the rating answers; `origin`: the website that asks (the online service wants a known one) */
export async function testRatingServer(check: Check, url: string, origin?: string) {
  const headers: Record<string, string> = origin ? { origin } : {};
  const get = async <T>(q: string) => {
    const r = await fetch(url + q, { headers });
    return { status: r.status, cors: r.headers.get('access-control-allow-origin'), d: (await r.json()) as T };
  };
  const board = async (b: string, id = '', n = 50) => (await get<BoardPage>(`?board=${encodeURIComponent(b)}&id=${id}&n=${n}`)).d;
  const post = async (body: unknown) => {
    const r = await fetch(url, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: r.status, d: (await r.json().catch(() => null)) as SubmitReply | null };
  };
  const player = (name: string, looks: object = {}) => {
    const key = crypto.randomBytes(16).toString('hex');
    const who = { name, level: 12, avatar: '🦊', photo: 'driver2', nameStyle: 'fire', cardStyle: 'ocean', glow: 'blue', ...looks };
    return { key, id: ratingId(key), who, send: (...runs: object[]) => post({ key, who, runs: runs.map((r) => ({ at: Date.now() - 60_000, car: 'r35', s: 'summer', n: 3, ...r })) }) };
  };
  // (a map and a level of its own: the server may have results from other tests)
  const b = 'race/coast/hard';
  const order = async () => (await board(b)).rows.map((r) => `${r.name} ${r.v}`).join(', ');

  const alice = player('Alice');
  const bob = player('Bob');
  const a1 = await alice.send({ b, v: 70_000 });
  check('the first result on a board is the first place', a1.status === 200 && a1.d?.places[b]?.place === 1 && a1.d.places[b].before === null && a1.d.id === alice.id, JSON.stringify(a1.d?.places[b]));
  const b1 = await bob.send({ b, v: 69_000, car: 'f2002' });
  check('a faster player stands above', b1.d?.places[b]?.place === 1 && (await order()) === 'Bob 69000, Alice 70000', await order());
  const a2 = await alice.send({ b, v: 68_500 });
  check('a better lap moves its player up, and the reply says from where', a2.d?.places[b]?.before === 2 && a2.d.places[b].place === 1 && a2.d.places[b].total === 2, JSON.stringify(a2.d?.places[b]));
  await alice.send({ b, v: 75_000 });
  check('a slower one changes nothing', (await order()) === 'Alice 68500, Bob 69000', await order());
  await bob.send({ b: 'race/coast/mp', v: 66_000 });
  const any = await board('race/coast/any');
  check('the list of all levels takes the best of each player', any.rows.map((r) => `${r.name} ${r.v}`).join(', ') === 'Bob 66000, Alice 68500', any.rows.map((r) => `${r.name} ${r.v}`).join(', '));
  const row = (await board(b)).rows[1];
  check('a row shows who drove, how and with what', row.name === 'Bob' && row.car === 'f2002' && row.s === 'summer' && row.n === 3 && row.level === 12 && row.nameStyle === 'fire' && row.glow === 'blue' && row.photo === 'driver2');
  check('nobody sees the key of a player', !JSON.stringify(await board(b)).includes(bob.key));
  const sum = await board('all');
  const want = pointsOf(parseBoard('race/coast/mp')!, 66_000);
  check('the overall rating adds up the points', sum.rows.find((r) => r.id === bob.id)?.v === want, `${sum.rows.find((r) => r.id === bob.id)?.v} / ${want}`);

  // points: more is better; the same number of points: who had them first stays in front
  const c = 'combat/coast/hard';
  const cleo = player('Cleo');
  await cleo.send({ b: c, v: 30, at: Date.now() - 9000 });
  await alice.send({ b: c, v: 30, at: Date.now() - 5000 });
  await bob.send({ b: c, v: 31 });
  check('points: more is better, a tie goes to the earlier one', (await board(c)).rows.map((r) => r.name).join() === 'Bob,Cleo,Alice', (await board(c)).rows.map((r) => r.name).join());

  // far down the list
  const many = Array.from({ length: 12 }, (_, i) => player(`Driver ${i + 1}`));
  for (const [i, p] of many.entries()) await p.send({ b, v: 80_000 + i * 100 });
  const far = await board(b, many[11].id, 5);
  check('a short list still knows the place of the one who asks', far.rows.length === 5 && far.total === 14 && far.me?.place === 14 && far.me.name === 'Driver 12', `${far.rows.length} of ${far.total}, me ${far.me?.place}`);
  const mine = (await get<MinePage>(`/mine?id=${bob.id}&level=hard`)).d;
  check('a player sees all their places on a level at once', mine.boards[b]?.place === 2 && mine.boards[c]?.place === 1 && mine.boards['race/coast/mp'] === undefined && mine.boards.all?.place >= 1, JSON.stringify(Object.keys(mine.boards)));

  // a new name in the profile
  alice.who.name = 'Alice the Fast';
  alice.who.level = 13;
  await post({ key: alice.key, who: alice.who, runs: [] });
  check('a new name shows everywhere at once', (await board(b)).rows[0].name === 'Alice the Fast' && (await board('all')).rows.some((r) => r.name === 'Alice the Fast'));

  // what is not taken
  const before = JSON.stringify(await board(b));
  const cheat = await player('Cheater').send({ b, v: 9_000 }, { b: 'all', v: 1e9 }, { b: 'race/coast/any', v: 60_000 }, { b: 'nowhere', v: 1 });
  check('impossible results are left out', cheat.status === 200 && Object.keys(cheat.d!.places).length === 0 && JSON.stringify(await board(b)) === before);
  const refused = [
    await post({ key: alice.key.slice(1), who: alice.who, runs: [] }),
    await post({ key: alice.key, who: { ...alice.who, name: '   ' }, runs: [] }),
    await post({ key: alice.key, who: alice.who, runs: 'all' }),
    await post('{ not json'),
    await post([1, 2, 3]),
  ];
  check('messages without a key, a name or any sense are refused', refused.every((r) => r.status === 400), refused.map((r) => r.status).join(' '));
  check('so are questions about boards that do not exist', (await get('?board=race/nowhere/easy')).status === 400 && (await get('/mine?id=zzz')).status === 400);
  const huge = await fetch(url, { method: 'POST', headers, body: 'x'.repeat(300_000) }).then((r) => r.status, () => 0);
  check('a message that is far too long is not read', huge === 400 || huge === 0, String(huge));
  const sly = player('Own photo', { photo: 'c0123456789abcdef', level: 2, cardStyle: 'vip', glow: 'sun' });
  await sly.send({ b: 'race/coast/easy', v: 70_000 });
  const s = (await board('race/coast/easy')).rows.find((r) => r.id === sly.id);
  check('own photos stay at home, looks that are not open yet are not shown', !!s && s.photo === undefined && s.cardStyle === 'classic' && s.glow === 'none', JSON.stringify(s));
  check('a web page may read the answer', (await get(`?board=${b}`)).cors !== null);
}
