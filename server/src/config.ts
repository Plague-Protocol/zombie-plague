import { z } from 'zod';

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().optional().transform((v) => v || undefined),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  CONTENT_DIR: z.string().default('../web/public/content'),
  CELO_RPC: z.string().optional().transform((v) => v || undefined),
  CHAIN_ID: z.coerce.number().int().default(42220),
  // Staked rooms. Off unless STAKED=true; needs the rooms proxy, an RPC and the backend (settle) key.
  STAKED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  ROOMS_ADDRESS: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional().or(z.literal('').transform(() => undefined)),
  /** One PlagueRooms contract per stake token: "USDm=0x...,USDT=0x...". ROOMS_ADDRESS alone means a USDm one. */
  STAKE_STACKS: z.string().regex(/^([A-Za-z0-9]{1,8}=0x[0-9a-fA-F]{40})(,[A-Za-z0-9]{1,8}=0x[0-9a-fA-F]{40})*$/).optional().or(z.literal('').transform(() => undefined)),
  /** Where each stake contract's history starts, for the admin page's money view: "USDm=41596650,USDT=..." (deploy blocks).
   * Without it the first read walks back from the chain head to room #1. */
  STAKE_FROM_BLOCK: z.string().regex(/^[A-Za-z0-9]{1,8}=\d{1,12}(,[A-Za-z0-9]{1,8}=\d{1,12})*$/).optional().or(z.literal('').transform(() => undefined)),
  BACKEND_KEY: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional().or(z.literal('').transform(() => undefined)),
  /** Wallets let into the admin page (comma-separated). Holders of a stake contract's admin role are let in as well. */
  ADMIN_ADDRESSES: z.string().default(''),
  STAKED_MIN_ACCOUNT_HOURS: z.coerce.number().min(0).default(24),
  STAKED_MIN_OK_RUNS: z.coerce.number().int().min(0).default(3),
  /** The SignIn contract: sign-in by transaction, for wallets that cannot sign a message (MiniPay). Needs CELO_RPC. */
  SIGNIN_ADDRESS: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional().or(z.literal('').transform(() => undefined)),
  // Armoury top-ups in a stablecoin: off unless TOPUP_TOKEN is set (it needs TOPUP_TREASURY and CELO_RPC too).
  TOPUP_TOKEN: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional().or(z.literal('').transform(() => undefined)),
  TOPUP_TREASURY: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional().or(z.literal('').transform(() => undefined)),
  TOPUP_DECIMALS: z.coerce.number().int().min(0).max(36).default(18),
  /** ZP per whole token (1 USDm = 1,000 ZP). */
  TOPUP_RATE: z.coerce.number().int().min(1).default(1000),
  TOPUP_SYMBOL: z.string().default('USDm'),
  /** More stablecoins the armoury takes, at the same rate and to the same treasury: "SYMBOL:address:decimals,..." (e.g. USDT, which MiniPay asks for). */
  TOPUP_EXTRA: z.string().default('').transform((v, ctx) => v.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
    const [symbol, token, dec] = x.split(':');
    if (!symbol || !/^[A-Za-z0-9]{1,8}$/.test(symbol) || !token || !/^0x[0-9a-fA-F]{40}$/.test(token) || !/^\d{1,2}$/.test(dec ?? '')) ctx.addIssue({ code: 'custom', message: `TOPUP_EXTRA: "${x}" is not SYMBOL:address:decimals` });
    return { symbol: symbol ?? '', token: token ?? '', decimals: Number(dec) };
  })),
  // Identity checks with Didit (kyc.ts): off unless the API key, the webhook secret and the workflow are all set.
  DIDIT_API_KEY: z.string().optional().transform((v) => v || undefined),
  DIDIT_WEBHOOK_SECRET: z.string().optional().transform((v) => v || undefined),
  /** The KYC workflow set up in Didit's console (ID document, liveness, face match, duplicate face search). */
  DIDIT_WORKFLOW_ID: z.string().uuid().optional().or(z.literal('').transform(() => undefined)),
  DIDIT_BASE_URL: z.string().url().default('https://verification.didit.me'),
  /** Where Didit sends the player back to when they are done (optional). */
  DIDIT_CALLBACK: z.string().url().optional().or(z.literal('').transform(() => undefined)),
}).refine((c) => !c.STAKED || ((c.ROOMS_ADDRESS || c.STAKE_STACKS) && c.BACKEND_KEY && c.CELO_RPC), { message: 'STAKED=true needs STAKE_STACKS (or ROOMS_ADDRESS), BACKEND_KEY and CELO_RPC' })
  .refine((c) => !c.TOPUP_TOKEN || (c.TOPUP_TREASURY && c.CELO_RPC), { message: 'TOPUP_TOKEN needs TOPUP_TREASURY and CELO_RPC' })
  .refine((c) => !c.SIGNIN_ADDRESS || c.CELO_RPC, { message: 'SIGNIN_ADDRESS needs CELO_RPC' })
  .refine((c) => [c.DIDIT_API_KEY, c.DIDIT_WEBHOOK_SECRET, c.DIDIT_WORKFLOW_ID].filter(Boolean).length % 3 === 0, { message: 'Didit needs all three: DIDIT_API_KEY, DIDIT_WEBHOOK_SECRET and DIDIT_WORKFLOW_ID' });

export type Config = z.infer<typeof schema> & { origins: string[]; stacks: Array<{ symbol: string; rooms: string }>; admins: string[]; fromBlock: Record<string, number> };

/** Read and check the environment; the server refuses to start on a bad one rather than guessing. */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const c = schema.parse(env);
  const stacks = c.STAKE_STACKS ? c.STAKE_STACKS.split(',').map((x) => { const [symbol, rooms] = x.split('='); return { symbol: symbol!, rooms: rooms! }; })
    : c.ROOMS_ADDRESS ? [{ symbol: 'USDm', rooms: c.ROOMS_ADDRESS }] : [];
  const admins = c.ADMIN_ADDRESSES.split(',').map((a) => a.trim().toLowerCase()).filter((a) => /^0x[0-9a-f]{40}$/.test(a));
  const fromBlock = Object.fromEntries((c.STAKE_FROM_BLOCK ?? '').split(',').filter(Boolean).map((x) => { const [s, b] = x.split('='); return [s!, Number(b)]; }));
  return { ...c, stacks, admins, fromBlock, origins: c.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean) };
}
