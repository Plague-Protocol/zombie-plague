// Identity checks with Didit (didit.me): one real person per account, checked before money leaves the game (at the
// first withdrawal, not at sign-up: each finished check costs money). The player goes through Didit's own screens (an
// ID document from any country, a liveness selfie matched to it, and a search of that face against everyone verified
// before); Didit keeps the documents and the face. We keep only the session id, where the check stands, and the
// reasons when it is turned down, from Didit's webhook.
//
// The account id is the only thing we send Didit (as vendor_data, which is also what Didit's duplicate search keys
// on): never the wallet address, a name or an email.
//
// Didit says Approved even when the face matches another approved person (it only adds a DUPLICATED_FACE warning), so
// that is caught here: an approval with a duplicate face is not a verification.
//
// Off unless DIDIT_API_KEY, DIDIT_WEBHOOK_SECRET and DIDIT_WORKFLOW_ID are all set.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Auth } from './auth.ts';
import { Limiter } from './limiter.ts';
import type { Store, Verification, VerifyStatus } from './store.ts';

export interface DiditConfig {
  apiKey: string;
  webhookSecret: string;
  workflowId: string;
  baseUrl: string;
  /** Where Didit sends the player back to when they are done (optional: the workflow's own default otherwise). */
  callback?: string;
}

/** What we ask of Didit: a session for this account (the same unfinished one again, if there is one). */
export interface Didit {
  createSession(vendorData: string): Promise<{ sessionId: string; url: string }>;
}

/** The real API, over fetch. */
export function httpDidit(c: Pick<DiditConfig, 'apiKey' | 'workflowId' | 'baseUrl' | 'callback'>, fetchFn: typeof fetch = fetch): Didit {
  return {
    async createSession(vendorData) {
      const r = await fetchFn(`${c.baseUrl}/v3/session/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-api-key': c.apiKey },
        body: JSON.stringify({ workflow_id: c.workflowId, vendor_data: vendorData, ...(c.callback ? { callback: c.callback } : {}) }),
        signal: AbortSignal.timeout(10_000),
      });
      const text = await r.text();
      if (!r.ok) throw new Error(`didit ${r.status}: ${text.slice(0, 200)}`);
      const res = JSON.parse(text) as { session_id?: string; url?: string };
      if (!res.session_id || !res.url) throw new Error('didit: no session');
      return { sessionId: res.session_id, url: res.url };
    },
  };
}

const hmac = (secret: string, data: string | Buffer) => createHmac('sha256', secret).update(data).digest();
const same = (hex: string | undefined, want: Buffer) => {
  if (!hex || !/^[0-9a-f]+$/i.test(hex)) return false;
  const got = Buffer.from(hex, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
};

/** JSON with keys sorted at every level, compact, Unicode as it is: what Didit's X-Signature-V2 is taken over. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

/**
 * Did Didit send this webhook, just now? X-Signature is a hex HMAC-SHA256 of the raw body; X-Signature-V2 of the body
 * as canonical JSON (either will do). X-Timestamp must be within five minutes, so an old one cannot be played again.
 */
export function webhookSigned(secret: string, raw: Buffer, h: Record<string, string | string[] | undefined>, nowS: number): boolean {
  const one = (k: string) => { const v = h[k]; return Array.isArray(v) ? v[0] : v; };
  const ts = Number(one('x-timestamp'));
  if (!Number.isFinite(ts) || Math.abs(nowS - ts) > 300) return false;
  if (same(one('x-signature'), hmac(secret, raw))) return true;
  try { return same(one('x-signature-v2'), hmac(secret, canonical(JSON.parse(raw.toString('utf8'))))); } catch { return false; }
}

const hook = z.object({
  webhook_type: z.string().optional(),
  session_id: z.string().max(64).optional(),
  status: z.string().optional(),
  vendor_data: z.string().max(128).nullable().optional(),
  created_at: z.number().optional(),
  timestamp: z.number().optional(),
  decision: z.unknown().optional(),
}).passthrough();
export type DiditHook = z.infer<typeof hook>;

/** Every warning code anywhere in a decision (`warnings: [{ risk: 'DUPLICATED_FACE', ... }]`, at whatever depth). */
export function warningsIn(v: unknown, out = new Set<string>(), depth = 0): Set<string> {
  if (depth > 8 || !v || typeof v !== 'object') return out;
  if (Array.isArray(v)) { for (const x of v) warningsIn(x, out, depth + 1); return out; }
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    if (k === 'warnings' && Array.isArray(x)) {
      for (const w of x) {
        const code = typeof w === 'string' ? w : w && typeof w === 'object' ? (w as Record<string, unknown>).risk ?? (w as Record<string, unknown>).code : null;
        if (typeof code === 'string' && /^[A-Z0-9_]{2,64}$/.test(code)) out.add(code);
      }
    } else warningsIn(x, out, depth + 1);
  }
  return out;
}

/** Where a webhook leaves the check, and why (null: an event that does not change it). */
export function outcomeOf(h: DiditHook): { status: VerifyStatus; labels: string[] } | null {
  const warns = [...warningsIn(h.decision)];
  switch (h.status) {
    case 'Not Started': case 'In Progress': case 'Resubmitted': case 'Awaiting User': return { status: 'started', labels: [] };
    case 'In Review': return { status: 'pending', labels: [] };
    case 'Approved':
      // the same face as another approved person: one person, two accounts
      if (warns.includes('DUPLICATED_FACE')) return { status: 'rejected', labels: ['DUPLICATED_FACE'] };
      if (warns.includes('POSSIBLE_DUPLICATED_FACE')) return { status: 'pending', labels: ['POSSIBLE_DUPLICATED_FACE'] }; // for a person to look at
      return { status: 'verified', labels: [] };
    case 'Declined':
      if (warns.some((w) => w.includes('BLOCKLIST')) || warns.includes('DUPLICATED_FACE')) return { status: 'rejected', labels: warns.slice(0, 20) };
      return { status: 'retry', labels: warns.slice(0, 20) };
    case 'Expired': case 'Abandoned': return { status: 'retry', labels: [h.status.toUpperCase()] };
    case 'Kyc Expired': return { status: 'retry', labels: ['DOCUMENT_EXPIRED'] }; // the ID has run out: check again with a current one
    default: return null;
  }
}

/** Only a passed check can take money out. For the withdrawal code to ask. */
export async function isVerified(store: Store, accountId: string): Promise<boolean> {
  return (await store.verification(accountId))?.status === 'verified';
}

/** What the player is told about their check (never the session id). */
export function publicView(v: Verification | null): { status: VerifyStatus; labels: string[]; at: string | null } {
  if (!v) return { status: 'none', labels: [], at: null };
  return { status: v.status, labels: v.status === 'retry' || v.status === 'rejected' ? v.labels : [], at: v.eventAt.getTime() ? v.eventAt.toISOString() : null };
}

export interface KycDeps {
  store: Store;
  auth: Auth;
  /** Null: checks are off (the routes say so). */
  didit: Didit | null;
  config: Pick<DiditConfig, 'webhookSecret'> | null;
  now?: () => Date;
}

export function registerKyc(app: FastifyInstance, d: KycDeps): void {
  const now = d.now ?? (() => new Date());
  const startLimit = new Limiter(3, 3);
  const who = (req: FastifyRequest) => d.auth.accountOf(req.headers.authorization?.replace(/^Bearer /, ''));

  // where my check stands
  app.get('/verify', async (req, reply) => {
    const id = await who(req);
    if (!id) return reply.code(401).send({ error: 'sign in' });
    return { on: !!d.didit, ...publicView(await d.store.verification(id)) };
  });

  // start (or carry on with) a check: the address of Didit's screens for this player
  app.post('/verify/start', async (req, reply) => {
    const id = await who(req);
    if (!id) return reply.code(401).send({ error: 'sign in' });
    if (!d.didit || !d.config) return reply.code(503).send({ error: 'off' });
    if (!startLimit.take(id)) return reply.code(429).send({ error: 'slow down' });
    const v = await d.store.verification(id);
    if (v?.status === 'verified') return reply.code(409).send({ error: 'verified' });
    if (v?.status === 'rejected') return reply.code(403).send({ error: 'rejected', labels: v.labels });
    if (v?.status === 'pending') return reply.code(409).send({ error: 'pending' }); // sent, and being looked at
    let s: { sessionId: string; url: string };
    try { s = await d.didit.createSession(id); } catch (e) {
      console.error('[kyc] session failed', (e as Error).message);
      return reply.code(502).send({ error: 'didit' });
    }
    // this session is the one that counts from now on: a new one from a minute back (clocks a little apart); the same
    // unfinished one again (Didit hands it back) keeps what it had
    const at = v && v.sessionId === s.sessionId ? v.eventAt : new Date(Math.max(v?.eventAt.getTime() ?? 0, now().getTime() - 60_000));
    await d.store.saveVerification({ accountId: id, sessionId: s.sessionId, status: 'started', labels: [], eventAt: at });
    return { url: s.url };
  });

  // Didit, telling us how a check went. The raw body is needed for the signature, so JSON is parsed here by hand.
  void app.register(async (sub) => {
    sub.addContentTypeParser('application/json', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
    sub.post('/hooks/didit', async (req, reply) => {
      if (!d.config) return reply.code(503).send({ error: 'off' });
      const raw = req.body as Buffer;
      if (!Buffer.isBuffer(raw) || !webhookSigned(d.config.webhookSecret, raw, req.headers, Math.floor(now().getTime() / 1000))) {
        return reply.code(401).send({ error: 'bad signature' });
      }
      let h: DiditHook;
      try { h = hook.parse(JSON.parse(raw.toString('utf8'))); } catch { return reply.code(400).send({ error: 'bad body' }); }
      const out = outcomeOf(h);
      const acc = h.vendor_data;
      if (!out || !acc || !h.session_id) return { ok: true, ignored: true };
      const was = await d.store.verification(acc);
      // only the session this account last started counts (an old one, or one we never started, changes nothing)
      if (!was || was.sessionId !== h.session_id) return { ok: true, ignored: true };
      const at = new Date((h.created_at ?? h.timestamp ?? Math.floor(now().getTime() / 1000)) * 1000);
      const saved = await d.store.saveVerification({ accountId: acc, sessionId: h.session_id, status: out.status, labels: out.labels, eventAt: at });
      if (saved && out.status === 'rejected') console.warn(`[kyc] account ${acc}: rejected (${out.labels.join(', ')})`);
      return { ok: true, ...(saved ? {} : { stale: true }) };
    });
  });
}
