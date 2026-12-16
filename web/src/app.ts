// The site: what loads first. A header, the pages (home, play, ranks, profile, how to play, admin for admins), a footer
// and, on a phone, a tab bar. The game (main.ts: three.js, the city, its assets) is imported in the background as soon as
// this runs, so it is usually ready by the time someone picks a night; the buttons that start it wait for it.
import { claimReferral, pendingRef, rememberRef } from './net/account';
import './site/site.css';
import { CITY_CARDS, pickedCity, syncCities } from './seams/cities';
import { account, armoury, esc, heartbeat, ICON, isAdmin, shown, signInThen, board } from './site/kit';
import { plain } from './net/errors';
import { refreshOffline, registerOffline } from './net/offline';
import { isMuted, onMute, setMuted } from './seams/mute';
import { drawPromos, startPromos } from './site/promos';
import { admin, armouryPage, home, how, notFound, play, profile, ranks, type Ctx, type Page } from './site/pages';
import { about, OPERATOR, privacy, SUPPORT, terms } from './site/legal';

// A page opened just before a deploy asks for chunks the new deploy no longer has: load the new version, once.
const reloadOnce = (): boolean => {
  try {
    const at = Number(sessionStorage.getItem('zp_reloaded') ?? 0);
    if (Date.now() - at < 60_000) return false; // tried a moment ago: do not loop
    sessionStorage.setItem('zp_reloaded', String(Date.now()));
  } catch { return false; }
  location.reload();
  return true;
};
window.addEventListener('vite:preloadError', (e) => { if (reloadOnce()) e.preventDefault(); });

// the cold open, once a session (its own chunk). If it cannot load, it gets out of the way rather than freeze the page.
const splashing = !document.documentElement.classList.contains('intro-seen');
if (splashing) {
  void import('./ui/splash').then((m) => m.runSplash(), () => {
    if (reloadOnce()) return;
    document.documentElement.classList.add('intro-seen');
    window.dispatchEvent(new Event('zp:splash-gone'));
  });
}

type Game = typeof import('./main');
let game: Game | null = null;
let gameErr = '';
/** Still not in after a while: a stalled connection never fails, so say so rather than spin for ever. */
let gameSlow = false;
// The game: heavy to fetch and set up, so it waits while the splash's first screen is up (its buttons must answer at
// once on a slow phone) and starts the moment the player taps through, or straight away when there is no splash.
const loadGame = () => (setTimeout(() => { if (!game && !gameErr) { gameSlow = true; armPlay(); } }, 20000), void import('./main').then((m) => { game = m; armPlay(); }, (e: unknown) => {
  if (/dynamically imported module|Importing a module script failed|error loading/i.test(String(e)) && reloadOnce()) return; // a stale page after a deploy
  gameErr = e instanceof Error ? e.message : String(e); armPlay();
}));
if (!splashing) loadGame();
else {
  let started = false;
  const go = () => { if (!started) { started = true; loadGame(); } };
  window.addEventListener('zp:splash-begin', go, { once: true });
  window.addEventListener('zp:splash-gone', go, { once: true });
  setTimeout(go, 8000); // left on the gate: start anyway
}

// Play offline: the service worker (idle until the game is saved), and a saved copy kept up to date while online
registerOffline();
setTimeout(() => void refreshOffline(), 15000);
const ROUTES: Record<string, Page> = { '/': home, '/play': play, '/armoury': armouryPage, '/ranks': ranks, '/profile': profile, '/how-to-play': how, '/about': about, '/privacy': privacy, '/terms': terms, '/admin': admin };
const NAV: Array<[string, string, string]> = [['/', 'Home', ICON.home], ['/play', 'Play', ICON.play], ['/armoury', 'Armoury', ICON.shieldGun], ['/ranks', 'Ranks', ICON.trophy], ['/profile', 'Profile', ICON.user], ['/how-to-play', 'How to play', ICON.book]];
const app = document.getElementById('app')!;
let adminOk = false;

// an old link (?admin) goes to the admin page
if (new URLSearchParams(location.search).has('admin')) history.replaceState(null, '', `/admin${keep()}`);

/** The query worth keeping from page to page (a test server). */
function keep(): string {
  const s = new URLSearchParams(location.search).get('server');
  return s ? `?server=${encodeURIComponent(s)}` : '';
}
const path = () => location.pathname.replace(/\/+$/, '') || '/';

/** The speaker in the header: sound for the cold open and the game, remembered on this device. */
function muteButton(): string {
  const m = isMuted();
  return `<button class="chip snd" type="button" data-mute aria-pressed="${m}" aria-label="${m ? 'Turn sound on' : 'Mute sound'}" title="${m ? 'Sound is off' : 'Sound is on'}">${m ? ICON.soundOff : ICON.soundOn}</button>`;
}
// muted from the game's own button: the header follows
onMute(() => { const b = app.querySelector('[data-mute]'); if (b) b.outerHTML = muteButton(); });

function shell(): string {
  const me = account(), at = path();
  const links = [...NAV, ...(adminOk ? [['/admin', 'Admin', ICON.shield] as [string, string, string]] : [])];
  const a = ([p, label]: [string, string, string], cls = '') => `<a href="${p}" class="${[at === p ? 'on' : '', p === '/admin' ? 'admin' : '', cls].join(' ').trim()}">${label}</a>`;
  const tabs = NAV.slice(0, 5); // on a phone: Home, Play, Armoury, Ranks, Profile (the rest are in the menu)
  return `
  <header class="hn"><div class="wrap">
    <a class="brand" href="/"><img src="/intro/splash-mark.webp" alt="" width="32" height="32" /><span>ZOMBIE PLAGUE</span></a>
    <nav class="links" aria-label="Pages">${NAV.slice(0, 5).map((l) => a(l)).join('')}</nav>
    <div class="right">
      ${me ? `<a class="chip who" href="/profile" title="Your profile"><span>${esc(shown(me))}</span><i data-k="title" hidden></i></a>` : '<button class="chip who" type="button" data-signin>Sign in</button>'}
      ${muteButton()}
      <button class="btn sm" type="button" data-play="solo" disabled>Play</button>
      <details class="menu"><summary aria-label="Menu">&#9776;</summary><div>
        ${links.map((l) => a(l)).join('')}
        ${me ? '' : '<button type="button" data-signin>Sign in</button>'}
      </div></details>
    </div>
  </div></header>
  <div data-k="promos"></div>
  <main id="page"></main>
  <footer class="foot"><div class="wrap">
    <div><a class="brand" href="/"><img src="/intro/splash-mark.webp" alt="" width="32" height="32" loading="lazy" /><span>ZOMBIE PLAGUE</span></a>
      <p>A survival horror night in your browser. Bitten in Port Halden: get to the last helicopter before you turn.</p></div>
    <div><h4>Play</h4><a href="/play">Play solo</a><a href="/play">Rooms</a><a href="/armoury">Armoury</a></div>
    <div><h4>Learn</h4><a href="/how-to-play">How to play</a><a href="/ranks">Leaderboards</a><a href="/profile">Profile</a></div>
    <div><h4>More</h4><a href="/about">About</a><a href="https://deduce.zplague.xyz" target="_blank" rel="noopener">Deduce</a><a href="mailto:${SUPPORT}">Support</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div>
  </div><div class="wrap foot-note">Operated by ${OPERATOR}. Not affiliated with Opera or MiniPay.</div></footer>
  <nav class="tabs" style="--n:${tabs.length}" aria-label="Pages">${tabs.map(([p, label, icon]) => `<a href="${p}" class="${[at === p ? 'on' : '', p === '/admin' ? 'admin' : ''].join(' ').trim()}">${icon}${label}</a>`).join('')}</nav>`;
}

const ctx: Ctx = {
  refresh: () => { adminOk = false; render(); checkAdmin(); void armoury(); void claimNow(); },
  admin: (into) => { void import('./net/admin').then((m) => m.openAdmin(into)); },
};

// a token the server no longer accepts was just dropped: show the signed-out page, with a note
window.addEventListener('zp:expired', () => {
  ctx.refresh();
  const n = document.createElement('div');
  n.className = 'mine';
  n.setAttribute('role', 'status');
  n.innerHTML = 'Your sign-in ran out. <button class="linkish" type="button" data-signin>Sign in again</button>';
  document.getElementById('page')?.prepend(n);
});

/** Back from Google and not yet signed in: the pages wait, rather than flash the signed-out version first. */
let returning = (() => { try { return !!sessionStorage.getItem('zp.social') && location.search.includes('authResult'); } catch { return false; } })();

function render(): void {
  const page = ROUTES[path()] ?? notFound;
  app.innerHTML = shell();
  const main = app.querySelector<HTMLElement>('#page')!;
  if (returning) { main.innerHTML = '<div class="wrap page"><div class="loading"><i></i>Signing you in&hellip;</div></div>'; return; }
  main.innerHTML = page.html();
  document.title = page === home ? 'Zombie Plague' : `${page.title} · Zombie Plague`;
  drawPromos(app.querySelector<HTMLElement>('[data-k=promos]'));
  page.mount?.(main, ctx);
  armPlay();
  // a guest who came by a friend's link: who sent it, and what signing in and playing a few games earns
  const inv = pendingRef();
  if (!account() && inv?.name && (page === home || page === play)) {
    const n = document.createElement('div');
    n.className = 'mine invited';
    n.innerHTML = `<b>${esc(inv.name)}</b> invited you. Sign in free and play ${inv.games ?? 3} games: you get <b>${inv.welcome ?? 250} ZP</b> for weapons and upgrades. <button class="btn sm" type="button" data-signin>Sign in</button>`;
    (main.querySelector('.wrap') ?? main).prepend(n);
  }
  // your title tonight, beside your name
  if (account()) void board('night').then((b) => { const t = app.querySelector<HTMLElement>('[data-k=title]'); if (t && b?.me) { t.textContent = b.me.title; t.hidden = false; } });
}

function go(to: string): void {
  history.pushState(null, '', to);
  render();
  const hash = to.split('#')[1];
  if (hash) document.getElementById(hash)?.scrollIntoView(); else app.scrollTop = 0;
}

/** Buttons that start the game work once it has loaded (and say so if it could not). */
function armPlay(): void {
  for (const b of app.querySelectorAll<HTMLButtonElement>('[data-play]')) b.disabled = !game;
  for (const l of app.querySelectorAll<HTMLElement>('[data-loading]')) {
    if (game) l.hidden = true;
    else if (gameErr) { l.className = 'err'; l.textContent = 'The game could not load. Reload the page to try again.'; }
    else if (gameSlow && !l.dataset.slow) {
      l.dataset.slow = '1';
      l.innerHTML = '<i></i>Still loading the city&hellip; a slow connection takes a while. <button class="linkish" type="button" data-reload>Reload</button> if it stays stuck.';
    }
  }
}

function checkAdmin(): void {
  void isAdmin().then((ok) => { if (ok !== adminOk) { adminOk = ok; render(); } });
}

/** Signed in with a link waiting: claim it, and say who brought you in and what playing a few games earns you both. */
async function claimNow(): Promise<void> {
  const r = await claimReferral();
  if (!r) return;
  const by = r.by;
  const n = document.createElement('div');
  n.className = 'mine';
  n.setAttribute('role', 'status');
  n.innerHTML = `<b>${esc(by)}</b> invited you. Play ${r.games} games and you get <b>${r.welcome} ZP</b> to spend in the Armoury (and ${esc(by)} gets ${r.reward}).`;
  document.getElementById('page')?.prepend(n);
}

/** Whether a run goes through the Ready screen (site/ready.ts): signed in, past the guided first run, a loadout on this device. */
function readyWanted(): boolean {
  try {
    const a = JSON.parse(localStorage.getItem('zp.armoury') ?? 'null') as { address?: string } | null;
    return localStorage.getItem('zp.trained') === '1' && !!a && a.address === account()?.address;
  } catch { return false; }
}

app.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const menu = app.querySelector<HTMLDetailsElement>('.menu');
  const link = t.closest<HTMLAnchorElement>('a[href^="/"]');
  if (link && !link.target && !link.hasAttribute('download') && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
    e.preventDefault();
    if (menu) menu.open = false;
    const [where, hash] = link.getAttribute('href')!.split('#');
    go(where + (where!.includes('?') ? '' : keep()) + (hash ? `#${hash}` : ''));
    return;
  }
  if (t.closest('[data-reload]')) { location.reload(); return; }
  if (t.closest('[data-mute]')) { setMuted(!isMuted()); return; }
  if (t.closest('[data-signin]')) { if (menu) menu.open = false; signInThen(ctx.refresh); return; }
  const btn = t.closest<HTMLButtonElement>('[data-play]');
  if (!btn || btn.disabled || !game || btn.dataset.play === 'join') return;
  const k = btn.dataset.play;
  if (k === 'solo' || k === 'campaign' || k === 'story') {
    const g = game, city = pickedCity();
    const go = () => (k === 'story' ? g.playStory(true, city) : g.playSolo(k === 'campaign', true, k === 'campaign' ? city : undefined));
    // signed in: the Ready screen first, what you are taking in (its START RUN tap starts the run)
    const cityName = CITY_CARDS.find((c) => c.id === city)?.name ?? '';
    if (!readyWanted()) { go(); return; } // straight in, while the tap still counts (full screen, sideways)
    void import('./site/ready').then((m) => (m.wantsReady()
      ? m.openReady(k === 'solo' ? 'ranked' : 'open', k === 'solo' ? 'Daily challenge' : k === 'story' ? 'Gentle mode' : 'Campaign',
        k === 'solo' ? 'Port Halden, the same streets for everyone today' : `${cityName}${k === 'story' ? ': more time, softer bites' : ': new streets every game'}`, go)
      : go()), go);
  }
  else if (k === 'training') game.playTraining();
  else if (k === 'offline') game.playSolo(true);
  else if (k === 'race') { btn.disabled = true; void game.playRace(btn.dataset.race!).then((ok) => { btn.disabled = false; if (!ok) btn.textContent = 'Could not load the ghost: try again'; }); }
  else if (k === 'quick' || k === 'create') game.openRooms({ act: k });
  else game.openRooms({ act: 'staked' });
});
app.addEventListener('submit', (e) => {
  const form = (e.target as HTMLElement).closest<HTMLFormElement>('[data-join]');
  if (!form) return;
  e.preventDefault();
  const code = (form.elements.namedItem('code') as HTMLInputElement).value.trim();
  if (!/^[A-Za-z]{5}$/.test(code)) { (form.elements.namedItem('code') as HTMLInputElement).focus(); return; }
  game?.openRooms({ join: code.toUpperCase() });
});
window.addEventListener('popstate', render);

render();
// back from Google (see net/social.ts): finish the sign-in the page was sent away to do
if (returning) {
  const done = () => { returning = false; ctx.refresh(); };
  void import('./net/account').then((m) => m.finishSocial(m.apiBase())).then(done, (e: unknown) => {
    done();
    const n = document.createElement('div');
    n.className = 'mine';
    n.setAttribute('role', 'status');
    n.innerHTML = `Google sign-in did not finish: ${esc(plain(e, 'try again'))}. <button class="linkish" type="button" data-signin>Try again</button>`;
    document.getElementById('page')?.prepend(n);
  });
}
// A sign-in more than a day old is renewed, so signing in happens once. In MiniPay the wallet is already connected: the
// game asks for the sign-in signature as it opens (once a session; a "Cancel" just plays on, with nothing counted).
void import('./net/account').then((m) => m.renewSignIn(m.apiBase()));
void syncCities(); // the cities this account has got out of, on this device too (and this device's, on the account)
const miniPay = (window as unknown as { ethereum?: { isMiniPay?: boolean } }).ethereum?.isMiniPay === true;
if (miniPay && !account() && !returning) {
  const ask = () => {
    try { if (sessionStorage.getItem('zp.mp-asked')) return; sessionStorage.setItem('zp.mp-asked', '1'); } catch { /* ask */ }
    void import('./net/account').then((m) => m.signIn(m.apiBase())).then(() => ctx.refresh(), () => { /* not now: they play on */ });
  };
  if (splashing) window.addEventListener('zp:splash-gone', ask, { once: true }); else ask();
}
startPromos(() => app.querySelector<HTMLElement>('[data-k=promos]')); // bounties, prizes, deals: under the header on every page
checkAdmin();
void armoury(); // the device's copy of your loadouts, for the game to start nights with
rememberRef(); // a challenge or invite link: kept until sign-in, then claimed for whoever sent it
void claimNow();
window.addEventListener('zp:ref', render); // who sent the link is known now: the banner names them
heartbeat(); // once a minute while the page is open: the home page's Online now, and the dots on the boards
