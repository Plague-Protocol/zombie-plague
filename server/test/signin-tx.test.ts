// Sign-in by transaction, for MiniPay (it cannot sign messages): the wallet calls SignIn.hello(code) and the server
// reads the receipt. Receipts here are made up, as the chain would return them; the contract's event layout is checked
// against the real ABI so a made-up receipt cannot drift from what the contract emits.
import { describe, expect, it } from 'vitest';
import { encodeEventTopics, parseAbi, type Hex } from 'viem';
import { codeOf, HELLO_TOPIC, type TxReceiptReader } from '../src/auth.ts';
import { makeServer, wallet } from './helpers.ts';

const CONTRACT = '0x00000000000000000000000000000000005196e1';
const abi = parseAbi(['event Hello(address indexed who, bytes32 indexed code)']);
const hello = (who: string, code: Hex, at = CONTRACT) => ({ address: at, topics: encodeEventTopics({ abi, eventName: 'Hello', args: { who: who as Hex, code } }) as string[] });
const TX = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;

/** A chain with these receipts by hash (missing: not mined yet). */
function chain(receipts: Record<string, Awaited<ReturnType<TxReceiptReader>>>): TxReceiptReader {
  return async (tx) => receipts[tx] ?? null;
}

async function setup(receipts: Record<string, Awaited<ReturnType<TxReceiptReader>>>) {
  const s = await makeServer({ signIn: { contract: CONTRACT, read: chain(receipts) } });
  return s;
}
const nonceFor = async (s: Awaited<ReturnType<typeof makeServer>>, address: string) =>
  (await s.app.inject({ method: 'POST', url: '/auth/nonce', payload: { address } })).json() as { nonce: string; contract?: string };
const tx = (s: Awaited<ReturnType<typeof makeServer>>, address: string, hash: Hex) => s.app.inject({ method: 'POST', url: '/auth/tx', payload: { address, tx: hash } });

describe('sign-in by transaction', () => {
  it('uses the contract\'s real event', () => {
    expect(HELLO_TOPIC).toBe(encodeEventTopics({ abi, eventName: 'Hello' })[0]);
  });

  it('the nonce says where to send it; the Hello event with this address and code signs in, once', async () => {
    const w = wallet();
    const receipts: Record<string, Awaited<ReturnType<TxReceiptReader>>> = {};
    const s = await setup(receipts);
    const n = await nonceFor(s, w.account.address);
    expect(n.contract).toBe(CONTRACT);
    const r0 = await tx(s, w.account.address, TX(1));
    expect(r0.statusCode).toBe(202); // not mined yet: ask again
    receipts[TX(1)] = { status: 'success', logs: [hello(w.account.address, codeOf(n.nonce))] };
    const r = await tx(s, w.account.address, TX(1));
    expect(r.statusCode).toBe(200);
    const body = r.json() as { token: string; account: { address: string } };
    expect(body.account.address).toBe(w.account.address.toLowerCase());
    const me = await s.app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${body.token}` } });
    expect(me.statusCode).toBe(200);
    expect((await tx(s, w.account.address, TX(1))).statusCode).toBe(401); // the nonce is spent: the same transaction does not work twice
  });

  it('refuses someone else\'s transaction, an old code, another contract, and a failed transaction', async () => {
    const me = wallet(), them = wallet();
    const receipts: Record<string, Awaited<ReturnType<TxReceiptReader>>> = {};
    const s = await setup(receipts);
    // their transaction, with my code: the event names them, not me
    let n = await nonceFor(s, me.account.address);
    receipts[TX(2)] = { status: 'success', logs: [hello(them.account.address, codeOf(n.nonce))] };
    expect((await tx(s, me.account.address, TX(2))).statusCode).toBe(401);
    // my transaction with a code from an earlier nonce
    const old = n.nonce;
    n = await nonceFor(s, me.account.address);
    receipts[TX(3)] = { status: 'success', logs: [hello(me.account.address, codeOf(old))] };
    expect((await tx(s, me.account.address, TX(3))).statusCode).toBe(401);
    // the right event from a look-alike contract
    n = await nonceFor(s, me.account.address);
    receipts[TX(4)] = { status: 'success', logs: [hello(me.account.address, codeOf(n.nonce), '0x000000000000000000000000000000000000dead')] };
    expect((await tx(s, me.account.address, TX(4))).statusCode).toBe(401);
    // the right event in a reverted transaction
    n = await nonceFor(s, me.account.address);
    receipts[TX(5)] = { status: 'reverted', logs: [hello(me.account.address, codeOf(n.nonce))] };
    expect((await tx(s, me.account.address, TX(5))).statusCode).toBe(401);
    // no nonce asked for at all
    expect((await tx(s, them.account.address, TX(5))).statusCode).toBe(401);
  });

  it('is off without a SignIn contract, and checks what it is sent', async () => {
    const s = await makeServer();
    const w = wallet();
    expect((await nonceFor(s, w.account.address)).contract).toBeUndefined();
    expect((await tx(s, w.account.address, TX(1))).statusCode).toBe(404);
    const on = await setup({});
    expect((await on.app.inject({ method: 'POST', url: '/auth/tx', payload: { address: w.account.address, tx: '0x12' } })).statusCode).toBe(400);
  });
});
