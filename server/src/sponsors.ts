// Sponsors' prize pools. A `boxes` pool puts prize boxes in the districts of signed-in players' solo nights while it runs
// (how many a chapter is the pool's); a box counts only once the night's replay shows it was reached, and what it held is
// drawn here, on the server, never by the game: an unequal chunk, within the pool's range, never past what is left in the
// pool or the player's cap for the day. A `ladder` pool is split among the top of a board when it ends. Prizes are kept in
// a stablecoin's cents, owed to the player and paid with a withdrawal (after its identity check): they are never ZP.
import { randomInt } from 'node:crypto';
import { SPONSOR_BOXES_MAX } from '../../core/config.ts';
import type { NightLog, RunStats } from '../../core/replay.ts';
import { topOf, type BoardKind } from './boards.ts';
import type { SponsorPool, Store } from './store.ts';

/** After a pool ends, a night that started while it ran may still be sent this long after (a long night, a slow upload). */
export const SPONSOR_GRACE_MS = 3 * 3600_000;

/** What a night needs to know of a live pool: whose it is and how many boxes a chapter. */
export interface LiveSponsor { id: string; name: string; boxes: number; symbol: string }

/** The pool whose boxes are in tonight's districts: the newest live `boxes` pool with money left. */
export async function liveSponsor(store: Store, now: Date): Promise<LiveSponsor | null> {
  const p = (await store.sponsorPools({ liveAt: now, limit: 20 })).find((x) => x.mode === 'boxes' && x.boxes > 0 && x.paidCents < x.totalCents);
  return p ? { id: p.id, name: p.sponsor, boxes: p.boxes, symbol: p.symbol } : null;
}

/** Why a log's sponsor boxes cannot be (a number the game never places), or null. */
export function sponsorRefusal(log: NightLog): string | null {
  if (log.sponsor === undefined) return null;
  return Number.isInteger(log.sponsor) && log.sponsor >= 1 && log.sponsor <= SPONSOR_BOXES_MAX ? null : 'not a night log';
}

/** A box's prize: anywhere in the pool's range, so some are small and a few are big. */
export function drawPrize(p: Pick<SponsorPool, 'minCents' | 'maxCents'>): number {
  const lo = Math.max(1, Math.min(p.minCents, p.maxCents)), hi = Math.max(lo, p.maxCents);
  return randomInt(lo, hi + 1);
}

/** Midnight (UTC) of `now`'s day: where a player's daily cap starts again. */
const dayStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

export interface SponsorPrize { sponsor: string; symbol: string; cents: number }

/** Pay for the boxes a checked night found. The pool must be one that put that many boxes in a night and ran when it
 * was played (live now, or ended within the grace); a box past the pool's money or the day's cap pays nothing. */
export async function payBoxes(store: Store, accountId: string, runId: string, log: NightLog, stats: RunStats, now: Date): Promise<SponsorPrize[]> {
  const found = Math.min(stats.boxes ?? 0, (log.sponsor ?? 0) * log.chapters.length);
  if (!found || !log.sponsor) return [];
  const pool = (await store.sponsorPools({ limit: 50 })).find((p) => p.mode === 'boxes' && p.boxes === log.sponsor && !p.ended
    && p.startsAt.getTime() <= now.getTime() && p.endsAt.getTime() + SPONSOR_GRACE_MS > now.getTime());
  if (!pool) return [];
  const out: SponsorPrize[] = [];
  for (let i = 0; i < found; i++) {
    const cents = await store.awardSponsor({ poolId: pool.id, accountId, want: drawPrize(pool), kind: 'box', ref: `run:${runId}:${i}`, capCents: pool.dailyCapCents || undefined, since: dayStart(now) });
    if (cents > 0) out.push({ sponsor: pool.sponsor, symbol: pool.symbol, cents });
  }
  return out;
}

/** Pay a ladder pool out to the top of its board as it stood when the pool ended: each place its share of the total.
 * Once only. Returns who got what. */
export async function settleLadder(store: Store, pool: SponsorPool, now: Date = new Date()): Promise<Array<{ rank: number; name: string; cents: number }>> {
  if (pool.mode !== 'ladder' || pool.settledAt) return [];
  // the board as it stood when the pool ended (or now, if it was ended early)
  const at = new Date(Math.min(pool.endsAt.getTime(), now.getTime()) - 1);
  const top = await topOf(store, pool.board as BoardKind, at, pool.shares.length);
  if (!(await store.markSponsorSettled(pool.id))) return [];
  const out: Array<{ rank: number; name: string; cents: number }> = [];
  for (const [i, row] of top.entries()) {
    const want = Math.floor((pool.totalCents * (pool.shares[i] ?? 0)) / 100);
    const cents = want > 0 ? await store.awardSponsor({ poolId: pool.id, accountId: row.accountId, want, kind: 'ladder', ref: `ladder:${i + 1}` }) : 0;
    if (cents > 0) out.push({ rank: i + 1, name: row.name, cents });
  }
  return out;
}
