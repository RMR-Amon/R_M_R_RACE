import * as THREE from 'three';
import { CARS, carParams, getCar, paintedCar } from '../data/cars';
import { PHYSICS, groundSpeed, kmh, stepSpeed } from './physics';
import { getMap, mapName, seasonFor } from '../data/maps';
import { SEASON_RULES, onSeason, windAt, type SeasonId, type SeasonRules } from '../data/seasons';
import { randomLook } from '../data/cosmetics';
import { raceCoins } from '../data/progress';
import { EXAM } from '../data/training';
import { lapText } from '../data/rating';
import { t, type TKey } from '../i18n';
import { EARSHOT, ExhaustPops, Gearbox, OTHERS, audio, characterOf } from './audio';
import { buildCar, setDetail, type CarModel } from './carModel';
import { buildDriver, driverShaders, freeDrivers, helmetPoint, loadDrivers, seatDriver, type DriverModel } from './driver';
import { STRIDE } from './figure/moves';
import { PostFX, sceneTarget } from './post';
import { compiled, compiling, firstUse, shadowShader } from './shaders';
import { nextFrame } from './frame';
import { Governor } from './governor';
import { SkidMarks } from './skids';
import { World } from './world';
import type { Rain } from './world/rain';
import { atOnce, type Steps } from './world/steps';
import { prepareCar } from './cars/works';
import { Input } from './input';
import { NameTag, makeLabel } from './nameTag';
import { VehicleRig, makeRigAssets, type RigState } from './vehicleFx';
import { CombatWorld, replaceSlot, type CombatEvent, type CombatPlayer, type Effect, type Scores } from './combat/world';
import { CombatMirror, type CombatState } from './combat/view';
import { CombatFx } from './combat/render';
import { aiChoose } from './combat/ai';
import { Coach } from './coach';
import { ABILITY_INFO, abilityName } from './combat/info';
import { COMBAT_RULES as R, COMBO, MODE_RULES, PERKS, cleanPerks, type AbilityId, type CombatMode, type PerkId } from './combat/config';
import { Particles } from './particles';
import { pose } from './pose';
import { clamp, damp, makeRng, wrapAngle } from './rng';
import { disposeTextureCache } from './textures';
import { CAR_SCALE, CURB_W, SC_CURB, SC_HALF, SC_NOSE, Track, WALL_GAP, type Projection, type Shortcut } from './track';
import { gridSpot, startProgress as gridStartProgress } from './grid';
import type { RaceEvent, RaceLink } from '../net/raceLink';
import { AVATARS, F2_INVULN, F2_SPIN, F2_TELEPORT, F_AIR, F_BOOST, F_BRAKE, F_DRIFT, F_FALLING, F_SHIELD, F_THROTTLE, newCarState } from '../net/protocol';
import type { CarDef, CarParams, Difficulty, DriverLook, FeedItem, HudState, RaceConfig, RaceResult, ResultRow, SlotHud, StandingRow } from './types';

/** what the last race measured for the profile (read when the results arrive, also from a LAN / online host) */
export const lastRun: { distance: number; bestLap: number; assisted: boolean } = { distance: 0, bestLap: 0, assisted: false };

const GRAV = PHYSICS.GRAVITY;
/** the chase camera moves back only part of CAR_SCALE, so the bigger car also looks bigger on screen */
const CHASE = 1.15;
/** collision radius of a car (cars are drawn CAR_SCALE times real size, see track.ts) */
const CAR_R = 1.25 * CAR_SCALE;
/** a car that smashes a barricade keeps rolling at this speed (km/h) */
const BARRIER_SLOW_KMH = 10;
const BARRIER_REBUILD = 5;
/** breaking the thin wall at a shortcut entrance costs this much speed (km/h) */
const GATE_SLOW_KMH = 10;
const GATE_REBUILD = 6;
/** drift intensity needed to shake off a homing shunt (the combat world checks it) */
const GOOD_DRIFT = R.SHUNT.DODGE_DRIFT;
/** on "impossible" the race can only be won with at most this many mistakes */
const MAX_MISTAKES = 3;
/** steering left in the air (share of the road one): a jump can still be lined up for the landing */
const AIR_STEER = 0.4;
/** a wall touched slower than this across it is a scrape: not reported (m/s) */
const WALL_REPORT = 6;
/** shortest time between two impact reports of one car, and two bump reports of one pair (s) */
const IMPACT_EVERY = 0.4;
const BUMP_EVERY = 0.3;
/** arcs crawling over a car hit by a shock wave (violet) / a shock field (blue) */
const WAVE_ARC = 0xb06cff;
const SHOCK_ARC = 0x4cc4ff;

interface DiffTuning {
  /** fraction of the car's top speed the bot aims for */
  skill: [number, number];
  /** how close to the grip limit bots take corners */
  corner: number;
  /** lazy weaving across the road */
  wobble: number;
  /** seconds between two looks at the ability slots */
  itemDelay: [number, number];
  /** chance to try a drift-dodge against a homing shunt */
  dodge: number;
  /** 0..1: how readily a bot attacks */
  aggression: number;
  /** perks a bot takes into the race */
  perks: number;
  /** speed factor when far ahead of / behind the player */
  rubberAhead: number;
  rubberBehind: number;
  /** chance per second of a driving mistake (lifting off, running wide) */
  slips: number;
  /** bots steer onto boost pads */
  pads: boolean;
  /** chance that a bot takes a shortcut it comes to */
  shortcut: number;
  coinMul: number;
}

const DIFF: Record<Difficulty, DiffTuning> = {
  easy: { skill: [0.8, 0.86], corner: 0.8, wobble: 0.5, itemDelay: [1.4, 2.8], dodge: 0.1, aggression: 0.3, perks: 0, rubberAhead: 0.86, rubberBehind: 1.0, slips: 0.08, pads: false, shortcut: 0.1, coinMul: 0.8 },
  medium: { skill: [0.9, 0.95], corner: 0.9, wobble: 0.25, itemDelay: [0.6, 1.3], dodge: 0.3, aggression: 0.55, perks: 1, rubberAhead: 0.93, rubberBehind: 1.05, slips: 0.025, pads: false, shortcut: 0.3, coinMul: 1 },
  hard: { skill: [0.97, 1.0], corner: 0.95, wobble: 0.1, itemDelay: [0.3, 0.8], dodge: 0.55, aggression: 0.8, perks: 2, rubberAhead: 0.97, rubberBehind: 1.07, slips: 0.006, pads: true, shortcut: 0.6, coinMul: 1.3 },
  impossible: { skill: [1.0, 1.03], corner: 1.0, wobble: 0, itemDelay: [0.2, 0.5], dodge: 0.75, aggression: 1, perks: 2, rubberAhead: 1.0, rubberBehind: 1.1, slips: 0, pads: true, shortcut: 0.85, coinMul: 1.7 },
};

/**
 * A car farther away than this (m, on a picture 900 pixels high) is drawn as its simple shape / its
 * simplest one, and without the driver. In the mirrors, which are small, only the simple shapes are used.
 */
const NEAR_M = 28;
const TINY_M = 65;
const MIRROR_TINY_M = 14;
/** what casts the cars' shadows: seen only while the shadows are drawn */
const SHADOW_LAYER = 3;

const { lerp } = THREE.MathUtils;

/**
 * Intro timeline (seconds). The drivers wave and walk to their cars (the last one sets off INTRO_SPREAD
 * after the first); then a cut: the player's driver in the cockpit, hands on the wheel; another cut, and the
 * camera swings round the car to the place the race is seen from.
 */
const INTRO_WAVE = 1.3;
const INTRO_WALK = 1.9;
const INTRO_SPREAD = 0.45;
/** metres from where they wave to the door of the car, the drivers' size beside the cars */
const INTRO_STEPS = 4.2;
const INTRO_SIZE = 0.97 * CAR_SCALE;
const INTRO_COCKPIT = 1.9;
const INTRO_CAR = 1.6;
const INTRO_SEATED = INTRO_WAVE + INTRO_WALK + INTRO_SPREAD + 0.1;
const INTRO_LEN = INTRO_SEATED + INTRO_COCKPIT + INTRO_CAR;

export interface Controls {
  throttle: number;
  brake: number;
  steer: number;
  drift: boolean;
}

/** nobody drives */
const HANDS_OFF: Readonly<Controls> = { throttle: 0, brake: 0, steer: 0, drift: false };

interface AiState {
  lane: number;
  laneTarget: number;
  laneTimer: number;
  itemT: number;
  holdT: number;
  skill: number;
  stuckT: number;
  /** best race progress so far and when it was reached (a bot that makes no headway is put back) */
  bestProg: number;
  bestT: number;
  /** homing shot (id) the bot already decided how to react to */
  dodgeFor: number;
  willDodge: boolean;
  /** > 0 while the bot is making a driving mistake */
  slipT: number;
  /** wander waypoint in the arena */
  wpX: number;
  wpZ: number;
  wpT: number;
  /** shortcut the bot last decided about, and the one it is taking (-1 = none) */
  scSeen: number;
  scTake: number;
}

export interface Racer {
  id: number;
  name: string;
  isPlayer: boolean;
  def: CarDef;
  params: CarParams;
  /** the same car on the road of this season (wet, icy) */
  slick: CarParams;
  model: CarModel;
  /** nitro flames, suspension, shield bubble, damage looks */
  rig: VehicleRig;
  tag: NameTag | null;
  avatar: string;
  /** id in the combat (the host's player id online, the grid slot in single player) */
  cid: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  vy: number;
  heading: number;
  speed: number;
  steer: number;
  airborne: boolean;
  trackIndex: number;
  lastD: number;
  lat: number;
  /** shortcut the car is on (-1 = main road); `lat` is then measured from the shortcut */
  sc: number;
  /** distance along that shortcut */
  scS: number;
  /** the car took off from a launch ramp: a little boost when it lands */
  kick: boolean;
  progress: number;
  lapShown: number;
  finished: boolean;
  finishTime: number;
  place: number;
  /** nitro (ability or boost pad) and how hard it pulls */
  boostT: number;
  boostPull: number;
  /** air brake (nitro backwards): time left, deceleration and the speed it stops at */
  brakeT: number;
  brakeDecel: number;
  brakeFloor: number;
  /** crossed a shock field: slowed to this share of the top speed */
  shockT: number;
  shockSlow: number;
  /** health at zero: no power until the car recovers */
  disabledT: number;
  /** a jolt makes the steering twitch */
  wobbleT: number;
  /** caught by a shock wave: seconds of swaying left, of how many, and to which side it starts */
  swayT: number;
  swayFor: number;
  swaySide: number;
  /** electric arcs over the body after a wave / a shock field: seconds left and their colour */
  arcT: number;
  arcColor: number;
  spinT: number;
  spinVis: number;
  fallingT: number;
  invulnT: number;
  hitCooldown: number;
  padCooldown: number;
  points: number;
  hits: number;
  rubber: number;
  rollVis: number;
  pitchVis: number;
  /** how the model is tilted with the road: metres up per metre towards +x and +z */
  gx: number;
  gz: number;
  lastThrottle: number;
  /** last time this car's wall hit / fall was reported to the combat (this.time) */
  lastImpact: number;
  /** metres driven */
  dist: number;
  /** "homing shot locked on" marker above bots */
  warn: THREE.Sprite;
  driftT: number;
  /** 0..1, how well the car is drifting right now */
  driftAmt: number;
  lastBrake: number;
  driver: DriverModel;
  look: DriverLook;
  /** driver is sitting in the car (false while walking to it in the intro) */
  seated: boolean;
  /** how the main view shows the car: 0 in full, 1 and 2 as its simple shapes */
  detail: 0 | 1 | 2;
  gearbox: Gearbox;
  /** when the exhaust spits fire; `pop` = how strong in this frame (sound and flames) */
  pops: ExhaustPops;
  pop: number;
  /** height in the last frame (the engine works harder uphill) */
  lastY: number;
  ai: AiState;
  /** LAN: player id on the host (-1 in single player) */
  netId: number;
  /** LAN: another player's car, driven by the network instead of physics / AI */
  remote: boolean;
  /** LAN: the car jumped (respawn / correction) — told to the host once */
  teleported: boolean;
  /** LAN: the player's connection dropped */
  offline: boolean;
  /** the training has taken the car off the road */
  out: boolean;
}

interface Debris {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
  size: number;
  /** the road it bounces on */
  floor: number;
}

export interface MirrorViews {
  left: HTMLElement;
  rear: HTMLElement;
  right: HTMLElement;
}

interface Flash {
  mesh: THREE.Mesh;
  life: number;
  max: number;
  size: number;
}

export interface GameCallbacks {
  onHud(h: HudState): void;
  onFinish(r: RaceResult): void;
  onPauseRequest(): void;
  onToggleMirrors?(): void;
  /** a chapter of the training is done */
  onChapter?(chapter: number): void;
  /** the training goes on with its last chapter: a race of its own */
  onExam?(): void;
}

/** loading: after so much work in one go (ms) the page gets time for a frame */
const LOAD_SLICE = 22;
/** a device that is still loading after this time (ms) works in longer goes: there the frames in between cost too much */
const LOAD_SLOW = 2500;

/**
 * Stands in for the reflections of the sky while they are being made: a shader made with it is the one the
 * race uses with the real ones, three.js asks only how large they are. (`pmrem.fromScene` in world/sky.ts
 * makes them 256 points a side: a picture of 768 × 1024.)
 */
const SKY_STAND_IN = (() => {
  const t = new THREE.Texture();
  t.mapping = THREE.CubeUVReflectionMapping;
  t.image = { width: 768, height: 1024 };
  return t;
})();

const isTouch = () => typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);

export class Game {
  readonly input = new Input();
  /** debug: let the AI drive the player's car */
  autopilot = false;
  /** a film camera (scripts/art/film): when set it places the camera instead of the chase view */
  cine: ((cam: THREE.PerspectiveCamera, dt: number) => void) | null = null;
  /** debug counters (visible via ?debug) */
  readonly stats = { falls: 0, jumps: 0, items: 0, hits: 0, barriers: 0, boxes: 0, pads: 0 };
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private track!: Track;
  private scenery!: World;
  private readonly season: SeasonId;
  private readonly road: SeasonRules;
  private readonly seed: number;
  /** the wind of this moment (spring) */
  private wind = { x: 0, z: 0, force: 0 };
  private readonly camSpeed = new THREE.Vector3();
  private readonly camWas = new THREE.Vector3();
  private particles!: Particles;
  private smoke!: Particles;
  private racers: Racer[] = [];
  private player!: Racer;
  /** combat id → car */
  private readonly byCidMap = new Map<number, Racer>();
  private flashes: Flash[] = [];
  /** explosion flashes are reused (one shared sphere) */
  private readonly flashPool: THREE.Mesh[] = [];
  private readonly flashGeo = new THREE.SphereGeometry(1, 20, 14);
  // ---- combat
  /** single player: the combat world runs here; LAN / online: the host's copy (CombatMirror) */
  private world: CombatWorld | null = null;
  private mirror: CombatMirror | null = null;
  private combat!: CombatState;
  private combatFx!: CombatFx;
  private readonly rigAssets = makeRigAssets();
  private readonly rigState: RigState = { nitro: 0, pop: 0, ground: 1, shield: 0, shieldLeft: 0, health: 1, disabled: false, revs: 0, arc: 0, arcColor: 0xffffff };
  private readonly abilities: boolean;
  private readonly mode: CombatMode;
  /** the slot the player uses next and the direction it goes */
  private selSlot = 0;
  private selDir: 1 | -1 = 1;
  /** the event feed of the HUD (newest first) */
  private feed: (FeedItem & { until: number })[] = [];
  private feedId = 0;
  /** online: when each pair contact was last reported (other player id → this.time) */
  private readonly bumpAt = new Map<number, number>();
  private debris: Debris[] = [];
  private debrisGeo = new THREE.BoxGeometry(1, 1, 1);
  /** grow-in animation of rebuilt barricades (1 = fully built) */
  private barrierScale: number[] = [];
  /** the same for the thin walls at the shortcut entrances */
  private gateScale: number[] = [];
  private mirrorViews: MirrorViews | null;
  private mirrorsOn: boolean;
  private mirrorCams: { rear: THREE.PerspectiveCamera; left: THREE.PerspectiveCamera; right: THREE.PerspectiveCamera };
  private warnBeepT = 0;
  private post!: PostFX;
  private gov: Governor;
  private skids = new SkidMarks();
  private readonly diff: DiffTuning;
  private mistakes = 0;
  private mistakeCooldown = 0;
  private introT = 0;
  /** other cars whose engines are sounding */
  private heard = new Set<number>();
  private raf = 0;
  private last = 0;
  /** canvas pixels per CSS pixel at most (the real ones of the screen up to here) */
  private readonly maxRatio: number;
  /** the size of the canvas in real pixels, as the browser reports it */
  private deviceBox: { w: number; h: number } | null = null;
  /** mirror rectangles in canvas pixels, refreshed on layout changes (no per-frame DOM reads) */
  private mirrorRects: {
    cam: THREE.PerspectiveCamera;
    x: number;
    y: number;
    w: number;
    h: number;
    /** the mirror's texture */
    rt: THREE.WebGLRenderTarget;
    drawn: boolean;
  }[] = [];
  /**
   * Every mirror is drawn into its own texture (of the same kind as the main view, so the colours match
   * it) and then copied into its frame. A texture keeps its last picture, so the mirrors take turns: the
   * rear view in one frame, the two side mirrors in the next.
   */
  private readonly mirrorTargets = new Map<THREE.PerspectiveCamera, THREE.WebGLRenderTarget>();
  private mirrorTurn = 0;
  private orientTimer = 0;
  private minimapT = 0;
  private time = 0;
  private raceTime = 0;
  private countdown = 4;
  private lastBeep = 5;
  private phase: HudState['phase'] = 'countdown';
  private paused = false;
  private ended = false;
  private endTimer = -1;
  private hudTimer = 0;
  private shake = 0;
  private camYaw = 0;
  private camLook = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private message = '';
  private messageId = 0;
  private rng = makeRng(Date.now() & 0xffff);
  private resizeObs!: ResizeObserver;
  /** what is still to be built (see load), null when the race is complete */
  private todo: Steps | null = null;
  /** the race was left, perhaps while it was still loading */
  private gone = false;
  /** its engines are to be heard */
  private sounding = false;
  private minimap: HTMLCanvasElement | null;
  private minimapPath: Path2D | null = null;
  /** the shortcuts on the minimap */
  private minimapSc: Path2D | null = null;
  private mmTransform = { s: 1, ox: 0, oy: 0 };
  private pmrem: THREE.PMREMGenerator;
  private readonly laps: number;
  private readonly battle: boolean;
  private readonly duration: number;
  private readonly mapName: string;
  private tmpV = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  private readonly atPr: Projection = { index: 0, d: 0, lat: 0, sc: -1, s: 0 };
  private readonly grade = { gx: 0, gz: 0 };
  /** how steeply the road climbs in the direction of the view */
  private camSlope = 0;
  private tmpV2 = new THREE.Vector2();
  private cfg: RaceConfig;
  private cb: GameCallbacks;
  private container: HTMLElement;
  /** LAN multiplayer link (null in single player) */
  private readonly net: RaceLink | null;
  private readonly netState = newCarState();
  private netStandingsVer = -1;
  private readonly run = lastRun;
  /** the training: who explains everything (null in every other race) */
  coach: Coach | null = null;
  /**
   * The player's laps by the clock of the simulation (it stands still when the game does). `lap`: the line
   * was crossed this often, `since`: when for the last time, null before the first time; ms for the laps.
   */
  private readonly laptimes: { lap: number | null; since: number | null; last: number; best: number; fair: boolean } = { lap: null, since: null, last: 0, best: 0, fair: true };

  /**
   * Builds the race and starts it. With `inPieces` nothing is built yet: the caller shows a loading screen
   * and calls `load`.
   */
  constructor(
    container: HTMLElement,
    minimap: HTMLCanvasElement | null,
    cfg: RaceConfig,
    cb: GameCallbacks,
    mirrors: MirrorViews | null = null,
    mirrorsOn = true,
    inPieces = false,
  ) {
    this.container = container;
    this.cfg = cfg;
    this.cb = cb;
    this.minimap = minimap;
    this.mirrorViews = mirrors;
    this.mirrorsOn = mirrorsOn;
    this.net = cfg.net ?? null;
    const map = getMap(cfg.mapId);
    this.mapName = mapName(map);
    this.diff = DIFF[cfg.difficulty];
    this.battle = cfg.mode.kind === 'battle';
    this.laps = cfg.mode.kind === 'battle' ? 0 : cfg.mode.laps;
    this.duration = cfg.mode.kind === 'battle' ? cfg.mode.duration : 0;
    this.mode = cfg.mode.kind === 'battle' ? 'score' : cfg.mode.kind === 'combat' ? 'combat' : 'race';
    this.abilities = this.net ? this.net.info.items : cfg.items;
    Object.assign(this.run, { distance: 0, bestLap: 0, assisted: false });
    const place = map.arena ? cfg.theme : map.theme;
    const season = (this.season = seasonFor(map.id, place, cfg.season));
    this.road = SEASON_RULES[season];
    this.seed = map.seed;
    const mobile = isTouch();
    const q = cfg.quality;

    // ---------- renderer
    // the canvas only receives finished pictures (post.ts): it needs neither smoothing nor depth
    this.renderer = new THREE.WebGLRenderer({ antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.maxRatio = q === 'low' ? 1.25 : q === 'medium' ? 1.5 : mobile ? 1.75 : 2;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.gov = new Governor(gl, q, mobile, mobile && !!gl.getExtension('WEBGL_multisampled_render_to_texture'));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    // refreshed once per frame for the main view and reused by the mirror views
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    // asking the driver for its messages makes the page wait for every shader: only when somebody reads them
    this.renderer.debug.checkShaderErrors = location.search.includes('debug');
    // three.js asks this when it first sets up a sharp texture (the light of the ground); asked while the chip
    // compiles a pile of shaders, the answer waits for all of them (a quarter of a second): now it is idle
    this.renderer.capabilities.getMaxAnisotropy();
    container.appendChild(this.renderer.domElement);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestored);

    this.camera = new THREE.PerspectiveCamera(65, 1, 0.5, 4000);
    this.mirrorCams = {
      rear: new THREE.PerspectiveCamera(52, 3, 0.3, 700),
      left: new THREE.PerspectiveCamera(42, 1.4, 0.3, 500),
      right: new THREE.PerspectiveCamera(42, 1.4, 0.3, 500),
    };
    const steps = this.build(inPieces);
    if (inPieces) this.todo = steps;
    else atOnce(steps);
  }

  /**
   * Builds the race piece by piece, so that the page stays alive: the loading screen moves, the buttons
   * work. `onShare` hears how much is done (0..1). False when the race was left before it was ready.
   */
  async load(onShare?: (share: number) => void): Promise<boolean> {
    // frames drawn in between keep the loading screen moving
    const begun = performance.now();
    let t = begun;
    let shown = 0;
    while (this.todo && !this.gone) {
      const s = this.todo.next();
      if (s.done) this.todo = null;
      else if (s.value) await s.value;
      const now = performance.now();
      if (s.value || now - t > LOAD_SLICE * (now - begun > LOAD_SLOW ? 3 : 1)) {
        if (this.share > shown) onShare?.((shown = this.share));
        await nextFrame();
        t = performance.now();
      }
    }
    return !this.gone;
  }

  /** how much of the race is built (0..1) */
  private share = 0;

  /** everything that makes a race, in small pieces. `live`: somebody is watching the loading screen, nothing may hold up the page */
  private *build(live: boolean): Steps {
    const { cfg, container } = this;
    const mirrors = this.mirrorViews;
    const map = getMap(cfg.mapId);
    const place = map.arena ? cfg.theme : map.theme;
    const season = this.season;
    const mobile = isTouch();
    const q = cfg.quality;
    const cast = this.pickCars();
    // the cars come out of the works while the world is built (most are finished already, see components/preload.ts)
    const cars = live ? Promise.all([loadDrivers([cfg.driver]), ...cast.map((def) => prepareCar(def, q, true))]) : null;

    // ---------- world
    this.track = new Track(map);
    this.share = 0.05;
    yield;
    this.scenery = new World(this.scene, this.track, map, place, season, q, mobile, cast.length);
    if (live) {
      // what takes longest to make starts first, while the world is built: the shaders of the sky, then the drivers'
      this.scenery.warmSky(this.renderer, this.pmrem);
      yield* this.headStart();
    }
    for (const s of this.scenery.build()) {
      this.share += (0.5 - this.share) * 0.02;
      yield s;
    }
    this.share = 0.5;
    if (live) yield* this.worldAhead();
    for (const s of this.scenery.painting(this.renderer, this.pmrem, live)) {
      this.share += (0.75 - this.share) * 0.01;
      yield s;
    }
    // three.js picks what it draws before it draws the shadows: at that moment the camera also gets to see
    // the simple shapes that cast the cars' shadows (and loses them again after the picture)
    const shadow = this.scenery.sun.shadow;
    const aim = shadow.updateMatrices.bind(shadow);
    shadow.updateMatrices = (light) => {
      aim(light);
      this.camera.layers.enable(SHADOW_LAYER);
    };
    // plants, people and the weather live on layer 1: the mirrors do without them
    this.camera.layers.enable(1);
    this.scene.add(this.skids.mesh);
    this.post = new PostFX(this.renderer, this.scene, this.camera, q, this.gov.level.samples);
    this.post.setGrade(this.scenery.style.grade);
    this.post.setSeason(season);
    // the mirrors are small: smooth edges cost little there (sized to the frames in measureMirrors)
    for (const cam of [this.mirrorCams.rear, this.mirrorCams.left, this.mirrorCams.right]) this.mirrorTargets.set(cam, sceneTarget(q === 'low' ? 2 : 4));
    this.particles = new Particles(2500, true);
    this.smoke = new Particles(1200, false);
    // (smoke hides the marks of the tyres, not the other way round)
    this.smoke.points.renderOrder = 5;
    this.particles.points.renderOrder = 6;
    this.scene.add(this.particles.points, this.smoke.points);

    this.barrierScale = this.track.barriers.map(() => 1);
    this.gateScale = this.track.shortcuts.map(() => 1);
    yield;
    if (cars) yield cars;
    this.share = 0.75;
    for (const s of this.spawnRacers(cast)) {
      const last = this.racers[this.racers.length - 1];
      if (live && last) yield* this.upload(last.model.root);
      this.share += 0.15 / cast.length;
      yield s;
    }
    this.plain?.dispose();
    this.plain = null;
    this.setupCombat();
    this.buildMinimap();
    yield;

    // camera starts behind the player
    const p = this.player;
    this.camYaw = p.heading;
    this.camPos.set(p.x - Math.sin(p.heading) * 14, p.y + 7, p.z - Math.cos(p.heading) * 14);
    this.camera.position.copy(this.camPos);
    this.camLook.set(p.x, p.y + 1, p.z);

    this.resizeObs = new ResizeObserver((list) => {
      // the exact size in real pixels: with 125 % scaling the CSS size times 1.25 can be half a pixel off,
      // and the browser would then blur the whole picture to make it fit
      for (const e of list) {
        const b = e.target === container ? e.devicePixelContentBoxSize?.[0] : null;
        if (b) this.deviceBox = { w: b.inlineSize, h: b.blockSize };
      }
      this.resize();
    });
    try {
      this.resizeObs.observe(container, { box: 'device-pixel-content-box' });
    } catch {
      this.resizeObs.observe(container);
    }
    if (mirrors) for (const el of [mirrors.left, mirrors.rear, mirrors.right]) this.resizeObs.observe(el);
    // phones: a rotation can finish its layout after the resize event, so re-measure a bit later too
    window.addEventListener('orientationchange', this.onOrientation);
    window.visualViewport?.addEventListener('resize', this.onOrientation);
    this.resize();
    // the drivers belong to the picture: without them their shaders would be missing below.
    // Online, everybody starts together on the host's countdown: no walk-in intro
    const intro = cfg.intro && !this.net;
    if (intro) {
      // (the faces of the others are known only now)
      if (live) yield loadDrivers(this.racers.filter((r) => !r.isPlayer).map((r) => r.look), true);
      this.startIntro();
    } else {
      this.phase = 'countdown';
      this.racers.forEach((r) => this.seatDriver(r));
    }
    if (cfg.training !== undefined && !cfg.briefed) this.startTraining(cfg.training);
    this.share = 0.92;
    if (live) {
      yield* compiling(this.renderer, this.scene, this.camera, this.scene, this.post.target);
      yield Promise.all([this.warmShaders(), this.post.warm()]);
      this.early?.dispose();
      this.early = null;
      yield this.scenery.litUp;
      this.share = 0.95;
      yield* firstUse(this.renderer);
      yield* this.uploadTextures();
    } else this.warmShaders();
    this.warmMirrors();
    this.share = 1;
    yield;

    if (cfg.bindings) this.input.setBindings(cfg.bindings);
    this.input.onPause = () => this.cb.onPauseRequest();
    this.input.onMirrors = () => this.cb.onToggleMirrors?.();
    this.input.attach();
    document.addEventListener('visibilitychange', this.onVisibility);

    audio.init();
    audio.startEngine(this.player.def.id);
    if (this.scenery.rain) {
      yield* audio.startRain();
      this.scenery.rain.onFlash = (km) => audio.thunder(km);
    }
    this.sounding = true;
    if (intro) audio.crowd();
    yield;

    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    // the scene is built: the host starts the countdown once every player reports this
    this.net?.loaded();
  }

  // ======================================================================== setup

  /**
   * Starts compiling the shader of every material in the scene, hidden effects included, for the kind of
   * texture the scene is drawn into (main view and mirrors use the same one). The browser compiles them
   * in the background while the intro or the countdown runs. Without this the first frame with the
   * mirrors compiled ~18 shaders at once (a 2 s freeze at the start on integrated graphics) and the
   * first shot, mine or shock field of a race stalled the game again for up to ~0.9 s.
   */
  private warmShaders(): Promise<unknown> {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.post.target);
    const ready = [compiled(r, this.scene, this.camera)];
    r.setRenderTarget(prev);
    if (this.scenery.sun.castShadow) ready.push(shadowShader(r, this.camera, this.scene));
    return Promise.all(ready);
  }

  /**
   * Hands every picture the scene uses to the graphics chip, one per step: the first frames would bring them
   * otherwise (a tenth of a second on integrated graphics, with the race already on the screen).
   */
  private *uploadTextures(): Steps {
    const r = this.renderer;
    const all = new Set<THREE.Texture>();
    const add = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(add);
      const t = v as THREE.Texture | null;
      if (!t?.isTexture || t.isRenderTargetTexture || t.version === 0) return;
      // (a picture that is still loading comes when it is there)
      if (typeof HTMLImageElement !== 'undefined' && t.image instanceof HTMLImageElement && !t.image.complete) return;
      all.add(t);
    };
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        for (const v of Object.values(mat)) add(v);
        // the uniforms the shaders really got, those added on the way included
        const u = (r.properties.get(mat) as { uniforms?: Record<string, THREE.IUniform> }).uniforms;
        if (u) for (const x of Object.values(u)) add(x?.value);
      }
    });
    for (const t of all) {
      r.initTexture(t);
      // a big one per frame: the way to the chip holds only a few of them, the next one would wait for it to empty
      const im = t.image as { width?: number; height?: number; depth?: number } | null;
      yield (im?.width ?? 0) * (im?.height ?? 0) * (im?.depth ?? 1) >= 1 << 19 ? Promise.resolve() : undefined;
    }
  }

  /** what hands the shapes of the cars to the chip while the race is built */
  private plain: THREE.MeshBasicMaterial | null = null;

  /** what wears the drivers' materials while their shaders are made ahead (see headStart) */
  private early: { group: THREE.Group; dispose(): void } | null = null;

  /**
   * The shaders that take longest to make, those of the drivers (the suit's over a second each on some
   * computers), start before the world is built, long before the drivers are there: by the time the race
   * is ready, so are they, and the drivers use them. A shader depends on what lights the scene has and on
   * the size of the sky's reflections: they are made for a scene that has these as the race will.
   */
  private *headStart(): Steps {
    const early = driverShaders(this.cfg.driver, !!this.cfg.intro && !this.net);
    if (!early) return;
    this.early = early;
    const r = this.renderer;
    const lit = new THREE.Scene();
    const sun = new THREE.DirectionalLight();
    sun.castShadow = this.scenery.shadows;
    lit.add(sun);
    lit.environment = SKY_STAND_IN;
    // into the kind of picture the race is drawn into: with its tone mapping
    const target = sceneTarget(1);
    for (const part of early.group.children) {
      const before = r.getRenderTarget();
      r.setRenderTarget(target);
      r.compile(part, this.camera, lit);
      r.setRenderTarget(before);
      yield;
    }
    target.dispose();
    sun.dispose();
  }

  /** the shaders of the world start as soon as it is built, while the sky and the light are painted */
  private *worldAhead(): Steps {
    const r = this.renderer;
    const target = sceneTarget(1);
    for (const part of [...this.scenery.group.children]) {
      // (the sky's reflections come with the painting: until then, their stand-in)
      const env = this.scene.environment;
      const before = r.getRenderTarget();
      this.scene.environment = env ?? SKY_STAND_IN;
      r.setRenderTarget(target);
      r.compile(part, this.camera, this.scene);
      r.setRenderTarget(before);
      this.scene.environment = env;
      yield;
    }
    target.dispose();
  }

  /**
   * Hands the shapes of a car to the graphics chip: the first picture would otherwise bring those of all
   * cars at once. They are drawn plainly into a tiny picture nobody sees, once the program for it is
   * finished: drawn at once, the page would wait for it and for every shader the chip is still compiling.
   */
  private *upload(root: THREE.Object3D): Steps {
    const r = this.renderer;
    const scene = new THREE.Scene();
    const plain = (this.plain ??= new THREE.MeshBasicMaterial());
    const seen = new Set<THREE.BufferGeometry>();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || seen.has(m.geometry)) return;
      seen.add(m.geometry);
      const x = new THREE.Mesh(m.geometry, plain);
      x.frustumCulled = false;
      scene.add(x);
    });
    const tiny = new THREE.WebGLRenderTarget(2, 2, { depthBuffer: false });
    const prev = r.getRenderTarget();
    r.setRenderTarget(tiny);
    const ready = compiled(r, scene, this.camera);
    // the car's own shaders start now as well: the race waits for them at the end (see warmShaders)
    r.setRenderTarget(this.post.target);
    r.compile(root, this.camera, this.scene);
    r.setRenderTarget(prev);
    yield ready;
    if (!this.gone) {
      r.setRenderTarget(tiny);
      r.render(scene, this.camera);
      r.setRenderTarget(prev);
    }
    tiny.dispose();
  }

  /**
   * The first frame with the mirrors stalled for ~0.25 s at the start of the countdown on integrated
   * graphics: the mirror textures were created then and the cars behind the player were sent to the
   * GPU for the first time. Drawing the mirror views once here moves that work into the set-up of the
   * race.
   */
  private warmMirrors() {
    if (!this.mirrorsOn || !this.mirrorRects.length) return;
    this.renderMirrors();
    // the copy once through an empty scissor (nothing reaches the screen, still black): the first use of
    // its shader waits for the GPU to catch up
    const r = this.renderer;
    r.setScissorTest(true);
    r.setScissor(0, 0, 0, 0);
    this.post.blit(this.mirrorRects[0].rt);
    r.setScissorTest(false);
    // drawn without shadows (no shadow map yet): the first real frame draws all of them again
    for (const x of this.mirrorRects) x.drawn = false;
  }

  /**
   * Combat: in single player the combat world runs in this page (the very code the LAN host and the
   * online rooms run); in multiplayer the host decides everything and this game shows its copy.
   */
  private setupCombat() {
    for (const r of this.racers) this.byCidMap.set(r.cid, r);
    if (this.net) {
      this.mirror = new CombatMirror(this.track, this.racers.map((r) => r.cid), this.abilities);
      this.combat = this.mirror;
    } else {
      this.world = new CombatWorld(
        this.track,
        { match: 'local', mode: this.mode, seed: Math.floor(this.rng.next() * 0x7fffffff), abilities: this.abilities, laps: this.laps },
        this.racers.map((r) => ({ id: r.cid, mass: r.params.mass, perks: r.isPlayer ? cleanPerks(this.cfg.perks) : this.botPerks(this.diff.perks) })),
      );
      this.combat = this.world;
    }
    this.combatFx = new CombatFx(this.scene, this.particles, this.track);
  }

  /** `n` random perks for a bot (at most one per ability, like a player) */
  private botPerks(n: number): PerkId[] {
    const pool = [...PERKS];
    const out: PerkId[] = [];
    while (out.length < n && pool.length) {
      const p = pool.splice(Math.floor(this.rng.next() * pool.length), 1)[0];
      if (!out.some((id) => PERKS.find((q) => q.id === id)?.ability === p.ability)) out.push(p.id);
    }
    return cleanPerks(out);
  }

  /** the cars of this race in the order of their grid slots (online: of the player list) */
  private pickCars(): CarDef[] {
    if (this.net) return [...this.net.info.roster].sort((a, b) => a.slot - b.slot).map((e) => paintedCar(getCar(e.carId), e.paint ?? undefined));
    const playerDef = paintedCar(getCar(this.cfg.carId), this.cfg.paint);
    const rival = this.cfg.rival;
    // the opponents drive cars of the player's class: the cars next to the player's one in the garage
    // (which is sorted by price), so a starter car races starter cars and an F1 car the fastest ones
    const mine = CARS.findIndex((c) => c.id === playerDef.id);
    let others = CARS.filter((c) => c.id !== playerDef.id && c.id !== rival?.carId)
      .sort((a, b) => Math.abs(CARS.indexOf(a) - mine) - Math.abs(CARS.indexOf(b) - mine))
      .slice(0, Math.max(8, this.cfg.opponents + 2));
    // shuffle
    for (let i = others.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng.next() * (i + 1));
      [others[i], others[j]] = [others[j], others[i]];
    }
    if (rival) others = [getCar(rival.carId), ...others];
    const { total, playerSlot } = this.grid();
    let ai = 0;
    return Array.from({ length: total }, (_, k) => (k === playerSlot ? playerDef : others[ai++ % others.length]));
  }

  /** single player: how many cars start, and from which slot the player does (mid-pack; in a duel the rival takes pole) */
  private grid() {
    const total = 1 + Math.max(1, this.cfg.opponents);
    return { total, playerSlot: this.battle ? 0 : Math.min(total - 1, this.cfg.rival ? 1 : 3) };
  }

  private *spawnRacers(cast: CarDef[]): Steps {
    if (this.net) {
      yield* this.spawnNetRacers(this.net, cast);
      return;
    }
    const rival = this.cfg.rival;
    const names = t('ai.names').split(',').sort(() => this.rng.next() - 0.5);
    const { total, playerSlot } = this.grid();
    let aiIndex = 0;
    for (let k = 0; k < total; k++) {
      const isPlayer = k === playerSlot;
      const ai = isPlayer ? -1 : aiIndex++;
      const def = cast[k];
      // the same grid as online races (arena: around the oval, battle: spread along the road)
      const spot = gridSpot(this.track, k, total, this.battle);
      const d = spot.d;
      const lat = spot.lat;
      const pos = { x: spot.x, z: spot.z, heading: spot.heading };
      const isRival = !!rival && ai === 0;
      const name = isPlayer ? this.cfg.playerName?.trim() || t('you') : isRival ? rival!.name : names[ai % names.length];
      const look = isPlayer ? this.cfg.driver : isRival ? rival!.look : randomLook(this.rng);
      const startProgress = this.battle ? d : -this.track.ahead(d, 0);
      const skill = this.rng.range(this.diff.skill[0], this.diff.skill[1]) * (isRival ? 1.02 : 1);
      const avatar = isPlayer ? this.cfg.avatar ?? AVATARS[0] : isRival ? '👑' : AVATARS[(ai * 5 + 3) % AVATARS.length];
      this.makeRacer(k, isPlayer, def, name, look, pos, lat, startProgress, skill, -1, avatar);
      yield;
    }
  }

  /** LAN: one car per player of the match, on the grid slots the host assigned */
  private *spawnNetRacers(net: RaceLink, cast: CarDef[]): Steps {
    const roster = [...net.info.roster].sort((a, b) => a.slot - b.slot);
    for (const [i, e] of roster.entries()) {
      const isPlayer = e.id === net.localId;
      const def = cast[i];
      const spot = gridSpot(this.track, e.slot, roster.length, this.battle);
      const progress = gridStartProgress(this.track, spot, this.battle);
      // every car shows its player's profile name (the HUD marks the local player)
      const r = this.makeRacer(e.slot, isPlayer, def, e.name, e.look, spot, spot.lat, progress, this.diff.skill[0], e.id, e.avatar);
      r.remote = !isPlayer;
      yield;
    }
    // rejoining a race that is already running: continue where the host last saw the car
    const res = net.info.resume;
    if (res) {
      const p = this.player;
      p.x = res.x;
      p.z = res.z;
      p.heading = res.heading;
      this.onRoad(p);
      p.progress = res.progress;
      p.lapShown = Math.max(1, Math.floor(res.progress / this.track.length) + 1);
      this.syncModel(p, 0);
    }
  }

  private makeRacer(
    k: number,
    isPlayer: boolean,
    def: CarDef,
    name: string,
    look: DriverLook,
    pos: { x: number; z: number; heading: number },
    lat: number,
    startProgress: number,
    skill: number,
    netId: number,
    avatar = '',
  ): Racer {
    const model = buildCar(def, this.cfg.quality, true);
    model.root.scale.setScalar(CAR_SCALE);
    const caster = model.far!.caster;
    caster.visible = true;
    caster.layers.set(SHADOW_LAYER);
    this.scene.add(model.root);
    const rig = new VehicleRig(def, model, this.rigAssets);
    const warnLabel = makeLabel(150, 64);
    warnLabel.draw('🎯 !', '#dc2626');
    // labels hang on the scaled car root: keep their on-screen size and sit them just above the roof
    warnLabel.sprite.scale.set(2.3 / CAR_SCALE, 1 / CAR_SCALE, 1);
    warnLabel.sprite.position.y = 3.6;
    warnLabel.sprite.visible = false;
    model.root.add(warnLabel.sprite);
    const driver = buildDriver(look, { low: !isPlayer, seat: model.seat });
    // a tag over every other car (the player's own car is in the middle of the screen anyway)
    let tag: NameTag | null = null;
    if (!isPlayer) {
      tag = new NameTag(name, def.color, avatar, CAR_SCALE);
      model.root.add(tag.sprite);
    }
    const proj = this.track.project(pos.x, pos.z);
    const r: Racer = {
      id: k,
      name,
      isPlayer,
      def,
      params: carParams(def),
      slick: onSeason(carParams(def), this.road),
      model,
      rig,
      tag,
      avatar,
      cid: netId >= 0 ? netId : k,
      x: pos.x,
      y: this.track.levelAt(proj),
      z: pos.z,
      vx: 0,
      vz: 0,
      vy: 0,
      heading: pos.heading,
      speed: 0,
      steer: 0,
      airborne: false,
      trackIndex: proj.index,
      lastD: proj.d,
      lat,
      sc: -1,
      scS: 0,
      kick: false,
      progress: startProgress,
      lapShown: 1,
      finished: false,
      finishTime: 0,
      place: k + 1,
      boostT: 0,
      boostPull: 1,
      brakeT: 0,
      brakeDecel: 0,
      brakeFloor: 0,
      shockT: 0,
      shockSlow: 1,
      disabledT: 0,
      wobbleT: 0,
      swayT: 0,
      swayFor: 1,
      swaySide: 1,
      arcT: 0,
      arcColor: 0xffffff,
      spinT: 0,
      spinVis: 0,
      fallingT: 0,
      invulnT: 0,
      hitCooldown: 0,
      padCooldown: 0,
      points: 0,
      hits: 0,
      rubber: 1,
      rollVis: 0,
      pitchVis: 0,
      gx: 0,
      gz: 0,
      lastThrottle: 0,
      lastImpact: -Infinity,
      dist: 0,
      warn: warnLabel.sprite,
      driftT: 0,
      driftAmt: 0,
      lastBrake: 0,
      driver,
      look,
      seated: false,
      detail: 0,
      gearbox: new Gearbox(def.id),
      pops: new ExhaustPops(characterOf(def.id)),
      pop: 0,
      lastY: 0,
      ai: {
        lane: lat,
        laneTarget: lat,
        laneTimer: this.rng.range(1, 3),
        itemT: 1,
        holdT: 0,
        skill,
        stuckT: 0,
        bestProg: -Infinity,
        bestT: 0,
        dodgeFor: -1,
        willDodge: false,
        slipT: 0,
        wpX: 0,
        wpZ: 0,
        wpT: 0,
        scSeen: -1,
        scTake: -1,
      },
      netId,
      remote: false,
      teleported: false,
      offline: false,
      out: false,
    };
    this.racers.push(r);
    if (isPlayer) this.player = r;
    this.syncModel(r, 0);
    return r;
  }

  /** where a car that was put somewhere is on the track, standing on the road there (also over the river) */
  private onRoad(r: Racer) {
    const pr = this.track.project(r.x, r.z);
    r.trackIndex = pr.index;
    r.lastD = pr.d;
    r.lat = pr.lat;
    r.sc = pr.sc;
    r.scS = pr.s;
    r.y = this.track.levelAt(pr);
  }

  /** where a car is on the track (one shared object: read it at once) */
  private at(r: Racer): Projection {
    const p = this.atPr;
    p.index = r.trackIndex;
    p.d = r.lastD;
    p.lat = r.lat;
    p.sc = r.sc;
    p.s = r.scS;
    return p;
  }

  private buildMinimap() {
    const c = this.minimap;
    if (!c) return;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of this.track.samples) {
      minX = Math.min(minX, s.x);
      maxX = Math.max(maxX, s.x);
      minZ = Math.min(minZ, s.z);
      maxZ = Math.max(maxZ, s.z);
    }
    const size = 200;
    const pad = 16;
    const s = (size - pad * 2) / Math.max(maxX - minX, maxZ - minZ);
    // seen from above: +x to the right, +z downwards
    this.mmTransform = {
      s,
      ox: pad + ((size - pad * 2) - (maxX - minX) * s) / 2 - minX * s,
      oy: pad + ((size - pad * 2) - (maxZ - minZ) * s) / 2 - minZ * s,
    };
    const path = new Path2D();
    this.track.samples.forEach((p, i) => {
      const [x, y] = this.mm(p.x, p.z);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });
    path.closePath();
    this.minimapPath = path;
    if (this.track.shortcuts.length) {
      const sc = new Path2D();
      for (const cut of this.track.shortcuts) {
        cut.pts.forEach((p, i) => {
          const [x, y] = this.mm(p.x, p.z);
          if (i === 0) sc.moveTo(x, y);
          else sc.lineTo(x, y);
        });
      }
      this.minimapSc = sc;
    }
    c.width = size;
    c.height = size;
  }

  private mm(x: number, z: number): [number, number] {
    const t = this.mmTransform;
    return [t.ox + x * t.s, t.oy + z * t.s];
  }

  // ======================================================================== training

  /** the coach gets in: he moves the cars, stops the time and hears what happens */
  private startTraining(chapter: number) {
    const me = this.player;
    // the last chapter is a race with a countdown, the others begin on the road
    if (chapter !== EXAM) this.phase = 'racing';
    this.coach = new Coach(
      {
        track: this.track,
        world: this.world!,
        scene: this.scene,
        me,
        helpers: this.racers.filter((r) => r !== me),
        place: (r, d, lat, speed) => {
          this.respawnAt(r, d, lat);
          r.speed = speed;
          r.vx = Math.sin(r.heading) * speed;
          r.vz = Math.cos(r.heading) * speed;
          r.boostT = r.brakeT = r.shockT = r.disabledT = r.wobbleT = r.swayT = r.arcT = r.spinT = r.invulnT = 0;
          r.spinVis = r.driftT = r.driftAmt = r.steer = r.padCooldown = 0;
          this.syncModel(r, 0);
        },
        ready: () => {
          this.mend();
          this.syncViews(this.world!);
        },
        behind: () => {
          this.shake = 0;
          this.updateCamera(10);
        },
        aim: () => ({ slot: this.selSlot, dir: this.selDir }),
        setAim: (slot, dir) => {
          this.selSlot = slot;
          this.selDir = dir;
        },
        onStop: () => audio.quiet(),
        show: () => this.pushHud(),
        praise: () => audio.pickup(),
        exam: () => this.cb.onExam?.(),
      },
      chapter,
      (c) => this.cb.onChapter?.(c),
    );
  }

  /** everything that was driven into stands again */
  private mend() {
    const all: [{ brokenT: number }, THREE.Object3D, number[], number][] = [
      ...this.track.barriers.map((b, i): [{ brokenT: number }, THREE.Object3D, number[], number] => [b, this.scenery.barriers[i], this.barrierScale, i]),
      ...this.track.shortcuts.map((s, i): [{ brokenT: number }, THREE.Object3D, number[], number] => [s.gate, this.scenery.gates[i], this.gateScale, i]),
    ];
    for (const [b, shape, scales, i] of all) {
      if (b.brokenT <= 0) continue;
      b.brokenT = 0;
      shape.visible = true;
      shape.scale.setScalar(1);
      scales[i] = 1;
    }
  }

  // ======================================================================== public API

  setMirrors(on: boolean) {
    this.mirrorsOn = on;
    // the frames appear / disappear with the setting: measure them once the layout has updated
    requestAnimationFrame(() => !this.todo && !this.gone && this.measureMirrors());
  }

  setPaused(p: boolean) {
    // a LAN race cannot be paused: the others keep driving
    if (this.net) return;
    this.paused = p;
    if (p) audio.quiet();
  }

  /** jump straight to the countdown */
  skipIntro() {
    if (this.phase === 'intro') this.endIntro();
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.input.detach();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    window.removeEventListener('orientationchange', this.onOrientation);
    window.visualViewport?.removeEventListener('resize', this.onOrientation);
    clearTimeout(this.orientTimer);
    this.resizeObs?.disconnect();
    if (this.sounding) audio.stopEngine();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      const list = Array.isArray(mat) ? mat : mat ? [mat] : [];
      for (const x of list) {
        const mm = x as THREE.MeshStandardMaterial & THREE.SpriteMaterial;
        if (mm.map && !(mm.map as THREE.CanvasTexture).isCanvasTexture) mm.map.dispose();
        x.dispose();
      }
    });
    this.racers.forEach((r) => {
      r.tag?.dispose();
      (r.warn.material as THREE.SpriteMaterial).map?.dispose();
      r.rig.dispose();
    });
    // (a race that was left while it was loading has only some of what follows)
    (this.combatFx as CombatFx | undefined)?.dispose();
    this.rigAssets.dispose();
    this.flashGeo.dispose();
    this.debrisGeo.dispose();
    this.gov.dispose();
    (this.post as PostFX | undefined)?.dispose();
    for (const t of this.mirrorTargets.values()) t.dispose();
    for (const r of this.racers) r.driver.dispose();
    this.early?.dispose();
    freeDrivers();
    (this.scenery as World | undefined)?.dispose();
    this.pmrem.dispose();
    disposeTextureCache();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  /**
   * The browser can take the graphics chip away from the page for a moment (a driver hiccup, another
   * program, a phone saving power). three.js then loads models and textures again by itself, but pictures
   * that were drawn by the chip are gone: without the reflections everything stayed black.
   */
  private onContextRestored = () => {
    if (this.todo) return;
    this.pmrem.dispose();
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scenery.paint(this.renderer, this.pmrem);
    this.gov.restart();
    this.resize();
    this.warmShaders();
    this.last = performance.now();
  };

  private onVisibility = () => {
    if (document.hidden && !this.ended && !this.paused && !this.net) this.cb.onPauseRequest();
  };

  private onOrientation = () => {
    this.resize();
    clearTimeout(this.orientTimer);
    this.orientTimer = window.setTimeout(() => this.resize(), 350);
  };

  /** the canvas always has the real pixels of the screen (up to maxRatio): only the scene may be drawn smaller */
  private resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    const dpr = window.devicePixelRatio || 1;
    let bw = Math.max(1, Math.floor(w * dpr));
    let bh = Math.max(1, Math.floor(h * dpr));
    const box = this.deviceBox;
    if (box && Math.abs(box.w - w * dpr) < 2 && Math.abs(box.h - h * dpr) < 2) {
      bw = box.w;
      bh = box.h;
    }
    const shrink = Math.min(1, this.maxRatio / dpr);
    if (shrink < 1) {
      bw = Math.max(1, Math.round(bw * shrink));
      bh = Math.max(1, Math.round(bh * shrink));
    }
    const now = this.renderer.getSize(this.tmpV2);
    if (now.x !== bw || now.y !== bh) this.renderer.setSize(bw, bh, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post.setSize(bw, bh);
    this.gov.setCanvas(bw, bh, this.season === 'autumn');
    this.applyLevel();
    this.measureMirrors();
  }

  /** draws the scene as large and as smooth as the governor allows */
  private applyLevel() {
    const { scale, samples } = this.gov.level;
    this.post.setLevel(scale, samples);
    this.particles.setScale(this.post.size.y);
    this.smoke.setScale(this.post.size.y);
  }

  /** caches where the mirror frames sit on the canvas (its pixels) and sizes their textures */
  private measureMirrors() {
    const views = this.mirrorViews;
    this.mirrorRects = [];
    if (!views) return;
    const cr = this.container.getBoundingClientRect();
    const size = this.renderer.getSize(this.tmpV2);
    const kx = size.x / (cr.width || 1);
    const ky = size.y / (cr.height || 1);
    const list: [HTMLElement, THREE.PerspectiveCamera][] = [
      [views.rear, this.mirrorCams.rear],
      [views.left, this.mirrorCams.left],
      [views.right, this.mirrorCams.right],
    ];
    for (const [el, cam] of list) {
      const b = el.getBoundingClientRect();
      if (b.width < 8 || b.height < 8) continue;
      const x = Math.round((b.left - cr.left) * kx);
      const y = Math.round((cr.height - (b.top - cr.top) - b.height) * ky);
      const w = Math.round(b.width * kx);
      const h = Math.round(b.height * ky);
      const rt = this.mirrorTargets.get(cam)!;
      if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
      this.mirrorRects.push({ cam, x, y, w, h, rt, drawn: false });
      const aspect = b.width / b.height;
      if (Math.abs(cam.aspect - aspect) > 0.01) {
        cam.aspect = aspect;
        cam.updateProjectionMatrix();
      }
    }
  }

  // ======================================================================== main loop

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const raw = now - this.last;
    this.last = now;
    if (raw <= 0) return;
    const real = Math.min(raw / 1000, PHYSICS.MAX_FRAME);
    const t0 = performance.now();
    // the gamepad is read even while paused (its Start button resumes)
    this.input.pollGamepad();
    if (this.paused) this.input.consumeCommands();
    else {
      // the coach can stop the time
      const dt = this.coach ? this.coach.time(real) : real;
      if (this.net) this.handleNetEvents(this.net.drain());
      if (this.mirror) this.netCombat(dt);
      this.handleCommands();
      // fixed-size sub-steps: the same driving at 30 and at 144 frames per second
      const steps = Math.ceil(dt / PHYSICS.SUBSTEP);
      const h = dt / steps;
      for (let i = 0; i < steps; i++) this.step(h);
      if (this.net && this.phase !== 'intro') this.sendNetState();
      this.updateVisuals(dt, real);
    }
    const mirrors = this.mirrorsOn && this.mirrorViews && this.phase !== 'intro' && this.mirrorRects.length > 0;
    // where every part stands is worked out once for the mirrors and the main view
    this.scene.updateMatrixWorld();
    this.scene.matrixWorldAutoUpdate = false;
    this.gov.begin();
    // the mirror textures are drawn before the main view, so the screen itself is then drawn in one go (on
    // phone GPUs going back to a half-drawn screen means reloading all of it); the mirrors use the shadow
    // map of the previous frame
    if (mirrors) this.renderMirrors();
    this.carDetail();
    this.renderer.shadowMap.needsUpdate = true;
    this.post.render();
    this.camera.layers.disable(SHADOW_LAYER);
    if (mirrors) this.copyMirrors();
    this.gov.end();
    this.scene.matrixWorldAutoUpdate = true;
    if (this.gov.tick(raw, performance.now() - t0)) this.applyLevel();
  };

  /** main view: every car as detailed as it can be seen */
  private carDetail() {
    const c = this.camera.position;
    const k = this.post.size.y / 900;
    for (const r of this.racers) {
      const d = Math.hypot(r.x - c.x, r.y - c.y, r.z - c.z) / k;
      // a car near a border keeps its shape for a moment: it does not flicker between two
      const now = r.detail;
      const near = NEAR_M * (now === 0 ? 1.08 : 1);
      const tiny = TINY_M * (now === 2 ? 1 : 1.08);
      r.detail = r === this.player || d < near ? 0 : d < tiny ? 1 : 2;
      setDetail(r.model, r.detail);
      if (r.seated) r.driver.root.visible = r.detail === 0;
    }
  }

  /** rear-view camera + both side mirrors, for the frames at the top of the HUD (see mirrorTargets) */
  private renderMirrors() {
    const p = this.player;
    for (const r of this.racers) {
      setDetail(r.model, r !== p && Math.hypot(r.x - p.x, r.z - p.z) > MIRROR_TINY_M ? 2 : 1);
      if (r.seated) r.driver.root.visible = false;
    }
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    // driver's right-hand side
    const rx = -fz;
    const rz = fx;
    const tr = this.track;
    const y = Math.max(p.y, tr.roadAt(this.at(p)) - 2);
    // looking back along the road: down behind a car that climbs
    const back = p.sc >= 0 ? tr.scPoint(tr.shortcuts[p.sc], p.scS) : tr.samples[p.trackIndex];
    const fall = tr.slopeAt(this.at(p), false) * (back.tx * fx + back.tz * fz);
    const cams = this.mirrorCams;
    const r = this.renderer;
    // rear window camera: above the boot, looking straight back
    cams.rear.position.set(p.x - fx * 2.5 * CAR_SCALE, y + 1.75 * CAR_SCALE, p.z - fz * 2.5 * CAR_SCALE);
    cams.rear.lookAt(p.x - fx * 40, y + 0.6 - fall * 40, p.z - fz * 40);
    // side mirrors sit at the doors and look back and slightly outward
    for (const side of [-1, 1]) {
      const cam = side < 0 ? cams.left : cams.right;
      const px = p.x + (rx * side * 1.25 + fx * 0.6) * CAR_SCALE;
      const pz = p.z + (rz * side * 1.25 + fz * 0.6) * CAR_SCALE;
      cam.position.set(px, y + 1.15 * CAR_SCALE, pz);
      cam.lookAt(px - fx * 30 + rx * side * 6, y + 0.5 - fall * 30, pz - fz * 30 + rz * side * 6);
    }
    // point sprites are sized for the full screen and would look huge in the small mirrors
    this.particles.points.visible = false;
    this.smoke.points.visible = false;
    // the rear view in one frame, the side mirrors in the next; below 60 pictures per second even on the
    // lowest level: one of the three per frame
    const turn = this.mirrorTurn++;
    for (const m of this.mirrorRects) {
      const k = m.cam === cams.rear ? 0 : m.cam === cams.left ? 1 : 2;
      const due = this.gov.strained ? turn % 3 === k : turn % 2 === Math.min(1, k);
      if (m.drawn && !due) continue;
      r.setRenderTarget(m.rt);
      r.render(this.scene, m.cam);
      m.drawn = true;
    }
    r.setRenderTarget(null);
    this.particles.points.visible = true;
    this.smoke.points.visible = true;
  }

  /** the mirror textures into their frames */
  private copyMirrors() {
    const r = this.renderer;
    for (const m of this.mirrorRects) {
      if (!m.drawn) continue;
      r.setViewport(m.x, m.y, m.w, m.h);
      this.post.blit(m.rt);
    }
    const size = r.getSize(this.tmpV2);
    r.setViewport(0, 0, size.x, size.y);
  }

  private step(dt: number) {
    this.time += dt;
    this.mistakeCooldown = Math.max(0, this.mistakeCooldown - dt);

    if (this.phase === 'intro') {
      this.introT += dt;
      if (this.introT >= INTRO_LEN) this.endIntro();
      return;
    }

    if (this.phase === 'countdown') {
      if (this.net) {
        // online: the countdown runs on the host clock, so every player gets the green light together
        const go = this.net.goAt;
        this.countdown = go === null ? 99 : Math.min(4, 1 + (go - this.net.now()) / 1000);
      } else this.countdown -= dt;
      const c = Math.ceil(this.countdown - 1);
      if (c < this.lastBeep && c >= 0) {
        this.lastBeep = c;
        audio.countdown(c === 0);
        if (c === 0) this.flash(t('msg.go'));
      }
      if (this.countdown <= 1) {
        this.phase = 'racing';
      }
    } else if (!this.ended) {
      // online: one shared race clock (host time since the green light)
      if (this.net && this.net.goAt !== null) this.raceTime = Math.max(0, (this.net.now() - this.net.goAt) / 1000);
      else this.raceTime += dt;
      if (this.road.wind) this.wind = windAt(this.seed, this.raceTime);
    }

    const racing = this.phase !== 'countdown';
    const before = this.player.progress;

    for (const r of this.racers) {
      if (r.out) continue;
      if (r.remote) {
        this.applyRemote(r);
        this.interact(r, dt);
        continue;
      }
      let ctl: Readonly<Controls>;
      if (!racing || (r.isPlayer && this.coach?.talking)) ctl = HANDS_OFF;
      else if (r.isPlayer && !r.finished && !this.autopilot) {
        ctl = { throttle: this.input.throttle, brake: this.input.brake, steer: this.input.steer, drift: this.input.drift };
      } else ctl = (r.isPlayer ? null : this.coach?.drive(r)) ?? this.aiControl(r, dt);
      r.lastThrottle = ctl.throttle;
      r.lastBrake = ctl.brake;
      this.physics(r, ctl, dt);
      this.interact(r, dt);
    }
    this.carCollisions();
    this.updateBarriers(dt);
    this.updateGates(dt);
    if (this.world && racing) this.stepWorld(dt);
    if (racing && !this.battle) this.timeLap(before, dt);
    this.rank();
    this.checkEnd(dt);
    this.run.distance = this.player.dist;
    this.run.assisted ||= this.autopilot && this.phase === 'racing';
    this.coach?.step(dt);
  }

  /** `before`: how far the player had come before this step */
  private timeLap(before: number, dt: number) {
    const c = this.laptimes;
    const L = this.track.length;
    const now = this.player.progress;
    c.lap ??= Math.floor(before / L);
    if (this.autopilot) c.fair = false;
    const lap = Math.floor(now / L);
    if (lap <= c.lap || lap > this.laps) return;
    // the line lies somewhere between the last two places of the car
    const at = this.time - dt * clamp((now - lap * L) / Math.max(1e-6, now - before), 0, 1);
    if (c.since !== null) {
      c.last = Math.round((at - c.since) * 1000);
      if (c.fair && (!c.best || c.last < c.best)) this.run.bestLap = c.best = c.last;
    }
    c.lap = lap;
    c.since = at;
    c.fair = true;
  }

  /** what is said on the line: the lap that begins and the time of the one that ends */
  private lapMessage(lap: number) {
    const c = this.laptimes;
    const next = lap === this.laps ? t('msg.lastLap') : t('msg.lap', { lap, laps: this.laps });
    if (!c.last) return next;
    const record = this.cfg.recordLap && c.last === c.best && c.last < this.cfg.recordLap;
    return `${next}\n${record ? `${t('msg.record')} ` : ''}${lapText(c.last)}`;
  }

  // ======================================================================== physics

  /** rain, snow and wind do not reach into the tunnels */
  private sheltered(r: Racer) {
    return r.sc < 0 && this.track.tunnelAt(r.lastD, -4) >= 0;
  }

  private physics(r: Racer, ctl: Controls, dt: number) {
    const tr = this.track;
    const dry = this.sheltered(r);
    const p = dry ? r.params : r.slick;

    r.boostT = Math.max(0, r.boostT - dt);
    r.brakeT = Math.max(0, r.brakeT - dt);
    r.shockT = Math.max(0, r.shockT - dt);
    r.wobbleT = Math.max(0, r.wobbleT - dt);
    r.swayT = Math.max(0, r.swayT - dt);
    r.disabledT = Math.max(0, r.disabledT - dt);
    r.invulnT = Math.max(0, r.invulnT - dt);
    r.hitCooldown = Math.max(0, r.hitCooldown - dt);
    r.padCooldown = Math.max(0, r.padCooldown - dt);

    if (r.fallingT > 0) {
      r.fallingT -= dt;
      r.vy -= GRAV * dt;
      r.y += r.vy * dt;
      r.x += r.vx * dt * 0.4;
      r.z += r.vz * dt * 0.4;
      if (r.fallingT <= 0) this.respawnAfterFall(r);
      return;
    }

    let { throttle, brake, steer: steerIn } = ctl;
    // disabled (health at zero): no power and hardly any steering until the car recovers
    if (r.disabledT > 0) {
      throttle = brake = 0;
      steerIn *= 0.3;
      r.speed *= Math.exp(-1.6 * dt);
    }
    if (r.spinT > 0) {
      r.spinT -= dt;
      r.spinVis += dt * 13;
      r.speed *= Math.exp(-1.4 * dt);
      throttle = brake = 0;
      steerIn = 0;
    } else {
      // settle the visual spin back to a full turn
      const target = Math.round(r.spinVis / (Math.PI * 2)) * Math.PI * 2;
      r.spinVis += (target - r.spinVis) * damp(10, dt);
    }
    // a jolt makes the steering twitch for a moment
    if (r.wobbleT > 0) steerIn = clamp(steerIn + Math.sin(this.time * 26 + r.id) * 0.45, -1, 1);

    // smooth steering input -> no jerky, sharp turns
    const steerRate = steerIn === 0 ? 7 : 3.2;
    r.steer += (steerIn - r.steer) * damp(steerRate, dt);
    // a shock wave leaves the car swaying: it swings left and right whatever the driver does, and
    // slides more; both fade out
    const sway = this.swayOf(r);
    const swing = sway > 0 ? this.swayPhase(r) * R.BARGE.SWAY_STEER * sway : 0;

    // drift: hold the drift key while steering at speed — less grip, sharper turn, the tail slides out
    const drifting = ctl.drift && !r.airborne && r.spinT <= 0 && r.disabledT <= 0 && Math.abs(r.speed) > 12 && Math.abs(steerIn) > 0.2;
    r.driftT = drifting ? r.driftT + dt : 0;
    if (drifting) r.speed *= Math.exp(-0.12 * dt);
    // phones drift with brake + steer (a handbrake turn): the brake then only scrubs a little speed
    if (drifting && brake > 0) brake *= 0.2;

    const boosting = r.boostT > 0 && r.disabledT <= 0;
    // the longitudinal model lives in physics.ts (shared with the server's checks and the tests);
    // a shock field and a badly damaged car lower the top speed for real
    const critical = this.hpOf(r) <= R.HEALTH.CRITICAL;
    const top =
      p.maxSpeed *
      r.rubber *
      (boosting ? PHYSICS.NITRO_TOP : 1) *
      (r.shockT > 0 ? r.shockSlow : 1) *
      (critical ? R.HEALTH.CRITICAL_SPEED : 1);
    r.speed = stepSpeed(r.speed, p, { throttle, brake, nitro: boosting, pull: r.boostPull, top }, dt);
    // air brake (nitro backwards): a hard stop down to its floor, never into reverse
    if (r.brakeT > 0 && r.speed > r.brakeFloor) r.speed = Math.max(r.brakeFloor, r.speed - r.brakeDecel * dt);

    // steering: gentle at low and high speed
    const absS = Math.abs(r.speed);
    const low = clamp(absS / 7, 0, 1);
    const high = 1 - 0.32 * clamp(absS / p.maxSpeed, 0, 1.2);
    const air = r.airborne ? AIR_STEER : 1;
    const dir = r.speed >= 0 ? 1 : -1;
    r.heading -= (r.steer * (1 - 0.5 * sway) + swing) * p.turnRate * low * high * air * dir * (drifting ? 1.35 : 1) * dt;

    // in the air the car turns with the road below it (arcade help: it can hardly steer up there,
    // and flying straight on over a bending road ended every jump in the wall)
    if (r.airborne && !tr.oval) {
      const ahead = Math.max(0, r.vx * Math.sin(r.heading) + r.vz * Math.cos(r.heading));
      const turn = this.roadCurv(r) * ahead * dt;
      if (turn) {
        const c = Math.cos(turn);
        const sn = Math.sin(turn);
        const vx = r.vx * c + r.vz * sn;
        r.vz = -r.vx * sn + r.vz * c;
        r.vx = vx;
        r.heading += turn;
      }
    }

    // velocity follows heading with limited grip (slight drift feel)
    const fx = Math.sin(r.heading);
    const fz = Math.cos(r.heading);
    const grip = r.airborne ? 0.3 : r.spinT > 0 ? 0.7 : drifting ? Math.max(2.2, p.grip * 0.45) : p.grip;
    const k = damp(grip * (1 - (1 - R.BARGE.SWAY_GRIP) * sway), dt);
    r.vx += (fx * r.speed - r.vx) * k;
    r.vz += (fz * r.speed - r.vz) * k;
    r.x += r.vx * dt;
    r.z += r.vz * dt;
    // a gust carries a moving car along (one that stands stays where it is)
    if (this.road.wind && !dry) {
      const push = this.road.wind * this.wind.force * Math.min(1, absS / 15) * dt;
      r.x += this.wind.x * push;
      r.z += this.wind.z * push;
    }
    r.dist += Math.hypot(r.vx, r.vz) * dt;

    // drift quality: needs both time in the slide and a real slip angle
    {
      const side = r.vx * Math.cos(r.heading) - r.vz * Math.sin(r.heading);
      const fwd = r.vx * fx + r.vz * fz;
      const slip = Math.atan2(Math.abs(side), Math.max(1, Math.abs(fwd)));
      const amt = drifting ? clamp(r.driftT / 0.45, 0, 1) * clamp(slip / 0.22, 0, 1) : 0;
      r.driftAmt += (amt - r.driftAmt) * damp(amt > r.driftAmt ? 12 : 4, dt);
    }

    // ---------- track progress
    const pr = tr.project(r.x, r.z, r.trackIndex);
    let delta = pr.d - r.lastD;
    if (delta > tr.length / 2) delta -= tr.length;
    if (delta < -tr.length / 2) delta += tr.length;
    r.progress += delta;
    r.lastD = pr.d;
    r.trackIndex = pr.index;
    r.lat = pr.lat;
    // left a shortcut at its far end: driven through (a racing bonus)
    if (r.sc >= 0 && pr.sc < 0 && r.scS > tr.shortcuts[r.sc].length * 0.75 && this.world) this.world.shortcutTaken(r.cid);
    r.sc = pr.sc;
    r.scS = pr.s;

    // ---------- walls (the wide apex curbs move the wall out; shortcuts have walls of their own)
    if (tr.oval) this.ovalWall(r);
    else if (pr.sc >= 0) this.shortcutWall(r, pr);
    else {
      const limit = tr.halfWidth + CURB_W - WALL_GAP + tr.extraAt(pr.index, pr.lat);
      if (Math.abs(pr.lat) > limit) {
        const s = tr.samples[pr.index];
        const side = Math.sign(pr.lat);
        this.wallHit(r, s.nx * side, s.nz * side, Math.abs(pr.lat) - limit, Math.atan2(s.tx, s.tz));
      }
    }

    // ---------- curbs: the rumble strips shake the car and cost a little speed
    if (!tr.oval && !r.airborne && Math.abs(pr.lat) > (pr.sc >= 0 ? SC_HALF : tr.halfWidth) + 0.3) {
      r.speed *= Math.exp(-0.25 * dt);
      if (r.isPlayer && absS > 8) this.shake = Math.max(this.shake, 0.07);
      // the suspension works over the rumble strips
      if (absS > 8 && this.rng.chance(dt * 12)) r.rig.impact(0.5);
    }

    // ---------- vertical: ramp, jump, cliff
    this.vertical(r, pr, dt);

    // AI stuck detection
    if ((!r.isPlayer || r.finished) && !this.coach?.active) {
      if (this.phase !== 'countdown' && absS < 2.5 && r.disabledT <= 0 && r.spinT <= 0) r.ai.stuckT += dt;
      else r.ai.stuckT = Math.max(0, r.ai.stuckT - dt * 2);
      if (r.ai.stuckT > 4) this.respawnAt(r, r.lastD, 0);
      // a bot that has made no headway for a long time (circling, or wedged so that it never stands
      // still long enough to count as stuck) is put back on the road where it is
      if (!this.battle && !r.finished && (this.phase === 'racing' || this.phase === 'finished')) {
        if (r.progress > r.ai.bestProg + 25) {
          r.ai.bestProg = r.progress;
          r.ai.bestT = this.time;
        } else if (this.time - r.ai.bestT > 15) {
          this.respawnAt(r, r.lastD, 0);
          r.ai.bestT = this.time;
        }
      }
    }
  }

  /** how strongly a car still sways after a shock wave (1 → 0) */
  private swayOf(r: Racer) {
    return r.swayT > 0 ? Math.min(1, (r.swayT / r.swayFor) * 1.25) : 0;
  }

  /** where the swaying car is in its swing (-1 … 1); it starts towards the side it was pushed to */
  private swayPhase(r: Racer) {
    return Math.sin((r.swayFor - r.swayT) * 5.6) * r.swaySide;
  }

  /** signed curvature of the road under a car (its heading angle grows by this per metre) */
  private roadCurv(r: Racer) {
    const tr = this.track;
    if (r.sc >= 0) {
      const sc = tr.shortcuts[r.sc];
      if (r.scS >= 0 && r.scS <= sc.length - 4) {
        const a = tr.scPoint(sc, r.scS);
        const b = tr.scPoint(sc, r.scS + 4);
        return wrapAngle(Math.atan2(b.tx, b.tz) - Math.atan2(a.tx, a.tz)) / 4;
      }
    }
    return tr.sampleAt(r.lastD).curv;
  }

  private vertical(r: Racer, pr: Projection, dt: number) {
    const tr = this.track;
    const d = pr.d;
    const ground = tr.groundAt(d, pr.lat, pr.sc, pr.s);
    if (!r.airborne) {
      if (ground < r.y - 0.4) {
        // r.kick stays set when the car flies off the end of a launch ramp
        r.airborne = true;
      } else {
        r.vy = clamp((ground - r.y) / dt, -25, 25);
        r.y = ground;
        r.kick = pr.sc < 0 && tr.kickerAt(d, pr.lat) > 0.25;
      }
    }
    if (r.airborne) {
      r.vy -= GRAV * dt;
      r.y += r.vy * dt;
      if (r.y <= ground) {
        const hard = r.vy < -9;
        // the landing goes into the suspension
        r.rig.impact(-r.vy * 0.3);
        r.y = ground;
        r.vy = 0;
        r.airborne = false;
        if (tr.gap && tr.ahead(tr.gap.gapEnd, d) < 120) this.stats.jumps++;
        if (r.kick) {
          // landing a launch-ramp jump gives a short push
          r.kick = false;
          r.boostT = Math.max(r.boostT, 0.8);
          this.stats.jumps++;
          if (r.isPlayer) audio.boost();
        }
        if (hard) {
          this.smoke.burst(r.x, ground + 0.3, r.z, 12, 6, ['#d6d3d1', '#a8a29e'], 2.2, 0.8, -1);
          if (r.isPlayer) {
            this.shake = Math.max(this.shake, 0.3);
            audio.land();
          }
        }
      }
    }
    if (pr.sc < 0 && tr.inGap(d) && r.y < tr.baseAt(d) - 0.4) {
      r.fallingT = 1.6;
      this.stats.falls++;
      r.spinT = 0;
      this.reportImpact(r, 'fall', Math.hypot(r.vx, r.vz));
      if (r.isPlayer) {
        this.flash(t('msg.fell'));
        this.coach?.road('fall');
        audio.fall();
        this.addMistake();
      }
    }
  }

  /** pushes a car back out of a wall (outward normal nx, nz) and bounces it off */
  private wallHit(r: Racer, nx: number, nz: number, over: number, roadHeading: number) {
    r.x -= nx * over;
    r.z -= nz * over;
    const vn = r.vx * nx + r.vz * nz;
    if (vn <= 0) return;
    r.vx -= nx * vn * 1.4;
    r.vz -= nz * vn * 1.4;
    r.speed *= Math.max(0.6, 1 - vn * 0.022);
    // a real knock damages the car (the combat world / the host works out how much)
    if (vn > WALL_REPORT) this.reportImpact(r, 'wall', vn);
    if (vn > 4) r.rig.impact(vn * 0.08);
    const th = roadHeading + (r.speed < 0 ? Math.PI : 0);
    r.heading += wrapAngle(th - r.heading) * Math.min(0.5, vn * 0.03);
    if (vn > 3 && !r.airborne) {
      const wx = r.x + nx * 1.1;
      const wz = r.z + nz * 1.1;
      this.particles.burst(wx, r.y + 0.6, wz, Math.min(14, Math.floor(vn * 1.5)), 8, ['#ffd166', '#ff9f1c', '#ffffff'], 0.5, 0.4, 14);
      if (r.isPlayer && vn > 7 && r.hitCooldown <= 0) {
        this.shake = Math.max(this.shake, Math.min(0.6, vn * 0.05));
        audio.crash();
        r.hitCooldown = 0.4;
        if (vn > 10) this.addMistake();
      }
    }
  }

  /**
   * Walls of a shortcut. Where it leaves or joins the main road a car may be on either of them, so
   * it only hits a wall when it is outside both, and then it is pushed back into one of them.
   * Near the ends the island between the two roads starts with a blunt nose (SC_NOSE): where it is
   * thinner the car drives on, and at the nose it glances off into the road it is heading along.
   */
  private shortcutWall(r: Racer, pr: Projection) {
    const tr = this.track;
    const sc = tr.shortcuts[pr.sc];
    const over = Math.abs(pr.lat) - (SC_HALF + SC_CURB - WALL_GAP);
    if (over <= 0) return;
    const m = tr.projectMain(r.x, r.z, r.trackIndex);
    const mOver = Math.abs(m.lat) - (tr.halfWidth + CURB_W - WALL_GAP + tr.extraAt(m.index, m.lat));
    if (mOver <= 0) return;
    // how far into the island the car is, seen from each road (the open nose counts as road)
    const nose = tr.noseSide(sc, pr.s) === Math.sign(pr.lat) ? SC_NOSE + WALL_GAP : 0;
    const a = over - Math.max(0, nose - mOver);
    const b = mOver - Math.max(0, nose - over);
    if (a <= 0 || b <= 0) return;
    const s = tr.samples[m.index];
    const p = tr.scPoint(sc, pr.s);
    let toMain = b < a;
    if (Math.abs(a - b) < 0.05) {
      // on the face of the nose: into the road the car is heading along
      const v = Math.hypot(r.vx, r.vz) || 1;
      toMain = Math.abs(r.vx * s.tx + r.vz * s.tz) / v > Math.abs(r.vx * p.tx + r.vz * p.tz) / v;
    }
    if (toMain) {
      const side = Math.sign(m.lat);
      this.wallHit(r, s.nx * side, s.nz * side, b, Math.atan2(s.tx, s.tz));
    } else {
      const side = Math.sign(pr.lat);
      this.wallHit(r, p.nx * side, p.nz * side, a, Math.atan2(p.tx, p.tz));
    }
  }

  /** The arena is an ellipse: keep cars inside and bounce them off the wall */
  private ovalWall(r: Racer) {
    const o = this.track.oval!;
    const a = o.a - CAR_R;
    const b = o.b - CAR_R;
    const v = (r.x / a) ** 2 + (r.z / b) ** 2;
    if (v <= 1) return;
    const k = 1 / Math.sqrt(v);
    r.x *= k;
    r.z *= k;
    let nx = r.x / (a * a);
    let nz = r.z / (b * b);
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    const vn = r.vx * nx + r.vz * nz;
    if (vn <= 0) return;
    r.vx -= nx * vn * 1.4;
    r.vz -= nz * vn * 1.4;
    r.speed *= Math.max(0.6, 1 - vn * 0.022);
    if (vn > WALL_REPORT) this.reportImpact(r, 'wall', vn);
    if (vn > 4) r.rig.impact(vn * 0.08);
    // turn the nose along the wall
    let tx = -nz;
    let tz = nx;
    if (tx * Math.sin(r.heading) + tz * Math.cos(r.heading) < 0) {
      tx = -tx;
      tz = -tz;
    }
    r.heading += wrapAngle(Math.atan2(tx, tz) - r.heading) * Math.min(0.5, vn * 0.03);
    if (vn > 3 && !r.airborne) {
      this.particles.burst(r.x + nx * 1.1, r.y + 0.6, r.z + nz * 1.1, Math.min(14, Math.floor(vn * 1.5)), 8, ['#ffd166', '#ff9f1c', '#ffffff'], 0.5, 0.4, 14);
      if (r.isPlayer && vn > 7 && r.hitCooldown <= 0) {
        this.shake = Math.max(this.shake, Math.min(0.6, vn * 0.05));
        audio.crash();
        r.hitCooldown = 0.4;
      }
    }
  }

  /** player's driving mistakes (crashes, falls, hazards); on "impossible" more than 3 lose the race */
  private addMistake() {
    if (this.mistakeCooldown > 0 || this.phase !== 'racing') return;
    this.mistakeCooldown = 1.5;
    this.mistakes++;
    if (this.cfg.difficulty !== 'impossible') return;
    if (this.mistakes === MAX_MISTAKES + 1) this.flash(t('msg.tooMany'));
    else if (this.mistakes <= MAX_MISTAKES) this.flash(t('msg.mistake', { n: this.mistakes }));
  }

  // ======================================================================== intro

  /** drivers walk out, wave to the fans and get into their cars */
  private startIntro() {
    this.phase = 'intro';
    this.introT = 0;
    const lookOut = new THREE.Vector3();
    for (const r of this.racers) {
      const m = r.model;
      m.root.updateMatrixWorld(true);
      const door = m.root.localToWorld(m.door.clone());
      // from the driver's side of the car, a few metres off: nobody walks through a car
      lookOut.set(Math.cos(r.heading), 0, -Math.sin(r.heading)).multiplyScalar(Math.sign(m.door.x) || 1);
      const start = door.clone().addScaledVector(lookOut, INTRO_STEPS);
      const d = r.driver;
      d.root.scale.setScalar(INTRO_SIZE);
      d.helmet('hand');
      d.stand();
      d.root.position.copy(start);
      d.root.rotation.set(0, Math.atan2(lookOut.x, lookOut.z), 0);
      d.root.userData = { start, door, delay: ((r.id * 3) % 5) * 0.25 * INTRO_SPREAD };
      this.scene.add(d.root);
    }
  }

  private animateIntro() {
    if (this.introT >= INTRO_SEATED) {
      for (const r of this.racers) this.seatDriver(r);
      return;
    }
    for (const r of this.racers) {
      const d = r.driver;
      const u = d.root.userData as { start: THREE.Vector3; door: THREE.Vector3; delay: number };
      const tt = Math.max(0, this.introT - u.delay);
      const faceOut = Math.atan2(u.start.x - u.door.x, u.start.z - u.door.z);
      const part = (from: number, to: number) => {
        const x = clamp((tt - from) / (to - from), 0, 1);
        return x * x * (3 - 2 * x);
      };
      if (tt < INTRO_WAVE) {
        // a wave to the crowd, the helmet in the other hand
        d.root.position.copy(u.start);
        d.root.rotation.y = faceOut;
        if (r.isPlayer) d.look(clamp(wrapAngle(Math.atan2(this.camera.position.x - u.start.x, this.camera.position.z - u.start.z) - faceOut), -0.8, 0.8));
        d.stand(tt + r.id * 1.9, part(0, 0.3) * (1 - part(INTRO_WAVE - 0.35, INTRO_WAVE)));
        continue;
      }
      // a turn, and to the car, putting the helmet on
      const k = Math.min(1, (tt - INTRO_WAVE) / INTRO_WALK);
      d.root.position.lerpVectors(u.start, u.door, k);
      d.root.rotation.y = faceOut + Math.PI * part(INTRO_WAVE, INTRO_WAVE + 0.4);
      if (k < 1) d.walk((k * INTRO_STEPS * 2 * Math.PI) / (STRIDE * INTRO_SIZE), clamp((k - 0.12) / 0.8, 0, 1));
      else {
        d.helmet('head');
        d.stand(tt);
      }
    }
  }

  private endIntro() {
    for (const r of this.racers) this.seatDriver(r);
    // skipped: straight to the view from behind, as at the end of the scene
    if (this.introT < INTRO_LEN) {
      this.introT = INTRO_LEN;
      this.introCamera(this.camera, this.player);
    }
    this.phase = 'countdown';
    this.countdown = 4;
    this.lastBeep = 5;
    if (this.cfg.rival) this.flash(t('msg.duel'));
  }

  /** put the driver into the seat (in the car's body group) */
  private seatDriver(r: Racer) {
    if (r.seated) return;
    r.seated = true;
    seatDriver(r.model, r.driver);
  }

  private respawnAt(r: Racer, d: number, lat: number) {
    const tr = this.track;
    const p = tr.pointAt(d, lat);
    let delta = tr.wrapD(d) - r.lastD;
    if (delta > tr.length / 2) delta -= tr.length;
    if (delta < -tr.length / 2) delta += tr.length;
    r.progress += delta;
    r.x = p.x;
    r.z = p.z;
    r.vy = 0;
    r.vx = r.vz = 0;
    r.speed = 0;
    r.heading = p.heading;
    r.airborne = false;
    r.fallingT = 0;
    r.invulnT = 2;
    r.ai.stuckT = 0;
    r.teleported = true;
    this.onRoad(r);
    r.kick = false;
    r.ai.scTake = -1;
  }

  private respawnAfterFall(r: Racer) {
    const g = this.track.gap!;
    this.respawnAt(r, g.gapEnd + 10, clamp(r.lat, -this.track.halfWidth * 0.5, this.track.halfWidth * 0.5));
    this.smoke.burst(r.x, r.y + 1, r.z, 20, 5, ['#ffffff', '#e0f2fe'], 2, 0.8);
    if (r.isPlayer) this.flash(t('msg.respawn'));
  }

  // ======================================================================== interactions with track objects

  private interact(r: Racer, dt: number) {
    if (r.fallingT > 0) return;
    const tr = this.track;
    // (far above the road on a jump: over everything)
    const up = r.y - tr.levelAt(this.at(r));

    // barricades: smashed on contact — the car slows to a crawl and rolls on through the wreck
    for (let bi = 0; bi < tr.barriers.length; bi++) {
      const b = tr.barriers[bi];
      if (b.brokenT > 0 || up > 1.8) continue;
      const dx = r.x - b.x;
      const dz = r.z - b.z;
      if (dx * dx + dz * dz > 100) continue;
      const along = dx * b.tx + dz * b.tz;
      const across = dx * -b.tz + dz * b.tx;
      const ox = along - clamp(along, -b.depth / 2, b.depth / 2);
      const oc = across - clamp(across, -b.width / 2, b.width / 2);
      if (Math.hypot(ox, oc) >= CAR_R) continue;
      this.smashBarrier(bi, r);
    }

    // the thin wall across a shortcut entrance bursts on contact (and costs 10 km/h)
    for (let gi = 0; gi < tr.shortcuts.length; gi++) {
      const g = tr.shortcuts[gi].gate;
      if (g.brokenT > 0 || up > 2.4) continue;
      const dx = r.x - g.x;
      const dz = r.z - g.z;
      if (dx * dx + dz * dz > 144) continue;
      const along = dx * g.tx + dz * g.tz;
      const across = dx * -g.tz + dz * g.tx;
      if (Math.abs(along) > CAR_R + 0.25 + Math.abs(r.speed) * dt * 0.6 || Math.abs(across) > g.width / 2 + 0.4) continue;
      this.smashGate(gi, r);
    }

    // boost pads (on the main road)
    if (r.padCooldown <= 0 && !r.airborne && r.sc < 0) {
      for (const b of tr.boosts) {
        let on: boolean;
        if (b.x !== undefined) {
          // free-standing arena pad
          const dx = r.x - b.x;
          const dz = r.z - b.z!;
          const h = b.heading!;
          on = Math.abs(dx * Math.sin(h) + dz * Math.cos(h)) < b.len / 2 && Math.abs(dx * Math.cos(h) - dz * Math.sin(h)) < b.width / 2 + 0.6;
        } else on = tr.ahead(b.d, r.lastD) < b.len && Math.abs(r.lat - b.lat) < b.width / 2 + 0.6;
        // a car backing out over a pad is not thrown forward again (bots reversing out of a jam
        // got a push every 0.6 s and never got off the pad)
        if (on && r.speed >= 0) {
          if (r.boostT <= 0) r.boostPull = 1;
          r.boostT = Math.max(r.boostT, 1.8);
          r.speed += 3;
          r.padCooldown = 0.6;
          this.stats.pads++;
          if (r.isPlayer) {
            audio.boost();
            this.shake = Math.max(this.shake, 0.15);
            this.coach?.road('pad');
          }
          break;
        }
      }
    }

  }

  private smashBarrier(bi: number, r: Racer) {
    const b = this.track.barriers[bi];
    b.brokenT = BARRIER_REBUILD;
    const hitSpeed = Math.hypot(r.vx, r.vz);
    const dirX = hitSpeed > 0.5 ? r.vx / hitSpeed : Math.sin(r.heading);
    const dirZ = hitSpeed > 0.5 ? r.vz / hitSpeed : Math.cos(r.heading);
    const cap = BARRIER_SLOW_KMH / 3.6;
    // the shield bubble ploughs straight through
    const shielded = this.bubbleUp(r);
    if (shielded) {
      // the shield ploughs straight through: no speed lost, boost kept
    } else {
      r.speed = clamp(r.speed, -cap, cap);
      if (hitSpeed > cap) {
        r.vx *= cap / hitSpeed;
        r.vz *= cap / hitSpeed;
      }
      r.boostT = 0;
    }
    this.stats.barriers++;

    // the barricade bursts into flying chunks
    const group = this.scenery.barriers[bi];
    group.visible = false;
    const mat = (group.children[0] as THREE.Mesh).material as THREE.Material;
    const nx = -b.tz;
    const nz = b.tx;
    const pieces = 10;
    for (let i = 0; i < pieces; i++) {
      const off = (i / (pieces - 1) - 0.5) * b.width;
      const size = this.rng.range(0.5, 1.1);
      const mesh = new THREE.Mesh(this.debrisGeo, mat);
      mesh.scale.set(size * 1.4, size, size);
      mesh.position.set(b.x + nx * off, b.y + 0.4 + this.rng.range(0, 1.2), b.z + nz * off);
      mesh.rotation.set(this.rng.range(0, 3), this.rng.range(0, 3), 0);
      mesh.castShadow = true;
      this.scene.add(mesh);
      const push = 4 + hitSpeed * this.rng.range(0.35, 0.7);
      this.debris.push({
        mesh,
        vx: dirX * push + nx * off * 0.6 + this.rng.range(-1.5, 1.5),
        vy: this.rng.range(3.5, 8.5),
        vz: dirZ * push + nz * off * 0.6 + this.rng.range(-1.5, 1.5),
        rx: this.rng.range(-8, 8),
        ry: this.rng.range(-8, 8),
        life: this.rng.range(1.4, 2.0),
        size,
        floor: b.y,
      });
    }
    this.particles.burst(b.x, b.y + 1, b.z, 30, 12, ['#ffd166', '#ff7b00', '#ffffff'], 0.6, 0.5, 16);
    this.smoke.burst(b.x, b.y + 1, b.z, 12, 4, ['#9ca3af', '#6b7280'], 2.2, 0.9, -1);
    if (r.isPlayer) {
      this.shake = Math.max(this.shake, shielded ? 0.2 : 0.7);
      audio.smash();
      if (shielded) {
        this.particles.burst(r.x, r.y + 1.2, r.z, 24, 9, ['#7dd3fc', '#ffffff'], 0.6, 0.45);
      } else {
        this.flash(t('msg.barrier'));
        this.coach?.road('barrier');
        this.addMistake();
      }
    } else if (this.near(r, 70)) audio.smash();
  }

  /** a car breaks through the thin wall closing a shortcut */
  private smashGate(gi: number, r: Racer) {
    const g = this.track.shortcuts[gi].gate;
    g.brokenT = GATE_REBUILD;
    const hitSpeed = Math.hypot(r.vx, r.vz);
    const dirX = hitSpeed > 0.5 ? r.vx / hitSpeed : Math.sin(r.heading);
    const dirZ = hitSpeed > 0.5 ? r.vz / hitSpeed : Math.cos(r.heading);
    if (!r.remote) {
      // exactly 10 km/h slower, whatever the speed
      const loss = GATE_SLOW_KMH / 3.6;
      r.speed = r.speed >= 0 ? Math.max(0, r.speed - loss) : Math.min(0, r.speed + loss);
      if (hitSpeed > 0.5) {
        const k = Math.max(0, hitSpeed - loss) / hitSpeed;
        r.vx *= k;
        r.vz *= k;
      }
    }
    // the panel bursts into planks
    const group = this.scenery.gates[gi];
    group.visible = false;
    const mat = (group.children[0] as THREE.Mesh).material as THREE.Material;
    const nx = -g.tz;
    const nz = g.tx;
    const pieces = 9;
    for (let i = 0; i < pieces; i++) {
      const off = (i / (pieces - 1) - 0.5) * g.width;
      const size = this.rng.range(0.35, 0.75);
      const mesh = new THREE.Mesh(this.debrisGeo, mat);
      mesh.scale.set(size * 1.4, size, size);
      mesh.position.set(g.x + nx * off, g.y + 0.5 + this.rng.range(0, 1), g.z + nz * off);
      mesh.rotation.set(this.rng.range(0, 3), this.rng.range(0, 3), 0);
      this.scene.add(mesh);
      const push = 3 + hitSpeed * this.rng.range(0.3, 0.6);
      this.debris.push({
        mesh,
        vx: dirX * push + nx * off * 0.4 + this.rng.range(-1.5, 1.5),
        vy: this.rng.range(3, 7),
        vz: dirZ * push + nz * off * 0.4 + this.rng.range(-1.5, 1.5),
        rx: this.rng.range(-9, 9),
        ry: this.rng.range(-9, 9),
        life: this.rng.range(1.1, 1.7),
        size,
        floor: g.y,
      });
    }
    this.particles.burst(g.x, g.y + 1, g.z, 26, 10, ['#ffffff', '#fde68a', '#fb923c'], 0.55, 0.45, 12);
    if (r.isPlayer) {
      this.shake = Math.max(this.shake, 0.35);
      audio.smash();
      this.flash(t('msg.shortcut'));
    } else if (this.near(r, 70)) audio.smash();
  }

  /** broken shortcut walls come back after a few seconds (once nobody is in the way) */
  private updateGates(dt: number) {
    const tr = this.track;
    for (let gi = 0; gi < tr.shortcuts.length; gi++) {
      const g = tr.shortcuts[gi].gate;
      if (g.brokenT <= 0) continue;
      g.brokenT -= dt;
      if (g.brokenT > 0) continue;
      const blocked = this.racers.some((r) => {
        const dx = r.x - g.x;
        const dz = r.z - g.z;
        const along = dx * g.tx + dz * g.tz;
        const across = dx * -g.tz + dz * g.tx;
        return Math.abs(along) < CAR_R + 2.5 && Math.abs(across) < g.width / 2 + CAR_R + 0.6;
      });
      if (blocked) {
        g.brokenT = 0.3;
        continue;
      }
      g.brokenT = 0;
      const m = this.scenery.gates[gi];
      m.visible = true;
      m.scale.set(1, 0.02, 1);
      this.gateScale[gi] = 0.02;
      if ((g.x - this.player.x) ** 2 + (g.z - this.player.z) ** 2 < 70 * 70) audio.rebuild();
    }
  }

  /** broken barricades rebuild themselves after a few seconds (once nobody is in the way) */
  private updateBarriers(dt: number) {
    const tr = this.track;
    for (let bi = 0; bi < tr.barriers.length; bi++) {
      const b = tr.barriers[bi];
      if (b.brokenT <= 0) continue;
      b.brokenT -= dt;
      if (b.brokenT > 0) continue;
      const blocked = this.racers.some((r) => {
        if (r.y - b.y > 2.5) return false;
        const dx = r.x - b.x;
        const dz = r.z - b.z;
        const along = dx * b.tx + dz * b.tz;
        const across = dx * -b.tz + dz * b.tx;
        return Math.abs(along) < b.depth / 2 + CAR_R + 0.6 && Math.abs(across) < b.width / 2 + CAR_R + 0.6;
      });
      if (blocked) {
        b.brokenT = 0.3;
        continue;
      }
      b.brokenT = 0;
      const g = this.scenery.barriers[bi];
      g.visible = true;
      g.scale.setScalar(0.02);
      this.barrierScale[bi] = 0.02;
      this.particles.burst(b.x, b.y + 1, b.z, 16, 5, ['#ffffff', '#fde68a'], 0.5, 0.5, 4);
      if ((b.x - this.player.x) ** 2 + (b.z - this.player.z) ** 2 < 70 * 70) audio.rebuild();
    }
  }

  private carCollisions() {
    const rs = this.racers;
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i];
        const b = rs[j];
        if (a.out || b.out) continue;
        // online every game only moves its own car; the other player's game pushes theirs
        if (a.remote && b.remote) continue;
        if (a.fallingT > 0 || b.fallingT > 0) continue;
        if (Math.abs(a.y - b.y) > 1.6) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        const minD = CAR_R * 2.1;
        if (d2 > minD * minD || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;
        const overlap = minD - d;
        const ma = a.params.mass;
        const mb = b.params.mass;
        const ta = a.remote ? 0 : mb / (ma + mb);
        const tb = b.remote ? 0 : ma / (ma + mb);
        a.x -= nx * overlap * ta;
        a.z -= nz * overlap * ta;
        b.x += nx * overlap * tb;
        b.z += nz * overlap * tb;
        const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (rel > 0) {
          const imp = rel * 1.3;
          a.vx -= nx * imp * ta;
          a.vz -= nz * imp * ta;
          b.vx += nx * imp * tb;
          b.vz += nz * imp * tb;
          if (!a.remote) a.speed = a.vx * Math.sin(a.heading) + a.vz * Math.cos(a.heading);
          if (!b.remote) b.speed = b.vx * Math.sin(b.heading) + b.vz * Math.cos(b.heading);
          // a real crash damages both cars (heavier ones less): counted by the combat world / the host
          if (rel >= R.DAMAGE.COLLISION_MIN) this.reportBump(a, b, rel);
          if (rel > 3) {
            a.rig.impact(rel * 0.06);
            b.rig.impact(rel * 0.06);
          }
          if (rel > 5) {
            this.particles.burst(a.x + nx * CAR_R, a.y + 0.9, a.z + nz * CAR_R, 10, 7, ['#ffd166', '#ffffff'], 0.45, 0.35, 14);
            if (a.isPlayer || b.isPlayer) {
              this.shake = Math.max(this.shake, Math.min(0.5, rel * 0.04));
              audio.hit();
            }
          }
        }
      }
    }
  }

  // ======================================================================== combat

  /** the combat state of a car (health, shield, slots...), from the world or the host's copy */
  private stateOf(r: Racer) {
    return this.combat?.players.get(r.cid);
  }

  private hpOf(r: Racer) {
    return this.stateOf(r)?.hp ?? R.HEALTH.MAX;
  }

  /** the forward shield bubble is up (it ploughs through barricades) */
  private bubbleUp(r: Racer) {
    const p = this.stateOf(r);
    return !!p && p.shield > 0 && p.shieldT > 0 && !p.shieldRear;
  }

  /** this game moves the car: effects of hits are applied to it here (online: only the own car) */
  private drives(r: Racer) {
    return !r.remote;
  }

  /** keys, gamepad and touch buttons: choose a slot, turn the direction, use the slot */
  private handleCommands() {
    const cmds = this.input.consumeCommands();
    if (!cmds.length) return;
    if (this.coach?.talking) {
      // the button that fires turns the page
      if (cmds.some((c) => c.k === 'use')) this.coach.next();
      return;
    }
    if (this.phase === 'intro') {
      // any "use" skips the intro
      if (cmds.some((c) => c.k === 'use')) this.endIntro();
      return;
    }
    const n = R.SLOTS;
    for (const c of cmds) {
      switch (c.k) {
        case 'slot':
          this.selSlot = clamp(c.i, 0, n - 1);
          break;
        case 'prev':
          this.selSlot = this.nextSlot(-1);
          break;
        case 'next':
          this.selSlot = this.nextSlot(1);
          break;
        case 'flip':
          this.selDir = this.selDir > 0 ? -1 : 1;
          break;
        case 'use':
          this.useSlot(c.dir || this.selDir);
          break;
      }
    }
  }

  /** the next slot in a direction that holds something (or simply the next one when all are empty) */
  private nextSlot(step: 1 | -1) {
    const n = R.SLOTS;
    const p = this.stateOf(this.player);
    for (let k = 1; k <= n; k++) {
      const i = (this.selSlot + step * k + n * 2) % n;
      if (!p || p.slots[i]) return i;
    }
    return (this.selSlot + step + n) % n;
  }

  /** an empty selected slot gives way to one that holds something */
  private fixSelection() {
    const p = this.stateOf(this.player);
    if (!p || p.slots[this.selSlot]) return;
    for (let k = 1; k < p.slots.length; k++) {
      const i = (this.selSlot + k) % p.slots.length;
      if (p.slots[i]) {
        this.selSlot = i;
        return;
      }
    }
  }

  /** the player uses the selected slot forward (1) or backward (-1); the combat decides if it fires */
  private useSlot(dir: 1 | -1) {
    if (!this.abilities || (this.phase !== 'racing' && this.phase !== 'finished')) return;
    const me = this.player;
    if (this.world) {
      this.world.use(me.cid, this.selSlot, dir);
      return;
    }
    if (!this.net) return;
    // a slot the host's last word says is empty is not asked for: it would only refuse
    if (!this.stateOf(me)?.slots[this.selSlot]) {
      audio.deny();
      this.flash(t('deny.empty'));
      return;
    }
    this.net.sendUse(this.selSlot, dir);
  }

  /** single player: the combat world sees the cars as they are now, runs, and shows what happened */
  private stepWorld(dt: number) {
    const w = this.world!;
    this.syncViews(w);
    w.tick(dt);
    const ev = w.drain();
    for (let i = 0; i < ev.length; i++) this.onCombatEvent(ev[i]);
    for (const r of this.racers) {
      const p = w.players.get(r.cid);
      if (p) {
        r.points = p.score.total;
        r.hits = p.hits;
      }
    }
  }

  private syncViews(w: CombatWorld) {
    for (const r of this.racers) {
      const p = w.players.get(r.cid);
      if (p) this.syncView(r, p);
    }
  }

  /** what the combat world knows about a car (the same fields the host fills from car states) */
  private syncView(r: Racer, p: CombatPlayer) {
    const v = p.car;
    v.x = r.x;
    v.y = r.y;
    v.z = r.z;
    v.vx = r.vx;
    v.vz = r.vz;
    v.heading = r.heading;
    v.speed = r.speed;
    v.d = r.lastD;
    v.lat = r.lat;
    v.index = r.trackIndex;
    v.sc = r.sc;
    v.s = r.scS;
    v.progress = r.progress;
    v.place = r.place;
    v.air = r.airborne;
    v.falling = r.fallingT > 0;
    v.finished = r.finished;
    v.active = !r.out;
    v.drift = r.driftAmt;
  }

  /** LAN / online: the host's combat snapshots and events, in the order they came */
  private netCombat(dt: number) {
    const m = this.mirror!;
    const list = this.net!.takeCombat();
    for (let i = 0; i < list.length; i++) {
      const u = list[i];
      if (u.snap) m.apply(u.snap);
      else m.push(u.events);
    }
    m.advance(dt);
    const ev = m.drain();
    for (let i = 0; i < ev.length; i++) this.onCombatEvent(ev[i]);
  }

  /** a wall hit or a fall of a car this game drives: the combat (or the host) works out the damage */
  private reportImpact(r: Racer, what: 'wall' | 'fall', speed: number) {
    if (!this.drives(r) || this.phase === 'countdown' || this.phase === 'intro') return;
    if (this.time - r.lastImpact < IMPACT_EVERY) return;
    r.lastImpact = this.time;
    if (this.world) this.world.reportImpact(r.cid, what, speed);
    else if (this.net && r === this.player) this.net.sendImpact(what, Math.round(speed * 10) / 10);
  }

  /** two cars crashed into each other with this closing speed (m/s) */
  private reportBump(a: Racer, b: Racer, rel: number) {
    if (this.phase === 'countdown' || this.phase === 'intro') return;
    if (this.world) {
      // the world counts one contact of a pair once
      this.world.collide(a.cid, b.cid, rel);
      return;
    }
    if (!this.net) return;
    // online every driver reports the contacts of the own car; the host counts each one once
    const other = a === this.player ? b : b === this.player ? a : null;
    if (!other) return;
    const last = this.bumpAt.get(other.cid) ?? -Infinity;
    if (this.time - last < BUMP_EVERY) return;
    this.bumpAt.set(other.cid, this.time);
    this.net.sendBump(other.cid, Math.round(rel * 10) / 10);
  }

  /** what a hit or an ability does to a car this game drives */
  private applyFx(r: Racer, fx: Effect) {
    switch (fx.k) {
      case 'launch':
        r.airborne = true;
        r.vy = Math.max(r.vy, fx.vy);
        r.spinT = Math.max(r.spinT, fx.spin);
        r.speed *= fx.speed;
        r.vx *= fx.speed;
        r.vz *= fx.speed;
        break;
      case 'spin':
        r.spinT = Math.max(r.spinT, fx.spin);
        r.speed *= fx.speed;
        break;
      case 'jolt':
        r.speed *= fx.speed;
        r.wobbleT = Math.max(r.wobbleT, fx.wobble);
        break;
      case 'push':
        r.vx += fx.ix;
        r.vz += fx.iz;
        r.speed = r.vx * Math.sin(r.heading) + r.vz * Math.cos(r.heading);
        r.rig.impact(4);
        break;
      case 'shock':
        r.shockT = fx.t;
        r.shockSlow = fx.slow;
        break;
      case 'boost':
        r.boostT = Math.max(r.boostT, fx.t);
        r.boostPull = fx.pull;
        r.brakeT = 0;
        break;
      case 'brake':
        r.brakeT = fx.t;
        r.brakeDecel = fx.decel;
        r.brakeFloor = fx.floor;
        r.boostT = 0;
        break;
      case 'disable':
        r.disabledT = fx.t;
        r.boostT = 0;
        r.spinT = Math.max(r.spinT, 0.6);
        break;
      case 'recover':
        r.disabledT = 0;
        r.invulnT = Math.max(r.invulnT, R.HEALTH.RECOVER_INVULN);
        break;
      case 'clear':
        r.shockT = 0;
        r.spinT = 0;
        r.wobbleT = 0;
        r.swayT = 0;
        break;
    }
  }

  /** a line in the HUD's event feed */
  private pushFeed(text: string, tone: FeedItem['tone'], pts?: number, mul?: number, ability?: AbilityId | null) {
    this.feed.unshift({ id: ++this.feedId, text: mul && mul > 1 ? `${text} ×${Math.round(mul * 10) / 10}` : text, pts, tone, ability: ability ?? undefined, until: this.time + 3.2 });
    if (this.feed.length > 5) this.feed.length = 5;
  }

  /**
   * Something happened in the combat (decided by the world here, or by the host): show it, and
   * apply what it does to the cars this game drives. Every event is handled exactly once.
   */
  private onCombatEvent(e: CombatEvent) {
    const me = this.player;
    const src = e.src >= 0 ? this.byCidMap.get(e.src) : undefined;
    const dst = e.dst >= 0 ? this.byCidMap.get(e.dst) : undefined;
    const mine = !!src && src === me;
    const atMe = !!dst && dst === me;
    if (e.fx && dst && this.drives(dst)) this.applyFx(dst, e.fx);
    this.coach?.fight(e);
    if (e.fx?.k === 'push' && dst) {
      // every screen shows the car swaying and the wave's arcs over it
      dst.swayT = dst.swayFor = Math.max(0.1, e.fx.sway);
      dst.swaySide = e.fx.ix * Math.cos(dst.heading) - e.fx.iz * Math.sin(dst.heading) > 0 ? -1 : 1;
      dst.arcT = 1.1;
      dst.arcColor = WAVE_ARC;
    }
    const ex = e.x ?? 0;
    const ez = e.z ?? 0;
    switch (e.type) {
      case 'pickup': {
        // src -1: a pickup came back
        if (e.src < 0 || !e.ability) break;
        this.particles.burst(ex, (src?.y ?? this.yAt(ex, ez)) + 1.6, ez, 18, 7, [ABILITY_INFO[e.ability].color, '#ffffff'], 0.6, 0.5, 6);
        if (mine) {
          this.stats.boxes++;
          audio.pickup();
          this.pushFeed(abilityName(e.ability), 'info', undefined, undefined, e.ability);
          // nothing selected yet: select what was just picked up
          const slot = typeof e.combo === 'number' ? e.combo : -1;
          if (slot >= 0 && !this.stateOf(me)?.slots[this.selSlot]) this.selSlot = slot;
        }
        break;
      }
      case 'deny':
        if (mine) {
          audio.deny();
          this.flash(t(`deny.${e.why ?? 'empty'}` as TKey));
        }
        break;
      case 'use':
        if (mine) this.stats.items++;
        break;
      case 'launch':
        if (src && this.near(src, 70)) {
          if (e.ability === 'bolt') audio.bolt();
          else audio.shoot();
        }
        break;
      case 'hit':
        this.showHit(e, src, dst);
        break;
      case 'block':
        if (typeof e.shield !== 'number' && e.ability === 'shunt') {
          // a drift shook off a homing shunt (src: the driver who dodged, dst: the shooter)
          if (src) this.particles.burst(src.x, src.y + 0.6, src.z, 16, 6, ['#fbbf24', '#60a5fa', '#ffffff'], 0.5, 0.4, 8);
          if (mine) {
            audio.dodge();
            this.flash(t('msg.dodged'));
          } else if (atMe && src) this.flash(t('msg.dodgedOther', { name: src.name }));
          break;
        }
        if (src) {
          this.particles.burst(src.x, src.y + 1.2, src.z, 26, 9, ['#e2e8f0', '#ffffff'], 0.6, 0.45);
          src.rig.shieldHit();
        }
        if (mine || atMe) audio.shield();
        if (mine) this.flash(t('msg.shieldBlock'));
        break;
      case 'intercept':
      case 'miss':
        if (typeof e.x === 'number') this.particles.burst(ex, this.yAt(ex, ez) + 1.5, ez, 14, 6, ['#fde68a', '#ffffff'], 0.4, 0.35, 8);
        break;
      case 'shieldUp':
        if (dst && (atMe || this.near(dst, 60))) audio.shield();
        break;
      case 'shieldBreak':
        if (dst) this.particles.burst(dst.x, dst.y + 1.2, dst.z, 40, 11, ['#cbd5e1', '#f8fafc', '#ffffff'], 0.7, 0.5);
        if (atMe) this.flash(t('msg.shieldBreak'));
        break;
      case 'mineDrop':
        if (src && (mine || this.near(src, 60))) audio.drop();
        break;
      case 'mineHit':
        if (typeof e.x === 'number') this.explosion(ex, (dst?.y ?? this.yAt(ex, ez)) + 1, ez);
        break;
      case 'shockField':
        if (mine || atMe) audio.shock();
        if (atMe) this.flash(t('msg.shockWarn'));
        break;
      case 'shockHit':
        if (dst) {
          this.particles.burst(dst.x, dst.y + 1.4, dst.z, 30, 8, ['#bfe9ff', ABILITY_INFO.shock.color, '#ffffff'], 0.5, 0.4);
          dst.arcT = R.SHOCK.DURATION;
          dst.arcColor = SHOCK_ARC;
        }
        if (atMe) this.flash(t('msg.shocked'));
        break;
      case 'barge':
        if (src) {
          this.combatFx.wave(src, e.dmg ?? R.BARGE.RADIUS, e.dir === -1);
          if (mine || this.near(src, 80)) audio.barge();
          if (mine) this.shake = Math.max(this.shake, 0.35);
        }
        break;
      case 'repair':
        if (dst) {
          this.particles.burst(dst.x, dst.y + 1, dst.z, 28, 5, ['#86efac', '#22c55e', '#ffffff'], 0.7, 0.6, -3);
          if (atMe || this.near(dst, 50)) audio.repair();
        }
        break;
      case 'disable':
        if (dst) {
          this.explosion(dst.x, dst.y + 1, dst.z);
          this.smoke.burst(dst.x, dst.y + 1, dst.z, 26, 4, ['#111827', '#374151', '#4b5563'], 2.6, 1.2, -1.5);
        }
        if (atMe) {
          audio.disabled();
          this.flash(t('msg.disabled'));
        } else if (mine && dst) this.flash(t('msg.youDisabled', { name: dst.name }));
        break;
      case 'recover':
        if (atMe) this.flash(t('msg.recovered'));
        break;
      case 'nitro':
        if (dst && (atMe || this.near(dst, 50))) audio.boost();
        if (atMe) this.shake = Math.max(this.shake, 0.15);
        break;
      case 'brake':
        if (dst && (atMe || this.near(dst, 50))) audio.airBrake();
        break;
      case 'score':
        if (mine && e.score) this.pushFeed(t(`sc.${e.reason ?? 'hit'}` as TKey), 'good', e.score, e.combo, e.ability);
        break;
      default:
        break;
    }
  }

  /** height of the road at a place */
  private yAt(x: number, z: number) {
    return this.track.levelAt(this.track.project(x, z));
  }

  private showHit(e: CombatEvent, src: Racer | undefined, dst: Racer | undefined) {
    if (!dst) return;
    const me = this.player;
    const heavy = e.kind === 'projectile' || e.kind === 'explosion' || e.kind === 'hazard';
    if (heavy && e.ability !== 'barge' && e.ability !== 'shock' && e.ability !== 'bolt') this.explosion(dst.x, dst.y + 1, dst.z);
    else if (e.ability === 'barge') this.particles.burst(dst.x, dst.y + 1, dst.z, 34, 11, ['#ffd166', '#c084fc', '#ede9fe', '#ffffff'], 0.5, 0.55, 14);
    else this.particles.burst(dst.x, dst.y + 1, dst.z, e.ability === 'bolt' ? 12 : 16, 8, ['#ffd166', '#ffffff'], 0.45, 0.35, 12);
    this.stats.hits++;
    const dmg = Math.round(e.dmg ?? 0);
    if (dst === me) {
      this.shake = Math.max(this.shake, heavy ? (e.ability === 'bolt' ? 0.3 : 0.8) : Math.min(0.5, dmg * 0.04));
      if (heavy) audio.hit();
      if (dmg >= 3) this.pushFeed(`−${dmg} ${t('hud.hp')}`, 'bad', undefined, undefined, e.ability);
      if (e.ability && e.ability !== 'bolt' && e.ability !== 'shock') this.flash(t('msg.hitBy', { what: abilityName(e.ability) }));
      // driving into a mine is the player's own mistake
      if (e.ability === 'mine') this.addMistake();
    } else if (src === me && e.ability && e.ability !== 'bolt') {
      this.flash(t('msg.hitOn', { name: dst.name }));
    }
  }

  /** a homing shot is locked on this car (the marker over bots, the radar for the player) */
  private lockDist(r: Racer): number {
    return this.lockOn(r).dist;
  }

  /** the nearest homing rocket locked on this car, whether it comes from the front, its seconds left */
  private lockOn(r: Racer): { dist: number; front: boolean; life: number } {
    let best = Infinity;
    let front = false;
    let life = 0;
    const shots = this.combat.shots;
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i];
      if (s.kind === 'bolt' || s.target !== r.cid) continue;
      const d = Math.hypot(s.x - r.x, s.z - r.z);
      if (d < best) {
        best = d;
        life = s.life;
        front = (s.x - r.x) * Math.sin(r.heading) + (s.z - r.z) * Math.cos(r.heading) > 0;
      }
    }
    return { dist: best, front, life };
  }

  /** seconds until the player's own rocket destroys itself (the newest one), null when none is flying */
  private ownRocket(): number | null {
    let id = -1;
    let life = 0;
    for (const s of this.combat.shots) {
      if (s.kind !== 'shunt' || s.owner !== this.player.cid || s.id < id) continue;
      id = s.id;
      life = s.life;
    }
    return id >= 0 ? life : null;
  }

  // ======================================================================== LAN multiplayer

  private byNetId(id: number): Racer | undefined {
    return this.byCidMap.get(id);
  }

  /** another player's car: position and visual state come from the interpolated snapshots */
  private applyRemote(r: Racer) {
    const s = this.netState;
    if (!this.net!.sampleRemote(r.netId, s)) return;
    r.x = s.x;
    r.y = s.y;
    r.z = s.z;
    r.vx = s.vx;
    r.vy = s.vy;
    r.vz = s.vz;
    r.heading = s.heading;
    r.speed = s.speed;
    r.steer = s.steer;
    const f = s.flags;
    const f2 = s.flags2;
    const wasAir = r.airborne;
    r.lastThrottle = f & F_THROTTLE ? 1 : 0;
    r.lastBrake = f & F_BRAKE ? 1 : 0;
    r.boostT = f & F_BOOST ? 1 : 0;
    r.airborne = (f & F_AIR) !== 0;
    r.fallingT = f & F_FALLING ? 0.8 : 0;
    r.spinT = f2 & F2_SPIN ? 0.5 : 0;
    if (wasAir && !r.airborne) r.rig.impact(3);
    r.invulnT = f2 & F2_INVULN ? 1 : 0;
    r.driftAmt = s.drift;
    r.spinVis = s.spin;
    const pr = this.track.project(r.x, r.z, r.trackIndex);
    r.trackIndex = pr.index;
    r.lastD = pr.d;
    r.lat = pr.lat;
    r.sc = pr.sc;
    r.scS = pr.s;
  }

  /** the local car's state goes to the host (throttled inside the link) */
  private sendNetState() {
    const p = this.player;
    const s = this.netState;
    s.t = performance.now();
    s.x = p.x;
    s.y = p.y;
    s.z = p.z;
    s.vx = p.vx;
    s.vy = p.vy;
    s.vz = p.vz;
    s.heading = p.heading;
    s.speed = p.speed;
    s.steer = p.steer;
    s.flags =
      (p.lastThrottle > 0 ? F_THROTTLE : 0) |
      (p.lastBrake > 0 ? F_BRAKE : 0) |
      (p.driftT > 0 ? F_DRIFT : 0) |
      (p.boostT > 0 ? F_BOOST : 0) |
      (this.bubbleUp(p) ? F_SHIELD : 0) |
      (p.airborne ? F_AIR : 0) |
      (p.fallingT > 0 ? F_FALLING : 0);
    s.flags2 = (p.spinT > 0 ? F2_SPIN : 0) | (p.invulnT > 0 ? F2_INVULN : 0) | (p.teleported ? F2_TELEPORT : 0);
    s.drift = p.driftAmt;
    s.spin = p.spinVis;
    if (this.net!.pushLocal(s)) p.teleported = false;
  }

  private handleNetEvents(events: RaceEvent[]) {
    for (const ev of events) {
      switch (ev.k) {
        case 'left': {
          const r = this.byNetId(ev.id);
          if (r?.remote) this.removeRacer(r);
          break;
        }
        case 'correct': {
          // the host rejected our car state: back to the last position it accepted
          const p = this.player;
          const pr = this.track.project(ev.x, ev.z);
          let delta = pr.d - p.lastD;
          if (delta > this.track.length / 2) delta -= this.track.length;
          if (delta < -this.track.length / 2) delta += this.track.length;
          p.progress += delta;
          p.x = ev.x;
          p.z = ev.z;
          p.heading = ev.heading;
          p.vx = p.vz = p.vy = 0;
          p.speed = 0;
          p.fallingT = 0;
          p.airborne = false;
          this.onRoad(p);
          p.teleported = true;
          break;
        }
      }
    }
  }

  /** a player left the match: their car disappears */
  private removeRacer(r: Racer) {
    const i = this.racers.indexOf(r);
    if (i < 0 || r === this.player) return;
    this.racers.splice(i, 1);
    this.byCidMap.delete(r.cid);
    for (let k = 0; k < 2; k++) this.skids.lift(String(r.id * 4 + k));
    r.tag?.dispose();
    r.rig.dispose();
    (r.warn.material as THREE.SpriteMaterial).map?.dispose();
    r.driver.dispose();
    this.scene.remove(r.model.root);
    r.model.root.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      for (const x of Array.isArray(mat) ? mat : mat ? [mat] : []) x.dispose();
    });
  }

  /** LAN: places, laps, finish and points come from the host */
  private netRank(net: RaceLink) {
    if (net.standingsVersion !== this.netStandingsVer) {
      this.netStandingsVer = net.standingsVersion;
      for (const r of this.racers) {
        const st = net.standings.get(r.netId);
        if (!st) continue;
        r.place = st.place;
        r.points = st.points;
        r.hits = st.hits;
        r.offline = st.status === 'reconnecting';
        if (r.remote) r.progress = st.progress;
        if (st.finished && !r.finished) {
          r.finished = true;
          r.finishTime = st.finishTime ?? this.raceTime;
          if (r.isPlayer) {
            this.phase = 'finished';
            audio.finish();
            this.flash(this.finishMessage(r.place));
          }
        }
      }
    }
    // lap messages from the local progress (instant feedback; the host confirms the finish)
    const p = this.player;
    if (this.battle || this.phase === 'countdown' || p.finished) return;
    const lap = Math.floor(p.progress / this.track.length) + 1;
    if (lap > p.lapShown && lap <= this.laps) {
      p.lapShown = lap;
      audio.lap();
      this.flash(this.lapMessage(lap));
    }
  }

  private near(r: Racer, dist: number) {
    const p = this.player;
    return (r.x - p.x) ** 2 + (r.z - p.z) ** 2 < dist * dist;
  }

  private explosion(x: number, y: number, z: number) {
    this.particles.burst(x, y, z, 60, 18, ['#fff3b0', '#ffb703', '#fb8500', '#ef233c'], 1.4, 0.7, 4, 4);
    this.smoke.burst(x, y, z, 24, 6, ['#4b5563', '#374151', '#6b7280'], 3, 1.4, -2);
    // the fireball comes from a pool (one shared sphere, a material per ball for its fade)
    let mesh = this.flashPool.pop();
    if (!mesh) {
      mesh = new THREE.Mesh(this.flashGeo, new THREE.MeshBasicMaterial({ color: '#ffb703', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
      this.scene.add(mesh);
    }
    mesh.visible = true;
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(1);
    this.flashes.push({ mesh, life: 0.45, max: 0.45, size: 6 });
    const d = Math.hypot(x - this.player.x, z - this.player.z);
    if (d < 60) {
      this.shake = Math.max(this.shake, 1 - d / 60);
      audio.explosion();
    }
  }

  /** a point on a shortcut's centre line; past either end it continues on the main road */
  private shortcutPoint(sc: Shortcut, s: number): { x: number; z: number } {
    const tr = this.track;
    if (s >= 0 && s <= sc.length) return tr.scPoint(sc, s);
    return tr.pointAt(tr.scToD(sc, s), sc.side * tr.halfWidth * 0.3);
  }

  /**
   * A bot heading for a point beyond an island nose of its shortcut would cut the corner through the
   * nose when the straight line to that point passes on the island's side of it: until the bot is
   * past the nose it aims just beside it instead.
   */
  private passNoses(r: Racer, sc: Shortcut, tp: { x: number; z: number }) {
    const tr = this.track;
    for (const end of ['out', 'in'] as const) {
      const n = tr.nose(sc, end);
      if (!n) continue;
      const q = tr.scPoint(sc, n.s);
      const a = n.rows[n.rows.length - 1].p;
      // the point to pass the nose at, a little inside the shortcut
      const kx = a.x - q.nx * n.side * (CAR_R + 1.2);
      const kz = a.z - q.nz * n.side * (CAR_R + 1.2);
      const cx = kx - r.x;
      const cz = kz - r.z;
      const along = cx * q.tx + cz * q.tz;
      if (along <= 0 || cx * cx + cz * cz > 90 * 90) continue;
      const tx = tp.x - r.x;
      const tz = tp.z - r.z;
      if (tx * q.tx + tz * q.tz <= along) continue;
      const island = Math.sign(cx * (a.z - r.z) - cz * (a.x - r.x));
      if (Math.sign(cx * tz - cz * tx) === island) return { x: kx, z: kz };
    }
    return tp;
  }

  /** how sharply a shortcut bends `s` metres along it (1 / radius) */
  private shortcutCurv(sc: Shortcut, s: number) {
    const tr = this.track;
    if (s < 0 || s > sc.length - 4) return Math.abs(tr.sampleAt(tr.scToD(sc, s)).curv);
    const a = tr.scPoint(sc, s);
    const b = tr.scPoint(sc, s + 4);
    return Math.abs(wrapAngle(Math.atan2(b.tx, b.tz) - Math.atan2(a.tx, a.tz))) / 4;
  }

  /**
   * Which shortcut a bot is driving into or along (-1 = none). Whether it takes one is decided once
   * per approach, by difficulty: the thin wall costs 10 km/h, the side road saves a lot more.
   */
  private aiShortcutPlan(r: Racer): number {
    const tr = this.track;
    const ai = r.ai;
    if (r.sc >= 0) return r.sc;
    if (!tr.shortcuts.length) return -1;
    const d = r.lastD;
    for (let k = 0; k < tr.shortcuts.length; k++) {
      const sc = tr.shortcuts[k];
      const start = tr.wrapD(sc.dOut - sc.sOut);
      const to = tr.ahead(d, start);
      const since = tr.ahead(start, d);
      if (to < 150 && to > 25 && ai.scSeen !== k) {
        ai.scSeen = k;
        ai.scTake = this.rng.chance(this.diff.shortcut) ? k : -1;
      } else if (ai.scSeen === k && to >= 150 && since > sc.sOut + 60) ai.scSeen = -1;
    }
    if (ai.scTake < 0) return -1;
    const sc = tr.shortcuts[ai.scTake];
    const start = tr.wrapD(sc.dOut - sc.sOut);
    if (tr.ahead(d, start) < 150 || tr.ahead(start, d) < sc.sOut + 12) return ai.scTake;
    // counted on the main road for a moment where the two overlap: still on its way
    if (tr.ahead(start, d) < sc.sIn && tr.onShortcut(r.x, r.z, 0, false)?.sc === ai.scTake) return ai.scTake;
    // driven through (or missed)
    ai.scTake = -1;
    return -1;
  }

  // ======================================================================== AI

  private aiControl(r: Racer, dt: number): Controls {
    if (this.track.oval) return this.aiArena(r, dt);
    const tr = this.track;
    const ai = r.ai;
    const p = this.sheltered(r) ? r.params : r.slick;
    // on a slippery road a bot steers and brakes earlier and takes the bends more slowly
    const hold = p.grip / r.params.grip;
    const hw = tr.halfWidth;
    const d = r.lastD;
    const absS = Math.abs(r.speed);
    const df = this.diff;

    ai.laneTimer -= dt;
    if (ai.laneTimer <= 0) {
      ai.laneTarget = this.rng.range(-hw * 0.55, hw * 0.55);
      ai.laneTimer = this.rng.range(2.5, 5.5);
    }
    // weaker bots drift across the road instead of holding a line
    let lane = ai.laneTarget + Math.sin(this.time * 0.6 + r.id * 1.7) * hw * 0.35 * df.wobble;
    let fullThrottle = false;

    // strong bots line up for boost pads
    if (df.pads) {
      for (const b of tr.boosts) {
        const a = tr.ahead(d, b.d);
        if (a > 8 && a < 70) {
          lane = b.lat;
          break;
        }
      }
    }

    // battle: chase the nearest opponent ahead
    if (this.battle) {
      let best: Racer | null = null;
      let bestA = 90;
      for (const o of this.racers) {
        if (o === r) continue;
        const a = tr.ahead(d, o.lastD);
        if (a > 4 && a < bestA) {
          bestA = a;
          best = o;
        }
      }
      if (best) lane = best.lat;
    }

    // a free slot: drive through the nearest pickup of the next row
    if (this.wantsPickup(r)) {
      for (const row of tr.itemRows) {
        const a = tr.ahead(d, row);
        if (a > 6 && a < 70) {
          let bestLat = lane;
          let bestDiff = Infinity;
          for (const k of this.combat.pickups) {
            if (!k.active || Math.abs(k.d - row) > 1) continue;
            const diff = Math.abs(k.lat - r.lat);
            if (diff < bestDiff) {
              bestDiff = diff;
              bestLat = k.lat;
            }
          }
          lane = bestLat;
          break;
        }
      }
    }

    // the jump: line up in the middle and floor it
    const g = tr.gap;
    if (g) {
      const toRamp = tr.ahead(d, g.rampStart);
      if (toRamp < 110 || (d > g.rampStart - 5 && d < g.gapEnd + 5)) {
        lane = 0;
        fullThrottle = true;
      }
    }

    // avoid barricades and hazards
    const avoid = (oLat: number, half: number) => {
      if (Math.abs(lane - oLat) < half + 2.8) {
        const left = oLat - half - 4;
        const right = oLat + half + 4;
        const canL = left > -hw + 2.5;
        const canR = right < hw - 2.5;
        if (canL && canR) lane = Math.abs(left - r.lat) < Math.abs(right - r.lat) ? left : right;
        else lane = canL ? left : right;
      }
    };
    // a bot heading for a shortcut lines up with its entrance (still dodging what is in the way)
    const plan = this.aiShortcutPlan(r);
    // how far along that shortcut the bot is (negative: still on its way to where it starts)
    let pathS: number | null = null;
    if (plan >= 0) {
      const sc = tr.shortcuts[plan];
      const start = tr.wrapD(sc.dOut - sc.sOut);
      const since = tr.ahead(start, d);
      pathS = r.sc === plan ? r.scS : since < sc.sOut + 12 ? since : -tr.ahead(d, start);
      lane = sc.side * hw * 0.3;
    }
    for (const b of tr.barriers) {
      if (b.brokenT > 0) continue;
      const a = tr.ahead(d, b.d);
      if (a > 0 && a < 60) avoid(b.lat, b.width / 2);
    }
    // mines and shock fields on the road (a bot sees them like a driver does)
    const w = this.world;
    if (w) {
      for (const m of w.mines) {
        if (m.d < 0 || w.time < m.landAt) continue;
        const a = tr.ahead(d, m.d);
        if (a > 0 && a < 40) avoid(m.lat, m.radius * 0.8);
      }
      for (const f of w.fields) {
        if (f.d < 0 || f.owner === r.cid) continue;
        const a = tr.ahead(d, f.d);
        if (a > 0 && a < 55) avoid(f.lat, f.radius * 0.8);
      }
    }
    lane = clamp(lane, -hw + 2.5, hw - 2.5);
    ai.lane += (lane - ai.lane) * damp(1.6, dt);

    // steering towards a look-ahead point; speed: slow down for upcoming curves
    const look = 9 + absS * (0.55 + 0.0 * (1 - hold));
    const horizon = Math.max(20, (absS * 1.7) / Math.sqrt(p.brake / r.params.brake));
    let tp: { x: number; z: number };
    // sharpest bend ahead on the main road and on the shortcut the bot is heading for
    let maxCurv = 0;
    let scCurv = 0;
    if (pathS !== null) {
      const sc = tr.shortcuts[plan];
      tp = pathS + look >= 0 ? this.passNoses(r, sc, this.shortcutPoint(sc, pathS + look)) : tr.pointAt(d + look, ai.lane);
      for (let k = 0; k < horizon; k += 4) {
        const s = pathS + k;
        const c = this.shortcutCurv(sc, s);
        if (s >= 0 && s <= sc.length - 4) scCurv = Math.max(scCurv, c);
        else maxCurv = Math.max(maxCurv, c);
      }
    } else {
      tp = tr.pointAt(d + look, ai.lane);
      for (let k = 0; k < horizon; k += 4) maxCurv = Math.max(maxCurv, Math.abs(tr.sampleAt(d + k).curv));
    }
    const desired = Math.atan2(tp.x - r.x, tp.z - r.z);
    const diff = wrapAngle(desired - r.heading);
    let steer = clamp(-diff * 2.6, -1, 1);
    // the fastest speed a bend can be taken at with this much of the steering lock, and without
    // sliding wide (the slide grows with turning speed / grip)
    const cornerSpeed = (curv: number, rate: number) =>
      curv > 0.0005 ? Math.min(rate / (curv + (0.32 * rate) / p.maxSpeed), (0.2 * p.grip) / curv) * df.corner : 999;
    // a shortcut is narrow, so there the bot keeps some lock in hand: fast cars that steer badly
    // ran wide off a shortcut's entry curve into the island
    const safe = Math.min(cornerSpeed(maxCurv, p.turnRate), cornerSpeed(scCurv, p.turnRate * 0.7));
    let targetSpeed = Math.min(p.maxSpeed * 1.5, safe * (0.8 + 0.2 * hold)) * ai.skill;
    // boost speed is shed before a real bend and before a shortcut's narrow entrance: at that speed
    // the bot steers too late and ran into the wall on the outside
    if (Math.max(maxCurv, scCurv) > 0.006 || (pathS !== null && pathS > -80 && pathS < tr.shortcuts[plan].sOut + 10))
      targetSpeed = Math.min(targetSpeed, p.maxSpeed);
    if (fullThrottle) targetSpeed = 999;

    let throttle = absS < targetSpeed ? 1 : 0;
    let brake = r.speed > targetSpeed + 4 ? 1 : 0;

    // driving mistakes of weaker bots: lifting off and running wide for a moment
    if (ai.slipT > 0) {
      ai.slipT -= dt;
      throttle = 0;
      steer = clamp(steer + Math.sin(this.time * 7 + r.id) * 0.6, -1, 1);
    } else if (!fullThrottle && this.rng.chance(df.slips * dt)) ai.slipT = this.rng.range(0.5, 1.1);

    if (ai.stuckT > 1.5) ({ throttle, brake, steer } = this.unstick(r, steer));

    // a homing shunt is coming: some bots try to shake it off with a drift
    let drift = false;
    if (this.dodging(r, absS)) {
      drift = true;
      throttle = 1;
      brake = 0;
      steer = Math.abs(steer) > 0.25 ? Math.sign(steer) : 1;
    }

    if (!this.battle && !r.isPlayer) r.rubber += (this.rubberTarget(r) - r.rubber) * damp(0.5, dt);
    this.aiAbilities(r, dt, Math.max(maxCurv, scCurv));
    return { throttle, brake, steer, drift };
  }

  /**
   * Rubber banding by difficulty. On "impossible" a clean driver (≤ 3 mistakes) can still catch
   * the leaders; after the 4th mistake the bots stop waiting and pull away.
   */
  private rubberTarget(r: Racer) {
    const df = this.diff;
    const gap = r.progress - this.player.progress;
    if (this.cfg.difficulty === 'impossible') {
      if (this.mistakes > MAX_MISTAKES) return 1.06;
      return gap > 30 ? 0.95 : gap < -60 ? df.rubberBehind : 1;
    }
    return gap > 120 ? df.rubberAhead : gap < -120 ? df.rubberBehind : 1;
  }

  /** a bot with a free slot goes for the pickups */
  private wantsPickup(r: Racer) {
    if (!this.abilities) return false;
    const p = this.world?.players.get(r.cid);
    return !!p && p.slots.some((x) => x === null);
  }

  /** a bot holding something to attack with (hunts rivals in the arena) */
  private armed(r: Racer) {
    const p = this.world?.players.get(r.cid);
    return !!p && p.slots.some((x) => !!x && (x.ability === 'shunt' || x.ability === 'bolt' || x.ability === 'barge'));
  }

  /** a homing shunt locked on this bot is close: whether the bot drifts to shake it off */
  private dodging(r: Racer, absS: number) {
    const w = this.world;
    if (!w) return false;
    const ai = r.ai;
    for (const s of w.shots) {
      if (s.dead || s.kind !== 'shunt' || s.target !== r.cid) continue;
      if ((s.x - r.x) ** 2 + (s.z - r.z) ** 2 > 42 * 42) continue;
      if (ai.dodgeFor !== s.id) {
        ai.dodgeFor = s.id;
        ai.willDodge = this.rng.chance(this.diff.dodge);
      }
      if (ai.willDodge && absS > 13) return true;
    }
    return false;
  }

  /** bots use their slots by the same rules as players: they ask the combat world, which can refuse */
  private aiAbilities(r: Racer, dt: number, curv: number) {
    const w = this.world;
    // the player's car is driven by the AI after the finish, but never fights for the player
    if (!w || !this.abilities || (r.isPlayer && !this.autopilot)) return;
    const p = w.players.get(r.cid);
    if (!p) return;
    const ai = r.ai;
    if (p.slots.some((x) => x !== null)) ai.holdT += dt;
    else ai.holdT = 0;
    ai.itemT -= dt;
    if (ai.itemT > 0) return;
    ai.itemT = this.rng.range(this.diff.itemDelay[0], this.diff.itemDelay[1]);
    const tr = this.track;
    let bend = curv;
    if (!tr.oval) for (let k = 0; k < 150 && bend < 0.012; k += 6) bend = Math.max(bend, Math.abs(tr.sampleAt(r.lastD + k).curv));
    // nitro is kept for later before a shortcut's narrow entrance and before the big jump
    const busy = ai.scTake >= 0 || (!!tr.gap && tr.ahead(r.lastD, tr.gap.rampStart) < 120);
    const c = aiChoose(w, p, { bend, busy, aggression: this.diff.aggression, held: ai.holdT });
    if (c && w.use(r.cid, c.slot, c.dir)) {
      ai.holdT = 0;
      // more bullets in the slot: the next one follows quickly
      if (p.slots[c.slot]) ai.itemT = this.rng.range(0.2, 0.45);
    }
  }

  /** Battle-arena bots: hunt rivals, collect boxes, wander, keep off the wall */
  private aiArena(r: Racer, dt: number): Controls {
    const tr = this.track;
    const o = tr.oval!;
    const ai = r.ai;
    const p = r.params;
    const absS = Math.abs(r.speed);
    const fx = Math.sin(r.heading);
    const fz = Math.cos(r.heading);
    let tx: number | null = null;
    let tz = 0;

    if (this.wantsPickup(r)) {
      // nearest pickup, preferring ones in front
      let best = Infinity;
      for (const b of this.combat.pickups) {
        if (!b.active) continue;
        const dx = b.x - r.x;
        const dz = b.z - r.z;
        const dist = Math.hypot(dx, dz);
        const s = dist * ((dx * fx + dz * fz) / (dist || 1) > 0 ? 1 : 2.2);
        if (s < best) {
          best = s;
          tx = b.x;
          tz = b.z;
        }
      }
    } else if (this.armed(r)) {
      // hunt the closest rival, but never ram one: two hunters used to push nose to nose until
      // they were both put back
      let best = Infinity;
      for (const t2 of this.racers) {
        if (t2 === r || t2.fallingT > 0) continue;
        const dist = Math.hypot(t2.x - r.x, t2.z - r.z);
        if (dist < best && dist > 10) {
          best = dist;
          tx = t2.x + t2.vx * 0.4;
          tz = t2.z + t2.vz * 0.4;
        }
      }
    }
    if (tx === null) {
      ai.wpT -= dt;
      if (ai.wpT <= 0 || Math.hypot(ai.wpX - r.x, ai.wpZ - r.z) < 12) {
        const a = this.rng.range(0, Math.PI * 2);
        const k = this.rng.range(0.15, 0.8);
        ai.wpX = Math.cos(a) * o.a * k;
        ai.wpZ = Math.sin(a) * o.b * k;
        ai.wpT = this.rng.range(3, 6);
      }
      tx = ai.wpX;
      tz = ai.wpZ;
    }
    // steer around intact barricades in the way
    for (const b of tr.barriers) {
      if (b.brokenT > 0) continue;
      const dx = b.x - r.x;
      const dz = b.z - r.z;
      const ahead = dx * fx + dz * fz;
      if (ahead < 0 || ahead > 20) continue;
      const side = dx * fz - dz * fx;
      if (Math.abs(side) < b.width / 2 + 2.5) {
        const push = side > 0 ? -1 : 1;
        tx = r.x + fx * 15 + fz * push * 9;
        tz = r.z + fz * 15 - fx * push * 9;
        break;
      }
    }
    // keep away from the outer wall
    const lx = r.x + fx * (8 + absS * 0.6);
    const lz = r.z + fz * (8 + absS * 0.6);
    if (tr.ovalValue(lx, lz) > 0.85) {
      tx = r.x * 0.2;
      tz = r.z * 0.2;
    }
    const desired = Math.atan2(tx - r.x, tz - r.z);
    const diff = wrapAngle(desired - r.heading);
    let steer = clamp(-diff * 2.4, -1, 1);
    const targetSpeed = p.maxSpeed * ai.skill * (1 - Math.min(0.6, Math.abs(diff) * 0.45));
    let throttle = absS < targetSpeed ? 1 : 0;
    let brake = r.speed > targetSpeed + 5 ? 1 : 0;
    if (ai.stuckT > 1.5) ({ throttle, brake, steer } = this.unstick(r, steer));
    let drift = false;
    if (this.dodging(r, absS)) {
      drift = true;
      throttle = 1;
      brake = 0;
      steer = Math.abs(steer) > 0.25 ? Math.sign(steer) : 1;
    }
    this.aiAbilities(r, dt, 0);
    return { throttle, brake, steer, drift };
  }

  /**
   * A stuck bot backs out with the wheel turned the other way; but when the car it is jammed against
   * sits behind it, backing up only pushes into that car, so it pulls away forwards instead.
   */
  private unstick(r: Racer, steer: number): { throttle: number; brake: number; steer: number } {
    const fx = Math.sin(r.heading);
    const fz = Math.cos(r.heading);
    let near: Racer | null = null;
    let best = (CAR_R * 2.5) ** 2;
    for (const o of this.racers) {
      if (o === r || o.fallingT > 0) continue;
      const d2 = (o.x - r.x) ** 2 + (o.z - r.z) ** 2;
      if (d2 < best) {
        best = d2;
        near = o;
      }
    }
    if (near) {
      const dx = near.x - r.x;
      const dz = near.z - r.z;
      const ahead = (dx * fx + dz * fz) / (Math.sqrt(best) || 1);
      if (ahead < -0.2) {
        // the jam is behind: drive off, turning away from it
        const side = dx * fz - dz * fx;
        return { throttle: 1, brake: 0, steer: side > 0 ? 1 : -1 };
      }
    }
    return { throttle: 0, brake: 1, steer: -steer };
  }

  // ======================================================================== race state

  private rank() {
    if (this.net) {
      this.netRank(this.net);
      return;
    }
    // combat race and score attack: the total score decides (ties: race distance, hits)
    const byScore = MODE_RULES[this.mode].rankBy === 'score';
    const sorted = this.racers.filter((r) => !r.out).sort((a, b) => {
      if (byScore) return b.points - a.points || (this.battle ? 0 : b.progress - a.progress) || b.hits - a.hits || a.id - b.id;
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    sorted.forEach((r, i) => (r.place = i + 1));

    if (this.battle || this.phase === 'countdown') return;
    const L = this.track.length;
    for (const r of this.racers) {
      if (r.finished) continue;
      const lap = Math.floor(r.progress / L) + 1;
      if (lap > this.laps) {
        r.finished = true;
        r.finishTime = this.raceTime;
        if (r.isPlayer) {
          this.phase = 'finished';
          audio.finish();
          this.flash(this.finishMessage(r.place));
          this.endTimer = 6;
        }
      } else if (r.isPlayer && lap > r.lapShown) {
        r.lapShown = lap;
        if (this.coach?.active) continue;
        audio.lap();
        this.flash(this.lapMessage(lap));
      }
    }
  }

  private checkEnd(dt: number) {
    // online the host ends the match for everybody at the same time
    if (this.net) return;
    if (this.ended || this.phase === 'countdown' || this.phase === 'intro') return;
    if (this.battle) {
      if (this.raceTime >= this.duration && this.endTimer < 0) {
        this.phase = 'finished';
        this.endTimer = 2;
        audio.finish();
        this.flash(t('msg.timeUp'));
      }
    } else if (this.endTimer > 0 && this.racers.every((r) => r.finished)) {
      this.endTimer = Math.min(this.endTimer, 1.5);
    }
    if (this.endTimer > 0) {
      this.endTimer -= dt;
      if (this.endTimer <= 0) this.finishGame();
    }
  }

  private finishGame() {
    this.ended = true;
    this.rank();
    // the same pay as on a LAN / online host, times the difficulty
    const rows: ResultRow[] = [...this.racers]
      .sort((a, b) => a.place - b.place)
      .map((r) => {
        const sc: Scores = this.world?.players.get(r.cid)?.score ?? { racing: 0, combat: 0, skill: 0, total: r.points };
        const pay = raceCoins({ mode: this.cfg.mode.kind, place: r.place, points: sc.total, finished: r.finished || this.battle, laps: this.laps, duration: this.duration });
        return {
          name: r.name,
          isPlayer: r.isPlayer,
          color: r.def.color,
          carName: r.def.name,
          place: r.place,
          time: r.finished ? r.finishTime : null,
          points: sc.total,
          hits: r.hits,
          coins: Math.round(pay * this.diff.coinMul),
          score: { ...sc },
        };
      });
    const me = rows.find((r) => r.isPlayer)!;
    audio.quiet();
    this.cb.onFinish({
      mode: this.cfg.mode,
      mapName: this.mapName,
      rows,
      playerCoins: me.coins,
      playerPlace: me.place,
      mistakes: this.mistakes,
      storyLevel: this.cfg.storyLevel,
      distance: Math.round(this.player.dist),
      finished: this.player.finished || this.battle,
      bestLap: this.run.bestLap,
      assisted: this.run.assisted,
    });
  }

  /** the finish message: a win / the place, or the place by score in a combat race */
  private finishMessage(place: number) {
    if (MODE_RULES[this.mode].rankBy === 'score') return t('msg.finishScore', { place });
    return place === 1 ? t('msg.win') : t('msg.finish', { place });
  }

  private flash(msg: string) {
    this.message = msg;
    this.messageId++;
    this.pushHud();
  }

  private pushHud() {
    const p = this.player;
    const L = this.track.length;
    const cs = this.combat;
    const coach = this.coach?.hud ?? null;
    const standings: StandingRow[] = this.racers
      .filter((r) => !r.out)
      .sort((a, b) => a.place - b.place)
      .map((r) => {
        const st = cs?.players.get(r.cid);
        return {
          id: r.id,
          name: r.name,
          isPlayer: r.isPlayer,
          color: r.def.color,
          carId: r.def.id,
          place: r.place,
          lap: clamp(Math.floor(r.progress / L) + 1, 1, Math.max(1, this.laps)),
          points: st ? st.score.total : r.points,
          hp: st ? Math.round(st.hp) : R.HEALTH.MAX,
          shield: st && st.shieldT > 0 ? Math.round(st.shield) : 0,
          finished: r.finished,
          offline: r.offline,
          avatar: r.avatar,
        };
      });
    // the player's combat state: health, shield, the three slots, score and combo
    const me = cs?.players.get(p.cid);
    const now = cs?.time ?? 0;
    const full = !!me && me.slots.every((x) => x !== null);
    const oldest = me && full ? replaceSlot(me.slots) : -1;
    const slots: (SlotHud | null)[] = [];
    for (let i = 0; i < R.SLOTS; i++) {
      const x = me?.slots[i];
      slots.push(x ? { ability: x.ability, charges: x.charges, max: R.ABILITIES[x.ability].charges, wait: Math.max(0, me!.readyAt[x.ability] - now, me!.gcdUntil - now), oldest: i === oldest } : null);
    }
    const comboOn = !!me && me.combo.count > 0 && now <= me.combo.until;
    const lockOn = this.lockOn(p);
    const lock = lockOn.dist;
    while (this.feed.length && this.feed[this.feed.length - 1].until < this.time) this.feed.pop();
    const score: Scores = me ? { ...me.score } : { racing: 0, combat: 0, skill: 0, total: 0 };
    this.cb.onHud({
      phase: this.phase,
      countdown: this.phase === 'intro' ? 0 : Math.max(0, Math.ceil(this.countdown - 1)),
      // the car's real speed over the ground (what it covers per second, also in a slide), never scaled
      speedKmh: Math.round(kmh(groundSpeed(p))),
      gear: p.gearbox.gear,
      place: p.place,
      total: standings.length,
      lap: clamp(Math.floor(p.progress / L) + 1, 1, Math.max(1, this.laps)),
      laps: this.laps,
      time: this.raceTime,
      bestLap: this.laptimes.best,
      timeLeft: Math.max(0, this.duration - this.raceTime),
      boost: p.boostT,
      drift: p.driftAmt,
      mirrors: this.mirrorsOn,
      points: score.total,
      combat: {
        hp: me ? Math.round(me.hp) : R.HEALTH.MAX,
        hpMax: R.HEALTH.MAX,
        shield: me && me.shieldT > 0 ? Math.round(me.shield) : 0,
        shieldMax: me ? Math.round(me.shieldMax) : 0,
        shieldRear: !!me?.shieldRear,
        abilities: this.abilities && (!coach || this.coach!.abilities),
        slots,
        selected: this.selSlot,
        dir: this.selDir,
        score,
        combo: comboOn ? me!.combo.count : 0,
        comboMul: COMBO.STEPS[Math.min(COMBO.STEPS.length - 1, comboOn ? me!.combo.count : 0)],
        disabled: me ? me.disabledT : 0,
        critical: !!me && me.hp > 0 && me.hp <= R.HEALTH.CRITICAL,
        shocked: !!me && me.shockT > 0,
        incoming: lock < 200 ? { dist: Math.round(lock), front: lockOn.front, left: lockOn.life } : null,
        rocket: this.ownRocket(),
        feed: this.feed.map(({ id, text, pts, tone, ability }) => ({ id, text, pts, tone, ability })),
      },
      mistakes: this.mistakes,
      difficulty: this.cfg.difficulty,
      standings,
      message: this.message,
      messageId: this.messageId,
      coach,
      net: this.net ? { waiting: this.net.goAt === null, rtt: this.net.rtt, conn: this.net.connState, rxHz: this.net.rxHz, txHz: this.net.txHz } : null,
    });
  }

  // ======================================================================== visuals

  private syncModel(r: Racer, dt: number) {
    const m = r.model;
    m.root.position.set(r.x, r.y, r.z);
    // square on the road, uphill, downhill and on the ramps; in the air it levels out slowly
    const g = this.grade;
    const flying = r.airborne || r.fallingT > 0;
    if (flying) g.gx = g.gz = 0;
    else this.track.gradeAt(this.at(r), g);
    const follow = damp(flying ? 2.5 : 16, dt || 1);
    r.gx += (g.gx - r.gx) * follow;
    r.gz += (g.gz - r.gz) * follow;
    pose(m.root, r, r.heading);
    // body roll in bends and pitch under power / braking, by the car's own suspension
    const sp = r.rig.config.suspension;
    const ratio = r.speed / r.params.maxSpeed;
    // after a shock wave the body rocks from side to side
    // (counted here only for the cars of other players, which are not simulated)
    if (r.remote) r.swayT = Math.max(0, r.swayT - dt);
    r.arcT = Math.max(0, r.arcT - dt);
    const sway = this.swayOf(r);
    const rollTarget = (r.airborne ? 0 : r.steer * ratio * sp.roll) + (sway > 0 ? this.swayPhase(r) * 0.2 * sway : 0);
    const pitchGround = r.lastBrake > 0 && r.speed > 3 ? sp.pitch * 1.4 : r.lastThrottle > 0 && r.speed < r.params.maxSpeed * 0.9 ? -sp.pitch : 0;
    // (nose up is negative; in the air the nose follows the flight, whatever is left of the road's tilt)
    const pitchTarget = r.airborne ? clamp(-r.vy * 0.035, -0.4, 0.4) + r.gx * Math.sin(r.heading) + r.gz * Math.cos(r.heading) : pitchGround;
    r.rollVis += (rollTarget - r.rollVis) * damp(sway > 0 ? 14 : 6, dt || 1);
    r.pitchVis += (pitchTarget - r.pitchVis) * damp(5, dt || 1);
    m.body.rotation.set(r.pitchVis, r.spinVis, r.rollVis, 'YXZ');
    if (r.fallingT > 0) m.body.rotation.x = Math.min(0.9, (1.6 - r.fallingT) * 0.8);
    const spin = (r.speed * dt) / (m.wheelRadius * CAR_SCALE);
    for (const w of m.wheels) w.rotation.x += spin;
    for (const fp of m.frontPivots) fp.rotation.y = -r.steer * 0.45;
    // the driver looks into the corner
    if (r.seated && r.detail === 0) r.driver.look(-r.steer * 0.4);
    m.surf.brake.value += ((r.lastBrake > 0 || r.brakeT > 0 ? 3 : 0) - m.surf.brake.value) * damp(18, dt || 1);
    const cp = this.combat?.players.get(r.cid);
    const st = this.rigState;
    st.nitro = r.boostT > 0 && r.fallingT <= 0 ? Math.min(1, 0.55 + r.boostT) : 0;
    st.pop = r.fallingT <= 0 ? r.pop : 0;
    st.ground = r.airborne ? 0 : 1;
    st.shield = cp && cp.shield > 0 && cp.shieldT > 0 ? (cp.shieldRear ? -1 : 1) : 0;
    st.shieldLeft = cp ? Math.min(1, cp.shieldT / 1.2) : 0;
    st.health = cp ? cp.hp / R.HEALTH.MAX : 1;
    st.disabled = !!cp && cp.disabledT > 0;
    st.revs = clamp(Math.abs(r.speed) / r.params.maxSpeed, 0, 1) * (r.lastThrottle > 0 ? 1 : 0.6);
    st.arc = Math.min(1, r.arcT * 2);
    st.arcColor = r.arcColor;
    r.rig.update(st, dt, this.time);
    // invulnerable for a moment after a respawn or a recovery: the car blinks
    const inv = r.invulnT > 0 || (!!cp && cp.invulnT > 0);
    m.root.visible = !inv || Math.sin(this.time * 25) > -0.3;
  }

  /** `real`: the seconds since the last picture, also while the coach has stopped the time (then dt is 0) */
  private updateVisuals(dt: number, real: number) {
    const t = this.time;
    if (this.phase === 'intro') this.animateIntro();
    // (the coach slows the time down: there are fewer sparks and less smoke in a picture then)
    const pace = real > 0 ? dt / real : 1;
    const chance = (p: number) => Math.random() < p * pace;
    const rain = this.scenery.rain;
    rain?.lampsOut();

    for (const r of this.racers) {
      if (r.out) continue;
      this.syncModel(r, dt);
      const m = r.model;
      this.updateSkids(r);
      if (rain) this.wetRoad(rain, r, dt);
      const cp = this.combat.players.get(r.cid);
      if (r.tag) {
        r.tag.place(Math.sqrt(this.camera.position.distanceToSquared(m.root.position)));
        if (r.tag.sprite.visible && cp) r.tag.setHealth(cp.hp / R.HEALTH.MAX, cp.shieldT > 0 ? cp.shield / R.HEALTH.MAX : 0, cp.disabledT > 0);
      }
      // glowing soot blown out of the pipes with the fire of the nitro or a shot; it still flies along with the car
      if (r.fallingT <= 0 && (r.boostT > 0 || r.pop > 0.25)) {
        const look = r.rig.config.flame;
        for (const e of m.exhausts) {
          if (!chance(0.65)) continue;
          this.tmpV.copy(e.at).addScaledVector(e.dir, 0.3 + Math.random() * look.length * 0.5).applyMatrix4(m.body.matrixWorld);
          const s = this.tmpDir.copy(e.dir).transformDirection(m.body.matrixWorld).multiplyScalar(6 + Math.random() * 10);
          this.particles.emit(this.tmpV.x, this.tmpV.y, this.tmpV.z, r.vx * 0.85 + s.x + (Math.random() - 0.5) * 3, s.y + Math.random() * 2, r.vz * 0.85 + s.z + (Math.random() - 0.5) * 3, Math.random() > 0.5 ? look.mid : look.tip, 0.08 + Math.random() * 0.09, 0.25);
        }
      }
      // drift / spin smoke (wet tyres throw up water instead)
      const right = r.vx * Math.cos(r.heading) - r.vz * Math.sin(r.heading);
      if (!r.airborne && r.fallingT <= 0 && (Math.abs(right) > 5 || r.spinT > 0) && !(rain && this.scenery.open > 0.35) && chance(0.6)) {
        this.smoke.emit(r.x + (Math.random() - 0.5) * 2, r.y + 0.3, r.z + (Math.random() - 0.5) * 2, 0, 0.8, 0, '#d4d4d8', 1.6, 0.8, -0.5, 1.5);
      }
      // sparks from the rear tyres show a drift good enough to shake off a homing shunt
      if (r.driftAmt >= GOOD_DRIFT && chance(0.7)) {
        const bx = r.x - Math.sin(r.heading) * 1.8;
        const bz = r.z - Math.cos(r.heading) * 1.8;
        this.particles.emit(bx + (Math.random() - 0.5) * 2, r.y + 0.3, bz, (Math.random() - 0.5) * 4, 2 + Math.random() * 2, (Math.random() - 0.5) * 4, Math.random() > 0.5 ? '#fbbf24' : '#60a5fa', 0.45, 0.3);
      }
      // "homing shot locked on" marker above targeted bots
      r.warn.visible = !r.isPlayer && this.lockDist(r) < 250 && Math.sin(t * 14) > -0.3;
      if (cp) {
        // shocked: sparks crawl over the car
        if (cp.shockT > 0 && chance(0.5)) {
          this.particles.emit(r.x + (Math.random() - 0.5) * 3, r.y + 0.5 + Math.random() * 1.5, r.z + (Math.random() - 0.5) * 4, 0, 1.2, 0, Math.random() > 0.5 ? '#a5f3fc' : '#ffffff', 0.35, 0.3);
        }
        // damage: smoke from the engine, darker and thicker the worse it gets; a disabled car burns
        const hp = cp.hp / R.HEALTH.MAX;
        const disabled = cp.disabledT > 0;
        if ((hp < 0.5 || disabled) && r.fallingT <= 0 && chance(disabled ? 0.9 : hp <= R.HEALTH.CRITICAL / R.HEALTH.MAX ? 0.55 : 0.25)) {
          this.tmpV.copy(r.rig.config.engineAt);
          m.body.localToWorld(this.tmpV);
          const dark = disabled || hp <= R.HEALTH.CRITICAL / R.HEALTH.MAX;
          this.smoke.emit(this.tmpV.x, this.tmpV.y, this.tmpV.z, (Math.random() - 0.5) * 0.8, 1.6 + Math.random(), (Math.random() - 0.5) * 0.8, dark ? '#27272a' : '#a1a1aa', dark ? 2.2 : 1.5, 1.1, -0.4, 1.2);
          if (disabled && Math.random() < 0.5) this.particles.emit(this.tmpV.x, this.tmpV.y, this.tmpV.z, 0, 2.5, 0, Math.random() > 0.5 ? '#f97316' : '#facc15', 0.7, 0.35);
        }
      }
    }

    // the combat: pickups, rockets, bolts, mines, shock fields, shock waves
    // (new blocks grow also while the coach talks)
    this.combatFx.update(this.combat, t, this.coach?.talking ? real : dt, this.camera.position);

    // barricade wreckage
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vy -= GRAV * dt;
      const m = d.mesh;
      m.position.x += d.vx * dt;
      m.position.y += d.vy * dt;
      m.position.z += d.vz * dt;
      const half = d.size * 0.5;
      if (m.position.y < d.floor + half) {
        m.position.y = d.floor + half;
        d.vy *= -0.3;
        d.vx *= 0.7;
        d.vz *= 0.7;
        d.rx *= 0.6;
        d.ry *= 0.6;
      }
      m.rotation.x += d.rx * dt;
      m.rotation.y += d.ry * dt;
      const k = clamp(d.life / 0.4, 0, 1);
      m.scale.set(d.size * 1.4 * k, d.size * k, d.size * k);
      if (d.life <= 0) {
        this.scene.remove(m);
        this.debris.splice(i, 1);
      }
    }
    // rebuilt barricades grow back up
    for (let i = 0; i < this.barrierScale.length; i++) {
      const s = this.barrierScale[i];
      if (s >= 1) continue;
      const ns = Math.min(1, s + dt * 2.5);
      this.barrierScale[i] = ns;
      const e = 1 - (1 - ns) ** 3;
      this.scenery.barriers[i].scale.set(1, Math.max(0.02, e), 1);
    }
    for (let i = 0; i < this.gateScale.length; i++) {
      const s = this.gateScale[i];
      if (s >= 1) continue;
      const ns = Math.min(1, s + dt * 2.5);
      this.gateScale[i] = ns;
      this.scenery.gates[i].scale.set(1, Math.max(0.02, 1 - (1 - ns) ** 3), 1);
    }
    // radar beep while a homing shot is locked on the player
    {
      const minD = this.lockDist(this.player);
      this.warnBeepT -= dt;
      if (minD < 160 && this.warnBeepT <= 0) {
        audio.warn(minD < 45);
        this.warnBeepT = minD < 45 ? 0.3 : 0.7;
      }
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      const k = 1 - f.life / f.max;
      f.mesh.scale.setScalar(1 + k * f.size);
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 * (1 - k));
      if (f.life <= 0) {
        f.mesh.visible = false;
        this.flashPool.push(f.mesh);
        this.flashes.splice(i, 1);
      }
    }

    this.particles.update(dt);
    this.smoke.update(dt);
    this.updateCamera(dt);
    this.coach?.view(this.camera, this.camLook, real);
    this.camSpeed.copy(this.camera.position).sub(this.camWas).divideScalar(Math.max(real, 1e-3));
    this.camWas.copy(this.camera.position);
    this.scenery.update(t, dt, this.camera, this.player, Math.max(0, this.raceTime), this.camSpeed, this.post.size.y);
    const fast = clamp((Math.abs(this.player.speed) - 26) / 34, 0, 1);
    // where the gusts go as the driver sees it: to the right of the picture and away from it
    const view = this.camera.getWorldDirection(this.tmpV);
    const racing = this.phase === 'racing' || this.phase === 'finished';
    this.post.setAir(t, this.scenery.open, this.season === 'spring' && racing ? this.wind.force : 0, -this.wind.x * view.z + this.wind.z * view.x, fast);
    this.post.setRush(this.phase === 'racing' ? fast * 0.55 + (this.player.boostT > 0 ? 0.45 : 0) : 0);
    this.fixSelection();

    if (dt > 0) this.updateAudio(dt);

    this.hudTimer -= real;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      this.pushHud();
    }
    this.minimapT -= real;
    if (this.minimapT <= 0) {
      this.minimapT = 0.05;
      this.drawMinimap();
    }
  }

  /** what a car does to a wet road: the spray behind its tyres and its lamps in the water */
  private wetRoad(rain: Rain, r: Racer, dt: number) {
    const m = r.model;
    const eye = this.camera.position;
    const dx = eye.x - r.x;
    const dz = eye.z - r.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 140 || r.fallingT > 0 || r.airborne || !m.root.visible) return;
    const s = Math.sin(r.heading);
    const c = Math.cos(r.heading);
    const tyre = m.rearWheels[0];
    // (in a tunnel the road is only damp)
    if (tyre && this.scenery.open > 0.35) {
      const back = tyre.z * CAR_SCALE;
      const slip = Math.abs(r.vx * c - r.vz * s);
      rain.wheels(r.x + s * back, r.y, r.z + c * back, r.vx, r.vz, r.heading, Math.abs(tyre.x) * CAR_SCALE, r.spinT > 0 ? 1 : clamp((slip - 3) / 9, 0, 1), dt, r.isPlayer);
    }
    // 1: the camera sees the front of the car, -1: its back
    const front = (dx * s + dz * c) / Math.max(dist, 0.1);
    const half = m.width * CAR_SCALE * 0.36;
    const long = m.length * CAR_SCALE * 0.48;
    const night = this.scenery.style.night;
    const ahead = front > 0;
    const power = Math.sqrt(Math.abs(front)) * (ahead ? (night ? 1.5 : 0.5) : (night ? 0.9 : 0.4) + Math.min(1, m.surf.brake.value / 3) * 1.1);
    for (const side of [-1, 1]) {
      const along = ahead ? long : -long;
      rain.lamp(r.x + s * along + c * half * side, r.y + 0.9, r.z + c * along - s * half * side, r.y, ahead ? '#fff0d2' : '#ff2410', power);
    }
  }

  /** tyre marks while sliding, spinning or braking hard (only near the camera) */
  private updateSkids(r: Racer) {
    const m = r.model;
    const keyBase = r.id * 4;
    const near = (r.x - this.camera.position.x) ** 2 + (r.z - this.camera.position.z) ** 2 < 160 * 160;
    const side = Math.abs(r.vx * Math.cos(r.heading) - r.vz * Math.sin(r.heading));
    const sliding = near && !r.airborne && r.fallingT <= 0 && (side > 4 || r.spinT > 0 || (r.lastBrake > 0 && r.speed > 14));
    m.rearWheels.forEach((w, i) => {
      const key = String(keyBase + i);
      if (!sliding) {
        this.skids.lift(key);
        return;
      }
      this.tmpV.copy(w);
      m.root.localToWorld(this.tmpV);
      this.skids.add(key, this.tmpV.x, this.tmpV.y + 0.06, this.tmpV.z);
    });
  }

  /** the engines through their gearboxes: the player's and the nearest others'; tyres, wind, echo */
  private updateAudio(dt: number) {
    const p = this.player;
    if (this.scenery.rain) audio.updateRain(this.scenery.open, clamp(Math.abs(p.speed) / 70, 0, 1), p.airborne);
    const waiting = this.phase === 'intro' || this.phase === 'countdown';
    const ear = this.camera.position;
    const right = this.tmpV.setFromMatrixColumn(this.camera.matrixWorld, 0);
    const heard: { r: Racer; dist: number; rank: number }[] = [];
    for (const r of this.racers) {
      const g = r.gearbox;
      let thr = r.lastThrottle;
      if (waiting) {
        // on the grid: the player's foot, the others blip now and then
        // in the intro the engine is started while the driver is shown, with one stab of the throttle
        const on = this.introT - INTRO_SEATED;
        thr = this.phase === 'intro' ? (r === p && ((on > 0.15 && on < 0.5) || (on > INTRO_COCKPIT + 0.5 && on < INTRO_COCKPIT + 0.8)) ? 0.75 : 0) : r === p ? this.input.throttle : Math.sin(this.time * 2.1 + r.id * 2.4) > 0.72 ? 0.8 : 0;
        g.rev(thr, dt);
      } else g.update(r.speed, r.params.maxSpeed, thr, dt, r.airborne);
      r.pop = r.pops.update(dt, { revs: (g.rpm - g.idle) / (g.redline - g.idle), throttle: thr, shifted: g.shifted });
      const ratio = clamp(Math.abs(r.speed) / r.params.maxSpeed, 0, 1.3);
      const nitro = r.boostT > 0 && r.fallingT <= 0;
      // at its top speed the engine no longer needs everything it has: less downhill, more uphill
      const climb = dt > 0 && Math.abs(r.speed) > 5 ? clamp((r.y - r.lastY) / dt / Math.abs(r.speed), -0.2, 0.2) : 0;
      r.lastY = r.y;
      const load = thr * (nitro || waiting ? 1 : clamp(0.72 + climb * 2.6 + 0.28 * clamp((1.01 - ratio) * 9, 0, 1), 0.35, 1));
      if (r === p) {
        audio.updateEngine({ rpm: g.rpm, throttle: load, shifting: g.shiftT > 0, speed: ratio, nitro }, r.pop);
        continue;
      }
      const dist = Math.max(0, Math.hypot(r.x - ear.x, r.y - ear.y, r.z - ear.z) - 4);
      // a car that is already heard keeps its place while another one is about as near
      if (dist < EARSHOT && r.model.root.visible) heard.push({ r, dist, rank: this.heard.has(r.id) ? dist * 0.8 : dist });
    }
    heard.sort((x, y) => x.rank - y.rank);
    heard.length = Math.min(heard.length, OTHERS);
    this.heard.clear();
    audio.updateOthers(
      heard.map(({ r, dist }) => {
        this.heard.add(r.id);
        const dx = r.x - ear.x;
        const dz = r.z - ear.z;
        const d = Math.max(Math.hypot(dx, dz), 1);
        // speed towards the ear (m/s) for the Doppler shift
        const closing = -((r.vx - this.camSpeed.x) * dx + (r.vz - this.camSpeed.z) * dz) / d;
        return {
          key: r.id,
          car: r.def.id,
          rpm: r.gearbox.rpm,
          throttle: r.lastThrottle,
          shifting: r.gearbox.shiftT > 0,
          speed: clamp(Math.abs(r.speed) / r.params.maxSpeed, 0, 1.3),
          pan: (0.85 * (dx * right.x + dz * right.z)) / Math.max(d, 5),
          pitch: clamp(1 + closing / 300, 0.75, 1.35),
          dist,
        };
      }),
    );
    for (const { r } of heard) if (r.pop > 0) audio.popOther(r.id, r.pop);

    const side = Math.abs(p.vx * Math.cos(p.heading) - p.vz * Math.sin(p.heading));
    const skid = p.airborne ? 0 : Math.max(p.driftAmt, p.spinT > 0 ? 1 : 0, clamp((side - 3) / 8, 0, 1), p.lastBrake && p.speed > 15 ? 0.6 : 0);
    audio.updateTyres(skid, clamp(Math.abs(p.speed) / 45, 0, 1.2));
    audio.setTunnel(this.sheltered(p) ? 1 : 0);
  }

  /** three shots: the player's driver waves and walks to the car, sits in the cockpit; round the car to the chase view */
  private introCamera(cam: THREE.PerspectiveCamera, r: Racer) {
    const { seat, door } = r.model;
    const side = Math.sign(door.x) || 1;
    const t = this.introT;
    const ease = (from: number, len: number) => {
      const k = clamp((t - from) / len, 0, 1);
      return k * k * (3 - 2 * k);
    };
    const portrait = cam.aspect < 1;
    let fov = portrait ? 78 : 64;
    /** round the car: angle from its nose (towards the driver's side), distance, height; looks ahead by `on` */
    const orbit = (a: number, dist: number, height: number, on: number) => {
      const h = r.heading + side * a;
      this.camPos.set(r.x + Math.sin(h) * dist, r.y + height, r.z + Math.cos(h) * dist);
      this.camLook.set(r.x + Math.sin(r.heading) * on, r.y + 1.2, r.z + Math.cos(r.heading) * on);
    };
    if (t < INTRO_SEATED) {
      // near enough to see the face; as the driver turns to the car the camera goes back and up, and the grid comes into view
      const { start, door: to } = r.driver.root.userData as { start: THREE.Vector3; door: THREE.Vector3 };
      const e = ease(INTRO_WAVE - 0.3, INTRO_SEATED - INTRO_WAVE);
      const out = this.tmpV.subVectors(start, to).setY(0).normalize();
      const off = lerp(3.5 + 0.3 * t, 8.6, e);
      const on = lerp(-1.3, 4.2, e);
      this.camPos.copy(start).addScaledVector(out, off);
      this.camPos.x += Math.sin(r.heading) * on;
      this.camPos.z += Math.cos(r.heading) * on;
      this.camPos.y += lerp(2, 3.7, e);
      this.camLook.copy(start).setY(start.y + 1.72).lerp(this.tmpDir.set(r.x, r.y + 0.9, r.z), e * 0.75);
      fov = portrait ? lerp(52, 74, e) : lerp(38, 58, e);
    } else if (t < INTRO_SEATED + INTRO_COCKPIT) {
      const k = (t - INTRO_SEATED) / INTRO_COCKPIT;
      const h = helmetPoint(seat);
      fov = portrait ? 46 : 30;
      const a = 0.72 + k * 0.34;
      const at = this.camPos.set(h.x + side * Math.sin(a) * 2.5, h.y + 0.34 - k * 0.08, h.z + Math.cos(a) * 2.5);
      r.model.body.localToWorld(at);
      r.model.body.localToWorld(this.camLook.set(h.x * 0.85, h.y - 0.1, h.z + 0.12));
    } else {
      const e = ease(INTRO_SEATED + INTRO_COCKPIT, INTRO_CAR);
      orbit(Math.PI * (0.64 + 0.36 * e), (portrait ? 13 : 10.5) * CHASE, (portrait ? 5.6 : 4.4) * CHASE * (0.45 + 0.55 * e), 7 * e);
    }
    this.camYaw = r.heading;
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    if (cam.fov !== fov) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  private updateCamera(dt: number) {
    const r = this.player;
    const cam = this.camera;
    if (this.cine) {
      this.cine(cam, dt);
      return;
    }
    const ratio = clamp(Math.abs(r.speed) / r.params.maxSpeed, 0, 1.4);
    const portrait = cam.aspect < 1;

    if (this.phase === 'intro') {
      this.introCamera(cam, r);
      return;
    }

    if (r.fallingT <= 0) {
      const yawTarget = r.heading + (r.speed < -2 ? 0 : 0);
      this.camYaw += wrapAngle(yawTarget - this.camYaw) * damp(4.5, dt);
      const dist = ((portrait ? 13 : 10.5) + ratio * 2.5) * CHASE;
      const height = ((portrait ? 5.6 : 4.4) + ratio * 0.6) * CHASE;
      const sin = Math.sin(this.camYaw);
      const cos = Math.cos(this.camYaw);
      // the camera stands behind the car along the road: lower on a climb, higher on a descent. A jump
      // lifts it less than the car
      const tr = this.track;
      const along = r.sc >= 0 ? tr.scPoint(tr.shortcuts[r.sc], r.scS) : tr.samples[r.trackIndex];
      const slope = tr.slopeAt(this.at(r), false) * (along.tx * sin + along.tz * cos);
      this.camSlope += (slope - this.camSlope) * damp(5, dt);
      const road = tr.roadAt(this.at(r));
      const desired = this.tmpV.set(r.x - sin * dist, road + Math.max(0, r.y - road) * 0.8 + height - this.camSlope * dist, r.z - cos * dist);
      this.camPos.lerp(desired, damp(8, dt));
      this.keepInTunnel();
      const look = this.tmpV.set(r.x + sin * 7, r.y + 1.4 * CHASE + this.camSlope * 7, r.z + cos * 7);
      this.camLook.lerp(look, damp(12, dt));
    } else {
      this.camLook.lerp(this.tmpV.set(r.x, r.y, r.z), damp(6, dt));
    }

    cam.position.copy(this.camPos);
    if (this.shake > 0.001) {
      const s = this.shake;
      cam.position.x += (Math.sin(this.time * 61) + Math.sin(this.time * 37)) * 0.25 * s;
      cam.position.y += Math.sin(this.time * 53) * 0.35 * s;
      cam.position.z += Math.cos(this.time * 47) * 0.25 * s;
      this.shake *= Math.exp(-5 * dt);
    }
    cam.lookAt(this.camLook);
    if (this.shake > 0.001) cam.rotation.z += Math.sin(this.time * 43) * 0.03 * this.shake;

    const baseFov = portrait ? 78 : 64;
    const fov = baseFov + ratio * 9 + (r.boostT > 0 ? 7 : 0);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * damp(3, dt);
      cam.updateProjectionMatrix();
    }
  }

  /** behind a car in a bend the camera swings out over the wall: in a tunnel (and just before it) it must not */
  private keepInTunnel() {
    const tr = this.track;
    if (!tr.tunnels.length) return;
    const c = this.camPos;
    const pr = tr.projectMain(c.x, c.z, this.player.trackIndex);
    if (tr.tunnelAt(pr.d, 40) < 0) return;
    let out = 40;
    for (const t of tr.tunnels) out = Math.min(out, Math.max(0, t.d0 - pr.d, pr.d - t.d1));
    const lim = tr.halfWidth + CURB_W - 1.4 + out * 0.2;
    if (Math.abs(pr.lat) <= lim) return;
    const s = tr.samples[pr.index];
    const off = pr.lat - Math.sign(pr.lat) * lim;
    c.x -= s.nx * off;
    c.z -= s.nz * off;
  }

  private drawMinimap() {
    const c = this.minimap;
    if (!c || !this.minimapPath) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.lineJoin = 'round';
    if (this.minimapSc) {
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 7;
      ctx.stroke(this.minimapSc);
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 3;
      ctx.stroke(this.minimapSc);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 12;
    ctx.stroke(this.minimapPath);
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 6;
    ctx.stroke(this.minimapPath);
    // start line + gap
    const s0 = this.track.samples[0];
    const [sx, sy] = this.mm(s0.x, s0.z);
    ctx.fillStyle = '#111';
    ctx.fillRect(sx - 4, sy - 4, 8, 8);
    if (this.track.gap) {
      const gp = this.track.pointAt((this.track.gap.gapStart + this.track.gap.gapEnd) / 2, 0);
      const [gx, gy] = this.mm(gp.x, gp.z);
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(gx, gy, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const r of [...this.racers].sort((a) => (a.isPlayer ? 1 : -1))) {
      if (r.out) continue;
      const [x, y] = this.mm(r.x, r.z);
      ctx.beginPath();
      ctx.arc(x, y, r.isPlayer ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = r.def.color;
      ctx.fill();
      ctx.lineWidth = r.isPlayer ? 3 : 2;
      ctx.strokeStyle = r.isPlayer ? '#ffffff' : 'rgba(0,0,0,0.7)';
      ctx.stroke();
    }
  }
}
