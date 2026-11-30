// Google / passkey sign-in through thirdweb's embedded wallet. A separate chunk: only ever fetched when a player taps
// "Sign in with Google", so it costs the first load nothing.
import { createThirdwebClient } from 'thirdweb';
import { inAppWallet } from 'thirdweb/wallets';

export interface Social { address: string; sign(message: string): Promise<string> }

/** Set while the page is away at Google, so the page it comes back to knows to finish signing in. */
export const PENDING = 'zp.social';

function parts() {
  const clientId = (import.meta as unknown as { env: Record<string, string | undefined> }).env.VITE_THIRDWEB_CLIENT_ID;
  if (!clientId) throw new Error('Sign-in is not set up in this build.');
  // Google takes the whole page and sends it back (a pop-up is blocked by many phone browsers), the passkey needs neither
  return { client: createThirdwebClient({ clientId }), wallet: inAppWallet({ auth: { options: ['google', 'passkey'], mode: 'redirect', redirectUrl: `${location.origin}${location.pathname}` } }) };
}
const social = (account: { address: string; signMessage(a: { message: string }): Promise<string> }): Social => ({ address: account.address, sign: (message) => account.signMessage({ message }) });

export async function connectSocial(how: 'google' | 'passkey'): Promise<Social> {
  const { client, wallet } = parts();
  if (how === 'google') {
    try { sessionStorage.setItem(PENDING, 'google'); } catch { /* the page cannot finish on its return */ }
    try { await wallet.connect({ client, strategy: 'google' }); } catch (e) { try { sessionStorage.removeItem(PENDING); } catch { /* nothing */ } throw e; }
    await new Promise<never>(() => {}); // the page is on its way to Google; it never gets here
  }
  const account = await wallet.connect({ client, strategy: 'passkey', type: (localStorage.getItem('zp.passkey') ? 'sign-in' : 'sign-up') });
  try { localStorage.setItem('zp.passkey', '1'); } catch { /* sign-up again next time is harmless: it signs in */ }
  return social(account);
}

/** Back from Google: the wallet it made for this person. */
export async function resumeSocial(): Promise<Social> {
  const { client, wallet } = parts();
  const account = await wallet.autoConnect({ client });
  return social(account);
}
