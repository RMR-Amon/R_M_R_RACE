import { useCallback, useEffect, useMemo, useState } from 'react';
import { CARS, carId } from '../data/cars';
import { DEFAULT_LOOK } from '../data/cosmetics';
import { detectLang, setLang, type Lang } from '../i18n';
import type { Accessory, Difficulty, DriverLook, Paint, Quality } from '../game/types';
import { cleanPerks, type PerkId } from '../game/combat/config';
import { DEFAULT_BINDINGS, cleanBindings, type Bindings } from '../game/bindings';
import { HISTORY_MAX, type MatchRecord } from '../data/progress';
import { cleanRecords, withRuns, type Records } from '../data/rating';
import { cleanTrained } from '../data/training';
import { GLOWS, isOwnPhoto, isPhotoData, isPhotoId, photoIdOf } from '../data/profileLook';
import { OWNER, cleanPicks, ownerChange, ownerView, type OwnerPicks } from './owner';
import { ownPhoto, setOwnPhoto } from './photo';
import { withStory } from './records';
import { migratePlain, secureGet, secureSet, sealTransfer, unsealTransfer } from './secure';
import { sha256 } from './sha256';

export interface SaveData {
  coins: number;
  owned: string[];
  selectedCar: string;
  muted: boolean;
  /** rear-view camera + side mirrors at the top of the race screen */
  mirrors: boolean;
  wins: number;
  races: number;
  lang: Lang;
  quality: Quality;
  intro: boolean;
  /** the intro film when the game opens (once per visit) */
  siteIntro: boolean;
  difficulty: Difficulty;
  /** custom paint per car id */
  paints: Record<string, Paint>;
  driver: DriverLook;
  ownedAccessories: Accessory[];
  /** highest story level completed (0 = none) */
  storyDone: number;
  /** best finishing place per story level */
  storyBest: Record<number, number>;
  /** name shown to other players in LAN multiplayer */
  netName: string;
  /** phones / tablets: steering with ◀ ▶ buttons or with an on-screen steering wheel */
  touchControls: TouchControlsMode;
  // ---- profile
  /** the player's own id: random, made once on this device, never derived from the name */
  uid: string;
  avatar: string;
  /** photo: one of the game's (PHOTO_IDS), the player's own ("c…", see photo.ts) or '' for the avatar */
  photo: string;
  /** style of the name and of the lobby card (data/profileLook.ts); '' until one is chosen */
  nameStyle: string;
  cardStyle: string;
  /** the light around the player's card (GLOWS; '' = none) and the ones that were bought */
  glow: string;
  ownedGlows: string[];
  xp: number;
  /** metres driven and hits landed in all races */
  distance: number;
  hits: number;
  /** the last matches (newest first) */
  history: MatchRecord[];
  /** perks taken into races (at most PERK_SLOTS, one per ability) */
  perks: PerkId[];
  /** keyboard and gamepad bindings */
  bindings: Bindings;
  /** the player's best results (data/rating.ts) and the secret that makes them theirs in a rating: 32 hex digits */
  records: Records;
  ratingKey: string;
  /** chapters of the training that are done (data/training.ts) */
  trained: number[];
  /** choices made in the owner's view (owner.ts) */
  ownerPicks: OwnerPicks;
}

/** random hex characters, two per byte (crypto random where available) */
function randomHex(bytes: number): string {
  const b = new Uint8Array(bytes);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export type TouchControlsMode = 'arrows' | 'wheel';

/** logical save name — stored under a hashed key, obfuscated and signed (see secure.ts) */
const SAVE_NAME = 'save';
/** the old plain-text key; migrated once and then removed */
const LEGACY_KEY = 'turbo-rush-3d-save-v1';

const isMobile = () =>
  typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0 && Math.min(window.innerWidth, window.innerHeight) < 900;

/** the first free car: every new save owns it */
const FIRST_FREE = (CARS.find((c) => c.price === 0) ?? CARS[0]).id;

const DEFAULT: SaveData = {
  coins: 300,
  owned: CARS.filter((c) => c.price === 0).map((c) => c.id),
  selectedCar: FIRST_FREE,
  muted: false,
  // three extra scene renders per frame are too much for most phones
  mirrors: !isMobile(),
  wins: 0,
  races: 0,
  lang: detectLang(),
  quality: isMobile() ? 'medium' : 'high',
  intro: true,
  siteIntro: true,
  difficulty: 'medium',
  paints: {},
  driver: DEFAULT_LOOK,
  ownedAccessories: [],
  storyDone: 0,
  storyBest: {},
  netName: '',
  touchControls: 'arrows',
  uid: '',
  avatar: '🏎️',
  photo: '',
  nameStyle: '',
  cardStyle: '',
  glow: '',
  ownedGlows: [],
  xp: 0,
  distance: 0,
  hits: 0,
  history: [],
  perks: [],
  bindings: DEFAULT_BINDINGS,
  records: {},
  ratingKey: '',
  trained: [],
  ownerPicks: {},
};

const CAR_IDS = CARS.map((c) => c.id);

// ------------------------------------------------------------------ cars travel between pages
/*
 * Every address the game is opened from (the website, the LAN host's page http://<ip>:47800, the
 * desktop app) keeps its own save. So that a player sees the cars they bought in the LAN lobby, the
 * garage (cars, paint jobs, driver) is handed over in the address when the website opens a LAN page:
 * …/#rmr-import=<sealed garage>. Coins are never carried over, so nothing can be duplicated.
 */

const TRANSFER = 'garage';

interface GarageTransfer {
  owned: string[];
  paints: Record<string, Paint>;
  selectedCar: string;
  driver: DriverLook;
  ownedAccessories: Accessory[];
  netName: string;
  /** how the player looks to others (not in garages of games before 2.2) */
  avatar?: string;
  nameStyle?: string;
  cardStyle?: string;
  /** (not in garages of games before 2.3) */
  glow?: string;
  ownedGlows?: string[];
  photo?: string;
  /** the player's own photo itself */
  photoData?: string;
  /** the best results, and a secret for the rating of LAN servers (never the one of the world rating) */
  records?: Records;
  lanKey?: string;
}

/** the stored save behind the owner's view (owner.ts) */
let real: SaveData | null = null;

/** the sealed garage of this save, for an address hash (the owner's gifts stay on this page) */
export function exportGarage(view: SaveData): string {
  const s = real ?? view;
  const g: GarageTransfer = {
    owned: s.owned,
    paints: s.paints,
    selectedCar: s.selectedCar,
    driver: s.driver,
    ownedAccessories: s.ownedAccessories,
    netName: s.netName,
    avatar: s.avatar,
    nameStyle: s.nameStyle,
    cardStyle: s.cardStyle,
    glow: s.glow,
    ownedGlows: s.ownedGlows,
    photo: s.photo,
    photoData: isOwnPhoto(s.photo) ? (ownPhoto() ?? undefined) : undefined,
    records: s.records,
    lanKey: sha256(`${s.ratingKey}|lan`).slice(0, 32),
  };
  return encodeURIComponent(sealTransfer(TRANSFER, g));
}

/** result of a garage that arrived with the page address (shown once in the multiplayer menu) */
export let garageImport: { added: number; total: number } | null = null;

const isPaint = (p: unknown): p is Paint =>
  !!p && typeof p === 'object' && typeof (p as Paint).color === 'string' && typeof (p as Paint).accent === 'string';

/**
 * Cars of an earlier version of the game (saves, garages arriving from older LAN hosts) become the
 * cars that replaced them: owned cars, paint jobs and the selected car carry over.
 */
function migrateCars(data: SaveData): SaveData {
  const valid = new Set(CARS.map((c) => c.id));
  const owned: string[] = [];
  for (const raw of data.owned) {
    if (typeof raw !== 'string') continue;
    const id = carId(raw);
    if (valid.has(id) && !owned.includes(id)) owned.push(id);
  }
  // a paint job saved under the new id wins over one carried over from the old car
  const paints: Record<string, Paint> = {};
  const stored = data.paints && typeof data.paints === 'object' ? Object.entries(data.paints) : [];
  for (const exact of [false, true])
    for (const [raw, p] of stored) {
      const id = carId(raw);
      if ((raw === id) === exact && valid.has(id) && isPaint(p)) paints[id] = { color: p.color, accent: p.accent };
    }
  return { ...data, owned, paints, selectedCar: typeof data.selectedCar === 'string' ? carId(data.selectedCar) : FIRST_FREE };
}

/** cars bought elsewhere join this save (never removes anything; coins stay as they are) */
export function mergeGarage(data: SaveData, g: GarageTransfer): SaveData {
  const valid = new Set(CARS.map((c) => c.id));
  const owned = [...data.owned];
  let added = 0;
  if (Array.isArray(g.owned)) {
    for (const raw of g.owned) {
      if (typeof raw !== 'string') continue;
      const id = carId(raw);
      if (valid.has(id) && !owned.includes(id)) {
        owned.push(id);
        added++;
      }
    }
  }
  const paints = { ...data.paints };
  if (g.paints && typeof g.paints === 'object') {
    for (const [raw, p] of Object.entries(g.paints)) {
      const id = carId(raw);
      if (valid.has(id) && isPaint(p)) paints[id] = { color: p.color, accent: p.accent };
    }
  }
  const picked = typeof g.selectedCar === 'string' ? carId(g.selectedCar) : '';
  const accessories = [...data.ownedAccessories];
  if (Array.isArray(g.ownedAccessories)) for (const a of g.ownedAccessories) if (typeof a === 'string' && !accessories.includes(a)) accessories.push(a);
  const ownedGlows = cleanGlows([...data.ownedGlows, ...(Array.isArray(g.ownedGlows) ? g.ownedGlows : [])]);
  garageImport = { added, total: owned.length };
  // the photo arrives with its picture; one that does not match is left out
  const photo = isOwnPhoto(g.photo) ? (isPhotoData(g.photoData) && photoIdOf(g.photoData) === g.photo && setOwnPhoto(g.photoData) ? g.photo : '') : isPhotoId(g.photo) ? g.photo : '';
  const records = cleanRecords(g.records, CAR_IDS);
  return {
    ...data,
    // the same player on the page of every LAN server, also when its address has changed; a page that
    // already has results of its own keeps the player it knows
    ratingKey: Object.keys(data.records).length === 0 && isKey(g.lanKey) ? g.lanKey : data.ratingKey,
    records: withRuns(data.records, Object.entries(records).map(([b, r]) => ({ b, ...r }))),
    avatar: typeof g.avatar === 'string' && g.avatar ? g.avatar.slice(0, 8) : data.avatar,
    nameStyle: typeof g.nameStyle === 'string' && g.nameStyle ? g.nameStyle.slice(0, 16) : data.nameStyle,
    cardStyle: typeof g.cardStyle === 'string' && g.cardStyle ? g.cardStyle.slice(0, 16) : data.cardStyle,
    photo: photo || data.photo,
    ownedGlows,
    glow: ownedGlows.includes(g.glow ?? '') ? g.glow! : data.glow,
    owned,
    paints,
    ownedAccessories: accessories,
    selectedCar: owned.includes(picked) ? picked : data.selectedCar,
    driver: g.driver && typeof g.driver === 'object' ? { ...data.driver, ...g.driver } : data.driver,
    netName: data.netName || (typeof g.netName === 'string' ? g.netName.slice(0, 24) : ''),
  };
}

/** reads (and removes) a garage handed over in the address hash */
function takeGarageFromUrl(): GarageTransfer | null {
  if (typeof location === 'undefined') return null;
  const m = /(?:^#|&)rmr-import=([^&]+)/.exec(location.hash);
  if (!m) return null;
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch {
    /* ignore */
  }
  try {
    return unsealTransfer<GarageTransfer>(TRANSFER, decodeURIComponent(m[1]));
  } catch {
    return null;
  }
}

function load(): SaveData {
  return readSave(secureGet<Partial<SaveData>>(SAVE_NAME) ?? migratePlain<Partial<SaveData>>(LEGACY_KEY, SAVE_NAME));
}

/** a stored save (of any version, or a damaged one) as the game of today uses it */
export function readSave(stored: Partial<SaveData> | null | undefined, owner = OWNER): SaveData {
  try {
    if (!stored || typeof stored !== 'object') return cleanProfileData({ ...DEFAULT });
    let data = { ...DEFAULT, ...stored } as SaveData;
    if (!Array.isArray(data.owned)) data.owned = [...DEFAULT.owned];
    data = migrateCars(data);
    if (typeof data.coins !== 'number' || !Number.isFinite(data.coins) || data.coins < 0) data.coins = DEFAULT.coins;
    data.driver = { ...DEFAULT_LOOK, ...data.driver };
    // free cars are always owned
    for (const c of CARS) if (c.price === 0 && !data.owned.includes(c.id)) data.owned.push(c.id);
    data.ownerPicks = cleanPicks(data.ownerPicks);
    if (!data.owned.includes(data.selectedCar)) {
      // (2.2 wrote the owner's pick straight into the save)
      if (owner && !data.ownerPicks.car) data.ownerPicks = cleanPicks({ car: data.selectedCar });
      data.selectedCar = DEFAULT.selectedCar;
    }
    if (typeof data.netName !== 'string') data.netName = '';
    if (data.touchControls !== 'arrows' && data.touchControls !== 'wheel') data.touchControls = 'arrows';
    if (typeof data.siteIntro !== 'boolean') data.siteIntro = DEFAULT.siteIntro;
    return cleanProfileData(data);
  } catch {
    return cleanProfileData({ ...DEFAULT });
  }
}

/** the bought lights of a stored save, each once */
const cleanGlows = (v: unknown): string[] => (Array.isArray(v) ? GLOWS.filter((g) => g.price > 0 && v.includes(g.id)).map((g) => g.id) : []);

const isKey = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

/** profile fields of an older save (or a damaged one) get sensible values; a save without an id gets one */
function cleanProfileData(d: SaveData): SaveData {
  return {
    ...d,
    uid: typeof d.uid === 'string' && /^[0-9a-f]{16}$/.test(d.uid) ? d.uid : randomHex(8),
    avatar: typeof d.avatar === 'string' && d.avatar ? d.avatar : DEFAULT.avatar,
    // an own photo only counts while its picture is on this device
    photo: isPhotoId(d.photo) && (!isOwnPhoto(d.photo) || (ownPhoto() !== null && photoIdOf(ownPhoto()!) === d.photo)) ? d.photo : '',
    nameStyle: typeof d.nameStyle === 'string' ? d.nameStyle : '',
    cardStyle: typeof d.cardStyle === 'string' ? d.cardStyle : '',
    ownedGlows: cleanGlows(d.ownedGlows),
    // only a light that was bought shines
    glow: cleanGlows(d.ownedGlows).includes(d.glow) ? d.glow : '',
    xp: count(d.xp),
    distance: count(d.distance),
    hits: count(d.hits),
    history: Array.isArray(d.history) ? d.history.filter((h) => h && typeof h === 'object' && typeof h.at === 'number').slice(0, HISTORY_MAX) : [],
    perks: cleanPerks(d.perks),
    bindings: cleanBindings(d.bindings),
    records: withStory(cleanRecords(d.records, CAR_IDS), count(d.storyDone)),
    ratingKey: isKey(d.ratingKey) ? d.ratingKey : randomHex(16),
    trained: cleanTrained(d.trained),
  };
}

export function useSave() {
  const [stored, setStored] = useState<SaveData>(() => {
    let s = load();
    const g = takeGarageFromUrl();
    if (g) s = mergeGarage(s, g);
    setLang(s.lang);
    return s;
  });

  useEffect(() => {
    if (OWNER) real = stored;
    setLang(stored.lang);
    secureSet(SAVE_NAME, stored);
  }, [stored]);

  // the owner's localhost sees the same save with everything open (owner.ts)
  const save = useMemo(() => (OWNER ? ownerView(stored) : stored), [stored]);
  const update = useCallback(
    (fn: (s: SaveData) => SaveData) =>
      setStored((s) => {
        const next = OWNER ? ownerChange(s, fn(ownerView(s))) : fn(s);
        return next.storyDone === s.storyDone ? next : { ...next, records: withStory(next.records, next.storyDone) };
      }),
    [],
  );
  return [save, update] as const;
}
