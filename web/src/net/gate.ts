// The guest's allowance runs out: the game waits behind this until the player signs in. Loaded only then.
import { plain } from './errors';
import { ADD_CASH, apiBase, inMiniPay, LOW_BALANCE, signIn, signInSocial, socialAvailable } from './account';

const CSS = `
#gate { position: fixed; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center; flex-direction: column; gap: 12px;
  background: rgba(4,6,10,.95); font-family: 'VT323', monospace; color: #d4c9b2; text-align: center; padding: 24px; }
#gate h2 { margin: 0; font-family: 'Eater', system-ui, sans-serif; font-weight: 400; font-size: clamp(30px, 7vw, 54px); letter-spacing: .05em; text-shadow: 0 0 24px rgba(230,51,41,.45); }
#gate p { margin: 0; max-width: 34em; font-size: 20px; line-height: 1.3; color: #a9b79a; }
#gate button { font: inherit; font-size: 22px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; padding: 8px 26px; border: 2px solid #6b8e23;
  border-radius: 6px; background: #6b8e23; color: #060b06; cursor: pointer; min-width: 14em; }
#gate button.ghost { background: transparent; color: #a8c46a; }
#gate button:disabled { opacity: .4; cursor: default; }
#gate .err { color: #e0483a; min-height: 1.2em; }
#gate small { color: #6f7d68; font-size: 16px; }
`;

/** Cover the game until a sign-in succeeds, then call `done`. From the home page it is asked for, with its own words and a way back (`cancel`). */
export function showGate(done: () => void, opts: { title?: string; text?: string; cancel?: boolean } = {}): void {
  if (document.getElementById('gate')) return;
  if (!document.getElementById('gate-css')) { const st = document.createElement('style'); st.id = 'gate-css'; st.textContent = CSS; document.head.appendChild(st); }
  const root = document.createElement('div');
  root.id = 'gate';
  const h = document.createElement('h2'); h.textContent = opts.title ?? 'It is in your blood now';
  const p = document.createElement('p');
  p.textContent = opts.text ?? 'That was your free taste. Sign in to keep playing: your nights count on the leaderboard, your last self waits for you where you fell, and multiplayer opens.';
  const err = document.createElement('div'); err.className = 'err';
  root.append(h, p);
  const go = (label: string, how: (step: (what: string) => void) => Promise<unknown>, ghost = false) => {
    const b = document.createElement('button');
    b.textContent = label;
    if (ghost) b.className = 'ghost';
    b.onclick = async () => {
      for (const x of root.querySelectorAll('button')) (x as HTMLButtonElement).disabled = true;
      err.textContent = '';
      cash.hidden = true;
      try { await how((what) => { b.textContent = what; }); root.remove(); done(); }
      catch (e) {
        const low = e instanceof Error && e.message === LOW_BALANCE;
        err.textContent = low ? LOW_BALANCE : plain(e, 'Sign-in did not work. Try again.');
        cash.hidden = !low; // MiniPay's own Add cash, rather than a dead end
        b.textContent = label;
        for (const x of root.querySelectorAll('button')) (x as HTMLButtonElement).disabled = false;
      }
    };
    root.append(b);
  };
  const cash = document.createElement('a');
  cash.href = ADD_CASH; cash.textContent = 'Add cash'; cash.hidden = true;
  cash.style.cssText = 'color:#a8c46a;font-size:22px;letter-spacing:.12em;text-transform:uppercase';
  const wallet = !!(window as unknown as { ethereum?: unknown }).ethereum;
  const minipay = inMiniPay();
  // MiniPay: one way in, no "connect" step (the wallet is already there), and no Google or passkey wallet beside it
  if (minipay) go('Sign in', (step) => signIn(apiBase(), step));
  else if (wallet) go('Sign in with wallet', (step) => signIn(apiBase(), step));
  if (socialAvailable() && !minipay) {
    // fetch the Google/passkey code now, while the box is open: loaded on the tap, the pop-up opens too long after it and the browser blocks it
    void import('./social').catch(() => {});
    go('Sign in with Google', () => signInSocial(apiBase(), 'google'), wallet);
    go('Sign in with a passkey', () => signInSocial(apiBase(), 'passkey'), true);
  }
  if (!wallet && !socialAvailable()) { const n = document.createElement('p'); n.textContent = 'Open the game in MiniPay or a wallet browser to sign in.'; root.append(n); }
  const s = document.createElement('small');
  s.textContent = minipay
    ? 'Signing in sends one small transaction to prove the wallet is yours: a network fee of under $0.01, in your stablecoin. It lasts 30 days. Nothing else is spent.'
    : 'Free. No payment is asked for to sign in.';
  root.append(err, cash, s);
  if (opts.cancel) {
    const back = document.createElement('button'); back.className = 'ghost'; back.textContent = 'Not now';
    back.onclick = () => root.remove();
    root.append(back);
  }
  document.body.appendChild(root);
}
