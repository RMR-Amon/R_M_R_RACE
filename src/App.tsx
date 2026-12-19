import { useEffect, useRef, useState } from 'react';
import MainMenu from './components/MainMenu';
import MenuFilm from './components/MenuFilm';
import Intro from './components/Intro';
import { introDone, introWanted } from './components/films';
import Garage from './components/Garage';
import Setup, { type RaceSetup } from './components/Setup';
import Story from './components/Story';
import RaceScreen from './components/RaceScreen';
import Results from './components/Results';
import Profile from './components/Profile';
import Info from './components/Info';
import Rating, { type RaceWish } from './components/Rating';
import Training from './components/Training';
import MultiplayerMenu from './components/multiplayer/MultiplayerMenu';
import Lobby from './components/multiplayer/Lobby';
import { exportGarage, useSave, type SaveData } from './store/save';
import { ownPhoto } from './store/photo';
import { isOwnPhoto } from './data/profileLook';
import { audio } from './game/audio';
import { BOSSES, STORY, bossName, type StoryLevel } from './data/story';
import { getMap, mapName } from './data/maps';
import { getCar } from './data/cars';
import { net, savedSession, useNet, type ResultsView } from './net/session';
import { lastRun } from './game/engine';
import { desktopApi, setJoinHost, type LaunchRoute } from './net/desktop';
import { isGuestPage, lanUrl } from './net/lanService';
import { readInviteLink } from './net/online';
import { enterFullscreen, fullscreenSupported, fullscreenUseful } from './fullscreen';
import type { MatchInfo, MatchMode } from './net/protocol';
import type { GameMode, RaceConfig, RaceResult } from './game/types';
import { HISTORY_MAX, levelOf, xpForRace } from './data/progress';
import { boardId, improvements, withRuns, type Rec, type Run } from './data/rating';
import { boardOf, runsOf } from './store/records';
import { CHAPTER_COINS, EXAM, TRAINING_MAP } from './data/training';
import { rating } from './net/rating';
import { preloadAbilityIcons } from './game/combat/icons';
import { makeRoomForRace, preloadGame } from './components/preload';

// the pictures of the abilities are there when the first race is built
preloadAbilityIcons();

type Screen = 'menu' | 'garage' | 'setup' | 'story' | 'race' | 'results' | 'mp' | 'lobby' | 'profile' | 'info' | 'rating' | 'training';

/** what the last race gave the profile (shown on the results screen) */
export interface ProgressGain {
  xp: number;
  /** the level reached, when the race raised it */
  levelUp: number | null;
  /** results of the race that count for the rating, with the player's best ones before it */
  runs: { run: Run; old: Rec | null; better: boolean }[];
  /** the race was the last chapter of the training; the coins for it (0: they were given before) */
  exam?: number;
}

/** completes a race setup with the player's car, paint, driver, profile and settings */
function buildConfig(save: SaveData, setup: RaceSetup, extra: Partial<RaceConfig> = {}): RaceConfig {
  return {
    ...setup,
    carId: save.selectedCar,
    paint: save.paints[save.selectedCar],
    driver: save.driver,
    intro: save.intro,
    quality: save.quality,
    perks: save.perks,
    playerName: save.netName.trim() || undefined,
    avatar: save.avatar,
    bindings: save.bindings,
    recordLap: setup.mode.kind === 'race' ? save.records[boardOf(setup)]?.v : undefined,
    ...extra,
  };
}

/** a match mode from the host → the engine's game mode */
function gameMode(mode: MatchMode, laps: number, duration: number): GameMode {
  if (mode === 'battle') return { kind: 'battle', duration };
  return mode === 'combat' ? { kind: 'combat', laps } : { kind: 'race', laps };
}

function storyConfig(save: SaveData, level: StoryLevel): RaceConfig {
  const boss = BOSSES[level.chapter - 1];
  return buildConfig(
    save,
    {
      mapId: level.mapId,
      theme: getMap(level.mapId).theme,
      season: level.season,
      mode: { kind: 'race', laps: level.laps },
      difficulty: level.difficulty,
      opponents: level.opponents,
      items: level.items,
    },
    {
      storyLevel: level.n,
      rival: level.duel ? { carId: boss.carId, name: bossName(level.chapter), look: boss.look } : undefined,
    },
  );
}

/** the training: an easy road without rain, two helpers and a coach; the last chapter is a short race */
function trainingConfig(save: SaveData, chapter: number): RaceConfig {
  const exam = chapter === EXAM;
  return buildConfig(
    save,
    {
      mapId: TRAINING_MAP,
      theme: getMap(TRAINING_MAP).theme,
      season: 'summer',
      mode: { kind: 'race', laps: exam ? 1 : 99 },
      difficulty: 'easy',
      opponents: exam ? 3 : 2,
      items: true,
    },
    { training: chapter, intro: false },
  );
}

/** LAN match → engine config (the roster carries every player's car, paint and driver) */
function netConfig(save: SaveData, m: MatchInfo, you: number): RaceConfig {
  const me = m.roster.find((r) => r.id === you) ?? m.roster[0];
  return {
    mapId: m.mapId,
    theme: m.theme,
    season: m.season,
    mode: gameMode(m.mode, m.laps, m.duration),
    carId: me.carId,
    paint: me.paint ?? undefined,
    driver: me.look,
    difficulty: 'medium',
    opponents: 0,
    items: m.items,
    intro: false,
    quality: save.quality,
    bindings: save.bindings,
    recordLap: m.mode === 'race' ? save.records[boardId('race', m.mapId, 'mp')]?.v : undefined,
    net: net.link ?? undefined,
  };
}

/** host results → the results screen's format */
function netResult(r: ResultsView, you: number): RaceResult {
  const rows = r.rows.map((x) => ({
    name: x.name,
    isPlayer: x.id === you,
    color: x.color,
    carName: getCar(x.carId).name,
    place: x.place,
    time: x.time,
    points: x.points,
    hits: x.hits,
    coins: x.coins,
    score: x.score ? { ...x.score, total: x.points } : undefined,
  }));
  const mine = rows.find((x) => x.isPlayer);
  return {
    mode: gameMode(r.mode, r.laps, 0),
    mapName: mapName(getMap(r.mapId)),
    rows,
    playerCoins: mine?.coins ?? 0,
    playerPlace: mine?.place ?? rows.length,
    mistakes: 0,
    // the metres this game measured for its own car
    distance: Math.round(lastRun.distance),
    finished: r.mode === 'battle' || (mine ? mine.time !== null : false),
    online: true,
    bestLap: lastRun.bestLap,
    assisted: lastRun.assisted,
  };
}

export default function App() {
  const [save, update] = useSave();
  // a player who opened an invite link or the organizer's LAN address sees multiplayer right away
  const [screen, setScreen] = useState<Screen>(() => (readInviteLink() || isGuestPage() ? 'mp' : 'menu'));
  // the intro film when the game opens on its main menu (not when it comes back into a LAN room)
  const [intro, setIntro] = useState<'on' | 'leaving' | 'off'>(() => (screen === 'menu' && !savedSession() && introWanted(save) ? 'on' : 'off'));
  const [config, setConfig] = useState<RaceConfig | null>(null);
  const [result, setResult] = useState<RaceResult | null>(null);
  const [passed, setPassed] = useState<boolean | null>(null);
  const [gain, setGain] = useState<ProgressGain | null>(null);
  /** what the rating asked to drive */
  const [wish, setWish] = useState<RaceWish | null>(null);
  /** where the profile's back button goes */
  const [profileBack, setProfileBack] = useState<Screen>('menu');
  const [raceKey, setRaceKey] = useState(0);
  const netView = useNet();
  const online = !!config?.net;

  useEffect(() => {
    audio.setMuted(save.muted);
  }, [save.muted]);

  // the player's own photo goes to the LAN rooms they join (and again when it changes)
  useEffect(() => {
    net.setPhoto(isOwnPhoto(save.photo) ? ownPhoto() : null);
  }, [save.photo]);

  // new results, or a new name, go to the rating
  useEffect(() => {
    rating.sync(save);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save.records, save.netName, save.avatar, save.photo, save.nameStyle, save.cardStyle, save.glow]);

  // a LAN page asked this site for the player's garage (…#rmr-export=<its address>): send the cars
  // bought here back to that page. Only private network addresses are accepted.
  useEffect(() => {
    const m = /(?:^#|&)rmr-export=([^&]+)/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    let target: string | null = null;
    try {
      target = lanUrl(decodeURIComponent(m[1]));
    } catch {
      target = null;
    }
    if (target) location.replace(`${target}#rmr-import=${exportGarage(save)}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // reloaded the page in the middle of a LAN session: rejoin the room automatically
  useEffect(() => {
    if (savedSession() && net.resumeSaved()) setScreen('lobby');
  }, []);

  // desktop: rmrrace://lan (from the website / a shortcut) opens LAN multiplayer directly
  const screenRef = useRef(screen);
  screenRef.current = screen;
  useEffect(() => {
    const api = desktopApi();
    if (!api) return;
    const go = (route: LaunchRoute | null) => {
      if (!route || route.screen !== 'lan') return;
      // never yank a player out of a running race or a lobby
      if (screenRef.current === 'race' || screenRef.current === 'lobby') return;
      setJoinHost(route.host ?? null);
      setIntro('off');
      setScreen('mp');
    };
    void api.takeLaunchRoute().then(go);
    return api.onRoute(go);
  }, []);

  // everything the garage and the next race need is made ready while the player is in the menus: after the
  // page has appeared, again when a race is over (it pauses the work), and when a car was chosen or painted
  const idleScreen = screen !== 'race';
  useEffect(() => {
    if (!idleScreen) return;
    const timer = window.setTimeout(() => preloadGame(saveRef.current), 700);
    return () => clearTimeout(timer);
  }, [idleScreen, save.selectedCar, save.paints, save.quality]);

  /** a chapter of the training is done: coins for the first time (then it says so) */
  const trained = (chapter: number) => {
    const first = !saveRef.current.trained.includes(chapter);
    if (first) update((s) => (s.trained.includes(chapter) ? s : { ...s, trained: [...s.trained, chapter].sort(), coins: s.coins + CHAPTER_COINS }));
    return first;
  };

  const startRace = (cfg: RaceConfig) => {
    makeRoomForRace();
    audio.init();
    // phones: the race runs without the browser's bars (only works from a tap; an online start just keeps the current view)
    if (fullscreenUseful() && fullscreenSupported()) void enterFullscreen();
    setConfig(cfg);
    setRaceKey((k) => k + 1);
    setScreen('race');
  };

  const finishRace = (r: RaceResult) => {
    setResult(r);
    const level = r.storyLevel ? STORY[r.storyLevel - 1] : null;
    const ok = level ? r.playerPlace <= level.needPlace : null;
    setPassed(ok);
    // the profile: experience from what was done in the race, statistics and the match history
    const mine = r.rows.find((x) => x.isPlayer);
    const score = mine?.points ?? 0;
    const xp = xpForRace({ mode: r.mode.kind, points: score, place: r.playerPlace, total: r.rows.length, finished: r.finished ?? true });
    const before = levelOf(saveRef.current.xp);
    const after = levelOf(saveRef.current.xp + xp);
    const runs = config ? runsOf(config, r, !!ok) : [];
    const better = improvements(saveRef.current.records, runs).map((x) => x.run);
    setGain({
      xp,
      levelUp: after > before ? after : null,
      runs: runs.map((run) => ({ run, old: saveRef.current.records[run.b] ?? null, better: better.includes(run) })),
      ...(config?.training === EXAM && r.finished && { exam: trained(EXAM) ? CHAPTER_COINS : 0 }),
    });
    rating.forgetPlaces();
    update((s) => {
      const next = {
        ...s,
        coins: s.coins + r.playerCoins,
        races: s.races + 1,
        wins: s.wins + (r.playerPlace === 1 ? 1 : 0),
        xp: s.xp + xp,
        distance: s.distance + Math.max(0, Math.round(r.distance ?? 0)),
        hits: s.hits + Math.max(0, mine?.hits ?? 0),
        records: withRuns(s.records, runs),
        history: [
          {
            at: Date.now(),
            mode: r.mode.kind,
            map: r.mapName,
            place: r.playerPlace,
            total: r.rows.length,
            score,
            hits: mine?.hits ?? 0,
            xp,
            online: !!r.online,
          },
          ...s.history,
        ].slice(0, HISTORY_MAX),
      };
      if (level && ok) {
        // the completion bonus is paid the first time a level is beaten
        if (level.n > s.storyDone) next.coins += level.reward;
        next.storyDone = Math.max(s.storyDone, level.n);
        next.storyBest = { ...s.storyBest, [level.n]: Math.min(s.storyBest[level.n] ?? 99, r.playerPlace) };
      }
      return next;
    });
    setScreen('results');
  };

  // ---------------------------------------------------------------- LAN session drives the screens
  const saveRef = useRef(save);
  saveRef.current = save;
  const seenRace = useRef(0);
  useEffect(() => {
    if (netView.phase === 'race' && netView.match && net.link && netView.raceKey !== seenRace.current) {
      seenRace.current = netView.raceKey;
      startRace(netConfig(saveRef.current, netView.match, netView.you));
    }
  }, [netView.phase, netView.raceKey, netView.match, netView.you]);

  const seenResults = useRef<ResultsView | null>(null);
  useEffect(() => {
    if (netView.phase === 'results' && netView.results && netView.results !== seenResults.current) {
      seenResults.current = netView.results;
      finishRace(netResult(netView.results, netView.you));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [netView.phase, netView.results]);

  useEffect(() => {
    // the session ended (kicked, room closed, host lost) while racing / on results: show it in the lobby screen
    if (netView.phase === 'ended' && (screen === 'race' || screen === 'results')) setScreen('lobby');
    // a match that failed to start: back to the lobby
    if (netView.phase === 'lobby' && screen === 'race' && online) setScreen('lobby');
  }, [netView.phase, screen, online]);

  const openProfile = (from: Screen) => {
    setProfileBack(from);
    setScreen('profile');
  };

  const leaveOnline = () => {
    net.leave();
    setConfig(null);
    setScreen('mp');
  };

  return (
    <div className="h-full w-full overflow-hidden">
      {/* the film behind the menu lives as long as the visit; a race gets the whole computer for itself */}
      {screen !== 'race' && intro !== 'on' && <MenuFilm on={screen === 'menu'} />}
      {screen === 'menu' && intro !== 'on' && (
        <MainMenu
          save={save}
          update={update}
          onPlay={() => {
            setWish(null);
            setScreen('setup');
          }}
          onStory={() => setScreen('story')}
          onGarage={() => setScreen('garage')}
          onMultiplayer={() => setScreen('mp')}
          onProfile={() => openProfile('menu')}
          onInfo={() => setScreen('info')}
          onRating={() => setScreen('rating')}
          onTraining={() => setScreen('training')}
          onToggleSound={() => update((s) => ({ ...s, muted: !s.muted }))}
        />
      )}
      {screen === 'garage' && <Garage save={save} update={update} onBack={() => setScreen('menu')} />}
      {screen === 'story' && <Story save={save} onBack={() => setScreen('menu')} onPlay={(lv) => startRace(storyConfig(save, lv))} />}
      {screen === 'setup' && (
        <Setup
          save={save}
          wish={wish}
          onBack={() => setScreen(wish ? 'rating' : 'menu')}
          onGarage={() => setScreen('garage')}
          onProfile={() => openProfile('setup')}
          onDifficulty={(d) => update((s) => ({ ...s, difficulty: d }))}
          onStart={(setup) => startRace(buildConfig(save, setup))}
        />
      )}
      {screen === 'info' && <Info save={save} onBack={() => setScreen('menu')} />}
      {screen === 'training' && <Training save={save} onBack={() => setScreen('menu')} onStart={(n) => startRace(trainingConfig(save, n))} />}
      {screen === 'rating' && (
        <Rating
          save={save}
          update={update}
          onBack={() => setScreen('menu')}
          onStory={() => setScreen('story')}
          onRace={(w) => {
            // against other players: their rooms
            if (w.level === 'mp') return setScreen('mp');
            if (w.level !== 'any') update((s) => ({ ...s, difficulty: w.level as SaveData['difficulty'] }));
            setWish(w);
            setScreen('setup');
          }}
        />
      )}
      {screen === 'profile' && <Profile save={save} update={update} onBack={() => setScreen(profileBack)} />}
      {screen === 'mp' && <MultiplayerMenu save={save} update={update} onBack={() => setScreen('menu')} onLobby={() => setScreen('lobby')} onProfile={() => openProfile('mp')} />}
      {screen === 'lobby' && <Lobby save={save} update={update} onExit={() => setScreen('mp')} onProfile={() => openProfile('lobby')} />}
      {screen === 'race' && config && (
        <RaceScreen
          key={raceKey}
          config={config}
          muted={save.muted}
          onToggleSound={() => update((s) => ({ ...s, muted: !s.muted }))}
          mirrors={save.mirrors}
          onToggleMirrors={() => update((s) => ({ ...s, mirrors: !s.mirrors }))}
          onFinish={finishRace}
          onExit={online ? leaveOnline : () => setScreen(config.storyLevel ? 'story' : config.training !== undefined ? 'training' : 'menu')}
          onRestart={() => {
            // (the coach does not say it all again)
            if (config.training !== undefined) setConfig({ ...config, briefed: true });
            setRaceKey((k) => k + 1);
          }}
          onTrained={trained}
          onExam={() => startRace(trainingConfig(saveRef.current, EXAM))}
          touchControls={save.touchControls}
          onTouchControls={(m) => update((s) => ({ ...s, touchControls: m }))}
        />
      )}
      {screen === 'results' && result && config && (
        <Results
          result={result}
          config={config}
          gain={gain}
          totalCoins={save.coins}
          passed={passed}
          online={online}
          onAgain={
            online
              ? () => {
                  net.backToLobby();
                  setScreen('lobby');
                }
              : () => startRace({ ...config, intro: false, briefed: config.training !== undefined })
          }
          onNext={nextLevelFor(result, passed, save)}
          onStory={config.storyLevel ? () => setScreen('story') : null}
          onMenu={online ? leaveOnline : () => setScreen('menu')}
          onGarage={() => setScreen('garage')}
        />
      )}
      {intro !== 'off' && (
        <Intro
          muted={save.muted}
          onLeave={() => {
            introDone();
            setIntro('leaving');
          }}
          onDone={() => setIntro('off')}
        />
      )}
    </div>
  );

  function nextLevelFor(r: RaceResult, ok: boolean | null, s: SaveData) {
    const next = r.storyLevel && ok && r.storyLevel < 100 ? STORY[r.storyLevel] : null;
    return next ? () => startRace(storyConfig(s, next)) : null;
  }
}
