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
    'A zombie bit you an hour ago.',
    'The timer at the top says {r:YOU TURN IN}. When it reaches zero, you become a zombie and the game is over. Every zombie bite takes time off it.',
    'The army has a cure. A helicopter flies it out of the city tonight, from the far side. You have to get on it.',
    'Each part of the city gives you a fresh timer. {g:Green lights} on the ground are extra medicine: walk over one for more time.',
    'Each part has a few jobs. Follow the {y:yellow arrow} to each one. When they are done, take the way out to the next part.',
  ] },
  redwater: { head: 'THE BITE IS BURNING AGAIN', pages: [
    'Your helicopter crashed in the forest outside Redwater. The cure broke in the crash, and your infection is back.',
    'The cure was made at the lab past the lake, and there is more there. Cross the woods, the lake and the estate to reach it.',
  ] },
  kessington: { head: 'THE CITY HAS FALLEN', pages: [
    'Zombies broke into Kessington. The army locked the city centre, with you still inside. You are still infected.',
    'Get the cure to the helicopter in the freight yards before dawn. First you have to cross the red zone the army lost.',
  ] },
  dustwater: { head: 'YOU CRASHED IN THE DESERT', pages: [
    'The helicopter ran out of fuel and came down outside Dustwater. The pilot did not make it, but the cure did.',
    'A rescue helicopter lands on the salt flats at dawn. Cross the town and the oil field to reach it.',
  ] },
  ashmoor: { head: 'THE CITY WHERE IT STARTED', pages: [
    'The hospital ship that can make more cure waits off Ashmoor. You jumped into the floodwater with the cure case.',
    'Get the cure to the army camp where the plague began. First cross the flooded streets, then the part that burned.',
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
    this.skipBtn.addEventListener('click', () => { if (this.onDone) this.finish(); });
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
    // {y:words} marks what the player will see on screen, in its own colour (y yellow, g green, r red)
    for (const part of text.split(/(\{[ygr]:[^}]+\})/)) {
      const m = /^\{([ygr]):([^}]+)\}$/.exec(part);
      if (!m) { p.append(part); continue; }
      const em = document.createElement('em');
      em.className = m[1]!;
      em.textContent = m[2]!;
      p.append(em);
    }
    this.body.append(p);
    [...this.dots.children].forEach((d, i) => d.className = i === this.page ? 'on' : i < this.page ? 'past' : '');
    let left = Math.max(MIN_SECONDS, text.replace(/[{}]|[ygr]:/g, '').split(/\s+/).length / WORDS_PER_SEC);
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
    if (!this.onDone || this.go.disabled) return;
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
