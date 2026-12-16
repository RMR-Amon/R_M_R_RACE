/** The page of scripts/art/shots.ts: the race screen of the game with the race of a scene (scenes.ts). */
import { createRoot } from 'react-dom/client';
import '../../../src/index.css';
import RaceScreen from '../../../src/components/RaceScreen';
import { Game } from '../../../src/game/engine';
import { getCar } from '../../../src/data/cars';
import { DEFAULT_LOOK } from '../../../src/data/cosmetics';
import { getMap } from '../../../src/data/maps';
import { setLang } from '../../../src/i18n';
import type { RaceConfig } from '../../../src/game/types';
import { SCENES } from './scenes';
import { Stage } from './stage';

setLang('en');
const root = createRoot(document.getElementById('root')!);
const nothing = () => undefined;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* eslint-disable @typescript-eslint/no-explicit-any */
async function shoot(id: string, seed = 0) {
  const scene = SCENES[id];
  root.render(null);
  (window as any).__game = undefined;
  await wait(50);
  const map = getMap(scene.race.mapId);
  const config: RaceConfig = {
    theme: map.theme,
    difficulty: 'medium',
    opponents: 5,
    items: true,
    driver: DEFAULT_LOOK,
    intro: false,
    quality: 'high',
    playerName: 'Alex',
    avatar: '🏎️',
    ...scene.race,
  };
  // the game draws its lots from the clock: here from the number of the scene
  const clock = Date.now;
  Date.now = () => seed || scene.seed || 7;
  // the opponents of the scene instead of the ones the game would pick
  const proto = Game.prototype as any;
  const make = proto.makeRacer;
  let bots = 0;
  if (scene.cars)
    proto.makeRacer = function (k: number, isPlayer: boolean, def: unknown, ...rest: unknown[]) {
      return make.call(this, k, isPlayer, isPlayer ? def : getCar(scene.cars![bots++ % scene.cars!.length]), ...rest);
    };
  try {
    document.getElementById('root')!.className = scene.hud ? '' : 'bare';
    root.render(
      <RaceScreen config={config} muted mirrors={!navigator.maxTouchPoints} onToggleSound={nothing} onToggleMirrors={nothing} onFinish={nothing} onExit={nothing} onRestart={nothing} touchControls="wheel" onTouchControls={nothing} />,
    );
    for (let i = 0; i < 400 && !(window as any).__game; i++) await wait(25);
  } finally {
    proto.makeRacer = make;
    Date.now = clock;
  }
  const stage = new Stage((window as any).__game);
  // the page finds its size, the shaders are compiled
  await wait(700);
  stage.tick(true);
  scene.direct(stage);
  stage.hold();
  await wait(400);
  stage.hold();
  return { seconds: +stage.t.toFixed(2), car: stage.me.def.id, kmh: Math.round(stage.me.speed * 3.6), d: Math.round(stage.me.lastD) };
}

declare global {
  interface Window {
    shoot: typeof shoot;
    shotsReady: boolean;
  }
}
window.shoot = shoot;
window.shotsReady = true;
