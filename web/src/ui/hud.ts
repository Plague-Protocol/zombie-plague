import { atWork, clearLeft, currentTask, escortGroup, finalChapter, infection, interactionFor, isGun, latchedOn, playerVehicle, requiredDone, roomProgress, taskTarget, throwCount, throwKind, type GameState } from '../../../core/state';
import { ending, exitLabel, objectiveFor, shortName, verbFor } from '../../../core/story';
import { chapterCount, cityDef, FIRST_CITY } from '../../../core/content';
import { REFERRAL } from '../../../core/referral';
import { ANTIVIRAL_KEEP, ANTIVIRAL_SECONDS, GEAR, PLAYER_HEALTH, VEHICLES, WEAPON_NAMES } from '../../../core/config';
import type { Interaction } from '../../../core/types';
import type { GameView } from '../render/view';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

type ToastKind = 'info' | 'danger' | 'warn' | 'good';
/** Messages on screen at once. */
const TOAST_MAX = 2;
/** The longest any message stays up (ms); a waiting one is dropped after TOAST_STALE. */
const TOAST_LONGEST = 6000;
const TOAST_STALE = 3500;

const fmt = (s: number) => {
  const t = Math.ceil(Math.max(0, s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

function useLabel(s: GameState, it: Interaction | null): string | null {
  if (!it) return null;
  switch (it.kind) {
    case 'exit': return 'GET OUT';
    case 'enter': return 'GET IN';
    case 'crate': return 'SEARCH';
    case 'store': return 'ENTER';
    case 'house': return 'ENTER'; // only if you choose to: walking past does nothing
    case 'talk': return 'TALK';
    case 'refuel': return 'REFUEL';
    case 'alarm': return 'ALARM';
    case 'check': return `CHECK ${escortGroup(s)[it.who]?.name ?? ''}`.trim().toUpperCase();
    case 'leave': return `LEAVE ${escortGroup(s)[it.who]?.name ?? ''}`.trim().toUpperCase();
    case 'task': { const t = s.tasks.find((x) => x.id === it.taskId); return t ? verbFor(t) : 'USE'; }
    case 'climb': return it.up ? 'CLIMB' : 'CLIMB DOWN';
    case 'hide': return 'HIDE';
    case 'unhide': return 'COME OUT';
    case 'weapon': return `TAKE ${WEAPON_NAMES[it.weapon].toUpperCase()}`;
    case 'arsenal': return 'TAKE ARSENAL';
  }
}

/** Veins growing in from the edges of the screen (drawn once; the infection sets how much of them shows). */
function veinSvg(): string {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: string[] = [];
  const grow = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    let d = `M${x.toFixed(1)} ${y.toFixed(1)}`;
    for (let k = 0; k < 5; k++) {
      a += (rnd() - 0.5) * 1.1;
      x += Math.cos(a) * len;
      y += Math.sin(a) * len;
      d += `L${x.toFixed(1)} ${y.toFixed(1)}`;
      if (depth < 2 && rnd() < 0.5) grow(x, y, a + (rnd() < 0.5 ? 0.8 : -0.8), len * 0.72, w * 0.6, depth + 1);
    }
    out.push(`<path d="${d}" stroke-width="${w.toFixed(1)}"/>`);
  };
  for (let i = 0; i < 18; i++) {
    const t = rnd() * 100, edge = i % 4;
    const x = edge === 0 ? 0 : edge === 1 ? 100 : t, y = edge === 2 ? 0 : edge === 3 ? 100 : t;
    grow(x, y, Math.atan2(50 - y, 50 - x), 2.8 + rnd() * 2, 1.5 + rnd() * 1.3, 0);
  }
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none">${out.join('')}</svg>`;
}

/** The current mission in full, for the banner (null when there is nothing to do but survive). */
export function missionFor(s: GameState): { step: string; title: string; sub: string; fight: boolean } | null {
  const final = finalChapter(s), cur = currentTask(s);
  if (requiredDone(s)) {
    const room = s.mode === 'room';
    return { step: 'THE WAY OUT IS OPEN', title: room ? 'Get to the exit' : exitLabel(final), sub: s.safehouseKnown ? 'Follow the arrow to the green ring on your map.' : 'Look around for the way out.', fight: false };
  }
  if (!cur) return null;
  const steps = s.tasks.filter((x) => x.required);
  const step = s.mode === 'room' ? (() => { const p = roomProgress(s); return `STEP ${Math.min(p.done + 1, p.need)} OF ${p.need}`; })()
    : `STEP ${steps.filter((x) => x.done).length + 1} OF ${steps.length}`;
  const title = objectiveFor(cur, final);
  if (cur.kind === 'clear') {
    const left = clearLeft(s, cur);
    if (left === null) return { step, title, sub: 'Go to the yellow ring. They will come out when you get close: put them all down to go on.', fight: true };
    return { step, title, sub: `${left} infected left, each under a red light. Only these count. The red arrow points to the nearest.`, fight: true };
  }
  return { step, title, sub: 'Follow the yellow arrow to the yellow ring on your map. Blue rings are extra jobs you can skip.', fight: false };
}

/** Names short enough for the round Swap button (the rest fit as they are). */
const SHORT_NAME: Partial<Record<string, string>> = {
  flamer: 'Flamer', hunting: 'Hunting', rifle: 'Rifle', baton: 'Baton', bat: 'Bat', sledge: 'Sledge', chainsaw: 'Chainsaw', crossbow: 'Crossbow', shotgun: 'Shotgun', revolver: 'Revolver',
};

export class Hud {
  private timer = $('timer');
  private task = $('task');
  private toastEl = $('toast');
  private arrow = $('arrow');
  private arrowIcon = $('arrow-icon');
  private arrowDist = $('arrow-dist');
  private hold = $('hold');
  private holdBar = $('hold-bar');
  private hurtEl = $('hurt');
  private card = $('card');
  private endScreen = $('ending');
  private film = $('film');
  private filmVideo = $('film-video') as HTMLVideoElement;
  private healthBar = $('health-bar');
  private funds = $('funds');
  private carHealth = $('car-health');
  private useBtn = $('btn-use');
  private ammo = $('ammo');
  private swapBtn = $('btn-swap');
  private swapNext = $('swap-next');
  private weaponName = $('weapon-name');
  private fireBtn = $('btn-fire');
  private throwBtn = $('btn-throw');
  private bottles = $('bottles');
  private throwLabel = $('throw-kind');
  private throwKindBtn = $('btn-throw-kind');
  private reloadBtn = $('btn-reload');
  private clockLabel = document.querySelector('#clock small') as HTMLElement;
  private gear = $('gear');
  private veins = $('veins');
  private infBar = $('infection-bar');
  private lightBtn = $('btn-light');
  private lightState = $('light-state');
  private crouchBtn = $('btn-crouch');
  private lastInf = -1;
  private lastClock = '';
  private toldUse = false;
  private toasts = new Map<string, { el: HTMLElement; timer: number; kind: ToastKind }>();
  /** Messages waiting for room on screen (never more than TOAST_MAX at once), with when they were asked for. */
  private toastQueue: Array<{ text: string; ms: number; kind: ToastKind; at: number }> = [];
  private hurtTimer = 0;
  private lastTimer = '';
  private lastTask = '';
  private mission = $('mission');
  private coachEl = $('coach');
  /** Bottom edge of the card showing at the top (0: none), as last written to --top-clear. */
  private topClear = -1;
  private missionTimer = 0;
  /** The state last drawn (for a tap on the mission line). */
  private shown: GameState | null = null;

  constructor(handlers: { retry: () => void; newNight: () => void; challenge: () => void }) {
    this.veins.innerHTML = veinSvg();
    this.task.addEventListener('click', () => { if (this.shown?.phase === 'playing') this.showMission(this.shown); });
    $('retry').addEventListener('click', handlers.retry);
    $('new-night').addEventListener('click', handlers.newNight);
    $('challenge').addEventListener('click', handlers.challenge);
    window.addEventListener('keydown', (e) => {
      if (this.endScreen.style.display !== 'flex') return;
      if (e.code === 'Enter' || e.code === 'Space') handlers.retry();
      if (e.code === 'KeyN') handlers.newNight();
    });
  }

  reset(): void {
    this.endScreen.style.display = 'none';
    this.endScreen.classList.remove('turned');
    this.stopFilm();
    this.lastTimer = this.lastTask = '';
    clearTimeout(this.missionTimer);
    this.mission.classList.remove('on');
  }

  cinema(on: boolean): void {
    document.body.classList.toggle('cinema', on);
  }

  /** Chapter title card, faded in and out. */
  showCard(title: string, sub: string, seconds: number): void {
    $('card-title').textContent = title;
    $('card-sub').textContent = sub;
    this.card.classList.add('on');
    window.setTimeout(() => this.card.classList.remove('on'), seconds * 1000);
  }

  /**
   * The mission written out across the screen for a few seconds: which step, what to do in full, and how.
   * Shown when a fight step starts, when you seem stuck, and whenever the line in the corner is tapped.
   */
  showMission(s: GameState, seconds = 4, sub?: string): void {
    const m = missionFor(s);
    if (!m) return;
    $('mission-step').textContent = m.step;
    $('mission-title').textContent = m.title;
    $('mission-sub').textContent = sub ?? m.sub;
    this.mission.classList.toggle('fight', m.fight);
    this.mission.classList.add('on');
    document.body.classList.add('mission-on');
    clearTimeout(this.missionTimer);
    this.missionTimer = window.setTimeout(() => { this.mission.classList.remove('on'); document.body.classList.remove('mission-on'); }, seconds * 1000);
  }

  /** A bite: the clock jumps, and you see it jump. */
  surge(): void {
    this.timer.classList.remove('surge');
    void this.timer.offsetWidth;
    this.timer.classList.add('surge');
  }

  hurt(): void {
    this.hurtEl.style.opacity = '1';
    clearTimeout(this.hurtTimer);
    this.hurtTimer = window.setTimeout(() => { this.hurtEl.style.opacity = '0'; }, 350);
  }

  /** Told what a walk-in building is for (once a session). */
  private toldInside = false;
  /** Told why a dose stayed on the ground (once a session). */
  private toldDose = false;
  private toldBeacon = false;
  /** Told how to follow the objective (once on this device). */
  private toldWay = false;

  /** A short message over the play: a card in a small stack, coloured for what it is (the same words again only renew the card). */
  /**
   * A message over the game. Never a wall: at most TOAST_MAX on screen; danger goes straight up (pushing out the
   * oldest calmer one), anything else waits its turn and is dropped if it waited too long to still matter.
   */
  toast(text: string, ms = 1800, kind: ToastKind = 'info'): void {
    const old = this.toasts.get(text);
    if (old) { clearTimeout(old.timer); old.el.classList.remove('out'); old.timer = window.setTimeout(() => this.dropToast(text), ms); return; }
    if (this.toastQueue.some((q) => q.text === text)) return;
    ms = Math.min(ms, kind === 'danger' ? 2600 : TOAST_LONGEST);
    if (this.toasts.size >= TOAST_MAX) {
      const calm = [...this.toasts].find(([, t]) => t.kind !== 'danger');
      if (kind === 'danger' && calm) this.dropToast(calm[0]);
      else {
        // a danger waits at the front; the rest queue (the newest calm ones win if the queue is full)
        if (kind === 'danger') this.toastQueue.unshift({ text, ms, kind, at: performance.now() });
        else { this.toastQueue.push({ text, ms, kind, at: performance.now() }); if (this.toastQueue.length > 3) this.toastQueue.splice(this.toastQueue.findIndex((q) => q.kind !== 'danger'), 1); }
        return;
      }
    }
    this.showToast(text, ms, kind);
  }
  private showToast(text: string, ms: number, kind: ToastKind): void {
    while (this.toasts.size >= TOAST_MAX) this.dropToast([...this.toasts].find(([, t]) => t.kind !== 'danger')?.[0] ?? this.toasts.keys().next().value as string);
    const el = document.createElement('div');
    el.className = kind === 'info' ? 'zt' : `zt ${kind}`;
    el.textContent = text;
    this.toastEl.appendChild(el);
    this.toasts.set(text, { el, kind, timer: window.setTimeout(() => this.dropToast(text), ms) });
  }
  private dropToast(text: string): void {
    const t = this.toasts.get(text);
    if (!t) return;
    clearTimeout(t.timer);
    this.toasts.delete(text);
    t.el.classList.add('out');
    window.setTimeout(() => t.el.remove(), 320);
    // room for the next one that is still worth saying
    const now = performance.now();
    this.toastQueue = this.toastQueue.filter((q) => now - q.at < (q.kind === 'danger' ? 1500 : TOAST_STALE));
    const next = this.toastQueue.shift();
    if (next) window.setTimeout(() => this.showToast(next.text, next.ms, next.kind), 180);
  }

  update(s: GameState, view: GameView): void {
    this.shown = s;
    const t = fmt(s.remaining);
    if (t !== this.lastTimer) {
      this.lastTimer = t;
      this.timer.textContent = t;
      this.timer.classList.toggle('low', s.remaining <= 20);
    }

    const final = finalChapter(s);
    const clock = s.mode === 'room' ? 'YOU TURN IN' : `${s.story ? 'STORY · ' : ''}CHAPTER ${s.chapter + 1}/${chapterCount(s.city)} · YOU TURN IN`; // a room is one district
    // the infection: a bar that fills and reddens, and veins in the corners of your eyes
    const inf = Math.round(infection(s) * 50) / 50;
    if (inf !== this.lastInf) {
      this.lastInf = inf;
      this.infBar.style.width = `${inf * 100}%`;
      this.infBar.style.background = inf < 0.34 ? '#7fd38a' : inf < 0.67 ? '#d8c13a' : '#d9443a';
      this.veins.style.opacity = String(Math.max(0, Math.min(0.8, (inf - 0.3) / 0.7)));
    }
    if (clock !== this.lastClock) { this.lastClock = clock; this.clockLabel.textContent = clock; }
    const cur = currentTask(s);
    const ready = requiredDone(s);
    // the main mission (yellow, like its ring): which step of how many, then the way out
    const room = s.mode === 'room';
    const out = room ? `Get to the exit · ${s.seatsLeft} ${s.seatsLeft === 1 ? 'seat' : 'seats'} left` : exitLabel(final);
    let label: string, seat = '';
    if (room) {
      // the shared pool: your count, the nearest step open, and how many are still out there for everyone
      const p = roomProgress(s);
      label = ready ? out : `STEPS ${p.done}/${p.need}${cur ? `: ${objectiveFor(cur, final, null)}` : ''}`;
      if (s.player.status === 'alive' && !ready) {
        seat = p.done + p.left < p.need ? '<em>Too few steps left on the map for you to get out</em>'
          : `<em>${p.left} left on the map · the exit opens to you after ${p.need}</em>`;
      }
    } else {
      const steps = s.tasks.filter((x) => x.required), stepN = steps.filter((x) => x.done).length + 1;
      label = ready ? out : cur ? `STEP ${stepN}/${steps.length}: ${objectiveFor(cur, final, cur.kind === 'clear' ? clearLeft(s, cur) : null)}` : 'Find another way through';
    }
    const optional = s.tasks.filter((x) => !x.required && !x.done);
    // the optional ones apart from it, and said to be optional (blue, as their rings)
    const html = `${label}${seat}${!ready && optional.length ? `<small>Extra, if you have time (blue): ${optional.map((o) => shortName(o)).join(', ')}</small>` : ''}`;
    if (html !== this.lastTask) {
      this.lastTask = html;
      this.task.innerHTML = html;
    }

    // vitals
    this.healthBar.style.width = `${(s.player.health / PLAYER_HEALTH) * 100}%`;
    this.funds.textContent = `${s.funds}${s.arsenal.cans ? `  ·  Fuel can x${s.arsenal.cans}` : ''}`;
    // protective gear, as what is left of each piece
    const worn = (['vest', 'helmet'] as const).filter((g) => s.arsenal.gear[g] > 0);
    this.gear.style.display = worn.length ? 'block' : 'none';
    if (worn.length) this.gear.textContent = worn.map((g) => `${g === 'vest' ? 'Vest' : 'Helmet'} ${Math.ceil((s.arsenal.gear[g] / GEAR[g].durability) * 100)}%`).join('  ·  ');
    const car = playerVehicle(s);
    this.carHealth.style.display = car ? 'block' : 'none';
    if (car) {
      const fuel = Math.round(car.fuel * 100);
      const on = latchedOn(s, car.id);
      const hp = Math.round((car.health / VEHICLES[car.kind].health) * 100);
      this.carHealth.textContent = `${car.kind === 'bike' ? 'Bike' : 'Car'} ${hp}%  ·  Fuel ${fuel}%${s.pumping ? ' (filling)' : fuel === 0 ? ' (empty)' : ''}${on ? `  ·  ${on} on it!` : ''}`;
      this.carHealth.style.color = fuel < 15 || on > 0 || hp < 40 ? '#ff8a6a' : '';
    }
    // at the wheel, hidden or at a job, the game ignores fire, reload, swap and throw: their buttons go, so nothing on
    // screen does nothing; at a job the rest go too (light, crouch, use), and it plays out with only the stick and map
    const busy = s.phase === 'playing' && atWork(s);
    const unarmed = !!car || s.player.hide !== null || busy;
    if (document.body.classList.contains('unarmed') !== unarmed) document.body.classList.toggle('unarmed', unarmed);
    if (document.body.classList.contains('at-work') !== busy) document.body.classList.toggle('at-work', busy);
    this.lightBtn.style.display = car ? 'none' : 'flex';
    this.crouchBtn.style.display = car || s.player.hide !== null ? 'none' : 'flex';
    if (this.crouchBtn.classList.contains('on') !== s.player.crouched) this.crouchBtn.classList.toggle('on', s.player.crouched);
    if (this.lightBtn.classList.contains('off') === s.light) {
      this.lightBtn.classList.toggle('off', !s.light);
      this.lightState.textContent = s.light ? 'ON' : 'OFF';
    }
    const tk = car ? null : throwKind(s.arsenal);
    this.throwBtn.style.display = tk ? 'flex' : 'none';
    if (tk) {
      const n = String(throwCount(s.arsenal, tk)), label = tk === 'grenade' ? 'GRENADE' : tk === 'molotov' ? 'FIRE' : 'THROW';
      if (this.bottles.textContent !== n) this.bottles.textContent = n;
      if (this.throwLabel.textContent !== label) { this.throwLabel.textContent = label; this.throwBtn.className = `pad ${tk}`; }
    }
    const kinds = tk ? (['bottle', 'grenade', 'molotov'] as const).filter((k) => throwCount(s.arsenal, k) > 0).length : 0;
    this.throwKindBtn.style.display = kinds > 1 ? 'flex' : 'none';

    // weapon and contextual Use button
    const a = s.arsenal;
    if (a.weapon) {
      const gun = isGun(a.weapon) ? a.weapon : null;
      this.ammo.textContent = !gun ? 'MELEE' : a.reloadT > 0 ? '...' : `${a.mag[gun]}/${a.ammo[gun]}`;
      this.weaponName.textContent = SHORT_NAME[a.weapon] ?? WEAPON_NAMES[a.weapon];
      // what a swap gives you next, so the button says there is more than the one in hand
      const nx = a.owned.length > 1 ? a.owned[(a.owned.indexOf(a.weapon) + 1) % a.owned.length]! : null;
      const nxt = nx ? `\u25B8 ${SHORT_NAME[nx] ?? WEAPON_NAMES[nx]}` : '';
      if (this.swapNext.textContent !== nxt) this.swapNext.textContent = nxt;
      // running out: amber when little is left, red and pulsing when the gun is dry
      const left = gun ? a.mag[gun] + a.ammo[gun] : 99;
      const state = !gun ? '' : left <= 0 ? 'dry' : left <= 6 || (a.ammo[gun] <= 0 && a.mag[gun] <= 3) ? 'low' : '';
      if (this.swapBtn.dataset.ammo !== state) { this.swapBtn.dataset.ammo = state; this.swapBtn.classList.toggle('ammo-low', state === 'low'); this.swapBtn.classList.toggle('ammo-dry', state === 'dry'); }
      const fire = gun ? 'FIRE' : 'SWING';
      if (this.fireBtn.textContent !== fire) this.fireBtn.textContent = fire;
      this.reloadBtn.style.visibility = gun ? 'visible' : 'hidden';
    }
    const it = interactionFor(s);
    const use = useLabel(s, it);
    this.useBtn.style.display = use ? 'flex' : 'none';
    if (use && this.useBtn.textContent !== use) this.useBtn.textContent = use;
    // standing in a step's circle (or by someone to talk to): the button grows, glows and says to tap it, so
    // nobody stands in the ring waiting for something to happen
    const call = !!it && (it.kind === 'task' || it.kind === 'talk' || it.kind === 'check' || it.kind === 'leave');
    if (this.useBtn.classList.contains('call') !== call) {
      this.useBtn.classList.toggle('call', call);
      this.useBtn.dataset.tip = call ? 'TAP HERE' : '';
    }
    if (call && it.kind === 'task' && !this.toldUse && s.phase === 'playing') {
      this.toldUse = true;
      let n = 0;
      try { n = Number(localStorage.getItem('zp_use') ?? 0); localStorage.setItem('zp_use', String(n + 1)); } catch { /* no storage: say it */ }
      if (n < 3) this.toast(`You are in the circle. Tap the glowing ${use} button.`, 4000, 'warn');
    }

    // the first time in a walk-in building tonight: what it is for, and what may be lying in it
    const pp = s.player.pos;
    const inside = s.map.interiors.find((it) => pp.x > it.x && pp.x < it.x + it.w && pp.y > it.y && pp.y < it.y + it.h);
    if (inside && !this.toldInside && s.phase === 'playing') { this.toldInside = true; this.toast('Inside. SEARCH what you find for diamonds and supplies, and mind the ones lying on the floor.', 4200); }

    // the first chapters: the first time a dose's green light is close, say what it is
    if (!this.toldBeacon && s.phase === 'playing' && s.mode !== 'room' && (s.city ?? FIRST_CITY) === FIRST_CITY && s.chapter < 2
      && s.pickups.some((k) => !k.taken && k.kind === 'antiviral' && Math.hypot(k.pos.x - pp.x, k.pos.y - pp.y) < 18)) {
      this.toldBeacon = true;
      this.toast(`See the green light? An ANTIVIRAL DOSE: walk over it and the infection is held back ${ANTIVIRAL_SECONDS} s. Green crosses on the map.`, 5200, 'good');
    }

    // a dose walked over while the clock is still nearly full stays where it is: say so, once
    if (!this.toldDose && s.phase === 'playing' && s.timeLimit - s.remaining < ANTIVIRAL_KEEP
      && s.pickups.some((k) => !k.taken && k.kind === 'antiviral' && Math.hypot(k.pos.x - pp.x, k.pos.y - pp.y) < 2)) {
      this.toldDose = true;
      this.toast('A dose. You do not need it yet: it keeps here until your clock has gone down.', 3500);
    }

    // turned (rooms): one of them now. No gun, no light, nothing to use: one button, BITE, dim while you gather for the next
    const turned = s.mode === 'room' && s.player.status === 'turned';
    if (document.body.classList.contains('zombie-hud') !== turned) document.body.classList.toggle('zombie-hud', turned);
    if (turned) {
      if (this.fireBtn.textContent !== 'BITE') this.fireBtn.textContent = 'BITE';
      this.fireBtn.classList.toggle('cool', s.player.lungeCd > 0);
      this.ammo.textContent = 'HUNT';
      this.weaponName.textContent = 'Teeth and nails';
    }

    // the first night on this device: how to find the step
    if (!this.toldWay && s.phase === 'playing' && !s.training && cur && s.timeLimit - s.remaining > 4) { // (the guided night says it in its own words)
      this.toldWay = true;
      let seen = false;
      try { seen = localStorage.getItem('zp_way') === '1'; localStorage.setItem('zp_way', '1'); } catch { /* no storage: tell it anyway */ }
      if (!seen) this.toast('Follow the yellow arrow to your step. Tap the little map to see the whole city and what each mark means.', 6500);
    }

    // the mission or training card at the top: the arrow and toasts sit below its real bottom edge, however many lines it wraps to
    let clear = 0;
    for (const b of [this.mission, this.coachEl]) if (b.classList.contains('on') && getComputedStyle(b).display !== 'none') clear = Math.max(clear, Math.ceil(b.getBoundingClientRect().bottom));
    if (clear !== this.topClear) { this.topClear = clear; document.documentElement.style.setProperty('--top-clear', `${clear}px`); }

    // compass arrow to the current objective when it is off screen (or, in the guided first night, to the lesson's mark)
    const coach = view.coachMark;
    const target = coach ? coach.pos : ready ? (s.safehouseKnown ? s.safehouse : null) : cur ? taskTarget(s, cur) : null;
    if (target && s.phase === 'playing' && !view.onScreen(target)) {
      const ang = view.screenAngle(s.player.pos, target);
      this.arrow.style.display = 'block';
      this.arrow.classList.toggle('foe', coach ? coach.foe : !ready && !!cur?.targets && (clearLeft(s, cur) ?? 0) > 0);
      this.arrowIcon.style.transform = `rotate(${ang + Math.PI / 2}rad)`;
      this.arrowDist.textContent = `${Math.round(Math.hypot(target.x - s.player.pos.x, target.y - s.player.pos.y) * 0.63)} m`;
    } else {
      this.arrow.style.display = 'none';
    }

    const progress = s.hold.taskId ? s.hold.progress : s.work ? s.work.progress : -1;
    this.hold.style.display = progress >= 0 ? 'block' : 'none';
    this.holdBar.style.width = `${Math.min(1, Math.max(0, progress)) * 100}%`;
  }

  /** Fetch the film and the ending's picture while you are going down, so neither waits when it is wanted. */
  preloadFilm(): void {
    if (this.filmVideo.preload !== 'auto') { this.filmVideo.preload = 'auto'; this.filmVideo.load(); }
    new Image().src = '/ending/end.webp';
  }

  /**
   * You turning, on film, full screen; then the ending. A tap skips it; if it cannot play, straight on.
   * `onStart` is told when it starts rolling (for its sound).
   */
  playFilm(then: () => void, onStart?: () => void): void {
    const v = this.filmVideo;
    let left = false;
    const done = () => {
      if (left) return;
      left = true;
      clearTimeout(cap);
      this.film.classList.add('out'); // fades out over the ending behind it
      then();
      setTimeout(() => this.stopFilm(), 700);
    };
    const cap = setTimeout(done, 6000); // never stuck on it
    this.film.classList.remove('out');
    this.film.style.display = 'block';
    v.currentTime = 0;
    v.playbackRate = 0.8;
    v.onended = done;
    v.onerror = done;
    this.film.onclick = done;
    v.play().then(() => onStart?.(), done);
  }

  private stopFilm(): void {
    this.filmVideo.pause();
    this.film.style.display = 'none';
    this.film.classList.remove('out');
  }

  /** The end screen's Challenge a friend button: shown once the server has checked the night (it has a link to race). */
  /** The end screen's Challenge a friend: the ghost race link, which is also a referral (server/src/referrals.ts). */
  challenge(on: boolean): void { const b = $('challenge'); b.hidden = !on; b.textContent = `Challenge a friend \u00b7 +${REFERRAL.reward} ZP`; }

  showEnd(s: GameState): void {
    this.endScreen.classList.toggle('turned', s.phase === 'lost');
    const outcome = s.phase === 'won' ? 'won' : s.lossReason ?? 'caught';
    const e = ending(outcome, finalChapter(s));
    const title = $('end-title');
    title.textContent = e.title;
    title.className = s.phase === 'won' ? 'won' : 'lost';
    $('end-text').textContent = s.phase === 'won'
      ? `${e.text} (${fmt(s.remaining)} to spare, ${s.kills} infected down.)`
      : `${e.text} (Chapter ${s.chapter + 1} of ${chapterCount(s.city)}.)`;
    $('end-kick').textContent = s.phase === 'won' ? 'Escaped' : s.lossReason === 'time' || s.lossReason === 'infected' ? 'You turned' : 'You didn\'t make it';
    const stat = (k: string, v: string | number, c = '') => `<div class="${c}"><b>${v}</b><small>${k}</small></div>`;
    $('end-stats').innerHTML = [
      stat('Chapter', `${Math.min(s.chapter + 1, chapterCount(s.city))}/${chapterCount(s.city)}`),
      stat('Infected down', s.kills, 'k'),
      stat(s.phase === 'won' ? 'To spare' : 'Clock', fmt(Math.max(0, s.remaining)), s.phase === 'won' ? 'g' : 'r'),
      stat('Diamonds', s.funds, 's'),
    ].join('');
    $('retry').textContent = s.chapter > 0 && s.phase !== 'won' ? 'Retry chapter' : 'Try again';
    $('end-seed').textContent = `${s.story ? 'Story mode · ' : ''}${s.mode === 'solo' ? `${cityDef(s.city).name} · ` : ''}Game #${s.night}${s.chapter > 0 ? ` · chapter ${s.chapter + 1}` : ''}`;
    this.arrow.style.display = 'none';
    this.hold.style.display = 'none';
    this.endScreen.style.display = 'flex';
  }
}
