// Referrals: a challenge link (/play?race=<game>) or an invite link (/play?ref=<account>) brings a new player in. They
// are linked to whoever sent it when they first sign in (the site claims it), and the reward is paid once they have
// played REFERRAL.games checked games, so made-up accounts earn nothing without playing. Rules: core/armoury.ts REFERRAL.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { REFERRAL } from '../../core/armoury.ts';
import { displayName } from '../../core/names.ts';
import type { Auth } from './auth.ts';
import type { Store } from './store.ts';

const DAY = 864e5;
const uuid = z.string().regex(/^[0-9a-f-]{36}$/);

/** Whose link this is: a game's player (a challenge) or an account (an invite). */
async function referrerOf(store: Store, ref: string): Promise<{ id: string; name: string } | null> {
  const g = await store.ghost(ref);
  if (g) return { id: g.accountId, name: displayName(g) };
  const a = await store.accountById(ref);
  return a ? { id: a.id, name: displayName(a) } : null;
}

/** Link a new player to whoever brought them in, or why not. */
export async function claimReferral(store: Store, refereeId: string, ref: string, now: Date): Promise<{ by: string } | { error: string }> {
  const me = await store.accountById(refereeId);
  if (!me) return { error: 'sign in' };
  if (now.getTime() - me.createdAt.getTime() > REFERRAL.newDays * DAY) return { error: 'only new players can be invited' };
  if (await store.referralOf(refereeId)) return { error: 'already invited' };
  const by = await referrerOf(store, ref);
  if (!by) return { error: 'that invite is not known' };
  if (by.id === refereeId) return { error: 'that is your own link' };
  if ((await store.referralOf(by.id))?.referrerId === refereeId) return { error: 'you invited them' };
  if ((await store.runStats(refereeId)).okRuns >= REFERRAL.games) return { error: 'too late for an invite' };
  if (!(await store.addReferral(refereeId, by.id))) return { error: 'already invited' };
  return { by: by.name };
}

/** After a checked game: the referral reward once the friend has played enough, and the bonus for beating the
 * referrer's ghost. What the player who just played got, to say so. */
export async function afterGame(store: Store, accountId: string, score: number, race: string | undefined, now: Date): Promise<{ welcome?: number; beat?: number }> {
  const r = await store.referralOf(accountId);
  if (!r) return {};
  const out: { welcome?: number; beat?: number } = {};
  if (!r.paidAt && (await store.runStats(accountId)).okRuns >= REFERRAL.games) {
    const recent = (await store.referralsBy(r.referrerId)).filter((x) => x.rewarded && x.paidAt && now.getTime() - x.paidAt.getTime() < 30 * DAY).length;
    const rewarded = recent < REFERRAL.perMonth;
    if (await store.markReferral(accountId, 'paid', rewarded)) {
      await store.ledger(accountId, REFERRAL.welcome, 'welcome', r.referrerId);
      if (rewarded) await store.ledger(r.referrerId, REFERRAL.reward, 'referral', accountId);
      out.welcome = REFERRAL.welcome;
    }
  }
  if (race && !r.beatAt) {
    const g = await store.ghost(race);
    if (g && g.accountId === r.referrerId && score > g.score && (await store.markReferral(accountId, 'beat'))) {
      await store.ledger(accountId, REFERRAL.beat, 'beatghost', r.referrerId);
      await store.ledger(r.referrerId, REFERRAL.beat, 'beatghost', accountId);
      out.beat = REFERRAL.beat;
    }
  }
  return out;
}

export function registerReferrals(app: FastifyInstance, d: { store: Store; auth: Auth; now: () => Date; limit: (req: FastifyRequest) => boolean }): void {
  const who = async (req: FastifyRequest) => d.auth.accountOf(req.headers.authorization?.replace(/^Bearer /, ''));

  // who sent this link (shown to a new player before they sign in)
  app.get('/referral/who', async (req, reply) => {
    if (!d.limit(req)) return reply.code(429).send({ error: 'slow down' });
    const ref = uuid.safeParse((req.query as { ref?: string }).ref);
    if (!ref.success) return reply.code(400).send({ error: 'bad link' });
    const by = await referrerOf(d.store, ref.data);
    return by ? { name: by.name, ...REFERRAL } : reply.code(404).send({ error: 'unknown' });
  });

  app.post('/referral/claim', async (req, reply) => {
    const id = await who(req);
    if (!id) return reply.code(401).send({ error: 'sign in' });
    const body = z.object({ ref: uuid }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'bad link' });
    const r = await claimReferral(d.store, id, body.data.ref, d.now());
    return 'error' in r ? reply.code(409).send(r) : { ...r, ...REFERRAL };
  });

  // the profile's card: the link to send, and the friends it brought in
  app.get('/referrals', async (req, reply) => {
    const id = await who(req);
    if (!id) return reply.code(401).send({ error: 'sign in' });
    const list = await d.store.referralsBy(id), now = d.now().getTime();
    const qualified = list.filter((x) => x.paidAt);
    const earned = qualified.filter((x) => x.rewarded).length * REFERRAL.reward + list.filter((x) => x.beatAt).length * REFERRAL.beat;
    const month = qualified.filter((x) => x.rewarded && now - x.paidAt!.getTime() < 30 * DAY).length;
    return {
      code: id, ...REFERRAL, joined: list.length, qualified: qualified.length, earned, monthLeft: Math.max(0, REFERRAL.perMonth - month),
      friends: list.slice(0, 30).map((x) => ({ name: displayName(x), games: Math.min(x.games, REFERRAL.games), paid: !!x.paidAt, rewarded: x.rewarded, beat: !!x.beatAt })),
    };
  });
}
