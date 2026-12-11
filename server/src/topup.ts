// Buying armoury cash with a stablecoin (USDm, and USDT or USDC when TOPUP_EXTRA lists them). There is no contract: the player sends the token to the treasury with a plain
// transfer from the wallet they signed in with, and hands the server the transaction. The server reads the receipt
// from the chain itself and credits cash only for a mined, successful Transfer of a configured token, from that
// account's address, to the treasury. The ledger's (account, 'topup', tx) key makes a transaction count once.
import { createPublicClient, erc20Abi, http, parseEventLogs, type Hex, type Log } from 'viem';

export interface TopupToken { symbol: string; token: string; decimals: number }
/** `token`, `decimals` and `symbol` are the main token; `others` are more stablecoins taken at the same rate (USDT, USDC). */
export interface TopupConfig { token: string; treasury: string; decimals: number; rate: number; symbol: string; chainId: number; others?: TopupToken[] }
/** Every token a top-up may be paid in, the main one first. */
export const topupTokens = (c: TopupConfig): TopupToken[] => [{ symbol: c.symbol, token: c.token, decimals: c.decimals }, ...(c.others ?? [])];
/** The fewest token units a top-up may be (a tenth of a token). */
export const minUnits = (c: { decimals: number }): bigint => 10n ** BigInt(c.decimals) / 10n;
/** Cash for an amount of a token: `rate` per whole token, rounded down. */
export const cashFor = (c: { rate: number }, units: bigint, decimals = (c as TopupConfig).decimals): number => Number((units * BigInt(c.rate)) / 10n ** BigInt(decimals));

/** Reads a transaction's receipt (null if it is not mined, or not there). */
export type ReceiptReader = (tx: Hex) => Promise<{ status: 'success' | 'reverted'; logs: Log[] } | null>;
export function rpcReceipts(rpc: string): ReceiptReader {
  const client = createPublicClient({ transport: http(rpc, { retryCount: 2 }) });
  return async (tx) => { try { return await client.getTransactionReceipt({ hash: tx }); } catch { return null; } };
}

/** What a transaction paid the treasury from `address` (in any token the armoury takes), or why it does not count. `units` is of the token paid. */
export async function verifyTopup(read: ReceiptReader, c: TopupConfig, address: string, tx: Hex): Promise<{ units: bigint; cash: number; symbol: string } | { error: string }> {
  const rc = await read(tx);
  if (!rc) return { error: 'That transaction is not on the chain yet. Try again in a moment.' };
  if (rc.status !== 'success') return { error: 'That transaction failed on the chain.' };
  const me = address.toLowerCase(), treasury = c.treasury.toLowerCase();
  const tokens = topupTokens(c);
  const paid = new Map<TopupToken, bigint>();
  for (const l of parseEventLogs({ abi: erc20Abi, eventName: 'Transfer', logs: rc.logs, strict: false })) {
    const t = tokens.find((x) => x.token.toLowerCase() === l.address.toLowerCase());
    if (!t || !l.args.from || !l.args.to || l.args.value === undefined) continue;
    if (l.args.from.toLowerCase() === me && l.args.to.toLowerCase() === treasury) paid.set(t, (paid.get(t) ?? 0n) + l.args.value);
  }
  const names = tokens.map((t) => t.symbol).join(' or ');
  if (!paid.size) return { error: `That transaction did not send ${names} from your wallet to the armoury.` };
  const [t, units] = [...paid].sort((a, b) => cashFor(c, b[1], b[0].decimals) - cashFor(c, a[1], a[0].decimals))[0]!; // one token per payment: the larger
  if (units < minUnits(t)) return { error: `The least a deposit can be is 0.1 ${t.symbol}.` };
  return { units, cash: cashFor(c, units, t.decimals), symbol: t.symbol };
}
