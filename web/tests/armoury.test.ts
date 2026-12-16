import { describe, expect, it } from 'vitest';
import { applyLoadout, DIAMONDS_PER_ZP, earnedFor, zpForDiamonds, loadoutPoints, loadoutProblem, RANKED_POINTS, type Loadout, type Owned } from '../../core/armoury';
import { createGame, gunStats, meleeStats, sightScale, step } from '../../core/state';
import { content } from '../../core/content';
import { SURVIVORS, survivorPerks, traitOf, TRAIT_STEP, TRAITS, TRAIT_TOTAL, TRAIT_MAX, TRAIT_OF, type SurvivorId } from '../../core/survivors';
import { setHero, intro, HERO } from '../../core/story';
import { GEAR, GUNS, START_FUNDS } from '../../core/config';
import { hashState, quantize, Recorder, replay, STEP } from '../../core/replay';
import { createRng, next } from '../../core/rng';

const OWNS: Owned = { kit: ['shotgun', 'rifle', 'vest', 'helmet', 'ammo', 'bottles', 'cash', 'bat'], ups: { 'shotgun.damage': 2, 'pistol.mag': 1 } };

describe('the armoury', () => {
  it('starts a night with what you brought', () => {
    const l: Loadout = { kit: ['shotgun', 'vest', 'ammo', 'cash'], ups: { 'shotgun.damage': 2 }, hand: 'shotgun' };
    const g = createGame(5, undefined, { loadout: l });
    const a = g.arsenal;
    expect(a.owned).toEqual(['pistol', 'baton', 'shotgun']);
    expect(a.weapon).toBe('shotgun');
    expect(a.mag.shotgun).toBe(GUNS.shotgun.mag);
    expect(a.ammo.shotgun).toBe(GUNS.shotgun.ammoPack * 2); // its own pack and the belt's
    expect(a.upgrades.shotgun.damage).toBe(2);
    expect(a.gear.vest).toBe(GEAR.vest.durability);
    expect(g.player.funds).toBe(START_FUNDS + 50 + survivorPerks('sam', 0).funds); // no one picked: Sam, his supply too
    const plain = createGame(5);
    expect(plain.arsenal.owned).toEqual(['pistol', 'baton']);
    expect(plain.player.funds).toBe(START_FUNDS);
  });

  it('a magazine upgrade starts the magazine full to its new size', () => {
    const a = createGame(5, undefined, { loadout: { kit: [], ups: { 'pistol.mag': 1 } } }).arsenal;
    expect(a.mag.pistol).toBe(Math.round(GUNS.pistol.mag * 1.4));
  });

  it('refuses what is not yours, what is malformed, and a ranked loadout over budget', () => {
    expect(loadoutProblem({ kit: ['machete'], ups: {} }, OWNS, false)).toMatch(/not yours/);
    expect(loadoutProblem({ kit: ['machete'], ups: {} }, OWNS, false, ['machete'])).toBeNull(); // borrowed for the night
    expect(loadoutProblem({ kit: ['shotgun', 'shotgun'], ups: {} }, OWNS, false)).toMatch(/twice/);
    expect(loadoutProblem({ kit: ['laser'], ups: {} }, OWNS, false)).toMatch(/unknown/);
    expect(loadoutProblem({ kit: [], ups: { 'shotgun.damage': 1 } }, OWNS, false)).toMatch(/not bringing/);
    expect(loadoutProblem({ kit: ['shotgun'], ups: { 'shotgun.damage': 4 } }, OWNS, false)).toMatch(/bad level/);
    expect(loadoutProblem({ kit: ['rifle'], ups: { 'rifle.quiet': 2 } }, OWNS, false)).toMatch(/bad level/); // a suppressor is one level
    expect(loadoutProblem({ kit: ['shotgun'], ups: { 'shotgun.scope': 1 } }, OWNS, false)).toMatch(/unknown upgrade/); // no scope on a shotgun
    expect(loadoutProblem({ kit: [], ups: { 'pistol.mag': 2 } }, OWNS, false)).toMatch(/not yours/);
    expect(loadoutProblem({ kit: [], ups: { 'baton.mag': 1 } }, OWNS, false)).toMatch(/unknown upgrade/);
    expect(loadoutProblem({ kit: [], ups: {}, hand: 'rifle' }, OWNS, false)).toMatch(/in hand/);
    expect(loadoutProblem('rifle', OWNS, false)).toMatch(/not a loadout/);
    const big: Loadout = { kit: ['rifle', 'vest'], ups: {} };
    expect(loadoutPoints(big)).toBeGreaterThan(RANKED_POINTS);
    expect(loadoutProblem(big, OWNS, false)).toBeNull();
    expect(loadoutProblem(big, OWNS, true)).toMatch(/budget/);
    expect(loadoutProblem({ kit: ['shotgun', 'helmet', 'ammo'], ups: { 'pistol.mag': 1 } }, OWNS, true)).toBeNull(); // 4+2+1+1 = 8
  });

  it('a night played with a loadout replays to the same end', () => {
    const l: Loadout = { kit: ['rifle', 'vest', 'bottles'], ups: {}, hand: 'rifle' };
    const g = createGame(9, undefined, { loadout: l });
    const rec = new Recorder(9, content().version, l);
    rec.begin(0, null);
    const r = createRng(99);
    let dx = 0, dy = 0;
    for (let i = 0; i < 30 / STEP && g.phase === 'playing'; i++) {
      if (i % 40 === 0) { const a = next(r) * Math.PI * 2; dx = Math.cos(a); dy = Math.sin(a); }
      const input = quantize({ dx, dy, fire: next(r) < 0.4, throw: next(r) < 0.01 });
      step(g, input, STEP);
      rec.step(input);
    }
    const log = JSON.parse(JSON.stringify(rec.log())) as ReturnType<Recorder['log']>;
    expect(log.loadout).toEqual(l);
    expect(hashState(replay(log))).toBe(hashState(g));
    // the same inputs without the loadout are a different night
    expect(hashState(replay({ ...log, loadout: undefined }))).not.toBe(hashState(g));
  });

  it('a survivor brings their perk, at the level brought, and counts a point a level', () => {
    const plain = createGame(5).arsenal;
    expect(plain.perks).toBeUndefined();
    const zara = createGame(5, undefined, { loadout: { kit: [], ups: {}, survivor: 'zara', grit: 2 } }).arsenal;
    expect(zara.perks).toEqual(survivorPerks('zara', 2).perks);
    expect(zara.perks!.speed).toBeCloseTo(traitOf('zara', 'survive') * TRAIT_STEP.survive.speed + SURVIVORS.zara.at[2]); // her traits, the perk on top
    const rook = createGame(5, undefined, { loadout: { kit: [], ups: {}, survivor: 'rook' } }).arsenal;
    expect(gunStats(rook, 'pistol').noise).toBeLessThan(gunStats(plain, 'pistol').noise);
    const vex = createGame(5, undefined, { loadout: { kit: [], ups: {}, survivor: 'vex', grit: 3 } }).arsenal;
    expect(meleeStats(vex, 'baton').damage).toBeCloseTo(meleeStats(plain, 'baton').damage * (1 + traitOf('vex', 'fight') * TRAIT_STEP.fight.melee + 0.32));
    expect(createGame(5, undefined, { loadout: { kit: [], ups: {}, survivor: 'tayo', grit: 1 } }).player.funds).toBe(START_FUNDS + 30 + traitOf('tayo', 'supply') * TRAIT_STEP.supply.funds);
    expect(createGame(5, undefined, { loadout: { kit: [], ups: {}, survivor: 'mimi' } }).arsenal.bottles).toBe(plain.bottles + 1);
    expect(createGame(5, undefined, { loadout: { kit: [], ups: {}, survivor: 'sam' } }).arsenal.perks).toEqual(survivorPerks('sam', 0).perks); // the classic hero: traits, no perk yet
    expect(loadoutPoints({ kit: ['shotgun'], ups: {}, survivor: 'zara', grit: 3 })).toBe(7);
    const owns: Owned = { kit: [], ups: { 'sv.zara': 2 } }; // unlocked, perk level 1
    expect(loadoutProblem({ kit: [], ups: {}, survivor: 'zara', grit: 1 }, owns, false)).toBeNull();
    expect(loadoutProblem({ kit: [], ups: {}, survivor: 'zara', grit: 2 }, owns, false)).toMatch(/not yours/);
    expect(loadoutProblem({ kit: [], ups: {}, survivor: 'rook' }, owns, false)).toMatch(/not yours/);
    expect(loadoutProblem({ kit: [], ups: {}, survivor: 'ama' }, owns, false)).toBeNull(); // free
    expect(loadoutProblem({ kit: [], ups: {}, survivor: 'ghost' as never }, owns, false)).toMatch(/unknown survivor/);
  });

  it('the survivor you play takes Sam\'s name in every line', () => {
    expect(intro().lines.some((l) => l.who === HERO)).toBe(true);
    setHero('Zara');
    try {
      const lines = intro().lines;
      expect(lines.some((l) => l.who === 'Zara')).toBe(true);
      expect(lines.some((l) => l.who === HERO || /\bSam\b/.test(l.text))).toBe(false);
    } finally { setHero(HERO); }
  });

  it('pays a share of the score, half on a practice night', () => {
    expect(earnedFor(5000, true)).toBe(200);
    expect(earnedFor(5000, false)).toBe(100);
    expect(applyLoadout(createGame(1).arsenal, 10, undefined)).toBe(10);
  });

  it('banks the diamonds a night gained as ZP, half on a practice night, never what it started with', () => {
    expect(zpForDiamonds(100, true)).toBe(100 / DIAMONDS_PER_ZP);
    expect(zpForDiamonds(100, false)).toBe(100 / DIAMONDS_PER_ZP / 2);
    expect(zpForDiamonds(DIAMONDS_PER_ZP - 1, true)).toBe(0);
    expect(zpForDiamonds(-50, true)).toBe(0);
  });
});

describe('the site’s item names and loan prices', () => {
  it('the first page’s names match the catalogue and the weapon names', async () => {
    const { ITEM_NAMES } = await import('../src/site/kit');
    const { KIT } = await import('../../core/armoury');
    const { WEAPON_NAMES } = await import('../../core/config');
    for (const k of KIT) expect(ITEM_NAMES[k.id]).toBe(k.name);
    expect(ITEM_NAMES.pistol).toBe(WEAPON_NAMES.pistol);
    expect(ITEM_NAMES.baton).toBe(WEAPON_NAMES.baton);
  });
  it('a longer loan is cheaper a day, a player never asks more than the armoury, and the lender banks most of it', async () => {
    const { KIT, loanFee, lendFee, lenderCut, LEND_RATES } = await import('../../core/armoury');
    for (const k of KIT) {
      expect(loanFee(k.id, 3) / 3).toBeLessThan(loanFee(k.id, 1));
      expect(loanFee(k.id, 7) / 7).toBeLessThan(loanFee(k.id, 3) / 3 + 1e-9);
      expect(loanFee(k.id, 7)).toBeLessThan(k.price / 2); // borrowing a week is well under buying
      for (const r of LEND_RATES) for (const d of [1, 3, 7] as const) expect(lendFee(k.id, d, r)).toBeLessThanOrEqual(loanFee(k.id, d));
    }
    expect(lenderCut(100)).toBe(90);
  });
});

describe('bodies on the ground', () => {
  it('you step over a body, slowly: never through it at a run, never walled in by it', async () => {
    const { createGame, movePlayer, onBody } = await import('../../core/state');
    const walk = (withBody: boolean) => {
      const g = createGame(11);
      g.zombies.length = 0;
      const p = g.player.pos, start = { ...p };
      // a body across your path, 2 ahead, lying along y with its middle on your line
      if (withBody) g.corpses.push({ id: 9999, pos: { x: start.x + 2, y: start.y + 0.7 }, heading: Math.PI / 2 });
      let over = 0;
      for (let i = 0; i < 90; i++) {
        movePlayer(g, { dx: 1, dy: 0, fire: false, action: false, reload: false, swap: false, throw: false, light: false } as never, 1 / 60);
        if (onBody(g, p)) over++;
      }
      return { x: p.x - start.x, over };
    };
    const free = walk(false), body = walk(true);
    expect(free.x).toBeGreaterThan(4); // the street is open
    expect(body.over).toBeGreaterThan(0); // you crossed it
    expect(body.x).toBeGreaterThan(2.5); // and got past it
    expect(body.x).toBeLessThan(free.x - 0.2); // but it cost you
  });
});

describe('survivors: a bit of everything', () => {
  const ids = Object.keys(SURVIVORS) as SurvivorId[];
  it('everyone has the same points, some in every trait, the most in the one their perk grows', () => {
    for (const id of ids) {
      const pts = TRAITS.map((t) => traitOf(id, t));
      expect(pts.reduce((a, b) => a + b, 0)).toBe(TRAIT_TOTAL);
      expect(Math.min(...pts)).toBeGreaterThan(0);
      expect(Math.max(...pts)).toBeLessThanOrEqual(TRAIT_MAX);
      expect(traitOf(id, TRAIT_OF[SURVIVORS[id].perk])).toBe(Math.max(...pts));
    }
  });
  it('no two are the same shape', () => {
    expect(new Set(ids.map((id) => SURVIVORS[id].traits.join())).size).toBe(ids.length);
  });
  it('the traits reach the night: reloads, blows, noise, being seen, bites, speed, searching, diamonds', () => {
    const plain = createGame(5);
    const as = (id: SurvivorId) => createGame(5, undefined, { loadout: { kit: [], ups: {}, survivor: id } });
    const rook = as('rook'), vex = as('vex'), sam = as('sam');
    expect(gunStats(sam.arsenal, 'pistol').reload).toBeLessThan(gunStats(plain.arsenal, 'pistol').reload);
    expect(meleeStats(sam.arsenal, 'baton').damage).toBeGreaterThan(meleeStats(plain.arsenal, 'baton').damage);
    expect(meleeStats(vex.arsenal, 'baton').damage).toBeGreaterThan(meleeStats(sam.arsenal, 'baton').damage);
    expect(gunStats(rook.arsenal, 'pistol').noise).toBeLessThan(gunStats(sam.arsenal, 'pistol').noise);
    expect(sightScale(rook)).toBeLessThan(sightScale(sam));
    expect(sightScale(sam)).toBeLessThan(sightScale(plain));
    for (const id of ids) {
      const p = survivorPerks(id, 0).perks;
      for (const k of ['reload', 'melee', 'quiet', 'sight', 'bite', 'speed', 'search'] as const) expect(p[k]).toBeGreaterThan(0);
      expect(as(id).player.funds).toBeGreaterThan(plain.player.funds);
    }
  });
});
