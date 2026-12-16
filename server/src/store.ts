// Where accounts, runs and last selves are kept. One interface, two implementations: memory (development,
// tests) and Postgres. Nothing else in the server knows which.
import pg from 'pg';
import type { RunStats } from '../../core/replay.ts';
import type { Loadout, Owned } from '../../core/armoury.ts';
import { nameFor } from '../../core/names.ts';

export interface Account {
  id: string;
  address: string; // lower-case 0x
  name: string | null;
  createdAt: Date;
}

export interface RunRecord {
  id: string;
  accountId: string;
  night: number;
  content: number;
  chapter: number;
  outcome: 'won' | 'lost';
  lossReason: string | null;
  secondsLeft: number;
  kills: number;
  hash: string;
  replayOk: boolean;
  /** Why the replay failed. Runs from before 2026-11-20 have none, and those failures are not held against anyone: until
   * then a server running older rules than the site failed honest nights (see rules.ts). */
  reason?: string | null;
  /** The server's score for it (0 if the replay failed), and what the replay counted. */
  score: number;
  stats: RunStats | null;
  log: Buffer; // gzip of the NightLog JSON
  /** The route, to race as a ghost (JSON of core/replay GhostTrack), written down as it was checked; null before ghosts. */
  track?: string | null;
  createdAt: Date;
}

/** An account's best replayed run on one night. */
export interface BestRun { runId: string; accountId: string; name: string | null; address: string; night: number; score: number; outcome: 'won' | 'lost'; chapter: number; secondsLeft: number; kills: number; stats: RunStats | null; createdAt: Date }

/** One signed-in seat's part in a finished room round. */
export interface RoundSeat { accountId: string; code: string; status: string; kills: number; escaped: boolean }
export interface AllTime { players: number; escapes: number; top: Array<{ name: string | null; address: string; score: number }> }
export interface RoomRow { accountId: string; name: string | null; address: string; rounds: number; escapes: number; kills: number }

export interface LastSelfRecord { chapter: number; x: number; y: number; weapon: string | null }

/** The two loadouts a player keeps: one inside the ranked budget, one without a limit (practice). */
export interface Loadouts { ranked: Loadout; open: Loadout }
/** What an account has between nights: banked cash (below zero is a debt from a loan), what it owns, its loadouts. */
export interface Bank { cash: number; owned: Owned; loadouts: Loadouts | null }
/** An item borrowed for a term (its fee paid when borrowed): active until it is returned, or goes back by itself after
 * the late days. From the armoury, or from another player's listing (`lenderId`, `listingId`). */
export interface Loan { id: string; item: string; fee: number; status: 'active' | 'used' | 'returned' | 'expired'; createdAt: Date; dueAt: Date; lenderId: string | null; listingId: string | null }
export interface NewLoan { id: string; accountId: string; item: string; fee: number; dueAt: Date; lenderId?: string; listingId?: string }
/** An owned item a player put up for others to borrow: off their loadouts while it is listed. */
export interface Listing { id: string; ownerId: string; item: string; rate: number; status: 'open' | 'lent' | 'withdrawn'; loanId: string | null; createdAt: Date }
/** Ledger reasons that count as earning (toward the daily cap). */
export const EARN_REASONS = ['run', 'diamonds', 'round'] as const;


/** What the server owes the chain for a staked round that has ended: written before the transaction is sent, so a restart resumes instead of repeating. */
export interface Settlement {
  roomId: string;
  winners: string[];
  logHash: string; // 0x + 64 hex: sha256 of the stored log
  status: 'pending' | 'sent' | 'done' | 'failed';
  tx: string | null;
  error: string | null;
}

/** A money event read from a stake contract (or its fee and escrow contracts), kept so the admin page can account for
 * every stake, pot, payout, refund and fee without asking the chain again. Amounts are in the token's smallest unit. */
export interface FundEvent {
  block: number;
  logIndex: number;
  tx: string;
  /** Unix seconds of the block. */
  at: number;
  name: string;
  roomId: string | null;
  player: string | null;
  amount: string | null;
  /** The rest of the event, as JSON (bigints as strings). */
  data: string;
}
/** A stablecoin top-up that bought armoury cash. */
export interface TopupRow { accountId: string; address: string; name: string | null; cash: number; tx: string; at: Date }

/** A promotion shown across the site: a bounty, a prize, a deal (which may pay extra ZP on top-ups) or news. */
export interface Promo {
  id: string;
  kind: 'bounty' | 'prize' | 'deal' | 'news' | 'sale';
  title: string;
  body: string;
  cta: { label: string; href: string } | null;
  startsAt: Date;
  endsAt: Date;
  /** A deal: extra ZP on every top-up while it runs, in percent (50: half as much again). */
  topupBonus: number;
  /** A sale: percent off buying, and what it covers (core/armoury.ts salePrice). */
  discount: number;
  scope: import('../../core/armoury.ts').SaleScope;
  ended: boolean;
  createdAt: Date;
}

/** A sponsor's prize pool, in a stablecoin's cents: `boxes` drops prize boxes into solo nights (each one found, once the
 * night's replay is checked, draws a chunk between minCents and maxCents, at most dailyCapCents a player a day); `ladder`
 * splits it among the top of a board when it ends (shares: percent for first, second, ...). What is won is owed to the
 * player, paid out with the withdrawal (and its identity check); it is never ZP. */
export type SponsorMode = 'boxes' | 'ladder';
export interface SponsorPool {
  id: string;
  sponsor: string;
  title: string;
  url: string | null;
  symbol: 'USDT' | 'USDm' | 'USDC';
  totalCents: number;
  mode: SponsorMode;
  boxes: number;
  minCents: number;
  maxCents: number;
  dailyCapCents: number;
  board: string;
  shares: number[];
  startsAt: Date;
  endsAt: Date;
  ended: boolean;
  settledAt: Date | null;
  createdAt: Date;
  /** Won from it so far, and by how many players. */
  paidCents: number;
  winners: number;
}
export type NewSponsorPool = Omit<SponsorPool, 'id' | 'ended' | 'settledAt' | 'createdAt' | 'paidCents' | 'winners'>;
export type SponsorPatch = Partial<Pick<SponsorPool, 'sponsor' | 'title' | 'url' | 'totalCents' | 'boxes' | 'minCents' | 'maxCents' | 'dailyCapCents' | 'shares' | 'startsAt' | 'endsAt'>>;
export interface SponsorWin { id: string; poolId: string; accountId: string; cents: number; kind: 'box' | 'ladder'; ref: string; at: Date; sponsor: string; symbol: string; name: string | null; address: string }

/** Where an account's identity check stands (kyc.ts): `started` (Didit's screens opened), `pending` (sent, being
 * reviewed), `verified`, `retry` (turned down, may send again), `rejected` (turned down for good), `none` (deleted). */
export type VerifyStatus = 'none' | 'started' | 'pending' | 'verified' | 'retry' | 'rejected';
export interface Verification {
  accountId: string;
  /** Didit's session id: the check this account last started (only its webhooks count). */
  sessionId: string | null;
  status: VerifyStatus;
  /** Why, when turned down or held (Didit's warning codes: DUPLICATED_FACE, ...). */
  labels: string[];
  /** When Didit says this happened: an older event arriving late changes nothing. */
  eventAt: Date;
  updatedAt: Date;
}

/** A checked run's route, and whose it was: what a ghost race needs. */
export interface Ghost { runId: string; accountId: string; name: string | null; address: string; night: number; score: number; outcome: 'won' | 'lost'; chapter: number; track: string }

/** One new player brought in by another (one referrer per new account). `paidAt`: the reward was settled (after their
 * third checked game); `rewarded`: the referrer was paid then (not past their monthly limit); `beatAt`: the friend beat
 * the referrer's ghost and both got the bonus. */
export interface Referral { refereeId: string; referrerId: string; createdAt: Date; paidAt: Date | null; rewarded: boolean; beatAt: Date | null }

export interface Store {
  /** Sponsor pools, newest first (all, or those live at `liveAt`). */
  sponsorPools(o: { liveAt?: Date; limit: number }): Promise<SponsorPool[]>;
  addSponsorPool(p: NewSponsorPool): Promise<SponsorPool>;
  /** Change a pool (never below what it has paid). Null: no such pool. */
  updateSponsorPool(id: string, patch: SponsorPatch): Promise<SponsorPool | null>;
  endSponsorPool(id: string): Promise<boolean>;
  /** A ladder pool has been paid out (it is not paid twice). False: it already was. */
  markSponsorSettled(id: string): Promise<boolean>;
  /** Pay a player up to `want` cents from a pool, at most what is left in it and (with a cap) what they may still win since
   * `since`; once per `ref`. Returns the cents paid (0: none: the pool is spent, the cap is reached, or the ref was paid). */
  awardSponsor(w: { poolId: string; accountId: string; want: number; kind: 'box' | 'ladder'; ref: string; capCents?: number; since?: Date }): Promise<number>;
  /** Prizes won, newest first: from one pool, by one player, or all. */
  sponsorWins(o: { poolId?: string; accountId?: string; limit: number }): Promise<SponsorWin[]>;
  /** What a player has won from sponsors, by coin (owed to them until a withdrawal pays it). */
  sponsorBalance(accountId: string): Promise<Array<{ symbol: string; cents: number }>>;
  /** Owed to all players, by coin. */
  sponsorOwed(): Promise<Array<{ symbol: string; cents: number; players: number }>>;
  /** A checked run's ghost (null: no such run, it failed its check, or it is from before ghosts were kept). */
  ghost(runId: string): Promise<Ghost | null>;
  /** An account's identity check, if it has started one. */
  verification(accountId: string): Promise<Verification | null>;
  /** Write where a check stands, unless what is kept is newer (then false). */
  saveVerification(v: Omit<Verification, 'updatedAt'>): Promise<boolean>;
  /** Checks, most recently changed first (the admin page), with whose they are. */
  verifications(limit: number): Promise<Array<Verification & { address: string; name: string | null }>>;
  /** Promotions, newest first (all of them, or only those live at `now`). */
  promos(o: { liveAt?: Date; limit: number }): Promise<Promo[]>;
  addPromo(p: Omit<Promo, 'id' | 'ended' | 'createdAt'>): Promise<Promo>;
  /** End a promotion now (it stops showing, and a deal stops paying). */
  endPromo(id: string): Promise<boolean>;
  /** Change a promotion (its words, button, times, bonus or discount). Null: no such promotion. */
  updatePromo(id: string, patch: Partial<Omit<Promo, 'id' | 'kind' | 'ended' | 'createdAt'>>): Promise<Promo | null>;
  /** An account by its wallet address or its name (either case). */
  accountByHandle(handle: string): Promise<Account | null>;
  /** Accounts whose name contains `q` or whose address starts with it (either case), newest first; empty `q`: the newest. */
  findAccounts(q: string, limit: number): Promise<Account[]>;
  /** An account's money moves, newest first (the admin page). */
  ledgerOf(accountId: string, limit: number): Promise<Array<{ delta: number; reason: string; ref: string; at: Date }>>;
  /** Money events of one stake token's contracts, oldest first. */
  fundEvents(stack: string): Promise<FundEvent[]>;
  /** Idempotent on (stack, tx, logIndex). */
  addFundEvents(stack: string, rows: FundEvent[]): Promise<void>;
  /** The last block read for this token (null: never read). */
  fundCursor(stack: string): Promise<number | null>;
  setFundCursor(stack: string, block: number): Promise<void>;
  /** Has this account a ledger row for this reason (e.g. its first top-up bonus)? */
  hasLedger(accountId: string, reason: string): Promise<boolean>;
  /** ZP stakes that were neither refunded nor settled (a restart cut their room short): see zp.ts. */
  openZpStakes(): Promise<Array<{ accountId: string; ref: string; amount: number }>>;
  /** Top-ups, newest first, with the total ever. */
  topups(limit: number): Promise<{ count: number; cash: number; recent: TopupRow[] }>;
  /** Idempotent on roomId: a second call for the same room changes nothing and returns false. */
  addSettlement(s: Settlement): Promise<boolean>;
  updateSettlement(roomId: string, patch: Partial<Pick<Settlement, 'status' | 'tx' | 'error'>>): Promise<void>;
  settlementsOpen(): Promise<Settlement[]>;
  settlement(roomId: string): Promise<Settlement | null>;
  upsertAccount(address: string): Promise<Account>;
  accountById(id: string): Promise<Account | null>;
  /** Set the name others see. False: someone else already has it (names are unique, ignoring case). */
  setName(id: string, name: string): Promise<boolean>;
  /** The cities this account has got out of (each opens the next), in the order they were done. */
  citiesDone(accountId: string): Promise<string[]>;
  /** Record who brought a new player in. False: they already have a referrer. */
  addReferral(refereeId: string, referrerId: string): Promise<boolean>;
  referralOf(refereeId: string): Promise<Referral | null>;
  /** Settle a referral once ('paid', with whether the referrer was rewarded) or its ghost bonus once ('beat'). False: done already. */
  markReferral(refereeId: string, what: 'paid' | 'beat', rewarded?: boolean): Promise<boolean>;
  /** The players this account brought in, newest first, with their checked games. */
  referralsBy(referrerId: string): Promise<Array<Referral & { name: string | null; address: string; games: number }>>;
  /** Got out of a city. False if it was already done. */
  addCityDone(accountId: string, city: string): Promise<boolean>;
  addRun(r: Omit<RunRecord, 'id' | 'createdAt'>): Promise<RunRecord>;
  recentRuns(accountId: string, limit: number): Promise<Omit<RunRecord, 'log'>[]>;
  /** How many replay-checked free runs this account has, and its failed replays (with a reason) in the last `days`: how many, and the last. */
  runStats(accountId: string): Promise<{ okRuns: number; failedSince: (days: number) => Promise<{ count: number; last: Date | null }> }>;
  /** For each account, its best-scoring replayed run on each of these nights. */
  bestRuns(nights: number[]): Promise<BestRun[]>;
  addRoundSeats(rows: RoundSeat[]): Promise<void>;
  /** For the admin page. */
  adminCounts(): Promise<{ accounts: number; runs: number; runs24h: number; failed24h: number; accounts24h: number; rounds24h: number }>;
  /** Accounts with replays that failed in the last `days`: the first place to look for cheating. */
  failedAccounts(days: number, limit: number): Promise<Array<{ accountId: string; address: string; name: string | null; failed: number; ok: number; reason: string | null }>>;
  settlementsAll(limit: number): Promise<Settlement[]>;
  /** Rooms played by signed-in accounts since `days` ago, summed per account. */
  roomTotals(days: number): Promise<RoomRow[]>;
  /** Rounds played since `since` (with a signed-in seat), and how many signed-in players got out of them. */
  roomsSince(since: Date): Promise<{ rounds: number; escapes: number }>;
  /** For the home page, all time: players who have a replayed run or a room round, room escapes, and the best scores (one per player). */
  allTime(top: number): Promise<AllTime>;
  /** Each account's best replayed run ever (the All time board). */
  bestEver(): Promise<BestRun[]>;
  /** Write down when an account was last about (presence.ts, at most every few minutes). */
  touchSeen(accountId: string, at: Date): Promise<void>;
  /** Which of these accounts have been about since `since`. */
  seenSince(ids: string[], since: Date): Promise<string[]>;
  lastSelf(accountId: string, chapter: number): Promise<LastSelfRecord | null>;
  setLastSelf(accountId: string, rec: LastSelfRecord | null, chapter: number): Promise<void>;
  bank(accountId: string): Promise<Bank>;
  /**
   * Move cash in or out, written in the ledger. Idempotent on (account, reason, ref): the same ref twice changes
   * nothing and returns ok false. Unless `allowDebt`, a debit that would take the balance below zero is refused.
   */
  ledger(accountId: string, delta: number, reason: string, ref: string, allowDebt?: boolean): Promise<{ ok: boolean; cash: number }>;
  /** Pay `price` and own `item` at `level`, as one step: refused (false) if the balance is short. */
  purchase(accountId: string, item: string, level: number, price: number, ref: string): Promise<boolean>;
  /** What an account earned (run and round pay) since a moment. */
  earnedSince(accountId: string, since: Date): Promise<number>;
  setLoadouts(accountId: string, l: Loadouts): Promise<void>;
  /** Loans the account holds now (active, overdue ones included until they go back). */
  loansActive(accountId: string): Promise<Loan[]>;
  loanById(id: string): Promise<(Loan & { accountId: string }) | null>;
  addLoan(l: NewLoan): Promise<Loan>;
  /** Close an active loan; false if it was not active (already returned). */
  closeLoan(id: string, status: 'used' | 'returned' | 'expired'): Promise<boolean>;
  /** An owner's listings that are not withdrawn. */
  listingsOf(ownerId: string): Promise<Listing[]>;
  /** Every open listing, with who is lending. */
  openListings(): Promise<Array<Listing & { ownerName: string | null; ownerAddress: string }>>;
  addListing(ownerId: string, item: string, rate: number): Promise<Listing>;
  listingById(id: string): Promise<Listing | null>;
  /** Mark an open listing lent to a loan; false if it is not open any more (someone took it first, or it was withdrawn). */
  takeListing(id: string, loanId: string): Promise<boolean>;
  /** A lent listing back on the rack (its loan ended). */
  reopenListing(id: string): Promise<void>;
  /** Withdraw an open listing; false if it is lent out. */
  withdrawListing(id: string): Promise<boolean>;
  close(): Promise<void>;
}

const newId = () => globalThis.crypto.randomUUID();

export class MemoryStore implements Store {
  private accounts = new Map<string, Account>();
  private runs: RunRecord[] = [];
  private selves = new Map<string, LastSelfRecord>();
  private settlements = new Map<string, Settlement>();
  private cities = new Map<string, string[]>();
  private seats: Array<RoundSeat & { at: Date }> = [];
  now = () => new Date();

  private poolRows: Array<Omit<SponsorPool, 'paidCents' | 'winners'>> = [];
  private winRows: Array<Omit<SponsorWin, 'sponsor' | 'symbol' | 'name' | 'address'>> = [];
  private poolOut(p: Omit<SponsorPool, 'paidCents' | 'winners'>): SponsorPool {
    const w = this.winRows.filter((x) => x.poolId === p.id);
    return { ...p, shares: [...p.shares], paidCents: w.reduce((a, x) => a + x.cents, 0), winners: new Set(w.map((x) => x.accountId)).size };
  }
  async sponsorPools(o: { liveAt?: Date; limit: number }) {
    const t = o.liveAt?.getTime();
    return this.poolRows.filter((p) => t === undefined || (!p.ended && p.startsAt.getTime() <= t && p.endsAt.getTime() > t))
      .slice().reverse().slice(0, o.limit).map((p) => this.poolOut(p));
  }
  async addSponsorPool(p: NewSponsorPool) { const x = { ...p, shares: [...p.shares], id: newId(), ended: false, settledAt: null, createdAt: this.now() }; this.poolRows.push(x); return this.poolOut(x); }
  async updateSponsorPool(id: string, patch: SponsorPatch) {
    const x = this.poolRows.find((p) => p.id === id);
    if (!x) return null;
    Object.assign(x, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
    return this.poolOut(x);
  }
  async endSponsorPool(id: string) { const x = this.poolRows.find((p) => p.id === id); if (!x || x.ended) return false; x.ended = true; return true; }
  async markSponsorSettled(id: string) { const x = this.poolRows.find((p) => p.id === id); if (!x || x.settledAt) return false; x.settledAt = this.now(); return true; }
  async awardSponsor(w: { poolId: string; accountId: string; want: number; kind: 'box' | 'ladder'; ref: string; capCents?: number; since?: Date }) {
    const p = this.poolRows.find((x) => x.id === w.poolId);
    if (!p || this.winRows.some((x) => x.poolId === w.poolId && x.ref === w.ref)) return 0;
    const paid = this.winRows.filter((x) => x.poolId === w.poolId).reduce((a, x) => a + x.cents, 0);
    const used = w.capCents === undefined ? 0 : this.winRows.filter((x) => x.poolId === w.poolId && x.accountId === w.accountId && x.at >= (w.since ?? new Date(0))).reduce((a, x) => a + x.cents, 0);
    const cents = Math.floor(Math.min(w.want, p.totalCents - paid, w.capCents === undefined ? Infinity : w.capCents - used));
    if (cents <= 0) return 0;
    this.winRows.push({ id: newId(), poolId: w.poolId, accountId: w.accountId, cents, kind: w.kind, ref: w.ref, at: this.now() });
    return cents;
  }
  async sponsorWins(o: { poolId?: string; accountId?: string; limit: number }) {
    return this.winRows.filter((x) => (!o.poolId || x.poolId === o.poolId) && (!o.accountId || x.accountId === o.accountId)).slice().reverse().slice(0, o.limit).map((x) => {
      const p = this.poolRows.find((q) => q.id === x.poolId)!, a = this.accounts.get(x.accountId);
      return { ...x, sponsor: p.sponsor, symbol: p.symbol, name: a?.name ?? null, address: a?.address ?? '' };
    });
  }
  async sponsorBalance(accountId: string) {
    const by = new Map<string, number>();
    for (const x of this.winRows) if (x.accountId === accountId) { const sym = this.poolRows.find((p) => p.id === x.poolId)!.symbol; by.set(sym, (by.get(sym) ?? 0) + x.cents); }
    return [...by].map(([symbol, cents]) => ({ symbol, cents }));
  }
  async sponsorOwed() {
    const by = new Map<string, { cents: number; players: Set<string> }>();
    for (const x of this.winRows) { const sym = this.poolRows.find((p) => p.id === x.poolId)!.symbol, b = by.get(sym) ?? { cents: 0, players: new Set() }; b.cents += x.cents; b.players.add(x.accountId); by.set(sym, b); }
    return [...by].map(([symbol, b]) => ({ symbol, cents: b.cents, players: b.players.size }));
  }

  async upsertAccount(address: string): Promise<Account> {
    const a = address.toLowerCase();
    let acc = [...this.accounts.values()].find((x) => x.address === a);
    if (!acc) { acc = { id: newId(), address: a, name: null, createdAt: this.now() }; this.accounts.set(acc.id, acc); }
    return acc;
  }
  async accountById(id: string) { return this.accounts.get(id) ?? null; }
  async addSettlement(s: Settlement) { if (this.settlements.has(s.roomId)) return false; this.settlements.set(s.roomId, { ...s }); return true; }
  async updateSettlement(roomId: string, patch: Partial<Pick<Settlement, 'status' | 'tx' | 'error'>>) { const x = this.settlements.get(roomId); if (x) Object.assign(x, patch); }
  async settlementsOpen() { return [...this.settlements.values()].filter((x) => x.status === 'pending' || x.status === 'sent').map((x) => ({ ...x })); }
  async settlement(roomId: string) { const x = this.settlements.get(roomId); return x ? { ...x } : null; }
  async setName(id: string, name: string) {
    const k = name.toLowerCase();
    if ([...this.accounts.values()].some((x) => x.id !== id && x.name?.toLowerCase() === k)) return false;
    const a = this.accounts.get(id); if (a) a.name = name;
    return true;
  }
  private referrals = new Map<string, Referral>();
  async addReferral(refereeId: string, referrerId: string) {
    if (this.referrals.has(refereeId)) return false;
    this.referrals.set(refereeId, { refereeId, referrerId, createdAt: this.now(), paidAt: null, rewarded: false, beatAt: null });
    return true;
  }
  async referralOf(refereeId: string) { const r = this.referrals.get(refereeId); return r ? { ...r } : null; }
  async markReferral(refereeId: string, what: 'paid' | 'beat', rewarded = false) {
    const r = this.referrals.get(refereeId);
    if (!r || (what === 'paid' ? r.paidAt : r.beatAt)) return false;
    if (what === 'paid') { r.paidAt = this.now(); r.rewarded = rewarded; } else r.beatAt = this.now();
    return true;
  }
  async referralsBy(referrerId: string) {
    return [...this.referrals.values()].filter((r) => r.referrerId === referrerId).reverse().map((r) => {
      const a = this.accounts.get(r.refereeId)!;
      return { ...r, name: a.name, address: a.address, games: this.runs.filter((x) => x.accountId === r.refereeId && x.replayOk).length };
    });
  }
  async citiesDone(accountId: string) { return [...(this.cities.get(accountId) ?? [])]; }
  async addCityDone(accountId: string, city: string) {
    const done = this.cities.get(accountId) ?? [];
    if (done.includes(city)) return false;
    this.cities.set(accountId, [...done, city]);
    return true;
  }
  async addRun(r: Omit<RunRecord, 'id' | 'createdAt'>) { const rec = { ...r, id: newId(), createdAt: this.now() }; this.runs.push(rec); return rec; }
  async recentRuns(accountId: string, limit: number) {
    return this.runs.filter((r) => r.accountId === accountId).slice(-limit).reverse().map(({ log: _log, track: _track, ...rest }) => { void _log; void _track; return rest; });
  }
  async runStats(accountId: string) {
    const mine = this.runs.filter((r) => r.accountId === accountId);
    return {
      okRuns: mine.filter((r) => r.replayOk).length,
      failedSince: async (days: number) => {
        const f = mine.filter((r) => !r.replayOk && r.reason && this.now().getTime() - r.createdAt.getTime() < days * 864e5);
        return { count: f.length, last: f.length ? f[f.length - 1]!.createdAt : null };
      },
    };
  }
  async bestRuns(nights: number[]): Promise<BestRun[]> {
    const want = new Set(nights), best = new Map<string, RunRecord>();
    for (const r of this.runs) {
      if (!want.has(r.night) || !r.replayOk) continue;
      const k = `${r.accountId}:${r.night}`, b = best.get(k);
      if (!b || r.score > b.score) best.set(k, r);
    }
    return [...best.values()].map((r) => { const a = this.accounts.get(r.accountId)!; return { runId: r.id, accountId: r.accountId, name: a.name, address: a.address, night: r.night, score: r.score, outcome: r.outcome, chapter: r.chapter, secondsLeft: r.secondsLeft, kills: r.kills, stats: r.stats, createdAt: r.createdAt }; });
  }
  async adminCounts() {
    const day = this.now().getTime() - 864e5;
    return {
      accounts: this.accounts.size, runs: this.runs.length,
      runs24h: this.runs.filter((r) => r.createdAt.getTime() > day).length,
      failed24h: this.runs.filter((r) => !r.replayOk && r.reason && r.createdAt.getTime() > day).length,
      accounts24h: [...this.accounts.values()].filter((a) => a.createdAt.getTime() > day).length,
      rounds24h: new Set(this.seats.filter((x) => x.at.getTime() > day).map((x) => x.code)).size,
    };
  }
  async failedAccounts(days: number, limit: number) {
    const since = this.now().getTime() - days * 864e5, by = new Map<string, { failed: number; ok: number; reason: string | null }>();
    for (const r of this.runs) {
      if (r.createdAt.getTime() < since || (!r.replayOk && !r.reason)) continue;
      const x = by.get(r.accountId) ?? { failed: 0, ok: 0, reason: null };
      if (r.replayOk) x.ok++; else { x.failed++; x.reason = r.reason!; }
      by.set(r.accountId, x);
    }
    return [...by].filter(([, x]) => x.failed > 0).sort((a, b) => b[1].failed - a[1].failed).slice(0, limit)
      .map(([id, x]) => { const a = this.accounts.get(id)!; return { accountId: id, address: a.address, name: a.name, ...x }; });
  }
  async settlementsAll(limit: number) { return [...this.settlements.values()].slice(-limit).reverse().map((x) => ({ ...x })); }
  private funds = new Map<string, FundEvent[]>();
  private cursors = new Map<string, number>();
  async fundEvents(stack: string) { return (this.funds.get(stack) ?? []).map((x) => ({ ...x })); }
  async addFundEvents(stack: string, rows: FundEvent[]) {
    const have = this.funds.get(stack) ?? [];
    for (const r of rows) if (!have.some((x) => x.tx === r.tx && x.logIndex === r.logIndex)) have.push({ ...r });
    have.sort((a, b) => a.block - b.block || a.logIndex - b.logIndex);
    this.funds.set(stack, have);
  }
  async fundCursor(stack: string) { return this.cursors.get(stack) ?? null; }
  async setFundCursor(stack: string, block: number) { this.cursors.set(stack, block); }
  private promoRows: Promo[] = [];
  async promos(o: { liveAt?: Date; limit: number }) {
    const t = o.liveAt?.getTime();
    return this.promoRows.filter((p) => t === undefined || (!p.ended && p.startsAt.getTime() <= t && p.endsAt.getTime() > t))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, o.limit).map((p) => ({ ...p }));
  }
  async addPromo(p: Omit<Promo, 'id' | 'ended' | 'createdAt'>) { const x = { ...p, id: newId(), ended: false, createdAt: new Date() }; this.promoRows.push(x); return { ...x }; }
  async endPromo(id: string) { const x = this.promoRows.find((p) => p.id === id); if (!x || x.ended) return false; x.ended = true; return true; }
  async updatePromo(id: string, patch: Partial<Omit<Promo, 'id' | 'kind' | 'ended' | 'createdAt'>>) {
    const x = this.promoRows.find((p) => p.id === id);
    if (!x) return null;
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) (x as unknown as Record<string, unknown>)[k] = v;
    return { ...x };
  }
  async accountByHandle(handle: string) {
    const h = handle.trim().toLowerCase();
    return [...this.accounts.values()].find((a) => a.address === h || (a.name ?? '').toLowerCase() === h) ?? null;
  }
  async findAccounts(q: string, limit: number) {
    const h = q.trim().toLowerCase();
    return [...this.accounts.values()].filter((a) => !h || a.address.startsWith(h) || (a.name ?? nameFor(a.address)).toLowerCase().includes(h))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, limit).map((a) => ({ ...a }));
  }
  async ledgerOf(accountId: string, limit: number) {
    return this.ledgerRows.filter((x) => x.accountId === accountId).slice(-limit).reverse().map(({ delta, reason, ref, at }) => ({ delta, reason, ref, at }));
  }
  async hasLedger(accountId: string, reason: string) { return this.ledgerRows.some((x) => x.accountId === accountId && x.reason === reason); }
  async openZpStakes() {
    const closed = new Set(this.ledgerRows.filter((x) => x.reason === 'zprefund' || x.reason === 'zpdone').map((x) => `${x.accountId}|${x.ref}`));
    return this.ledgerRows.filter((x) => x.reason === 'zpstake' && !closed.has(`${x.accountId}|${x.ref}`)).map((x) => ({ accountId: x.accountId, ref: x.ref, amount: -x.delta }));
  }
  async topups(limit: number) {
    const rows = this.ledgerRows.filter((x) => x.reason === 'topup');
    const recent = rows.slice(-limit).reverse().map((x) => { const a = this.accounts.get(x.accountId); return { accountId: x.accountId, address: a?.address ?? '', name: a?.name ?? null, cash: x.delta, tx: x.ref, at: x.at }; });
    return { count: rows.length, cash: rows.reduce((s, x) => s + x.delta, 0), recent };
  }
  async addRoundSeats(rows: RoundSeat[]) { for (const r of rows) this.seats.push({ ...r, at: this.now() }); }
  async roomsSince(since: Date) {
    const xs = this.seats.filter((x) => x.at.getTime() >= since.getTime());
    return { rounds: new Set(xs.map((x) => x.code)).size, escapes: xs.filter((x) => x.escaped).length };
  }
  private lastSeen = new Map<string, Date>();
  async touchSeen(accountId: string, at: Date) { this.lastSeen.set(accountId, at); }
  async seenSince(ids: string[], since: Date) { return ids.filter((id) => (this.lastSeen.get(id)?.getTime() ?? 0) >= since.getTime()); }
  async bestEver(): Promise<BestRun[]> {
    const best = new Map<string, RunRecord>();
    for (const r of this.runs) { if (!r.replayOk) continue; const b = best.get(r.accountId); if (!b || r.score > b.score) best.set(r.accountId, r); }
    return [...best.values()].map((r) => { const a = this.accounts.get(r.accountId)!; return { runId: r.id, accountId: r.accountId, name: a.name, address: a.address, night: r.night, score: r.score, outcome: r.outcome, chapter: r.chapter, secondsLeft: r.secondsLeft, kills: r.kills, stats: r.stats, createdAt: r.createdAt }; });
  }
  async allTime(top: number): Promise<AllTime> {
    const best = new Map<string, number>();
    for (const r of this.runs) if (r.replayOk && r.score > (best.get(r.accountId) ?? -Infinity)) best.set(r.accountId, r.score);
    const players = new Set([...best.keys(), ...this.seats.map((x) => x.accountId)]).size;
    const rows = [...best.entries()].sort((a, b) => b[1] - a[1]).slice(0, top)
      .map(([id, score]) => { const a = this.accounts.get(id)!; return { name: a.name, address: a.address, score }; });
    return { players, escapes: this.seats.filter((x) => x.escaped).length, top: rows };
  }
  async roomTotals(days: number): Promise<RoomRow[]> {
    const since = this.now().getTime() - days * 864e5, by = new Map<string, RoomRow>();
    for (const x of this.seats) {
      if (x.at.getTime() < since) continue;
      const a = this.accounts.get(x.accountId);
      if (!a) continue;
      const row = by.get(x.accountId) ?? { accountId: x.accountId, name: a.name, address: a.address, rounds: 0, escapes: 0, kills: 0 };
      row.rounds++; if (x.escaped) row.escapes++; row.kills += x.kills;
      by.set(x.accountId, row);
    }
    return [...by.values()];
  }
  async lastSelf(accountId: string, chapter: number) { return this.selves.get(`${accountId}:${chapter}`) ?? null; }
  async setLastSelf(accountId: string, rec: LastSelfRecord | null, chapter: number) {
    if (rec) this.selves.set(`${accountId}:${chapter}`, rec); else this.selves.delete(`${accountId}:${chapter}`);
  }
  private banks = new Map<string, { cash: number; owned: Map<string, number>; loadouts: Loadouts | null }>();
  private ledgerRows: Array<{ accountId: string; delta: number; reason: string; ref: string; at: Date }> = [];
  private loanRows: Array<Loan & { accountId: string }> = [];
  private bk(id: string) { let b = this.banks.get(id); if (!b) { b = { cash: 0, owned: new Map(), loadouts: null }; this.banks.set(id, b); } return b; }
  async bank(accountId: string): Promise<Bank> {
    const b = this.bk(accountId);
    return { cash: b.cash, owned: ownedFrom([...b.owned]), loadouts: b.loadouts ? structuredClone(b.loadouts) : null };
  }
  async ledger(accountId: string, delta: number, reason: string, ref: string, allowDebt = false) {
    const b = this.bk(accountId);
    if (this.ledgerRows.some((x) => x.accountId === accountId && x.reason === reason && x.ref === ref)) return { ok: false, cash: b.cash };
    if (delta < 0 && !allowDebt && b.cash + delta < 0) return { ok: false, cash: b.cash };
    b.cash += delta;
    this.ledgerRows.push({ accountId, delta, reason, ref, at: this.now() });
    return { ok: true, cash: b.cash };
  }
  async purchase(accountId: string, item: string, level: number, price: number, ref: string) {
    const r = await this.ledger(accountId, -price, 'buy', ref);
    if (r.ok) this.bk(accountId).owned.set(item, Math.max(level, this.bk(accountId).owned.get(item) ?? 0));
    return r.ok;
  }
  async earnedSince(accountId: string, since: Date) {
    return this.ledgerRows.filter((x) => x.accountId === accountId && (EARN_REASONS as readonly string[]).includes(x.reason) && x.at >= since).reduce((a, x) => a + x.delta, 0);
  }
  async setLoadouts(accountId: string, l: Loadouts) { this.bk(accountId).loadouts = structuredClone(l); }
  private listingRows: Listing[] = [];
  private pub = (x: Loan & { accountId: string }): Loan => { const { accountId: _a, ...l } = x; void _a; return { ...l }; };
  async loansActive(accountId: string) { return this.loanRows.filter((x) => x.accountId === accountId && x.status === 'active').map(this.pub); }
  async loanById(id: string) { const l = this.loanRows.find((x) => x.id === id); return l ? { ...l } : null; }
  async addLoan(n: NewLoan) {
    const l = { id: n.id, accountId: n.accountId, item: n.item, fee: n.fee, status: 'active' as const, createdAt: this.now(), dueAt: n.dueAt, lenderId: n.lenderId ?? null, listingId: n.listingId ?? null };
    this.loanRows.push(l);
    return this.pub(l);
  }
  async closeLoan(id: string, status: 'used' | 'returned' | 'expired') { const l = this.loanRows.find((x) => x.id === id && x.status === 'active'); if (l) l.status = status; return !!l; }
  async listingsOf(ownerId: string) { return this.listingRows.filter((x) => x.ownerId === ownerId && x.status !== 'withdrawn').map((x) => ({ ...x })); }
  async openListings() {
    return this.listingRows.filter((x) => x.status === 'open').map((x) => { const a = this.accounts.get(x.ownerId); return { ...x, ownerName: a?.name ?? null, ownerAddress: a?.address ?? '' }; });
  }
  async addListing(ownerId: string, item: string, rate: number) { const l: Listing = { id: newId(), ownerId, item, rate, status: 'open', loanId: null, createdAt: this.now() }; this.listingRows.push(l); return { ...l }; }
  async listingById(id: string) { const l = this.listingRows.find((x) => x.id === id); return l ? { ...l } : null; }
  async takeListing(id: string, loanId: string) { const l = this.listingRows.find((x) => x.id === id && x.status === 'open'); if (l) { l.status = 'lent'; l.loanId = loanId; } return !!l; }
  async reopenListing(id: string) { const l = this.listingRows.find((x) => x.id === id && x.status === 'lent'); if (l) { l.status = 'open'; l.loanId = null; } }
  async withdrawListing(id: string) { const l = this.listingRows.find((x) => x.id === id && x.status === 'open'); if (l) l.status = 'withdrawn'; return !!l; }
  async ghost(runId: string) {
    const r = this.runs.find((x) => x.id === runId);
    if (!r || !r.replayOk || !r.track) return null;
    const a = this.accounts.get(r.accountId)!;
    return { runId: r.id, accountId: r.accountId, name: a.name, address: a.address, night: r.night, score: r.score, outcome: r.outcome, chapter: r.chapter, track: r.track };
  }
  private checks = new Map<string, Verification>();
  async verification(accountId: string) { const v = this.checks.get(accountId); return v ? { ...v, labels: [...v.labels] } : null; }
  async saveVerification(v: Omit<Verification, 'updatedAt'>) {
    const was = this.checks.get(v.accountId);
    if (was && was.eventAt.getTime() > v.eventAt.getTime()) return false;
    this.checks.set(v.accountId, { ...v, labels: [...v.labels], updatedAt: this.now() });
    return true;
  }
  async verifications(limit: number) {
    return [...this.checks.values()].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, limit)
      .map((v) => { const a = this.accounts.get(v.accountId); return { ...v, address: a?.address ?? '', name: a?.name ?? null }; });
  }
  async close() {}
}

/** Owned items from (item, level) rows: kit ids at level 1, upgrades ("rifle.damage") at their level. */
export function ownedFrom(rows: Array<[string, number]>): Owned {
  const o: Owned = { kit: [], ups: {} };
  for (const [item, level] of rows) {
    if (item.includes('.')) (o.ups as Record<string, number>)[item] = level;
    else (o.kit as string[]).push(item);
  }
  return o;
}

/** The tables, created if they are not there. Plain SQL: there is no generate step to run. */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS account (
  id         text PRIMARY KEY,
  address    text NOT NULL UNIQUE,
  name       text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS referral (
  referee_id  text PRIMARY KEY REFERENCES account(id),
  referrer_id text NOT NULL REFERENCES account(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  paid_at     timestamptz,
  rewarded    boolean NOT NULL DEFAULT false,
  beat_at     timestamptz
);
CREATE INDEX IF NOT EXISTS referral_by ON referral (referrer_id);
CREATE TABLE IF NOT EXISTS city_done (
  account_id text NOT NULL,
  city       text NOT NULL,
  done_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, city)
);
CREATE TABLE IF NOT EXISTS run (
  id          text PRIMARY KEY,
  account_id  text NOT NULL REFERENCES account(id),
  night       bigint NOT NULL,
  content     integer NOT NULL,
  chapter     integer NOT NULL,
  outcome     text NOT NULL,
  loss_reason text,
  seconds_left double precision NOT NULL,
  kills       integer NOT NULL,
  hash        text NOT NULL,
  replay_ok   boolean NOT NULL,
  log         bytea NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS run_account_idx ON run (account_id, created_at);
CREATE INDEX IF NOT EXISTS run_night_idx ON run (night, outcome, seconds_left);
ALTER TABLE run ADD COLUMN IF NOT EXISTS score integer NOT NULL DEFAULT 0;
ALTER TABLE run ADD COLUMN IF NOT EXISTS stats text;
ALTER TABLE run ADD COLUMN IF NOT EXISTS reason text;
ALTER TABLE run ADD COLUMN IF NOT EXISTS track text;
CREATE INDEX IF NOT EXISTS run_score_idx ON run (night, account_id, score DESC) WHERE replay_ok;
CREATE TABLE IF NOT EXISTS round_seat (
  id         bigserial PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id),
  code       text NOT NULL,
  status     text NOT NULL,
  kills      integer NOT NULL,
  escaped    boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS round_seat_idx ON round_seat (created_at, account_id);
CREATE TABLE IF NOT EXISTS settlement (
  room_id    text PRIMARY KEY,
  winners    text NOT NULL,
  log_hash   text NOT NULL,
  status     text NOT NULL,
  tx         text,
  error      text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS last_self (
  account_id text NOT NULL REFERENCES account(id),
  chapter    integer NOT NULL,
  x          double precision NOT NULL,
  y          double precision NOT NULL,
  weapon     text,
  PRIMARY KEY (account_id, chapter)
);
ALTER TABLE account ADD COLUMN IF NOT EXISTS cash bigint NOT NULL DEFAULT 0;
ALTER TABLE account ADD COLUMN IF NOT EXISTS loadouts text;
ALTER TABLE account ADD COLUMN IF NOT EXISTS last_seen timestamptz;
CREATE INDEX IF NOT EXISTS account_name_idx ON account (lower(name));
CREATE TABLE IF NOT EXISTS owned (
  account_id text NOT NULL REFERENCES account(id),
  item       text NOT NULL,
  level      integer NOT NULL,
  PRIMARY KEY (account_id, item)
);
CREATE TABLE IF NOT EXISTS ledger (
  id         bigserial PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id),
  delta      bigint NOT NULL,
  reason     text NOT NULL,
  ref        text NOT NULL,
  cash_after bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, reason, ref)
);
CREATE INDEX IF NOT EXISTS ledger_earn_idx ON ledger (account_id, created_at);
CREATE TABLE IF NOT EXISTS loan (
  id         text PRIMARY KEY,
  account_id text NOT NULL REFERENCES account(id),
  item       text NOT NULL,
  fee        integer NOT NULL,
  status     text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS loan_account_idx ON loan (account_id, status);
ALTER TABLE loan ADD COLUMN IF NOT EXISTS due_at timestamptz;
ALTER TABLE loan ADD COLUMN IF NOT EXISTS lender_id text;
ALTER TABLE loan ADD COLUMN IF NOT EXISTS listing_id text;
UPDATE loan SET due_at = created_at + interval '1 day' WHERE due_at IS NULL;
CREATE TABLE IF NOT EXISTS listing (
  id         text PRIMARY KEY,
  owner_id   text NOT NULL REFERENCES account(id),
  item       text NOT NULL,
  rate       integer NOT NULL,
  status     text NOT NULL,
  loan_id    text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS listing_owner_idx ON listing (owner_id, status);
CREATE INDEX IF NOT EXISTS listing_open_idx ON listing (item) WHERE status = 'open';
CREATE TABLE IF NOT EXISTS fund_event (
  stack      text NOT NULL,
  block      bigint NOT NULL,
  log_index  integer NOT NULL,
  tx         text NOT NULL,
  at         bigint NOT NULL,
  name       text NOT NULL,
  room_id    text,
  player     text,
  amount     text,
  data       text NOT NULL,
  PRIMARY KEY (stack, tx, log_index)
);
CREATE INDEX IF NOT EXISTS fund_event_order_idx ON fund_event (stack, block, log_index);
CREATE TABLE IF NOT EXISTS promo (
  id          text PRIMARY KEY,
  kind        text NOT NULL,
  title       text NOT NULL,
  body        text NOT NULL,
  cta_label   text,
  cta_href    text,
  starts_at   timestamptz NOT NULL,
  ends_at     timestamptz NOT NULL,
  topup_bonus integer NOT NULL DEFAULT 0,
  ended       boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE promo ADD COLUMN IF NOT EXISTS discount integer NOT NULL DEFAULT 0;
ALTER TABLE promo ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'all';
CREATE TABLE IF NOT EXISTS verification (
  account_id   text PRIMARY KEY REFERENCES account(id),
  session_id   text UNIQUE,
  status       text NOT NULL,
  labels       text NOT NULL DEFAULT '[]',
  event_at     timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sponsor_pool (
  id              text PRIMARY KEY,
  sponsor         text NOT NULL,
  title           text NOT NULL,
  url             text,
  symbol          text NOT NULL,
  total_cents     bigint NOT NULL,
  mode            text NOT NULL,
  boxes           integer NOT NULL DEFAULT 0,
  min_cents       integer NOT NULL DEFAULT 0,
  max_cents       integer NOT NULL DEFAULT 0,
  daily_cap_cents integer NOT NULL DEFAULT 0,
  board           text NOT NULL DEFAULT 'week',
  shares          text NOT NULL DEFAULT '[]',
  starts_at       timestamptz NOT NULL,
  ends_at         timestamptz NOT NULL,
  ended           boolean NOT NULL DEFAULT false,
  settled_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sponsor_win (
  id         text PRIMARY KEY,
  pool_id    text NOT NULL REFERENCES sponsor_pool(id),
  account_id text NOT NULL REFERENCES account(id),
  cents      bigint NOT NULL,
  kind       text NOT NULL,
  ref        text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pool_id, ref)
);
CREATE INDEX IF NOT EXISTS sponsor_win_account_idx ON sponsor_win (account_id);
CREATE TABLE IF NOT EXISTS fund_cursor (
  stack text PRIMARY KEY,
  block bigint NOT NULL
);
`;

export class PgStore implements Store {
  private pool: pg.Pool;
  private constructor(url: string) { this.pool = new pg.Pool({ connectionString: url, max: 8 }); }

  static async connect(url: string): Promise<PgStore> {
    const s = new PgStore(url);
    await s.pool.query(SCHEMA);
    return s;
  }

  async upsertAccount(address: string): Promise<Account> {
    const a = address.toLowerCase();
    const r = await this.pool.query('INSERT INTO account (id, address) VALUES ($1, $2) ON CONFLICT (address) DO UPDATE SET address = EXCLUDED.address RETURNING id, address, name, created_at', [newId(), a]);
    return this.acc(r.rows[0]);
  }
  private acc(r: { id: string; address: string; name: string | null; created_at: Date }): Account { return { id: r.id, address: r.address, name: r.name, createdAt: r.created_at }; }
  private sett(x: { room_id: string; winners: string; log_hash: string; status: Settlement['status']; tx: string | null; error: string | null }): Settlement {
    return { roomId: x.room_id, winners: JSON.parse(x.winners), logHash: x.log_hash, status: x.status, tx: x.tx, error: x.error };
  }
  async addSettlement(s: Settlement) {
    const r = await this.pool.query('INSERT INTO settlement (room_id, winners, log_hash, status) VALUES ($1,$2,$3,$4) ON CONFLICT (room_id) DO NOTHING', [s.roomId, JSON.stringify(s.winners), s.logHash, s.status]);
    return (r.rowCount ?? 0) > 0;
  }
  async updateSettlement(roomId: string, p: Partial<Pick<Settlement, 'status' | 'tx' | 'error'>>) {
    await this.pool.query('UPDATE settlement SET status = COALESCE($2, status), tx = COALESCE($3, tx), error = $4 WHERE room_id = $1', [roomId, p.status ?? null, p.tx ?? null, p.error ?? null]);
  }
  async settlementsOpen() { const r = await this.pool.query("SELECT * FROM settlement WHERE status IN ('pending','sent') ORDER BY created_at"); return r.rows.map((x) => this.sett(x)); }
  async settlement(roomId: string) { const r = await this.pool.query('SELECT * FROM settlement WHERE room_id = $1', [roomId]); return r.rows[0] ? this.sett(r.rows[0]) : null; }
  async accountById(id: string) { const r = await this.pool.query('SELECT id, address, name, created_at FROM account WHERE id = $1', [id]); return r.rows[0] ? this.acc(r.rows[0]) : null; }
  async setName(id: string, name: string) {
    const r = await this.pool.query('UPDATE account SET name = $2 WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM account WHERE lower(name) = lower($2) AND id <> $1)', [id, name]);
    return (r.rowCount ?? 0) > 0;
  }
  private refRow(x: { referee_id: string; referrer_id: string; created_at: Date; paid_at: Date | null; rewarded: boolean; beat_at: Date | null }): Referral {
    return { refereeId: x.referee_id, referrerId: x.referrer_id, createdAt: x.created_at, paidAt: x.paid_at, rewarded: x.rewarded, beatAt: x.beat_at };
  }
  async addReferral(refereeId: string, referrerId: string) {
    return ((await this.pool.query('INSERT INTO referral (referee_id, referrer_id) VALUES ($1, $2) ON CONFLICT (referee_id) DO NOTHING', [refereeId, referrerId])).rowCount ?? 0) > 0;
  }
  async referralOf(refereeId: string) {
    const x = (await this.pool.query('SELECT * FROM referral WHERE referee_id = $1', [refereeId])).rows[0];
    return x ? this.refRow(x) : null;
  }
  async markReferral(refereeId: string, what: 'paid' | 'beat', rewarded = false) {
    const q = what === 'paid'
      ? this.pool.query('UPDATE referral SET paid_at = now(), rewarded = $2 WHERE referee_id = $1 AND paid_at IS NULL', [refereeId, rewarded])
      : this.pool.query('UPDATE referral SET beat_at = now() WHERE referee_id = $1 AND beat_at IS NULL', [refereeId]);
    return ((await q).rowCount ?? 0) > 0;
  }
  async referralsBy(referrerId: string) {
    const r = await this.pool.query(`SELECT f.*, a.name, a.address, (SELECT count(*)::int FROM run WHERE account_id = f.referee_id AND replay_ok) AS games
      FROM referral f JOIN account a ON a.id = f.referee_id WHERE f.referrer_id = $1 ORDER BY f.created_at DESC LIMIT 200`, [referrerId]);
    return r.rows.map((x) => ({ ...this.refRow(x), name: x.name as string | null, address: x.address as string, games: x.games as number }));
  }
  async citiesDone(accountId: string) {
    const r = await this.pool.query('SELECT city FROM city_done WHERE account_id = $1 ORDER BY done_at, city', [accountId]);
    return r.rows.map((x) => x.city as string);
  }
  async addCityDone(accountId: string, city: string) {
    const r = await this.pool.query('INSERT INTO city_done (account_id, city) VALUES ($1, $2) ON CONFLICT DO NOTHING', [accountId, city]);
    return (r.rowCount ?? 0) > 0;
  }
  async addRun(x: Omit<RunRecord, 'id' | 'createdAt'>): Promise<RunRecord> {
    const id = newId();
    const r = await this.pool.query(
      'INSERT INTO run (id, account_id, night, content, chapter, outcome, loss_reason, seconds_left, kills, hash, replay_ok, log, score, stats, reason, track) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING created_at',
      [id, x.accountId, x.night, x.content, x.chapter, x.outcome, x.lossReason, x.secondsLeft, x.kills, x.hash, x.replayOk, x.log, x.score, x.stats ? JSON.stringify(x.stats) : null, x.reason ?? null, x.track ?? null]);
    return { ...x, id, createdAt: r.rows[0].created_at };
  }
  async recentRuns(accountId: string, limit: number) {
    const r = await this.pool.query('SELECT id, account_id, night, content, chapter, outcome, loss_reason, seconds_left, kills, hash, replay_ok, score, stats, created_at FROM run WHERE account_id = $1 ORDER BY created_at DESC LIMIT $2', [accountId, limit]);
    return r.rows.map((x) => ({ id: x.id, accountId: x.account_id, night: Number(x.night), content: x.content, chapter: x.chapter, outcome: x.outcome, lossReason: x.loss_reason, secondsLeft: x.seconds_left, kills: x.kills, hash: x.hash, replayOk: x.replay_ok, score: x.score, stats: x.stats ? JSON.parse(x.stats) : null, createdAt: x.created_at }));
  }
  async runStats(accountId: string) {
    const r = await this.pool.query('SELECT count(*)::int AS n FROM run WHERE account_id = $1 AND replay_ok', [accountId]);
    return {
      okRuns: r.rows[0].n as number,
      failedSince: async (days: number) => {
        const f = (await this.pool.query("SELECT count(*)::int AS n, max(created_at) AS last FROM run WHERE account_id = $1 AND NOT replay_ok AND reason IS NOT NULL AND created_at > now() - ($2 || ' days')::interval", [accountId, String(days)])).rows[0];
        return { count: f.n as number, last: (f.last as Date | null) ?? null };
      },
    };
  }
  async bestRuns(nights: number[]): Promise<BestRun[]> {
    if (!nights.length) return [];
    const r = await this.pool.query(
      `SELECT DISTINCT ON (r.account_id, r.night) r.id, r.account_id, a.name, a.address, r.night, r.score, r.outcome, r.chapter, r.seconds_left, r.kills, r.stats, r.created_at
         FROM run r JOIN account a ON a.id = r.account_id
        WHERE r.night = ANY($1::bigint[]) AND r.replay_ok
        ORDER BY r.account_id, r.night, r.score DESC, r.created_at`, [nights.map(String)]);
    return r.rows.map((x) => ({ runId: x.id, accountId: x.account_id, name: x.name, address: x.address, night: Number(x.night), score: x.score, outcome: x.outcome, chapter: x.chapter, secondsLeft: x.seconds_left, kills: x.kills, stats: x.stats ? JSON.parse(x.stats) : null, createdAt: x.created_at }));
  }
  async adminCounts() {
    const r = await this.pool.query(`SELECT
      (SELECT count(*)::int FROM account) AS accounts, (SELECT count(*)::int FROM run) AS runs,
      (SELECT count(*)::int FROM run WHERE created_at > now() - interval '1 day') AS runs24h,
      (SELECT count(*)::int FROM run WHERE NOT replay_ok AND reason IS NOT NULL AND created_at > now() - interval '1 day') AS failed24h,
      (SELECT count(*)::int FROM account WHERE created_at > now() - interval '1 day') AS accounts24h,
      (SELECT count(DISTINCT code)::int FROM round_seat WHERE created_at > now() - interval '1 day') AS rounds24h`);
    return r.rows[0];
  }
  async failedAccounts(days: number, limit: number) {
    const r = await this.pool.query(
      `SELECT r.account_id, a.address, a.name, count(*) FILTER (WHERE NOT r.replay_ok)::int AS failed, count(*) FILTER (WHERE r.replay_ok)::int AS ok,
              (array_agg(r.reason ORDER BY r.created_at DESC) FILTER (WHERE NOT r.replay_ok))[1] AS reason
         FROM run r JOIN account a ON a.id = r.account_id
        WHERE r.created_at > now() - ($1 || ' days')::interval AND (r.replay_ok OR r.reason IS NOT NULL)
        GROUP BY r.account_id, a.address, a.name HAVING count(*) FILTER (WHERE NOT r.replay_ok) > 0 ORDER BY failed DESC LIMIT $2`, [String(days), limit]);
    return r.rows.map((x) => ({ accountId: x.account_id, address: x.address, name: x.name, failed: x.failed, ok: x.ok, reason: x.reason ?? null }));
  }
  async settlementsAll(limit: number) { const r = await this.pool.query('SELECT * FROM settlement ORDER BY created_at DESC LIMIT $1', [limit]); return r.rows.map((x) => this.sett(x)); }
  async fundEvents(stack: string) {
    const r = await this.pool.query('SELECT * FROM fund_event WHERE stack = $1 ORDER BY block, log_index', [stack]);
    return r.rows.map((x) => ({ block: Number(x.block), logIndex: x.log_index, tx: x.tx, at: Number(x.at), name: x.name, roomId: x.room_id, player: x.player, amount: x.amount, data: x.data }));
  }
  async addFundEvents(stack: string, rows: FundEvent[]) {
    for (const e of rows) {
      await this.pool.query('INSERT INTO fund_event (stack, block, log_index, tx, at, name, room_id, player, amount, data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING',
        [stack, e.block, e.logIndex, e.tx, e.at, e.name, e.roomId, e.player, e.amount, e.data]);
    }
  }
  async fundCursor(stack: string) { const r = await this.pool.query('SELECT block FROM fund_cursor WHERE stack = $1', [stack]); return r.rows[0] ? Number(r.rows[0].block) : null; }
  async setFundCursor(stack: string, block: number) { await this.pool.query('INSERT INTO fund_cursor (stack, block) VALUES ($1,$2) ON CONFLICT (stack) DO UPDATE SET block = EXCLUDED.block', [stack, block]); }
  private promo(x: { id: string; kind: Promo['kind']; title: string; body: string; cta_label: string | null; cta_href: string | null; starts_at: Date; ends_at: Date; topup_bonus: number; discount: number; scope: Promo['scope']; ended: boolean; created_at: Date }): Promo {
    return { id: x.id, kind: x.kind, title: x.title, body: x.body, cta: x.cta_label && x.cta_href ? { label: x.cta_label, href: x.cta_href } : null, startsAt: x.starts_at, endsAt: x.ends_at, topupBonus: x.topup_bonus, discount: x.discount, scope: x.scope, ended: x.ended, createdAt: x.created_at };
  }
  async promos(o: { liveAt?: Date; limit: number }) {
    const r = o.liveAt
      ? await this.pool.query('SELECT * FROM promo WHERE NOT ended AND starts_at <= $1 AND ends_at > $1 ORDER BY created_at DESC LIMIT $2', [o.liveAt, o.limit])
      : await this.pool.query('SELECT * FROM promo ORDER BY created_at DESC LIMIT $1', [o.limit]);
    return r.rows.map((x) => this.promo(x));
  }
  async addPromo(p: Omit<Promo, 'id' | 'ended' | 'createdAt'>) {
    const r = await this.pool.query('INSERT INTO promo (id, kind, title, body, cta_label, cta_href, starts_at, ends_at, topup_bonus, discount, scope) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *',
      [newId(), p.kind, p.title, p.body, p.cta?.label ?? null, p.cta?.href ?? null, p.startsAt, p.endsAt, p.topupBonus, p.discount, p.scope]);
    return this.promo(r.rows[0]);
  }
  async updatePromo(id: string, patch: Partial<Omit<Promo, 'id' | 'kind' | 'ended' | 'createdAt'>>) {
    const col: Record<string, string> = { title: 'title', body: 'body', startsAt: 'starts_at', endsAt: 'ends_at', topupBonus: 'topup_bonus', discount: 'discount', scope: 'scope' };
    const sets: string[] = [], vals: unknown[] = [id];
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      if (k === 'cta') { const c = v as Promo['cta']; vals.push(c?.label ?? null, c?.href ?? null); sets.push(`cta_label = $${vals.length - 1}`, `cta_href = $${vals.length}`); continue; }
      if (!col[k]) continue;
      vals.push(v); sets.push(`${col[k]} = $${vals.length}`);
    }
    const r = sets.length ? await this.pool.query(`UPDATE promo SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, vals) : await this.pool.query('SELECT * FROM promo WHERE id = $1', [id]);
    return r.rows[0] ? this.promo(r.rows[0]) : null;
  }
  async endPromo(id: string) { return ((await this.pool.query('UPDATE promo SET ended = true WHERE id = $1 AND NOT ended', [id])).rowCount ?? 0) > 0; }
  async accountByHandle(handle: string) {
    const h = handle.trim().toLowerCase();
    const r = await this.pool.query('SELECT id, address, name, created_at FROM account WHERE address = $1 OR lower(name) = $1 LIMIT 1', [h]);
    return r.rows[0] ? this.acc(r.rows[0]) : null;
  }
  async findAccounts(q: string, limit: number) {
    const h = q.trim().toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`);
    if (!h) return (await this.pool.query('SELECT id, address, name, created_at FROM account ORDER BY created_at DESC LIMIT $1', [limit])).rows.map((x) => this.acc(x));
    const r = await this.pool.query("SELECT id, address, name, created_at FROM account WHERE address LIKE $1 || '%' OR lower(name) LIKE '%' || $1 || '%' ORDER BY created_at DESC LIMIT $2", [h, limit]);
    const out = r.rows.map((x) => this.acc(x));
    // most players never set a name: they go by the one made from their address (core/names), which is matched here
    if (out.length < limit && !h.startsWith('0x')) {
      const plain = q.trim().toLowerCase();
      const un = await this.pool.query('SELECT id, address, name, created_at FROM account WHERE name IS NULL ORDER BY created_at DESC');
      for (const x of un.rows) if (out.length < limit && !out.some((o) => o.id === x.id) && nameFor(x.address).toLowerCase().includes(plain)) out.push(this.acc(x));
    }
    return out;
  }
  async ledgerOf(accountId: string, limit: number) {
    const r = await this.pool.query('SELECT delta, reason, ref, created_at FROM ledger WHERE account_id = $1 ORDER BY id DESC LIMIT $2', [accountId, limit]);
    return r.rows.map((x) => ({ delta: Number(x.delta), reason: x.reason as string, ref: x.ref as string, at: x.created_at as Date }));
  }
  async hasLedger(accountId: string, reason: string) { return (await this.pool.query('SELECT 1 FROM ledger WHERE account_id = $1 AND reason = $2 LIMIT 1', [accountId, reason])).rows.length > 0; }
  async openZpStakes() {
    const r = await this.pool.query(`SELECT s.account_id, s.ref, s.delta FROM ledger s WHERE s.reason = 'zpstake'
      AND NOT EXISTS (SELECT 1 FROM ledger c WHERE c.account_id = s.account_id AND c.ref = s.ref AND c.reason IN ('zprefund', 'zpdone'))`);
    return r.rows.map((x) => ({ accountId: x.account_id, ref: x.ref, amount: -Number(x.delta) }));
  }
  async topups(limit: number) {
    const [t, r] = await Promise.all([
      this.pool.query("SELECT count(*)::int AS n, coalesce(sum(delta),0)::bigint AS cash FROM ledger WHERE reason = 'topup'"),
      this.pool.query("SELECT l.account_id, a.address, a.name, l.delta, l.ref, l.created_at FROM ledger l JOIN account a ON a.id = l.account_id WHERE l.reason = 'topup' ORDER BY l.created_at DESC LIMIT $1", [limit]),
    ]);
    return { count: t.rows[0].n, cash: Number(t.rows[0].cash), recent: r.rows.map((x) => ({ accountId: x.account_id, address: x.address, name: x.name, cash: Number(x.delta), tx: x.ref, at: x.created_at })) };
  }
  async addRoundSeats(rows: RoundSeat[]) {
    for (const x of rows) await this.pool.query('INSERT INTO round_seat (account_id, code, status, kills, escaped) VALUES ($1,$2,$3,$4,$5)', [x.accountId, x.code, x.status, x.kills, x.escaped]);
  }
  async roomsSince(since: Date) {
    const r = await this.pool.query('SELECT count(DISTINCT code)::int AS rounds, count(*) FILTER (WHERE escaped)::int AS escapes FROM round_seat WHERE created_at >= $1', [since]);
    return { rounds: r.rows[0].rounds as number, escapes: r.rows[0].escapes as number };
  }
  async touchSeen(accountId: string, at: Date) {
    await this.pool.query('UPDATE account SET last_seen = $2 WHERE id = $1', [accountId, at]);
  }
  async seenSince(ids: string[], since: Date) {
    if (!ids.length) return [];
    const r = await this.pool.query('SELECT id FROM account WHERE id = ANY($1::text[]) AND last_seen >= $2', [ids, since]);
    return r.rows.map((x) => x.id as string);
  }
  async bestEver(): Promise<BestRun[]> {
    const r = await this.pool.query(
      `SELECT DISTINCT ON (r.account_id) r.id, r.account_id, a.name, a.address, r.night, r.score, r.outcome, r.chapter, r.seconds_left, r.kills, r.stats, r.created_at
         FROM run r JOIN account a ON a.id = r.account_id
        WHERE r.replay_ok
        ORDER BY r.account_id, r.score DESC, r.created_at`);
    return r.rows.map((x) => ({ runId: x.id, accountId: x.account_id, name: x.name, address: x.address, night: Number(x.night), score: x.score, outcome: x.outcome, chapter: x.chapter, secondsLeft: x.seconds_left, kills: x.kills, stats: x.stats ? JSON.parse(x.stats) : null, createdAt: x.created_at }));
  }
  async allTime(top: number): Promise<AllTime> {
    const [n, t] = await Promise.all([
      this.pool.query(`SELECT
        (SELECT count(*)::int FROM (SELECT account_id FROM run WHERE replay_ok UNION SELECT account_id FROM round_seat) x) AS players,
        (SELECT count(*)::int FROM round_seat WHERE escaped) AS escapes`),
      this.pool.query(
        `SELECT a.name, a.address, b.score FROM (SELECT account_id, max(score)::int AS score FROM run WHERE replay_ok GROUP BY account_id) b
           JOIN account a ON a.id = b.account_id ORDER BY b.score DESC, a.created_at LIMIT $1`, [top]),
    ]);
    return { players: n.rows[0].players, escapes: n.rows[0].escapes, top: t.rows.map((x) => ({ name: x.name, address: x.address, score: x.score })) };
  }
  async roomTotals(days: number): Promise<RoomRow[]> {
    const r = await this.pool.query(
      `SELECT s.account_id, a.name, a.address, count(*)::int AS rounds, count(*) FILTER (WHERE s.escaped)::int AS escapes, sum(s.kills)::int AS kills
         FROM round_seat s JOIN account a ON a.id = s.account_id
        WHERE s.created_at > now() - ($1 || ' days')::interval GROUP BY s.account_id, a.name, a.address`, [String(days)]);
    return r.rows.map((x) => ({ accountId: x.account_id, name: x.name, address: x.address, rounds: x.rounds, escapes: x.escapes, kills: x.kills }));
  }
  async lastSelf(accountId: string, chapter: number) {
    const r = await this.pool.query('SELECT chapter, x, y, weapon FROM last_self WHERE account_id = $1 AND chapter = $2', [accountId, chapter]);
    return r.rows[0] ?? null;
  }
  async setLastSelf(accountId: string, rec: LastSelfRecord | null, chapter: number) {
    if (!rec) { await this.pool.query('DELETE FROM last_self WHERE account_id = $1 AND chapter = $2', [accountId, chapter]); return; }
    await this.pool.query('INSERT INTO last_self (account_id, chapter, x, y, weapon) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (account_id, chapter) DO UPDATE SET x = EXCLUDED.x, y = EXCLUDED.y, weapon = EXCLUDED.weapon', [accountId, chapter, rec.x, rec.y, rec.weapon]);
  }
  async bank(accountId: string): Promise<Bank> {
    const [a, o] = await Promise.all([
      this.pool.query('SELECT cash, loadouts FROM account WHERE id = $1', [accountId]),
      this.pool.query('SELECT item, level FROM owned WHERE account_id = $1', [accountId]),
    ]);
    const row = a.rows[0];
    return { cash: Number(row?.cash ?? 0), owned: ownedFrom(o.rows.map((x) => [x.item, x.level])), loadouts: row?.loadouts ? JSON.parse(row.loadouts) : null };
  }
  /** Cash moves inside a transaction with its ledger row (the row's unique key makes a repeat a no-op). */
  private async move(c: pg.PoolClient, accountId: string, delta: number, reason: string, ref: string, allowDebt: boolean) {
    const u = await c.query(`UPDATE account SET cash = cash + $2 WHERE id = $1 ${allowDebt || delta >= 0 ? '' : 'AND cash + $2 >= 0'} RETURNING cash`, [accountId, delta]);
    if (!u.rows[0]) return { ok: false, cash: Number((await c.query('SELECT cash FROM account WHERE id = $1', [accountId])).rows[0]?.cash ?? 0) };
    const cash = Number(u.rows[0].cash);
    const l = await c.query('INSERT INTO ledger (account_id, delta, reason, ref, cash_after) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (account_id, reason, ref) DO NOTHING', [accountId, delta, reason, ref, cash]);
    if (!l.rowCount) return null; // a repeat: undo
    return { ok: true, cash };
  }
  private sponsorRow(x: Record<string, unknown>): SponsorPool {
    return {
      id: x.id as string, sponsor: x.sponsor as string, title: x.title as string, url: (x.url as string | null) ?? null, symbol: x.symbol as SponsorPool['symbol'],
      totalCents: Number(x.total_cents), mode: x.mode as SponsorMode, boxes: Number(x.boxes), minCents: Number(x.min_cents), maxCents: Number(x.max_cents),
      dailyCapCents: Number(x.daily_cap_cents), board: x.board as string, shares: JSON.parse(x.shares as string) as number[], startsAt: x.starts_at as Date, endsAt: x.ends_at as Date,
      ended: x.ended as boolean, settledAt: (x.settled_at as Date | null) ?? null, createdAt: x.created_at as Date, paidCents: Number(x.paid ?? 0), winners: Number(x.winners ?? 0),
    };
  }
  private static POOL_SELECT = `SELECT p.*, COALESCE(w.paid, 0) AS paid, COALESCE(w.winners, 0) AS winners FROM sponsor_pool p
    LEFT JOIN (SELECT pool_id, SUM(cents) AS paid, COUNT(DISTINCT account_id) AS winners FROM sponsor_win GROUP BY pool_id) w ON w.pool_id = p.id`;
  async sponsorPools(o: { liveAt?: Date; limit: number }) {
    const r = o.liveAt
      ? await this.pool.query(`${PgStore.POOL_SELECT} WHERE NOT p.ended AND p.starts_at <= $1 AND p.ends_at > $1 ORDER BY p.created_at DESC LIMIT $2`, [o.liveAt, o.limit])
      : await this.pool.query(`${PgStore.POOL_SELECT} ORDER BY p.created_at DESC LIMIT $1`, [o.limit]);
    return r.rows.map((x) => this.sponsorRow(x));
  }
  private async poolById(id: string) { const r = await this.pool.query(`${PgStore.POOL_SELECT} WHERE p.id = $1`, [id]); return r.rows[0] ? this.sponsorRow(r.rows[0]) : null; }
  async addSponsorPool(p: NewSponsorPool) {
    const id = newId();
    await this.pool.query('INSERT INTO sponsor_pool (id, sponsor, title, url, symbol, total_cents, mode, boxes, min_cents, max_cents, daily_cap_cents, board, shares, starts_at, ends_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
      [id, p.sponsor, p.title, p.url, p.symbol, p.totalCents, p.mode, p.boxes, p.minCents, p.maxCents, p.dailyCapCents, p.board, JSON.stringify(p.shares), p.startsAt, p.endsAt]);
    return (await this.poolById(id))!;
  }
  async updateSponsorPool(id: string, patch: SponsorPatch) {
    const col: Record<string, string> = { sponsor: 'sponsor', title: 'title', url: 'url', totalCents: 'total_cents', boxes: 'boxes', minCents: 'min_cents', maxCents: 'max_cents', dailyCapCents: 'daily_cap_cents', shares: 'shares', startsAt: 'starts_at', endsAt: 'ends_at' };
    const sets: string[] = [], vals: unknown[] = [id];
    for (const [k, v] of Object.entries(patch)) { if (v === undefined || !col[k]) continue; vals.push(k === 'shares' ? JSON.stringify(v) : v); sets.push(`${col[k]} = $${vals.length}`); }
    if (sets.length) await this.pool.query(`UPDATE sponsor_pool SET ${sets.join(', ')} WHERE id = $1`, vals);
    return this.poolById(id);
  }
  async endSponsorPool(id: string) { return ((await this.pool.query('UPDATE sponsor_pool SET ended = true WHERE id = $1 AND NOT ended', [id])).rowCount ?? 0) > 0; }
  async markSponsorSettled(id: string) { return ((await this.pool.query('UPDATE sponsor_pool SET settled_at = now() WHERE id = $1 AND settled_at IS NULL', [id])).rowCount ?? 0) > 0; }
  async awardSponsor(w: { poolId: string; accountId: string; want: number; kind: 'box' | 'ladder'; ref: string; capCents?: number; since?: Date }) {
    return this.tx(async (c) => {
      const p = await c.query('SELECT total_cents FROM sponsor_pool WHERE id = $1 FOR UPDATE', [w.poolId]); // one award at a time per pool: never past its total
      if (!p.rows[0]) return null;
      if ((await c.query('SELECT 1 FROM sponsor_win WHERE pool_id = $1 AND ref = $2', [w.poolId, w.ref])).rows.length) return null;
      const paid = Number((await c.query('SELECT COALESCE(SUM(cents), 0) AS s FROM sponsor_win WHERE pool_id = $1', [w.poolId])).rows[0].s);
      const used = w.capCents === undefined ? 0 : Number((await c.query('SELECT COALESCE(SUM(cents), 0) AS s FROM sponsor_win WHERE pool_id = $1 AND account_id = $2 AND created_at >= $3', [w.poolId, w.accountId, w.since ?? new Date(0)])).rows[0].s);
      const cents = Math.floor(Math.min(w.want, Number(p.rows[0].total_cents) - paid, w.capCents === undefined ? Infinity : w.capCents - used));
      if (cents <= 0) return null;
      await c.query('INSERT INTO sponsor_win (id, pool_id, account_id, cents, kind, ref) VALUES ($1,$2,$3,$4,$5,$6)', [newId(), w.poolId, w.accountId, cents, w.kind, w.ref]);
      return cents;
    }, 0);
  }
  async sponsorWins(o: { poolId?: string; accountId?: string; limit: number }) {
    const r = await this.pool.query(`SELECT w.*, p.sponsor, p.symbol, a.name, a.address FROM sponsor_win w JOIN sponsor_pool p ON p.id = w.pool_id JOIN account a ON a.id = w.account_id
      WHERE ($1::text IS NULL OR w.pool_id = $1) AND ($2::text IS NULL OR w.account_id = $2) ORDER BY w.created_at DESC LIMIT $3`, [o.poolId ?? null, o.accountId ?? null, o.limit]);
    return r.rows.map((x) => ({ id: x.id, poolId: x.pool_id, accountId: x.account_id, cents: Number(x.cents), kind: x.kind, ref: x.ref, at: x.created_at, sponsor: x.sponsor, symbol: x.symbol, name: x.name, address: x.address }));
  }
  async sponsorBalance(accountId: string) {
    const r = await this.pool.query('SELECT p.symbol, SUM(w.cents) AS cents FROM sponsor_win w JOIN sponsor_pool p ON p.id = w.pool_id WHERE w.account_id = $1 GROUP BY p.symbol', [accountId]);
    return r.rows.map((x) => ({ symbol: x.symbol as string, cents: Number(x.cents) }));
  }
  async sponsorOwed() {
    const r = await this.pool.query('SELECT p.symbol, SUM(w.cents) AS cents, COUNT(DISTINCT w.account_id) AS players FROM sponsor_win w JOIN sponsor_pool p ON p.id = w.pool_id GROUP BY p.symbol');
    return r.rows.map((x) => ({ symbol: x.symbol as string, cents: Number(x.cents), players: Number(x.players) }));
  }
  private async tx<T, F>(f: (c: pg.PoolClient) => Promise<T | null>, fallback: F): Promise<T | F> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const out = await f(c);
      if (out === null) { await c.query('ROLLBACK'); return fallback; }
      await c.query('COMMIT');
      return out;
    } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
  async ledger(accountId: string, delta: number, reason: string, ref: string, allowDebt = false) {
    const r = await this.tx(async (c) => { const m = await this.move(c, accountId, delta, reason, ref, allowDebt); return m?.ok ? m : null; }, null);
    if (r) return r;
    const cur = await this.pool.query('SELECT cash FROM account WHERE id = $1', [accountId]);
    return { ok: false, cash: Number(cur.rows[0]?.cash ?? 0) };
  }
  async purchase(accountId: string, item: string, level: number, price: number, ref: string) {
    return this.tx(async (c) => {
      const r = await this.move(c, accountId, -price, 'buy', ref, false);
      if (!r?.ok) return null;
      await c.query('INSERT INTO owned (account_id, item, level) VALUES ($1,$2,$3) ON CONFLICT (account_id, item) DO UPDATE SET level = GREATEST(owned.level, EXCLUDED.level)', [accountId, item, level]);
      return true;
    }, false);
  }
  async earnedSince(accountId: string, since: Date) {
    const r = await this.pool.query('SELECT COALESCE(sum(delta), 0)::bigint AS n FROM ledger WHERE account_id = $1 AND reason = ANY($2) AND created_at >= $3', [accountId, EARN_REASONS, since]);
    return Number(r.rows[0].n);
  }
  async setLoadouts(accountId: string, l: Loadouts) { await this.pool.query('UPDATE account SET loadouts = $2 WHERE id = $1', [accountId, JSON.stringify(l)]); }
  private loanRow = (x: { id: string; item: string; fee: number; status: Loan['status']; created_at: Date; due_at: Date; lender_id: string | null; listing_id: string | null }): Loan =>
    ({ id: x.id, item: x.item, fee: x.fee, status: x.status, createdAt: x.created_at, dueAt: x.due_at, lenderId: x.lender_id, listingId: x.listing_id });
  async loansActive(accountId: string) {
    const r = await this.pool.query("SELECT id, item, fee, status, created_at, due_at, lender_id, listing_id FROM loan WHERE account_id = $1 AND status = 'active' ORDER BY created_at", [accountId]);
    return r.rows.map(this.loanRow);
  }
  async loanById(id: string) {
    const r = await this.pool.query('SELECT id, account_id, item, fee, status, created_at, due_at, lender_id, listing_id FROM loan WHERE id = $1', [id]);
    return r.rows[0] ? { ...this.loanRow(r.rows[0]), accountId: r.rows[0].account_id as string } : null;
  }
  async addLoan(n: NewLoan) {
    const r = await this.pool.query("INSERT INTO loan (id, account_id, item, fee, status, due_at, lender_id, listing_id) VALUES ($1,$2,$3,$4,'active',$5,$6,$7) RETURNING created_at",
      [n.id, n.accountId, n.item, n.fee, n.dueAt, n.lenderId ?? null, n.listingId ?? null]);
    return { id: n.id, item: n.item, fee: n.fee, status: 'active' as const, createdAt: r.rows[0].created_at, dueAt: n.dueAt, lenderId: n.lenderId ?? null, listingId: n.listingId ?? null };
  }
  async closeLoan(id: string, status: 'used' | 'returned' | 'expired') { return ((await this.pool.query("UPDATE loan SET status = $2 WHERE id = $1 AND status = 'active'", [id, status])).rowCount ?? 0) > 0; }
  private listingRow = (x: { id: string; owner_id: string; item: string; rate: number; status: Listing['status']; loan_id: string | null; created_at: Date }): Listing =>
    ({ id: x.id, ownerId: x.owner_id, item: x.item, rate: x.rate, status: x.status, loanId: x.loan_id, createdAt: x.created_at });
  async listingsOf(ownerId: string) {
    return (await this.pool.query("SELECT * FROM listing WHERE owner_id = $1 AND status <> 'withdrawn' ORDER BY created_at", [ownerId])).rows.map(this.listingRow);
  }
  async openListings() {
    const r = await this.pool.query("SELECT l.*, a.name AS owner_name, a.address AS owner_address FROM listing l JOIN account a ON a.id = l.owner_id WHERE l.status = 'open' ORDER BY l.created_at LIMIT 500");
    return r.rows.map((x) => ({ ...this.listingRow(x), ownerName: x.owner_name as string | null, ownerAddress: x.owner_address as string }));
  }
  async addListing(ownerId: string, item: string, rate: number) {
    const id = newId();
    const r = await this.pool.query("INSERT INTO listing (id, owner_id, item, rate, status) VALUES ($1,$2,$3,$4,'open') RETURNING *", [id, ownerId, item, rate]);
    return this.listingRow(r.rows[0]);
  }
  async listingById(id: string) { const r = await this.pool.query('SELECT * FROM listing WHERE id = $1', [id]); return r.rows[0] ? this.listingRow(r.rows[0]) : null; }
  async takeListing(id: string, loanId: string) { return ((await this.pool.query("UPDATE listing SET status = 'lent', loan_id = $2 WHERE id = $1 AND status = 'open'", [id, loanId])).rowCount ?? 0) > 0; }
  async reopenListing(id: string) { await this.pool.query("UPDATE listing SET status = 'open', loan_id = NULL WHERE id = $1 AND status = 'lent'", [id]); }
  async withdrawListing(id: string) { return ((await this.pool.query("UPDATE listing SET status = 'withdrawn' WHERE id = $1 AND status = 'open'", [id])).rowCount ?? 0) > 0; }
  async ghost(runId: string) {
    const r = await this.pool.query('SELECT r.id, r.account_id, a.name, a.address, r.night, r.score, r.outcome, r.chapter, r.track FROM run r JOIN account a ON a.id = r.account_id WHERE r.id = $1 AND r.replay_ok AND r.track IS NOT NULL', [runId]);
    const x = r.rows[0];
    return x ? { runId: x.id, accountId: x.account_id, name: x.name, address: x.address, night: Number(x.night), score: x.score, outcome: x.outcome, chapter: x.chapter, track: x.track } : null;
  }
  private check(x: { account_id: string; session_id: string | null; status: VerifyStatus; labels: string; event_at: Date; updated_at: Date }): Verification {
    return { accountId: x.account_id, sessionId: x.session_id, status: x.status, labels: JSON.parse(x.labels), eventAt: x.event_at, updatedAt: x.updated_at };
  }
  async verification(accountId: string) {
    const r = await this.pool.query('SELECT * FROM verification WHERE account_id = $1', [accountId]);
    return r.rows[0] ? this.check(r.rows[0]) : null;
  }
  async saveVerification(v: Omit<Verification, 'updatedAt'>) {
    const r = await this.pool.query(`INSERT INTO verification (account_id, session_id, status, labels, event_at) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (account_id) DO UPDATE SET session_id = EXCLUDED.session_id, status = EXCLUDED.status, labels = EXCLUDED.labels, event_at = EXCLUDED.event_at, updated_at = now()
      WHERE verification.event_at <= EXCLUDED.event_at`, [v.accountId, v.sessionId, v.status, JSON.stringify(v.labels), v.eventAt]);
    return (r.rowCount ?? 0) > 0;
  }
  async verifications(limit: number) {
    const r = await this.pool.query('SELECT v.*, a.address, a.name FROM verification v JOIN account a ON a.id = v.account_id ORDER BY v.updated_at DESC LIMIT $1', [limit]);
    return r.rows.map((x) => ({ ...this.check(x), address: x.address as string, name: x.name as string | null }));
  }
  async close() { await this.pool.end(); }
}
