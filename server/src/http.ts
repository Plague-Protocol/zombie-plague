import { afterGame, registerReferrals } from './referrals.ts';
import { displayName } from '../../core/names.ts';
import { cities, SLOT_MAX } from '../../core/content.ts';
import { liveSponsor } from './sponsors.ts';
import cors from '@fastify/cors';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Auth } from './auth.ts';
import { nightOf, type ContentRegistry } from './content.ts';
import { BOARD_KINDS, buildBoard, type BoardKind } from './boards.ts';
import { Limiter } from './limiter.ts';
import { Presence } from './presence.ts';
import { MAX_CHAPTERS, submit, type Claim } from './runs.ts';
import { RULES } from './rules.ts';
import { registerArmoury } from './armoury.ts';
import { publicView, registerKyc, type Didit, type DiditConfig } from './kyc.ts';
import type { Store } from './store.ts';

export interface Deps {
  /** Set when staked rooms are on: /health then says whether the backend key can still pay for gas. */
  chain?: import('./chain.ts').Chain | null;
  /** The stake tokens with a contract (USDm, USDT): the page offers only these. */
  stacks?: string[];
  store: Store;
  auth: Auth;
  content: ContentRegistry;
  origins: string[];
  now?: () => Date;
  /** Who is about (shared with the rooms' sockets); one of its own if not given. */
  presence?: Presence;
  /** Set when armoury top-ups in a stablecoin are on: the token and treasury, and how receipts are read. */
  topup?: { config: import('./topup.ts').TopupConfig; read: import('./topup.ts').ReceiptReader };
  /** Set when sign-in by transaction is on (for MiniPay): the SignIn contract, and how receipts are read. */
  signIn?: { contract: string; read: import('./auth.ts').TxReceiptReader } | null;
  /** Set when identity checks are on: Didit's API and the webhook secret. */
  kyc?: { didit: Didit; config: Pick<DiditConfig, 'webhookSecret'> };
}

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const claim = z.object({
  seed: z.number().int(),
  chapter: z.number().int().min(0).max(MAX_CHAPTERS - 1),
  outcome: z.enum(['won', 'lost']),
  lossReason: z.enum(['time', 'caught', 'infected', 'carrier']).nullable(),
  secondsLeft: z.number().finite(),
  replay: z.any(), // checked by the replay itself: its shape is the game's, not ours
});

/** The API: sign-in, who you are, your last selves, runs, the leaderboard. */
export async function buildApp(d: Deps): Promise<FastifyInstance> {
  const app = Fastify({ bodyLimit: 2 * 1024 * 1024, logger: false });
  await app.register(cors, { origin: d.origins, methods: ['GET', 'POST'] });
  const now = d.now ?? (() => new Date());
  const authLimit = new Limiter(10, 20), runLimit = new Limiter(6, 12);
  const txAuthLimit = new Limiter(30, 60); // polled while the transaction is mined: its own limit, not the nonce's
  let queue: Promise<unknown> = Promise.resolve(); // replays run one at a time: each is a few hundred ms of CPU
  const serial = <T>(f: () => Promise<T>): Promise<T> => { const r = queue.then(f, f); queue = r.catch(() => undefined); return r; };

  const presence = d.presence ?? new Presence(d.store);
  const pingLimit = new Limiter(4, 4);
  // who is asking (and, signed in, that they are about)
  const who = async (req: FastifyRequest): Promise<string | null> => {
    const id = await d.auth.accountOf(req.headers.authorization?.replace(/^Bearer /, ''));
    if (id) presence.touch(id);
    return id;
  };

  // a heartbeat, once a minute while a page of the game is open: signed in, by the account; a guest, by a random id
  // their browser keeps (it only ever counts toward the number online)
  app.post('/ping', async (req, reply) => {
    if (!pingLimit.take(req.ip)) return reply.code(429).send({ error: 'slow down' });
    const id = await who(req);
    if (!id) {
      const g = z.object({ g: z.string().regex(/^[a-z0-9]{8,32}$/) }).safeParse(req.body);
      if (g.success) presence.guest(g.data.g);
    }
    return { ok: true };
  });
  const ip = (req: FastifyRequest) => req.ip;

  app.get('/health', async (_req, reply) => {
    if (!d.chain) return { ok: true, staked: false, rules: RULES };
    // the backend key holds only gas: under 0.5 CELO it cannot be trusted to settle, so say so loudly
    try {
      const wei = await d.chain.gas();
      const low = wei < 5n * 10n ** 17n;
      if (low) reply.code(503);
      return { ok: !low, staked: true, stacks: d.stacks ?? [], gasCelo: Number(wei / 10n ** 14n) / 1e4, low, rules: RULES };
    } catch { reply.code(503); return { ok: false, staked: true, error: 'chain' }; }
  });

  // the promotions running now (bounties, prizes, deals, news), for the banner across the site
  app.get('/promos', async () => {
    const live = await d.store.promos({ liveAt: now(), limit: 5 });
    return live.map((p) => ({ id: p.id, kind: p.kind, title: p.title, body: p.body, cta: p.cta, endsAt: p.endsAt.toISOString(), topupBonus: p.topupBonus, discount: p.discount, scope: p.scope }));
  });

  app.get('/night/today', async () => ({ night: nightOf(now()), content: d.content.latest, sponsor: await liveSponsor(d.store, now()) }));

  // Sponsors' pools, for anyone: who is giving what, how much has been won and how much is left (live ones and the last few).
  app.get('/sponsors', async () => {
    const t = now().getTime();
    const pools = (await d.store.sponsorPools({ limit: 30 })).filter((p) => p.startsAt.getTime() <= t && (p.endsAt.getTime() > t - 7 * 864e5));
    return pools.map((p) => ({ id: p.id, sponsor: p.sponsor, title: p.title, url: p.url, symbol: p.symbol, mode: p.mode, board: p.mode === 'ladder' ? p.board : null, shares: p.mode === 'ladder' ? p.shares : null,
      totalCents: p.totalCents, paidCents: p.paidCents, winners: p.winners, endsAt: p.endsAt.toISOString(), live: !p.ended && p.endsAt.getTime() > t }));
  });

  app.post('/auth/nonce', async (req, reply) => {
    const body = z.object({ address }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'bad address' });
    if (!authLimit.take(ip(req))) return reply.code(429).send({ error: 'slow down' });
    // with sign-in by transaction on (for MiniPay, which cannot sign messages), where to send it
    return { nonce: d.auth.nonce(body.data.address), ...(d.signIn ? { contract: d.signIn.contract } : {}) };
  });

  // the game renews its sign-in each time it opens (a token still in date for a new one), so signing in happens once
  app.post('/auth/refresh', async (req, reply) => {
    if (!authLimit.take(ip(req))) return reply.code(429).send({ error: 'slow down' });
    const token = await d.auth.refresh(req.headers.authorization?.replace(/^Bearer /, ''));
    if (!token) return reply.code(401).send({ error: 'signed out' });
    return { token };
  });

  // sign-in by transaction: the wallet called SignIn.hello(code); 202 while it is not mined yet (ask again)
  app.post('/auth/tx', async (req, reply) => {
    if (!d.signIn) return reply.code(404).send({ error: 'sign-in by transaction is off' });
    const body = z.object({ address, tx: z.string().regex(/^0x[0-9a-fA-F]{64}$/) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'bad request' });
    if (!txAuthLimit.take(ip(req))) return reply.code(429).send({ error: 'slow down' });
    const token = await d.auth.verifyTx(body.data.address, body.data.tx as `0x${string}`, d.signIn.read, d.signIn.contract, async (a) => (await d.store.upsertAccount(a)).id);
    if (token === 'pending') return reply.code(202).send({ pending: true });
    if (!token) return reply.code(401).send({ error: 'that transaction does not sign you in' });
    const acc = await d.store.upsertAccount(body.data.address);
    return { token, account: { id: acc.id, address: acc.address, name: acc.name } };
  });

  app.post('/auth/verify', async (req, reply) => {
    const body = z.object({ address, signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(8192) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'bad request' });
    if (!authLimit.take(ip(req))) return reply.code(429).send({ error: 'slow down' });
    const token = await d.auth.verify(body.data.address, body.data.signature, async (a) => (await d.store.upsertAccount(a)).id);
    if (!token) return reply.code(401).send({ error: 'signature does not match' });
    const acc = await d.store.upsertAccount(body.data.address);
    return { token, account: { id: acc.id, address: acc.address, name: acc.name } };
  });

  app.get('/me', async (req, reply) => {
    const id = await who(req);
    const acc = id ? await d.store.accountById(id) : null;
    if (!acc) return reply.code(401).send({ error: 'sign in' });
    const stats = await d.store.runStats(acc.id);
    return { account: { id: acc.id, address: acc.address, name: acc.name, createdAt: acc.createdAt }, okRuns: stats.okRuns, runs: await d.store.recentRuns(acc.id, 10),
      verification: publicView(await d.store.verification(acc.id)).status, prizes: await d.store.sponsorBalance(acc.id) };
  });

  app.post('/me', async (req, reply) => {
    const id = await who(req);
    if (!id) return reply.code(401).send({ error: 'sign in' });
    const body = z.object({ name: z.string().trim().min(1).max(20).regex(/^[\p{L}\p{N} _.'-]+$/u) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'bad name' });
    const name = body.data.name.replace(/\s+/g, ' ');
    if (!(await d.store.setName(id, name))) return reply.code(409).send({ error: 'taken' });
    return { ok: true, name };
  });

  // the cities an account has got out of: each opens the next. A checked win marks one (runs.ts); so may the game
  // itself, for a night it does not send (Story mode), but only in order: the first city, or the one after a city done
  app.get('/cities', async (req, reply) => {
    const id = await who(req);
    if (!id) return reply.code(401).send({ error: 'sign in' });
    return { done: await d.store.citiesDone(id) };
  });
  app.post('/cities', async (req, reply) => {
    const id = await who(req);
    if (!id) return reply.code(401).send({ error: 'sign in' });
    const body = z.object({ city: z.string().max(32) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'bad city' });
    const order = d.content.with(d.content.latest, () => cities().map((c) => c.id));
    const i = order.indexOf(body.data.city);
    if (i < 0) return reply.code(400).send({ error: 'unknown city' });
    const done = await d.store.citiesDone(id);
    if (i > 0 && !done.includes(order[i - 1]!)) return reply.code(409).send({ error: 'that city is not open yet', done });
    await d.store.addCityDone(id, body.data.city);
    return { done: await d.store.citiesDone(id) };
  });

  app.get('/last-self', async (req, reply) => {
    const id = await who(req);
    if (!id) return reply.code(401).send({ error: 'sign in' });
    const q = z.object({ chapter: z.coerce.number().int().min(0).max(SLOT_MAX) }).safeParse(req.query); // a city's chapter slot (core selfSlot)
    if (!q.success) return reply.code(400).send({ error: 'bad chapter' });
    const s = await d.store.lastSelf(id, q.data.chapter);
    return { husk: s ? { pos: { x: s.x, y: s.y }, weapon: s.weapon } : null };
  });

  app.post('/runs', async (req, reply) => {
    const id = await who(req);
    if (!id) return reply.code(401).send({ error: 'sign in' });
    if (!runLimit.take(id)) return reply.code(429).send({ error: 'slow down' });
    const body = z.object({ result: claim, race: z.string().regex(/^[0-9a-f-]{36}$/).optional() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'bad run' });
    const res = await serial(() => submit(d.store, d.content, id, body.data.result as Claim));
    // a friend brought in by a link: their reward once they have played enough, and the bonus for beating the ghost
    if (res.replayOk && res.score !== undefined) {
      const referral = await afterGame(d.store, id, res.score, body.data.race, now());
      if (referral.welcome || referral.beat) return { ...res, referral };
    }
    return res;
  });

  // the home page: rooms today (since midnight UTC, the day tonight's city belongs to), beside the solo board's numbers
  app.get('/rooms/today', async () => {
    const t = now();
    return d.store.roomsSince(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())));
  });

  // the home page, all time (the day's numbers sit at zero most of the day while the game is young): players, room
  // escapes, and the best scores, one per player
  app.get('/stats', async () => {
    const a = await d.store.allTime(5);
    const name = (r: { name: string | null; address: string }) => displayName(r);
    return { players: a.players, escapes: a.escapes, online: presence.online(), top: a.top.map((r) => ({ name: name(r), score: r.score })) };
  });

  // ?board=night|week|streak|rooms (default night), ?night= to look at another night. Signed in, the answer also says
  // where you stand and how far it is to the next place.
  app.get('/leaderboard', async (req, reply) => {
    const q = z.object({ board: z.enum(BOARD_KINDS as [BoardKind, ...BoardKind[]]).default('night'), night: z.coerce.number().int().min(0).max(2 ** 32 - 1).optional() }).safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: 'bad query' });
    return buildBoard(d.store, q.data.board, now(), await who(req), q.data.night, (ids) => presence.of(ids));
  });

  // a checked run's route, to race as a ghost ("beat my score" links, the Race button on tonight's board); ?meta=1: only whose and how it went
  const ghostLimit = new Limiter(20, 30);
  app.get('/ghost/:id', async (req, reply) => {
    if (!ghostLimit.take(ip(req))) return reply.code(429).send({ error: 'slow down' });
    const id = (req.params as { id: string }).id;
    if (!/^[0-9a-f-]{36}$/.test(id)) return reply.code(400).send({ error: 'bad id' });
    const g = await d.store.ghost(id);
    if (!g) return reply.code(404).send({ error: 'no ghost' });
    const head = { run: g.runId, name: displayName(g), night: g.night, tonight: g.night === nightOf(now()), score: g.score, outcome: g.outcome, reached: g.chapter + 1 };
    if ((req.query as { meta?: string }).meta === '1') return head;
    reply.header('cache-control', 'public, max-age=3600'); // a checked run never changes
    return { ...head, track: JSON.parse(g.track) };
  });

  // something broke on a player's device (web/src/net/report.ts): written to the log, to find what only some phones hit
  const errLimit = new Limiter(10, 20);
  app.post('/client-error', async (req, reply) => {
    if (!errLimit.take(ip(req))) return reply.code(429).send({ error: 'slow down' });
    const b = z.object({ where: z.string().max(60), message: z.string().max(500), stack: z.string().max(2000), url: z.string().max(300), ua: z.string().max(300), screen: z.string().max(40), gpu: z.string().max(200), build: z.string().max(40) }).partial().safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad report' });
    console.warn(`client error ${new Date().toISOString()} ${JSON.stringify(b.data)}`);
    return { ok: true };
  });
  registerArmoury(app, { store: d.store, auth: d.auth, topup: d.topup, now });
  registerReferrals(app, { store: d.store, auth: d.auth, now, limit: (req) => ghostLimit.take(ip(req)) });
  registerKyc(app, { store: d.store, auth: d.auth, didit: d.kyc?.didit ?? null, config: d.kyc?.config ?? null, now });
  return app;
}
