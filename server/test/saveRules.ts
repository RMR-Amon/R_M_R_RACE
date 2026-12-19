/** The save of the game without a browser: what a reload keeps, in the player's game and in the owner's view. */
import { CARS } from '../../src/data/cars';
import { GLOWS } from '../../src/data/profileLook';
import { CHAPTERS, EXAM, nextChapter } from '../../src/data/training';
import { ownerChange, ownerView } from '../../src/store/owner';
import { exportGarage, mergeGarage, readSave, type SaveData } from '../../src/store/save';
import { unsealTransfer } from '../../src/store/secure';
import { check } from './harness';

/** what the browser keeps of a save between two visits */
const reload = (s: SaveData, owner: boolean): SaveData => readSave(JSON.parse(JSON.stringify(s)), owner);

export function testSaves() {
  console.log('\n[save] What a reload keeps');
  const first = CARS[0].id;
  const dear = CARS[20].id;
  const fresh = readSave(null);

  // a player drives what they own
  const player = reload({ ...fresh, owned: [first, CARS[1].id], selectedCar: CARS[1].id }, false);
  check('the chosen car is still chosen after a reload', player.selectedCar === CARS[1].id);
  check('a car that is not owned is not', reload({ ...player, selectedCar: dear }, false).selectedCar === first);

  // the owner's view: every car can be taken, and the pick stays
  const pick = (real: SaveData, car: string) => ownerChange(real, { ...ownerView(real), selectedCar: car });
  let real = pick(fresh, dear);
  for (let i = 0; i < 3; i++) real = reload(real, true);
  check("the owner's chosen car is still chosen after a reload", ownerView(real).selectedCar === dear, ownerView(real).selectedCar);
  check('... and the save behind it still drives a car it owns', real.selectedCar === first && real.owned.length === fresh.owned.length);
  check('... also after the game was opened as a guest in between', ownerView(reload(reload(real, false), true)).selectedCar === dear);
  check('an owned car chosen after that is taken back into the save', ownerView(pick(real, first)).selectedCar === first && pick(real, first).ownerPicks.car === undefined);
  const old = { ...fresh, selectedCar: dear } as Partial<SaveData>;
  delete old.ownerPicks;
  check("a pick saved by version 2.2 is found again", ownerView(readSave(old, true)).selectedCar === dear);
  check('a pick of a car that does not exist is dropped', ownerView(readSave({ ...fresh, ownerPicks: { car: 'nothing' } }, true)).selectedCar === first);

  // the light around the card: only a bought one shines, the owner sees every one
  const light = GLOWS[3].id;
  const lit = reload({ ...fresh, ownedGlows: [light, 'nonsense'], glow: light }, false);
  check('a bought light is still on after a reload', lit.glow === light && lit.ownedGlows.join() === light);
  check('a light that was not bought is not', reload({ ...fresh, glow: 'vip' }, false).glow === '');
  check('the golden light costs 100,000 coins and is the dearest', GLOWS.find((g) => g.id === 'vip')?.price === 100_000 && GLOWS.every((g) => g.price <= 100_000));
  const worn = reload(ownerChange(fresh, { ...ownerView(fresh), glow: 'fire' }), true);
  check("the owner's light stays too, and is not given away", ownerView(worn).glow === 'fire' && worn.glow === '' && worn.ownedGlows.length === 0);

  // the training: which chapters are done
  const learned = reload({ ...fresh, trained: [0, 2] }, false);
  check('finished chapters of the training stay finished', learned.trained.join() === '0,2');
  check('... and nonsense among them is dropped', reload({ ...fresh, trained: [1, 1, 9, -1, 0.5, 'x'] as number[] }, false).trained.join() === '1' && readSave({ ...fresh, trained: 'all' as unknown as number[] }).trained.length === 0);
  check('the training goes on with the first chapter that is not done', nextChapter([]) === 0 && nextChapter(learned.trained) === 1 && nextChapter([0, 1, 2]) === EXAM);
  check('every lesson belongs to one chapter', new Set(CHAPTERS.flatMap((c) => c.lessons)).size === CHAPTERS.reduce((n, c) => n + c.lessons.length, 0));

  // the rating: results and the secret they are sent with
  check('every save has a secret for the rating, and keeps it', /^[0-9a-f]{32}$/.test(fresh.ratingKey) && reload(fresh, false).ratingKey === fresh.ratingKey && readSave(null).ratingKey !== fresh.ratingKey);
  const before = { ...fresh, storyDone: 12 } as Partial<SaveData>;
  delete before.records;
  check('the story of an older save counts for the rating', readSave(before).records['story/all']?.v === 12);
  check("the owner's view does not finish the story for the rating", ownerView(real).storyDone === 100 && reload(ownerChange(real, ownerView(real)), true).records['story/all'] === undefined);
  const lap = { v: 61_000, car: first, s: 'summer' as const, n: 3, at: Date.now() - 1000 };
  const site = { ...fresh, netName: 'Pilot', records: { 'race/tokyo/hard': lap, 'race/miami/hard': lap } };
  const bring = (to: SaveData) => mergeGarage(to, unsealTransfer('garage', decodeURIComponent(exportGarage(site)))!);
  const there = bring(readSave(null));
  check('results travel with the garage to the page of a LAN server', there.records['race/tokyo/hard']?.v === 61_000);
  check('... the same player on every such page, with another secret than in the world rating', there.ratingKey === bring(readSave(null)).ratingKey && there.ratingKey !== site.ratingKey);
  const had = { ...readSave(null), records: { 'race/tokyo/hard': { ...lap, v: 59_000 } } };
  check('a page that has results of its own keeps its player and the better ones', bring(had).ratingKey === had.ratingKey && bring(had).records['race/tokyo/hard'].v === 59_000 && bring(had).records['race/miami/hard'].v === 61_000);
}
