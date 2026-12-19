/**
 * The training: a coach rides along. He stops the time, the camera goes to the thing he talks about and the
 * player reads as long as they like. Then the exercise begins at the best place of the road for it; one that
 * went wrong starts again by itself. Two helpers play the rivals. What is taught in which order stands in
 * data/training.ts, what the player sees of it in components/Coach.tsx.
 */
import type * as THREE from 'three';
import { Vector3 } from 'three';
import { CHAPTERS, EXAM, TOUR, type CoachHud, type LessonId } from '../data/training';
import { CoachMarks } from './coachMarks';
import { COMBAT_RULES as R, type AbilityId } from './combat/config';
import type { CombatEvent, CombatWorld } from './combat/world';
import type { Controls, Racer } from './engine';
import { clamp, damp, wrapAngle } from './rng';
import type { Track } from './track';

/** what the race lets the coach do */
export interface CoachStage {
  track: Track;
  world: CombatWorld;
  scene: THREE.Scene;
  me: Racer;
  helpers: Racer[];
  /** a car stands on the road there, already rolling */
  place(r: Racer, d: number, lat: number, speed: number): void;
  /** all cars are in their places: what was driven into stands again, the fight knows where they are */
  ready(): void;
  /** the view from behind the player's car, at once */
  behind(): void;
  /** the selected slot and the direction of the player */
  aim(): { slot: number; dir: 1 | -1 };
  setAim(slot: number, dir: 1 | -1): void;
  /** the time stands still from now on (the engines fall silent) */
  onStop(): void;
  /** the screen shows the state of the coach right away */
  show(): void;
  /** a lesson worked */
  praise(): void;
  /** the next chapter is the last one: it is a race of its own */
  exam(): void;
}

/** something the player did on the road (what happens in the fight comes as a CombatEvent) */
export type RoadEvent = 'pad' | 'barrier' | 'fall';

interface Shot {
  pos: Vector3;
  look: Vector3;
}

interface Lesson {
  /** everything takes its place (the picture is black; `here`: goes on where the last lesson ended) */
  set?(): void;
  here?: boolean;
  /** what is shown while the coach talks (nothing: the view stays behind the car) */
  shot?(): Shot;
  /** the time runs on while the coach talks (a parked car that smokes) */
  alive?: boolean;
  /** his card stands at the top (it talks about something at the bottom of the screen) */
  top?: boolean;
  pages?: number;
  /** where the stretch for this exercise ends (distance along the road): from there it starts again */
  end?: number;
  /** one moment of the exercise: how much of it is done (1 = all of it), null when it went wrong. Without it the lesson is only read */
  run?(dt: number): number | null;
  road?(e: RoadEvent): void;
  fight?(e: CombatEvent): void;
  /** what a helper does (without it they are taken off the road) */
  drive?(r: Racer, i: number): Controls;
}

/** seconds: the black moment, the flight of the camera, the praise; and how long a card cannot be closed by accident */
const DARK = 0.22;
const GLIDE = 0.9;
const PRAISE = 1.4;
const HOLD = 0.35;

const GOOD_DRIFT = R.SHUNT.DODGE_DRIFT;

export class Coach {
  private chapter = 0;
  private n = 0;
  private state: CoachHud['state'] = 'read';
  private page = 0;
  private share = 0;
  private count: [number, number] | null = null;
  private failed = false;
  /** what happens when the picture is black, and the time until then */
  private dark = 0;
  private after: (() => void) | null = null;
  /** seconds in this state (real ones) */
  private age = 0;
  /** how fast the time runs: 0 stands still, 1 as usual */
  private flow = 0;
  private slow = 1;
  private stopped = false;
  /** the camera: 0 behind the car, 1 at the shot of the lesson */
  private near = 0;
  private shot: Shot | null = null;
  private clock = 0;
  private readonly marks: CoachMarks;
  private readonly lessons: Record<LessonId, Lesson>;
  /** what a lesson has counted so far */
  private sum = 0;
  private t = 0;
  private hit = false;
  private bad = false;
  private from = 0;
  /** when the slots were last seen full */
  private used = 0;
  private gates: { d: number; lat: number; state: 0 | 1 | -1 }[] = [];
  private tmp = new Vector3();

  /** false: the coach has said everything (the race of the last chapter) */
  active = true;

  constructor(
    private readonly s: CoachStage,
    chapter: number,
    private readonly onChapter: (chapter: number) => void,
  ) {
    this.marks = new CoachMarks(s.scene, s.track);
    this.lessons = this.plan();
    this.start(chapter);
  }

  // ------------------------------------------------------------------------------------------ for the screen

  get hud(): CoachHud | null {
    if (!this.active) return null;
    const list = CHAPTERS[this.chapter].lessons;
    return { lesson: list[this.n], chapter: this.chapter, n: this.n, of: list.length, state: this.state, task: !!this.lesson.run, page: this.page, share: this.share, count: this.count, failed: this.failed, dark: this.after !== null };
  }

  /** the time stands still: keys and buttons turn the page instead of firing */
  get talking() {
    return this.active && (this.state === 'read' || this.state === 'over');
  }

  /** abilities are on the screen (not while driving is taught) */
  get abilities() {
    return this.chapter >= 2;
  }

  start(chapter: number) {
    this.chapter = clamp(chapter, 0, CHAPTERS.length - 1);
    this.go(0);
  }

  /** the button of the card */
  next() {
    if (!this.active || this.after || this.age < (this.state === 'over' ? HOLD * 2 : HOLD)) return;
    if (this.state === 'over') {
      if (this.chapter + 1 === EXAM) this.s.exam();
      else this.start(this.chapter + 1);
      return;
    }
    if (this.state !== 'read') return;
    const l = this.lesson;
    if (this.page + 1 < (l.pages ?? 1)) {
      this.page++;
      this.enter('read');
    } else if (l.run) this.enter('try');
    else this.go(this.n + 1);
  }

  /** once more from where the exercise begins */
  again() {
    if (this.active && this.state === 'try' && !this.after) this.redo(false);
  }

  skip() {
    if (this.active && !this.after && this.state !== 'over') this.go(this.n + 1);
  }

  // ------------------------------------------------------------------------------------------ for the race

  /** real seconds → seconds of the race */
  time(real: number): number {
    if (!this.active) return real;
    this.clock += real;
    this.age += real;
    if (this.after) {
      this.dark -= real;
      if (this.dark <= 0) {
        const then = this.after;
        this.after = null;
        then();
        this.s.show();
      }
    }
    const moving = this.state === 'done' || (this.state === 'try' && this.near < 0.35) || (this.state === 'read' && !!this.lesson.alive);
    const want = moving ? this.slow : 0;
    this.flow += (want - this.flow) * damp(want > this.flow ? 5 : 9, real);
    if (Math.abs(want - this.flow) < 0.015) this.flow = want;
    if (this.flow === 0 && !this.stopped) this.s.onStop();
    this.stopped = this.flow === 0;
    if (this.state === 'done' && this.age > PRAISE && !this.after) this.go(this.n + 1);
    return real * this.flow;
  }

  /** after every step of the race */
  step(dt: number) {
    if (!this.active || this.state !== 'try' || this.after || dt <= 0) return;
    this.t += dt;
    const { run, end } = this.lesson;
    const gone = end === undefined ? -1 : this.past(end);
    const r = gone > 0 && gone < 300 ? null : run?.(dt);
    if (r === null) {
      this.redo(true);
      return;
    }
    this.share = clamp(r ?? 0, 0, 1);
    if (this.share >= 1) {
      this.marks.clear();
      this.slow = 1;
      this.s.praise();
      this.enter('done');
    }
  }

  road(e: RoadEvent) {
    if (this.active && this.state === 'try') this.lesson.road?.(e);
  }

  fight(e: CombatEvent) {
    if (this.active && this.state === 'try') this.lesson.fight?.(e);
  }

  /** what a helper's driver does */
  drive(r: Racer): Controls | null {
    if (!this.active || this.chapter === EXAM) return null;
    return this.lesson.drive?.(r, this.s.helpers.indexOf(r)) ?? { throttle: 0, brake: 0, steer: 0, drift: false };
  }

  /** every picture: the marks on the road move, the camera flies to the shot of the lesson and back */
  view(cam: THREE.PerspectiveCamera, look: Vector3, real: number) {
    if (!this.active) return;
    this.marks.update(this.clock);
    const want = this.state === 'read' && this.shot ? 1 : 0;
    this.near = clamp(this.near + Math.sign(want - this.near) * (real / GLIDE), 0, 1);
    if (!this.shot || this.near <= 0) return;
    const e = this.near * this.near * (3 - 2 * this.near);
    // the still picture lives: the camera sways a little round what it shows
    const a = Math.sin(this.clock * 0.35) * 0.07;
    const { pos, look: at } = this.shot;
    const dx = pos.x - at.x;
    const dz = pos.z - at.z;
    this.tmp.set(at.x + dx * Math.cos(a) - dz * Math.sin(a), pos.y + Math.sin(this.clock * 0.5) * 0.15, at.z + dx * Math.sin(a) + dz * Math.cos(a));
    cam.position.lerp(this.tmp, e);
    cam.lookAt(this.tmp.copy(look).lerp(at, e));
    // the card covers the lower (or the upper) part: what is shown moves to the middle of the rest
    cam.rotateX((this.lesson.top ? 1 : -1) * e * Math.atan(0.34 * Math.tan((cam.fov * Math.PI) / 360)));
  }

  // ------------------------------------------------------------------------------------------ from lesson to lesson

  private get lesson(): Lesson {
    return this.lessons[CHAPTERS[this.chapter].lessons[this.n]];
  }

  private enter(state: CoachHud['state']) {
    this.state = state;
    this.age = 0;
    this.s.show();
  }

  /** the picture turns black, something happens, and it comes back */
  private cut(then: () => void) {
    this.after = then;
    this.dark = DARK;
    this.s.show();
  }

  private go(n: number) {
    const list = CHAPTERS[this.chapter].lessons;
    if (n >= list.length) {
      this.marks.clear();
      if (this.chapter === EXAM) {
        this.active = false;
        this.s.show();
        return;
      }
      this.shot = null;
      this.enter('over');
      this.onChapter(this.chapter);
      return;
    }
    const begin = () => {
      this.n = n;
      this.page = 0;
      this.failed = false;
      this.prepare();
      this.shot = this.lesson.shot?.() ?? null;
      this.enter('read');
    };
    if (this.lessons[list[n]].here) begin();
    else
      this.cut(() => {
        begin();
        // the picture comes back moving and freezes, then the camera flies to what the coach talks about
        this.flow = 1;
        this.near = 0;
      });
  }

  private redo(failed: boolean) {
    this.cut(() => {
      this.failed = failed;
      this.prepare();
      this.near = 0;
      this.flow = 0;
      this.enter('try');
    });
  }

  private prepare() {
    this.marks.clear();
    this.share = this.sum = this.t = this.used = 0;
    this.count = null;
    this.hit = this.bad = false;
    this.slow = 1;
    this.lesson.set?.();
  }

  // ------------------------------------------------------------------------------------------ tools of the lessons

  /** everybody at the beginning of an exercise: the player at `d`, the helpers where `rivals` says (ahead of the player, lane) */
  private line(d: number, speed: number, lat = 0, rivals: [number, number][] = []) {
    const { me, helpers, world } = this.s;
    this.s.place(me, d, lat, speed);
    helpers.forEach((h, i) => {
      const at = rivals[i];
      h.out = !at;
      if (at) this.s.place(h, d + at[0], at[1], speed);
      else this.s.place(h, d + 400 + i * 20, 0, 0);
      h.model.root.visible = !!at;
      h.rubber = 1.35;
    });
    this.s.ready();
    world.shots.length = world.mines.length = world.fields.length = 0;
    for (const p of world.players.values()) {
      p.hp = R.HEALTH.MAX;
      p.shield = p.shieldT = p.disabledT = p.invulnT = p.shockT = 0;
      p.slots.fill(null);
    }
    for (const k of world.pickups) {
      k.active = false;
      k.respawnAt = Infinity;
    }
    this.s.setAim(0, 1);
    this.s.behind();
  }

  private get mine() {
    return this.s.world.players.get(this.s.me.cid)!;
  }

  private give(a: AbilityId) {
    this.s.world.give(this.mine, a);
  }

  /** a used ability comes back, so that nobody runs out of tries; `busy`: it is still on its way (but nobody waits long for a lost one) */
  private refill(a: AbilityId, busy = false) {
    if (this.mine.slots.some((x) => x !== null)) this.used = this.t;
    else if (!busy || this.t - this.used > 2.5) {
      this.give(a);
      this.s.setAim(0, this.s.aim().dir);
    }
  }

  /** metres from a place of the road to the player (negative: not there yet) */
  private past(d: number) {
    const L = this.s.track.length;
    let x = (this.s.me.lastD - d) % L;
    if (x > L / 2) x -= L;
    if (x < -L / 2) x += L;
    return x;
  }

  /** a helper keeps its lane and its distance to the player (metres ahead) */
  private keep(r: Racer, ahead: number, lat: number, least = 0): Controls {
    const { track: tr, me } = this.s;
    let gap = (r.lastD - me.lastD) % tr.length;
    if (gap > tr.length / 2) gap -= tr.length;
    if (gap < -tr.length / 2) gap += tr.length;
    const want = Math.max(least, Math.abs(me.speed) + (ahead - gap) * 0.9);
    const p = tr.pointAt(r.lastD + 9 + Math.abs(r.speed) * 0.55, clamp(lat, -tr.halfWidth + 3, tr.halfWidth - 3));
    const off = wrapAngle(Math.atan2(p.x - r.x, p.z - r.z) - r.heading);
    return { throttle: r.speed < want ? 1 : 0, brake: r.speed > want + 2 ? 1 : 0, steer: clamp(-off * 2.6, -1, 1), drift: false };
  }

  /** a view of a place of the road: the camera stands `back` metres before it, `side` metres to the side and `up` above it */
  private see(d: number, lat: number, back: number, side: number, up: number, high = 1.2): Shot {
    const tr = this.s.track;
    const at = tr.pointAt(d, lat);
    const from = tr.pointAt(d - back, lat + side);
    return { pos: new Vector3(from.x, tr.baseAt(d - back) + up, from.z), look: new Vector3(at.x, tr.baseAt(d) + high, at.z) };
  }

  /** a view of a car: `front` metres before its nose (negative: behind it), `side` to its left, `up` above the road */
  private seeCar(r: Racer, front: number, side: number, up: number, high = 1, on = 0): Shot {
    const fx = Math.sin(r.heading);
    const fz = Math.cos(r.heading);
    return { pos: new Vector3(r.x + fx * front + fz * side, r.y + up, r.z + fz * front - fx * side), look: new Vector3(r.x + fx * on, r.y + high, r.z + fz * on) };
  }

  // ------------------------------------------------------------------------------------------ the lessons

  private plan(): Record<LessonId, Lesson> {
    const { track: tr, me, helpers, world } = this.s;
    const L = tr.length;
    /** the long straight before the line, and the stretch behind it: nothing stands in the way there up to `end` */
    const open = L - 250;
    const free = L - 200;
    const end = 850;
    const pad = tr.boosts.find((b) => b.d > 300) ?? tr.boosts[0];
    const wall = tr.barriers.find((b) => b.d > 300) ?? tr.barriers[0];
    const cut = tr.shortcuts[0];
    const gap = tr.gap!;
    // (the last row lies on the long straight)
    const row = tr.itemRows[tr.itemRows.length - 1];
    const bend = 400;
    const zone = { d: L - 70, len: 26 };
    const gateAt = [-155, -110, -65, -20, 25];
    const gateLat = [-7, 7, -7, 7, -7];

    const mineNow = (e: CombatEvent) => e.src === me.cid;
    const atMe = (e: CombatEvent) => e.dst === me.cid;
    const ahead = (m: number, least = 16) => (r: Racer, i: number) => this.keep(r, i ? m + 30 : m, i ? -5 : 0, least);
    const behind = (m: number) => (r: Racer) => this.keep(r, -m, me.lat);
    /** one helper drives 35 m behind the player and sends a rocket after them every few seconds */
    const attacked = (until: (e: CombatEvent) => boolean): Lesson => ({
      end,
      set: () => {
        this.line(free, 26, 0, [[-35, 0]]);
        this.marks.over(helpers[0]);
      },
      shot: () => this.seeCar(me, 9, 5, 3.6, 1, -14),
      drive: behind(35),
      run: (dt) => {
        this.sum -= dt;
        const shot = world.shots.find((x) => x.kind === 'shunt' && x.target === me.cid);
        const h = world.players.get(helpers[0].cid)!;
        if (!shot && this.t > 2.6 && this.sum <= 0 && !this.hit) {
          world.use(h.id, world.give(h, 'shunt'), 1);
          this.sum = 3;
        }
        // the last metres in slow motion: time to see what happens
        const dist = shot ? Math.hypot(shot.x - me.x, shot.z - me.z) : Infinity;
        this.slow = dist < 55 && !this.hit ? 0.3 : 1;
        return this.bad ? null : this.hit ? 1 : 0;
      },
      fight: (e) => {
        if (until(e)) this.hit = true;
        else if (e.type === 'hit' && atMe(e)) this.bad = true;
      },
    });

    return {
      // ---------------------------------------------------------------- driving
      gas: {
        set: () => this.line(open, 0),
        shot: () => this.seeCar(me, 9, 5.5, 2.6),
        run: () => (me.speed * 3.6) / 100,
      },
      steer: {
        set: () => {
          this.line(open, 18);
          this.gates = gateAt.map((d, i) => ({ d: tr.wrapD(L + d), lat: gateLat[i], state: 0 }));
          this.marks.gates(this.gates);
          this.count = [0, 4];
        },
        shot: () => this.see(tr.wrapD(L + gateAt[1]), 0, 62, 3, 12, 0),
        run: () => {
          for (const g of this.gates) {
            const p = this.past(g.d);
            if (g.state || p < 0 || p > 30) continue;
            g.state = Math.abs(me.lat - g.lat) < 4 ? 1 : -1;
            this.marks.gates(this.gates);
            if (g.state > 0) this.s.praise();
          }
          const ok = this.gates.filter((g) => g.state > 0).length;
          this.count = [Math.min(4, ok), 4];
          if (this.gates.filter((g) => g.state < 0).length > 1) return null;
          return ok / 4;
        },
      },
      brake: {
        set: () => {
          this.line(zone.d - 150, 27);
          this.marks.zone(zone.d, zone.len);
        },
        shot: () => this.see(zone.d, 0, 40, 11, 9, 0),
        run: () => {
          const p = this.past(zone.d);
          if (p > zone.len / 2 + 2) return null;
          const inside = p > -zone.len / 2 - 1;
          if (inside && Math.abs(me.speed) < 1.2) return 1;
          return inside ? clamp(1 - me.speed / 27, 0.1, 0.95) : 0;
        },
      },
      back: {
        here: true,
        set: () => {
          this.from = me.progress;
        },
        shot: () => this.seeCar(me, -9, 6, 3),
        run: () => {
          // rolled on first: the way back is measured from there
          this.from = Math.max(this.from, me.progress);
          return (this.from - me.progress) / 8;
        },
      },
      drift: {
        end,
        set: () => this.line(bend - 70, 30),
        shot: () => this.see(bend + 30, 0, 60, 9, 13, 0),
        run: (dt) => {
          if (me.driftAmt >= GOOD_DRIFT) this.sum += dt;
          return this.sum / 1.5;
        },
      },
      hud: {
        pages: TOUR.length,
        set: () => {
          this.line(bend, 30, 2, [[26, -4], [-22, 5]]);
          this.s.behind();
        },
      },

      // ---------------------------------------------------------------- the road
      pad: {
        set: () => {
          this.line(pad.d - 95, 24, 3);
          this.marks.arrow(pad.d + pad.len / 2, pad.lat);
        },
        shot: () => this.see(pad.d + pad.len / 2, pad.lat, 19, 4, 3.4, 0.3),
        run: () => (this.hit ? 1 : this.past(pad.d + pad.len) > 12 ? null : 0),
        road: (e) => {
          if (e === 'pad') this.hit = true;
        },
      },
      wall: {
        set: () => {
          this.line(wall.d - 120, 26, wall.lat);
          for (const b of tr.barriers) if (Math.abs(b.d - wall.d) < 4) this.marks.arrow(b.d, b.lat, 4.2, '#ff5a5f');
        },
        shot: () => this.see(wall.d, 0, 34, -5, 7.5, 0.5),
        run: () => (this.bad ? null : clamp(1 + this.past(wall.d + 16) / 120, 0, 1)),
        road: (e) => {
          if (e === 'barrier') this.bad = true;
        },
      },
      cut: {
        set: () => {
          this.line(cut.dOut - 60, 24, cut.side * 4);
          this.marks.arrowAt(cut.gate.x, cut.gate.y, cut.gate.z, 4.6, '#4ade80');
        },
        shot: () => {
          const g = cut.gate;
          return { pos: new Vector3(g.x - g.tx * 24, g.y + 7, g.z - g.tz * 24), look: new Vector3(g.x + g.tx * 10, g.y + 1, g.z + g.tz * 10) };
        },
        run: () => {
          if (me.sc >= 0) this.sum = Math.max(this.sum, me.scS / cut.length);
          else if (this.sum > 0.7) return 1;
          else if (this.past(cut.dOut + cut.sOut) > 60) return null;
          return Math.min(0.98, this.sum);
        },
      },
      jump: {
        set: () => {
          this.line(gap.rampStart - 130, 30);
          this.marks.arrow(gap.rampStart - 4, 0, 5);
        },
        shot: () => this.see(gap.gapStart, 0, 42, 12, 8, 2),
        run: () => {
          const p = this.past(gap.gapEnd);
          if (this.bad) return null;
          return p > 4 && !me.airborne ? 1 : clamp((this.past(gap.rampStart) + 130) / 190, 0, 0.95);
        },
        road: (e) => {
          if (e === 'fall') this.bad = true;
        },
      },

      // ---------------------------------------------------------------- abilities
      blocks: {
        set: () => {
          this.line(row - 115, 24);
          for (const k of world.pickups) if (k.d >= 0 && Math.abs(k.d - row) < 1) k.active = true;
        },
        shot: () => this.see(row, 0, 21, 5, 4.2, 1.6),
        run: () => (this.hit ? 1 : this.past(row) > 14 ? null : 0),
        fight: (e) => {
          if (e.type === 'pickup' && mineNow(e)) this.hit = true;
        },
      },
      slots: {
        end,
        set: () => {
          this.line(free, 24);
          this.give('nitro');
          this.give('bolt');
          this.give('shield');
        },
        run: () => (this.s.aim().slot === 2 ? 1 : 0),
      },
      nitro: {
        end,
        top: true,
        set: () => {
          this.line(free, 24);
          this.give('nitro');
          this.count = [0, 2];
        },
        shot: () => this.seeCar(me, -9, 5, 2.4),
        run: () => {
          this.refill('nitro');
          const n = (this.sum & 1) + (this.sum >> 1);
          this.count = [n, 2];
          // (the second one still burns for a moment)
          if (n < 2) this.from = this.t;
          return n === 2 && this.t - this.from > 0.6 ? 1 : n * 0.5 - 0.01;
        },
        fight: (e) => {
          if (!mineNow(e)) return;
          if (e.type === 'nitro') this.sum |= (e.dir ?? 1) < 0 ? 2 : 1;
        },
      },
      bolt: {
        end,
        set: () => {
          this.line(free, 24, 4, [[30, 0]]);
          this.give('bolt');
          this.marks.over(helpers[0]);
        },
        shot: () => this.seeCar(me, -10, 4, 5, 1, 18),
        drive: ahead(30),
        run: () => {
          this.refill('bolt');
          return this.hit ? 1 : 0;
        },
        fight: (e) => {
          if (e.type === 'hit' && mineNow(e) && e.ability === 'bolt') this.hit = true;
        },
      },
      shunt: {
        end,
        set: () => {
          this.line(free, 24, 0, [[75, 3]]);
          this.give('shunt');
          this.marks.over(helpers[0]);
        },
        shot: () => this.seeCar(helpers[0], -11, 5, 4),
        drive: ahead(75),
        run: () => {
          this.refill('shunt', world.shots.length > 0);
          return this.hit ? 1 : 0;
        },
        fight: (e) => {
          if (e.type === 'hit' && mineNow(e) && e.ability === 'shunt') this.hit = true;
        },
      },
      mine: {
        end,
        set: () => {
          this.line(free, 26, 0, [[-24, 0]]);
          this.give('mine');
          this.marks.over(helpers[0]);
          this.s.setAim(0, -1);
        },
        shot: () => this.seeCar(me, 8, 5, 3.6, 1, -10),
        drive: behind(24),
        run: () => {
          this.refill('mine', world.mines.length > 0);
          return this.hit ? 1 : 0;
        },
        fight: (e) => {
          if (e.type === 'mineHit' && mineNow(e) && !atMe(e)) this.hit = true;
        },
      },
      barge: {
        end,
        set: () => {
          this.line(free, 24, 0, [[1, 6], [1, -6]]);
          this.give('barge');
        },
        shot: () => this.seeCar(me, -14, 3, 9, 0.5, 4),
        drive: (r, i) => this.keep(r, 1, me.lat + (i ? -6 : 6)),
        run: () => {
          this.refill('barge');
          return this.hit ? 1 : 0;
        },
        fight: (e) => {
          if (e.type === 'hit' && mineNow(e) && e.ability === 'barge') this.hit = true;
        },
      },
      shock: {
        end,
        set: () => {
          this.line(free, 24, 0, [[32, 0]]);
          this.give('shock');
          this.marks.over(helpers[0]);
        },
        shot: () => this.seeCar(helpers[0], -12, 4, 6, 1, 14),
        drive: ahead(32, 20),
        run: () => {
          this.refill('shock', world.fields.length > 0);
          return this.hit ? 1 : 0;
        },
        fight: (e) => {
          if (e.type === 'shockHit' && mineNow(e) && !atMe(e)) this.hit = true;
        },
      },
      shield: (() => {
        const l = attacked((e) => e.type === 'block' && mineNow(e) && typeof e.shield === 'number');
        return {
          ...l,
          set: () => {
            l.set!();
            this.give('shield');
          },
          run: (dt: number) => {
            this.refill('shield');
            return l.run!(dt);
          },
        };
      })(),
      dodge: attacked((e) => e.type === 'block' && mineNow(e) && e.ability === 'shunt' && typeof e.shield !== 'number'),
      repair: {
        end,
        alive: true,
        top: true,
        set: () => {
          this.line(free, 0);
          this.give('repair');
          this.mine.hp = 22;
        },
        shot: () => this.seeCar(me, 10.5, 6.5, 3.4, 0.1),
        run: () => (this.hit ? 1 : 0),
        fight: (e) => {
          if (e.type === 'repair' && mineNow(e)) this.hit = true;
        },
      },

      // ---------------------------------------------------------------- the last chapter: a few words on the grid
      modes: { here: true },
      points: { here: true },
      weather: { here: true },
      reward: { here: true },
      exam: { here: true },
    };
  }
}
