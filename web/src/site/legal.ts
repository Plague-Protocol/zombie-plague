// About, Privacy and Terms: the pages MiniPay (and anyone else) expects a game that touches money to have. Plain
// words, and only what the game really does: when the game changes what it keeps or how money moves, change these too.
import type { Page } from './pages';

/** Who runs the game, as these pages and the footer name it. */
export const OPERATOR = 'the Zombie Plague team';
export const SUPPORT = 'support@zplague.xyz';
const UPDATED = '11 December 2026';

const page = (kicker: string, title: string, body: string) => `
  <div class="wrap page legal">
    <div class="kicker">${kicker}</div><h1 class="ph1">${title}</h1>
    <p class="muted" style="font-size:14px">Last updated ${UPDATED}.</p>
    ${body}
  </div>`;

export const about: Page = {
  title: 'About',
  html: () => page('About', 'Zombie Plague', `
    <div class="card"><p>Zombie Plague is a survival horror game that runs in the browser. You were bitten in Port Halden, and the clock is your infection: do the district's jobs and reach the last helicopter before you turn. Every day the city is the same for everyone, so the leaderboards are fair.</p></div>
    <div class="sec"><h2 class="ph2">Who runs it</h2>
      <p>Zombie Plague is made and run by ${OPERATOR}. It is <b>not</b> made by, run by or affiliated with Opera, MiniPay, Celo or any wallet it works in. Those are the places it can be played from; questions about the game come to us.</p></div>
    <div class="sec"><h2 class="ph2">Free to play</h2>
      <p>The game is free. Scrap (found during a night) and ZP (banked between nights, spent in the Armoury) are game currencies: they are not money and cannot be withdrawn. Two things are optional and use real money: buying ZP with a stablecoin in the Armoury (a deposit, which cannot be withdrawn), and staked rooms, where players stake the same amount of a stablecoin and those who get out split the pot.</p></div>
    <div class="sec"><h2 class="ph2">How to use it</h2>
      <p>Open the game and press Play. In MiniPay you are signed in with one free signature the first time; elsewhere, sign in with Google, a passkey or a wallet. The <a href="/how-to-play">How to play</a> page has the controls and the rules.</p></div>
    <div class="sec"><h2 class="ph2">Contact</h2>
      <p>Write to <a href="mailto:${SUPPORT}">${SUPPORT}</a>. See also the <a href="/privacy">Privacy</a> and <a href="/terms">Terms</a> pages.</p></div>`),
};

export const privacy: Page = {
  title: 'Privacy',
  html: () => page('Privacy', 'What we keep, and why', `
    <div class="card"><p>We keep as little as the game needs. We do not sell data, show ads, or use tracking or analytics scripts.</p></div>
    <div class="sec"><h2 class="ph2">What we keep</h2><ul class="steps">
      <li><b>Your wallet address</b>, which is your account. Other players never see it: they see your name, or a name made from your wallet.</li>
      <li><b>The name you choose</b>, if you choose one.</li>
      <li><b>Your runs</b>: the inputs of each night (so the server can replay it and check the score), the score, and the path you took (so others can race your ghost).</li>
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
      <p>You can play as a guest without an account. To have your account, name and runs deleted, write to <a href="mailto:${SUPPORT}">${SUPPORT}</a> with the name you play under. Blockchain transactions cannot be deleted by anyone.</p></div>`),
};

export const terms: Page = {
  title: 'Terms',
  html: () => page('Terms', 'Terms of use', `
    <div class="card"><p>By playing Zombie Plague you agree to these terms. The game is run by ${OPERATOR} and is not affiliated with Opera, MiniPay or Celo.</p></div>
    <div class="sec"><h2 class="ph2">The game</h2><ul class="steps">
      <li>The game is offered as it is. We work to keep it running and fair, but it may change, pause or have faults.</li>
      <li>Play fairly. Scores are checked by replaying them; runs that do not replay, and accounts that cheat, may be removed from the boards and lose their balances.</li>
      <li>Names must not impersonate others or be offensive; we may change them.</li>
    </ul></div>
    <div class="sec"><h2 class="ph2">Scrap and ZP</h2>
      <p>Scrap and ZP are game currencies with no cash value. They cannot be withdrawn, sold or exchanged for money, including ZP bought with a deposit. Deposits are final once the game has counted them.</p></div>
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
