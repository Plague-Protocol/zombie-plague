// Signing in with a wallet the page already has (MiniPay, or any wallet that injects window.ethereum), and talking to
// the server's API with the token that gives. Loaded only when someone signs in or a signed-in player finishes a run.
import type { RunResult } from '../seams/progress';
import type { Husk } from '../../../core/types';

export interface Account { token: string; address: string; name: string | null }

const KEY = 'zp.account';
interface Eth { request(a: { method: string; params?: unknown[] }): Promise<unknown>; isMiniPay?: boolean }
const eth = () => (window as unknown as { ethereum?: Eth }).ethereum;

/** Who is signed in on this device, if anyone. */
export function account(): Account | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Account | null; } catch { return null; }
}
export function signOut(): void { try { localStorage.removeItem(KEY); } catch { /* nothing to clear */ } }
/** The server turned this token away (they last a week): forget the sign-in, so the page stops treating the player as signed in. */
export function expired(token: string | undefined, status: number): boolean {
  if (status !== 401 || !token || account()?.token !== token) return false;
  signOut();
  window.dispatchEvent(new Event('zp:expired'));
  return true;
}
export const EXPIRED = 'Your sign-in ran out. Sign in again.';

const hex = (s: string) => `0x${Array.from(new TextEncoder().encode(s)).map((b) => b.toString(16).padStart(2, '0')).join('')}`;

/** Inside MiniPay (it cannot sign messages: sign-in there is a small transaction). */
export const inMiniPay = (): boolean => eth()?.isMiniPay === true;

/**
 * Ask the wallet for an address, have it sign the server's nonce, and keep the token. `api` is the server's HTTP base.
 * MiniPay signs it too (its "Digital signature" sheet, free). A MiniPay that cannot sign (an older one: it refuses the
 * method, or never answers) proves the address with a small transaction instead (signInByTx); `step` hears how it goes.
 */
export async function signIn(api: string, step?: (what: string) => void): Promise<Account> {
  const e = eth();
  if (!e) throw new Error('No wallet found.');
  const [address] = (await e.request({ method: 'eth_requestAccounts' })) as string[];
  if (!address) throw new Error('The wallet gave no address.');
  const sign = async (message: string) => (await e.request({ method: 'personal_sign', params: [hex(message), address] })) as string;
  if (!e.isMiniPay) return proveAddress(api, address, sign);
  step?.('Confirm in MiniPay…');
  try {
    return await proveAddress(api, address, (m) => Promise.race([sign(m), new Promise<string>((_, no) => setTimeout(() => no(new Error(NO_ANSWER)), 90_000))]));
  } catch (err) {
    if (!cannotSign(err)) throw err; // cancelled, or the server said no: not a reason to ask for a payment instead
    return signInByTx(api, e, address, step);
  }
}
const NO_ANSWER = 'The wallet did not answer the signature request.';
/** The wallet cannot sign messages at all (as opposed to the player saying no). */
function cannotSign(e: unknown): boolean {
  const code = (e as { code?: number })?.code;
  const msg = e instanceof Error ? e.message : String(e);
  return code === 4200 || code === -32601 || code === -32004 || msg === NO_ANSWER || /not supported|unsupported|does not exist|not available|unknown method/i.test(msg);
}

/** A stored sign-in more than a day old is traded for a fresh one, so a player who keeps playing never signs in again. */
export async function renewSignIn(api: string): Promise<void> {
  const acc = account();
  if (!acc) return;
  try {
    const iat = (JSON.parse(atob(acc.token.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as { iat?: number }).iat ?? 0;
    if (Date.now() / 1000 - iat < 86_400) return;
    const r = await post<{ token: string }>(api, '/auth/refresh', {}, acc.token);
    if (account()?.token === acc.token) localStorage.setItem(KEY, JSON.stringify({ ...acc, token: r.token }));
  } catch { /* offline, or already out of date (then the next call signs out and says so) */ }
}

/** Thrown when the wallet cannot cover the network fee: the page offers MiniPay's Add cash. */
export const LOW_BALANCE = 'Not enough in your wallet for the network fee (under $0.01). Add cash, then sign in.';
export const ADD_CASH = 'https://link.minipay.xyz/add_cash?tokens=USDT,USDC,USDm';
/** MiniPay's stablecoins on Celo (address, decimals): any one covering a cent pays the fee. */
export const FEE_TOKENS: Record<number, Array<[string, number]>> = {
  42220: [['0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e', 6], ['0xcebA9300f2b948710d2653dD7B07f33A8B32118C', 6], ['0x765DE816845861e75A25fCA122bb6898B8B1282a', 18]],
};
const SIGNIN_HELLO = '0xb391e505'; // hello(bytes32), checked against the contract in server/test/stake.test.ts

/**
 * Sign-in by transaction: the server gives a one-time code and the SignIn contract's address; the wallet calls
 * hello(code) (a network fee of under a cent); the server finds the Hello event naming this address and code in the
 * receipt, and gives a token (30 days, since each one costs the player something). Nothing else is spent or approved.
 */
async function signInByTx(api: string, e: Eth, address: string, step?: (what: string) => void): Promise<Account> {
  const n = await post<{ nonce: string; contract?: string }>(api, '/auth/nonce', { address });
  if (!n.contract) throw new Error('Signing in from MiniPay is not open yet.');
  // before anything reaches the wallet: can it pay the fee at all? (balance checked, not guessed: unknown chains go ahead)
  const chain = Number(BigInt((await e.request({ method: 'eth_chainId' })) as string));
  const tokens = FEE_TOKENS[chain];
  if (tokens) {
    const word = (a: string) => a.replace(/^0x/, '').toLowerCase().padStart(64, '0');
    const bal = await Promise.all(tokens.map(async ([t, dec]) => {
      try { return { have: BigInt((await e.request({ method: 'eth_call', params: [{ to: t, data: `0x70a08231${word(address)}` }, 'latest'] })) as string), cent: 10n ** BigInt(dec) / 100n }; }
      catch { return null; }
    }));
    if (bal.every((b) => b !== null) && !bal.some((b) => b!.have >= b!.cent)) throw new Error(LOW_BALANCE);
  }
  step?.('Confirm in MiniPay…');
  const code = n.nonce.toLowerCase().padStart(64, '0');
  const tx = (await e.request({ method: 'eth_sendTransaction', params: [{ from: address, to: n.contract, data: `${SIGNIN_HELLO}${code}` }] })) as string;
  step?.('Signing you in…');
  for (let i = 0; i < 60; i++) {
    const v = await post<{ pending?: boolean; token?: string; account?: { address: string; name: string | null } }>(api, '/auth/tx', { address, tx });
    if (v.token && v.account) {
      const acc: Account = { token: v.token, address: v.account.address, name: v.account.name };
      try { localStorage.setItem(KEY, JSON.stringify(acc)); } catch { /* signed in for this page only */ }
      return acc;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error('The network is slow to confirm it. Try signing in again in a minute.');
}

/** Whether this build can offer Google / passkey sign-in (it needs a thirdweb client id). */
export const socialAvailable = (): boolean => !!(import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_THIRDWEB_CLIENT_ID;

/**
 * Sign in without a wallet app: a Google account or a passkey makes an embedded wallet (thirdweb), which signs the same
 * nonce. That wallet holds no stake money here: staking still needs MiniPay or another wallet. Loaded on tap.
 */
export async function signInSocial(api: string, how: 'google' | 'passkey'): Promise<Account> {
  const { connectSocial } = await import('./social');
  const w = await connectSocial(how);
  return proveAddress(api, w.address, w.sign);
}

/** Back from Google (the page was sent away to sign in and returned): finish the sign-in. null if this was not such a return. */
export async function finishSocial(api: string): Promise<Account | null> {
  const pending = (() => { try { return sessionStorage.getItem('zp.social'); } catch { return null; } })();
  if (!pending || !new URLSearchParams(location.search).has('authResult')) return null;
  try { sessionStorage.removeItem('zp.social'); } catch { /* nothing */ }
  const { resumeSocial } = await import('./social');
  const w = await resumeSocial();
  return proveAddress(api, w.address, w.sign);
}

/** The server's challenge: it hands over a nonce, the wallet signs the sign-in message holding it, the server checks and gives a token. */
async function proveAddress(api: string, address: string, sign: (message: string) => Promise<string>): Promise<Account> {
  const n = await post<{ nonce: string }>(api, '/auth/nonce', { address });
  const message = `Zombie Plague sign-in\nnonce: ${n.nonce}`;
  const signature = await sign(message);
  const v = await post<{ token: string; account: { address: string; name: string | null } }>(api, '/auth/verify', { address, signature });
  const acc: Account = { token: v.token, address: v.account.address, name: v.account.name };
  try { localStorage.setItem(KEY, JSON.stringify(acc)); } catch { /* signed in for this page only */ }
  return acc;
}

async function post<T>(api: string, path: string, body: unknown, token?: string): Promise<T> {
  // a weak connection never leaves it hanging (a game waiting to be sent would hold up the ones behind it)
  const r = await fetch(`${api}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(45_000) });
  if (!r.ok) throw new Error(expired(token, r.status) ? EXPIRED : r.status === 401 ? (path === '/auth/tx' ? 'That did not sign you in. Try again.' : 'Signature not accepted.') : r.status === 429 ? 'Slow down.' : `Server said ${r.status}.`);
  return (await r.json()) as T;
}

export const apiBase = (): string => {
  const q = new URLSearchParams(location.search).get('server');
  const ws = q ?? (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_SERVER_URL ?? `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.hostname}:8787`;
  return ws.replace(/^ws/, 'http');
};

/** What a verified night banked (its pay, the day's ration, loan fees taken) and the balance after. */
export interface Banked { earned: number; diamonds?: number; ration: number; fees: number; cash: number; capped: boolean }
/** A sponsor's prize a checked night won (a box it found). */
export interface Prize { sponsor: string; symbol: string; cents: number }
/** What the server said of a night it was sent: checked (or not, and why), its score and what it banked. */
export interface Uploaded { replayOk: boolean; reason?: string; id?: string; score?: number; parts?: Record<string, number>; bank?: Banked; prizes?: Prize[]; referral?: { welcome?: number; beat?: number } }
/**
 * Send a finished night to the server, which replays it before believing it. `later`: it could not be taken just now
 * (no connection, the server busy or down, the sign-in run out): keep it and send it again. Anything else is final,
 * a refusal included (sending it again would be refused again).
 */
export async function uploadRun(r: RunResult, race?: string): Promise<Uploaded | { later: true; reason?: string }> {
  const acc = account();
  if (!acc) return { later: true };
  await claimReferral(); // signed in from inside the game: a link that brought them is claimed before the game counts
  try {
    return await post<Uploaded>(apiBase(), '/runs', {
      result: { seed: r.seed, chapter: r.chapter, outcome: r.outcome, lossReason: r.lossReason, secondsLeft: r.secondsLeft, replay: r.replay }, ...(race ? { race } : {}),
    }, acc.token);
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    // turned away for what it is (a bad log, 400): final. Everything else (offline, 429, 5xx, expired) waits.
    if (/^Server said 4\d\d\.$/.test(m) && m !== 'Server said 408.') return { replayOk: false, reason: 'the server could not read this game' };
    return { later: true, ...(m === EXPIRED ? { reason: EXPIRED } : {}) };
  }
}

/** A run to race: whose, how it went, and (unless `meta`) its route. Null: no such ghost, or no server. */
export interface GhostRun { run: string; name: string; night: number; tonight: boolean; score: number; outcome: 'won' | 'lost'; reached: number; track?: import('../../../core/replay').GhostTrack }
export async function fetchGhost(id: string, meta = false): Promise<GhostRun | null> {
  try {
    const r = await fetch(`${apiBase()}/ghost/${encodeURIComponent(id)}${meta ? '?meta=1' : ''}`, { signal: AbortSignal.timeout(8000) });
    return r.ok ? (await r.json()) as GhostRun : null;
  } catch { return null; }
}

/** Where this account's last self is waiting in a chapter (the server's word, not the device's). Undefined: the server
 * could not be asked (offline, or it failed), so nothing is known: not the same as null, nothing waiting. */
export async function lastSelfFromServer(chapter: number): Promise<Husk | null | undefined> {
  const acc = account();
  if (!acc) return undefined;
  try {
    const r = await fetch(`${apiBase()}/last-self?chapter=${chapter}`, { headers: { authorization: `Bearer ${acc.token}` }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) { expired(acc.token, r.status); return undefined; }
    const j = (await r.json()) as { husk: { pos: { x: number; y: number }; weapon: Husk['weapon'] } | null };
    return j.husk;
  } catch { return undefined; }
}

/**
 * Ask the server for tonight's night (everyone plays the same city on a day). null: the server cannot be reached
 * (so nothing that needs it, sign-in included, can be asked of the player). `night` is null if it runs other content.
 */
/** A sponsor's pool with prize boxes in tonight's districts (the server's word: how many a chapter, and whose). */
export interface LiveSponsor { id: string; name: string; boxes: number; symbol: string }
export async function tonight(version: number): Promise<{ night: number | null; sponsor: LiveSponsor | null } | null> {
  try {
    const r = await fetch(`${apiBase()}/night/today`, { signal: AbortSignal.timeout(4000) });
    if (!r.ok) return null;
    const j = (await r.json()) as { night: number; content: number; sponsor?: LiveSponsor | null };
    return { night: j.content === version ? j.night >>> 0 : null, sponsor: j.sponsor ?? null };
  } catch { return null; }
}

// ---------------------------------------------------------------- referrals
/** The link that brought a player here (a challenge, /play?race=<game>, or an invite, /play?ref=<account>), kept until
 * they sign in and it is claimed: then whoever sent it is paid once they have played a few games (server/src/referrals.ts). */
const REF_KEY = 'zp.ref';
export interface PendingRef { ref: string; name?: string; welcome?: number; reward?: number; games?: number }
export function pendingRef(): PendingRef | null {
  try { return JSON.parse(localStorage.getItem(REF_KEY) ?? 'null') as PendingRef | null; } catch { return null; }
}
/** Keep the link in this page's address, if there is one (the first one wins); with who sent it, once the server says. */
export function rememberRef(): void {
  try {
    const q = new URLSearchParams(location.search), ref = q.get('ref') ?? q.get('race');
    if (!ref || !/^[0-9a-f-]{36}$/.test(ref) || pendingRef()) return;
    localStorage.setItem(REF_KEY, JSON.stringify({ ref }));
    void fetch(`${apiBase()}/referral/who?ref=${ref}`, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() as Promise<{ name: string; welcome: number; reward: number; games: number }> : null)).then((w) => {
      if (w && pendingRef()?.ref === ref) { localStorage.setItem(REF_KEY, JSON.stringify({ ref, name: w.name, welcome: w.welcome, reward: w.reward, games: w.games })); window.dispatchEvent(new Event('zp:ref')); }
    }, () => { /* the banner waits for the name */ });
  } catch { /* no storage: no referral */ }
}
/** Signed in with a link waiting: claim it (once: kept only while the server cannot be reached). Who sent it, if it took. */
export async function claimReferral(): Promise<{ by: string; welcome: number; reward: number; games: number } | null> {
  const p = pendingRef(), acc = account();
  if (!p || !acc) return null;
  try {
    const r = await fetch(`${apiBase()}/referral/claim`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${acc.token}` }, body: JSON.stringify({ ref: p.ref }), signal: AbortSignal.timeout(8000) });
    if (r.status >= 500) return null;
    localStorage.removeItem(REF_KEY);
    return r.ok ? (await r.json()) as { by: string; welcome: number; reward: number; games: number } : null;
  } catch { return null; }
}
/** The invite link for this account, and the profile card's numbers. */
export interface Referrals { code: string; reward: number; welcome: number; beat: number; games: number; perMonth: number; joined: number; qualified: number; earned: number; monthLeft: number; friends: Array<{ name: string; games: number; paid: boolean; rewarded: boolean; beat: boolean }> }
export async function referrals(): Promise<Referrals | null> {
  const acc = account();
  if (!acc) return null;
  try {
    const r = await fetch(`${apiBase()}/referrals`, { headers: { authorization: `Bearer ${acc.token}` }, signal: AbortSignal.timeout(8000) });
    return r.ok ? (await r.json()) as Referrals : null;
  } catch { return null; }
}
/** Send a link: the phone's share sheet, or WhatsApp where there is none. */
export async function shareLink(text: string, url: string): Promise<void> {
  try { if (navigator.share) { await navigator.share({ title: 'Zombie Plague', text, url }); return; } } catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return; }
  window.open(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`, '_blank', 'noopener');
}
