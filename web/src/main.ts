import { report, watchErrors } from './net/report';
import {
  chapterBonus, clearLeft, createGame, currentTask, finalChapter, nextChapter, requiredDone, restartChapter, step,
  taskTarget, throwCount, throwKind, type GameState,
} from '../../core/state';
import { command, ghostPoints, GHOST_EVERY, quantize, Recorder, STEP, type Command } from '../../core/replay';
import type { GhostRun } from './net/account';
import type { Driver, Host } from './net/room';
import {
  briefFor, chapterCard, chapterLines, doneFor, escortBehind, exitLabel, exitLocked, exitOpen, hero, hint, intro, setHero, lockedTask, objectiveFor,
  paLine, partsReady, shortName, survivorLines, tierLines, vehicleLines, type Line,
} from '../../core/story';
import type { CrateItem, GameEvent, Husk, Task, TaskId, WeaponKind } from '../../core/types';
import { isWeapon as isWeaponKind, type Loadout } from '../../core/loadout';
import { SURVIVORS, type SurvivorId } from '../../core/survivors';
import type { SkinName } from './render/characters';
import { chapterCount, chapterInfo, content, FIRST_CITY, selfSlot, setChapter, setCity, setContent, stepDef, type Content } from '../../core/content';
import { cityOpen, markCityDone, nextCity, pickCity } from './seams/cities';
import { GameView } from './render/view';
import { loadCharacterAssets } from './render/characters';
import { loadModels } from './render/models';
import { Controls } from './input/controls';
import { Hud } from './ui/hud';
import { Dialogue } from './ui/dialogue';
import { Brief } from './ui/brief';
import { applyEnds, endOf, type End } from './net/selves';
import { Talk, type NextUp } from './ui/talk';
import type { Sound } from './audio/sound';
import { CityMap } from './ui/map';
import { GEAR, WEAPON_NAMES } from '../../core/config';
import { REFERRAL } from '../../core/referral';
import type { StorePage } from './ui/store';
import { anonymousSession } from './seams/session';
import { isMuted, onMute, setMuted } from './seams/mute';
import { noopProgress, type RunResult } from './seams/progress';
import { Coach, trained } from './ui/coach';

const SIM_DT = STEP; // fixed timestep (the same one a replay uses)
const MAX_STEPS_PER_FRAME = 5;
// The game itself. The site (app.ts: home, play, ranks, profile...) loads first and imports this in the background;
// the import resolves once the city's assets are in, and the site then calls playSolo() or openRooms().
const params = new URLSearchParams(location.search);
/** The cold open (run by the site) is still on screen: nothing to draw under it. */
const splashOn = () => !!document.getElementById('splash') && !document.documentElement.classList.contains('intro-seen');
/** Into play: the site hides, and from here a phone held upright is asked to turn (the site and lobby read fine upright). */
const playing = () => document.documentElement.classList.add('playing');
const debug = params.has('debug');

type Mode = 'title' | 'intro' | 'play' | 'ending' | 'room';

const newSeed = () => (Math.random() * 0xffffffff) >>> 0; // randomness lives here, not in core/
/** Tonight's city, the same for everyone today (the server's word), once it is known; a random night until then or offline. */
let tonight: number | null = null;
/** The server answered: sign-in is possible, so the guest allowance applies. Offline, the game is simply free to play. */
let serverUp = false;
const nightSeed = () => tonight ?? newSeed();
/** The city the night being started is in (set before its first chapter is made; a later chapter keeps its night's). */
let nightCity: string = FIRST_CITY;
/** The city to play a night in: the one asked for if it is open (the first city otherwise). */
const cityFor = (asked?: string): string => (asked && cityOpen(asked) ? asked : FIRST_CITY);
/** Be the survivor a loadout names (Sam if none): their skin, and their name in every line. */
function wear(l: Loadout | undefined): void {
  const sv = SURVIVORS[l?.survivor ?? 'sam'];
  setHero(sv.name);
  view.setKit(l?.kit ?? []); // what shows on the body all night (the ammo belt)
  void view.setHeroSkin(sv.skin as SkinName);
}
/** What the player chose in the armoury for this night (signed in only): the ranked loadout for tonight's city, the open one
 * for any other. The site keeps the server's copy on this device. Nothing chosen (or signed out) is the standard kit, as Sam. */
/** What the night just started carries, by name (the site keeps the names with the loadouts), to say so at the start. */
let carried: string[] | null = null;
function loadoutFor(night: number): Loadout {
  carried = null;
  const none: Loadout = { kit: [], ups: {} }; // still someone: Sam, with his traits
  try {
    const me = JSON.parse(localStorage.getItem('zp.account') ?? 'null') as { address: string } | null;
    const a = JSON.parse(localStorage.getItem('zp.armoury') ?? 'null') as { address: string; loadouts: { ranked: Loadout; open: Loadout }; carry?: { ranked: string[]; open: string[] } } | null;
    if (!me || !a || a.address !== me.address) return none;
    carried = (night === tonight ? a.carry?.ranked : a.carry?.open) ?? null;
    const l = night === tonight ? a.loadouts.ranked : a.loadouts.open;
    return l.kit.length || l.hand || l.survivor || Object.values(l.ups).some(Boolean) ? l : none;
  } catch { return none; }
}
// the task content (what each step is, says and looks like) comes as data, before the first night
setContent(await fetch('/content/tasks.json').then((r) => r.json() as Promise<Content>));
// Your last self: where a district took you, and what you had in hand. It is waiting there the next time
// you come through that chapter (kept on this device until you put it down).
const HUSK_KEY = 'zp.husk';
/** What the server says of your last selves, when you are signed in (it, not this device, is believed). */
const serverSelves = new Map<number, Husk | null>();
/** Who is signed in on this device (their address), or null. */
const me = (): string | null => {
  try { return (JSON.parse(localStorage.getItem('zp.account') ?? 'null') as { address?: string } | null)?.address?.toLowerCase() ?? null; } catch { return null; }
};
// The server's last selves are kept on the device too, so a night played with no connection starts from the same
// ones the server will check it with (it puts its own in, not the device's: a different one and the check fails).
const SELVES_KEY = 'zp.selves';
function saveSelves(): void {
  const owner = me();
  if (owner) try { localStorage.setItem(SELVES_KEY, JSON.stringify({ owner, slots: [...serverSelves] })); } catch { /* no storage: asked again online */ }
}
try {
  const j = JSON.parse(localStorage.getItem(SELVES_KEY) ?? 'null') as { owner: string; slots: Array<[number, Husk | null]> } | null;
  if (j && j.owner === me()) for (const [k, v] of j.slots) serverSelves.set(k, v);
} catch { /* nothing kept */ }
/** A ghost raced tonight (a "beat my score" link): whose, their score, their route. */
type Race = { run: string; name: string; score: number; outcome: 'won' | 'lost'; chapters: Array<Array<{ x: number; y: number }>> };
/** Games just played on this page, told in full when they go up (the race they ran, if any). */
const playedHere = new Map<string, Race | null>();
/** Senders run one after another, never side by side (two at once could send the same game twice). */
let sendChain: Promise<void> = Promise.resolve();
/** The chapters of tonight already behind you (a retry takes its chapter, and any after it, off again). */
let nightEnds: End[] = [];
/** What the server will do to your last selves once it has checked a night (net/selves.ts), done here first. */
function applyNight(city: string | undefined, ends: End[]): void {
  applyEnds(serverSelves, ends, (ch) => selfSlot(city, ch));
  saveSelves();
}
function lastSelf(chapter: number): Husk | null {
  const slot = selfSlot(nightCity, chapter); // each city's chapters keep their own
  if (serverSelves.has(slot)) return serverSelves.get(slot)!;
  try {
    const h = JSON.parse(localStorage.getItem(HUSK_KEY) ?? 'null') as (Husk & { chapter: number }) | null;
    return h && h.chapter === slot && h.pos ? { pos: h.pos, weapon: h.weapon } : null;
  } catch { return null; }
}
function rememberSelf(s: GameState | null): void {
  try {
    if (s) localStorage.setItem(HUSK_KEY, JSON.stringify({ chapter: selfSlot(s.city, s.chapter), pos: s.player.pos, weapon: s.arsenal.weapon }));
    else localStorage.removeItem(HUSK_KEY);
  } catch { /* no storage here: it just will not be waiting */ }
}
// The night is written down as it is played (every step's input, and everything done between steps),
// so it can be re-run and checked. It goes out with the run's result.
let rec!: Recorder;
/** A sponsor's pool live tonight (its prize boxes lie in the districts of a signed-in player's solo nights). */
let liveSponsor: import('./net/account').LiveSponsor | null = null;
const boxesTonight = (): number => (liveSponsor && localStorage.getItem('zp.account') ? liveSponsor.boxes : 0);
let roomDriver: Driver | null = null;
/** Make a chapter's state (with your last self, if it is waiting there) and start its page of the log. */
function fresh(make: (husk: Husk | null) => GameState, chapter: number, loadout?: Loadout): GameState {
  const husk = lastSelf(chapter);
  const g = make(husk);
  if (chapter === 0) rec = new Recorder(g.night, content().version, loadout, __RULES__, g.city, g.sponsor);
  rec.begin(chapter, husk);
  return g;
}
/** The one door for changes made outside a step (a purchase, a puzzle answer): done, and written down. */
function act(c: Command): boolean {
  if (roomDriver) return roomDriver.act(c); // in a room the server does it
  rec.command(c);
  return command(state, c);
}
let state: GameState = fresh((husk) => createGame(params.has('seed') ? Number(params.get('seed')) >>> 0 : newSeed(), undefined, { husk }), 0);
let mode: Mode = 'title';
let endTimer = -1;
/** The intro's cutscene, due a moment after the title card (cancelled if a room round takes over first). */
let introTimer = -1;
let lastTaskId: TaskId | null = null;
let wasReady = false;

const $ = (id: string) => document.getElementById(id)!;
const [assets] = await Promise.all([loadCharacterAssets(), loadModels()]); // a failure rejects the site's import: it says so

const view = new GameView($('game'), assets);
const controls = new Controls($('game'), $('stick'), $('knob'));
const dialogue = new Dialogue();
const brief = new Brief();
const talk = new Talk();
/** Story lines to show in the Talk panel at the end of this frame (the game waits while it is open). */
const convo: Line[] = [];
/** The engine warnings already given this night (once for a car, once for a bike). */
const warned = new Set<string>();
let swarmTold = false;
/** Things explained already this night (each once: the first cough, the first red X, the light...). */
const told = new Set<string>();
/** True the first time a key is asked about this night (for saying something in full only once). */
function tell(key: string): boolean { if (told.has(key)) return false; told.add(key); return true; }
/** Say a first-time line, as a subtitle over play, or (blocking) in the panel you read. */
function once(key: string, blocking = false): void {
  if (told.has(key)) return;
  told.add(key);
  if (blocking) convo.push(...hint(key)); else dialogue.say(hint(key));
}
/** The guided first night's lessons, while they run. */
let coach: Coach | null = null;
/** This night began as the guided one: it is never sent to be ranked (its clock was held). */
let trainingNight = false;
/** The run being raced ("beat my score" links, Race on the board): whose, its score, its route per chapter. Steps into this chapter. */
let race: Race | null = null;
let raceSteps = 0;
/** This night's checked run on the server (to share as a challenge). */
let lastRunId: string | null = null;
let paT = 25, paN = 0; // the quarantine loudspeakers: when the next announcement is, and which
// The sound engine is its own chunk, fetched as soon as the game is (nothing makes a sound before a night starts):
// until it is in, a tap's wish to start or mute it is remembered and carried out when it arrives.
let sound: Sound | null = null, soundOn = false, soundMuted = isMuted(); // the site's one choice (the header's speaker, this HUD's button)
void import('./audio/sound').then((m) => { sound = new m.Sound(); if (soundMuted) sound.setMuted(true); if (soundOn) sound.start(); });
const startSound = () => { soundOn = true; sound?.start(); };
const hud = new Hud({
  retry: () => begin(fresh((husk) => restartChapter(state, husk), state.chapter, rec.loadout), false),
  challenge: () => { if (lastRunId) void shareChallenge(lastRunId, state); },
  newNight: () => {
    if (state.story) { playStory(false, state.city); return; }
    trainingNight = false; race = null;
    const city = state.city ?? FIRST_CITY;
    nightCity = city;
    const n = city === FIRST_CITY ? nightSeed() : newSeed(), l = loadoutFor(n); // only Port Halden has a night for everyone
    wear(l);
    begin(fresh((husk) => createGame(n, undefined, { husk, loadout: l, city, sponsor: boxesTonight() }), 0, l), false);
  },
});
/** Change what the Throw button throws, to the next kind you carry (the small button by it, or T). */
function nextThrowable(): void {
  if (mode !== 'play' && mode !== 'room') return;
  const order = ['bottle', 'grenade', 'molotov'] as const, a = state.arsenal, now = throwKind(a);
  const have = order.filter((k) => throwCount(a, k) > 0);
  if (have.length < 2 || !now) return;
  const k = have[(have.indexOf(now) + 1) % have.length]!;
  if (act({ t: 'throwable', kind: k })) hud.toast(k === 'grenade' ? 'Throw: grenade' : k === 'molotov' ? 'Throw: molotov' : 'Throw: bottle', 1400);
}
$('btn-throw-kind').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); nextThrowable(); });
window.addEventListener('keydown', (e) => { const t = e.target as HTMLElement | null; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return; if (e.code === 'KeyT' && !e.repeat) nextThrowable(); });
view.cinematic = 0;
let paused = false; // store or full map open
// Guests get a taste: this many seconds of play on this device, then the game waits for a sign-in.
const GUEST_SECONDS = 180;
/** In MiniPay the wallet is already there: no taste and no wall, they just play (a night counts once they have signed in). */
const miniPay = (window as unknown as { ethereum?: { isMiniPay?: boolean } }).ethereum?.isMiniPay === true;
const signedIn = () => { try { return !!localStorage.getItem('zp.account'); } catch { return false; } };
let guestT = 0;
try { guestT = Number(localStorage.getItem('zp.guest')) || 0; } catch { /* private mode: the taste is per page */ }
let gated = false;
function guestTick(dt: number): void {
  if (gated || !serverUp || signedIn() || coach?.active || miniPay) return; // learning to play is not used up of the taste
  const before = Math.floor(guestT);
  guestT += dt;
  if (Math.floor(guestT) !== before) try { localStorage.setItem('zp.guest', String(Math.floor(guestT))); } catch { /* kept for this page */ }
  if (guestT < GUEST_SECONDS || mode !== 'play') return; // a room round is never cut off: the lobby asks next time
  gated = true; paused = true; controls.enabled = false;
  void import('./net/gate').then((m) => m.showGate(() => { gated = false; paused = cityMap.open || storeOpen(); controls.reset(); controls.enabled = !paused && !talk.open; }));
}
/** The weapon store's page, loaded the first time you walk into one (it is not in the main bundle). */
let storePage: StorePage | null = null;
const storeOpen = () => storePage?.open ?? false;
const cityMap = new CityMap((open) => { paused = open || storeOpen(); controls.enabled = !paused; }, () => document.documentElement.classList.contains('playing') && (mode === 'play' || mode === 'room') && !gated && !storeOpen() && !document.getElementById('gate'));

const muteLabel = () => { $('mute').textContent = soundMuted ? '🔇 Sound off' : '🔊 Sound on'; };
muteLabel();
$('mute').addEventListener('click', () => setMuted(!soundMuted));
onMute((m) => { soundMuted = m; sound?.setMuted(m); muteLabel(); });
// Frame rate: 30 a second on phones (half the drawing, and plenty for this game), 60 on a computer.
// Nothing to set: `?fps=30|60` overrides, for testing.
const phone = window.matchMedia?.('(pointer: coarse)').matches ?? false;
const fps30 = (params.get('fps') ?? (phone ? '30' : '60')) === '30';

// Quality steps itself down if the device cannot keep up: phones start a step lighter, and a device
// that once had to step down starts where it ended up. `?quality=0..2` fixes it.
const quality = (() => {
  const fixed = params.has('quality') ? Number(params.get('quality')) : null;
  let level = fixed ?? Number(localStorage.getItem('outbreak.quality') ?? (phone ? 1 : 0));
  let frames = 0, span = 0;
  view.setQuality(level);
  return {
    /** A frame was drawn during play `dt` after the last one. */
    tick(dt: number): void {
      if (fixed !== null || level >= 2) return;
      frames++;
      span += dt;
      if (span < 4) return;
      const got = frames / span, want = fps30 ? 30 : 60;
      frames = 0; span = 0;
      if (got < want * 0.85) { level++; localStorage.setItem('outbreak.quality', String(level)); view.setQuality(level); }
    },
    reset(): void { frames = 0; span = 0; },
  };
})();

const roomHost: Host = {
  view, controls,
  toast: (t) => hud.toast(t),
  enter(shadow, driver, survivor) {
    coach?.stop(); coach = null;
    // a solo night played while waiting may be anywhere (its intro, a talk, the store, its ending): drop it all first
    clearTimeout(introTimer); dialogue.abort(); brief.abort(); if (talk.open) talk.close(); storePage?.hide(); if (cityMap.open) cityMap.toggle();
    document.body.classList.remove('fade'); endTimer = -1;
    state = shadow; roomDriver = driver; mode = 'room';
    playing(); wear(survivor ? { kit: [], ups: {}, survivor: survivor as SurvivorId } : undefined); // who you brought into the room
    hud.reset(); setCity(undefined); setChapter(0); paused = false; controls.enabled = true; hud.cinema(false); convo.length = 0;
  },
  refreshStore: () => storePage?.refresh(),
  soloWhileWaiting: () => playSolo(false),
  holdSolo(on) {
    if (mode === 'room') return;
    paused = on; controls.reset(); controls.enabled = !on;
  },
};
/** The multiplayer lobby, over the site (it reads fine upright): straight into quick play or a new room if asked, or a room by its code. */
export function openRooms(opts: { join?: string; act?: 'quick' | 'create' | 'staked' } = {}): void {
  startSound();
  void import('./net/room').then((m) => m.openLobby(roomHost, opts));
}
// an invite link (?join=CODE, or ?staked=USDT:5 for a staked room) opens the lobby straight away
if (params.has('join') || params.has('staked')) void import('./net/room').then((m) => { document.addEventListener('pointerdown', startSound, { once: true }); m.openLobby(roomHost, { join: params.get('join') ?? undefined, staked: params.get('staked') ?? undefined }); });
// signed in on this device: ask the server where your last selves are waiting
// (games waiting to be sent go first: until the server has them, what it says is behind what happened)
if (me()) void sendGames(undefined, true);
// back online, or back in the app: send what is waiting
window.addEventListener('online', () => void sendGames());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && navigator.onLine) void sendGames(); });
// Phones play in landscape. Where the browser allows it (Android, from a tap), go full screen and
// lock the orientation; everywhere else a "turn your phone" screen covers portrait and the game waits.
const touch = document.documentElement.classList.contains('mobile'); // set in index.html
const portrait = matchMedia('(orientation: portrait)');
const upright = () => touch && (portrait.matches || window.innerHeight > window.innerWidth);
async function goLandscape(): Promise<void> {
  if (!touch) return;
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await o.lock?.('landscape');
  } catch { /* not allowed here (iPhone, desktop): the rotate screen covers it */ }
}
// no zooming: no pinch (iOS gesture events), no double-tap zoom, no long-press menu
for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'contextmenu']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
}
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

/** Start a night from the site (called from a tap, so full screen and the sideways lock are allowed). Tonight's city,
 * the same for everyone and on the board; or, for practice, a city nobody else has. */
export function playSolo(practice = false, intro = true, asked?: string): void {
  // the first night on this device is the guided one (it can be skipped, straight into the night asked for, its intro seen)
  if (!trained() && !params.has('skipintro') && !params.has('seed')) { playTraining(() => playSolo(practice, false, asked)); return; }
  const city = practice ? cityFor(asked) : FIRST_CITY; // the night everyone plays is in Port Halden; practice goes where you choose
  nightCity = city;
  trainingNight = false;
  race = null;
  void goLandscape();
  startSound();
  playing();
  // tonight's city (once the server has said which it is) with the ranked loadout; a practice night with the open one
  const seed = practice || tonight === null ? newSeed() : tonight, l = loadoutFor(seed);
  wear(l);
  begin(fresh((husk) => createGame(seed, undefined, { husk, loadout: l, city, sponsor: boxesTonight() }), 0, l), intro && !params.has('skipintro'));
}
/** Story mode: a practice city, gentler (more time, fewer runners, softer bites), never ranked. The first night on a
 * device is still the guided one. */
export function playStory(intro = true, asked?: string): void {
  if (!trained() && !params.has('skipintro') && !params.has('seed')) { playTraining(() => playStory(false, asked)); return; }
  const city = cityFor(asked);
  nightCity = city;
  trainingNight = false;
  race = null;
  void goLandscape();
  startSound();
  playing();
  const seed = newSeed(), l = loadoutFor(seed);
  wear(l);
  begin(fresh((husk) => createGame(seed, undefined, { husk, loadout: l, story: true, city }), 0, l), intro && !params.has('skipintro'));
}
/** Race someone's night: their city (tonight's counts for the board), their route beside you as a pale figure. Null if the
 * ghost could not be fetched (gone, or no server). The first night on a device is still the guided one. */
export async function playRace(id: string): Promise<boolean> {
  const g: GhostRun | null = await import('./net/account').then((m) => m.fetchGhost(id));
  if (!g?.track) return false;
  const go = (intro: boolean) => {
    trainingNight = false;
    void goLandscape();
    startSound();
    playing();
    race = { run: g.run, name: g.name, score: g.score, outcome: g.outcome, chapters: g.track!.chapters.map((c) => ghostPoints(c.pts)) };
    nightCity = FIRST_CITY;
    const l = loadoutFor(g.night);
    wear(l);
    begin(fresh((husk) => createGame(g.night, undefined, { husk, loadout: l }), 0, l), intro && !params.has('skipintro'));
    hud.toast(`${g.name}'s ghost runs beside you: the pale figure, and the pale dot on your map. ${g.score.toLocaleString()} to beat${g.tonight ? '' : ' (an older city: not on the board)'}.`, 6000);
  };
  if (!trained() && !params.has('skipintro')) { playTraining(() => go(false)); return true; }
  go(true);
  return true;
}
/** The guided night: a practice city, the clock held while the lessons run, never ranked. `skipped`: where to go if the
 * player skips it (the night they asked for). */
export function playTraining(skipped: () => void = () => playSolo(true, false)): void {
  void goLandscape();
  startSound();
  playing();
  trainingNight = true;
  race = null;
  nightCity = FIRST_CITY;
  const seed = newSeed(), l = loadoutFor(seed);
  wear(l);
  begin(fresh((husk) => createGame(seed, undefined, { husk, loadout: l, training: true }), 0, l), !params.has('skipintro'));
  coach = new Coach(state, view, { toast: (t, ms, kind) => hud.toast(t, ms, kind), skip: () => { coach = null; skipped(); } });
}
void import('./net/account').then((m) => m.tonight(content().version)).then((r) => { serverUp = r !== null; if (!params.has('seed')) tonight = r?.night ?? null; liveSponsor = r?.sponsor ?? null; });
if (debug) Object.defineProperty(window, '__outbreak', { get: () => ({ state, mode, view, sound, log: rec.log() }) }); // test hook

/** Start a chapter (or a night). The full intro plays once; retries and new chapters go straight
 * to the street. */
function begin(fresh: GameState, withIntro: boolean): void {
  if (coach && coach.state !== fresh) { coach.stop(); coach = null; } // a new night (or a retry): the lessons are over
  state = fresh;
  hud.reset();
  storePage?.hide();
  if (talk.open) talk.close();
  convo.length = 0;
  document.body.classList.remove('fade');
  nightCity = fresh.city ?? FIRST_CITY;
  setCity(fresh.city);
  setChapter(fresh.chapter);
  if (fresh.chapter === 0) { warned.clear(); told.clear(); }
  nightEnds = nightEnds.filter((e) => e.chapter < fresh.chapter); // a new night, or a chapter again: what came after it is gone
  paT = 25;
  paused = false;
  controls.enabled = true;
  if (cityMap.open) cityMap.toggle();
  dialogue.clear();
  endTimer = -1;
  lastTaskId = null;
  wasReady = false;
  raceSteps = 0;
  if (fresh.chapter === 0) lastRunId = null;
  if (withIntro) {
    mode = 'intro';
    hud.cinema(true);
    view.cinematic = 0;
    brief.show(fresh.city ?? FIRST_CITY, intro().card, intro().lines, startPlay);
  } else {
    const c = chapterCard(state.chapter);
    hud.showCard(c.card, c.sub, 2.2);
    startPlay();
    if (state.chapter > 0) convo.push(...chapterLines(finalChapter(state), state.chapter));
  }
}

/** The next thing to do, in full, with how far it is. */
function nextUp(): NextUp | null {
  const final = finalChapter(state);
  const cur = currentTask(state);
  const ready = requiredDone(state);
  const target = ready ? (state.safehouseKnown ? state.safehouse : null) : cur ? taskTarget(state, cur) : null;
  const title = ready ? exitLabel(final) : cur ? objectiveFor(cur, final, cur.kind === 'clear' ? clearLeft(state, cur) : null) : null;
  if (!title) return null;
  const m = target ? Math.round(Math.hypot(target.x - state.player.pos.x, target.y - state.player.pos.y) * 0.63) : null;
  return { title, detail: m !== null ? `${m} m away. Follow the yellow arrow and the ring on your map.` : 'Look around.' };
}

/**
 * No progress for a while: the mission again, in full, with the way to it. Sooner in a fight step
 * (25 s without one going down), where the ones that count are easy to lose track of; a minute otherwise.
 */
let stuckT = 0, stuckKey = '';
function watchStuck(dt: number): void {
  const cur = currentTask(state);
  const left = cur?.kind === 'clear' ? clearLeft(state, cur) : null;
  const key = state.phase !== 'playing' || !cur || requiredDone(state) ? '' : `${cur.id}:${left}:${cur.got?.filter(Boolean).length ?? 0}`;
  if (key !== stuckKey) { stuckKey = key; stuckT = 0; return; }
  if (!key) return;
  stuckT += dt;
  if (stuckT < (left ? 25 : 60)) return;
  // not in the thick of it: one coming for you close by, and it waits until you are clear
  if (state.zombies.some((z) => (z.action === 'chase' || z.action === 'attack') && Math.hypot(z.pos.x - state.player.pos.x, z.pos.y - state.player.pos.y) < 10)) return;
  stuckT = 0;
  const to = taskTarget(state, cur!), m = Math.round(Math.hypot(to.x - state.player.pos.x, to.y - state.player.pos.y) * 0.63);
  hud.showMission(state, 5, left ? `${left} left. The nearest is ${m} m away: follow the red arrow${m < 35 ? ', or hold your ground: they are coming for you' : ''}.` : `${m} m away. Follow the yellow arrow to the yellow ring on your map.`);
}

/** Open the Talk panel with what this frame had to say; the game holds until it is read. */
function openTalk(objectiveChanged: boolean): void {
  if (mode === 'room') { dialogue.say(convo.splice(0)); return; } // nothing waits for anyone in a room
  if (convo.length === 0 && !objectiveChanged) return;
  if (state.phase !== 'playing') { convo.length = 0; return; }
  const lines = convo.splice(0);
  dialogue.clear();
  controls.enabled = false;
  controls.reset();
  talk.show(lines, objectiveChanged ? nextUp() : null, () => {
    controls.reset();
    controls.enabled = !paused;
    if (objectiveChanged && state.phase === 'playing') hud.showMission(state, 3.5); // what to do now, written out as play resumes
    act({ t: 'grace' }); // a moment to get moving before they come on again
  });
}

/** The night just played, as the server took it: its score and pay, prizes, an invite paid off, a race won or lost. */
function tellRun(up: import('./net/account').Uploaded, r: Race | null): void {
  if (up.id) { lastRunId = up.id; hud.challenge(true); }
  if (up.referral?.welcome) setTimeout(() => hud.toast(`Your invite paid off: +${up.referral!.welcome} ZP welcome bonus, and the friend who sent it got theirs.`, 6000, 'good'), 8800);
  if (up.referral?.beat) setTimeout(() => hud.toast(`You beat the friend who invited you: +${up.referral!.beat} ZP each!`, 6000, 'good'), 13000);
  if (up.score !== undefined) {
    hud.toast(`Score ${up.score.toLocaleString()}${up.bank ? ` · +${up.bank.earned + (up.bank.diamonds ?? 0) + up.bank.ration} ZP${up.bank.diamonds ? ` (${up.bank.diamonds} from diamonds)` : ''}${up.bank.fees ? `, ${up.bank.fees} ZP loan fee` : ''}` : ''}`, 4000, 'good');
    if (up.prizes?.length) { const total = up.prizes.reduce((a, p) => a + p.cents, 0), p0 = up.prizes[0]!; setTimeout(() => hud.toast(`Prize${up.prizes!.length > 1 ? `s from ${up.prizes!.length} boxes` : ''}: ${(total / 100).toFixed(2)} ${p0.symbol} from ${p0.sponsor}! See it on your profile.`, 6000, 'good'), 4200); }
    if (r) setTimeout(() => hud.toast(up.score! > r.score ? `You beat ${r.name}'s ${r.score.toLocaleString()}!` : up.score === r.score ? `Level with ${r.name}: ${r.score.toLocaleString()} each.` : `${r.name} is still ahead: ${r.score.toLocaleString()}. Try again?`, 4500, up.score! > r.score ? 'good' : 'warn'), 4200);
  } else if (!up.replayOk && up.reason) hud.toast(`Not counted: ${notCounted(up.reason)}`, 4500, 'warn');
}
/** A refusal in the player's words (a game kept while the site was updated cannot be checked under the new rules). */
const notCounted = (reason: string): string => /^the game was updated/.test(reason) ? 'it was played on an older version of the game, so it could not be checked' : reason;

/** Ask the server where your last selves are in a city's chapters (kept as they were if it cannot be reached). */
async function askSelves(city: string | undefined): Promise<void> {
  const m = await import('./net/account');
  for (let c = 0; c < chapterCount(city); c++) {
    const slot = selfSlot(city, c), h = await m.lastSelfFromServer(slot);
    if (h !== undefined) serverSelves.set(slot, h);
  }
  saveSelves();
}

/**
 * Keep a finished night (if given) and send every game waiting, oldest first, one at a time: the server checks each with
 * the last selves the ones before it left. Stops at the first that cannot go yet (no connection, the server busy, the
 * sign-in run out) and tries again later: back online, back in the app, the next night's end, the next visit. `ask`: and
 * then (if nothing is left waiting) ask the server where your last selves are in the city on screen.
 */
async function sendGames(now?: { result: RunResult; race: Race | null }, ask = false): Promise<void> {
  const owner = me();
  if (!owner) return;
  const [q, m] = await Promise.all([import('./net/queue'), import('./net/account')]);
  let nowId: string | null = null;
  if (now) {
    nowId = await q.keep(owner, now.result, now.race?.run);
    if (!nowId) { // this device cannot keep it (no IndexedDB): one try, as before
      const up = await m.uploadRun(now.result, now.race?.run);
      if (!('later' in up)) tellRun(up, now.race);
      else hud.toast('No connection, and this browser cannot keep the game to send later: it does not count.', 5000, 'warn');
      return;
    }
    playedHere.set(nowId, now.race);
  }
  const job = sendChain.then(async () => {
    let late = 0, best = 0, zp = 0, refused = 0, why = '', stopped: string | undefined, city: string | undefined, sent = 0;
    for (;;) {
      const next = (await q.waiting(owner))[0];
      if (!next) break;
      if (sent >= 5) await new Promise((r) => setTimeout(r, 5200)); // the server takes a few at once, then about one in five seconds
      const up = await m.uploadRun(next.result, next.race);
      if ('later' in up) { stopped = up.reason ?? ''; break; }
      await q.drop(next.id);
      sent++; city = next.result.replay.city;
      if (playedHere.has(next.id)) { tellRun(up, playedHere.get(next.id) ?? null); playedHere.delete(next.id); continue; }
      if (up.replayOk && up.score !== undefined) { late++; best = Math.max(best, up.score); zp += up.bank ? up.bank.earned + (up.bank.diamonds ?? 0) + up.bank.ration : 0; }
      else { refused++; why = notCounted(up.reason ?? 'it could not be checked'); }
    }
    if (late) hud.toast(`${late} game${late > 1 ? 's' : ''} played offline sent: best score ${best.toLocaleString()}${zp ? ` · +${zp} ZP` : ''}`, 5000, 'good');
    if (refused) setTimeout(() => hud.toast(`${refused} game${refused > 1 ? 's' : ''} played offline not counted: ${why}`, 5000, 'warn'), late ? 5200 : 0);
    if (stopped !== undefined && nowId && playedHere.has(nowId)) {
      hud.toast(stopped ? `${stopped} Your game is kept on this phone and goes up once you do.` : 'No connection. Your game is kept on this phone and will be sent when you are back online.', 5500);
    }
    // all in: the server's word on your last selves is whole again (and right for the cities just played)
    // (only then: with games still waiting, the server's word is behind what was played, and the device's is right)
    if (stopped === undefined && (sent || ask)) { if (sent) await askSelves(city); if (!sent || city !== state.city) await askSelves(state.city); }
  });
  sendChain = job.catch(() => { /* tried again next time */ });
  await job;
}

/** Down the subway stairs and up into the next district. */
function advance(): void {
  const bonus = chapterBonus(state);
  nightEnds.push(endOf(state));
  begin(fresh((husk) => nextChapter(state, husk), state.chapter + 1), false);
  if (bonus > 0) hud.toast(`+${bonus} diamonds for time to spare`, 1800, 'good');
}

function startPlay(): void {
  mode = 'play';
  hud.cinema(false);
  if (state.chapter !== 0) return;
  // the first few runs: which weapon is in hand, and that SWAP changes it (more than one, as bought ones are)
  const a = state.arsenal, tips = Number(localStorage.getItem('zp.swaptips') ?? '0');
  if (a.weapon && a.owned.length > 1 && tips < 3) {
    localStorage.setItem('zp.swaptips', String(tips + 1));
    hud.toast(`${WEAPON_NAMES[a.weapon]} in hand. You have ${a.owned.length} weapons: SWAP${touch ? '' : ' (Q)'} changes them.`, 5000);
  } else if (carried?.length) hud.toast(`You carry: ${carried.join(', ')}`, 4500); // what the armoury sent you in with
}

/** Send a friend this night to race: the phone's share sheet, or WhatsApp where there is none. */
async function shareChallenge(id: string, s: GameState): Promise<void> {
  const url = `${location.origin}/play?race=${id}`;
  const text = `${s.phase === 'won' ? 'I got out of the city in Zombie Plague.' : `I made it to chapter ${s.chapter + 1} in Zombie Plague.`} Race my ghost and beat my score. New here? Sign in free and play ${REFERRAL.games} games for ${REFERRAL.welcome} ZP:`;
  try { if (navigator.share) { await navigator.share({ title: 'Zombie Plague', text, url }); return; } } catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return; }
  window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, '_blank', 'noopener');
}

/** Where the ghost is now: along its route for this chapter, a step at a time like yours; it fades where its chapter ended. */
function raceTick(dt: number): void {
  const pts = mode === 'play' ? race?.chapters[state.chapter] : undefined;
  if (!pts?.length) { view.ghostAt(null, 0, dt); cityMap.ghost = null; return; }
  const f = Math.max(0, (raceSteps - 1) / GHOST_EVERY), i = Math.min(Math.floor(f), pts.length - 1), j = Math.min(i + 1, pts.length - 1), u = f - Math.floor(f);
  const a = pts[i]!, b = pts[j]!, p = { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
  const over = f - (pts.length - 1); // seconds/4 past its route's end
  const alpha = over <= 0 ? 1 : Math.max(0, 1 - over / 8);
  view.ghostAt(p, alpha, dt);
  cityMap.ghost = alpha > 0 ? p : null;
}

function finish(): void {
  mode = 'ending';
  hud.cinema(true);
  dialogue.clear();
  // out of a city (not the guided night): the next one opens
  if (state.phase === 'won' && !trainingNight) {
    const id = state.city ?? FIRST_CITY, after = nextCity(id);
    if (markCityDone(id) && after) { pickCity(after.id); setTimeout(() => hud.toast(`${after.name} is open, and harder. It is next in your campaign.`, 6000, 'good'), 2500); }
  }
  const result: RunResult = {
    seed: state.night,
    chapter: state.chapter,
    outcome: state.phase === 'won' ? 'won' : 'lost',
    lossReason: state.lossReason,
    secondsLeft: state.remaining,
    timeLimit: state.timeLimit,
    optionalDone: state.tasks.filter((t) => !t.required && t.done).length,
    replay: rec.log(),
  };
  void noopProgress.saveRun(anonymousSession, result);
  // (the guided night and story nights are not sent: one's clock was held, the other's rules are gentler)
  if (!trainingNight && !state.story && me()) {
    applyNight(state.city, [...nightEnds, endOf(state)]);
    void sendGames({ result, race });
  }
  hud.challenge(false); // until the server has it
  // gone down on foot: the film of what gets up, then the ending over that face
  if (GameView.turns(state)) hud.playFilm(() => hud.showEnd(state), () => sound?.turned());
  else hud.showEnd(state);
}

const task = (id: TaskId): Task | undefined => state.tasks.find((t) => t.id === id);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A puzzle page (loaded the first time one is needed). The game waits while it is open; the answer is
 * checked by the core, and whatever that sets off is told like any other moment. */
async function openPuzzle(t: Task): Promise<void> {
  paused = true;
  controls.enabled = false;
  const { showPuzzle } = await import('./ui/puzzle');
  showPuzzle(t, {
    solve: (answer) => {
      const ok = act({ t: 'solve', id: t.id, answer });
      const happened = state.events.splice(0); // outside step(): pass them on by hand
      pending.push(...happened);
      if (ok) narrate(happened);
      else hud.toast('That is not it.');
      return ok;
    },
    close: () => { paused = cityMap.open || storeOpen(); controls.reset(); controls.enabled = !paused && !talk.open; },
  });
}

/** Story beats driven by what happened this frame. */
function narrate(events: readonly GameEvent[]): void {
  let forceNext = false;
  for (const e of events) {
    switch (e.type) {
      case 'part-taken':
        hud.toast(`${cap(stepDef(e.id).parts?.name ?? 'piece')} ${e.got} of ${e.of}`);
        if (e.got === e.of) { const t = task(e.id); if (t) convo.push(...partsReady(t)); forceNext = true; }
        break;
      case 'escort-behind': dialogue.say(escortBehind(currentTask(state))); break;
      case 'puzzle-open': { const t = task(e.id); if (t) openPuzzle(t); break; }
      case 'puzzle-wrong': hud.toast('That is not it.'); break;
      case 'clear-start': hud.showMission(state, 5); hud.toast(`${e.count} of them, and they've seen you. Fight!`, 2600, 'danger'); view.shake(0.4); break;
      case 'flare-lit': hud.toast('The flare is pulling them in. Keep away from it.', 1800, 'warn'); break;
      case 'horde': hud.toast('They heard that. Here they come!', 1800, 'danger'); view.shake(0.6); break;
      case 'task-done': { const t = task(e.id); if (t) convo.push(...doneFor(t, finalChapter(state))); break; }
      case 'tier-up': dialogue.say(tierLines(e.tier)); view.shake(0.5); break;
      case 'safehouse-locked':
        dialogue.say(exitLocked(state.tasks.filter((t) => t.required && !t.done).map((t) => shortName(t)), finalChapter(state)));
        break;
      case 'task-locked':
        dialogue.say(lockedTask(e.needs.flatMap((id) => { const t = task(id); return t ? [shortName(t)] : []; })));
        break;
      case 'zombie-attack': {
        const z = state.zombies.find((q) => q.id === e.id);
        if (z && Math.hypot(z.pos.x - state.player.pos.x, z.pos.y - state.player.pos.y) < 3) { view.shake(0.35); hud.hurt(); }
        break;
      }
      case 'lost':
        if (e.reason === 'caught') { view.shake(1.2); hud.hurt(); }
        if ((e.reason === 'caught' || e.reason === 'time') && !trainingNight && !state.story) rememberSelf(state); // you will be here next time
        break;
      case 'player-hit': hud.hurt(); view.shake(0.4); break;
      case 'bitten': if (e.seconds > 0.5) { hud.surge(); hud.toast(`Bitten. The infection jumps ${Math.round(e.seconds)} seconds.`, 2400, 'danger'); } break;
      case 'light': hud.toast(e.on ? 'Light on' : 'Light off: they see less of you', 1200); if (!e.on) once('light'); break;
      // the new moves: said plainly the first time each night, briefly after that
      case 'crouch': { const first = e.on && tell('crouch'); hud.toast(e.on ? (first ? 'Crouched: slow and quiet, and they have to be much closer to spot you' : 'Crouched') : 'Standing', first ? 3200 : 1100); }; break;
      case 'hide': { const first = e.on && tell('hide'); hud.toast(e.on ? (first ? 'Hidden. Only the ones that saw you go in will come. Push the stick or press Use to come out' : 'Hidden') : 'Out of hiding', first ? 3200 : 1200); }; break;
      case 'climbed': { const first = e.up && tell('roof'); hud.toast(e.up ? (first ? 'On the roof. Most of them cannot follow you up, but runners and stalkers climb' : 'On the roof') : 'Back on the street', first ? 3600 : 1200); }; break;
      case 'zombie-climbed': if (e.up) { hud.toast('One is coming over the edge!', 1800, 'danger'); view.shake(0.3); } break;
      case 'omen': once('omen'); break;
      case 'halved': once('halved'); break;
      case 'grabbed': hud.toast('It has your leg! Kill it or drag it with you.', 1800, 'danger'); view.shake(0.3); break;
      case 'burst': hud.toast('They are coming up out of the ground!', 1800, 'danger'); view.shake(0.5); break;
      case 'dormant-wake': view.shake(0.35); once('dormant'); break;
      case 'scream': hud.toast(e.count > 0 ? `A screamer! ${e.count} more know where you are.` : 'A screamer!', 1800, 'danger'); view.shake(0.5); once('scream'); break;
      case 'cough':
        if (e.who) { hud.toast(`${e.who} is coughing.`, 1800, 'warn'); once('cough', true); }
        else if (!told.has('own-cough')) { told.add('own-cough'); hud.toast('You cough. Anything close heard that.'); }
        break;
      case 'checked': hud.toast(e.bitten ? `${e.name} is bitten. Leave them here (LEAVE), or they turn beside you.` : `${e.name} is clean.`); if (e.bitten) view.shake(0.3); break;
      case 'left-behind': dialogue.say([{ who: e.name, text: 'Please. Not here. Don\'t leave me here.' }, { who: hero(), text: 'I\'m sorry.' }]); break;
      case 'escort-turned':
        if (e.where === 'street') { hud.toast(`${e.name} has turned! Put them down before they reach the others.`); view.shake(0.8); }
        else if (e.where === 'left') hud.toast(`Somewhere behind you, ${e.name} has turned.`);
        break;
      case 'husk-down': rememberSelf(null); hud.toast('It was carrying what you carried. Take it back.'); break;
      case 'block-fallen': if (!told.has('spread')) { told.add('spread'); hud.toast('Another block has fallen. Your map shows them in red.'); } break;
      case 'pickup':
        hud.toast(e.kind === 'ammo' ? `+${e.amount} ammo`
          : e.kind === 'bottles' ? `+${e.amount} bottles: throw one (G) to draw them away`
            : e.kind === 'jerrycan' ? 'Jerrycan: fill up a car (stand by it, REFUEL)'
              : e.kind === 'antiviral' ? (e.amount > 0 ? `Antiviral dose: the infection held back ${e.amount} s` : 'Antiviral dose: nothing to hold back yet')
              : e.kind === 'sponsor' ? `A prize box${liveSponsor ? ` from ${liveSponsor.name}` : ''}! What it holds is yours once the game is checked`
              : e.kind === 'vest' || e.kind === 'helmet' ? `${GEAR[e.kind].name}: takes part of every hit`
                : state.arsenal.weapon === e.kind ? `${WEAPON_NAMES[e.kind]}: in your hand` : `${WEAPON_NAMES[e.kind]} added to your arsenal. SWAP to use it.`);
        break;
      case 'crate-opened': { // what was in it, all at once; and what stays in it for later, and why
        const name = (it: CrateItem) => it === 'medkit' ? 'a medkit' : it === 'supplies' ? '+25 diamonds' : it === 'ammo' ? 'ammo' : it === 'bottles' ? 'bottles'
          : it === 'jerrycan' ? 'a jerrycan' : it === 'antiviral' ? 'an antiviral dose' : it === 'vest' || it === 'helmet' ? `a ${GEAR[it].name.toLowerCase()}` : isWeaponKind(it) ? `a ${WEAPON_NAMES[it].toLowerCase()}` : '';
        const why = (it: CrateItem) => it === 'medkit' ? 'a medkit (you are not hurt)' : `a ${GEAR[it as 'vest'].name.toLowerCase()} (yours is still good)`;
        const gun = e.took.find((it): it is WeaponKind => isWeaponKind(it) && state.arsenal.weapon !== it);
        const took = e.took.map(name).filter(Boolean);
        hud.toast(`${took.length ? `In the box: ${took.join(', ')}.` : 'Nothing you can use yet.'}${e.left.length ? ` Left in it for later: ${e.left.map(why).join(', ')}.` : ''}${gun ? ` SWAP to use the ${WEAPON_NAMES[gun].toLowerCase()}.` : ''}`, 4200);
        break;
      }
      case 'vehicle-enter': {
        swarmTold = false;
        const v = state.vehicles.find((x) => x.id === e.id);
        const bike = v?.kind === 'bike';
        if (v && !warned.has(bike ? 'bike' : 'car')) { warned.add(bike ? 'bike' : 'car'); convo.push(...vehicleLines(bike)); }
        hud.toast(v && v.fuel < 0.15 ? 'Almost no fuel. Find a jerrycan or the gas station.' : 'Drive with the stick. The engine draws them in.');
        break;
      }
      case 'latched': hud.toast(e.count > 1 ? `${e.count} hanging on! Speed up to shake them off.` : 'One grabbed hold! Speed up to shake it off.'); view.shake(0.3); break;
      case 'guarded': hud.toast(`${e.count} of them are standing over it. Thin them out or slip past.`); break;
      case 'no-room': hud.toast(`${e.need} of them and room for ${e.seats}. Find a bigger car.`); break;
      case 'swarm': if (!swarmTold) { swarmTold = true; hud.toast('The engine! They are pouring out of the side streets.'); } break;
      case 'escort-danger': hud.toast(`They're on ${e.name}! Get between them.`); break;
      case 'chase': hud.toast(`They have your scent. Run for ${finalChapter(state) ? 'the helicopter' : chapterInfo().way}!`); view.shake(0.5); break;
      case 'vehicle-breached': hud.toast('The glass is gone. They can reach you! Shake them off or get out.'); view.shake(0.6); break;
      case 'out-of-fuel': hud.toast('Out of fuel. It rolls to a stop.'); break;
      case 'refueled': hud.toast(e.from === 'pump' ? 'Filling up at the pump...' : 'Refuelled.'); break;
      case 'seat-unearned': hud.toast('The exit is open, but not to you: you did none of the steps. Do one, or take a seat some other way.', 5000); break;
      case 'loot-taken': {
        const what = [...e.items, ...(e.funds ? [`${e.funds} funds`] : [])];
        hud.toast(what.length ? `Their arsenal is yours: ${what.join(', ')}. SWAP to change weapon.` : 'Their arsenal: nothing you could use');
        break;
      }
      case 'house-searched':
        hud.toast(`${e.loot === 'antiviral' ? 'An antiviral dose: the infection held back' : e.loot === 'medkit' ? 'First aid: +health' : e.loot === 'supplies' ? 'Diamonds in a drawer: +25' : e.loot === 'ammo' ? 'A box of rounds' : e.loot === 'bottles' ? 'Empty bottles' : e.loot === 'vest' || e.loot === 'helmet' ? `A ${GEAR[e.loot].name.toLowerCase()}, still good` : 'Nothing worth taking'}${e.ambush ? '. Something moves inside!' : ''}`);
        if (e.ambush) view.shake(0.4);
        break;
      case 'alarm-start': hud.toast('Car alarm! Everything nearby is heading for it.'); break;
      case 'survivor-asked': {
        const v = state.survivors.find((x) => x.id === e.id);
        if (v) { if (e.first) convo.push(...survivorLines(v, 'asked')); else dialogue.say(survivorLines(v, 'reminder')); }
        break;
      }
      case 'survivor-ready': { const v = state.survivors.find((x) => x.id === e.id); if (v) dialogue.say(survivorLines(v, 'ready')); break; }
      case 'fetched': { const v = state.survivors.find((x) => x.id === e.id); if (v) dialogue.say(survivorLines(v, 'fetched')); break; }
      case 'survivor-done': { const v = state.survivors.find((x) => x.id === e.id); if (v) convo.push(...survivorLines(v, 'done', e.reward)); break; }
      case 'gear-broken': hud.toast(`Your ${e.gear} is torn apart. Buy another at a weapon store.`); break;
      case 'chapter-cleared': hud.toast(({ gate: 'Through the gate and away...', manhole: 'Down the ladder, into the sewer...', boat: 'Into the boat. Hold on...', heli: 'Up and away...', subway: 'Down the stairs, into the dark...' } as const)[chapterInfo().exit ?? 'subway']); break;
      case 'vehicle-wrecked': hud.toast('The engine dies. Get out!'); view.shake(0.8); break;
      case 'empty': {
        // a dry gun: put the baton (or next weapon) in hand, and say where rounds are
        const have = state.arsenal.owned.length > 1;
        if (have) controls.queueSwap();
        const pp = state.player.pos;
        const near = [...state.stores].sort((a, b) => Math.hypot(a.pos.x - pp.x, a.pos.y - pp.y) - Math.hypot(b.pos.x - pp.x, b.pos.y - pp.y))[0];
        const where = near ? ` The nearest weapon store (red $ on the map) is about ${Math.round(Math.hypot(near.pos.x - pp.x, near.pos.y - pp.y) * 0.63)} m away.` : '';
        hud.toast(`${WEAPON_NAMES[e.weapon]} is empty.${have ? ' Switched weapon.' : ''}${where}`, 5000);
        break;
      }
      case 'store-open': {
        const st = state.stores.find((x) => x.id === e.id);
        if (!st) break;
        paused = true;
        controls.enabled = false;
        const shown = state;
        void (async () => {
          if (!storePage) { const { StorePage: Page } = await import('./ui/store'); storePage = new Page((t) => hud.toast(t), act); }
          if (state !== shown || state.phase !== 'playing') { paused = cityMap.open; controls.enabled = !paused; return; }
          storePage.show(state, st, () => { paused = cityMap.open; controls.enabled = !paused; });
        })();
        break;
      }
      default: break;
    }
  }
  // first sight of the things worth a word: a red X, a fallen block, a stalker in your light, your last self
  if (state.phase === 'playing') {
    const p = state.player.pos, close = (q: { x: number; y: number }, r: number) => Math.hypot(q.x - p.x, q.y - p.y) < r;
    if (!told.has('mark') && state.houses.some((h) => h.mark === 'infected' && !h.searched && close(h.pos, 6))) once('mark');
    if (!told.has('fallen') && state.inFallen) { hud.toast('This block has fallen.'); once('fallen'); }
    if (!told.has('stalker') && state.zombies.some((z) => z.frozen && close(z.pos, 13))) { hud.toast('Stalker: frozen in your light. Keep it lit, or put it down', 5000); once('stalker'); }
    for (const k of ['crawler', 'lasher'] as const) if (!told.has(k) && state.zombies.some((z) => z.kind === k && z.action !== 'dead' && close(z.pos, 9))) once(k);
    if (!told.has('husk') && state.zombies.some((z) => z.husk && z.action !== 'dead' && close(z.pos, 14))) once('husk');
  }
  let changed = forceNext;
  const curTask = currentTask(state);
  const cur = curTask?.id ?? null;
  if (cur !== lastTaskId) {
    lastTaskId = cur;
    changed = true;
    if (curTask) convo.push(...briefFor(curTask, finalChapter(state)));
  }
  const ready = requiredDone(state);
  if (ready && !wasReady) { convo.push(...exitOpen(finalChapter(state))); changed = true; }
  wasReady = ready;
  openTalk(changed);
}

let last = performance.now();
let acc = 0;
const pending: GameEvent[] = [];
let frames = 0, fpsT = 0, fps = 0, stepMs = 0, renderMs = 0;
const debugEl = $('debug');

let miniTick = 0;

/**
 * One frame, kept alive: if drawing or stepping throws, the next frame is still asked for (a frame that throws once
 * is a hiccup; one that stopped the loop froze the game on its last picture, controls and all). Said to the server.
 */
let frameErrors = 0;
function frame(now: number): void {
  try { frameOnce(now); } catch (e) {
    report(e, `frame:${mode}`);
    if (++frameErrors === 3) hud.toast('Something went wrong drawing the game on this device. It has been reported.', 5000, 'warn');
    requestAnimationFrame(frame);
  }
}
function frameOnce(now: number): void {
  if (splashOn()) { last = now; requestAnimationFrame(frame); return; } // nothing to draw under the cold open
  // Draw only as often as it is worth: under the site (which covers it) twice a second, a held
  // story moment or the store is still (20/s), phones run at 30/s; a computer plays at the screen's
  // rate. The sim's fixed step does not care: it catches up on the time between frames.
  const still = (paused && !cityMap.open) || talk.open;
  const gap = mode === 'title' ? 500 : still ? 48 : fps30 ? 31 : 0;
  if (gap && now - last < gap) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  const t0 = performance.now();
  if (mode === 'play' && !paused && !talk.open && !upright()) {
    acc += dt;
    let n = 0;
    while (acc >= SIM_DT && n < MAX_STEPS_PER_FRAME) {
      const input = quantize(controls.read());
      step(state, input, SIM_DT);
      rec.step(input);
      raceSteps++;
      pending.push(...state.events); // step() clears events, so collect them across sub-steps
      acc -= SIM_DT;
      n++;
    }
    if (n === MAX_STEPS_PER_FRAME) acc = 0;
    guestTick(dt);
    coach?.update(state, pending, dt);
    narrate(pending);
    if (!coach?.active) watchStuck(dt);
    paT -= dt;
    if (paT <= 0 && state.phase === 'playing') { paT = 55 + Math.random() * 35; sound?.pa(); dialogue.say(paLine(paN++)); }
    if (state.phase !== 'playing' && endTimer < 0) {
      // let the moment play out before the ending card
      // won and cleared play out a scene first: met and checked by the soldiers, aboard, lifting off;
      // or walking down into the subway
      // a lost night on foot plays the going down: you fall, they feed, you lie still (the film of the rest follows)
      endTimer = state.phase === 'won' || state.phase === 'cleared' || GameView.turns(state) ? 30 : state.lossReason !== 'time' ? 2.6 : 1.2; // a scene ends when it has played
      if (state.phase === 'cleared' || state.phase === 'won') hud.cinema(true);
      if (GameView.turns(state)) hud.preloadFilm();
    }
  } else if (mode === 'room') {
    acc = 0;
    pending.push(...roomDriver!.frame(dt)); // the server runs the room: this draws it, walks you, and passes on what happened
    guestTick(dt);
    narrate(pending);
  } else {
    acc = 0;
  }
  if (endTimer >= 0 && mode === 'play') {
    // the scene has played out: fade to black into the next district, or straight to the ending
    if (endTimer > 1 && view.outroDone()) { endTimer = state.phase === 'cleared' ? 0.6 : state.phase === 'lost' ? 0.5 : 0.3; if (state.phase === 'cleared') document.body.classList.add('fade'); }
    endTimer -= dt;
    if (endTimer < 0) { if (state.phase === 'cleared') advance(); else finish(); }
  }
  stepMs = stepMs * 0.9 + (performance.now() - t0) * 0.1;

  // the camera eases from the wide establishing shot to gameplay
  const wantCine = mode === 'title' ? 0 : mode === 'intro' ? 0.35 : 1;
  view.cinematic += (wantCine - view.cinematic) * (1 - Math.exp(-(mode === 'intro' ? 0.25 : 1.2) * dt));

  dialogue.update(dt);
  talk.update(dt);
  hud.update(state, view);
  sound?.update(state, pending, dt, (x, y) => view.screenX({ x, y }), mode === 'play' && (paused || talk.open || upright()));
  view.react(state, pending);
  pending.length = 0;
  raceTick(dt);
  if ((mode === 'play' || mode === 'room') && (still || miniTick++ % 3 === 0)) cityMap.drawMini(state);
  if (mode === 'play' && !still && !paused) quality.tick(dt); else quality.reset(); // the minimap at 20/s is plenty
  cityMap.drawFull(state);

  const t1 = performance.now();
  view.render(state, dt);
  renderMs = renderMs * 0.9 + (performance.now() - t1) * 0.1;

  if (debug) {
    frames++;
    fpsT += dt;
    if (fpsT >= 0.5) { fps = frames / fpsT; frames = 0; fpsT = 0; }
    const i = view.renderer.info;
    debugEl.textContent =
      `fps ${fps.toFixed(0)}  sim ${stepMs.toFixed(2)}ms  render(cpu) ${renderMs.toFixed(2)}ms\n` +
      `calls ${i.render.calls}  tris ${i.render.triangles}  geoms ${i.memory.geometries}  tex ${i.memory.textures}\n` +
      `seed ${state.seed}  tier ${state.tier}  zombies ${state.zombies.length}  mode ${mode}`;
  }
  requestAnimationFrame(frame);
}
watchErrors();
requestAnimationFrame(frame);
