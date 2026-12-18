// The site's pages. Each is markup (filled from the server where it needs to be) plus what happens once it is on screen.
// Buttons that start the game carry data-play (app.ts wires them, and keeps them disabled until the city has loaded).
import { referrals, shareLink } from '../net/account';
import { forgetOffline, isSaved, offlineSupported, saveOffline, toDownload } from '../net/offline';
import { waiting } from '../net/queue';
import { CITY_CARDS, cityOpen, citiesDone, pickCity, pickedCity, syncCities } from '../seams/cities';
import { SURVIVORS, type SurvivorId } from '../../../core/survivors';
import {
  account, api, board, BOARD_NAMES, inMiniPay, seenDot, detail, esc, fmt, ICON, ITEM_NAMES, itemArt, ago, setName, short, shown, signInThen, unitOf,
  type Board, type Kind, type Me,
} from './kit';

export interface Ctx {
  /** Draw the page (and the header) again: after a sign-in, a sign-out, a new name. */
  refresh(): void;
  /** The admin page, inside this element. */
  admin(into: HTMLElement): void;
}
export interface Page { title: string; html(): string; mount?(root: HTMLElement, ctx: Ctx): void }

const loading = '<div class="loading" data-loading><i></i>Loading the city&hellip;</div>';
const head = (kicker: string, title: string, sub = '', icon = '') => `<div class="phead">${icon ? `<span class="pico">${icon}</span>` : ''}<div><div class="kicker">${kicker}</div><h1 class="ph1">${title}</h1>${sub ? `<p class="sub">${sub}</p>` : ''}</div></div>`;

/** The campaign at a glance: each city a pip (done, next, locked), and the one to play next. */
function campaignCard(): string {
  const done = citiesDone(), next = CITY_CARDS.find((c) => cityOpen(c.id) && !done.includes(c.id)) ?? CITY_CARDS.find((c) => c.id === pickedCity())!;
  return `<a class="dcard camp" href="/play#solo"><span class="dk">Campaign &middot; ${done.length}/${CITY_CARDS.length} cities</span>
    <div class="pips3">${CITY_CARDS.map((c, i) => `<span class="${done.includes(c.id) ? 'won' : cityOpen(c.id) ? 'open' : 'lock'}${c.id === next.id ? ' cur' : ''}"><b>${done.includes(c.id) ? '&#10003;' : cityOpen(c.id) ? i + 1 : '&#128274;'}</b><small>${esc(c.name)}</small></span>`).join('<i class="link"></i>')}</div>
    <div class="dnext"><span><small>${done.includes(next.id) ? 'Play again' : 'Up next'}</small><b>${esc(next.name)}</b></span><span class="threat">${skulls(next.threat)}</span><span class="dgo">Continue ${ICON.chev}</span></div></a>`;
}

/** What a loadout takes into a night (this device's copy, the one the game starts with), as pictures and names. */
function carrying(slot: 'ranked' | 'open'): string {
  const me = account();
  if (!me) return '';
  let kit: string[] = [], lent: string[] = [];
  try {
    const a = JSON.parse(localStorage.getItem('zp.armoury') ?? 'null') as { address: string; loadouts: Record<string, { kit: string[] }>; loans?: Array<{ item: string }> } | null;
    if (a?.address === me.address) { kit = a.loadouts[slot]?.kit ?? []; lent = (a.loans ?? []).map((x) => x.item); }
  } catch { /* the standard kit */ }
  return `<span class="carry"><em>You carry</em>${['pistol', 'baton', ...kit].map((id) => `<span class="it${lent.includes(id) ? ' b' : ''}" title="${lent.includes(id) ? 'Borrowed' : ''}"><img src="${itemArt(id)}" alt="" />${esc(ITEM_NAMES[id] ?? id)}</span>`).join('')}</span>`;
}

const DISTRICTS = `
  <div class="card dist"><img class="art" src="/intro/bg-game.webp" alt="" loading="lazy" /><span class="hex"><b>1</b></span><div class="ph">Chapter 01 &middot; Downtown</div><h3>Where it started</h3><p>Scavenge, help who you can and find the parts you need, then get down into the subway before the streets close in.</p></div>
  <div class="card dist"><img class="art" src="/intro/bg-horror.webp" alt="" loading="lazy" /><span class="hex"><b>2</b></span><div class="ph">Chapter 02 &middot; The docks</div><h3>Across the tracks</h3><p>Work through the yards to the gate in the army barricade. Cars and bikes get you there faster, but every engine is heard.</p></div>
  <div class="card dist last"><img class="art" src="/intro/bg-patient-zero.webp" alt="" loading="lazy" /><span class="hex"><b>3</b></span><div class="ph">Chapter 03 &middot; The edge</div><h3>The last helicopter</h3><p>The landing zone is the only way out of Port Halden. Get there before the infection reaches zero.</p></div>`;


// ---------------------------------------------------------------- home

export const home: Page = {
  title: 'Zombie Plague',
  html: () => {
    const me = account();
    return `
  <section class="hero hero2"><div class="wrap">
    <span class="badge">Survival horror &middot; A new daily challenge every day</span>
    <h1><span>BITTEN.</span><span class="red">GET OUT.</span></h1>
    <p class="lede">You were bitten in Port Halden, and the infection is your clock. Cross three districts, find the doses that hold it back, and reach the last evacuation helicopter before you turn.</p>
    <div class="ctas">
      <a class="btn" href="/play#solo">Play solo</a>
      <a class="btn red" href="/play#rooms">Play with friends</a>
      <a class="btn ghost" href="/how-to-play">How to play</a>
    </div>
    <p class="note">${me ? `Signed in as ${esc(shown(me))}. Today's best score goes on the board.` : 'Free in your browser. Sign in after a few minutes to keep playing and save your progress.'}</p>
    <div class="ios-tip">For full screen on iPhone: tap Share, then <b>Add to Home Screen</b>, and play from the new icon.</div>
    <div class="stats">
      <a class="stat" href="/play" title="Players with the game open right now, signed in or not"><b data-k="online">&mdash;</b><span><i class="seen online"></i>Online now</span></a>
      <a class="stat" href="/ranks" data-board="all" title="Signed-in players with a run or a room behind them"><b data-k="players">&mdash;</b><span>Have played</span></a>
      <a class="stat" href="/ranks" data-board="all" title="The best solo score anyone has had"><b data-k="best">&mdash;</b><span data-k="bestby">Best score ever</span></a>
      <a class="stat" href="/ranks" data-board="rooms" title="Signed-in players who got out of a multiplayer room"><b data-k="escapes">&mdash;</b><span>Room escapes</span></a>
    </div>
  </div></section>
  <div class="ticker ticker2" aria-hidden="true"><div>THE CLOCK IS YOUR INFECTION  |  FIND THE DOSES  |  CHECK WHO IS COUGHING  |  KILL THE LIGHT  |  MIND THE RED X  |  REACH THE HELICOPTER  |  THE CLOCK IS YOUR INFECTION  |  FIND THE DOSES  |  CHECK WHO IS COUGHING  |  KILL THE LIGHT  |  MIND THE RED X  |  REACH THE HELICOPTER  |  </div></div>
  <div class="wrap page home2">
    <div class="deck">
      ${me ? `<div class="hcard" data-k="hcard">
        <div class="hc-art"></div>
        <div class="hc-body"><span class="dk">Survivor</span><h2>${esc(shown(me))}</h2><span class="rar r5" data-k="htitle">Unranked</span>
          <div class="hc-rank"><span><small>Today</small><b data-k="hrank">&mdash;</b></span><span><small>Score</small><b data-k="hscore">&mdash;</b></span></div>
          <div class="hc-xp"><i data-k="hxp" style="width:0%"></i></div><small class="hc-xpk" data-k="hxpk">ZP earned today</small>
          <div class="hc-stats"><span><small>Bank</small><b data-k="hzp">&mdash;</b></span><span><small>Streak</small><b data-k="hstreak">&mdash;</b></span><span><small>Kit</small><b data-k="hkit">&mdash;</b></span></div>
        </div></div>` : `<div class="hcard guest"><div class="hc-art"></div><div class="hc-body"><span class="dk">Survivor</span><h2>Guest</h2><p>Sign in, free, to keep your progress, climb the board and bank ZP for the armoury.</p><button class="btn sm" type="button" data-signin>Sign in</button></div></div>`}
      <div class="dright">
        ${campaignCard()}
        <a class="dcard ranked" href="/play#solo"><span class="dk">Daily challenge &middot; Port Halden</span><b>Same streets for everyone</b><span class="dsub" data-k="hstand">Best score of the day goes on the board.</span><span class="dgo">Play ${ICON.chev}</span></a>
        <div class="minis">
          <a class="mini" href="/play#rooms"><span class="ico a">${ICON.users}</span><b>Rooms</b></a>
          <a class="mini" href="/armoury"><span class="ico">${ICON.shieldGun}</span><b>Armoury</b></a>
          <a class="mini" href="/ranks"><span class="ico a">${ICON.trophy}</span><b>Ranks</b></a>
          <a class="mini" href="/how-to-play"><span class="ico g">${ICON.book}</span><b>Manual</b></a>
        </div>
      </div>
    </div>
    <div class="sec">
      <div class="kicker">How a game goes</div>
      <h2 class="ph2">Three districts. One clock.</h2>
      <p class="sub">Every chapter is a district with jobs to do before the way out opens. Leave one with time to spare and it pays, in diamonds for the stores ahead.</p>
      <div class="grid districts">${DISTRICTS}</div>
    </div>
    <div class="split sec" style="align-items:stretch">
      <div class="card" style="display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));align-items:center">
        <div>
          <div class="kicker">Multiplayer</div>
          <h2 class="ph2">Not everyone gets out</h2>
          <p class="sub" style="margin-bottom:16px">The same streets with up to seven others in them, and one exit with seats for half of you. The server runs the round, so what happens is what happened.</p>
          <a class="btn red" href="/play#rooms">Find a room</a>
        </div>
        <div class="mpwrap"><img class="mpart" src="/intro/bg-zombie-portrait.webp" alt="" loading="lazy" /><span class="mptag"><i></i>Up to 8 players</span></div>
      </div>
      <div class="panel top5p">
        <h3 data-k="toph">Top of today</h3>
        <ol id="top5"><li class="msg">Loading the board&hellip;</li></ol>
        <a class="btn ghost sm" href="/ranks">All rankings</a>
      </div>
    </div>
    <div class="sec card deduce">
      <div>
        <div class="kicker">Our other game &middot; Deduce</div>
        <h2 class="ph2">Who in the room is infected?</h2>
        <p class="sub" style="margin-bottom:14px">Surviving the streets is one thing. Reading people is another. In Deduce, one player is secretly Patient Zero and turns someone new every round. The rest of you have to talk, vote and find them before the room is lost.</p>
        <ul><li>Lie, scheme, and frame the innocent, or catch the one who does</li><li>Vote someone out every round; a wrong guess spreads it</li><li>Stake USDm on Celo and the survivors split the pot</li></ul>
        <a class="btn red" href="https://deduce.zplague.xyz" target="_blank" rel="noopener">Test your instincts on Deduce &rarr;</a>
      </div>
      <div class="vote" aria-hidden="true"><span>?</span><span>?</span><span class="sus">!</span><span>?</span><span class="sus">?</span><span>?</span></div>
    </div>
  </div>`;
  },
  mount(root) {
    // the survivor card: who you play, what you have banked
    if (account()) void import('./kit').then((k) => k.armoury()).then((a) => {
      const card = root.querySelector<HTMLElement>('[data-k=hcard]');
      if (!card || !a) return;
      card.style.setProperty('--sv', `url(/survivors/${a.loadouts.ranked.survivor ?? 'sam'}.webp)`);
      const set = (k: string, v: string) => { const e = root.querySelector(`[data-k=${k}]`); if (e) e.innerHTML = v; };
      set('hzp', `${fmt(a.cash)}<small> ZP</small>`);
      set('hkit', `${a.owned.kit.length + 2}<small> items</small>`);
      set('hxpk', `${fmt(a.earnedToday)} of ${fmt(a.dailyCap)} ZP earned today`);
      const bar = root.querySelector<HTMLElement>('[data-k=hxp]');
      if (bar) bar.style.width = `${Math.min(100, (a.earnedToday / Math.max(1, a.dailyCap)) * 100)}%`;
    });
    // each count opens its board on the Ranks page (solo: Today; multiplayer: Rooms)
    root.querySelectorAll<HTMLAnchorElement>('a.stat[data-board]').forEach((a) => a.addEventListener('click', () => {
      try { sessionStorage.setItem('zp.board', a.dataset.board!); } catch { /* the Ranks page opens on Today */ }
    }));
    // all time, while the game is young (the day's numbers sit at zero for much of the day)
    const all = api<{ players: number; escapes: number; online: number; top: Array<{ name: string; score: number }> }>('/stats');
    void all.then((a) => {
      if (!a) return;
      const set = (k: string, v: string) => { const e = root.querySelector(`[data-k=${k}]`); if (e) e.textContent = v; };
      set('online', fmt(Math.max(1, a.online))); // you are here, even if your first heartbeat is still on its way
      set('players', fmt(a.players));
      set('escapes', fmt(a.escapes));
      set('best', a.top[0] ? fmt(a.top[0].score) : '—');
      const by = root.querySelector('[data-k=bestby]');
      if (a.top[0] && by) { const n = document.createElement('em'); n.className = 'by'; n.textContent = a.top[0].name; by.replaceChildren('Best ever', n); }
    });
    void board('night').then(async (b) => {
      const list = root.querySelector('#top5');
      if (!list) return;
      const a = await all;
      if (!b && !a) { list.innerHTML = '<li class="msg">The board is not reachable right now. You can still play.</li>'; return; }
      const row = (rank: number, name: string, value: number) => `<li class="${rank <= 3 ? `m${rank}` : ''}"><span><span class="hex${rank <= 3 ? ` m${rank}` : ''}"><b>${rank}</b></span>${esc(name)}</span><span>${fmt(value)} <small>pts</small></span></li>`;
      // today's top five once anyone has played today's city; until then, the best of all time
      if (b?.rows.length) list.innerHTML = b.rows.slice(0, 5).map((r) => row(r.rank, r.name, r.value)).join('');
      else if (a?.top.length) {
        root.querySelector('[data-k=toph]')!.textContent = 'Best of all time';
        list.innerHTML = a.top.map((r, i) => row(i + 1, r.name, r.score)).join('');
      } else list.innerHTML = '<li class="msg">Nobody has a score yet. Be the first.</li>';
      if (!b) return;
      const set = (k: string, v: string) => { const e = root.querySelector(`[data-k=${k}]`); if (e) e.innerHTML = v; };
      const n = b.me;
      if (n) { set('hrank', `#${n.rank}<small> of ${fmt(b.of)}</small>`); set('hscore', fmt(n.value)); set('htitle', esc(n.title)); set('hstand', `You are <b>#${n.rank}</b> today${n.toNext ? ` &middot; ${fmt(n.toNext.gap)} pts to pass ${esc(n.toNext.name)}` : ''}`); }
      void board('streak').then((st) => { const k = st?.me?.value ?? 0; set('hstreak', `${k}<small> ${k === 1 ? 'day' : 'days'}</small>`); });
    });
  },
};

// ---------------------------------------------------------------- play

const offlineCard = () => offlineSupported() ? `<div class="mode offline-card" data-k="offline"><span class="ico g">${ICON.shield}</span><span class="body"><h3>Play offline <span class="tag m">Not ranked</span></h3><p data-k="off-text">Save the game on this phone once, then play with no connection and no data: a new city every time. ${OFFLINE_COUNTS()}</p><p class="fine" data-k="off-queue" hidden></p><p class="off-row"><button class="btn sm" type="button" data-offline="save">Save for offline</button><button class="btn sm" type="button" data-play="offline" disabled hidden>Play offline</button><button class="linkish" type="button" data-offline="forget" hidden>Remove from this phone</button></p></span></div>` : '';
/** On an Android phone's browser (not in the app, nor saved to the home screen): the app, for full screen. */
const getAndroidApp = (): boolean => {
  if (!/Android/i.test(navigator.userAgent)) return false;
  try { if (document.referrer.startsWith('android-app://')) sessionStorage.setItem('zp.inapp', '1'); if (sessionStorage.getItem('zp.inapp')) return false; } catch { /* fine */ }
  return !matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
};
/** What happens to an offline game's score: sent when back online if signed in (not on the daily board, which is played online). */
const OFFLINE_COUNTS = () => account()
  ? 'Your offline games are sent when you are back online and count like any campaign game: score and ZP.'
  : 'Sign in before you go offline and your offline games count when you are back: score and ZP.';
const appCard = () => getAndroidApp() ? `<div class="mode app-card"><span class="ico g">${ICON.play}</span><span class="body"><h3>Get the Android app</h3><p>The game full screen, with no browser bar: one tap from your home screen, always the latest version. About 3 MB.</p><p class="off-row"><a class="btn sm" href="/download/ZombiePlague.apk" download data-external>Download the app</a></p><p class="fine">Open it once downloaded and tap Install (or Update, if you have it already: no need to remove the old one). Android may ask you to allow installs from your browser: allow it, then switch it back off if you like. If tapping it does nothing, open your Files app, go to Downloads and tap ZombiePlague.apk there.</p></span></div>` : '';
/** The run a "beat my score" link asks you to race (/play?race=<run id>). */
const raceId = (): string | null => { const r = new URLSearchParams(location.search).get('race'); return r && /^[0-9a-f-]{36}$/.test(r) ? r : null; };
/** The Play offline card: saved or not, how much a save costs in data, the save as it goes. */
function mountOffline(root: HTMLElement): void {
  const card = root.querySelector<HTMLElement>('[data-k=offline]');
  if (!card) return;
  const text = card.querySelector<HTMLElement>('[data-k=off-text]')!, save = card.querySelector<HTMLButtonElement>('[data-offline=save]')!;
  const playBtn = card.querySelector<HTMLButtonElement>('[data-play=offline]')!, forget = card.querySelector<HTMLButtonElement>('[data-offline=forget]')!;
  const mb = (n: number) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
  const show = async () => {
    const saved = await isSaved();
    if (!card.isConnected) return;
    playBtn.hidden = !saved;
    forget.hidden = !saved;
    save.hidden = saved || !navigator.onLine;
    const acc = account(), queued = acc ? (await waiting(acc.address)).length : 0, qEl = card.querySelector<HTMLElement>('[data-k=off-queue]')!;
    qEl.hidden = !queued;
    qEl.textContent = queued ? `${queued} game${queued > 1 ? 's' : ''} played offline waiting to be sent. ${queued > 1 ? 'They go' : 'It goes'} up by ${queued > 1 ? 'themselves' : 'itself'} once you are online.` : '';
    if (saved) { text.textContent = `Saved on this phone: it plays with no connection and no data, a new city every time. ${OFFLINE_COUNTS()}`; return; }
    if (!navigator.onLine) { text.textContent = 'Not saved on this phone yet. Connect once and save it here, then it plays anywhere.'; return; }
    const d = await toDownload();
    if (d && card.isConnected) save.textContent = `Save for offline (${mb(d.bytes)})`;
  };
  save.addEventListener('click', async () => {
    save.disabled = true;
    const ok = await saveOffline((done, of) => { save.textContent = `Saving… ${of ? Math.floor((done / of) * 100) : 100}%`; });
    save.disabled = false;
    if (!ok) { save.textContent = 'Stopped: tap to carry on'; return; }
    void show();
  });
  forget.addEventListener('click', async () => { await forgetOffline(); void show(); });
  void show();
}
/** A city's threat as five skulls, as many lit as it is hard (Port Halden one, each city after one more). */
/** Drawn, not the ☠ character: iPhones show that as a colour emoji, all five bright whatever the threat. */
const SKULL = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2C6.9 2 3 5.7 3 10.4c0 2.7 1.3 4.9 3.3 6.3V20c0 .9.7 1.5 1.5 1.5h1.4v-2h1.6v2h2.4v-2h1.6v2h1.4c.8 0 1.5-.6 1.5-1.5v-3.3c2-1.4 3.3-3.6 3.3-6.3C21 5.7 17.1 2 12 2zM8.4 14.6a2.2 2.2 0 1 1 0-4.4 2.2 2.2 0 0 1 0 4.4zm7.2 0a2.2 2.2 0 1 1 0-4.4 2.2 2.2 0 0 1 0 4.4zM12 17.2l-1.4-2.4h2.8L12 17.2z"/></svg>';
const skulls = (n: number) => Array.from({ length: 5 }, (_, k) => `<i class="${k <= n ? 'on' : ''}">${SKULL}</i>`).join('');
/** The campaign: the cities in order, each harder than the one before; one opens once the one before it has been got
 * out of. Tap one to choose where campaign and gentle nights go. */
function cityPicker(): string {
  const picked = pickedCity(), done = citiesDone();
  return `<div class="ops" data-k="cities" role="radiogroup" aria-label="Campaign">${CITY_CARDS.map((c, i) => {
    const open = cityOpen(c.id), won = done.includes(c.id), before = CITY_CARDS[i - 1];
    const badge = !open ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none"/></svg>' : won ? '&#10003;' : String(i + 1);
    return `<button class="op${!open ? ' locked' : won ? ' won' : ''}${c.id === picked ? ' on' : ''}" type="button" role="radio" data-city="${c.id}"${open ? '' : ' disabled'} aria-checked="${c.id === picked}">
      <span class="opn">${badge}</span><span class="opb"><small>City ${i + 1} &middot; ${c.chapters} chapters</small><b>${esc(c.name)}</b><em>${open ? esc(c.blurb) : `Get out of ${esc(before!.name)} to open`}</em></span>
      <span class="threat" title="Threat">${skulls(c.threat)}</span></button>`;
  }).join('')}</div><p class="cityline" data-k="city-line" hidden></p>`;
}
const pickedName = () => esc(CITY_CARDS.find((c) => c.id === pickedCity())?.name ?? '');

const stakingOn = !!(import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_STAKE_STACKS;
/** The tag on rooms that need an account: gone once you are signed in. */
const needsSignIn = () => (account() ? '' : '<span class="tag m">Sign in</span>');
/** A sheet that opens over the page (a short list of choices instead of a long page). */
const sheet = (k: string, title: string, body: string) => `<div class="sheet" data-sheet="${k}" hidden><div class="sheet-box game" role="dialog" aria-modal="true" aria-label="${title}">
  <header><div><span class="sk">Choose your game</span><h2>${title}</h2></div><button class="x" type="button" data-close aria-label="Close">&times;</button></header>${body}</div></div>`;
export const play: Page = {
  title: 'Play',
  html: () => `
  <div class="wrap page">
    ${head('Choose your game', 'Play', 'On a phone, the game turns sideways when it starts.', ICON.play)}
    ${loading}
    ${raceId() ? `<div class="mode hot race-banner" data-k="race"><span class="ico">${ICON.trophy}</span><span class="body"><h3>A challenge</h3><p data-k="race-text">Finding the game to race&hellip;</p><button class="btn sm" type="button" data-play="race" data-race="${raceId()}" disabled>Race the ghost</button></span></div>` : ''}
    <div data-k="sponsored"></div>
    <div class="mselect">
      ${navigator.onLine ? '' : offlineCard()}
      <button class="mode hot art big" type="button" data-open="solo" style="--bg:url(/intro/bg-game.webp)"><span class="mk">Mode 01</span><span class="ico">${ICON.bio}</span><span class="body"><h3>Play solo</h3><p>Your campaign, city by city, each harder. Or the daily challenge.</p><span class="mtags"><span class="tag g">Ranked daily</span><span class="tag">Campaign</span></span></span><span class="enter">Enter ${ICON.chev}</span></button>
      <button class="mode art big a" type="button" data-open="rooms" style="--bg:url(/intro/bg-patient-zero.webp)"><span class="mk">Mode 02</span><span class="ico a">${ICON.users}</span><span class="body"><h3>Play with others</h3><p>Public and private rooms, 2 to 8 players${stakingOn ? ', or staked rooms' : ', or staked rooms for ZP'}.</p><span class="mtags"><span class="tag">2&ndash;8 players</span><span class="tag y">Staked rooms</span></span><p class="live" data-k="live" hidden></p></span><span class="enter">Enter ${ICON.chev}</span></button>
    </div>
    <div class="mselect small">
      <button class="mode" type="button" data-play="training" disabled><span class="ico b">${ICON.book}</span><span class="body"><h3>Learn to play <span class="tag m">Not ranked</span></h3><p>A guided first game, one thing at a time. The clock waits for you.</p></span>${ICON.chev}</button>
      ${navigator.onLine ? offlineCard() : ''}
      ${appCard()}
    </div>
    ${account() ? '<p class="carryline">What you carry is set in the <a href="/armoury">Armoury</a>.</p>' : ''}
    <div class="kicker" style="margin-top:22px">Good to know</div>
    <div class="tips2">
      <div><span>&#9881;</span><p><b>Guests</b> play for about three minutes, then sign in free (Google, a passkey or a wallet) to carry on.</p></div>
      <div><span>&#9835;</span><p><b>Sound on:</b> you hear them before you see them.</p></div>
      <div><span>&#9783;</span><p><b>Phones:</b> the game turns sideways. On iPhone, play from the Home Screen for full screen${getAndroidApp() ? '; on Android, get the app above' : ''}.</p></div>
    </div>
    ${sheet('solo', 'Play solo', `
      <div class="ph">Campaign</div>
      ${cityPicker()}
      <button class="go-btn" type="button" data-play="campaign" disabled><span>Play <b data-k="city-name">${pickedName()}</b></span><small>New streets every game &middot; everything you own &middot; half the ZP</small></button>
      <button class="linkish gentle" type="button" data-play="story" disabled>Too hard? Play it gentle: more time, softer bites, no ZP</button>
      <div class="ph" style="margin-top:18px">Ranked</div>
      <div class="modes tight">
        <button class="mode hot" type="button" data-play="solo" disabled><span class="ico">${ICON.trophy}</span><span class="body"><h3>Daily challenge <span class="tag g">Ranked</span></h3><p>Port Halden, the same streets for everyone today.</p>${carrying('ranked')}</span>${ICON.chev}</button>
      </div>`)}
    ${sheet('rooms', 'Play with others', `
      <div class="modes tight">
        <button class="mode" type="button" data-play="quick" disabled><span class="ico">${ICON.users}</span><span class="body"><h3>Join a public room ${needsSignIn()}</h3><p>Join one waiting for players, or start one.</p></span>${ICON.chev}</button>
        <button class="mode" type="button" data-play="create" disabled><span class="ico b">${ICON.key}</span><span class="body"><h3>Private room ${needsSignIn()}</h3><p>Friends only: share its code or an invite link.</p></span>${ICON.chev}</button>
        <div class="mode" style="cursor:default"><span class="ico g">${ICON.door}</span><span class="body"><h3>Join with a code</h3>
          <form data-join><input name="code" maxlength="5" placeholder="CODE" autocomplete="off" autocapitalize="characters" aria-label="Room code" /><button class="btn sm" type="submit" disabled data-play="join">Join</button></form></span></div>
        <button class="mode" type="button" data-play="rooms" disabled data-k="staked"><span class="ico a">${ICON.coin}</span><span class="body"><h3>Staked rooms ${needsSignIn()}<span class="tag g">ZP</span>${stakingOn ? '<span class="tag">USDm &middot; USDT</span>' : ''}</h3><p>Everyone stakes the same; those who get out split the pot. From 50 ZP${stakingOn ? ', or USDm and USDT on Celo' : ''}.</p></span>${ICON.chev}</button>
      </div>`)}
  </div>`,
  mount(root) {
    mountOffline(root);
    // sponsors' pools live now: whose, what to do, and how much is left (prize boxes are only for signed-in players)
    void api<Array<{ sponsor: string; title: string; url: string | null; symbol: string; mode: 'boxes' | 'ladder'; board: string | null; shares: number[] | null; totalCents: number; paidCents: number; endsAt: string; live: boolean }>>('/sponsors').then((ps) => {
      const box = root.querySelector('[data-k=sponsored]');
      const live = (ps ?? []).filter((p) => p.live && p.paidCents < p.totalCents);
      if (!box || !live.length) return;
      const amt = (c: number, sym: string) => `${(c / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${esc(sym)}`;
      box.innerHTML = live.map((p) => `<div class="spon ${p.mode}"><span class="sico">${p.mode === 'boxes' ? '&#10070;' : '&#9733;'}</span><span class="sbody"><small>Sponsored by ${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.sponsor)}</a>` : esc(p.sponsor)}</small><b>${esc(p.title)}</b>`
        + `<span>${p.mode === 'boxes' ? `Gold prize boxes lie in every district of your solo nights${account() ? '' : ' (sign in to find them)'}: reach one and its prize is yours once the night is checked.` : `The top ${p.shares?.length ?? 0} of the ${esc(p.board ?? 'week')} board share it when it ends.`}</span></span>`
        + `<span class="sleft"><b>${amt(p.totalCents - p.paidCents, p.symbol)}</b><small>left of ${amt(p.totalCents, p.symbol)}</small><i><u style="width:${Math.round((1 - p.paidCents / p.totalCents) * 100)}%"></u></i><em>ends ${new Date(p.endsAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</em></span></div>`).join('');
    });
    // the sheets: open, close (the x, a tap outside, Escape, or starting a night)
    const open = (k: string | null) => {
      root.querySelectorAll<HTMLElement>('[data-sheet]').forEach((x) => { x.hidden = x.dataset.sheet !== k; });
      document.documentElement.classList.toggle('sheet-open', !!k);
      if (k === 'solo') { redrawCities(); void syncCities().then(() => { if (root.isConnected) redrawCities(); }); } // as this device has them now, then as the account has them
    };
    const redrawCities = () => {
      const box = root.querySelector<HTMLElement>('[data-k=cities]');
      if (!box) return;
      box.nextElementSibling?.remove();
      box.outerHTML = cityPicker();
      root.querySelectorAll('[data-k=city-name]').forEach((x) => { x.innerHTML = pickedName(); });
    };
    root.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const o = t.closest<HTMLElement>('[data-open]');
      if (o) { open(o.dataset.open!); return; }
      if (t.closest('[data-close]') || t.classList.contains('sheet') || t.closest('[data-play]:not([data-play=join])')) { open(null); return; }
      // picking a city: campaign and gentle nights go there
      const b = t.closest<HTMLButtonElement>('[data-city]');
      if (!b || b.disabled) return;
      pickCity(b.dataset.city!);
      root.querySelectorAll<HTMLButtonElement>('[data-city]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); });
      root.querySelectorAll('[data-k=city-name]').forEach((x) => { x.innerHTML = pickedName(); });
    });
    root.addEventListener('submit', () => open(null)); // a room code: the rooms open over the page
    const esc2 = (e: KeyboardEvent) => { if (!root.isConnected) { window.removeEventListener('keydown', esc2); return; } if (e.key === 'Escape') open(null); };
    window.addEventListener('keydown', esc2);
    if (location.hash === '#solo' || location.hash === '#rooms') open(location.hash.slice(1));
    // a "beat my score" link: whose run it is and what it scored
    const id = raceId(), txt = root.querySelector<HTMLElement>('[data-k=race-text]');
    if (id && txt) void api<{ name: string; score: number; outcome: string; reached: number; tonight: boolean }>(`/ghost/${id}?meta=1`).then((g) => {
      if (!txt.isConnected) return;
      if (!g) { txt.textContent = 'That game could not be found (or the server is not reachable right now).'; root.querySelector('[data-play=race]')?.remove(); return; }
      txt.innerHTML = `<b>${esc(g.name)}</b> scored <b>${fmt(g.score)}</b> (${g.outcome === 'won' ? 'got out of the city' : `reached district ${g.reached}`}). Play the same city with their ghost running beside you, and beat it.${g.tonight ? '' : ' It is an older city, so your run will not go on the board.'}`;
    });
    // who is about, on the rooms button: a lobby without a list of empty rooms
    const out = root.querySelector<HTMLElement>('[data-k=live]');
    if (!out) return;
    const show = async () => {
      const n = await api<{ waiting: number; playing: number }>('/rooms/live');
      if (!out.isConnected) return;
      const bits = [n?.waiting ? `${n.waiting} waiting in a public room` : '', n?.playing ? `${n.playing} playing now` : ''].filter(Boolean);
      out.hidden = !bits.length;
      out.textContent = bits.join(' · ');
      setTimeout(() => { if (out.isConnected) void show(); }, 15000);
    };
    void show();
  },
};

// ---------------------------------------------------------------- ranks

const EMPTY: Record<Kind, string> = {
  night: 'Nobody has a score in today\'s city yet. Be the first: everyone plays the same streets today.',
  week: 'No scores this week yet.',
  streak: 'No one has got out of the city two days running. Yet.',
  rooms: 'Play three rounds of multiplayer signed in to be listed.',
  all: 'Nobody has a score yet. Be the first.',
};
export const ranks: Page = {
  title: 'Ranks',
  html: () => `
  <div class="wrap page">
    ${head('Rankings', 'Leaderboards', 'Every run is replayed on the server before it counts.', ICON.trophy)}
    <div class="btabs" role="tablist">${(Object.keys(BOARD_NAMES) as Kind[]).map((k, i) => `<button type="button" role="tab" data-kind="${k}"${i ? '' : ' class="on"'}><span class="bi">${BOARD_ICON[k]}</span>${BOARD_NAMES[k]}</button>`).join('')}</div>
    <div data-k="board"><div class="loading"><i></i>Loading the board&hellip;</div></div>
  </div>`,
  mount(root, ctx) {
    const out = root.querySelector<HTMLElement>('[data-k=board]')!;
    let kind: Kind = (sessionStorage.getItem('zp.board') as Kind | null) ?? 'night';
    // sponsors' ladders running now: their prizes are shown against the places they pay
    const ladders = api<Ladder[]>('/sponsors').then((ps) => (ps ?? []).filter((p) => p.mode === 'ladder' && p.live && p.shares?.length));
    const show = async () => {
      root.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => b.classList.toggle('on', b.dataset.kind === kind));
      out.innerHTML = '<div class="loading"><i></i>Loading the board&hellip;</div>';
      const want = kind, [b, ls] = await Promise.all([board(kind), ladders]);
      if (want !== kind) return; // switched while it loaded
      out.innerHTML = b ? drawBoard(b, ls.find((l) => l.board === b.kind) ?? null) : '<p class="muted">The board is not reachable right now.</p>';
      out.querySelector('[data-signin]')?.addEventListener('click', () => signInThen(ctx.refresh));
    };
    root.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => b.addEventListener('click', () => {
      kind = b.dataset.kind as Kind;
      try { sessionStorage.setItem('zp.board', kind); } catch { /* fine */ }
      void show();
    }));
    void show();
  },
};
/** A sponsor's ladder: the top places of a board share its pool when it ends. */
interface Ladder { sponsor: string; title: string; url: string | null; symbol: string; mode: string; board: string | null; shares: number[] | null; totalCents: number; endsAt: string; live: boolean }
/** What each board counts, and when it moves on (a new night starts at UTC midnight). */
const BOARD_WHAT: Record<Kind, string> = { night: 'Today\'s city, best score each', week: 'Last seven days added up', all: 'Best score ever, each', streak: 'Days running got out', rooms: 'Multiplayer, signed in' };
function untilMidnight(): string {
  const n = new Date(), left = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1) - n.getTime();
  const h = Math.floor(left / 36e5), m = Math.floor((left % 36e5) / 6e4);
  return h ? `${h}h ${m}m` : `${m}m`;
}
const money = (c: number, sym: string) => `${(c / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${esc(sym)}`;
/** Each board's mark on its tab. */
const BOARD_ICON: Record<Kind, string> = { night: '&#9788;', week: '&#9783;', all: '&#8734;', streak: '&#187;', rooms: ICON.users };
/** A title's tier, as the armoury's rarities: Legend gold down to Rookie grey; Bitten is red. */
const TITLE_TIER: Record<string, string> = { legend: 'r5', veteran: 'r4', survivor: 'r3', runner: 'r2', scavenger: 'r1', rookie: 'r1', bitten: 'rx' };
const ttl = (t: string) => `<span class="ttl2 ${TITLE_TIER[t.toLowerCase()] ?? 'r1'}">${esc(t)}</span>`;
/** A rank in a six-sided badge (medal colours for the top three). */
const badge = (rank: number, big = false) => `<span class="hex${rank <= 3 ? ` m${rank}` : ''}${big ? ' big' : ''}"><b>${rank}</b></span>`;
function drawBoard(b: Board, ladder: Ladder | null): string {
  const v = (n: number) => `${fmt(n)} <small>${unitOf(b, n)}</small>`;
  // what a place wins from a sponsor's ladder on this board
  const prize = (rank: number) => { const sh = ladder?.shares?.[rank - 1]; return ladder && sh ? `<span class="lprize" title="${esc(ladder.sponsor)} pays this place when the board closes">&#10070; ${money(Math.floor((ladder.totalCents * sh) / 100), ladder.symbol)}</span>` : ''; };
  const strip = `<div class="bstrip"><span class="bs"><b>${fmt(b.of)}</b> on the board</span><span class="bs">${BOARD_WHAT[b.kind]}</span>${b.kind === 'night' || b.kind === 'week' ? `<span class="bs clock">&#9201; New day in <b>${untilMidnight()}</b></span>` : ''}</div>`
    + (ladder ? `<div class="lban"><span class="sico">&#9733;</span><span class="lb"><small>Sponsored by ${ladder.url ? `<a href="${esc(ladder.url)}" target="_blank" rel="noopener">${esc(ladder.sponsor)}</a>` : esc(ladder.sponsor)}</small><b>${esc(ladder.title)}</b><span>The top ${ladder.shares!.length} on this board when it closes, ${new Date(ladder.endsAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}, share the pool.</span></span><span class="lpot"><b>${money(ladder.totalCents, ladder.symbol)}</b><small>prize pool</small></span></div>` : '');
  const chips = (d: string) => d.split(' · ').map((x) => `<span class="dchip">${esc(x)}</span>`).join('');
  const me = b.me
    ? (() => {
        const m = b.me, gap = m.toNext?.gap ?? 0, prog = m.toNext ? Math.max(0.04, Math.min(1, Math.max(0, m.value) / Math.max(1, Math.max(0, m.value) + gap))) : 1;
        return `<div class="mine2${m.rank <= 3 ? ` m${m.rank}` : ''}">${badge(m.rank, true)}<div class="mb"><span class="mk">You &middot; of ${fmt(b.of)}</span><b class="mname">${esc(account() ? shown(account()!) : 'You')}</b>${ttl(m.title)}
          <div class="mgo"><i><b style="width:${Math.round(prog * 100)}%"></b></i><span>${m.toNext ? `${fmt(gap)} to pass <b>${esc(m.toNext.name)}</b>` : 'Top of the board'}</span></div></div><span class="mvw"><b class="mv">${v(m.value)}</b>${prize(m.rank)}</span></div>`;
      })()
    : account() ? '' : '<div class="mine2 out"><span class="hex big"><b>?</b></span><div class="mb"><span class="mk">You</span><b class="mname">Not on the board</b><span class="muted">Sign in and play to see where you stand.</span></div><button class="btn sm" type="button" data-signin>Sign in</button></div>';
  if (!b.rows.length) return `${strip}${me}<div class="empty"><span class="ico">${ICON.trophy}</span><p><b>The board is empty</b>${EMPTY[b.kind]}</p></div>${rules(b)}`;
  const top = b.rows.slice(0, 3), order = top.length === 3 ? [top[1]!, top[0]!, top[2]!] : top;
  const pod = `<div class="podium2">${order.map((r) => `<div class="pz m${r.rank}"><div class="pzc">${r.rank === 1 ? '<span class="crown">&#9819;</span>' : ''}<span class="hex tok m${r.rank}${r.rank === 1 ? ' big' : ''}"><b>${esc((r.name.trim()[0] ?? '?').toUpperCase())}</b></span><span class="n">${seenDot(r.on)}${esc(r.name)}</span>${ttl(r.title)}<div class="v">${v(r.value)}</div>${prize(r.rank)}</div><div class="pzb"><b>${r.rank}</b></div></div>`).join('')}</div>`;
  const best = Math.max(1, ...b.rows.map((r) => r.value));
  const myName = account() ? shown(account()!) : null;
  const seg = (x: number) => { const n = Math.round(Math.max(0, Math.min(1, x)) * 10); return `<i class="vseg">${Array.from({ length: 10 }, (_, k) => `<u class="${k < n ? 'on' : ''}"></u>`).join('')}</i>`; };
  const rows = `<ol class="rows2">${b.rows.map((r) => `<li class="${r.rank <= 3 ? `m${r.rank}` : ''}${r.name === myName ? ' me' : ''}">${badge(r.rank)}<span class="n"><b>${seenDot(r.on)}${esc(r.name)}${r.name === myName ? ' <span class="youtag">You</span>' : ''}</b>${ttl(r.title)}<span class="d">${chips(detail(b.kind, r.detail))}${b.kind === 'night' && typeof r.detail.run === 'string' && /^[0-9a-f-]{36}$/.test(r.detail.run) ? `<a class="race" href="/play?race=${r.detail.run}">&#9655; Race their ghost</a>` : ''}</span></span><span class="v"><span>${v(r.value)}</span>${seg(Math.max(0, r.value) / best)}${prize(r.rank)}</span></li>`).join('')}</ol>`;
  const legend = b.rows.some((r) => r.on) ? `<p class="seen-key">${seenDot('online')}Online now <span>${seenDot('today')}Active today</span></p>` : '';
  return `${strip}${me}${pod}${rows}${legend}${rules(b)}`;
}
const rules = (b: Board) => (b.rules.length ? `<details class="rules"><summary>How this board is scored</summary><ul>${b.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></details>` : '');

// ---------------------------------------------------------------- profile

export const profile: Page = {
  title: 'Profile',
  html: () => {
    const me = account();
    if (!me) return `
  <div class="wrap page">
    ${head('Survivor file', 'Profile', '', ICON.user)}
    <div class="pgate"><span class="hex big"><b>?</b></span><div class="pgb"><span class="pk">File locked</span><h3>Sign in to keep a record</h3>
      <ul class="pperks"><li><b>&#9733;</b>Your best score each day goes on the leaderboard</li><li><b>&#187;</b>Your streak counts</li><li><b>&#9760;</b>Your last self waits for you where you fell</li><li><b>&#10070;</b>Multiplayer, ZP and sponsors' prize boxes open</li></ul>
      <p class="muted">Free: Google, a passkey, or a wallet like MiniPay.</p><button class="btn" type="button" data-signin>Sign in</button></div></div>
  </div>`;
    return `
  <div class="wrap page">
    ${head('Survivor file', 'Profile', '', ICON.user)}
    <div class="prof">
      <div>
        <div class="pcard">
          <span class="pribbon" data-k="ptitle" hidden></span><span class="psurv" data-k="psurv" hidden></span>
          <div class="pname" data-k="pname"><h2>${esc(shown(me))}</h2>${me.name ? `<button class="iconbtn" type="button" data-k="rename" aria-label="Change your name" title="Change your name">${ICON.edit}</button>` : ''}</div>
          ${inMiniPay() ? '' : `<div class="addr"><span>${esc(short(me.address))}</span><button class="iconbtn sm" type="button" data-k="copy" aria-label="Copy address" title="Copy address">${ICON.copy}</button></div>`}
          <div class="muted" data-k="since" style="font-size:13px;margin-top:4px">&nbsp;</div>
          <form data-k="name"${me.name ? ' hidden' : ''}><input name="name" maxlength="20" placeholder="Pick a name others see" value="${esc(me.name ?? '')}" aria-label="Name" autocomplete="off" /><button class="btn sm" type="submit">Save</button>${me.name ? '<button class="btn ghost sm" type="button" data-k="cancel">Cancel</button>' : ''}</form>
          <div class="err" data-k="nameerr" style="font-size:14px;min-height:1.2em;margin-top:4px"></div>
          <div class="pstats pstats2"><span><i>&#10003;</i><small>Checked games</small><b data-k="pruns">&mdash;</b></span><span><i>&#9733;</i><small>Best lately</small><b data-k="pbest">&mdash;</b></span><span><i>&#9760;</i><small>Kills lately</small><b data-k="pkills">&mdash;</b></span><span><i>&#10148;</i><small>Got out</small><b data-k="pesc">&mdash;</b></span></div>
        </div>
        <div class="pacts">
          <button class="btn red" type="button" data-play="solo" disabled>Play now</button>
          <button class="btn ghost" type="button" data-k="out">Sign out</button>
        </div>
      </div>
      <div>
        <div class="pbank pbank2" data-k="bank"><i class="coin">Z</i><span class="pbv"><span class="k">Bank</span><b data-k="zp">&hellip;</b></span><span class="pbc" data-k="bankc"></span><a class="btn sm" href="/armoury">Armoury &rsaquo;</a></div>
        <div class="pprize" data-k="prizes" hidden><span class="sico">&#10070;</span><span class="k">Prizes</span><span class="v" data-k="prizev"></span><small>Won from sponsors and owed to you. Paid out to your wallet with withdrawals (coming soon), after a one-time identity check.</small></div>
        <div class="kicker">Bring a friend <span class="kmore" data-k="refsum"></span></div>
        <div class="refcard" data-k="ref"><p class="muted">Loading&hellip;</p></div>
        <div class="kicker">Standing <a class="kmore" href="/ranks">All boards &rsaquo;</a></div>
        <div class="boxes2" data-k="boxes">${(Object.keys(BOARD_NAMES) as Kind[]).map((k) => `<a class="box2" href="/ranks" data-box="${k}"><span class="k"><span class="bi">${BOARD_ICON[k]}</span>${BOARD_NAMES[k]}</span><span class="hex"><b>&mdash;</b></span><span class="bt">&nbsp;</span><small>&nbsp;</small></a>`).join('')}</div>
        <div class="kicker">Recent games <span class="kmore" data-k="rsum"></span></div>
        <ul class="runs runs2" data-k="runs" style="margin-top:8px"><li><span class="body muted">Loading&hellip;</span></li></ul>
      </div>
    </div>
  </div>`;
  },
  mount(root, ctx) {
    const me = account();
    if (!me) return;
    // friends brought in by your links: the invite to send, who came, and what it paid
    void referrals().then((r) => {
      const box = root.querySelector<HTMLElement>('[data-k=ref]');
      if (!box) return;
      if (!r) { box.innerHTML = '<p class="muted">Could not load your invites right now.</p>'; return; }
      const sum = root.querySelector('[data-k=refsum]');
      if (sum && r.joined) sum.textContent = `${r.qualified} of ${r.joined} played ${r.games}`;
      box.innerHTML = `<div class="refhead"><span class="refz"><b>+${fmt(r.reward)}</b><small>ZP a friend</small></span>
          <p>Send your link. A friend who signs in and plays <b>${r.games} games</b> gets <b>${fmt(r.welcome)} ZP</b>, and you get <b>${fmt(r.reward)}</b>. Beat-the-ghost bonus: if they beat your score, <b>+${r.beat}</b> each.</p></div>
        <div class="refstats"><span><b>${r.joined}</b><small>Joined</small></span><span><b>${r.qualified}</b><small>Played ${r.games}</small></span><span><b>${fmt(r.earned)}</b><small>ZP earned</small></span><span><b>${r.monthLeft}</b><small>Left this month</small></span></div>
        ${r.friends.length ? `<ul class="reflist">${r.friends.map((f) => `<li><b>${esc(f.name)}</b><span class="refpips">${Array.from({ length: r.games }, (_, k) => `<i class="${k < f.games ? 'on' : ''}"></i>`).join('')}</span><small>${f.paid ? (f.rewarded ? `+${fmt(r.reward)} ZP` : 'Played (monthly limit reached)') : `${f.games}/${r.games} games`}${f.beat ? ` &middot; beat your ghost +${r.beat}` : ''}</small></li>`).join('')}</ul>` : ''}
        <button class="btn" type="button" data-k="invite">Invite friends</button>`;
      box.querySelector('[data-k=invite]')?.addEventListener('click', () => void shareLink(`Play Zombie Plague with me: survive the city before you turn. Sign in free and play ${r.games} games for ${r.welcome} ZP:`, `${location.origin}/play?ref=${r.code}`));
    });
    root.querySelector('[data-k=out]')?.addEventListener('click', () => {
      if (!confirm(`Sign out ${shown(me)} on this device?`)) return;
      void import('../net/account').then((m) => { m.signOut(); ctx.refresh(); });
    });
    const form = root.querySelector<HTMLFormElement>('[data-k=name]')!;
    const nameBox = root.querySelector<HTMLElement>('[data-k=pname]')!;
    const input = form.elements.namedItem('name') as HTMLInputElement;
    const errBox = root.querySelector('[data-k=nameerr]')!;
    const editing = (on: boolean) => { form.hidden = !on; nameBox.hidden = on; errBox.textContent = ''; if (on) { input.value = me.name ?? ''; input.focus(); input.select(); } };
    root.querySelector('[data-k=rename]')?.addEventListener('click', () => editing(true));
    root.querySelector('[data-k=cancel]')?.addEventListener('click', () => editing(false));
    root.querySelector('[data-k=copy]')?.addEventListener('click', (e) => {
      const b = e.currentTarget as HTMLElement;
      void navigator.clipboard?.writeText(me.address).then(() => { b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 1200); });
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) return;
      if (v === me.name) { editing(false); return; }
      const btn = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
      btn.disabled = true;
      void setName(v).then((err) => { btn.disabled = false; if (err) errBox.textContent = err; else ctx.refresh(); });
    });
    root.querySelectorAll<HTMLElement>('[data-box]').forEach((el) => el.addEventListener('click', () => { try { sessionStorage.setItem('zp.board', el.dataset.box!); } catch { /* fine */ } }));
    const TIER_ORDER = ['legend', 'veteran', 'survivor', 'runner', 'scavenger', 'rookie', 'bitten'];
    let bestTitle: string | null = null;
    for (const k of Object.keys(BOARD_NAMES) as Kind[]) {
      void board(k).then((b) => {
        const box = root.querySelector(`[data-box=${k}]`);
        if (!box || !b) return;
        if (b.me && (!bestTitle || TIER_ORDER.indexOf(b.me.title.toLowerCase()) < TIER_ORDER.indexOf(bestTitle.toLowerCase()))) {
          bestTitle = b.me.title;
          const rb = root.querySelector<HTMLElement>('[data-k=ptitle]')!;
          rb.hidden = false; rb.className = `pribbon ${TITLE_TIER[bestTitle.toLowerCase()] ?? 'r1'}`; rb.textContent = bestTitle;
        }
        box.querySelector('.hex b')!.textContent = b.me ? String(b.me.rank) : '—';
        if (b.me && b.me.rank <= 3) { box.classList.add(`m${b.me.rank}`); box.querySelector('.hex')!.classList.add(`m${b.me.rank}`); }
        box.querySelector('.bt')!.innerHTML = b.me ? ttl(b.me.title) : '';
        box.querySelector('small')!.textContent = b.me ? `${fmt(b.me.value)} ${unitOf(b, b.me.value)}` : k === 'rooms' ? 'Three rounds to be listed' : 'Not on it yet';
      });
    }
    void import('./kit').then((k) => k.armoury()).then((a) => {
      const z = root.querySelector('[data-k=zp]'), c = root.querySelector('[data-k=bankc]');
      if (z) z.innerHTML = a ? `${fmt(a.cash)} <small>ZP</small>` : '&mdash;';
      if (c && a) c.innerHTML = `<span class="kchip">${a.owned.kit.length} kit owned</span><span class="kchip">${a.loans.length} on loan</span><span class="kchip">+${fmt(a.earnedToday)} / ${fmt(a.dailyCap)} today</span>`;
      const sv = a?.loadouts.ranked.survivor, ps = root.querySelector<HTMLElement>('[data-k=psurv]');
      if (sv && ps && SURVIVORS[sv as SurvivorId]) { ps.hidden = false; ps.textContent = `Plays as ${SURVIVORS[sv as SurvivorId].name}`; }
      const card = root.querySelector<HTMLElement>('.pcard');
      if (card && a) card.style.backgroundImage = `linear-gradient(180deg, rgba(6,11,6,0) 35%, #060b06 80%), radial-gradient(ellipse at 50% 30%, rgba(132,204,22,.16), transparent 60%), url(/survivors/${a.loadouts.ranked.survivor ?? 'sam'}.webp)`;
    });
    void api<Me>('/me').then((m) => {
      const list = root.querySelector('[data-k=runs]');
      if (!list) return;
      if (!m) { list.innerHTML = '<li><span class="body muted">Could not load your games. Your sign-in may have expired: sign out and in again.</span></li>'; return; }
      const put = (k: string, v: string) => { const e = root.querySelector(`[data-k=${k}]`); if (e) e.textContent = v; };
      put('pruns', fmt(m.okRuns));
      const won = (m.prizes ?? []).filter((p) => p.cents > 0);
      if (won.length) { root.querySelector<HTMLElement>('[data-k=prizes]')!.hidden = false; root.querySelector('[data-k=prizev]')!.innerHTML = won.map((p) => `<b>${(p.cents / 100).toFixed(2)}</b> ${esc(p.symbol)}`).join(' &middot; '); }
      put('pbest', m.runs.length ? fmt(Math.max(...m.runs.map((r) => r.score))) : '—');
      put('pkills', fmt(m.runs.reduce((n, r) => n + r.kills, 0)));
      const outs = m.runs.filter((r) => r.outcome === 'won').length;
      put('pesc', m.runs.length ? `${outs}/${m.runs.length}` : '—');
      const rs = root.querySelector('[data-k=rsum]'); if (rs && m.runs.length) rs.textContent = `${outs} out of ${m.runs.length} got out`;
      root.querySelector('[data-k=since]')!.textContent = `Joined ${new Date(m.account.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })} · ${m.okRuns} checked ${m.okRuns === 1 ? 'run' : 'runs'}`;
      list.innerHTML = m.runs.length ? m.runs.map((r) => {
        const won = r.outcome === 'won';
        const what = won ? `Got out with ${Math.round(r.secondsLeft)}s left` : `${r.lossReason === 'caught' ? 'Caught' : 'Turned'} in district ${r.chapter + 1}`;
        return `<li class="${won ? 'won' : 'fell'}"><span class="ri">${won ? '&#10003;' : '&#9760;'}</span><span class="body"><b>${what}</b><span class="rchips"><span class="dchip">${won ? 'Escaped' : `District ${r.chapter + 1}`}</span><span class="dchip">${r.kills} kills</span><span class="dchip">${ago(r.createdAt)}</span></span></span>`
          + `<span class="v">${r.replayOk ? `<span>${fmt(r.score)} <small>pts</small></span><em class="stamp">Verified</em>` : '<em class="stamp bad">Not verified</em>'}</span></li>`;
      }).join('') : '<li><span class="body muted">No games yet. Play one and it shows up here.</span></li>';
    });
  },
};

// ---------------------------------------------------------------- how to play

const MANUAL = [['mission', 'Mission'], ['threats', 'Threats'], ['controls', 'Controls'], ['scoring', 'Scoring'], ['faq', 'FAQ']] as const;
const MANUAL_ICON: Record<string, string> = { mission: '&#9678;', threats: '&#9763;', controls: '&#10021;', scoring: '&#9733;', faq: '?' };
/** The threats, as intel cards: an icon, what it is, what to do about it. */
const INTEL: Array<[string, string, string, string]> = [
  ['&#9763;', 'The clock', 'It is your infection', 'Every bite jumps it forward. Antiviral doses hold it back. When it runs out, you are one of them.'],
  ['&#9888;', 'People', 'Who is bitten?', 'Some will follow you. Someone coughing may already be bitten: check them, and decide whether to leave them.'],
  ['&#9681;', 'Stealth', 'Light and noise', 'Your light shows them where you are. Kill it, throw a bottle to pull them away, listen for screamers.'],
  ['&#10006;', 'Loot', 'Houses and stores', 'Search houses for doses, diamonds and rounds. A red X means something is inside. Spend diamonds at weapon stores.'],
  ['&#9881;', 'Wheels', 'Cars and bikes', 'Faster than running, with seats for the people you saved. Every engine is heard. Watch the fuel.'],
  ['&#9760;', 'Memory', 'Your last self', 'Where you fell, you wait, still carrying what you carried. Put it down to take your gear back.'],
];
export const how: Page = {
  title: 'How to play',
  html: () => `
  <div class="wrap page manual">
    ${head('Field manual', 'How to play', 'Bitten. The clock is your infection. Get out before you turn.', ICON.book)}
    <div class="btabs mtabs2" role="tablist">${MANUAL.map(([k, n], i) => `<button type="button" role="tab" data-m="${k}"${i ? '' : ' class="on"'}><span class="bi">${MANUAL_ICON[k]}</span>${n}</button>`).join('')}</div>

    <section data-mp="mission">
      <div class="objs">
        <div class="obj obj2"><span class="hex"><b>1</b></span><span class="ok">Objective</span><b>Do the jobs</b><p>The yellow arrow and the ring on your map show the next one.</p></div>
        <div class="obj obj2"><span class="hex"><b>2</b></span><span class="ok">Objective</span><b>Find the way out</b><p>It opens once the jobs are done: a subway, a gate, a boat, a helicopter.</p></div>
        <div class="obj obj2 last"><span class="hex"><b>3</b></span><span class="ok">Objective</span><b>Beat the clock</b><p>Bites take time off. Doses put it back. Zero and you turn.</p></div>
      </div>
      <div class="dk" style="margin:22px 0 10px">The campaign &middot; each city harder</div>
      <div class="mcities">${CITY_CARDS.map((c, i) => `<div class="mcity t${c.threat}"><span class="mn">${i + 1}</span><span><b>${esc(c.name)}</b><small>${c.chapters} chapters</small></span><span class="threat">${skulls(c.threat)}</span><p>${esc(c.blurb)}</p><span class="mpips" title="${c.chapters} chapters">${Array.from({ length: c.chapters }, () => '<i></i>').join('')}</span></div>`).join('')}</div>
      <div class="mnote mnote2"><span class="hex"><b>&#9788;</b></span><span><b>The daily challenge</b> is in Port Halden, with the same streets for everyone, so the board is fair. Campaign games are new streets every time.</span><a class="btn red sm" href="/play">Play now</a></div>
    </section>

    <section data-mp="threats" hidden>
      <div class="intel">${INTEL.map(([ico, k, t, p]) => `<div class="icard"><span class="iico">${ico}</span><div><span class="dk">${k}</span><b>${t}</b><p>${p}</p></div></div>`).join('')}</div>
    </section>

    <section data-mp="controls" hidden>
      <div class="only-touch"><div class="dk" style="margin-bottom:12px">On a phone &middot; drag anywhere to move</div>
        <div class="pads"><div><span>FIRE</span>Shoot, or swing</div><div><span>USE</span>Search, talk, drive, open</div><div><span>&#8635;</span>Reload</div><div><span>SWAP</span>Change weapon</div><div><span>THROW</span>Bottle, grenade or molotov</div><div><span>LIGHT</span>Flashlight on or off</div></div>
        <p class="mfoot">Tap the minimap for the full map. <button class="linkish" type="button" data-toggle="show-keys">Keyboard controls</button></p></div>
      <div class="only-keys"><div class="dk" style="margin-bottom:12px">On a keyboard</div>
        <div class="keys2"><div><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span>Move</div><div><span><kbd>Space</kbd></span>Fire</div><div><span><kbd>E</kbd></span>Use</div><div><span><kbd>R</kbd></span>Reload</div>
          <div><span><kbd>Q</kbd></span>Swap weapon</div><div><span><kbd>F</kbd></span>Flashlight</div><div><span><kbd>G</kbd></span>Throw</div><div><span><kbd>T</kbd></span>What you throw</div><div><span><kbd>M</kbd></span>Full map</div></div>
        <p class="mfoot">No mouse needed. <button class="linkish" type="button" data-toggle="show-touch">Phone controls</button></p></div>
    </section>

    <section data-mp="scoring" hidden>
      <div class="split">
        <div class="card mcard"><div class="ph">What counts</div><ol class="steps rules2" data-k="rules"><li class="muted">Loading the rules&hellip;</li></ol>
          <p class="mfoot">Every run is replayed on the server before it counts. Only your best score of the day is on the board.</p></div>
        <div class="mside">
          <div class="card mcard"><div class="ph">The boards</div><ul class="mboards">${(Object.keys(BOARD_NAMES) as Kind[]).map((k) => `<li><span class="hex"><b>${BOARD_ICON[k]}</b></span><span><b>${BOARD_NAMES[k]}</b><small>${BOARD_WHAT[k]}</small></span></li>`).join('')}</ul><a class="btn ghost sm" href="/ranks">See the boards &rsaquo;</a></div>
          <div class="card mcard"><div class="ph">Multiplayer</div><h3>Rooms</h3><p>2 to 8 players on the same streets, one exit with seats for half of you. Public rooms put you with whoever is waiting; private rooms are joined by code. Three rounds signed in put you on the rooms board.</p></div>
          <div class="card mcard gold"><div class="ph">Sponsors</div><h3>Prize boxes &amp; ladders</h3><p>When a sponsor is on, gold prize boxes lie in the districts of signed-in solo games: reach one and its prize (in a stablecoin) is yours once the game is checked. A sponsor's ladder pays the top of a board when it closes.</p></div>
        </div>
      </div>
    </section>

    <section data-mp="faq" class="faq faq2" hidden>
      <details><summary>Do I need a wallet?</summary><p>No. Sign in with Google or a passkey, and a wallet is made for you. MiniPay and other wallet browsers sign in with the wallet they already have.</p></details>
      <details><summary>Is it free?</summary><p>Yes. Guests get about three minutes before a free sign-in (in MiniPay you just play). Diamonds (found during a game; what you gain is banked as ZP when it ends) and ZP (banked between games) are game currencies: not money, never withdrawn. Real money only comes into staked rooms, which are optional, and sponsors' prizes, which cost you nothing.</p></details>
      <details><summary>What are the gold prize boxes?</summary><p>Sponsors put up a pool in a stablecoin (USDT, USDm or USDC). While it lasts, gold boxes lie in the districts of signed-in solo games. Reach one and the server draws its prize once your game is checked; it shows on your profile and is paid with withdrawals, after a one-time identity check.</p></details>
      <details><summary>Why turn my phone?</summary><p>The streets need the width, and the controls need both thumbs. The site works upright; only the game turns.</p></details>
      <details><summary>Full screen on iPhone?</summary><p>Tap Share, then Add to Home Screen, and play from the new icon.</p></details>
      <details><summary>What is the Armoury?</summary><p>Where you spend ZP: weapons, gear and supplies you keep, upgrades, and survivors with perks. One loadout for the daily challenge (everyone gets the same 8 points: choice, not power) and one for the campaign, with no limit. ZP is never paid out.</p></details>
      <details><summary>Can someone fake a score?</summary><p>Every game is sent as the inputs that made it, and the server plays it again before it counts. A game that does not replay to the same result is not on the board.</p></details>
      <details><summary>Where is my progress kept?</summary><p>Signed in, on the server: your games, standing, cities and last self. As a guest, only on this device.</p></details>
    </section>
  </div>`,
  mount(root) {
    root.querySelectorAll<HTMLButtonElement>('[data-toggle]').forEach((b) => b.addEventListener('click', () => document.documentElement.classList.toggle(b.dataset.toggle!)));
    const pick = (k: string) => {
      root.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => { const on = b.dataset.m === k; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); if (on) { const bar = b.parentElement!; bar.scrollTo({ left: b.offsetLeft - (bar.clientWidth - b.clientWidth) / 2, behavior: 'smooth' }); } });
      root.querySelectorAll<HTMLElement>('[data-mp]').forEach((x) => { x.hidden = x.dataset.mp !== k; });
    };
    root.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.addEventListener('click', () => { pick(b.dataset.m!); history.replaceState(null, '', `#${b.dataset.m}`); }));
    const h = location.hash.slice(1);
    if (MANUAL.some(([k]) => k === h)) pick(h);
    void board('night').then((b) => {
      const ul = root.querySelector('[data-k=rules]');
      if (ul) ul.innerHTML = b?.rules.length ? b.rules.map((r) => `<li>${esc(r)}</li>`).join('') : '<li>Clearing districts, getting out and the time you have left count most; kills, people helped and a clean run add to it; bites and doses cost a little. Only your best score of the day counts.</li>';
    });
  },
};

// ---------------------------------------------------------------- armoury

export const armouryPage: Page = {
  title: 'Armoury',
  html: () => account() ? `
  <div class="wrap page">
    ${head('Between games', 'Armoury', 'Spend what your games earn, then choose what you carry in.', ICON.shieldGun)}
    <div data-k="armoury"><div class="loading"><i></i>Opening the armoury&hellip;</div></div>
  </div>` : `
  <div class="wrap page">
    ${head('Between games', 'Armoury')}
    <div class="card" style="max-width:640px"><h3>Sign in to arm yourself</h3><p>Signed in, every verified game banks ZP. Spend it on weapons, gear and upgrades you keep, or borrow kit for a few days, and choose the loadout you carry in.</p><p style="margin-top:16px"><button class="btn" type="button" data-signin>Sign in</button></p></div>
  </div>`,
  mount(root) {
    const into = root.querySelector<HTMLElement>('[data-k=armoury]');
    if (into) void import('./armoury').then((m) => m.mountArmoury(into));
  },
};

// ---------------------------------------------------------------- admin

export const admin: Page = {
  title: 'Admin',
  html: () => `<div class="wrap page">${head('Operator console', 'Command', `Server, players, identity checks, promotions and the money.${account() ? '' : ' Sign in with an admin wallet.'}`, ICON.key)}<div data-k="admin"></div></div>`,
  mount(root, ctx) { ctx.admin(root.querySelector('[data-k=admin]')!); },
};

export const notFound: Page = {
  title: 'Not found',
  html: () => `<div class="wrap page"><div class="lost">
    <span class="lk"><i></i>Signal lost &middot; ${esc(location.pathname.slice(0, 40))}</span>
    <b class="l404" aria-hidden="true">404</b>
    <h1>Nothing here</h1>
    <p>Whatever was on this street is gone. Turn back before they hear you.</p>
    <div class="lacts"><a class="btn" href="/">Back home</a><a class="btn red" href="/play">Play</a><a class="btn ghost" href="/ranks">Ranks</a></div>
  </div></div>`,
};

