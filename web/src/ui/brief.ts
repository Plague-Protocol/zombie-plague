import { RADIO, type Line } from '../../../core/story';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
/** Words read per second (a little under a fast reader's, so a slow one is not rushed past it). */
const WORDS_PER_SEC = 3.2;
const MIN_SECONDS = 6;

/** What opens each city's night, in bold capitals: who you are tonight and what is happening to you. */
const HEADLINES: Record<string, string> = {
  halden: 'YOU HAVE JUST BEEN INFECTED',
  redwater: 'THE BITE IS BURNING AGAIN',
  kessington: 'THE CITY HAS FALLEN. YOU ARE STILL INFECTED',
  dustwater: 'YOU ARE STILL INFECTED. THE CURE IS WITH YOU',
  ashmoor: 'THE LAST CITY. YOU ARE STILL INFECTED',
};

/**
 * The night's story, big and bold across the whole screen, not subtitles at the foot of it. The way on
 * only unlocks once there has been time to read it all, so nobody skips past what the game is about.
 */
export class Brief {
  private el = $('brief');
  private head = $('brief-head');
  private city = $('brief-city');
  private body = $('brief-body');
  private go = $('brief-go') as HTMLButtonElement;
  private onDone: (() => void) | null = null;
  private timer = -1;

  constructor() {
    this.go.addEventListener('click', () => this.finish());
    window.addEventListener('keydown', (e) => {
      if (this.onDone && !this.go.disabled && (e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); this.finish(); }
    });
  }

  get open(): boolean {
    return this.onDone !== null;
  }

  /** Shows the story; the button comes in when the reading time is up, and onDone runs when it is pressed. */
  show(cityId: string, cityName: string, lines: Line[], onDone: () => void): void {
    this.abort();
    this.onDone = onDone;
    this.head.textContent = HEADLINES[cityId] ?? 'YOU ARE INFECTED';
    this.city.textContent = cityName;
    this.body.textContent = '';
    let words = 0;
    lines.forEach((l, i) => {
      const p = document.createElement('p');
      p.textContent = l.text;
      p.className = l.who === RADIO ? 'radio' : l.who === 'Narrator' ? 'narr' : '';
      p.style.animationDelay = `${0.6 + i * 0.35}s`;
      this.body.append(p);
      words += l.text.split(/\s+/).length;
    });
    let left = Math.max(MIN_SECONDS, Math.ceil(words / WORDS_PER_SEC));
    this.go.disabled = true;
    this.go.style.setProperty('--wait', `${left}s`);
    this.go.classList.remove('ready');
    void this.go.offsetWidth; // restart the fill
    this.go.classList.add('filling');
    const tick = () => {
      if (left <= 0) { this.go.disabled = false; this.go.classList.add('ready'); this.go.textContent = 'Start ▸'; return; }
      this.go.textContent = `Read on… ${left}`;
      left--;
      this.timer = window.setTimeout(tick, 1000);
    };
    tick();
    this.el.style.display = 'flex';
    document.body.classList.add('briefing');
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
    this.abort();
    done?.();
  }
}
