// Task content: what each step is called, what is said, what it looks like, and which mechanic it
// uses. The mechanics are code (hold, collect, puzzle, clear, plus effects); everything else is data in
// web/public/content/tasks.json, so new steps are written, not programmed. A backend can later serve the
// same file (and choose per night); the version goes into every run so a replay uses the same content.

import type { Theme } from './types';

/** How a step plays. */
export type Archetype =
  | 'hold' // stand at it for a moment (take it, start it, give it)
  | 'collect' // find `parts.count` pieces scattered nearby, then stand at it to fit them
  | 'puzzle' // a puzzle page (after collecting pieces, if it has any)
  | 'clear'; // kill the infected that come for you there

/** What finishing a step does. */
export type Effect = 'reveal-exit' | 'escort-start' | 'escort-end' | 'lure' | 'horde';
export type PuzzleKind = 'tiles' | 'keypad' | 'wires';
export type Skin = 'humanMaleA' | 'humanFemaleA';

export interface StepText {
  objective: string; // the HUD line while it is current
  short: string; // two or three words, for lists
  brief: string[]; // "Speaker|line" when it comes up
  done: string[]; // "Speaker|line" when it is done
}

export interface StepDef extends StepText {
  id: string;
  kind: Archetype;
  verb: string; // the Use button
  seconds?: number; // standing time (hold, collect's fitting)
  effect?: Effect;
  /** Someone has to be with you (escort-end). */
  needsEscort?: boolean;
  escort?: { name: string; skin: Skin; scale?: number; behind: string; party?: Array<{ name: string; skin: Skin; scale?: number }> };
  parts?: { count: number; item: string; name: string; objective: string; fit: string; ready: string };
  puzzle?: PuzzleKind;
  clear?: number;
  /** The scenery and people there (a preset in the renderer), and the thing you take, if any. */
  scene: string;
  item?: string;
  /** Different words in the last chapter (the map shows the landing zone, not a tunnel). */
  final?: Partial<StepText>;
  /** It happens at someone's door: placed against a real building, the door in its wall. */
  door?: boolean;
  /** On a group's first step (content v6 on): the only districts it is dealt in. A district some groups name deals from
   * those alone; any other deals from the groups that name none (the town jobs never come up in the woods). */
  themes?: Theme[];
  /** Other words in a district unlike a town's (the map is in the ranger's truck in the woods, not a police car). */
  themed?: Partial<Record<Theme, Partial<StepText>>>;
  /** Optional detours only. */
  timeCost?: number;
  reward?: 'speed' | 'calm' | 'funds';
}

export interface Ending { title: string; text: string }

/** A chapter's night: fog and sky colours, the moon, the street lamps, how far you see (1 = normal). */
export interface Light { fog: string; sky: string; ground: string; moon: string; lamp: string; haze: number }

/** How a chapter is left: stairs down to the subway, the army gate, a manhole, a speedboat, or (the last) the helicopter. */
export type ExitKind = 'subway' | 'gate' | 'heli' | 'manhole' | 'boat';

/** One chapter of a city: its title card, the part of the city it is in, how you leave it, and its light. */
export interface ChapterDef {
  card: string;
  sub: string;
  theme?: Theme;
  exit?: ExitKind;
  way?: string;
  light?: Light;
  /** How many missions (step groups) it deals before the map step (default 2): chapters need not match. */
  steps?: number;
  /** Said as you arrive in it (chapters after the first); absent: the city's own arrive lines. */
  arrive?: string[];
  /** How hard it is, 0 (the first district) up to MAX_DEPTH: the per-chapter tuning it takes. Absent: spread evenly
   * over 0 to 2 across the city's chapters (as the first cities are); later cities set it to go deeper. */
  depth?: number;
}

/** A city: its own intro and its own run of chapters. The first is open to everyone; each next one opens once the one
 * before it has been got out of. */
export interface CityDef {
  id: string;
  name: string;
  /** One line for the city picker. */
  blurb: string;
  intro: { card: string; sub: string; lines: string[] };
  chapters: ChapterDef[];
  arrive: { other: string[]; final: string[] };
  /** The ending when you get out, if the city has its own. */
  won?: Ending;
  /** How much harder than Port Halden it is, 0 to MAX_THREAT (content v4 on): more runners, bigger waves, more guards, on top
   * of each chapter's own depth. Each city opens after the one before, so the nights get harder as you go. */
  threat?: number;
}

/** The story around the steps: the intro, chapter cards, radio calls as it gets worse, endings. */
export interface Story {
  /** Content before v3: the one city's intro, chapters and arrive lines (v3 keeps them in `cities`). */
  intro?: CityDef['intro'];
  chapters?: ChapterDef[];
  arrive?: CityDef['arrive'];
  tier: string[][];
  /** Said the first time you get in a car, or on a bike, in a run: what the engine does. */
  vehicle?: { car: string[]; bike: string[] };
  /** The quarantine loudspeakers' announcements, "Loudspeaker|line". */
  pa?: string[];
  /** Lines said the first time something happens in a night, by key. */
  hints?: Record<string, string[]>;
  endings: { won: Ending; caught: Ending; time: Ending; sealed: Ending; infected?: Ending; carrier?: Ending };
}

export interface Content {
  version: number;
  story: Story;
  /** The cities, in the order they open (v3 on; before that, the story's one city). */
  cities?: CityDef[];
  /** Each group is one or more steps done in order (each needs the one before). */
  groups: StepDef[][];
  /** Always the last step of a chapter: it shows the way out. */
  map: StepDef;
  optional: StepDef[];
}

let current: Content | null = null;
const index = new Map<string, StepDef>();

/** Install the content (the game fetches it at start; tests read the file). Checks it first. */
export function setContent(c: Content): void {
  const problems = validate(c);
  if (problems.length) throw new Error(`task content: ${problems.join('; ')}`);
  current = c;
  index.clear();
  for (const d of [...c.groups.flat(), c.map, ...c.optional]) index.set(d.id, d);
}

/** The city every night was in before there were more: its id is what a log without a city means. */
export const FIRST_CITY = 'halden';

/** Every city in the content, in the order they open. */
export function cities(c: Content = content()): CityDef[] {
  if (c.cities?.length) return c.cities;
  const st = c.story;
  return [{ id: FIRST_CITY, name: 'Port Halden', blurb: '', intro: st.intro!, chapters: st.chapters!, arrive: st.arrive! }];
}

/** A city by id (an unknown or missing id is the first city). */
export function cityDef(id: string | undefined = cityNow): CityDef {
  const all = cities();
  return all.find((x) => x.id === id) ?? all[0]!;
}

/** Where a city's chapter keeps your last self (Port Halden's chapters are 0, 1, 2 as they always were; each later
 * city has its own eight). */
export function selfSlot(city: string | undefined, chapter: number): number {
  return slotOf(Math.max(0, cities().findIndex((x) => x.id === (city ?? FIRST_CITY))), chapter);
}

/** The slot of the city at `index` in the content, chapter `chapter`. The first eight chapters of every city keep the
 * slots they have always had (index * 8 + chapter, saved on the server since cities began); a chapter past the eighth
 * goes in a range of its own from EXTRA_SLOTS, so the old ones never move (room for 125 cities before they would meet). */
export const EXTRA_SLOTS = 1000;
export const SLOT_MAX = EXTRA_SLOTS + 125 * 16;
export function slotOf(index: number, chapter: number): number {
  return chapter < 8 ? index * 8 + chapter : EXTRA_SLOTS + index * (MAX_CHAPTERS - 8) + (chapter - 8);
}

/** How many chapters a city has. */
export function chapterCount(city?: string): number { return cityDef(city).chapters.length; }

/** The deepest a chapter can be, and the most threat a city can carry: the tuning tables in config.ts hold one entry
 * per depth, 0 to MAX_DEPTH (0 to 2 are the first cities' chapters; 3 on are there for the cities to come). */
export const MAX_DEPTH = 5;
export const MAX_THREAT = 5;

/** How hard a chapter of a city is, 0 to MAX_DEPTH (Port Halden's three chapters are 0, 1, 2). */
export function chapterDepth(chapter: number, city?: string): number {
  const ch = cityDef(city).chapters, n = ch.length;
  const set = ch[chapter]?.depth;
  if (set !== undefined) return Math.max(0, Math.min(MAX_DEPTH, set));
  return n <= 1 ? 0 : Math.min(2, Math.round((Math.min(chapter, n - 1) * 2) / (n - 1)));
}

/** How much harder than Port Halden a city is, 0 to MAX_THREAT. */
export function cityThreat(city?: string): number { return Math.max(0, Math.min(MAX_THREAT, cityDef(city).threat ?? 0)); }

/** How many missions a chapter deals, and how many the chapters before it dealt (where its share of the pool starts). */
export function chapterSteps(chapter: number, city?: string): { count: number; before: number } {
  const ch = cityDef(city).chapters;
  const n = (k: number) => ch[k]?.steps ?? 2;
  let before = 0;
  for (let k = 0; k < chapter; k++) before += n(k);
  return { count: n(chapter), before };
}

let chapterNow = 0;
let cityNow: string = FIRST_CITY;
/** The chapter being played (for words like {way}: how you leave it). */
export function setChapter(n: number): void { chapterNow = n; }
/** The city being played (for its chapter cards, intro and words). */
export function setCity(id: string | undefined): void { cityNow = cityDef(id).id; }
export function currentCity(): string { return cityNow; }
export function chapterInfo(n = chapterNow, city: string = cityNow): Partial<ChapterDef> {
  return cityDef(city).chapters[n] ?? {};
}

export function content(): Content {
  if (!current) throw new Error('task content not loaded');
  return current;
}

export function stepDef(id: string): StepDef {
  const d = index.get(id.split('@')[0]!); // a room's steps are the content's, with whose they are after the @
  if (!d) throw new Error(`unknown step ${id}`);
  return d;
}

/** A step's words for this chapter, with its values filled in ({code}). */
export function stepText(id: string, final: boolean, vars: Record<string, string> = {}): StepText {
  const d = stepDef(id);
  const here = chapterInfo().theme;
  const t0 = final && d.final ? { ...d, ...d.final } : d;
  const t = here && d.themed?.[here] ? { ...t0, ...d.themed[here] } : t0;
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? (k === 'way' ? chapterInfo().way : undefined) ?? m);
  return { objective: fill(t.objective), short: fill(t.short), brief: t.brief.map(fill), done: t.done.map(fill) };
}

const ARCHETYPES: Archetype[] = ['hold', 'collect', 'puzzle', 'clear'];
const EFFECTS: Effect[] = ['reveal-exit', 'escort-start', 'escort-end', 'lure', 'horde'];
const PUZZLES: PuzzleKind[] = ['tiles', 'keypad', 'wires'];
const EXITS: ExitKind[] = ['subway', 'gate', 'heli', 'manhole', 'boat'];
/** The most chapters a city may have (a night log holds one entry per chapter, and the server replays each). */
export const MAX_CHAPTERS = 12;

/** Everything wrong with a content file (empty if it is good). */
export function validate(c: Content): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const line = (s: string, where: string) => { if (!/^[^|]+\|[^|]+$/.test(s)) out.push(`${where}: "${s.slice(0, 30)}" is not "Speaker|line"`); };
  const check = (d: StepDef, where: string) => {
    if (!d.id) { out.push(`${where}: no id`); return; }
    if (ids.has(d.id)) out.push(`${d.id}: id used twice`);
    ids.add(d.id);
    if (!ARCHETYPES.includes(d.kind)) out.push(`${d.id}: unknown kind ${d.kind}`);
    if (d.effect && !EFFECTS.includes(d.effect)) out.push(`${d.id}: unknown effect ${d.effect}`);
    if (!d.objective || !d.short || !d.verb || !d.scene) out.push(`${d.id}: needs objective, short, verb, scene`);
    if (!Array.isArray(d.brief) || !Array.isArray(d.done) || d.done.length === 0) out.push(`${d.id}: needs brief and done lines`);
    [...(d.brief ?? []), ...(d.done ?? []), ...(d.final?.brief ?? []), ...(d.final?.done ?? [])].forEach((s) => line(s, d.id));
    if (d.kind === 'collect' && !d.parts) out.push(`${d.id}: a collect step needs parts`);
    if (d.parts && (d.parts.count < 1 || d.parts.count > 5 || !d.parts.item)) out.push(`${d.id}: parts need 1-5 of an item`);
    if (d.parts) line(d.parts.ready, d.id);
    if (d.kind === 'puzzle' && (!d.puzzle || !PUZZLES.includes(d.puzzle))) out.push(`${d.id}: a puzzle step needs a puzzle (${PUZZLES.join(', ')})`);
    if (d.kind === 'clear' && !(d.clear && d.clear > 0 && d.clear <= 8)) out.push(`${d.id}: a clear step needs 1-8 to clear`);
    if (d.effect === 'escort-start' && !d.escort) out.push(`${d.id}: escort-start needs an escort`);
    if (d.escort) line(d.escort.behind, d.id);
    for (const w of Object.values(d.themed ?? {})) [...(w?.brief ?? []), ...(w?.done ?? [])].forEach((s) => line(s, d.id));
  };
  if (!Array.isArray(c.groups) || c.groups.length < 3) out.push('needs at least 3 groups');
  const st = c.story;
  const towns = c.cities?.length ? c.cities : st?.intro ? [{ id: FIRST_CITY, intro: st.intro, chapters: st.chapters, arrive: st.arrive }] as CityDef[] : [];
  if (!towns.length || !Array.isArray(st?.tier) || !st.endings) out.push('the story section is incomplete');
  else {
    [...st.tier.flat(), ...(st.vehicle?.car ?? []), ...(st.vehicle?.bike ?? []),
      ...(st.pa ?? []), ...Object.values(st.hints ?? {}).flat()].forEach((s) => line(s, 'story'));
    for (const k of ['won', 'caught', 'time', 'sealed'] as const) if (!st.endings[k]?.title || !st.endings[k]?.text) out.push(`story: no ${k} ending`);
    const seen = new Set<string>();
    for (const t of towns) {
      if (!t.id || seen.has(t.id)) out.push(`city ${t.id}: needs an id of its own`);
      seen.add(t.id);
      if (!t.intro?.lines?.length || !t.chapters?.length || !t.arrive) { out.push(`city ${t.id}: needs an intro, chapters and arrive lines`); continue; }
      if (t.threat !== undefined && !(t.threat >= 0 && t.threat <= MAX_THREAT)) out.push(`city ${t.id}: threat 0-${MAX_THREAT}`);
      if (t.chapters.length > MAX_CHAPTERS) out.push(`city ${t.id}: at most ${MAX_CHAPTERS} chapters`);
      [...t.intro.lines, ...t.arrive.other, ...t.arrive.final, ...t.chapters.flatMap((ch) => ch.arrive ?? [])].forEach((s) => line(s, t.id));
      t.chapters.forEach((ch, i) => {
        if (ch.steps !== undefined && !(Number.isInteger(ch.steps) && ch.steps >= 1 && ch.steps <= 4)) out.push(`city ${t.id} chapter ${i + 1}: 1-4 steps`);
        if (ch.depth !== undefined && !(Number.isInteger(ch.depth) && ch.depth >= 0 && ch.depth <= MAX_DEPTH)) out.push(`city ${t.id} chapter ${i + 1}: depth 0-${MAX_DEPTH}`);
        if (ch.exit && !EXITS.includes(ch.exit)) out.push(`city ${t.id} chapter ${i + 1}: unknown exit ${ch.exit}`);
      });
    }
  }
  c.groups?.forEach((g, i) => {
    if (!Array.isArray(g) || g.length === 0) out.push(`group ${i} is empty`);
    g.forEach((d) => check(d, `group ${i}`));
    if (g.slice(1).some((d) => d.themes)) out.push(`group ${i}: only its first step says where it is dealt`);
    const starts = g.filter((d) => d.effect === 'escort-start').length, ends = g.filter((d) => d.needsEscort).length;
    if (starts !== ends) out.push(`group ${i}: an escort has to start and end in the same group`);
  });
  if (c.map) { check(c.map, 'map'); if (c.map.effect !== 'reveal-exit') out.push('the map step must reveal the exit'); }
  else out.push('no map step');
  c.optional?.forEach((d) => { check(d, 'optional'); if (!d.timeCost || !d.reward) out.push(`${d.id}: optional steps need timeCost and reward`); });
  return out;
}
