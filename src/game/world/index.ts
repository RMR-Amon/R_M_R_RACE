/**
 * The world of a race: land, road, houses, plants, sky and weather of a place in one of its seasons.
 * Layer 0 is seen by the mirrors too (road, ground, walls and houses), layer 1 only by the main camera.
 */
import * as THREE from 'three';
import type { MapDef } from '../../data/maps';
import { windAt, type SeasonId } from '../../data/seasons';
import { damp } from '../rng';
import type { Track } from '../track';
import type { Quality, ThemeId } from '../types';
import { Bake } from './bake';
import { detailTexture, wavesTexture } from './detail';
import { Flora } from './flora';
import { Sectors } from './kit';
import { HALF, Land } from './land';
import { Lights } from './lights';
import { Materials } from './materials';
import { furnish, signsOf } from './places';
import { RoadBuilder, type RoadParts } from './road';
import { worldUniforms, type WorldUniforms } from './shared';
import { Site } from './site';
import { Sky } from './sky';
import { styleOf, type WorldStyle } from './style';
import { WallTextures } from './walls';
import { WeatherFx } from './weather';

/** small things are drawn up to this distance from their sector (m) */
const NEAR = 230;
/** the cars' shadows: half the size of the area around the player (m) */
const SHADOW_HALF = 36;

export interface WorldCar {
  x: number;
  y: number;
  z: number;
  heading: number;
}

export class World {
  readonly group = new THREE.Group();
  readonly style: WorldStyle;
  readonly sun: THREE.DirectionalLight;
  readonly barriers: THREE.Object3D[];
  readonly gates: THREE.Object3D[];
  /** 0 … 1: how much of the sky is open above the player (0 in a tunnel) */
  open = 1;
  private readonly u: WorldUniforms;
  private readonly sky: Sky;
  private readonly land: Land;
  private readonly mats: Materials;
  private readonly walls: WallTextures;
  private readonly flora: Flora;
  private readonly lights: Lights;
  private readonly bake: Bake;
  private readonly weather: WeatherFx;
  private readonly road: RoadParts;
  private readonly textures: THREE.Texture[] = [];
  private readonly near: { mesh: THREE.Mesh; x: number; z: number; r: number }[] = [];
  private readonly solid: THREE.BufferGeometry[] = [];
  private readonly level: THREE.BufferGeometry[] = [];
  private readonly lit = { sun: 1, sky: 1, lamp: 0 };
  private shade = 1;

  constructor(
    private readonly scene: THREE.Scene,
    track: Track,
    private readonly map: MapDef,
    place: ThemeId,
    season: SeasonId,
    quality: Quality,
    mobile: boolean,
    cars: number,
  ) {
    const style = (this.style = styleOf(place, season));
    const amount = quality === 'high' ? 1 : quality === 'medium' ? 0.75 : 0.5;
    this.land = new Land(track, map, place);
    const bakeSize = quality === 'high' && !mobile ? 4096 : 2048;
    this.bake = new Bake(bakeSize, HALF);
    this.u = worldUniforms(style, this.land.waterY, this.bake.area);
    const detail = detailTexture(quality === 'low' ? 2 : 8);
    const waves = wavesTexture();
    const depth = this.land.depthTexture();
    this.textures.push(detail, waves, depth);
    this.u.tDetail.value = detail;
    this.u.tLight.value = this.bake.light.texture;
    this.u.tNeon.value = this.bake.neon.texture;
    const defs = signsOf(place);
    this.walls = new WallTextures(defs, map.seed);
    this.lights = new Lights(track, style.wet > 0 || style.snow > 0);
    const kit = new Sectors();
    const builder = new RoadBuilder(track, this.land, kit, style, this.lights);
    this.road = builder.build();
    this.barriers = this.road.barriers;
    this.gates = this.road.gates;
    // (what stands along the road is painted into this picture below, before anything is drawn)
    const sides = this.lights.sides();
    if (sides) this.textures.push(sides);
    const g = track.gap;
    const oval = track.oval;
    this.mats = new Materials(
      style,
      this.u,
      this.walls.texture,
      waves,
      depth,
      { lap: track.length, grid: cars > 15 ? 8.5 : cars > 8 ? 9.5 : 11, jump: g ? [g.rampStart, g.rampEnd, g.gapStart, g.gapEnd] : [-999, -999, -999, -999], oval: oval ? [oval.a, oval.b] : [1, 1] },
      sides,
      !!this.land.sea,
    );
    this.flora = new Flora(this.mats, quality === 'high' ? 1 : 0.75);
    const site = new Site(track, this.land, kit, this.flora, this.lights, style, this.walls.signs, defs, map.seed, amount);
    furnish(site, place, season);
    this.flora.ready();

    // ---- into the scene
    const add = (m: THREE.Mesh, mat: THREE.Material, order: number, layer = 0) => {
      m.material = mat;
      m.renderOrder = order;
      m.layers.set(layer);
      m.matrixAutoUpdate = false;
      this.group.add(m);
      return m;
    };
    for (const { mesh, reach } of kit.build(this.mats.kit)) {
      add(mesh, this.mats.kit, 0);
      this.solid.push(mesh.geometry);
      const s = mesh.geometry.boundingSphere!;
      if (reach === 'near') this.near.push({ mesh, x: s.center.x, z: s.center.z, r: s.radius });
    }
    add(this.road.surface, this.mats.road, 1);
    this.level.push(this.road.surface.geometry);
    for (const m of this.land.meshes) {
      add(m, this.mats.ground, 2);
      this.level.push(m.geometry);
    }
    for (const m of this.land.covers) {
      add(m, this.mats.cover, 2);
      this.solid.push(m.geometry);
    }
    const water = new THREE.PlaneGeometry(7000, 7000, 24, 24).rotateX(-Math.PI / 2).translate(0, this.land.waterY, 0);
    add(new THREE.Mesh(water), this.mats.water, 3).frustumCulled = false;
    for (const m of this.flora.group.children as THREE.Mesh[]) m.layers.set(1);
    this.group.add(this.flora.group, ...this.barriers, ...this.gates, ...builder.extra);
    this.sky = new Sky(style, quality === 'high' ? 1024 : 512, map.seed);
    this.u.tSky.value = this.sky.texture;
    this.group.add(this.sky.group);
    this.weather = new WeatherFx(style, this.u, amount * (mobile ? 0.6 : 1));
    if (this.weather.mesh) {
      this.weather.mesh.layers.set(1);
      this.group.add(this.weather.mesh);
    }

    // ---- light for the cars
    const sun = (this.sun = new THREE.DirectionalLight(style.night ? '#e6e9ff' : style.sun, style.sunPower * Math.PI));
    const sh = sun.shadow;
    sun.castShadow = !style.night && style.sunPower > 0.3;
    sh.mapSize.setScalar(quality === 'low' ? 768 : 1024);
    const c = sh.camera;
    c.left = c.bottom = -SHADOW_HALF;
    c.right = c.top = SHADOW_HALF;
    c.near = 1;
    c.far = 160;
    this.group.add(sun, sun.target);
    scene.add(this.group);
  }

  /** draws the sky and the baked light: at the start, and again when the graphics chip was lost */
  paint(renderer: THREE.WebGLRenderer, pmrem: THREE.PMREMGenerator) {
    renderer.toneMappingExposure = this.style.exposure;
    this.scene.environment = this.sky.paint(renderer, pmrem);
    const ground = new THREE.Scene();
    for (const g of this.level) ground.add(new THREE.Mesh(g, this.mats.height));
    const things = new THREE.Scene();
    for (const g of [...this.level, ...this.solid]) things.add(new THREE.Mesh(g, this.mats.depth));
    things.add(...this.flora.casters());
    this.bake.run(renderer, ground, things, this.u.uSunDir.value, this.lights.lamps);
  }

  update(t: number, dt: number, camera: THREE.PerspectiveCamera, player: WorldCar, raceTime: number, speed: THREE.Vector3, height: number) {
    const { u, style } = this;
    u.uTime.value = t;
    if (style.season === 'spring') {
      const w = windAt(this.map.seed, raceTime);
      u.uWind.value.set(w.x, w.z, 0.5 + w.force);
    } else u.uWind.value.z = style.season === 'autumn' ? 0.6 : 0.3;
    this.sky.update(t, height);
    camera.updateMatrixWorld();
    this.flora.update(camera);
    for (const n of this.near) n.mesh.visible = Math.hypot(n.x - camera.position.x, n.z - camera.position.z) < NEAR + n.r * 0.4;
    this.weather.move(speed.x, speed.y, speed.z);

    // the cars have the light of the place where the player drives
    const l = this.bake.at(player.x, player.z, this.lit);
    const k = damp(7, dt);
    this.shade += (l.sun - this.shade) * k;
    this.open += (l.sky - this.open) * k;
    // at night the light of the street lamps comes from behind and above: the paint of the cars stays visible
    this.sun.intensity = style.night ? 1.3 + 1.1 * l.lamp : style.sunPower * Math.PI * (0.12 + 0.88 * this.shade);
    this.scene.environmentIntensity = style.night ? 2 + 0.8 * l.lamp : 0.4 + 0.6 * this.open + 0.4 * l.lamp;

    const d = u.uSunDir.value;
    const s = this.sun;
    const ahead = 14;
    s.target.position.set(player.x + Math.sin(player.heading) * ahead, player.y, player.z + Math.cos(player.heading) * ahead);
    if (style.night) s.position.set(s.target.position.x - Math.sin(player.heading) * 60, player.y + 50, s.target.position.z - Math.cos(player.heading) * 60);
    else s.position.copy(s.target.position).addScaledVector(d, 80);
    const r = this.mats.road.uniforms;
    if (s.castShadow && s.shadow.map) {
      r.tCars.value = s.shadow.map.texture;
      r.uCarsMat.value = s.shadow.matrix;
      (r.uCarsPx.value as THREE.Vector2).set(1 / s.shadow.mapSize.x, 1 / s.shadow.mapSize.y);
      r.uShadowOn.value = 1;
    }
    const dark = style.night ? 1 : 1 - this.open;
    r.uHeadPower.value = dark * 0.75;
    (r.uHead.value as THREE.Vector4).set(player.x, player.z, Math.sin(player.heading), Math.cos(player.heading));
  }

  dispose() {
    for (const t of this.textures) t.dispose();
    for (const d of [this.sky, this.mats, this.walls, this.flora, this.bake, this.weather, this.road]) d.dispose();
  }
}
