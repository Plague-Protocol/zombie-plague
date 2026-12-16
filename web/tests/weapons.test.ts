// The bigger arsenal: new guns and melee weapons, three upgrade levels plus a suppressor and a scope, grenades and
// molotovs, boots and gloves, and what the armoury lets a loadout bring.
import { describe, expect, it } from 'vitest';
import { buy, createGame, equip, gunStats, meleeStats, playerSpeed, priceOf, step, throwCount, throwKind, type GameState } from '../../core/state';
import { command, hashState, quantize, Recorder, replay, STEP } from '../../core/replay';
import { content } from '../../core/content';
import { cellOf } from '../../core/map';
import {
  BOOTS, FIRE_SECONDS, GLOVES, GRENADE_RADIUS, GUNS, MELEE, MELEE_FALLOFF, MELEE_TIRE, UPGRADE_EFFECT, UPGRADE_MAX, WEAPON_PRICES, ZOMBIE_HEALTH, upgradesFor,
} from '../../core/config';
import { KIT, loadoutPoints, loadoutProblem, RANKED_POINTS, upgradePrice, type Owned } from '../../core/armoury';
import { ALL_WEAPONS } from '../../core/loadout';
import type { GunKind, Input, MeleeKind, Vec2, Zombie, ZombieKind } from '../../core/types';

const DT = 1 / 30;
const IDLE: Input = { dx: 0, dy: 0 };

function zombie(g: GameState, kind: ZombieKind, pos: Vec2): Zombie {
  const z: Zombie = { id: 900 + g.zombies.length, kind, pos: { ...pos }, heading: 0, speed: 0, action: 'idle', actionT: 0, cooldown: 0, health: ZOMBIE_HEALTH[kind], staggerT: 0, alertT: 0, wanderT: 99, wanderDir: { x: 0, y: 0 } };
  g.zombies.push(z);
  return z;
}
/** A quiet night on open ground, rich enough to buy anything. */
function openGame(seed = 3): GameState {
  const g = createGame(seed);
  g.zombies = [];
  g.guarded = g.tasks.map((t) => t.id);
  g.funds = 100000;
  const r = 12;
  const p = g.map.points.find((q) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (g.map.blocked[cellOf(g.map, { x: q.x + dx, y: q.y + dy })] === 1) return false;
    return true;
  })!;
  g.player.pos = { ...p };
  g.player.heading = 0;
  return g;
}

describe('the bigger arsenal', () => {
  it('sells every new weapon, which then fires or swings like its numbers say', () => {
    const g = openGame();
    for (const w of ['smg', 'hunting', 'crossbow', 'axe', 'sledge', 'chainsaw'] as const) {
      expect(priceOf(g, { kind: 'weapon', weapon: w })).toBe(WEAPON_PRICES[w]);
      expect(buy(g, { kind: 'weapon', weapon: w })).toBe(true);
      expect(g.arsenal.owned).toContain(w);
      expect(priceOf(g, { kind: 'weapon', weapon: w })).toBeNull();
    }
    expect(ALL_WEAPONS).toHaveLength(Object.keys(GUNS).length + Object.keys(MELEE).length);
    // a hunting rifle shot drops a walker standing far off down the line of fire
    equip(g, 'hunting');
    for (let i = 0; i < 15; i++) step(g, IDLE, DT); // the swap takes a moment
    const z = zombie(g, 'walker', { x: g.player.pos.x + 9, y: g.player.pos.y });
    step(g, { dx: 0, dy: 0, fire: true }, DT);
    expect(z.action === 'dead' || z.kind === 'crawler').toBe(true);
    // the crossbow is silent: a walker close by does not hear it
    equip(g, 'crossbow');
    for (let i = 0; i < 30; i++) step(g, IDLE, DT);
    const ear = zombie(g, 'walker', { x: g.player.pos.x - 6, y: g.player.pos.y });
    g.player.heading = 0;
    step(g, { dx: 0, dy: 0, fire: true }, DT);
    expect(ear.alertT).toBe(0);
    expect(g.arsenal.mag.crossbow).toBe(0); // one bolt, then a reload
  });

  it('six bunched in front of a fully upgraded bat is a fight, not a mow: the swing spends itself, they still bite, arms tire', () => {
    const g = openGame();
    buy(g, { kind: 'weapon', weapon: 'bat' });
    for (let i = 0; i < 3; i++) buy(g, { kind: 'upgrade', weapon: 'bat', upgrade: 'damage' });
    equip(g, 'bat');
    for (let i = 0; i < 20; i++) step(g, IDLE, DT);
    const p = g.player.pos;
    const ring = Array.from({ length: 6 }, (_, k) => zombie(g, 'walker', { x: p.x + 1.6 + (k % 2) * 0.7, y: p.y + (Math.floor(k / 2) - 1) * 0.8 })); // bunched in front
    for (const z of ring) z.alertT = 99;
    const health = g.player.health;
    let swings = 0, last = g.arsenal.swing;
    const dead = () => ring.filter((z) => z.action === 'dead').length;
    let afterTwo = -1;
    for (let i = 0; i < 30 * 20 && dead() < 6 && g.phase === 'playing'; i++) {
      step(g, { dx: 0, dy: 0, fire: true }, DT);
      if (g.arsenal.swing !== last) { last = g.arsenal.swing; swings++; if (swings === 2) afterTwo = dead(); }
    }
    expect(afterTwo).toBeLessThanOrEqual(2); // was all six, untouched: three one-shot per swing
    expect(g.player.health).toBeLessThan(health); // no stun-lock: some of them got their bites in
    expect(swings).toBeGreaterThanOrEqual(5);
  });

  it('quick swings in a row tire you; a breather and they are fresh again', () => {
    const g = openGame();
    equip(g, 'baton');
    for (let i = 0; i < 20; i++) step(g, IDLE, DT);
    const gap = () => { const t0 = g.arsenal.swing; let n = 0; while (g.arsenal.swing === t0) { step(g, { dx: 0, dy: 0, fire: true }, DT); n++; } return n; };
    gap();
    const fresh = gap();
    for (let i = 0; i < 6; i++) gap();
    expect(gap()).toBeGreaterThan(fresh); // heavier arms
    for (let i = 0; i < 30 * 8; i++) step(g, IDLE, DT);
    expect(g.arsenal.tire ?? 0).toBe(0);
  });

  it('the chainsaw cuts fast and loud, the sledgehammer shoves them far', () => {
    const g = openGame();
    buy(g, { kind: 'weapon', weapon: 'chainsaw' });
    buy(g, { kind: 'weapon', weapon: 'sledge' });
    equip(g, 'chainsaw');
    const ear = zombie(g, 'walker', { x: g.player.pos.x - 15, y: g.player.pos.y }); // behind you, out of sight
    const z = zombie(g, 'walker', { x: g.player.pos.x + 1.5, y: g.player.pos.y });
    for (let i = 0; i < 20 && z.action !== 'dead'; i++) step(g, { dx: 0, dy: 0, fire: true }, DT);
    expect(z.action).toBe('dead');
    expect(ear.alertT).toBeGreaterThan(0);
    equip(g, 'sledge');
    for (let i = 0; i < 40; i++) step(g, IDLE, DT);
    const big = zombie(g, 'lasher', { x: g.player.pos.x + 1.5, y: g.player.pos.y });
    const x0 = big.pos.x;
    step(g, { dx: 0, dy: 0, fire: true }, DT);
    expect(big.pos.x - x0).toBeGreaterThan(MELEE.sledge.knock * 0.9);
  });

  it('three levels of upgrades, a suppressor and a scope', () => {
    const g = openGame();
    buy(g, { kind: 'weapon', weapon: 'rifle' });
    const before = gunStats(g.arsenal, 'rifle');
    for (let i = 0; i < 3; i++) expect(buy(g, { kind: 'upgrade', weapon: 'rifle', upgrade: 'damage' })).toBe(true);
    expect(priceOf(g, { kind: 'upgrade', weapon: 'rifle', upgrade: 'damage' })).toBeNull();
    expect(gunStats(g.arsenal, 'rifle').damage).toBeCloseTo(before.damage * (1 + 3 * UPGRADE_EFFECT.damage));
    expect(buy(g, { kind: 'upgrade', weapon: 'rifle', upgrade: 'quiet' })).toBe(true);
    expect(buy(g, { kind: 'upgrade', weapon: 'rifle', upgrade: 'quiet' })).toBe(false); // one level
    expect(buy(g, { kind: 'upgrade', weapon: 'rifle', upgrade: 'scope' })).toBe(true);
    const after = gunStats(g.arsenal, 'rifle');
    expect(after.noise).toBeCloseTo(before.noise * (1 - UPGRADE_EFFECT.quiet));
    expect(after.range).toBeCloseTo(before.range * (1 + UPGRADE_EFFECT.scope));
    expect(after.spread).toBeLessThan(before.spread);
    // melee takes damage and a grip (the chainsaw damage only); a crossbow takes no suppressor, a shotgun no scope
    expect(upgradesFor('machete')).toEqual(['damage', 'grip']);
    expect(upgradesFor('chainsaw')).toEqual(['damage']);
    expect(upgradesFor('flamer')).toEqual(['damage', 'mag', 'reload']);
    expect(upgradesFor('crossbow')).not.toContain('quiet');
    expect(upgradesFor('shotgun')).not.toContain('scope');
    expect(priceOf(g, { kind: 'upgrade', weapon: 'pistol', upgrade: 'scope' })).not.toBeNull();
    buy(g, { kind: 'weapon', weapon: 'shotgun' });
    expect(priceOf(g, { kind: 'upgrade', weapon: 'shotgun', upgrade: 'scope' })).toBeNull();
  });

  it('a grenade tears apart what is near where it lands; what is far is only drawn', () => {
    const g = openGame();
    expect(throwKind(g.arsenal)).toBe('bottle');
    buy(g, { kind: 'grenade' });
    expect(throwKind(g.arsenal)).toBe('grenade'); // just bought: in hand to throw
    const near = [0, 1, 2].map((k) => zombie(g, 'walker', { x: g.player.pos.x + 11 + (k - 1) * 1.2, y: g.player.pos.y + (k - 1) }));
    const far = zombie(g, 'walker', { x: g.player.pos.x + 11 + GRENADE_RADIUS + 6, y: g.player.pos.y });
    near.forEach((z) => { z.wanderT = 99; });
    step(g, { dx: 0, dy: 0, throw: true }, DT);
    for (let i = 0; i < 30; i++) step(g, IDLE, DT);
    expect(g.events.length).toBeGreaterThanOrEqual(0);
    for (const z of near) expect(z.action === 'dead' || z.kind === 'crawler').toBe(true);
    expect(far.action).not.toBe('dead');
    expect(throwCount(g.arsenal, 'grenade')).toBe(0);
    expect(throwKind(g.arsenal)).toBe('bottle'); // none left: back to bottles
  });

  it('a molotov leaves a fire that burns what walks into it, then goes out', () => {
    const g = openGame();
    buy(g, { kind: 'molotov' });
    expect(throwCount(g.arsenal, 'molotov')).toBe(2);
    const z = zombie(g, 'walker', { x: g.player.pos.x + 11, y: g.player.pos.y });
    step(g, { dx: 0, dy: 0, throw: true }, DT);
    for (let i = 0; i < 25; i++) step(g, IDLE, DT);
    expect(g.fires).toHaveLength(1);
    for (let i = 0; i < 60 && z.action !== 'dead'; i++) { z.pos = { ...g.fires[0]!.pos }; step(g, IDLE, DT); }
    expect(z.action).toBe('dead');
    for (let i = 0; i < Math.ceil(FIRE_SECONDS / DT) + 2; i++) step(g, IDLE, DT);
    expect(g.fires).toHaveLength(0);
  });

  it('the Throw button can be pointed at what you carry, and it is written into the replay', () => {
    const g = openGame();
    buy(g, { kind: 'grenade' });
    expect(command(g, { t: 'throwable', kind: 'bottle' })).toBe(true);
    expect(throwKind(g.arsenal)).toBe('bottle');
    expect(command(g, { t: 'throwable', kind: 'molotov' })).toBe(false); // none of those
    expect(throwKind(g.arsenal)).toBe('bottle');
  });

  it('boots and gloves', () => {
    const g = openGame();
    const start = { ...g.player.pos };
    const speed = () => { g.player.pos = { ...start }; g.player.vel = { x: 0, y: 0 }; for (let i = 0; i < 20; i++) step(g, { dx: 1, dy: 0 }, DT); return playerSpeed(g); };
    const plain = speed();
    expect(plain).toBeGreaterThan(1);
    expect(buy(g, { kind: 'boots' })).toBe(true);
    expect(priceOf(g, { kind: 'boots' })).toBeNull();
    expect(speed()).toBeCloseTo(plain * (1 + BOOTS.speed), 1);
    const swing = meleeStats(g.arsenal, 'baton').interval, reload = gunStats(g.arsenal, 'pistol').reload;
    expect(buy(g, { kind: 'gloves' })).toBe(true);
    expect(meleeStats(g.arsenal, 'baton').interval).toBeCloseTo(swing * (1 - GLOVES.swing));
    expect(gunStats(g.arsenal, 'pistol').reload).toBeCloseTo(reload * (1 - GLOVES.reload));
  });

  it('a night with the new things in it replays to the same end', () => {
    const night = 77;
    const l = { kit: ['smg', 'chainsaw', 'grenades', 'molotovs', 'boots', 'gloves'] as never[], ups: { 'smg.quiet': 1, 'smg.damage': 3 }, hand: 'smg' as const };
    const g = createGame(night, undefined, { loadout: l });
    expect(g.arsenal.owned).toEqual(expect.arrayContaining(['smg', 'chainsaw']));
    expect(throwCount(g.arsenal, 'grenade')).toBe(2);
    expect(g.arsenal.boots && g.arsenal.gloves).toBe(true);
    const rec = new Recorder(night, content().version, l);
    rec.begin(0, null);
    for (let i = 0; i < 900 && g.phase === 'playing'; i++) {
      const input = quantize({ dx: Math.sin(i / 40), dy: Math.cos(i / 55), fire: i % 7 < 3, throw: i % 200 === 50, swap: i === 400 });
      if (i === 300) { const c = { t: 'throwable', kind: 'molotov' } as const; rec.command(c); command(g, c); }
      step(g, input, STEP);
      rec.step(input);
    }
    expect(g.arsenal.molotovs).toBeLessThan(2); // one went
    const log = JSON.parse(JSON.stringify(rec.log())) as ReturnType<Recorder['log']>;
    expect(hashState(replay(log))).toBe(hashState(g));
  });
});

describe('revolver, flamethrower, katana and the grip', () => {
  it('the flamethrower burns through the whole line in front of you, and they keep burning after', () => {
    const g = openGame();
    expect(buy(g, { kind: 'weapon', weapon: 'flamer' })).toBe(true);
    equip(g, 'flamer');
    for (let i = 0; i < 20; i++) step(g, IDLE, DT);
    const p = g.player.pos;
    const line = [2.5, 4, 5.5].map((dx) => zombie(g, 'walker', { x: p.x + dx, y: p.y }));
    g.player.heading = 0;
    for (let i = 0; i < 3; i++) step(g, { dx: 0, dy: 0, fire: true }, DT * 3);
    for (const z of line) {
      expect(z.health, 'every one in the line is hit').toBeLessThan(ZOMBIE_HEALTH.walker);
      expect(z.burnT ?? 0, 'and set alight').toBeGreaterThan(0);
    }
    // stop firing: the burning goes on taking their health
    const before = line.map((z) => z.health);
    for (let i = 0; i < 10; i++) step(g, IDLE, DT);
    line.forEach((z, i) => expect(z.action === 'dead' || z.health < before[i]!).toBe(true));
    // the fire never just takes the legs off (that is for bullets)
    expect(g.zombies.some((z) => z.kind === 'crawler')).toBe(false);
  });

  it('the revolver drops a walker with one round and holds six', () => {
    const g = openGame();
    expect(buy(g, { kind: 'weapon', weapon: 'revolver' })).toBe(true);
    expect(g.arsenal.mag.revolver).toBe(GUNS.revolver.mag);
    equip(g, 'revolver');
    for (let i = 0; i < 20; i++) step(g, IDLE, DT);
    const z = zombie(g, 'runner', { x: g.player.pos.x + 6, y: g.player.pos.y });
    step(g, { dx: 0, dy: 0, fire: true }, DT);
    expect(z.action).toBe('dead');
    expect(g.arsenal.mag.revolver).toBe(GUNS.revolver.mag - 1);
  });

  it('a fully upgraded pistol drops a walker with one round, near or far, every time; a bare one takes two', () => {
    const shoot = (levels: number, dist: number, seed: number): boolean => {
      const g = openGame(seed);
      for (let i = 0; i < levels; i++) expect(buy(g, { kind: 'upgrade', weapon: 'pistol', upgrade: 'damage' })).toBe(true);
      equip(g, 'pistol');
      for (let i = 0; i < 20; i++) step(g, IDLE, DT);
      const z = zombie(g, 'walker', { x: g.player.pos.x + dist, y: g.player.pos.y });
      step(g, { dx: 0, dy: 0, fire: true }, DT);
      return z.action === 'dead';
    };
    for (let seed = 1; seed <= 12; seed++) {
      expect(shoot(3, 5, seed)).toBe(true);
      expect(shoot(3, 16, seed)).toBe(true); // past FAR_SHARE of its range
      expect(shoot(0, 5, seed)).toBe(false);
    }
  });

  it('a grip makes swings quicker, level by level, and the katana out-cuts the machete', () => {
    const g = openGame();
    buy(g, { kind: 'weapon', weapon: 'katana' });
    const base = meleeStats(g.arsenal, 'katana').interval;
    for (let i = 1; i <= UPGRADE_MAX.grip; i++) {
      expect(buy(g, { kind: 'upgrade', weapon: 'katana', upgrade: 'grip' })).toBe(true);
      expect(meleeStats(g.arsenal, 'katana').interval).toBeCloseTo(base * (1 - UPGRADE_EFFECT.grip * i));
    }
    expect(buy(g, { kind: 'upgrade', weapon: 'katana', upgrade: 'grip' })).toBe(false);
    expect(MELEE.katana.damage / MELEE.katana.interval).toBeGreaterThan(MELEE.machete.damage / MELEE.machete.interval);
  });

  it('a night with the new weapons replays to the same end', () => {
    const night = 91;
    const l = { kit: ['flamer', 'katana', 'revolver'] as never[], ups: { 'katana.grip': 2, 'flamer.mag': 1 }, hand: 'flamer' as const };
    const g = createGame(night, undefined, { loadout: l });
    expect(g.arsenal.owned).toEqual(expect.arrayContaining(['flamer', 'katana', 'revolver']));
    const rec = new Recorder(night, content().version, l);
    rec.begin(0, null);
    for (let i = 0; i < 900 && g.phase === 'playing'; i++) {
      const input = quantize({ dx: Math.sin(i / 40), dy: Math.cos(i / 55), fire: i % 5 < 3, swap: i === 300 || i === 600 });
      if (i === 450) { const c = { t: 'equip', weapon: 'katana' } as const; rec.command(c); command(g, c); }
      step(g, input, STEP);
      rec.step(input);
    }
    const log = JSON.parse(JSON.stringify(rec.log())) as ReturnType<Recorder['log']>;
    expect(hashState(replay(log))).toBe(hashState(g));
  });
});

describe('the armoury catalogue', () => {
  it('every new item has a price and a place in the ranked budget', () => {
    for (const id of ['smg', 'hunting', 'crossbow', 'axe', 'sledge', 'chainsaw', 'revolver', 'katana', 'flamer', 'boots', 'gloves', 'grenades', 'molotovs'] as const) {
      const k = KIT.find((x) => x.id === id)!;
      expect(k, id).toBeDefined();
      expect(k.price).toBeGreaterThan(0);
      expect(k.points).toBeGreaterThan(0);
      expect(k.points).toBeLessThanOrEqual(RANKED_POINTS);
    }
    const owned: Owned = { kit: ['chainsaw', 'hunting', 'smg'], ups: { 'smg.scope': 1, 'smg.damage': 3 } };
    expect(loadoutProblem({ kit: ['chainsaw', 'hunting'], ups: {} }, owned, true)).toMatch(/ranked budget/); // 5 + 5
    expect(loadoutProblem({ kit: ['smg'], ups: { 'smg.scope': 1, 'smg.damage': 3 } }, owned, true)).toBeNull();
    expect(loadoutPoints({ kit: ['smg'], ups: { 'smg.scope': 1, 'smg.damage': 3 } })).toBe(8);
    // level 3 costs more than level 2, which costs more than level 1
    const w: GunKind | MeleeKind = 'pistol';
    expect(upgradePrice(w, 'damage', 3)).toBeGreaterThan(upgradePrice(w, 'damage', 2));
    expect(UPGRADE_MAX.quiet).toBe(1);
  });
});

// What a weapon is worth, on the counts a player feels, so a dearer one (in ZP, or in diamonds at a store) never loses
// to a cheaper one of its kind on every count. Holds for any weapon added later: add it to GUNS or MELEE and KIT.
describe('price and worth', () => {
  const loud = (n: number) => (n <= 7 ? 0 : n <= 30 ? 1 : 2); // silent, heard nearby, heard down the street
  const worth = (w: string): number[] => {
    if (w in GUNS) {
      const g = GUNS[w as GunKind], hit = g.damage * g.pellets, dps = (hit * g.mag) / (g.mag * g.interval + g.reload);
      return [hit, dps, dps, g.range, -loud(g.noise), 0];
    }
    const m = MELEE[w as MeleeKind], share = MELEE_FALLOFF.slice(0, m.cleave).reduce((x, y) => x + y, 0);
    const rate = swingsIn(w as MeleeKind, 20) / 20; // a fight, not one swing: tiring counted in
    return [m.damage, m.damage * rate, m.damage * share * rate, m.range, -loud(m.noise), m.knock];
  };
  /** Swings in a fight of `secs`, swinging as fast as the rules allow (the same sums as swingMelee). */
  const swingsIn = (w: MeleeKind, secs: number): number => {
    let t = 0, cd = 0, tire = 0, n = 0;
    while (t < secs) {
      if (cd <= 0) {
        const tired = w === 'chainsaw' ? 0 : Math.min(MELEE_TIRE.most, MELEE_TIRE.slow * Math.max(0, tire - MELEE_TIRE.free));
        cd += MELEE[w].interval * (1 + tired);
        if (w !== 'chainsaw') tire = Math.min(MELEE_TIRE.cap, tire + 1);
        n++;
      }
      const dt = Math.min(cd, 0.01); cd -= dt; t += dt; tire = Math.max(0, tire - MELEE_TIRE.recover * dt);
    }
    return n;
  };
  const zp = (w: string) => KIT.find((k) => k.id === w)?.price ?? 0;
  for (const family of [Object.keys(GUNS), Object.keys(MELEE)]) {
    for (const a of family) for (const b of family) {
      for (const [price, what] of [[zp, 'ZP'], [(w: string) => WEAPON_PRICES[w as GunKind], 'diamonds']] as const) {
        if (price(a) <= price(b)) continue;
        it(`the ${a} (${price(a)} ${what}) beats the ${b} (${price(b)} ${what}) on something`, () => {
          const wa = worth(a), wb = worth(b);
          expect(wa.some((x, i) => x > wb[i]!)).toBe(true);
        });
      }
    }
  }
  it('tiring has a ceiling: after a long fight a short breather is enough', () => {
    expect(MELEE_TIRE.cap).toBe(MELEE_TIRE.free + MELEE_TIRE.most / MELEE_TIRE.slow);
    expect(MELEE_TIRE.cap / MELEE_TIRE.recover).toBeLessThan(7);
  });
});
