import type { Line } from '../../../core/story';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
/** Words read per second (a little under a fast reader's, so a slow one is not rushed past it). */
const WORDS_PER_SEC = 3;
const MIN_SECONDS = 2.5;
const SEEN = 'zp.brief.seen.';

interface Pages { head: string; pages: string[] }

/**
 * What opens each city's night: a few short pages, one idea each (a screen's worth at most), written to the player.
 * Display only, so it lives here and not in the replayed content.
 */
const BRIEFS: Record<string, Pages> = {
  halden: { head: 'YOU HAVE JUST BEEN INFECTED', pages: [
    'One of them bit you an hour ago.',
    'The clock at the top is your infection. At zero, you become one of them. Every bite makes it jump.',
    'The army has the cure. A helicopter takes it out tonight, from the far side of the city. You have 3 doses, and each one holds the infection back for one part of the city.',
    'In each part: follow the yellow arrow to do the jobs, find the map, and take the way out.',
  ] },
  redwater: { head: 'THE BITE IS BURNING AGAIN', pages: [
    'Your helicopter crashed in the forest outside Redwater. The cure broke in the crash, and the infection is back.',
    'Redwater Research, the lab past the lake, made the cure and has more. Cross the woods, the lake and the estate, then reach the lab roof.',
  ] },
  kessington: { head: 'THE CITY HAS FALLEN. YOU ARE STILL INFECTED', pages: [
    'The walls of Kessington have broken. The army sealed the city centre with you inside.',
    'The cure must reach the helicopter in the freight yards at dawn. Cross the red zone, then the yards. Keep the cure safe.',
  ] },
  dustwater: { head: 'YOU ARE STILL INFECTED. THE CURE IS WITH YOU', pages: [
    'The helicopter ran out of fuel and came down outside Dustwater. The pilot is dead. The cure is not.',
    'A rescue helicopter lands on the salt flats at dawn. Three parts of town lie between you and it.',
  ] },
  ashmoor: { head: 'THE LAST CITY. YOU ARE STILL INFECTED', pages: [
    'The hospital ship waits off Ashmoor, where the plague began. You jumped into the floodwater with the cure case.',
    'Cross the flooded quarter and the burnt mile to the army camp at ground zero. Get the cure there.',
  ] },
};

/**
 * The night's story, big and bold across the whole screen, a short page at a time. Each page's Next button only
 * unlocks once there has been time to read it. The first time a city is played there is no skipping; after that
 * the pages can be skipped.
 */
export class Brief {
  private el = $('brief');
  private head = $('brief-head');
  private city = $('brief-city');
  private body = $('brief-body');
  private dots = $('brief-dots');
  private go = $('brief-go') as HTMLButtonElement;
  private skipBtn = $('brief-skip') as HTMLButtonElement;
  private onDone: (() => void) | null = null;
  private timer = -1;
  private pages: string[] = [];
  private page = 0;
  private cityId = '';

  constructor() {
    this.go.addEventListener('click', () => this.next());
    this.skipBtn.addEventListener('click', () => this.finish());
    window.addEventListener('keydown', (e) => {
      if (this.onDone && !this.go.disabled && (e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); this.next(); }
    });
  }

  get open(): boolean {
    return this.onDone !== null;
  }

  /** Shows the pages; onDone runs after the last one (or a skip). */
  show(cityId: string, cityName: string, lines: Line[], onDone: () => void): void {
    this.abort();
    this.onDone = onDone;
    this.cityId = cityId;
    const b = BRIEFS[cityId];
    this.pages = b ? b.pages : lines.map((l) => l.text);
    this.city.textContent = cityName;
    this.head.textContent = b?.head ?? 'YOU ARE INFECTED';
    this.skipBtn.style.display = localStorage.getItem(SEEN + cityId) ? 'block' : 'none';
    this.page = 0;
    this.dots.textContent = '';
    this.pages.forEach(() => this.dots.append(document.createElement('i')));
    this.el.style.display = 'flex';
    document.body.classList.add('briefing');
    this.render();
  }

  private render(): void {
    const text = this.pages[this.page]!;
    const last = this.page === this.pages.length - 1;
    this.head.style.display = this.page === 0 ? 'block' : 'none';
    this.body.textContent = '';
    const p = document.createElement('p');
    p.textContent = text;
    this.body.append(p);
    [...this.dots.children].forEach((d, i) => d.className = i === this.page ? 'on' : i < this.page ? 'past' : '');
    let left = Math.max(MIN_SECONDS, text.split(/\s+/).length / WORDS_PER_SEC);
    const label = last ? 'Start ▸' : 'Next ▸';
    this.go.disabled = true;
    this.go.classList.remove('ready', 'filling');
    this.go.style.setProperty('--wait', `${left}s`);
    void this.go.offsetWidth; // restart the fill
    this.go.classList.add('filling');
    this.go.textContent = 'Read…';
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => { this.go.disabled = false; this.go.classList.add('ready'); this.go.textContent = label; }, left * 1000);
  }

  private next(): void {
    if (this.page < this.pages.length - 1) { this.page++; this.render(); return; }
    this.finish();
  }

  /** Drop it without running what was to follow (a room round has taken over). */
  abort(): void {
    clearTimeout(this.timer);
    this.onDone = null;
    this.go.classList.remove('filling');
    this.el.style.display = 'none';
    document.body.classList.remove('briefing');
  }

  private finish(): void {
    const done = this.onDone;
    try { localStorage.setItem(SEEN + this.cityId, '1'); } catch { /* private mode: it just shows again */ }
    this.abort();
    done?.();
  }
}
