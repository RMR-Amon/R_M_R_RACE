import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CARS, KMH_PER_MS, MAX_MS, TOP_KMH, carParams, getCar, paintedCar } from '../data/cars';
import { getMap, mapName } from '../data/maps';
import { randomLook } from '../data/cosmetics';
import { t } from '../i18n';
import { Gearbox, audio, engineRange } from './audio';
import { buildCar, type CarModel } from './carModel';
import { HIP_H, buildDriver, type DriverModel } from './driver';
import { PostFX } from './post';
import { SkidMarks } from './skids';
import { buildEnvironment, type Environment } from './environment';
import { Input, type FireDir } from './input';
import {
  FLY_TIME,
  MISSILE_FUSE,
  itemBoxAssets,
  makeBomb,
  makeIceCube,
  makeIceShot,
  makeLabel,
  makeMissile,
  makeNameTag,
  makeOil,
  makeShieldBubble,
  makeWings,
  resetItemAssets,
} from './items';
import { Particles } from './particles';
import { clamp, damp, makeRng, wrapAngle } from './rng';
import { THEME_STYLES } from './themes';
import { disposeTextureCache } from './textures';
import { CAR_SCALE, CURB_W, SC_CURB, SC_HALF, SC_NOSE, Track, WALL_GAP, type Projection, type Shortcut } from './track';
import { buildTrackVisuals, type TrackVisuals } from './trackMesh';
import { gridSpot, startProgress as gridStartProgress } from './grid';
import type { RaceEvent, RaceLink } from '../net/raceLink';
import {
  F2_FLY,
  F2_INVULN,
  F2_SPIN,
  F2_TELEPORT,
  F_AIR,
  F_BOOST,
  F_BRAKE,
  F_DRIFT,
  F_FALLING,
  F_FROZEN,
  F_SHIELD,
  F_THROTTLE,
  newCarState,
  type HitKind,
  type ItemEvent,
} from '../net/protocol';
import type {
  CarDef,
  CarParams,
  Difficulty,
  DriverLook,
  HudState,
  ItemType,
  RaceConfig,
  RaceResult,
  ResultRow,
  StandingRow,
} from './types';

/** translate helper for scopes where `t` is a local (the missile target) */
const t_ = t;

const GRAV = 24;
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
/** drift intensity needed to shake off a homing missile */
const GOOD_DRIFT = 0.55;
const FLY_HEIGHT = 6.5;
/** on "impossible" the race can only be won with at most this many mistakes */
const MAX_MISTAKES = 3;
/** a missile target must be at least this far ahead of the shooter along the road (m) */
const MISSILE_MIN_LEAD = 7;
/** how far down the road a missile can lock on (m) */
const MISSILE_RANGE = 380;
/** widest angle (rad) a missile may fly away from the road direction — it can never turn back */
const MISSILE_MAX_ANGLE = 1.0;

interface DiffTuning {
  /** fraction of the car's top speed the bot aims for */
  skill: [number, number];
  /** how close to the grip limit bots take corners */
  corner: number;
  /** lazy weaving across the road */
  wobble: number;
  /** seconds between item-use decisions */
  itemDelay: [number, number];
  /** chance to try a drift-dodge against a homing missile */
  dodge: number;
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
  easy: { skill: [0.8, 0.86], corner: 0.8, wobble: 0.5, itemDelay: [1.4, 2.8], dodge: 0.1, rubberAhead: 0.86, rubberBehind: 1.0, slips: 0.08, pads: false, shortcut: 0.1, coinMul: 0.8 },
  medium: { skill: [0.9, 0.95], corner: 0.9, wobble: 0.25, itemDelay: [0.6, 1.3], dodge: 0.3, rubberAhead: 0.93, rubberBehind: 1.05, slips: 0.025, pads: false, shortcut: 0.3, coinMul: 1 },
  hard: { skill: [0.97, 1.0], corner: 0.95, wobble: 0.1, itemDelay: [0.3, 0.8], dodge: 0.55, rubberAhead: 0.97, rubberBehind: 1.07, slips: 0.006, pads: true, shortcut: 0.6, coinMul: 1.3 },
  impossible: { skill: [1.0, 1.03], corner: 1.0, wobble: 0, itemDelay: [0.2, 0.5], dodge: 0.75, rubberAhead: 1.0, rubberBehind: 1.1, slips: 0, pads: true, shortcut: 0.85, coinMul: 1.7 },
};

/** intro timeline (seconds, per driver before their stagger delay) */
/**
 * Big fields (up to 20 cars online / on a LAN, 15 in single player): detail that is only a few
 * pixels on screen is not drawn. Measured with 20 cars: each car costs ~26 draw calls per view, and
 * the three mirror views drew the whole field again (two thirds of all draw calls).
 */
const CROWD = 8;
/** main view: a seated driver this far from the camera is ~3 px tall */
const FAR_DRIVER_M = 120;
/** mirrors (≤ 118 px tall): a car this far behind is under 2 px tall */
const MIRROR_CAR_M = 90;
const MIRROR_DRIVER_M = 25;

const INTRO_WAVE = 1.3;
const INTRO_WALK = 1.9;
const INTRO_ENTER = 0.6;

interface Controls {
  throttle: number;
  brake: number;
  steer: number;
  drift: boolean;
}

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
  /** missile the AI already decided how to react to */
  dodgeFor: Projectile | null;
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

interface Racer {
  id: number;
  name: string;
  isPlayer: boolean;
  def: CarDef;
  params: CarParams;
  model: CarModel;
  tag: THREE.Sprite | null;
  shieldMesh: THREE.Mesh;
  iceMesh: THREE.Mesh;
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
  item: ItemType | null;
  itemCharges: number;
  rouletteT: number;
  boostT: number;
  shieldT: number;
  frozenT: number;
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
  lastThrottle: number;
  flyT: number;
  wings: THREE.Group;
  /** "missile incoming" marker above bots */
  warn: THREE.Sprite;
  driftT: number;
  /** 0..1, how well the car is drifting right now */
  driftAmt: number;
  lastBrake: number;
  driver: DriverModel;
  /** driver is sitting in the car (false while walking to it in the intro) */
  seated: boolean;
  gearbox: Gearbox;
  ai: AiState;
  /** LAN: player id on the host (-1 in single player) */
  netId: number;
  /** LAN: another player's car, driven by the network instead of physics / AI */
  remote: boolean;
  /** LAN: the car jumped (respawn / correction) — told to the host once */
  teleported: boolean;
  /** LAN: the player's connection dropped */
  offline: boolean;
}

interface Projectile {
  kind: 'missile' | 'ice';
  owner: Racer;
  target: Racer | null;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  /** remaining seconds; for missiles this is the self-destruct fuse */
  life: number;
  index: number;
  mesh: THREE.Group;
  /** track distance / lateral offset of the missile */
  d: number;
  lat: number;
  /** racer that escaped this missile with a drift (can no longer be hit by it) */
  dodged: Racer | null;
  label: ReturnType<typeof makeLabel> | null;
  /** seconds until an unlocked missile looks for a new target ahead of it */
  retargetT: number;
  /** LAN: shot id of the item (-1 in single player) */
  shot: number;
  /** 1 = flies with the race, -1 = fired backwards at a rival behind */
  dir: FireDir;
  /** shortcut it is flying along (-1 = main road) and the distance along it */
  sc: number;
  s: number;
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
}

export interface MirrorViews {
  left: HTMLElement;
  rear: HTMLElement;
  right: HTMLElement;
}

interface Hazard {
  kind: 'bomb' | 'oil';
  owner: Racer;
  x: number;
  y: number;
  z: number;
  /** road position (hazards never move, so this is computed once) */
  d: number;
  lat: number;
  armT: number;
  mesh: THREE.Group;
  t: number;
  /** LAN: shot id of the item (-1 in single player) */
  shot: number;
}

interface ItemBox {
  x: number;
  y: number;
  z: number;
  lat: number;
  d: number;
  active: boolean;
  respawn: number;
  /** grow-in animation after a respawn (1 = full size) */
  scale: number;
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
}

const isTouch = () => typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);

export class Game {
  readonly input = new Input();
  /** debug: let the AI drive the player's car */
  autopilot = false;
  /** debug counters (visible via ?debug) */
  readonly stats = { falls: 0, jumps: 0, items: 0, hits: 0, barriers: 0, boxes: 0, pads: 0 };
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private track: Track;
  private visuals: TrackVisuals;
  private env: Environment;
  private particles: Particles;
  private smoke: Particles;
  private racers: Racer[] = [];
  private player!: Racer;
  private projectiles: Projectile[] = [];
  private hazards: Hazard[] = [];
  private boxes: ItemBox[] = [];
  /** all lucky blocks are drawn with one instanced mesh */
  private boxMesh: THREE.InstancedMesh | null = null;
  private flashes: Flash[] = [];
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
  private post: PostFX | null = null;
  private skids = new SkidMarks();
  private readonly diff: DiffTuning;
  private mistakes = 0;
  private mistakeCooldown = 0;
  private introT = 0;
  private introLen = 0;
  private prevThrottle = 0;
  private raf = 0;
  private last = 0;
  /** dynamic resolution */
  private ratio = 1;
  private minRatio = 1;
  private maxRatio = 1;
  private frameAvg = 1 / 60;
  private ratioCooldown = 3;
  private slowT = 0;
  private fastT = 0;
  /** mirror rectangles in canvas pixels, refreshed on layout changes (no per-frame DOM reads) */
  private mirrorRects: { cam: THREE.PerspectiveCamera; x: number; y: number; w: number; h: number }[] = [];
  /** objects hidden for the mirror views only (restored right after them) */
  private readonly mirrorHidden: THREE.Object3D[] = [];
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
  private resizeObs: ResizeObserver;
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
  private tmpS = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler();
  private tmpM = new THREE.Matrix4();
  private tmpV2 = new THREE.Vector2();
  private cfg: RaceConfig;
  private cb: GameCallbacks;
  private container: HTMLElement;
  /** LAN multiplayer link (null in single player) */
  private readonly net: RaceLink | null;
  private readonly netState = newCarState();
  private netStandingsVer = -1;

  constructor(
    container: HTMLElement,
    minimap: HTMLCanvasElement | null,
    cfg: RaceConfig,
    cb: GameCallbacks,
    mirrors: MirrorViews | null = null,
    mirrorsOn = true,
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
    this.laps = cfg.mode.kind === 'race' ? cfg.mode.laps : 0;
    this.duration = cfg.mode.kind === 'battle' ? cfg.mode.duration : 0;
    const theme = cfg.theme;
    const st = THEME_STYLES[theme];
    const mobile = isTouch();
    const q = cfg.quality;

    // ---------- renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const maxRatio = q === 'low' ? 1 : q === 'medium' ? 1.5 : mobile ? 1.75 : 2;
    this.maxRatio = Math.min(window.devicePixelRatio, maxRatio);
    // dynamic resolution may drop to here when the device cannot keep up
    this.minRatio = Math.min(this.maxRatio, q === 'low' ? 0.6 : 0.75);
    this.ratio = this.maxRatio;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    // refreshed once per frame for the main view and reused by the mirror views
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = st.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = st.envIntensity;

    this.camera = new THREE.PerspectiveCamera(65, 1, 0.5, 4000);
    this.mirrorCams = {
      rear: new THREE.PerspectiveCamera(52, 3, 0.3, 700),
      left: new THREE.PerspectiveCamera(42, 1.4, 0.3, 500),
      right: new THREE.PerspectiveCamera(42, 1.4, 0.3, 500),
    };

    // ---------- world
    this.track = new Track(map);
    this.visuals = buildTrackVisuals(this.track, theme);
    this.scene.add(this.visuals.group);
    this.env = buildEnvironment(this.scene, this.track, theme, map.seed);
    if (q !== 'high') this.env.sun.shadow.mapSize.set(q === 'low' ? 1024 : 1536, q === 'low' ? 1024 : 1536);
    // scenery (spectators, trees, buildings...) lives on layer 1: the main camera sees it, the small
    // mirror views skip it, which removes most of their draw calls
    this.env.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh && !(o as THREE.Points).isPoints) return;
      if (o.renderOrder === -10) return; // the sky stays visible everywhere
      o.layers.set(1);
      // on lower quality the scenery does not cast shadows
      if (q !== 'high') m.castShadow = false;
    });
    this.camera.layers.enable(1);
    this.scene.add(this.skids.mesh);
    if (q !== 'low') this.post = new PostFX(this.renderer, this.scene, this.camera, q);
    this.particles = new Particles(2500, true);
    this.smoke = new Particles(1200, false);
    this.scene.add(this.particles.points, this.smoke.points);

    this.barrierScale = this.track.barriers.map(() => 1);
    this.gateScale = this.track.shortcuts.map(() => 1);
    this.buildItemBoxes();
    this.spawnRacers();
    this.buildMinimap();

    // camera starts behind the player
    const p = this.player;
    this.camYaw = p.heading;
    this.camPos.set(p.x - Math.sin(p.heading) * 14, 7, p.z - Math.cos(p.heading) * 14);
    this.camera.position.copy(this.camPos);
    this.camLook.set(p.x, 1, p.z);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    if (mirrors) for (const el of [mirrors.left, mirrors.rear, mirrors.right]) this.resizeObs.observe(el);
    // phones: a rotation can finish its layout after the resize event, so re-measure a bit later too
    window.addEventListener('orientationchange', this.onOrientation);
    window.visualViewport?.addEventListener('resize', this.onOrientation);
    this.resize();

    this.input.onPause = () => this.cb.onPauseRequest();
    this.input.onMirrors = () => this.cb.onToggleMirrors?.();
    this.input.attach();
    document.addEventListener('visibilitychange', this.onVisibility);

    audio.init();
    audio.startEngine(this.player.def.engine);

    // online, everybody starts together on the host's countdown: no walk-in intro
    if (cfg.intro && !this.net) this.startIntro();
    else {
      this.phase = 'countdown';
      this.racers.forEach((r) => this.seatDriver(r));
    }

    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
    // the scene is built: the host starts the countdown once every player reports this
    this.net?.loaded();
  }

  // ======================================================================== setup

  private buildItemBoxes() {
    if (!this.cfg.items) return;
    const add = (x: number, z: number, lat: number, d: number) =>
      this.boxes.push({ x, y: 1.6, z, lat, d, active: true, respawn: 0, scale: 1 });
    if (this.track.oval) {
      for (const p of this.track.arenaBoxes) add(p.x, p.z, 0, -1);
    } else {
      const hw = this.track.halfWidth;
      const lats = this.battle ? [-0.7, -0.42, -0.14, 0.14, 0.42, 0.7] : [-0.66, -0.33, 0, 0.33, 0.66];
      for (const d of this.track.itemRows) {
        for (const f of lats) {
          const lat = f * hw;
          const p = this.track.pointAt(d, lat);
          add(p.x, p.z, lat, d);
        }
      }
    }
    if (!this.boxes.length) return;
    const { box, boxMat } = itemBoxAssets();
    const mesh = new THREE.InstancedMesh(box, boxMat, this.boxes.length);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.boxMesh = mesh;
    this.scene.add(mesh);
  }

  private spawnRacers() {
    if (this.net) {
      this.spawnNetRacers(this.net);
      return;
    }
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
    const names = t('ai.names').split(',').sort(() => this.rng.next() - 0.5);
    const total = 1 + Math.max(1, this.cfg.opponents);
    // the player starts mid-pack (in a duel the rival takes pole)
    const playerSlot = this.battle ? 0 : Math.min(total - 1, rival ? 1 : 3);
    let aiIndex = 0;
    for (let k = 0; k < total; k++) {
      const isPlayer = k === playerSlot;
      const ai = isPlayer ? -1 : aiIndex++;
      const def = isPlayer ? playerDef : others[ai % others.length];
      // the same grid as online races (arena: around the oval, battle: spread along the road)
      const spot = gridSpot(this.track, k, total, this.battle);
      const d = spot.d;
      const lat = spot.lat;
      const pos = { x: spot.x, z: spot.z, heading: spot.heading };
      const isRival = !!rival && ai === 0;
      const name = isPlayer ? t('you') : isRival ? rival!.name : names[ai % names.length];
      const look = isPlayer ? this.cfg.driver : isRival ? rival!.look : randomLook(this.rng);
      const startProgress = this.battle ? d : -this.track.ahead(d, 0);
      const skill = this.rng.range(this.diff.skill[0], this.diff.skill[1]) * (isRival ? 1.02 : 1);
      this.makeRacer(k, isPlayer, def, name, look, pos, lat, startProgress, skill, -1);
    }
  }

  /** LAN: one car per player of the match, on the grid slots the host assigned */
  private spawnNetRacers(net: RaceLink) {
    const roster = [...net.info.roster].sort((a, b) => a.slot - b.slot);
    for (const e of roster) {
      const isPlayer = e.id === net.localId;
      const def = paintedCar(getCar(e.carId), e.paint ?? undefined);
      const spot = gridSpot(this.track, e.slot, roster.length, this.battle);
      const progress = gridStartProgress(this.track, spot, this.battle);
      const r = this.makeRacer(e.slot, isPlayer, def, isPlayer ? t('you') : e.name, e.look, spot, spot.lat, progress, this.diff.skill[0], e.id);
      r.remote = !isPlayer;
    }
    // rejoining a race that is already running: continue where the host last saw the car
    const res = net.info.resume;
    if (res) {
      const p = this.player;
      p.x = res.x;
      p.z = res.z;
      p.heading = res.heading;
      const pr = this.track.project(res.x, res.z);
      p.trackIndex = pr.index;
      p.lastD = pr.d;
      p.lat = pr.lat;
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
  ): Racer {
    const model = buildCar(def, this.cfg.quality);
    model.root.scale.setScalar(CAR_SCALE);
    this.scene.add(model.root);
    const shieldMesh = makeShieldBubble();
    shieldMesh.position.y = 1.0;
    shieldMesh.visible = false;
    model.root.add(shieldMesh);
    const iceMesh = makeIceCube();
    iceMesh.position.y = 1.0;
    iceMesh.visible = false;
    model.root.add(iceMesh);
    const wings = makeWings();
    wings.visible = false;
    wings.scale.setScalar(0.001);
    model.body.add(wings);
    const warnLabel = makeLabel(150, 64);
    warnLabel.draw('🚀 !', '#dc2626');
    // labels hang on the scaled car root: keep their on-screen size and sit them just above the roof
    warnLabel.sprite.scale.set(2.3 / CAR_SCALE, 1 / CAR_SCALE, 1);
    warnLabel.sprite.position.y = 3.6;
    warnLabel.sprite.visible = false;
    model.root.add(warnLabel.sprite);
    const driver = buildDriver(look);
    driver.root.scale.setScalar(model.driverScale * CAR_SCALE);
    let tag: THREE.Sprite | null = null;
    if (!isPlayer) {
      tag = makeNameTag(name, def.color);
      tag.scale.divideScalar(CAR_SCALE);
      tag.position.y = 2.75;
      model.root.add(tag);
    }
    const proj = this.track.project(pos.x, pos.z);
    const r: Racer = {
      id: k,
      name,
      isPlayer,
      def,
      params: carParams(def),
      model,
      tag,
      shieldMesh,
      iceMesh,
      x: pos.x,
      y: 0,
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
      item: null,
      itemCharges: 0,
      rouletteT: 0,
      boostT: 0,
      shieldT: 0,
      frozenT: 0,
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
      lastThrottle: 0,
      flyT: 0,
      wings,
      warn: warnLabel.sprite,
      driftT: 0,
      driftAmt: 0,
      lastBrake: 0,
      driver,
      seated: false,
      gearbox: new Gearbox(carParams(def).gears, def.engine),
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
        dodgeFor: null,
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
    };
    this.racers.push(r);
    if (isPlayer) this.player = r;
    this.syncModel(r, 0);
    return r;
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

  // ======================================================================== public API

  setMirrors(on: boolean) {
    this.mirrorsOn = on;
    // the frames appear / disappear with the setting: measure them once the layout has updated
    requestAnimationFrame(() => this.measureMirrors());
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
    cancelAnimationFrame(this.raf);
    this.input.detach();
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('orientationchange', this.onOrientation);
    window.visualViewport?.removeEventListener('resize', this.onOrientation);
    clearTimeout(this.orientTimer);
    this.resizeObs.disconnect();
    audio.stopEngine();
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
      r.tag?.material.map?.dispose();
      (r.warn.material as THREE.SpriteMaterial).map?.dispose();
    });
    for (const p of this.projectiles) p.label?.sprite.material.map?.dispose();
    this.debrisGeo.dispose();
    this.post?.dispose();
    // drivers still walking in the intro are not inside a car
    for (const r of this.racers) if (!r.seated) r.driver.dispose();
    this.scene.environment?.dispose();
    this.pmrem.dispose();
    disposeTextureCache();
    resetItemAssets();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private onVisibility = () => {
    if (document.hidden && !this.ended && !this.paused && !this.net) this.cb.onPauseRequest();
  };

  private onOrientation = () => {
    this.resize();
    clearTimeout(this.orientTimer);
    this.orientTimer = window.setTimeout(() => this.resize(), 350);
  };

  private resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.post?.setSize(w, h, this.renderer.getPixelRatio());
    const ph = h * this.renderer.getPixelRatio();
    this.particles.setScale(ph);
    this.smoke.setScale(ph);
    this.measureMirrors();
  }

  /** caches where the mirror frames sit on the canvas (CSS pixels) */
  private measureMirrors() {
    const views = this.mirrorViews;
    this.mirrorRects = [];
    if (!views) return;
    const cr = this.container.getBoundingClientRect();
    const list: [HTMLElement, THREE.PerspectiveCamera][] = [
      [views.rear, this.mirrorCams.rear],
      [views.left, this.mirrorCams.left],
      [views.right, this.mirrorCams.right],
    ];
    for (const [el, cam] of list) {
      const b = el.getBoundingClientRect();
      if (b.width < 8 || b.height < 8) continue;
      const x = b.left - cr.left;
      const y = cr.height - (b.top - cr.top) - b.height;
      this.mirrorRects.push({ cam, x, y, w: b.width, h: b.height });
      const aspect = b.width / b.height;
      if (Math.abs(cam.aspect - aspect) > 0.01) {
        cam.aspect = aspect;
        cam.updateProjectionMatrix();
      }
    }
  }

  /**
   * Dynamic resolution: when frames take too long for a while the render resolution steps down,
   * and it steps back up once there is headroom again, so the game stays smooth on slow devices.
   */
  private adaptResolution(rawDt: number) {
    this.frameAvg += (Math.min(rawDt, 0.1) - this.frameAvg) * 0.05;
    this.ratioCooldown -= rawDt;
    if (this.ratioCooldown > 0) return;
    if (this.frameAvg > 1 / 48) {
      this.slowT += rawDt;
      this.fastT = 0;
    } else if (this.frameAvg < 1 / 57) {
      this.fastT += rawDt;
      this.slowT = 0;
    } else {
      this.slowT = this.fastT = 0;
    }
    let next = this.ratio;
    if (this.slowT > 1.2 && this.ratio > this.minRatio + 0.01) next = Math.max(this.minRatio, this.ratio * 0.85);
    else if (this.fastT > 5 && this.ratio < this.maxRatio - 0.01) next = Math.min(this.maxRatio, this.ratio * 1.1);
    if (next !== this.ratio) {
      this.ratio = next;
      this.slowT = this.fastT = 0;
      this.ratioCooldown = 2.5;
      this.resize();
    }
  }

  // ======================================================================== main loop

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!this.paused && dt > 0 && dt < 0.5) this.adaptResolution(dt);
    if (dt > 0.05) dt = 0.05;
    if (dt <= 0) return;
    if (!this.paused) {
      if (this.net) this.handleNetEvents(this.net.drain());
      // sub-step physics for stability at low frame rates
      const steps = Math.ceil(dt / (1 / 90));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) this.step(h);
      if (this.net && this.phase !== 'intro') this.sendNetState();
      this.updateVisuals(dt);
    }
    this.crowdDetail();
    this.renderer.shadowMap.needsUpdate = true;
    if (this.post) this.post.render(dt);
    else this.renderer.render(this.scene, this.camera);
    if (this.mirrorsOn && this.mirrorViews && this.phase !== 'intro') this.renderMirrors();
  };

  /** Rear-view camera + both side mirrors, rendered into the frames at the top of the HUD */
  /** big fields: drivers of far-away cars are not drawn (decided every frame, so nothing stays hidden) */
  private crowdDetail() {
    const crowd = this.racers.length > CROWD;
    const c = this.camera.position;
    for (const r of this.racers) {
      if (!r.seated) continue;
      r.driver.root.visible = !crowd || r === this.player || (r.x - c.x) ** 2 + (r.z - c.z) ** 2 < FAR_DRIVER_M * FAR_DRIVER_M;
    }
  }

  private renderMirrors() {
    if (!this.mirrorRects.length) return;
    const p = this.player;
    // big fields: the small mirror views skip cars that would be specks and drivers that would be dots
    const hidden = this.mirrorHidden;
    hidden.length = 0;
    if (this.racers.length > CROWD) {
      for (const r of this.racers) {
        if (r === p) continue;
        const d2 = (r.x - p.x) ** 2 + (r.z - p.z) ** 2;
        const obj = d2 > MIRROR_CAR_M * MIRROR_CAR_M ? r.model.root : r.seated && d2 > MIRROR_DRIVER_M * MIRROR_DRIVER_M ? r.driver.root : null;
        if (obj?.visible) {
          obj.visible = false;
          hidden.push(obj);
        }
      }
    }
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    // driver's right-hand side
    const rx = -fz;
    const rz = fx;
    const y = Math.max(p.y, -2);
    const cams = this.mirrorCams;
    const r = this.renderer;
    // rear window camera: above the boot, looking straight back
    cams.rear.position.set(p.x - fx * 2.5 * CAR_SCALE, y + 1.75 * CAR_SCALE, p.z - fz * 2.5 * CAR_SCALE);
    cams.rear.lookAt(p.x - fx * 40, y + 0.6, p.z - fz * 40);
    // side mirrors sit at the doors and look back and slightly outward
    for (const side of [-1, 1]) {
      const cam = side < 0 ? cams.left : cams.right;
      const px = p.x + (rx * side * 1.25 + fx * 0.6) * CAR_SCALE;
      const pz = p.z + (rz * side * 1.25 + fz * 0.6) * CAR_SCALE;
      cam.position.set(px, y + 1.15 * CAR_SCALE, pz);
      cam.lookAt(px - fx * 30 + rx * side * 6, y + 0.5, pz - fz * 30 + rz * side * 6);
    }
    // point sprites are sized for the full screen and would look huge in the small mirrors
    this.particles.points.visible = false;
    this.smoke.points.visible = false;
    r.setScissorTest(true);
    for (const m of this.mirrorRects) {
      r.setViewport(m.x, m.y, m.w, m.h);
      r.setScissor(m.x, m.y, m.w, m.h);
      r.render(this.scene, m.cam);
    }
    r.setScissorTest(false);
    const size = r.getSize(this.tmpV2);
    r.setViewport(0, 0, size.x, size.y);
    this.particles.points.visible = true;
    this.smoke.points.visible = true;
    for (const o of hidden) o.visible = true;
    hidden.length = 0;
  }

  private step(dt: number) {
    this.time += dt;
    this.mistakeCooldown = Math.max(0, this.mistakeCooldown - dt);

    if (this.phase === 'intro') {
      this.introT += dt;
      if (this.input.consumeFire() || this.introT >= this.introLen) this.endIntro();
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
    }

    const racing = this.phase !== 'countdown';

    for (const r of this.racers) {
      if (r.remote) {
        this.applyRemote(r);
        this.interact(r, dt);
        continue;
      }
      let ctl: Controls;
      if (!racing) ctl = { throttle: 0, brake: 0, steer: 0, drift: false };
      else if (r.isPlayer && !r.finished && !this.autopilot) {
        ctl = { throttle: this.input.throttle, brake: this.input.brake, steer: this.input.steer, drift: this.input.drift };
        const fire = this.input.consumeFire();
        if (fire) this.useItem(r, fire);
      } else ctl = this.aiControl(r, dt);
      r.lastThrottle = ctl.throttle;
      r.lastBrake = ctl.brake;
      this.physics(r, ctl, dt);
      this.interact(r, dt);
    }
    this.carCollisions();
    this.updateBarriers(dt);
    this.updateGates(dt);
    this.updateProjectiles(dt);
    this.updateHazards(dt);
    this.updateBoxes(dt);
    this.rank();
    this.checkEnd(dt);
  }

  // ======================================================================== physics

  private physics(r: Racer, ctl: Controls, dt: number) {
    const p = r.params;
    const tr = this.track;

    r.boostT = Math.max(0, r.boostT - dt);
    r.shieldT = Math.max(0, r.shieldT - dt);
    r.invulnT = Math.max(0, r.invulnT - dt);
    r.hitCooldown = Math.max(0, r.hitCooldown - dt);
    r.padCooldown = Math.max(0, r.padCooldown - dt);
    if (r.rouletteT > 0) r.rouletteT -= dt;
    if (r.flyT > 0) {
      r.flyT -= dt;
      // never touch down above the chasm: keep hovering until it is behind us
      if (r.flyT <= 0 && tr.gap && (tr.inGap(r.lastD) || tr.inGap(r.lastD + 8))) r.flyT = 0.05;
      if (r.flyT <= 0) {
        r.flyT = 0;
        r.airborne = true;
        r.vy = 0;
      }
    }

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
    if (r.frozenT > 0) {
      r.frozenT -= dt;
      r.speed *= Math.exp(-3.5 * dt);
      throttle = brake = steerIn = 0;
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

    // smooth steering input -> no jerky, sharp turns
    const steerRate = steerIn === 0 ? 7 : 3.2;
    r.steer += (steerIn - r.steer) * damp(steerRate, dt);

    // drift: hold the drift key while steering at speed — less grip, sharper turn, the tail slides out
    const drifting =
      ctl.drift && !r.airborne && r.flyT <= 0 && r.spinT <= 0 && r.frozenT <= 0 && Math.abs(r.speed) > 12 && Math.abs(steerIn) > 0.2;
    r.driftT = drifting ? r.driftT + dt : 0;
    if (drifting) r.speed *= Math.exp(-0.12 * dt);
    // phones drift with brake + steer (a handbrake turn): the brake then only scrubs a little speed
    if (drifting && brake > 0) brake *= 0.2;

    const boosting = r.boostT > 0;
    const maxS = p.maxSpeed * r.rubber * (boosting ? 1.32 : 1) * (r.flyT > 0 ? 1.12 : 1);

    if (throttle > 0) {
      if (r.speed < 0) r.speed += p.brake * dt;
      else if (r.speed < maxS) {
        const ratio = r.speed / maxS;
        r.speed += p.accel * (1 - ratio * ratio * 0.85) * throttle * dt;
      }
    }
    if (brake > 0) {
      if (r.speed > 0.5) r.speed -= p.brake * dt;
      else r.speed = Math.max(-p.maxSpeed * 0.3, r.speed - p.accel * 0.6 * dt);
    }
    if (!throttle && !brake && !boosting) {
      const drag = (2.2 + Math.abs(r.speed) * 0.04) * dt;
      r.speed -= Math.sign(r.speed) * Math.min(Math.abs(r.speed), drag);
    }
    // braking beats the boost (it used to push the car on into the next bend whatever the driver did)
    if (boosting && r.frozenT <= 0 && brake <= 0) r.speed = Math.min(maxS, r.speed + p.accel * 1.6 * dt);
    if (r.speed > maxS) r.speed -= (r.speed - maxS) * damp(1.2, dt);
    // nothing (nitro, jumps, pads, being shoved) takes a car past 300 km/h
    if (r.speed > MAX_MS) r.speed = MAX_MS;

    // steering: gentle at low and high speed
    const absS = Math.abs(r.speed);
    const low = clamp(absS / 7, 0, 1);
    const high = 1 - 0.32 * clamp(absS / p.maxSpeed, 0, 1.2);
    const air = r.airborne ? 0.25 : 1;
    const dir = r.speed >= 0 ? 1 : -1;
    r.heading -= r.steer * p.turnRate * low * high * air * dir * (drifting ? 1.35 : 1) * dt;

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
    const k = damp(grip, dt);
    r.vx += (fx * r.speed - r.vx) * k;
    r.vz += (fz * r.speed - r.vz) * k;
    r.x += r.vx * dt;
    r.z += r.vz * dt;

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
    if (!tr.oval && !r.airborne && r.flyT <= 0 && Math.abs(pr.lat) > (pr.sc >= 0 ? SC_HALF : tr.halfWidth) + 0.3) {
      r.speed *= Math.exp(-0.25 * dt);
      if (r.isPlayer && absS > 8) this.shake = Math.max(this.shake, 0.07);
    }

    // ---------- vertical: flight, ramp, jump, cliff
    if (r.flyT > 0) {
      const target = Math.max(0, tr.heightAt(pr.d)) + FLY_HEIGHT + Math.sin(this.time * 2.2 + r.id) * 0.25;
      r.y += (target - r.y) * damp(2.5, dt);
      r.vy = 0;
      r.airborne = false;
    } else this.vertical(r, pr.d, dt, pr.sc >= 0 ? undefined : pr.lat);

    // AI stuck detection
    if (!r.isPlayer || r.finished) {
      if (this.phase !== 'countdown' && absS < 2.5 && r.frozenT <= 0 && r.spinT <= 0) r.ai.stuckT += dt;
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

  /** `lat` is given on the main road, where the launch ramps are */
  private vertical(r: Racer, d: number, dt: number, lat?: number) {
    const tr = this.track;
    const ground = tr.groundAt(d, lat);
    if (!r.airborne) {
      if (ground < r.y - 0.4) {
        // r.kick stays set when the car flies off the end of a launch ramp
        r.airborne = true;
      } else {
        r.vy = clamp((ground - r.y) / dt, -25, 25);
        r.y = ground;
        r.kick = lat !== undefined && ground > 0.25 && tr.kickerAt(d, lat) > 0;
      }
    }
    if (r.airborne) {
      r.vy -= GRAV * dt;
      r.y += r.vy * dt;
      if (r.y <= ground) {
        const hard = r.vy < -9;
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
          this.smoke.burst(r.x, 0.3, r.z, 12, 6, ['#d6d3d1', '#a8a29e'], 2.2, 0.8, -1);
          if (r.isPlayer) {
            this.shake = Math.max(this.shake, 0.3);
            audio.land();
          }
        }
      }
    }
    if (tr.inGap(d) && r.y < -0.4) {
      r.fallingT = 1.6;
      this.stats.falls++;
      r.frozenT = 0;
      r.spinT = 0;
      if (r.isPlayer) {
        this.flash(t('msg.fell'));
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
    // with a shield the car glances off the wall without losing speed
    const shielded = r.shieldT > 0;
    const bounce = shielded ? 1 : 1.4;
    r.vx -= nx * vn * bounce;
    r.vz -= nz * vn * bounce;
    if (!shielded) r.speed *= Math.max(0.6, 1 - vn * 0.022);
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
        if (vn > 10 && !shielded) this.addMistake();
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
    const shielded = r.shieldT > 0;
    const bounce = shielded ? 1 : 1.4;
    r.vx -= nx * vn * bounce;
    r.vz -= nz * vn * bounce;
    if (!shielded) r.speed *= Math.max(0.6, 1 - vn * 0.022);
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
      // walk out from the left side of the car, a few metres towards the fans
      lookOut.set(Math.cos(r.heading), 0, -Math.sin(r.heading));
      const start = door.clone().addScaledVector(lookOut, 5.5);
      const d = r.driver;
      d.setHelmet(false);
      d.stand();
      d.root.position.copy(start);
      d.root.rotation.set(0, Math.atan2(lookOut.x, lookOut.z), 0);
      d.root.userData = { start, door, delay: r.id * 0.18 };
      this.scene.add(d.root);
    }
    this.introLen = INTRO_WAVE + INTRO_WALK + INTRO_ENTER + this.racers.length * 0.18 + 0.9;
    audio.crowd();
  }

  private animateIntro() {
    const tmp = new THREE.Vector3();
    for (const r of this.racers) {
      if (r.seated) continue;
      const d = r.driver;
      const u = d.root.userData as { start: THREE.Vector3; door: THREE.Vector3; delay: number };
      const tt = Math.max(0, this.introT - u.delay);
      const faceOut = Math.atan2(u.start.x - u.door.x, u.start.z - u.door.z);
      if (tt < INTRO_WAVE) {
        // wave to the crowd with one hand, then the other
        d.stand();
        d.root.position.copy(u.start);
        d.root.rotation.y = faceOut;
        d.wave(tt + r.id, tt < INTRO_WAVE * 0.55 ? -1 : 1);
      } else if (tt < INTRO_WAVE + INTRO_WALK) {
        const k = (tt - INTRO_WAVE) / INTRO_WALK;
        tmp.lerpVectors(u.start, u.door, k);
        d.root.position.copy(tmp);
        d.root.rotation.y = faceOut + Math.PI;
        d.walk(tt * 9);
        if (k > 0.7) d.setHelmet(true);
      } else if (tt < INTRO_WAVE + INTRO_WALK + INTRO_ENTER) {
        // climb in: rise over the sill and drop into the seat
        const k = (tt - INTRO_WAVE - INTRO_WALK) / INTRO_ENTER;
        const seat = r.model.body.localToWorld(r.model.seat.clone());
        seat.y -= HIP_H * r.model.driverScale * CAR_SCALE;
        tmp.lerpVectors(u.door, seat, k);
        tmp.y += Math.sin(k * Math.PI) * 0.6;
        d.root.position.copy(tmp);
        d.root.rotation.y = r.heading;
        d.sit();
        d.setHelmet(true);
      } else this.seatDriver(r);
    }
  }

  private endIntro() {
    for (const r of this.racers) this.seatDriver(r);
    this.phase = 'countdown';
    this.countdown = 4;
    this.lastBeep = 5;
    if (this.cfg.rival) this.flash(t('msg.duel'));
  }

  /** put the driver into the seat (in the car's body group) */
  private seatDriver(r: Racer) {
    if (r.seated) return;
    r.seated = true;
    const d = r.driver;
    d.setHelmet(true);
    d.sit();
    r.model.body.add(d.root);
    // the body group is already scaled by CAR_SCALE
    d.root.scale.setScalar(r.model.driverScale);
    const s = r.model.seat;
    d.root.position.set(s.x, s.y - HIP_H * r.model.driverScale, s.z);
    d.root.rotation.set(0, 0, 0);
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
    r.y = 0;
    r.vy = 0;
    r.vx = r.vz = 0;
    r.speed = 0;
    r.heading = p.heading;
    r.airborne = false;
    r.fallingT = 0;
    r.flyT = 0;
    r.invulnT = 2;
    r.ai.stuckT = 0;
    r.teleported = true;
    const pr = tr.project(p.x, p.z);
    r.trackIndex = pr.index;
    r.lastD = pr.d;
    r.lat = pr.lat;
    r.sc = pr.sc;
    r.scS = pr.s;
    r.kick = false;
    r.ai.scTake = -1;
  }

  private respawnAfterFall(r: Racer) {
    const g = this.track.gap!;
    this.respawnAt(r, g.gapEnd + 10, clamp(r.lat, -this.track.halfWidth * 0.5, this.track.halfWidth * 0.5));
    this.smoke.burst(r.x, 1, r.z, 20, 5, ['#ffffff', '#e0f2fe'], 2, 0.8);
    if (r.isPlayer) this.flash(t('msg.respawn'));
  }

  // ======================================================================== interactions with track objects

  private interact(r: Racer, dt: number) {
    if (r.fallingT > 0) return;
    const tr = this.track;

    // barricades: smashed on contact — the car slows to a crawl and rolls on through the wreck
    for (let bi = 0; bi < tr.barriers.length; bi++) {
      const b = tr.barriers[bi];
      if (b.brokenT > 0 || r.y > 1.8) continue;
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
      if (g.brokenT > 0 || r.y > 2.4 || r.flyT > 0) continue;
      const dx = r.x - g.x;
      const dz = r.z - g.z;
      if (dx * dx + dz * dz > 144) continue;
      const along = dx * g.tx + dz * g.tz;
      const across = dx * -g.tz + dz * g.tx;
      if (Math.abs(along) > CAR_R + 0.25 + Math.abs(r.speed) * dt * 0.6 || Math.abs(across) > g.width / 2 + 0.4) continue;
      this.smashGate(gi, r);
    }

    // boost pads (on the main road)
    if (r.padCooldown <= 0 && !r.airborne && r.flyT <= 0 && r.sc < 0) {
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
          r.boostT = Math.max(r.boostT, 1.8);
          r.speed += 3;
          r.padCooldown = 0.6;
          this.stats.pads++;
          if (r.isPlayer) {
            audio.boost();
            this.shake = Math.max(this.shake, 0.15);
          }
          break;
        }
      }
    }

    // item boxes
    for (const box of this.boxes) {
      if (!box.active) continue;
      const dx = r.x - box.x;
      const dz = r.z - box.z;
      if (dx * dx + dz * dz > 2.9 * 2.9 || Math.abs(r.y + 1 - box.y) > 3) continue;
      box.active = false;
      box.respawn = this.battle ? 2.5 : 4;
      this.particles.burst(box.x, box.y, box.z, 26, 9, ['#f472b6', '#22d3ee', '#facc15', '#a3e635'], 0.7, 0.6, 6);
      // another player's box is opened on their own screen; here it only disappears
      if (!r.remote && !r.item && r.rouletteT <= 0) {
        this.stats.boxes++;
        r.item = this.rollItem(r);
        r.itemCharges = r.item === 'ice' ? 3 : 1;
        r.rouletteT = 1.1;
        r.ai.itemT = this.rng.range(this.diff.itemDelay[0], this.diff.itemDelay[1]);
        r.ai.holdT = 0;
        if (r.isPlayer) audio.pickup();
      }
    }
    void dt;
  }

  private smashBarrier(bi: number, r: Racer) {
    const b = this.track.barriers[bi];
    b.brokenT = BARRIER_REBUILD;
    const hitSpeed = Math.hypot(r.vx, r.vz);
    const dirX = hitSpeed > 0.5 ? r.vx / hitSpeed : Math.sin(r.heading);
    const dirZ = hitSpeed > 0.5 ? r.vz / hitSpeed : Math.cos(r.heading);
    const cap = BARRIER_SLOW_KMH / 3.6;
    const shielded = r.shieldT > 0;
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
    const group = this.visuals.barrierMeshes[bi];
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
      mesh.position.set(b.x + nx * off, 0.4 + this.rng.range(0, 1.2), b.z + nz * off);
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
      });
    }
    this.particles.burst(b.x, 1, b.z, 30, 12, ['#ffd166', '#ff7b00', '#ffffff'], 0.6, 0.5, 16);
    this.smoke.burst(b.x, 1, b.z, 12, 4, ['#9ca3af', '#6b7280'], 2.2, 0.9, -1);
    if (r.isPlayer) {
      this.shake = Math.max(this.shake, shielded ? 0.2 : 0.7);
      audio.smash();
      if (shielded) {
        this.particles.burst(r.x, r.y + 1.2, r.z, 24, 9, ['#7dd3fc', '#ffffff'], 0.6, 0.45);
      } else {
        this.flash(t('msg.barrier'));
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
    const group = this.visuals.gateMeshes[gi];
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
      mesh.position.set(g.x + nx * off, 0.5 + this.rng.range(0, 1), g.z + nz * off);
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
      });
    }
    this.particles.burst(g.x, 1, g.z, 26, 10, ['#ffffff', '#fde68a', '#fb923c'], 0.55, 0.45, 12);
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
      const m = this.visuals.gateMeshes[gi];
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
        if (r.y > 2.5) return false;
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
      const g = this.visuals.barrierMeshes[bi];
      g.visible = true;
      g.scale.setScalar(0.02);
      this.barrierScale[bi] = 0.02;
      this.particles.burst(b.x, 1, b.z, 16, 5, ['#ffffff', '#fde68a'], 0.5, 0.5, 4);
      if ((b.x - this.player.x) ** 2 + (b.z - this.player.z) ** 2 < 70 * 70) audio.rebuild();
    }
  }

  private rollItem(r: Racer): ItemType {
    const n = this.racers.length;
    const frac = this.battle ? 0.5 : (r.place - 1) / (n - 1);
    const w: [ItemType, number][] = this.battle
      ? [['missile', 1.5], ['ice', 1.5], ['bomb', 1.2], ['oil', 1.0], ['boost', 0.7], ['shield', 0.9], ['fly', 0.6]]
      : [
          ['missile', 0.5 + 2 * frac],
          ['ice', 1.2],
          ['bomb', 1.2 - 0.4 * frac],
          ['oil', 1.4 - 0.6 * frac],
          ['boost', 0.6 + 1.8 * frac],
          ['shield', 1.0],
          // flight is a bit rarer than everything else
          ['fly', 0.5 + 0.35 * frac],
        ];
    const total = w.reduce((a, x) => a + x[1], 0);
    let v = this.rng.next() * total;
    for (const [it, wt] of w) {
      v -= wt;
      if (v <= 0) return it;
    }
    return 'boost';
  }

  private carCollisions() {
    const rs = this.racers;
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i];
        const b = rs[j];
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
          if (rel > 5) {
            this.particles.burst(a.x + nx * CAR_R, 0.9, a.z + nz * CAR_R, 10, 7, ['#ffd166', '#ffffff'], 0.45, 0.35, 14);
            if (a.isPlayer || b.isPlayer) {
              this.shake = Math.max(this.shake, Math.min(0.5, rel * 0.04));
              audio.hit();
            }
          }
        }
      }
    }
  }

  // ======================================================================== items

  /**
   * A missile flies along the road in ONE direction only: forward (dir 1) or, fired backwards
   * (dir -1), against the race towards the cars behind. Its target is the nearest rival that is
   * clearly on that side along the road: at least MISSILE_MIN_LEAD metres away from `fromD`, so a
   * car driving level with the shooter is skipped. With nobody on that side the missile flies
   * straight down the road without a lock.
   */
  private findMissileTarget(
    r: Racer,
    opts: {
      from?: { x: number; z: number; heading: number; d: number };
      minLead?: number;
      range?: number;
      exclude?: Racer | null;
      dir?: FireDir;
    } = {},
  ): Racer | null {
    const tr = this.track;
    const from = opts.from ?? { x: r.x, z: r.z, heading: r.heading, d: r.lastD };
    const minLead = opts.minLead ?? MISSILE_MIN_LEAD;
    const range = opts.range ?? MISSILE_RANGE;
    const exclude = opts.exclude ?? null;
    const dir = opts.dir ?? 1;
    let best: Racer | null = null;
    if (tr.oval) {
      // open arena: nearest rival inside a cone in front of (or behind) the shooter
      const fx = Math.sin(from.heading) * dir;
      const fz = Math.cos(from.heading) * dir;
      let bestD = range;
      for (const o of this.racers) {
        if (o === r || o === exclude || o.fallingT > 0 || o.flyT > 0) continue;
        const dx = o.x - from.x;
        const dz = o.z - from.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 4 || (dx * fx + dz * fz) / dist < 0.45) continue;
        if (dist < bestD) {
          bestD = dist;
          best = o;
        }
      }
      return best;
    }
    let bestA = range;
    for (const o of this.racers) {
      if (o === r || o === exclude || o.fallingT > 0 || o.flyT > 0 || (o.finished && !this.battle)) continue;
      const a = dir > 0 ? tr.ahead(from.d, o.lastD) : tr.ahead(o.lastD, from.d);
      if (a < minLead || a > bestA) continue;
      bestA = a;
      best = o;
    }
    return best;
  }

  /**
   * Uses the held item. `dir` only matters for the missile and the ice shots: 1 fires them forward,
   * -1 backwards (the missile hunts the nearest rival behind, ice flies straight out of the tail).
   * Everything else works the same either way.
   */
  private useItem(r: Racer, dir: FireDir = 1) {
    if (!r.item || r.rouletteT > 0 || r.fallingT > 0 || r.frozenT > 0) return;
    const fx = Math.sin(r.heading);
    const fz = Math.cos(r.heading);
    const item = r.item;
    let consumed = true;
    this.stats.items++;
    // LAN: every item the local player uses is announced to the other players
    const online = !!this.net && r === this.player;
    const shot = online ? this.net!.nextShot() : -1;
    let ev: ItemEvent = { kind: item, shot, x: r.x, y: r.y, z: r.z, heading: r.heading, speed: r.speed, target: -1, dir: 1 };
    switch (item) {
      case 'missile': {
        const target = this.findMissileTarget(r, { dir });
        // launched from the nose (or the tail), pointing along the road in the chosen direction,
        // whatever way the car itself is facing
        const sx = r.x + fx * 3.2 * dir;
        const sz = r.z + fz * 3.2 * dir;
        let heading = dir > 0 ? r.heading : wrapAngle(r.heading + Math.PI);
        if (!this.track.oval) {
          const pr = this.track.project(sx, sz, r.trackIndex);
          const road = this.track.roadHeading(pr) + (dir > 0 ? 0 : Math.PI);
          heading = road + clamp(wrapAngle(heading - road), -0.5, 0.5);
        }
        // forward the car's own speed adds to the missile's; backwards the cars behind come to meet it
        const speed = dir > 0 ? Math.max(55, Math.max(0, r.speed) + 22) : 52;
        this.launchMissile(r, sx, r.y + 1.3, sz, heading, speed, target, shot, dir);
        ev = { ...ev, x: sx, y: r.y + 1.3, z: sz, heading, speed, target: target?.netId ?? -1, dir };
        break;
      }
      case 'ice': {
        const x = r.x + fx * 3 * dir;
        const z = r.z + fz * 3 * dir;
        // ice is not guided: it flies straight out of the nose, or straight out of the tail
        // (the way the car points), and hits whatever is in its way
        const heading = dir > 0 ? r.heading : wrapAngle(r.heading + Math.PI);
        const speed = dir > 0 ? Math.max(80, r.speed + 40) : 62;
        this.launchIce(r, x, r.y + 1.2, z, heading, speed, shot, dir);
        ev = { ...ev, x, y: r.y + 1.2, z, heading, speed, dir };
        r.itemCharges--;
        consumed = r.itemCharges <= 0;
        break;
      }
      case 'bomb':
      case 'oil': {
        const x = r.x - fx * 4.5;
        const z = r.z - fz * 4.5;
        this.dropHazard(r, item, x, z, shot);
        ev = { ...ev, x, z };
        if (r.isPlayer) audio.drop();
        break;
      }
      case 'boost':
        r.boostT = 3;
        if (r.isPlayer) {
          audio.boost();
          this.flash(t('msg.nitro'));
        }
        break;
      case 'shield':
        r.shieldT = 6;
        if (r.isPlayer) audio.shield();
        break;
      case 'fly':
        r.flyT = FLY_TIME;
        r.spinT = 0;
        r.frozenT = 0;
        r.airborne = false;
        if (r.isPlayer) {
          audio.takeoff();
          this.flash(t('msg.fly'));
        } else if (this.near(r, 60)) audio.takeoff();
        break;
    }
    if (online) this.net!.sendItem(ev);
    if (consumed) {
      r.item = null;
      r.itemCharges = 0;
    }
  }

  private launchMissile(
    owner: Racer,
    x: number,
    y: number,
    z: number,
    heading: number,
    speed: number,
    target: Racer | null,
    shot: number,
    dir: FireDir = 1,
  ) {
    const mesh = makeMissile();
    // fuse countdown floating above the missile
    const label = makeLabel(150, 60);
    label.sprite.scale.set(2.3, 0.92, 1);
    label.sprite.position.y = 1.5;
    mesh.add(label.sprite);
    this.scene.add(mesh);
    const pr = this.track.project(x, z, owner.trackIndex);
    this.projectiles.push({
      kind: 'missile', owner, target,
      x, y, z, heading,
      speed, life: MISSILE_FUSE,
      index: pr.index, mesh, d: pr.d, lat: pr.lat, dodged: null, label, retargetT: 0, shot, dir, sc: pr.sc, s: pr.s,
    });
    if (owner.isPlayer || this.near(owner, 60)) audio.shoot();
  }

  private launchIce(
    owner: Racer,
    x: number,
    y: number,
    z: number,
    heading: number,
    speed: number,
    shot: number,
    dir: FireDir = 1,
  ) {
    const mesh = makeIceShot();
    this.scene.add(mesh);
    const pr = this.track.project(x, z, owner.trackIndex);
    this.projectiles.push({
      kind: 'ice', owner, target: null,
      x, y, z, heading, speed, life: dir > 0 ? 1.5 : 1.9,
      index: pr.index, mesh, d: pr.d, lat: pr.lat, dodged: null, label: null, retargetT: 0, shot, dir, sc: pr.sc, s: pr.s,
    });
    if (owner.isPlayer || this.near(owner, 60)) audio.ice();
  }

  private dropHazard(owner: Racer, kind: 'bomb' | 'oil', x: number, z: number, shot: number) {
    const mesh = kind === 'bomb' ? makeBomb() : makeOil();
    const pr = this.track.project(x, z, owner.trackIndex);
    const y = Math.max(0, this.track.groundAt(pr.d));
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.hazards.push({ kind, owner, x, y, z, d: pr.d, lat: pr.lat, armT: 0.6, mesh, t: 0, shot });
    // keep the track from filling up
    if (this.hazards.length > 14) this.removeHazard(this.hazards[0]);
  }

  // ======================================================================== LAN multiplayer

  private byNetId(id: number): Racer | undefined {
    return this.racers.find((r) => r.netId === id);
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
    r.lastThrottle = f & F_THROTTLE ? 1 : 0;
    r.lastBrake = f & F_BRAKE ? 1 : 0;
    r.boostT = f & F_BOOST ? 1 : 0;
    r.shieldT = f & F_SHIELD ? 2 : 0;
    r.frozenT = f & F_FROZEN ? 1 : 0;
    r.airborne = (f & F_AIR) !== 0;
    r.fallingT = f & F_FALLING ? 0.8 : 0;
    r.flyT = f2 & F2_FLY ? 1 : 0;
    r.spinT = f2 & F2_SPIN ? 0.5 : 0;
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
      (p.shieldT > 0 ? F_SHIELD : 0) |
      (p.frozenT > 0 ? F_FROZEN : 0) |
      (p.airborne ? F_AIR : 0) |
      (p.fallingT > 0 ? F_FALLING : 0);
    s.flags2 = (p.flyT > 0 ? F2_FLY : 0) | (p.spinT > 0 ? F2_SPIN : 0) | (p.invulnT > 0 ? F2_INVULN : 0) | (p.teleported ? F2_TELEPORT : 0);
    s.drift = p.driftAmt;
    s.spin = p.spinVis;
    if (this.net!.pushLocal(s)) p.teleported = false;
  }

  private handleNetEvents(events: RaceEvent[]) {
    for (const ev of events) {
      switch (ev.k) {
        case 'item': {
          const owner = this.byNetId(ev.from);
          if (owner?.remote) this.spawnRemoteItem(owner, ev.e);
          break;
        }
        case 'hit': {
          // the item that hit is gone on every screen
          const h = this.hazards.find((x) => x.shot === ev.shot && x.owner.netId === ev.owner);
          if (h) this.removeHazard(h);
          const pi = this.projectiles.findIndex((x) => x.shot === ev.shot && x.owner.netId === ev.owner);
          if (pi >= 0) this.removeProjectile(pi);
          if (ev.owner === this.net!.localId) this.flash(this.battle ? t('msg.plusPoint') : t('msg.hit'));
          break;
        }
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
          p.y = Math.max(ev.y, this.track.groundAt(pr.d));
          p.z = ev.z;
          p.heading = ev.heading;
          p.vx = p.vz = p.vy = 0;
          p.speed = 0;
          p.fallingT = 0;
          p.airborne = false;
          p.trackIndex = pr.index;
          p.lastD = pr.d;
          p.lat = pr.lat;
          p.teleported = true;
          break;
        }
      }
    }
  }

  /** replays an item another player used */
  private spawnRemoteItem(owner: Racer, e: ItemEvent) {
    switch (e.kind) {
      case 'missile':
        this.launchMissile(owner, e.x, e.y, e.z, e.heading, e.speed, e.target >= 0 ? this.byNetId(e.target) ?? null : null, e.shot, e.dir);
        break;
      case 'ice':
        this.launchIce(owner, e.x, e.y, e.z, e.heading, e.speed, e.shot, e.dir);
        break;
      case 'bomb':
      case 'oil':
        this.dropHazard(owner, e.kind, e.x, e.z, e.shot);
        if (this.near(owner, 50)) audio.drop();
        break;
      case 'fly':
        if (this.near(owner, 60)) audio.takeoff();
        break;
      default:
        // nitro / shield are visible through the car's state flags
        break;
    }
  }

  /** a player left the match: their car disappears */
  private removeRacer(r: Racer) {
    const i = this.racers.indexOf(r);
    if (i < 0 || r === this.player) return;
    this.racers.splice(i, 1);
    for (const p of this.projectiles) {
      if (p.target === r) p.target = null;
      if (p.dodged === r) p.dodged = null;
    }
    for (let k = 0; k < 2; k++) this.skids.lift(String(r.id * 4 + k));
    r.tag?.material.map?.dispose();
    (r.warn.material as THREE.SpriteMaterial).map?.dispose();
    if (!r.seated) r.driver.dispose();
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
            this.flash(r.place === 1 ? t('msg.win') : t('msg.finish', { place: r.place }));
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
      this.flash(lap === this.laps ? t('msg.lastLap') : t('msg.lap', { lap, laps: this.laps }));
    }
  }

  private near(r: Racer, dist: number) {
    const p = this.player;
    return (r.x - p.x) ** 2 + (r.z - p.z) ** 2 < dist * dist;
  }

  /** returns true if the hit landed */
  private applyHit(target: Racer, kind: ItemType, owner: Racer): boolean {
    // online, another player's car only SHOWS the hit here — their own game applies it for real
    const shown = !!this.net && target.remote;
    if (target.shieldT > 0 || target.invulnT > 0) {
      this.particles.burst(target.x, target.y + 1.2, target.z, 30, 10, ['#7dd3fc', '#ffffff'], 0.6, 0.5);
      if (target.isPlayer) this.flash(t('msg.shieldBlock'));
      if (target.isPlayer || owner.isPlayer) audio.shield();
      return false;
    }
    switch (kind) {
      case 'missile':
      case 'bomb':
        if (!shown) {
          target.airborne = true;
          target.vy = kind === 'bomb' ? 11 : 9;
          target.spinT = 1.2;
          target.speed *= 0.25;
          target.vx *= 0.3;
          target.vz *= 0.3;
        }
        this.explosion(target.x, target.y + 1, target.z);
        break;
      case 'oil':
        if (!shown) {
          target.spinT = 1.4;
          target.speed *= 0.6;
        }
        this.smoke.burst(target.x, 0.4, target.z, 14, 4, ['#111827', '#1f2937'], 1.4, 0.7);
        if (target.isPlayer || this.near(target, 50)) audio.splat();
        break;
      case 'ice':
        if (!shown) {
          target.frozenT = 1.5;
          target.spinT = 0;
        }
        this.particles.burst(target.x, target.y + 1.2, target.z, 30, 9, ['#cffafe', '#67e8f9', '#ffffff'], 0.7, 0.7, 4);
        if (target.isPlayer || this.near(target, 60)) audio.ice();
        break;
      default:
        break;
    }
    this.stats.hits++;
    if (shown) return true;
    // online the host counts hits and points (the shooter hears about it from the host)
    if (owner !== target && !this.net) {
      owner.hits++;
      owner.points++;
      if (owner.isPlayer) this.flash(this.battle ? t('msg.plusPoint') : t('msg.hit'));
    }
    if (target.isPlayer) {
      const msg: Partial<Record<ItemType, string>> = {
        missile: t('msg.hitMissile'),
        bomb: t('msg.hitBomb'),
        oil: t('msg.hitOil'),
        ice: t('msg.hitIce'),
      };
      this.flash(msg[kind] ?? t('msg.hit'));
      this.shake = Math.max(this.shake, kind === 'ice' ? 0.3 : 0.9);
      // driving into a bomb or an oil slick is the player's own mistake
      if (kind === 'oil' || kind === 'bomb') this.addMistake();
    }
    return true;
  }

  private explosion(x: number, y: number, z: number) {
    this.particles.burst(x, y, z, 60, 18, ['#fff3b0', '#ffb703', '#fb8500', '#ef233c'], 1.4, 0.7, 4, 4);
    this.smoke.burst(x, y, z, 24, 6, ['#4b5563', '#374151', '#6b7280'], 3, 1.4, -2);
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshBasicMaterial({ color: '#ffb703', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.flashes.push({ mesh, life: 0.45, max: 0.45, size: 6 });
    const d = Math.hypot(x - this.player.x, z - this.player.z);
    if (d < 60) {
      this.shake = Math.max(this.shake, 1 - d / 60);
      audio.explosion();
    }
  }

  private updateProjectiles(dt: number) {
    const tr = this.track;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      // only the missile steers; ice keeps the heading it was fired with
      if (p.kind === 'missile') this.steerMissile(p, dt);
      p.x += Math.sin(p.heading) * p.speed * dt;
      p.z += Math.cos(p.heading) * p.speed * dt;
      const pr = tr.project(p.x, p.z, p.index);
      p.index = pr.index;
      p.sc = pr.sc;
      p.s = pr.s;
      if (p.kind === 'missile') {
        p.d = pr.d;
        p.lat = pr.lat;
        // the missile stays between the walls: it follows the road and never cuts across the map
        const lim = tr.halfWidth + CURB_W - 0.8 + tr.extraAt(pr.index, pr.lat);
        if (tr.oval) {
          if (tr.ovalValue(p.x, p.z) > 1) p.life = 0;
        } else if (pr.sc < 0 && Math.abs(pr.lat) > lim) {
          const s = tr.samples[pr.index];
          const side = Math.sign(pr.lat);
          const over = Math.abs(pr.lat) - lim;
          p.x -= s.nx * side * over;
          p.z -= s.nz * side * over;
          p.lat = side * lim;
          const along = Math.atan2(s.tx, s.tz) + (p.dir > 0 ? 0 : Math.PI);
          p.heading += wrapAngle(along - p.heading) * 0.5;
        }
        p.label?.draw(`⏱ ${Math.max(0, p.life).toFixed(1)}`, p.life < 2 ? '#dc2626' : '#111827');
      }
      const groundY = Math.max(0, pr.sc >= 0 ? 0 : tr.groundAt(pr.d, pr.lat));
      p.y += (groundY + 1.3 - p.y) * damp(6, dt);
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.set(0, p.heading, 0);
      if (p.kind === 'ice') p.mesh.children[0].rotation.set(this.time * 6, this.time * 8, 0);

      // trails
      if (p.kind === 'missile') {
        this.smoke.emit(p.x - Math.sin(p.heading) * 1.4, p.y, p.z - Math.cos(p.heading) * 1.4, 0, 0.5, 0, '#d1d5db', 1.2, 0.7, 0, 1.5);
        this.particles.emit(p.x - Math.sin(p.heading) * 1.4, p.y, p.z - Math.cos(p.heading) * 1.4, 0, 0, 0, '#ffb703', 0.9, 0.15);
      } else {
        this.particles.emit(p.x, p.y, p.z, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, '#a5f3fc', 0.6, 0.35);
      }

      let dead = p.life <= 0;
      if (p.kind === 'ice') {
        const nose = pr.sc >= 0 && tr.noseSide(tr.shortcuts[pr.sc], pr.s) === Math.sign(pr.lat) ? SC_NOSE : 0;
        const edge = pr.sc >= 0 ? SC_HALF + SC_CURB + nose : tr.halfWidth + CURB_W + tr.extraAt(pr.index, pr.lat);
        if (tr.oval ? tr.ovalValue(p.x, p.z) > 1 : Math.abs(pr.lat) > edge) dead = true;
      }
      if (!dead) {
        for (const r of this.racers) {
          if (r === p.owner && p.life > (p.kind === 'missile' ? MISSILE_FUSE - 0.4 : 1.3)) continue;
          if (r.fallingT > 0 || r === p.dodged) continue;
          if ((r.x - p.x) ** 2 + (r.z - p.z) ** 2 < 2.6 * 2.6 && Math.abs(r.y + 1 - p.y) < 2.5) {
            const landed = this.applyHit(r, p.kind, p.owner);
            // online the victim reports the hit; the host checks the shot and scores it
            if (landed && this.net && r === this.player && p.owner.remote && p.shot >= 0) this.net.sendHit(p.owner.netId, p.shot, p.kind);
            dead = true;
            break;
          }
        }
      }
      if (dead) {
        if (p.kind === 'ice') this.particles.burst(p.x, p.y, p.z, 14, 6, ['#cffafe', '#67e8f9'], 0.5, 0.4, 6);
        else if (p.life <= 0) {
          // fuse ran out before reaching the target: self-destruct
          this.explosion(p.x, p.y, p.z);
          if (p.owner.isPlayer) this.flash(t('msg.missileGone'));
        }
        this.removeProjectile(i);
      }
    }
  }

  private removeProjectile(i: number) {
    const p = this.projectiles[i];
    p.label?.sprite.material.map?.dispose();
    this.scene.remove(p.mesh);
    p.mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    this.projectiles.splice(i, 1);
  }

  /**
   * Steering of a homing missile: it follows the road (in its own direction: with the race, or
   * against it when fired backwards) towards a target in FRONT of it and switches to a direct lock
   * only on the final approach. It never turns back: a target that slips past the missile is
   * dropped, and the heading is clamped to the road direction.
   */
  private steerMissile(p: Projectile, dt: number) {
    const tr = this.track;
    const hw = tr.halfWidth;
    const dir = p.dir;
    p.speed = Math.min(dir > 0 ? 85 : 70, p.speed + 30 * dt);
    if (p.target && (p.target.fallingT > 0 || p.target.flyT > 0)) p.target = null;
    /** road distance from the missile to a car, measured in the missile's flying direction */
    const along = (o: Racer) => (dir > 0 ? tr.ahead(p.d, o.lastD) : tr.ahead(o.lastD, p.d));
    // the target slipped behind the missile (it braked hard, was overtaken or drove past): let it go
    if (p.target) {
      if (tr.oval) {
        const dx = p.target.x - p.x;
        const dz = p.target.z - p.z;
        const dl = Math.hypot(dx, dz) || 1;
        if ((dx * Math.sin(p.heading) + dz * Math.cos(p.heading)) / dl < -0.2) p.target = null;
      } else if (along(p.target) > tr.length / 2) p.target = null;
    }
    // an unlocked missile keeps scanning the road ahead of itself
    if (!p.target) {
      p.retargetT -= dt;
      if (p.retargetT <= 0) {
        p.retargetT = 0.25;
        p.target = this.findMissileTarget(p.owner, {
          from: { x: p.x, z: p.z, heading: dir > 0 ? p.heading : wrapAngle(p.heading + Math.PI), d: p.d },
          minLead: 2,
          range: 160,
          exclude: p.dodged,
          dir,
        });
      }
    }
    const t = p.target;
    let ax: number;
    let az: number;
    let turn = 4.5;
    if (t) {
      const dist = Math.hypot(t.x - p.x, t.z - p.z);
      const ahead = along(t);
      // in the open arena there is no road to follow: home in directly
      if (tr.oval || (dist < 28 && ahead < 45)) {
        // final approach: direct homing with a limited turn rate
        ax = t.x + t.vx * 0.08;
        az = t.z + t.vz * 0.08;
        turn = tr.oval ? 2.6 : 3.0;
        // a good drift shakes off the lock
        if (dist < 16 && t.driftAmt >= GOOD_DRIFT) {
          p.dodged = t;
          p.target = null;
          this.smoke.burst(t.x, 0.5, t.z, 14, 6, ['#e5e7eb', '#cbd5e1'], 1.6, 0.7);
          if (t.isPlayer) {
            this.flash(t_('msg.dodged'));
            audio.dodge();
          } else if (p.owner.isPlayer) this.flash(t_('msg.dodgedOther', { name: t.name }));
        }
      } else if (p.sc >= 0) {
        const pt = this.alongShortcut(p, 14 + p.speed * 0.25);
        ax = pt.x;
        az = pt.z;
      } else {
        // aim at a point further down the road, sliding sideways towards the target's lane
        const look = 14 + p.speed * 0.25;
        const k = clamp(1 - ahead / 140, 0.1, 1);
        const lat = clamp(p.lat + ((t.sc >= 0 ? 0 : t.lat) - p.lat) * k, -hw + 1, hw - 1);
        const pt = tr.pointAt(p.d + look * dir, lat);
        ax = pt.x;
        az = pt.z;
      }
    } else if (tr.oval) {
      ax = p.x + Math.sin(p.heading) * 20;
      az = p.z + Math.cos(p.heading) * 20;
    } else if (p.sc >= 0) {
      const pt = this.alongShortcut(p, 20);
      ax = pt.x;
      az = pt.z;
    } else {
      const pt = tr.pointAt(p.d + 20 * dir, clamp(p.lat, -hw + 1.5, hw - 1.5));
      ax = pt.x;
      az = pt.z;
    }
    let desired = Math.atan2(ax - p.x, az - p.z);
    if (!tr.oval) {
      // one way only: never point more than MISSILE_MAX_ANGLE away from the road in its direction
      const road = tr.roadHeading(p) + (dir > 0 ? 0 : Math.PI);
      desired = road + clamp(wrapAngle(desired - road), -MISSILE_MAX_ANGLE, MISSILE_MAX_ANGLE);
    }
    p.heading += clamp(wrapAngle(desired - p.heading), -turn * dt, turn * dt);
  }

  /** a point `look` metres further along the shortcut a missile is on (in its flying direction) */
  private alongShortcut(p: Projectile, look: number) {
    return this.shortcutPoint(this.track.shortcuts[p.sc], p.s + look * p.dir);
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

  private removeHazard(h: Hazard) {
    this.scene.remove(h.mesh);
    h.mesh.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    this.hazards.splice(this.hazards.indexOf(h), 1);
  }

  private updateHazards(dt: number) {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.armT -= dt;
      h.t += dt;
      if (h.kind === 'bomb') {
        const light = h.mesh.getObjectByName('light') as THREE.Mesh | undefined;
        if (light) light.visible = Math.sin(h.t * 12) > 0;
      }
      if (h.armT > 0) continue;
      const radius = h.kind === 'bomb' ? 2.5 : 2.9;
      for (const r of this.racers) {
        if (r.fallingT > 0 || r.y > 2) continue;
        if ((r.x - h.x) ** 2 + (r.z - h.z) ** 2 < radius * radius) {
          const landed = this.applyHit(r, h.kind, h.owner);
          if (landed && this.net && r === this.player && h.owner.remote && h.shot >= 0) this.net.sendHit(h.owner.netId, h.shot, h.kind as HitKind);
          if (h.kind === 'bomb' && r.shieldT > 0) this.explosion(h.x, 1, h.z);
          // one-time use: bomb and oil disappear after a single hit
          this.removeHazard(h);
          break;
        }
      }
    }
  }

  private updateBoxes(dt: number) {
    for (const b of this.boxes) {
      if (!b.active) {
        b.respawn -= dt;
        if (b.respawn <= 0) {
          b.active = true;
          b.scale = 0.01;
        }
      }
    }
  }

  // ======================================================================== AI

  private aiControl(r: Racer, dt: number): Controls {
    if (this.track.oval) return this.aiArena(r, dt);
    const tr = this.track;
    const ai = r.ai;
    const p = r.params;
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

    // grab item boxes when empty-handed
    if (!r.item) {
      for (const row of tr.itemRows) {
        const a = tr.ahead(d, row);
        if (a > 6 && a < 70) {
          let bestLat = lane;
          let bestDiff = Infinity;
          for (const b of this.boxes) {
            if (b.d !== row || !b.active) continue;
            const diff = Math.abs(b.lat - r.lat);
            if (diff < bestDiff) {
              bestDiff = diff;
              bestLat = b.lat;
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
    for (const h of this.hazards) {
      if (h.owner === r && h.armT > 0) continue;
      const a = tr.ahead(d, h.d);
      if (a > 0 && a < 40) avoid(h.lat, 2.6);
    }
    lane = clamp(lane, -hw + 2.5, hw - 2.5);
    ai.lane += (lane - ai.lane) * damp(1.6, dt);

    // steering towards a look-ahead point; speed: slow down for upcoming curves
    const look = 9 + absS * 0.55;
    const horizon = Math.max(20, absS * 1.7);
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
    // the fastest speed a bend can be taken at with this much of the steering lock
    const cornerSpeed = (curv: number, rate: number) => (curv > 0.0005 ? (rate / (curv + (0.32 * rate) / p.maxSpeed)) * df.corner : 999);
    // a shortcut is narrow, so there the bot keeps some lock in hand: fast cars that steer badly
    // ran wide off a shortcut's entry curve into the island
    const safe = Math.min(cornerSpeed(maxCurv, p.turnRate), cornerSpeed(scCurv, p.turnRate * 0.7));
    let targetSpeed = Math.min(p.maxSpeed * 1.5, safe) * ai.skill;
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

    // a missile is coming: some bots try to shake it off with a drift
    let drift = false;
    for (const pj of this.projectiles) {
      if (pj.kind !== 'missile' || pj.target !== r) continue;
      if ((pj.x - r.x) ** 2 + (pj.z - r.z) ** 2 > 42 * 42) continue;
      if (ai.dodgeFor !== pj) {
        ai.dodgeFor = pj;
        ai.willDodge = this.rng.chance(df.dodge);
      }
      if (ai.willDodge && absS > 13) {
        drift = true;
        throttle = 1;
        brake = 0;
        steer = Math.abs(steer) > 0.25 ? Math.sign(steer) : 1;
      }
    }

    if (!this.battle && !r.isPlayer) r.rubber += (this.rubberTarget(r) - r.rubber) * damp(0.5, dt);
    this.aiItems(r, dt, Math.max(maxCurv, scCurv));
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

  private aiItems(r: Racer, dt: number, curv: number) {
    const ai = r.ai;
    if (!r.item || r.rouletteT > 0) return;
    ai.itemT -= dt;
    ai.holdT += dt;
    if (ai.itemT <= 0) {
      ai.itemT = this.rng.range(this.diff.itemDelay[0], this.diff.itemDelay[1]);
      const dir = this.aiWantsItem(r, curv);
      if (dir) this.useItem(r, dir);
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

    if (!r.item && r.rouletteT <= 0) {
      // nearest active lucky block, preferring ones in front
      let best = Infinity;
      for (const b of this.boxes) {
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
    } else if (r.item === 'missile' || r.item === 'ice') {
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
    for (const pj of this.projectiles) {
      if (pj.kind !== 'missile' || pj.target !== r) continue;
      if ((pj.x - r.x) ** 2 + (pj.z - r.z) ** 2 > 42 * 42) continue;
      if (ai.dodgeFor !== pj) {
        ai.dodgeFor = pj;
        ai.willDodge = this.rng.chance(this.diff.dodge);
      }
      if (ai.willDodge && absS > 13) {
        drift = true;
        throttle = 1;
        brake = 0;
        steer = Math.abs(steer) > 0.25 ? Math.sign(steer) : 1;
      }
    }
    this.aiItems(r, dt, 0);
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

  /** 0 = keep the item for now; otherwise the direction to use it in (1 forward, -1 backwards) */
  private aiWantsItem(r: Racer, curv: number): FireDir | 0 {
    const fx = Math.sin(r.heading);
    const fz = Math.cos(r.heading);
    const yes = (ok: boolean): FireDir | 0 => (ok ? 1 : 0);
    switch (r.item) {
      case 'missile': {
        const t = this.findMissileTarget(r);
        if (t && Math.hypot(t.x - r.x, t.z - r.z) < 220) return 1;
        // nobody worth it in front (the leader, usually): punish the closest chaser instead
        const back = this.findMissileTarget(r, { dir: -1, range: 120 });
        if (back) return -1;
        return yes(r.ai.holdT > 6);
      }
      case 'ice': {
        for (const o of this.racers) {
          if (o === r) continue;
          const dx = o.x - r.x;
          const dz = o.z - r.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 75 || dist < 3) continue;
          const dot = (dx * fx + dz * fz) / dist;
          // the shot flies straight, so only a rival right in line is worth it
          if (dot > 0.985) return 1;
          if (dot < -0.985 && dist < 45) return -1;
        }
        return yes(r.ai.holdT > 9);
      }
      case 'bomb':
      case 'oil':
        for (const o of this.racers) {
          if (o === r) continue;
          const dx = o.x - r.x;
          const dz = o.z - r.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 35 && dx * fx + dz * fz < 0) return 1;
        }
        return yes(r.ai.holdT > 7);
      case 'boost': {
        // three seconds of boost: only with a long straight ahead, and not into a shortcut's narrow entrance
        if (r.ai.scTake >= 0) return 0;
        const tr = this.track;
        let c = curv;
        if (!tr.oval) for (let k = 0; k < 150 && c < 0.012; k += 6) c = Math.max(c, Math.abs(tr.sampleAt(r.lastD + k).curv));
        return yes(c < 0.012 || r.ai.holdT > 9);
      }
      case 'fly': {
        const tr = this.track;
        if (tr.gap && tr.ahead(r.lastD, tr.gap.rampStart) < 60) return 1;
        for (const b of tr.barriers) {
          if (b.brokenT > 0) continue;
          const a = tr.ahead(r.lastD, b.d);
          if (a > 5 && a < 35 && Math.abs(b.lat - r.lat) < b.width / 2 + 2) return 1;
        }
        for (const p of this.projectiles) {
          if (p.target === r && (p.x - r.x) ** 2 + (p.z - r.z) ** 2 < 50 * 50) return 1;
        }
        return yes(r.ai.holdT > 6);
      }
      case 'shield':
        for (const p of this.projectiles) {
          if (p.owner !== r && (p.target === r || p.kind === 'ice') && (p.x - r.x) ** 2 + (p.z - r.z) ** 2 < 45 * 45) return 1;
        }
        return yes(r.ai.holdT > 8);
      default:
        return 0;
    }
  }

  // ======================================================================== race state

  private rank() {
    if (this.net) {
      this.netRank(this.net);
      return;
    }
    const sorted = [...this.racers].sort((a, b) => {
      if (this.battle) return b.points - a.points || b.hits - a.hits || a.id - b.id;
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
          this.flash(r.place === 1 ? t('msg.win') : t('msg.finish', { place: r.place }));
          this.endTimer = 6;
        }
      } else if (r.isPlayer && lap > r.lapShown) {
        r.lapShown = lap;
        audio.lap();
        this.flash(lap === this.laps ? t('msg.lastLap') : t('msg.lap', { lap, laps: this.laps }));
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
    const placeReward = [500, 350, 250, 160, 110, 70, 50, 40, 35, 30, 26, 22, 18, 15, 12, 11, 10, 9, 8, 7];
    const lapMul = 0.5 + this.laps * 0.25;
    const rows: ResultRow[] = [...this.racers]
      .sort((a, b) => a.place - b.place)
      .map((r) => {
        const base = placeReward[r.place - 1] ?? 50;
        const coins = Math.round(
          (this.battle ? r.points * 40 + base * 0.6 * (this.duration / 120) : base * lapMul + r.hits * 15) * this.diff.coinMul,
        );
        return {
          name: r.name,
          isPlayer: r.isPlayer,
          color: r.def.color,
          carName: r.def.name,
          place: r.place,
          time: r.finished ? r.finishTime : null,
          points: r.points,
          hits: r.hits,
          coins,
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
    });
  }

  private flash(msg: string) {
    this.message = msg;
    this.messageId++;
    this.pushHud();
  }

  private pushHud() {
    const p = this.player;
    const L = this.track.length;
    const standings: StandingRow[] = [...this.racers]
      .sort((a, b) => a.place - b.place)
      .map((r) => ({
        id: r.id,
        name: r.name,
        isPlayer: r.isPlayer,
        color: r.def.color,
        place: r.place,
        lap: clamp(Math.floor(r.progress / L) + 1, 1, Math.max(1, this.laps)),
        points: r.points,
        finished: r.finished,
        offline: r.offline,
      }));
    let incoming: HudState['incoming'] = null;
    let ownMissile: number | null = null;
    for (const pj of this.projectiles) {
      if (pj.kind !== 'missile') continue;
      if (pj.owner === p) ownMissile = Math.max(ownMissile ?? 0, pj.life);
      if (pj.target === p) {
        const dist = Math.round(Math.hypot(pj.x - p.x, pj.z - p.z));
        if (!incoming || dist < incoming.dist) incoming = { time: Math.max(0, pj.life), dist };
      }
    }
    this.cb.onHud({
      phase: this.phase,
      countdown: this.phase === 'intro' ? 0 : Math.max(0, Math.ceil(this.countdown - 1)),
      speedKmh: Math.min(TOP_KMH, Math.round(Math.abs(p.speed) * KMH_PER_MS)),
      gear: p.gearbox.gear,
      place: p.place,
      total: this.racers.length,
      lap: clamp(Math.floor(p.progress / L) + 1, 1, Math.max(1, this.laps)),
      laps: this.laps,
      time: this.raceTime,
      timeLeft: Math.max(0, this.duration - this.raceTime),
      item: p.item,
      itemCharges: p.itemCharges,
      rouletting: p.rouletteT > 0,
      boost: p.boostT,
      shield: p.shieldT,
      frozen: p.frozenT > 0,
      fly: p.flyT,
      drift: p.driftAmt,
      incoming,
      ownMissile,
      mirrors: this.mirrorsOn,
      points: p.points,
      mistakes: this.mistakes,
      difficulty: this.cfg.difficulty,
      standings,
      message: this.message,
      messageId: this.messageId,
      net: this.net ? { waiting: this.net.goAt === null, rtt: this.net.rtt, conn: this.net.connState, rxHz: this.net.rxHz, txHz: this.net.txHz } : null,
    });
  }

  // ======================================================================== visuals

  private syncModel(r: Racer, dt: number) {
    const m = r.model;
    m.root.position.set(r.x, r.y, r.z);
    m.root.rotation.y = r.heading;
    const ratio = r.speed / r.params.maxSpeed;
    const rollTarget = r.flyT > 0 ? r.steer * 0.28 : r.airborne ? 0 : r.steer * ratio * 0.07;
    const accel = r.lastThrottle > 0 && r.speed < r.params.maxSpeed * 0.9 ? -0.025 : 0;
    const pitchTarget = r.airborne ? clamp(-r.vy * 0.035, -0.4, 0.4) : accel;
    r.rollVis += (rollTarget - r.rollVis) * damp(6, dt || 1);
    r.pitchVis += (pitchTarget - r.pitchVis) * damp(5, dt || 1);
    m.body.rotation.set(r.pitchVis, r.spinVis, r.rollVis, 'YXZ');
    if (r.fallingT > 0) m.body.rotation.x = Math.min(0.9, (1.6 - r.fallingT) * 0.8);
    const spin = (r.speed * dt) / (m.wheelRadius * CAR_SCALE);
    for (const w of m.wheels) w.rotation.x += spin;
    for (const fp of m.frontPivots) fp.rotation.y = -r.steer * 0.45;
    r.shieldMesh.visible = r.shieldT > 0 && (r.shieldT > 1.2 || Math.sin(this.time * 20) > 0);
    if (r.shieldMesh.visible) r.shieldMesh.scale.setScalar(1 + Math.sin(this.time * 6) * 0.04);
    r.iceMesh.visible = r.frozenT > 0;
    // wings unfold for the flight and fold back after landing
    const ws = r.flyT > 0 ? Math.min(1, r.wings.scale.x + dt * 4) : Math.max(0.001, r.wings.scale.x - dt * 4);
    r.wings.scale.setScalar(ws);
    r.wings.visible = ws > 0.01;
    if (r.wings.visible) {
      for (const c of r.wings.children) if (c.name === 'flame') c.scale.set(1, 0.7 + Math.random() * 0.6, 1);
    }
    m.root.visible = r.invulnT <= 0 || Math.sin(this.time * 25) > -0.3;
  }

  private updateVisuals(dt: number) {
    const t = this.time;
    if (this.phase === 'intro') this.animateIntro();

    for (const r of this.racers) {
      this.syncModel(r, dt);
      const m = r.model;
      this.updateSkids(r);
      if (r.tag) r.tag.visible = this.camera.position.distanceToSquared(m.root.position) > 16 * 16;
      // boost flames
      if (r.boostT > 0 && r.fallingT <= 0) {
        for (const e of m.exhausts) {
          this.tmpV.copy(e);
          m.root.localToWorld(this.tmpV);
          const bx = -Math.sin(r.heading) * 6;
          const bz = -Math.cos(r.heading) * 6;
          this.particles.emit(this.tmpV.x, this.tmpV.y, this.tmpV.z, bx + (Math.random() - 0.5) * 2, Math.random(), bz + (Math.random() - 0.5) * 2, Math.random() > 0.5 ? '#ffb703' : '#fb5607', 1.1, 0.22);
          this.particles.emit(this.tmpV.x, this.tmpV.y, this.tmpV.z, bx, 0, bz, '#4cc9f0', 0.6, 0.12);
        }
      }
      // drift / spin smoke
      const right = r.vx * Math.cos(r.heading) - r.vz * Math.sin(r.heading);
      if (!r.airborne && r.fallingT <= 0 && (Math.abs(right) > 5 || r.spinT > 0) && Math.random() < 0.6) {
        this.smoke.emit(r.x + (Math.random() - 0.5) * 2, 0.3, r.z + (Math.random() - 0.5) * 2, 0, 0.8, 0, '#d4d4d8', 1.6, 0.8, -0.5, 1.5);
      }
      // sparks from the rear tyres show a drift good enough to dodge missiles
      if (r.driftAmt >= GOOD_DRIFT && Math.random() < 0.7) {
        const bx = r.x - Math.sin(r.heading) * 1.8;
        const bz = r.z - Math.cos(r.heading) * 1.8;
        this.particles.emit(bx + (Math.random() - 0.5) * 2, 0.3, bz, (Math.random() - 0.5) * 4, 2 + Math.random() * 2, (Math.random() - 0.5) * 4, Math.random() > 0.5 ? '#fbbf24' : '#60a5fa', 0.45, 0.3);
      }
      // jet trail while flying
      if (r.flyT > 0 && Math.random() < 0.8) {
        const bx = r.x - Math.sin(r.heading) * 2.2;
        const bz = r.z - Math.cos(r.heading) * 2.2;
        this.particles.emit(bx, r.y + 0.8, bz, 0, -2, 0, Math.random() > 0.5 ? '#c4b5fd' : '#ffffff', 0.9, 0.35);
      }
      // "missile incoming" marker above targeted bots
      const targeted = !r.isPlayer && this.projectiles.some((pj) => pj.kind === 'missile' && pj.target === r);
      r.warn.visible = targeted && Math.sin(t * 14) > -0.3;
      if (r.frozenT > 0 && Math.random() < 0.3) {
        this.particles.emit(r.x + (Math.random() - 0.5) * 3, r.y + 2.2, r.z + (Math.random() - 0.5) * 4, 0, 1, 0, '#e0f2fe', 0.4, 0.6);
      }
    }

    // item boxes spin & hue cycle
    const { boxMat } = itemBoxAssets();
    const hue = (t * 0.08) % 1;
    boxMat.color.setHSL(hue, 0.7, 0.6);
    boxMat.emissive.setHSL(hue, 0.7, 0.18);
    if (this.boxMesh) {
      const m = this.tmpM;
      this.boxes.forEach((b, i) => {
        if (b.active && b.scale < 1) b.scale = Math.min(1, b.scale + dt * 3);
        const sc = b.active ? b.scale : 0;
        this.tmpE.set(t * 0.8, t * 1.2, 0);
        this.tmpQ.setFromEuler(this.tmpE);
        this.tmpV.set(b.x, b.y + Math.sin(t * 2.5 + b.lat) * 0.25, b.z);
        m.compose(this.tmpV, this.tmpQ, this.tmpS.setScalar(sc));
        this.boxMesh!.setMatrixAt(i, m);
      });
      this.boxMesh.instanceMatrix.needsUpdate = true;
    }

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
      if (m.position.y < half) {
        m.position.y = half;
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
      this.visuals.barrierMeshes[i].scale.set(1, Math.max(0.02, e), 1);
    }
    for (let i = 0; i < this.gateScale.length; i++) {
      const s = this.gateScale[i];
      if (s >= 1) continue;
      const ns = Math.min(1, s + dt * 2.5);
      this.gateScale[i] = ns;
      this.visuals.gateMeshes[i].scale.set(1, Math.max(0.02, 1 - (1 - ns) ** 3), 1);
    }
    // radar beep while a missile is locked on the player
    {
      let minD = Infinity;
      for (const pj of this.projectiles) {
        if (pj.kind === 'missile' && pj.target === this.player) minD = Math.min(minD, Math.hypot(pj.x - this.player.x, pj.z - this.player.z));
      }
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
        this.scene.remove(f.mesh);
        f.mesh.geometry.dispose();
        (f.mesh.material as THREE.Material).dispose();
        this.flashes.splice(i, 1);
      }
    }

    this.particles.update(dt);
    this.smoke.update(dt);
    this.visuals.update(t);
    this.updateCamera(dt);
    this.env.update(t, dt, this.tmpV.set(this.player.x, 0, this.player.z));

    this.updateAudio(dt);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.1;
      this.pushHud();
    }
    this.minimapT -= dt;
    if (this.minimapT <= 0) {
      this.minimapT = 0.05;
      this.drawMinimap();
    }
  }

  /** tyre marks while sliding, spinning or braking hard (only near the camera) */
  private updateSkids(r: Racer) {
    const m = r.model;
    const keyBase = r.id * 4;
    const near = (r.x - this.camera.position.x) ** 2 + (r.z - this.camera.position.z) ** 2 < 160 * 160;
    const side = Math.abs(r.vx * Math.cos(r.heading) - r.vz * Math.sin(r.heading));
    const sliding =
      near && !r.airborne && r.flyT <= 0 && r.fallingT <= 0 && (side > 4 || r.spinT > 0 || (r.lastBrake > 0 && r.speed > 14));
    m.rearWheels.forEach((w, i) => {
      const key = String(keyBase + i);
      if (!sliding) {
        this.skids.lift(key);
        return;
      }
      this.tmpV.copy(w);
      m.root.localToWorld(this.tmpV);
      this.skids.add(key, this.tmpV.x, r.y + 0.06, this.tmpV.z);
    });
  }

  /** player's engine via the gearbox, the nearest rival's engine, tyre squeal and wind */
  private updateAudio(dt: number) {
    const p = this.player;
    const { idle, redline } = engineRange(p.def.engine);
    let thr = p.lastThrottle;
    let rpm: number;
    if (this.phase === 'intro' || this.phase === 'countdown') {
      // revving on the grid
      thr = this.phase === 'intro' ? 0 : this.input.throttle;
      const target = idle + (redline - idle) * 0.75 * thr;
      p.gearbox.rpm += (target - p.gearbox.rpm) * damp(thr ? 5 : 3, dt);
      rpm = p.gearbox.rpm;
    } else rpm = p.gearbox.update(p.speed, p.params.maxSpeed, thr, dt);
    audio.updateEngine(rpm, thr, p.gearbox.shiftT > 0.06);
    // exhaust pops when lifting off at high revs
    if (this.prevThrottle > 0 && thr === 0 && rpm > redline * 0.6 && p.def.engine !== 'electric') audio.backfire();
    this.prevThrottle = thr;

    let near: Racer | null = null;
    let nd = 70;
    for (const r of this.racers) {
      if (r === p) continue;
      if (this.phase === 'racing' || this.phase === 'finished') r.gearbox.update(r.speed, r.params.maxSpeed, r.lastThrottle, dt);
      const dist = Math.hypot(r.x - p.x, r.z - p.z);
      if (dist < nd) {
        nd = dist;
        near = r;
      }
    }
    if (near) audio.updateOther(near.def.engine, near.gearbox.rpm, near.lastThrottle, (1 - nd / 70) ** 2);
    else audio.updateOther(null, 0, 0, 0);

    const side = Math.abs(p.vx * Math.cos(p.heading) - p.vz * Math.sin(p.heading));
    const skid = p.airborne || p.flyT > 0 ? 0 : Math.max(p.driftAmt, p.spinT > 0 ? 1 : 0, clamp((side - 3) / 8, 0, 1), p.lastBrake && p.speed > 15 ? 0.6 : 0);
    audio.updateTyres(skid, clamp(Math.abs(p.speed) / 45, 0, 1.2));
  }

  private updateCamera(dt: number) {
    const r = this.player;
    const cam = this.camera;
    const ratio = clamp(Math.abs(r.speed) / r.params.maxSpeed, 0, 1.4);
    const portrait = cam.aspect < 1;

    if (this.phase === 'intro') {
      // cinematic sweep from the side of the grid to behind the player's car
      const k = clamp(this.introT / this.introLen, 0, 1);
      const e = k * k * (3 - 2 * k);
      const a = r.heading + Math.PI * 0.3 + Math.PI * 0.7 * e;
      const dist = (17 - 6.5 * e) * CHASE;
      this.camPos.set(r.x + Math.sin(a) * dist, 5.5 - 1.1 * e, r.z + Math.cos(a) * dist);
      this.camLook.set(r.x + Math.sin(r.heading) * 3 * e, 1.2, r.z + Math.cos(r.heading) * 3 * e);
      this.camYaw = r.heading;
      cam.position.copy(this.camPos);
      cam.lookAt(this.camLook);
      return;
    }

    if (r.fallingT <= 0) {
      const yawTarget = r.heading + (r.speed < -2 ? 0 : 0);
      this.camYaw += wrapAngle(yawTarget - this.camYaw) * damp(4.5, dt);
      const dist = ((portrait ? 13 : 10.5) + ratio * 2.5) * CHASE;
      const height = ((portrait ? 5.6 : 4.4) + ratio * 0.6) * CHASE;
      const desired = this.tmpV.set(
        r.x - Math.sin(this.camYaw) * dist,
        Math.max(r.y, 0) * 0.8 + height,
        r.z - Math.cos(this.camYaw) * dist,
      );
      this.camPos.lerp(desired, damp(8, dt));
      const look = new THREE.Vector3(r.x + Math.sin(this.camYaw) * 7, r.y + 1.4 * CHASE, r.z + Math.cos(this.camYaw) * 7);
      this.camLook.lerp(look, damp(12, dt));
    } else {
      this.camLook.lerp(new THREE.Vector3(r.x, r.y, r.z), damp(6, dt));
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
