// Rooms: several players in one district at once.
import { survivorPerks } from '../../core/survivors';
import { describe, expect, it } from 'vitest';
import { createRoom, currentTask, eventSeat, interactionFor, isRevealed, predictVehicle, roomCity, roomProgress, step, type GameState } from '../../core/state';
import { content } from '../../core/content';
import { command, hashState, quantize, replayRoom, RoomRecorder } from '../../core/replay';
import type { Loadout } from '../../core/loadout';
import { sightClear, viewFor } from '../../core/view';
import { lineClear } from '../../core/collision';
import { cellOf } from '../../core/map';
import { createRng, next } from '../../core/rng';
import { ATTACK_DAMAGE, EXIT_SEATS_SHARE, HORDE_PREY, PLAYER_HEALTH, ROOM_SECONDS, ROOM_SPARE, ROOM_TASKS, SAFE_RADIUS, VEHICLES, VEHICLES_ROOM, TURNED_HEALTH } from '../../core/config';
import type { Input, Vec2 } from '../../core/types';
import { addZ, DT, IDLE, openSpot, put, quietRoom, runRoom } from './helpers-room';

const fire: Input = { dx: 0, dy: 0, fire: true };

/** `seat` has done `k` steps from the pool. */
function give(g: GameState, seat: number, k: number): void {
  for (const t of g.tasks.filter((x) => x.required && !x.done).slice(0, k)) { t.done = true; t.doneBy = seat; }
}

/** Two seats on open ground `gap` apart along +x, away from the exit. */
function duel(gap = 5, seed = 5): GameState {
  const g = quietRoom(2, seed);
  const a = openSpot(g, { x: 160, y: 160 });
  put(g, 0, a, 0);
  put(g, 1, { x: a.x + gap, y: a.y }, Math.PI);
  g.elapsed = 25;
  return g;
}

describe('a room', () => {
  it('has a seat each, spread out and far from the exit, a shared pool of steps, cars, and no escorts', () => {
    for (const n of [2, 4, 8]) {
      const g = createRoom(7, n);
      expect(g.mode).toBe('room');
      expect(g.players.length).toBe(n);
      expect(g.seatsLeft).toBe(Math.max(1, Math.ceil(n * EXIT_SEATS_SHARE)));
      expect(g.vehicles.length).toBeGreaterThan(0);
      expect(g.tasks.some((t) => t.effect === 'escort-start' || t.needsEscort)).toBe(false);
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) expect(Math.hypot(g.players[i]!.pos.x - g.players[j]!.pos.x, g.players[i]!.pos.y - g.players[j]!.pos.y)).toBeGreaterThan(8);
      for (const p of g.players) expect(Math.hypot(p.pos.x - g.safehouse.x, p.pos.y - g.safehouse.y)).toBeGreaterThan(40);
    }
  });

  it('builds the same district from the same seed, and every seat has its own clock', () => {
    const a = createRoom(11, 3), b = createRoom(11, 3);
    expect(hashState(a)).toBe(hashState(b));
    expect(a.tasks.map((t) => t.id)).toEqual(b.tasks.map((t) => t.id));
    const g = quietRoom(2);
    const before = g.players[1]!.remaining;
    g.players[0]!.remaining = 5;
    runRoom(g, 1);
    expect(g.players[1]!.remaining).toBeCloseTo(before - 1, 3);
    expect(g.players[0]!.remaining).toBeCloseTo(4, 3);
  });
});

describe('zombies in a room', () => {
  it('go for the nearer player, and switch when that one is gone', () => {
    const g = quietRoom(2);
    const mid = openSpot(g, { x: 160, y: 160 });
    put(g, 0, { x: mid.x - 8, y: mid.y });
    put(g, 1, { x: mid.x + 14, y: mid.y });
    const z = addZ(g, 'walker', mid);
    z.alertT = 30;
    step(g, [IDLE, IDLE], DT);
    expect(z.targetId).toBe(0);
    put(g, 0, { x: mid.x - 200, y: mid.y - 200 }); // gone
    runRoom(g, 3);
    expect(z.targetId).toBe(1);
  });

  it('bite whoever they catch, and only that seat hears about it', () => {
    const g = quietRoom(2);
    const a = openSpot(g, { x: 160, y: 160 });
    put(g, 0, a);
    put(g, 1, { x: a.x + 30, y: a.y });
    addZ(g, 'walker', { x: a.x + 1, y: a.y });
    const evs: Array<{ type: string; seat?: number }> = [];
    for (let i = 0; i < 90; i++) { step(g, [IDLE, IDLE], DT); for (const e of g.events) if (e.type === 'bitten') evs.push({ type: e.type, seat: eventSeat(e) }); }
    expect(evs.length).toBeGreaterThan(0);
    expect(evs.every((e) => e.seat === 0)).toBe(true);
    expect(g.players[0]!.health).toBeLessThan(PLAYER_HEALTH);
    expect(g.players[1]!.health).toBe(PLAYER_HEALTH);
  });
});

describe('players hurting each other', () => {
  /** Seat 1 turned (and the zombies' rule for the turned). */
  const turn = (g: GameState) => { const p = g.players[1]!; p.status = 'turned'; p.health = TURNED_HEALTH; p.light = false; };

  it('the living never hurt each other: they race for the seats, they do not fight for them', () => {
    const g = duel();
    for (let i = 0; i < 20; i++) step(g, [fire, fire], DT);
    expect(g.players[0]!.health).toBe(PLAYER_HEALTH);
    expect(g.players[1]!.health).toBe(PLAYER_HEALTH);
    expect(g.events.some((e) => e.type === 'player-hit')).toBe(false);
  });

  it('the living can put down a turned player; a turned one cannot bite near the exit', () => {
    const g = duel(3);
    turn(g);
    g.players[1]!.health = 5;
    step(g, [fire, IDLE], DT);
    expect(g.players[1]!.status).toBe('dead');
    expect(g.players[0]!.kills).toBe(1);
    const near = duel(1.2);
    turn(near);
    put(near, 0, { x: near.safehouse.x - 0.6, y: near.safehouse.y }, 0);
    put(near, 1, { x: near.safehouse.x + 0.6, y: near.safehouse.y }, Math.PI);
    expect(Math.hypot(near.players[0]!.pos.x - near.safehouse.x, near.players[0]!.pos.y - near.safehouse.y)).toBeLessThan(SAFE_RADIUS);
    step(near, [IDLE, fire], DT);
    expect(near.players[0]!.health).toBe(PLAYER_HEALTH);
  });

  it('bitten down by a turned player: you lie still, then turn', () => {
    const g = duel(1.2);
    turn(g);
    g.players[0]!.health = 10;
    step(g, [IDLE, fire], DT);
    expect(g.players[0]!.status).toBe('down');
    expect(g.players[1]!.kills).toBe(1);
    runRoom(g, 3.2);
    expect(g.players[0]!.status).toBe('turned');
  });
});

describe('what the turned leave behind', () => {
  it('a player who turns leaves an arsenal; whoever takes it (USE) gets it all, and keeps what they hold', () => {
    const g = duel(6);
    const a = g.players[1]!.arsenal;
    a.owned = ['pistol', 'bat']; a.weapon = 'pistol'; a.mag.pistol = 5; a.ammo.pistol = 12; a.bottles = 2; a.gear.vest = 40;
    g.players[1]!.funds = 80;
    g.players[1]!.remaining = 0.01;
    step(g, [IDLE, IDLE], DT);
    expect(g.players[1]!.status).toBe('turned');
    expect(g.players[1]!.arsenal.owned).toEqual([]);
    expect(g.players[1]!.funds).toBe(0);
    expect(g.drops.length).toBe(1);
    expect(viewFor(g, 0).drops.map((d) => d.id)).toEqual([0]);
    const mine = g.players[0]!;
    const funds = mine.funds, ammo = mine.arsenal.ammo.pistol + mine.arsenal.mag.pistol, had = mine.arsenal.owned.includes('pistol');
    put(g, 0, { ...g.drops[0]!.pos });
    const held = mine.arsenal.weapon;
    step(g, [IDLE, IDLE], DT);
    expect(g.drops[0]!.taken).toBe(false); // walking over it does nothing
    g.cur = mine;
    expect(interactionFor(g)).toEqual({ kind: 'arsenal', dropId: 0 });
    step(g, [{ dx: 0, dy: 0, action: true }, IDLE], DT);
    expect(g.drops[0]!.taken).toBe(true);
    expect(mine.arsenal.weapon).toBe(held);
    expect(mine.funds).toBe(funds + 80);
    expect(mine.arsenal.owned).toContain('bat');
    expect(mine.arsenal.ammo.pistol + mine.arsenal.mag.pistol).toBe(ammo + 17 + (had ? 0 : 0));
    expect(mine.arsenal.bottles).toBeGreaterThanOrEqual(2);
    expect(g.events.some((e) => e.type === 'loot-taken' && eventSeat(e) === 0)).toBe(true);
    expect(viewFor(g, 0).drops).toEqual([]);
  });
});

describe('the turned lead the dead', () => {
  it('a walker near a turned player goes for the living player the turned one is on, wherever it is looking', () => {
    const g = duel(HORDE_PREY - 2);
    g.players[1]!.status = 'turned';
    const z = addZ(g, 'walker', { x: g.players[1]!.pos.x + 6, y: g.players[1]!.pos.y + 6 });
    step(g, [IDLE, IDLE], DT);
    expect(z.targetId).toBe(0);
    expect(z.alertT).toBeGreaterThan(0);
  });

  it('with nobody about, it walks along with them', () => {
    const g = quietRoom(2);
    const a = openSpot(g, { x: 160, y: 160 });
    put(g, 0, { x: 10, y: 10 });
    put(g, 1, a);
    g.players[1]!.status = 'turned';
    const z = addZ(g, 'walker', { x: a.x + 10, y: a.y });
    const d0 = Math.hypot(z.pos.x - a.x, z.pos.y - a.y);
    runRoom(g, 2);
    expect(Math.hypot(z.pos.x - a.x, z.pos.y - a.y)).toBeLessThan(d0 - 2);
  });
});

describe('checking another survivor', () => {
  const check: Input = { dx: 0, dy: 0, action: true };

  /** Seat 0 stands by seat 1 and looks them over for as long as it takes. */
  function look(g: GameState): void {
    step(g, [check, IDLE], DT);
    for (let i = 0; i < 3 * 30; i++) step(g, [IDLE, IDLE], DT);
  }

  it('shows the one who looked, and only them, that the other is bitten', () => {
    const g = duel(2);
    g.players[1]!.bitten = true;
    expect(viewFor(g, 0).others[0]!.exposed).toBe(false); // nothing is known until you look
    look(g);
    expect(viewFor(g, 0).others[0]!.exposed).toBe(true);
    expect(viewFor(g, 1).others[0]!.exposed).toBe(false); // the one looked at learns nothing about the one who looked
  });

  it('says clean when they are not, and is only what it was when you looked', () => {
    const g = duel(2);
    look(g);
    expect(viewFor(g, 0).others[0]!.exposed).toBe(false);
    expect(g.players[0]!.checks[1]).toBe(false);
    g.players[1]!.bitten = true; // bitten after: you do not know yet
    expect(viewFor(g, 0).others[0]!.exposed).toBe(false);
  });

  it('gets interrupted by walking away, and tells only the one who looked', () => {
    const g = duel(2);
    step(g, [check, IDLE], DT);
    expect(g.players[0]!.work?.kind).toBe('check');
    for (let i = 0; i < 20; i++) step(g, [{ dx: -1, dy: 0 }, IDLE], DT);
    expect(g.players[0]!.work).toBeNull();
    expect(g.players[0]!.checks[1]).toBeUndefined();
  });

  it('a bite marks a player bitten', () => {
    const g = quietRoom(2);
    const a = openSpot(g, { x: 160, y: 160 });
    put(g, 0, a); put(g, 1, { x: a.x + 30, y: a.y });
    addZ(g, 'walker', { x: a.x + 1, y: a.y });
    for (let i = 0; i < 90; i++) step(g, [IDLE, IDLE], DT);
    expect(g.players[0]!.bitten).toBe(true);
    expect(g.players[1]!.bitten).toBe(false);
  });
});

describe('turning', () => {
  it('when the dose runs out you turn at once, the zombies ignore you, and you can lunge', () => {
    const g = duel(1.4);
    const z = addZ(g, 'walker', { x: g.players[1]!.pos.x + 1.2, y: g.players[1]!.pos.y });
    z.alertT = 30;
    g.players[1]!.remaining = 0.01;
    step(g, [IDLE, IDLE], DT);
    expect(g.players[1]!.status).toBe('turned');
    expect(g.events.some((e) => e.type === 'turned' && e.seat === 1)).toBe(true);
    // the walker next to them does not go for them; the living one is not hurt by walkers that ignore the turned
    expect(z.targetId === undefined || z.targetId === 0).toBe(true);
    g.players[0]!.invuln = 0;
    const before = g.players[0]!.health;
    step(g, [IDLE, fire], DT);
    expect(g.events.some((e) => e.type === 'lunge')).toBe(true);
    expect(g.players[0]!.health).toBe(before - ATTACK_DAMAGE); // a lunge is full strength
  });
});

describe('a step\'s circle', () => {
  it('is as safe as it is alone: working a step, the walker holds back and the turned cannot bite', () => {
    const g = duel(1.4);
    g.players[1]!.remaining = 0.01;
    step(g, [IDLE, IDLE], DT);
    expect(g.players[1]!.status).toBe('turned');
    const me = g.players[0]!, t = g.tasks[0]!;
    put(g, 0, { ...t.pos }, 0);
    put(g, 1, { x: t.pos.x + 1.2, y: t.pos.y }, Math.PI);
    me.hold = { taskId: t.id, progress: 0 }; // working it
    me.invuln = 0;
    const z = addZ(g, 'walker', { x: me.pos.x - 1.2, y: me.pos.y });
    z.alertT = 30; z.action = 'chase';
    const before = me.health;
    step(g, [IDLE, fire], DT); // the turned one lunges
    expect(g.events.some((e) => e.type === 'lunge')).toBe(true);
    expect(me.health).toBe(before);
    expect(z.action).not.toBe('attack');
  });
});

describe('shots in a room', () => {
  it('say whose gun it was, and reach the others (not as their own)', () => {
    const g = duel(3);
    const z = addZ(g, 'walker', { x: g.players[0]!.pos.x - 4, y: g.players[0]!.pos.y });
    z.alertT = 30;
    g.players[0]!.heading = Math.PI;
    step(g, [fire, IDLE], DT);
    const shot = g.events.find((e) => e.type === 'shot');
    expect(shot && shot.type === 'shot' && shot.shooter).toBe(0);
    expect(eventSeat(shot!)).toBeUndefined(); // not a personal event: seat 1 is sent it too
    expect(viewFor(g, 1).events.some((e) => e.type === 'shot')).toBe(true);
  });
});

describe('the exit', () => {
  function atExit(n: number): GameState {
    const g = quietRoom(n);
    for (let i = 0; i < n; i++) give(g, i, ROOM_TASKS);
    g.safehouseKnown = true;
    g.players.forEach((p, i) => { put(g, i, { x: g.safehouse.x + (i - n / 2) * 0.4, y: g.safehouse.y }); p.helped = 1; });
    return g;
  }

  it('lets a player in only once they have done their share of the steps: what the others did does not count for them', () => {
    const g = atExit(4);
    for (const t of g.tasks) if (t.doneBy !== 0) { t.done = false; delete t.doneBy; } // only seat 0 has done theirs
    give(g, 1, ROOM_TASKS - 1); // seat 1 is one short
    step(g, [IDLE, IDLE, IDLE, IDLE], DT);
    expect(g.players[0]!.status).toBe('escaped');
    expect(g.players.slice(1).every((p) => p.status === 'alive')).toBe(true);
    expect(g.seatsLeft).toBe(1);
    expect(g.events.some((e) => e.type === 'safehouse-locked' && eventSeat(e) === 1)).toBe(true);
  });

  it('holds seats for half the players: the rest are left, and the round ends', () => {
    const g = atExit(4);
    step(g, [IDLE, IDLE, IDLE, IDLE], DT);
    expect(g.players.filter((p) => p.status === 'escaped').length).toBe(2);
    expect(g.seatsLeft).toBe(0);
    expect(g.phase).toBe('won');
    expect(g.players.filter((p) => p.status === 'missed').length).toBe(2);
    expect(g.placements!.slice(0, 2).map((p) => p.status)).toEqual(['escaped', 'escaped']);
  });

  it('stays shut to a player one step short', () => {
    const g = atExit(2);
    const t0 = g.tasks.find((t) => t.doneBy === 0)!;
    t0.done = false; delete t0.doneBy;
    step(g, [IDLE, IDLE], DT);
    expect(g.players[0]!.status).not.toBe('escaped'); // (two players, one seat: seat 1 took it and the round is over)
    expect(g.players[1]!.status).toBe('escaped');
    expect(g.events.some((e) => e.type === 'safehouse-locked' && eventSeat(e) === 0)).toBe(true);
  });

  it('the round ends when the room clock does, and nobody out means a loss', () => {
    const g = quietRoom(2);
    g.elapsed = ROOM_SECONDS - 0.01;
    step(g, [IDLE, IDLE], DT);
    expect(g.phase).toBe('lost');
    expect(g.placements!.every((p) => p.status === 'missed')).toBe(true);
  });
});

describe('the steps: one pool, open to everyone', () => {
  it('holds every player\'s share and a few spare, single jobs (nothing in pieces, no escorts, no fights), in a city rolled from the seed', () => {
    const cities = new Set<string>();
    for (const seed of [3, 7, 11, 19, 23, 31]) {
      const g = createRoom(seed, 6);
      cities.add(roomCity(seed));
      expect(new Set(g.tasks.map((t) => t.id)).size).toBe(g.tasks.length); // no two the same
      const req = g.tasks.filter((t) => t.required);
      expect(req.length).toBe(6 * ROOM_TASKS + ROOM_SPARE);
      expect(req.every((t) => !t.parts && !t.escort && !t.needsEscort && t.kind !== 'clear')).toBe(true);
      expect(g.safehouseKnown).toBe(true); // nobody has to find the way out first
      // spread out: never two on one spot
      for (const a of req) for (const b of req) if (a !== b) expect(Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)).toBeGreaterThan(2);
    }
    expect(cities.size).toBeGreaterThan(1);
  });

  it('every player sees every step open to do, and the nearest is theirs to go for', () => {
    const g = quietRoom(2);
    const open = g.tasks.filter((t) => t.required && t.requires.length === 0);
    g.cur = g.players[0]!;
    expect(open.every((t) => isRevealed(g, t))).toBe(true);
    const near = open[3]!;
    put(g, 1, { ...near.pos });
    g.cur = g.players[1]!;
    expect(currentTask(g)).toBe(near);
    expect(interactionFor(g)).toMatchObject({ kind: 'task', taskId: near.id });
  });

  it('a step is done once, by whoever finishes it first: it counts for them, and is gone for everyone else', () => {
    const g = quietRoom(2);
    const t = g.tasks.find((x) => x.required && x.kind === 'hold' && x.requires.length === 0)!;
    put(g, 0, { ...t.pos }); put(g, 1, { x: t.pos.x + 0.5, y: t.pos.y });
    // both start on it; seat 1 started later
    step(g, [{ ...IDLE, action: true }, IDLE], DT);
    for (let k = 0; k < 20; k++) step(g, [IDLE, IDLE], DT);
    step(g, [IDLE, { ...IDLE, action: true }], DT);
    for (let k = 0; k < 30 * 30 && !t.done; k++) step(g, [IDLE, IDLE], DT);
    expect(t.done).toBe(true);
    expect(t.doneBy).toBe(0);
    g.cur = g.players[0]!;
    expect(roomProgress(g).done).toBe(1);
    g.cur = g.players[1]!;
    expect(roomProgress(g).done).toBe(0);
    expect(g.players[1]!.hold.taskId).toBe(null); // their hold on it went with it
    expect(isRevealed(g, t) && !t.done).toBe(false);
  });

  it('says when too few are left for a player to get out', () => {
    const g = quietRoom(2);
    give(g, 0, g.tasks.filter((t) => t.required).length - 2); // seat 0 takes all but two
    g.cur = g.players[1]!;
    const p = roomProgress(g);
    expect(p.done + p.left).toBeLessThan(p.need);
  });

  it('has more doses lying about the more players there are', () => {
    const doses = (n: number) => createRoom(5, n).pickups.filter((p) => p.kind === 'antiviral').length;
    expect(doses(8)).toBeGreaterThan(doses(2));
  });
});

describe('cars in a room', () => {
  /** Seat `seat` standing at the driver's door of the first car that is out in the open, with a full tank. */
  function atCar(g: GameState, seat: number) {
    const car = g.vehicles.find((v) => { const o = openSpot(g, v.pos, 3); return Math.hypot(o.x - v.pos.x, o.y - v.pos.y) < 6; }) ?? g.vehicles[0]!;
    car.fuel = 1;
    const w = VEHICLES[car.kind].width / 2 + 0.7;
    put(g, seat, { x: car.pos.x - Math.sin(car.heading) * w, y: car.pos.y + Math.cos(car.heading) * w });
    return car;
  }

  it('there are more the more players, and one a short walk from each start', () => {
    for (const n of [2, 8]) {
      const g = createRoom(5, n);
      expect(g.vehicles.length).toBeGreaterThan(VEHICLES_ROOM - 2);
      expect(g.vehicles.length).toBeLessThanOrEqual(VEHICLES_ROOM + n);
      for (const p of g.players) expect(Math.min(...g.vehicles.map((v) => Math.hypot(v.pos.x - p.pos.x, v.pos.y - p.pos.y)))).toBeLessThan(50); // the nearest kerb with room
    }
  });

  it('a player gets in and drives; nobody else can get in while they are at the wheel', () => {
    const g = quietRoom(2);
    const car = atCar(g, 0);
    g.cur = g.players[0]!;
    expect(interactionFor(g)).toMatchObject({ kind: 'enter', vehicleId: car.id });
    step(g, [{ ...IDLE, action: true }, IDLE], DT);
    expect(g.players[0]!.vehicleId).toBe(car.id);
    const from = { ...car.pos };
    const ahead = { dx: Math.cos(car.heading), dy: Math.sin(car.heading) };
    for (let k = 0; k < 30; k++) step(g, [ahead, IDLE], DT);
    expect(Math.hypot(car.pos.x - from.x, car.pos.y - from.y)).toBeGreaterThan(1);
    expect(g.players[0]!.pos).toEqual(car.pos); // they go where it goes
    expect(car.fuel).toBeLessThan(1);
    // the other one, at its door
    for (let k = 0; k < 30; k++) step(g, [IDLE, IDLE], DT); // it rolls to a stop
    const w = VEHICLES[car.kind].width / 2 + 0.7;
    put(g, 1, { x: car.pos.x - Math.sin(car.heading) * w, y: car.pos.y + Math.cos(car.heading) * w });
    g.cur = g.players[1]!;
    expect(interactionFor(g)?.kind === 'enter' && (interactionFor(g) as { vehicleId: number }).vehicleId === car.id).toBe(false);
  });

  it('turning at the wheel puts you out on the road, and the exit takes you out of the car', () => {
    const g = quietRoom(2);
    const car = atCar(g, 0);
    step(g, [{ ...IDLE, action: true }, IDLE], DT);
    g.players[0]!.remaining = 0.001;
    step(g, [IDLE, IDLE], DT);
    expect(g.players[0]!.status).toBe('turned');
    expect(g.players[0]!.vehicleId).toBe(null);

    const h = quietRoom(2);
    const c2 = atCar(h, 1);
    step(h, [IDLE, { ...IDLE, action: true }], DT);
    give(h, 1, ROOM_TASKS);
    h.safehouseKnown = true;
    c2.pos = { x: h.safehouse.x + 1, y: h.safehouse.y };
    h.players[1]!.pos = { ...c2.pos };
    step(h, [IDLE, IDLE], DT);
    expect(h.players[1]!.status).toBe('escaped');
    expect(h.players[1]!.vehicleId).toBe(null);
    void car;
  });

  it('a client\'s guess at its own car lands where the server puts it (no jitter while driving)', () => {
    const g = quietRoom(2);
    const car = atCar(g, 0);
    step(g, [{ ...IDLE, action: true }, IDLE], DT);
    const shadow = quietRoom(2); // the client's own copy of the district, its car the one it predicts
    const guess = shadow.vehicles.find((v) => v.id === car.id)!;
    Object.assign(guess, { pos: { ...car.pos }, heading: car.heading, speed: car.speed, fuel: car.fuel });
    const turns = [0, 0.4, 0.8, 0.4, 0, -0.4];
    for (let k = 0; k < 60; k++) {
      const a = car.heading + turns[Math.floor(k / 10)]!;
      const input = { dx: Math.cos(a), dy: Math.sin(a) };
      step(g, [input, IDLE], DT);
      predictVehicle(shadow, guess, input, DT);
    }
    expect(Math.hypot(guess.pos.x - car.pos.x, guess.pos.y - car.pos.y)).toBeLessThan(0.05);
    expect(Math.abs(guess.heading - car.heading)).toBeLessThan(0.01);
  });

  it('tells a player where a car is only while they can see it: one driven off out of sight is just gone', () => {
    const g = quietRoom(2);
    const car = atCar(g, 0);
    step(g, [{ ...IDLE, action: true }, IDLE], DT);
    const ahead = { dx: Math.cos(car.heading), dy: Math.sin(car.heading) };
    for (let k = 0; k < 10; k++) step(g, [ahead, IDLE], DT);
    put(g, 1, openSpot(g, { x: car.pos.x > 120 ? 20 : 220, y: car.pos.y > 120 ? 20 : 220 }));
    const near = viewFor(g, 0), far = viewFor(g, 1);
    expect(near.vehicles.some((v) => v.id === car.id)).toBe(true);
    expect(far.vehicles.some((v) => v.id === car.id)).toBe(false);
    expect(far.carsGone).toContain(car.id);
    expect(far.others.some((o) => o.id === 0)).toBe(false);
  });
});

describe('what each seat is told', () => {
  it('never includes another player\'s clock or health', () => {
    const g = duel(8);
    g.players[1]!.remaining = 123.456;
    g.players[1]!.health = 61;
    const v = viewFor(g, 0);
    expect(v.others.length).toBe(1);
    expect(Object.keys(v.others[0]!).sort()).toEqual(['crouched', 'exposed', 'heading', 'hidden', 'id', 'light', 'pos', 'roof', 'status', 'vehicleId', 'weapon']);
    expect(JSON.stringify(v.others)).not.toContain('123.456');
    expect(v.you.health).toBe(PLAYER_HEALTH);
    expect('flow' in v.you).toBe(false);
  });

  /** Two street points 15 to 25 apart with a wall between them. */
  function walled(g: GameState): [Vec2, Vec2] {
    for (const a of g.map.points) for (const b of g.map.points) {
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 15 && d < 24 && !sightClear(g.map, a, b)) return [a, b];
    }
    throw new Error('no walled pair');
  }

  it('a lamp post or a tree hides nobody: only walls do', () => {
    const g = quietRoom(2);
    const lamp = g.map.buildings.find((o) => o.kind === 'lamp' || o.kind === 'tree')!;
    const c = { x: lamp.x + lamp.w / 2, y: lamp.y + lamp.h / 2 };
    put(g, 0, { x: c.x - 9, y: c.y });
    put(g, 1, { x: 10, y: 10 });
    expect(lineClear(g.map, g.players[0]!.pos, { x: c.x + 9, y: c.y }, 0.3)).toBe(false); // (the walking grid goes round it)
    const z = addZ(g, 'walker', { x: c.x + 9, y: c.y }, 1003);
    if (sightClear(g.map, g.players[0]!.pos, z.pos)) expect(viewFor(g, 0).zombies.map((x) => x.id)).toContain(z.id);
  });

  it('leaves out a zombie behind a wall and keeps one in the open', () => {
    const g = quietRoom(2);
    const [a, b] = walled(g);
    put(g, 0, a);
    put(g, 1, { x: 10, y: 10 });
    const hidden = addZ(g, 'walker', b, 1001);
    const open = addZ(g, 'walker', { x: a.x + 2, y: a.y + 3 }, 1002);
    const ids = viewFor(g, 0).zombies.map((z) => z.id);
    expect(ids).toContain(open.id);
    expect(ids).not.toContain(hidden.id);
  });

  it('a stalker you are not lighting is not sent unless it is close', () => {
    const g = quietRoom(2);
    // a street point with the way clear 12 to the east of it (and a little either side)
    const clear = (p: { x: number; y: number }) => Array.from({ length: 16 }, (_, k) => k - 1).every((k) => [-1, 0, 1].every((dy) => g.map.blocked[cellOf(g.map, { x: p.x + k, y: p.y + dy })] === 0));
    const a = { ...g.map.points.filter(clear).sort((p, q) => Math.hypot(p.x - 160, p.y - 160) - Math.hypot(q.x - 160, q.y - 160))[0]! };
    put(g, 0, a, 0);
    put(g, 1, { x: 10, y: 10 });
    g.players[0]!.light = false;
    const s = addZ(g, 'stalker', { x: a.x + 12, y: a.y }, 1003);
    expect(viewFor(g, 0).zombies.map((z) => z.id)).not.toContain(s.id);
    g.players[0]!.light = true;
    expect(viewFor(g, 0).zombies.map((z) => z.id)).toContain(s.id); // lit: you can see it
    s.pos = { x: a.x + 8, y: a.y };
    g.players[0]!.light = false;
    expect(viewFor(g, 0).zombies.map((z) => z.id)).toContain(s.id); // close enough to be seen anyway
  });

  it('a gunshot is heard from out of sight if it carries that far, and not beyond', () => {
    const g = quietRoom(2);
    const [a, b] = walled(g);
    put(g, 0, a);
    put(g, 1, { x: 10, y: 10 });
    g.events.push({ type: 'shot', weapon: 'pistol', from: b, to: b, hit: null });
    expect(viewFor(g, 0).events.some((e) => e.type === 'shot')).toBe(true);
    g.events.length = 0;
    g.events.push({ type: 'shot', weapon: 'pistol', from: { x: a.x + 60, y: a.y + 60 }, to: { x: a.x, y: a.y }, hit: null });
    expect(viewFor(g, 0).events.some((e) => e.type === 'shot')).toBe(false);
  });

  it('personal events go only to their own seat', () => {
    const g = duel(30);
    g.events.push({ type: 'pickup', kind: 'ammo', amount: 5, seat: 1 } as never);
    expect(viewFor(g, 1).events.some((e) => e.type === 'pickup')).toBe(true);
    expect(viewFor(g, 0).events.some((e) => e.type === 'pickup')).toBe(false);
  });
});

describe('a round can be written down and played again', () => {
  const play = (seed: number, n: number, loadouts?: Array<Loadout | null>) => {
    const g = createRoom(seed, n, loadouts?.map((l) => l ?? undefined));
    const rec = new RoomRecorder(seed, n, content().version, DT, loadouts);
    const r = createRng(seed * 7 + n);
    const moves = Array.from({ length: n }, () => ({ dx: 0, dy: 0 }));
    for (let i = 0; i < 60 / DT && g.phase === 'playing'; i++) {
      const inputs = moves.map((m, k) => {
        if (i % 40 === k * 7) { const a = next(r) * Math.PI * 2; m.dx = Math.cos(a); m.dy = Math.sin(a); }
        return quantize({ dx: m.dx, dy: m.dy, fire: next(r) < 0.25, action: next(r) < 0.03, light: next(r) < 0.004, throw: next(r) < 0.004 });
      });
      if (i === 100) { rec.command(1, { t: 'buy', item: { kind: 'medkit' } }); command(g, { t: 'buy', item: { kind: 'medkit' } }, 1); }
      step(g, inputs, DT);
      rec.tick(inputs);
    }
    return { g, rec };
  };

  it('ends exactly where it did, for different seeds and sizes', () => {
    for (const [seed, n] of [[3, 2], [9, 4]] as const) {
      const { g, rec } = play(seed, n);
      const log = JSON.parse(JSON.stringify(rec.log())) as ReturnType<RoomRecorder['log']>;
      expect(hashState(replayRoom(log))).toBe(hashState(g));
    }
  });

  it('each seat starts with its own loadout, and the round replays with them', () => {
    const kits: Array<Loadout | null> = [{ kit: ['shotgun', 'vest'], ups: {}, hand: 'shotgun', survivor: 'zara', grit: 1 }, null, { kit: ['bat'], ups: {}, survivor: 'vex' }];
    const fresh = createRoom(11, 3, kits.map((l) => l ?? undefined));
    expect(fresh.players[0]!.arsenal.owned).toContain('shotgun');
    expect(fresh.players[0]!.arsenal.weapon).toBe('shotgun');
    expect(fresh.players[0]!.arsenal.perks).toEqual(survivorPerks('zara', 1).perks);
    expect(fresh.players[1]!.arsenal.owned).toEqual(['pistol', 'baton']);
    expect(fresh.players[1]!.arsenal.perks).toBeUndefined();
    expect(fresh.players[2]!.arsenal.owned).toContain('bat');
    const { g, rec } = play(11, 3, kits);
    const log = JSON.parse(JSON.stringify(rec.log())) as ReturnType<RoomRecorder['log']>;
    expect(log.loadouts).toHaveLength(3);
    expect(hashState(replayRoom(log))).toBe(hashState(g));
    expect(hashState(replayRoom({ ...log, loadouts: undefined }))).not.toBe(hashState(g));
  });

  it('is the same every time it is played', () => {
    expect(hashState(play(5, 3).g)).toBe(hashState(play(5, 3).g));
  });
});
