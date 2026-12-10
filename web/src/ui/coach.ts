// The guided first night: one thing at a time, each said plainly at the top of the screen, with the button it needs
// pulsing and a mark where it wants you. The infection clock holds (core: state.training) until the last lesson, when
// it starts for real and the night carries on as an ordinary practice night (never sent to be ranked).
import { currentTask, taskTarget, type GameState } from '../../../core/state';
import { cellOf } from '../../../core/map';
import type { GameEvent, Vec2, Zombie } from '../../../core/types';
import type { GameView } from '../render/view';
import { missionFor } from './hud';

const $ = (id: string) => document.getElementById(id)!;
const TRAINED = 'zp.trained';

/** Has this device been through the guided night (finished or skipped)? */
export function trained(): boolean { try { return localStorage.getItem(TRAINED) === '1'; } catch { return true; } }
function markTrained(): void { try { localStorage.setItem(TRAINED, '1'); } catch { /* asked again next time */ } }

interface Lesson {
  title: string;
  /** What to do, for a touch screen and for a keyboard. */
  text: (touch: boolean, s: GameState) => string;
  /** The button to pulse (its element id), if one is needed. */
  pulse?: string;
  /** Set up when the lesson starts; false: nothing to teach here (it is skipped). */
  begin?: (c: Coach, s: GameState) => boolean;
  done: (c: Coach, s: GameState, events: readonly GameEvent[]) => boolean;
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);

const LESSONS: Lesson[] = [
  {
    title: 'Walk',
    text: (t) => t ? 'Put your left thumb down anywhere on the left half of the screen and drag toward the white light. Let go to stop.'
      : 'Walk with W A S D (or the arrow keys) over to the white light.',
    begin: (c, s) => {
      // a spot a few steps off in a clear line (nothing in the way), turned as near as it can be toward the first step
      const p = s.player.pos, cur = currentTask(s), to = cur ? taskTarget(s, cur) : null;
      const open = (q: Vec2) => s.map.reach[cellOf(s.map, q)] === 1;
      const want = to ? Math.atan2(to.y - p.y, to.x - p.x) : 0;
      let best: Vec2 | null = null, bestOff = Infinity;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        for (const r of [10, 8, 6]) {
          let clear = true;
          for (let d = 1; d <= r && clear; d += 0.5) clear = open({ x: p.x + Math.cos(a) * d, y: p.y + Math.sin(a) * d });
          if (!clear) continue;
          const off = Math.abs(Math.atan2(Math.sin(a - want), Math.cos(a - want))) + (10 - r) * 0.05;
          if (off < bestOff) { bestOff = off; best = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r }; }
          break;
        }
      }
      if (!best) return false;
      c.mark = { pos: best, foe: false };
      c.stickHint(true);
      return true;
    },
    done: (c, s) => !!c.mark && dist(s.player.pos, c.mark.pos) < 2.2,
  },
  {
    title: 'Your torch',
    text: (t) => `Your torch shows you the street, but they see it from far away. ${t ? 'Tap LIGHT' : 'Press F'} to switch it off. Off, they have to come much closer to notice you.`,
    pulse: 'btn-light',
    begin: (_c, s) => s.light,
    done: (_c, s) => !s.light,
  },
  {
    title: 'Crouch',
    text: (t) => `${t ? 'Tap CROUCH' : 'Press C'} to go low: slow and quiet, and much harder to spot. Creep a few steps.`,
    pulse: 'btn-crouch',
    done: (c, s) => {
      if (!s.player.crouched) { c.from = null; return false; }
      c.from ??= { ...s.player.pos };
      return dist(c.from, s.player.pos) > 3;
    },
  },
  {
    title: 'Fight',
    text: (t) => `One of them, on its own, under the red light. ${t ? 'Tap CROUCH again' : 'Press C again'} to stand, go to it and ${t ? 'hold FIRE' : 'hold Space'}: the gun finds the one in front of you. Switch your light back on if you cannot see.`,
    pulse: 'btn-fire',
    begin: (c, s) => {
      // the nearest one standing alone (a walker if there is one), not too far to walk to
      const p = s.player.pos, live = s.zombies.filter((z) => z.action !== 'dead' && z.action !== 'dormant' && dist(z.pos, p) < 70);
      const alone = (z: Zombie) => !live.some((o) => o !== z && dist(o.pos, z.pos) < 7);
      const pickFrom = live.filter((z) => alone(z) && z.kind === 'walker');
      const pool = pickFrom.length ? pickFrom : live.filter(alone).length ? live.filter(alone) : live;
      if (!pool.length) return false;
      const z = pool.reduce((a, b) => (dist(b.pos, p) < dist(a.pos, p) ? b : a));
      c.foe = z.id;
      return true;
    },
    done: (c, s) => {
      const z = s.zombies.find((q) => q.id === c.foe);
      if (!z || z.action === 'dead') return true;
      c.mark = { pos: z.pos, foe: true };
      return false;
    },
  },
  {
    title: 'Your first step',
    text: (t, s) => {
      const m = missionFor(s);
      return `${m ? `“${m.title}.” ` : ''}Follow the yellow arrow to it. At a yellow ring, ${t ? 'tap USE' : 'press E'} and the job plays itself out; some steps are things to find, or ones to fight. Make a start.`;
    },
    begin: (c, s) => { c.firstTask = currentTask(s)?.id ?? null; return c.firstTask !== null; },
    // any headway counts: a job done, a piece picked up, a fight begun
    done: (c, s, ev) => ev.some((e) => e.type === 'task-done' || e.type === 'part-taken' || e.type === 'clear-start') || (currentTask(s)?.id ?? null) !== c.firstTask,
  },
];

export class Coach {
  /** Where the lesson wants you, drawn by the view and pointed at by the arrow. */
  mark: { pos: Vec2; foe: boolean } | null = null;
  from: Vec2 | null = null;
  foe = -1;
  firstTask: string | null = null;
  private i = -1;
  private el = $('coach');
  private pulsing: HTMLElement | null = null;
  private finishedT = -1;
  private touch = document.documentElement.classList.contains('mobile');

  constructor(readonly state: GameState, private view: GameView, private h: { toast: (t: string, ms?: number, kind?: 'info' | 'good' | 'warn' | 'danger') => void; skip: () => void }) {
    $('coach-skip').onclick = () => { this.stop(); markTrained(); this.h.skip(); };
    $('coach-ok').onclick = () => this.stop();
    document.body.classList.add('coaching');
    this.next();
  }

  /** Still teaching (the last card, the clock starting, counts until it is read or fades). */
  get active(): boolean { return this.i >= 0; }

  stickHint(on: boolean): void { document.body.classList.toggle('coach-stick', on && this.touch); }

  /** Each frame of play, with what happened in it. */
  update(s: GameState, events: readonly GameEvent[], dt: number): void {
    if (!this.active) return;
    if (s !== this.state || s.phase !== 'playing') { this.stop(); return; } // a retry or the end: that is the end of the lessons
    if (this.finishedT >= 0) { this.finishedT -= dt; if (this.finishedT < 0) this.stop(); return; }
    const l = LESSONS[this.i]!;
    if (l.done(this, s, events)) { this.h.toast('Good.', 1200, 'good'); this.next(); }
    this.view.coachMark = this.mark;
  }

  private next(): void {
    this.mark = null; this.from = null; this.stickHint(false);
    this.pulse(null);
    for (this.i++; this.i < LESSONS.length; this.i++) {
      const l = LESSONS[this.i]!;
      if (l.begin && !l.begin(this, this.state)) continue;
      this.show(`LESSON ${this.i + 1} OF ${LESSONS.length + 1}`, l.title, l.text(this.touch, this.state), false);
      this.pulse(l.pulse ?? null);
      this.view.coachMark = this.mark;
      return;
    }
    // the last word: the clock is yours now
    this.state.training = false;
    this.view.coachMark = null;
    markTrained();
    this.show(`LESSON ${LESSONS.length + 1} OF ${LESSONS.length + 1}`, 'The clock starts now',
      'Top left is your infection: at 0:00 you turn, and every bite takes time off it. When this card goes, top right shows the step to do now: do them in order, then get to the way out. Blue rings are extra jobs you can skip. Tap the little map to see the whole city.', true);
    this.finishedT = 14;
  }

  private show(step: string, title: string, text: string, last: boolean): void {
    $('coach-step').textContent = step;
    $('coach-title').textContent = title;
    $('coach-text').textContent = text;
    $('coach-skip').style.display = last ? 'none' : '';
    $('coach-ok').style.display = last ? '' : 'none';
    this.el.classList.add('on');
  }

  private pulse(id: string | null): void {
    this.pulsing?.classList.remove('coach-pulse');
    this.pulsing = id ? document.getElementById(id) : null;
    this.pulsing?.classList.add('coach-pulse');
  }

  /** Done (or cut short): everything it put on screen goes. */
  stop(): void {
    if (this.i < 0) return;
    this.i = -1;
    this.pulse(null);
    this.stickHint(false);
    this.mark = null;
    this.view.coachMark = null;
    this.el.classList.remove('on');
    document.body.classList.remove('coaching');
  }
}
