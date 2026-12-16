// About, Privacy and Terms: the pages MiniPay (and anyone else) expects a game that touches money to have. Plain
// words, and only what the game really does: when the game changes what it keeps or how money moves, change these too.
import type { Page } from './pages';
import { ICON } from './kit';
import { CITY_CARDS } from '../seams/cities';

/** Who runs the game, as these pages and the footer name it. */
export const OPERATOR = 'the Zombie Plague team';
export const SUPPORT = 'support@zplague.xyz';
const UPDATED = '11 December 2026';
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** The contents and back-to-top links scroll within the page (not a route change). */
function docMount(root: HTMLElement): void {
  root.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]');
    if (!a) return;
    e.preventDefault();
    root.querySelector(a.getAttribute('href')!)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/** A document page: a header with its code and date, a numbered contents list beside numbered sections (each
 *  section's heading gets an anchor), the first card as the summary. */
const page = (kicker: string, title: string, body: string, icon = ICON.shield) => {
  const heads: string[] = [];
  const numbered = body.replace(/<div class="sec"><h2 class="ph2">(.*?)<\/h2>/g, (_, h: string) => {
    heads.push(h);
    const n = String(heads.length).padStart(2, '0'), id = `s${heads.length}`;
    return `<div class="sec doc" id="${id}"><h2 class="ph2"><span class="hex"><b>${n}</b></span>${h}</h2><a class="totop" href="#top" aria-label="Back to the top">&#8593;</a>`;
  }).replace('<div class="card">', '<div class="card docsum"><span class="dk">In short</span>');
  const code = `ZP-${kicker.slice(0, 4).toUpperCase()}-01`;
  return `
  <div class="wrap page legal legal2" id="top">
    <div class="phead dochead"><span class="pico">${icon}</span><div><div class="kicker">${kicker} &middot; ${code}</div><h1 class="ph1">${title}</h1><p class="sub">Last updated ${UPDATED} &middot; ${heads.length} sections</p></div><span class="docstamp">Plain words</span></div>
    <div class="docgrid">
      <nav class="doctoc" aria-label="Contents"><span class="dk">Contents</span><ol>${heads.map((h, i) => `<li><a href="#s${i + 1}"><b>${String(i + 1).padStart(2, '0')}</b>${h}</a></li>`).join('')}</ol></nav>
      <div class="docbody">${numbered}</div>
    </div>
  </div>`;
};

export const about: Page = {
  title: 'About',
  html: () => `
  <div class="wrap page about">
    <div class="abhero ab2"><span class="abstamp">Outbreak</span>
      <div class="abtext"><div class="kicker">Case file &middot; About</div><h1 class="ph1">Zombie Plague</h1>
        <p>A survival horror game in your browser. You were bitten, and the clock is your infection: do each district's jobs, find the doses and get out before you turn. ${WORDS[CITY_CARDS.length] ?? CITY_CARDS.length} cities, each harder than the last, and a ranked night every day with the same streets for everyone.</p>
        <div class="abfacts"><span><b>${CITY_CARDS.length}</b><small>cities</small></span><span><b>${CITY_CARDS.reduce((n, c) => n + c.chapters, 0)}</b><small>chapters</small></span><span><b>2&ndash;8</b><small>players a room</small></span><span><b>100%</b><small>runs replayed</small></span></div>
      </div>
      <div class="abimg"><img src="/intro/bg-zombie-portrait.webp" alt="" loading="lazy" /><span class="abrec"><i></i>Subject 0</span></div>
    </div>
    <div class="abgrid">
      <div class="abcard ab2 g" data-n="01"><span class="abico">${ICON.users}</span><span class="dk">Who runs it</span><h3>An independent team</h3><p>Made and run by ${OPERATOR}. It is <b>not</b> made by, run by or affiliated with Opera, MiniPay, Celo or any wallet it works in. Those are places it can be played from; questions about the game come to us.</p></div>
      <div class="abcard ab2 y" data-n="02"><span class="abico">${ICON.coin}</span><span class="dk">Free to play</span><h3>No money needed</h3><p>Diamonds (found during a game, and banked as ZP at its end) and ZP (banked between games, spent in the Armoury) are game currencies: not money, never withdrawn. Optional: buying ZP with a stablecoin, and staked rooms where those who get out split the pot.</p></div>
      <div class="abcard ab2 b" data-n="03"><span class="abico">${ICON.play}</span><span class="dk">Getting in</span><h3>Press Play</h3><p>In MiniPay you are signed in with one free signature. Elsewhere, sign in with Google, a passkey or a wallet. The <a href="/how-to-play">field manual</a> has the controls and the rules.</p></div>
      <div class="abcard ab2 r" data-n="04"><span class="abico">${ICON.shield}</span><span class="dk">Fair play</span><h3>Every score is replayed</h3><p>A game is sent as the inputs that made it, and the server plays it again before it counts. What is on the board is what really happened.</p></div>
    </div>
    <div class="abcontact ab2"><span class="dk"><i class="sig"></i>Comms channel</span><a class="btn" href="mailto:${SUPPORT}">${SUPPORT}</a><span class="ablinks"><a href="/privacy">Privacy</a> &middot; <a href="/terms">Terms</a></span></div>
  </div>`,
};

export const privacy: Page = {
  title: 'Privacy',
  mount: docMount,
  html: () => page('Privacy', 'What we keep, and why', `
    <div class="card"><p>We keep as little as the game needs. We do not sell data, show ads, or use tracking or analytics scripts.</p></div>
    <div class="sec"><h2 class="ph2">What we keep</h2><ul class="steps">
      <li><b>Your wallet address</b>, which is your account. Other players never see it: they see your name, or a name made from your wallet.</li>
      <li><b>The name you choose</b>, if you choose one.</li>
      <li><b>Your games</b>: the inputs of each game (so the server can replay it and check the score), the score, and the path you took (so others can race your ghost).</li>
      <li><b>Your game balances</b>: ZP, what you own, borrow and lend in the Armoury, and your rooms' results.</li>
      <li><b>Deposits and stakes</b>: the transactions you send, which are public on the Celo blockchain anyway.</li>
      <li><b>Short-lived technical data</b>: your IP address, to slow down abuse, and whether you are online. These are not stored with your account.</li>
    </ul></div>
    <div class="sec"><h2 class="ph2">On your device</h2>
      <p>The game keeps your sign-in, settings, loadouts and, as a guest, your progress in your browser's storage. If you save the game for offline play, its files are kept there too. Clearing the site's data removes all of it.</p></div>
    <div class="sec"><h2 class="ph2">Others who handle data</h2><ul class="steps">
      <li><b>Google or passkey sign-in</b> goes through thirdweb, which makes and keeps a wallet for you. We receive only its address.</li>
      <li><b>Identity checks</b> (only before money first leaves the game, never to play) are done by Didit. Didit keeps the documents and the selfie; we keep only whether the check passed and, if not, why. We send Didit an account number, not your address or name.</li>
      <li><b>Hosting</b>: the site is served by Vercel and the game server runs on a rented server. Blockchain reads go through Celo's public network.</li>
    </ul></div>
    <div class="sec"><h2 class="ph2">Your choices</h2>
      <p>You can play as a guest without an account. To have your account, name and games deleted, write to <a href="mailto:${SUPPORT}">${SUPPORT}</a> with the name you play under. Blockchain transactions cannot be deleted by anyone.</p></div>`),
};

export const terms: Page = {
  title: 'Terms',
  mount: docMount,
  html: () => page('Terms', 'Terms of use', `
    <div class="card"><p>By playing Zombie Plague you agree to these terms. The game is run by ${OPERATOR} and is not affiliated with Opera, MiniPay or Celo.</p></div>
    <div class="sec"><h2 class="ph2">The game</h2><ul class="steps">
      <li>The game is offered as it is. We work to keep it running and fair, but it may change, pause or have faults.</li>
      <li>Play fairly. Scores are checked by replaying them; games that do not replay, and accounts that cheat, may be removed from the boards and lose their balances.</li>
      <li>Names must not impersonate others or be offensive; we may change them.</li>
    </ul></div>
    <div class="sec"><h2 class="ph2">Diamonds and ZP</h2>
      <p>Diamonds and ZP are game currencies with no cash value. They cannot be withdrawn, sold or exchanged for money, including ZP bought with a deposit. Deposits are final once the game has counted them.</p></div>
    <div class="sec"><h2 class="ph2">Staked rooms</h2><ul class="steps">
      <li>Staked rooms use real stablecoins and are optional. Only stake what you can afford to lose, and only if you are 18 or older and such play is lawful where you are.</li>
      <li>Everyone stakes the same. Those who get out split the pot, less a 1.5% fee; if nobody gets out, everyone is refunded in full.</li>
      <li>Stakes are held by a smart contract, not by us. If a round is never paid out, the contract lets each player take their own stake back after a waiting time, from the staked rooms screen.</li>
      <li>Every transaction costs a network fee, paid to the network, not to us.</li>
      <li>Before money first leaves the game we may ask for an identity check, one per person.</li>
    </ul></div>
    <div class="sec"><h2 class="ph2">Your wallet</h2>
      <p>Your wallet and its keys are yours (or your wallet provider's). We never hold them and cannot recover them or reverse a transaction.</p></div>
    <div class="sec"><h2 class="ph2">Contact</h2>
      <p>Questions or complaints: <a href="mailto:${SUPPORT}">${SUPPORT}</a>.</p></div>`),
};
