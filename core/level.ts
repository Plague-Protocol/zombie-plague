import { chance, fork, next, pick, range, shuffle } from './rng';
import type { Theme } from './types';
import { cellOf, distanceField, generateMap, PITCH, STREET, UNREACHABLE, WATER_ROW } from './map';
import { chapterGroups, generateChain, roomPool } from './tasks';
import { cityDef } from './content';
import {
  AMBUSH_CHANCE, AMMO_PICKUPS, ANTIVIRAL_PICKUPS, ANTIVIRAL_PER_SEAT, ROOM_SPARE, ROOM_TASKS, SPAWN_APART, SPAWN_FROM_EXIT, BOTTLE_PICKUPS, CRATE_COUNT, GEAR_PICKUPS, HOUSE_COUNT, INTERIOR_SEARCH, JERRYCAN_PICKUPS, PLAYER_SPEED, STORE_NAMES,
  SURVIVOR_COUNT, SURVIVOR_NAMES, TASK_HOLD_SECONDS, TIME_PAD, TIME_SLACK, VEHICLE_COUNT, VEHICLES_ROOM, VEHICLE_MIX, VEHICLES,
} from './config';
import type {
  Crate, CrateItem, House, Loot, MapData, Pickup, PickupKind, Store, Survivor, SurvivorRequest, SurvivorReward, Task, Vec2, Vehicle,
  VehicleKind,
} from './types';
import { dhypot } from './dmath';

export interface Level {
  seed: number;
  map: MapData;
  spawn: Vec2;
  safehouse: Vec2;
  tasks: Task[];
  timeLimit: number; // seconds
  routeSeconds: number; // minimum travel+hold time for the required chain, in chain order
  vehicles: Vehicle[];
  crates: Crate[];
  pickups: Pickup[];
  stores: Store[];
  houses: House[];
  survivors: Survivor[];
  /** Rooms: where each seat starts. */
  spawns?: Vec2[];
}

/** A spot on the pavement beside a street point (where crates, pickups and the store counter go). */
export function pavement(map: MapData, p: Vec2, side: number): Vec2 | null {
  const onVertical = Math.abs((p.x - STREET / 2) % PITCH) < 1e-6;
  const pos = onVertical ? { x: p.x + side * 3.3, y: p.y } : { x: p.x, y: p.y + side * 3.3 };
  return map.reach[cellOf(map, pos)] === 1 ? pos : null; // on the pavement you can walk to, not in a pocket behind a wreck
}

const dist = (a: Vec2, b: Vec2) => dhypot(a.x - b.x, a.y - b.y);

/** Deterministic: the same seed (and chapter of the same night) always yields the same Level. */
export function generateLevel(seed: number, opts: { night?: number; chapter?: number; room?: boolean; players?: number; theme?: Theme; city?: string } = {}): Level {
  const map = generateMap(fork(seed, 'map').s, opts.theme ?? cityDef(opts.city).chapters[opts.chapter ?? 0]?.theme);
  const rng = fork(seed, 'level');

  const [spawn0] = shuffle(rng, map.points);
  const spawn = { ...(spawn0 as Vec2) };
  const field = distanceField(map, spawn);
  const reach = map.points
    .filter((p) => (field[cellOf(map, p)] as number) !== UNREACHABLE)
    .sort((a, b) => (field[cellOf(map, b)] as number) - (field[cellOf(map, a)] as number));
  let far = reach.slice(0, Math.max(1, Math.floor(reach.length * 0.3)));
  // a speedboat waits at the end of a jetty: the way out is on one (the far ones first, any if none is far)
  const ch = opts.room ? undefined : cityDef(opts.city).chapters[opts.chapter ?? 0];
  const last = (opts.chapter ?? 0) >= cityDef(opts.city).chapters.length - 1;
  if (ch?.exit === 'boat' && !last) {
    const jetty = (p: Vec2) => p.y > STREET + WATER_ROW * PITCH + 8;
    const out = far.filter(jetty);
    far = out.length ? out : reach.filter(jetty).length ? reach.filter(jetty) : far;
  }
  if (map.exits?.length) { // the map says where the way out is: the farther of its places, if any can be reached
    const ok = map.exits.filter((p) => (field[cellOf(map, p)] as number) !== UNREACHABLE).sort((a, b) => (field[cellOf(map, b)] as number) - (field[cellOf(map, a)] as number));
    if (ok.length) far = ok.slice(0, Math.max(1, Math.ceil(ok.length / 2)));
  }
  const [sh0] = shuffle(rng, far);
  const safehouse = { ...(sh0 as Vec2) };

  // a room: every seat starts apart and a long walk from the exit; the steps are one pool, open to all
  let spawns: Vec2[] | undefined, roomRoute = 0;
  if (opts.players) {
    const srng = fork(seed, 'spawns');
    const away = distanceField(map, safehouse);
    const ok = shuffle(srng, map.points.filter((p) => { const f = away[cellOf(map, p)] as number; return f !== UNREACHABLE && f >= SPAWN_FROM_EXIT; }));
    spawns = [];
    for (const gap of [SPAWN_APART, SPAWN_APART / 2, 8, 0]) {
      for (const p of ok) {
        if (spawns.length >= opts.players) break;
        if (spawns.every((q) => dist(p, q) >= gap)) spawns.push({ x: p.x, y: p.y });
      }
      if (spawns.length >= opts.players) break;
    }
    while (spawns.length < opts.players) spawns.push({ ...spawn });
  }
  const own = spawns ? roomPool(fork(seed, 'room-steps'), map, spawns, safehouse, spawns.length * ROOM_TASKS + ROOM_SPARE, ROOM_TASKS) : null;
  if (own) roomRoute = own.route; // the nearest steps each time: about a third more clock than a set route had, for steps taken from under you
  const tasks = own ? own.tasks : generateChain(rng, map, spawn, safehouse, chapterGroups(opts.night ?? seed, opts.chapter ?? 0, opts.room, opts.city));

  const route = own ? [] : [spawn, ...tasks.filter((t) => t.required).flatMap((t) => [...(t.parts ?? []), t.pos]), safehouse];
  let steps = own ? roomRoute : 0; // a room: the longest walk any seat has to do its share (every seat gets the same clock)
  for (let i = 0; i < route.length - 1; i++) {
    const f = distanceField(map, route[i] as Vec2);
    steps += f[cellOf(map, route[i + 1] as Vec2)] as number;
  }
  const holding = own ? ROOM_TASKS * TASK_HOLD_SECONDS // a room: one player's share
    : tasks.filter((t) => t.required).reduce((a, t) => a + (t.seconds ?? TASK_HOLD_SECONDS), 0);
  const routeSeconds = steps / PLAYER_SPEED + holding;
  const timeLimit = Math.ceil(routeSeconds * TIME_SLACK + TIME_PAD);

  // Drivable vehicles at kerbside spots, spread out, with one a short walk from the start (in a room, from each start).
  const spots = shuffle(rng, map.parking);
  const chosen: typeof spots = [];
  for (const from of spawns ?? [spawn]) {
    const near = spots.filter((p) => dist(p, from) > 4 && !chosen.includes(p)).sort((a, b) => dist(a, from) - dist(b, from))[0];
    if (near) chosen.push(near);
  }
  const want = spawns ? VEHICLES_ROOM + spawns.length : VEHICLE_COUNT;
  // never parked on top of something you need to pick up or stand at
  const keepClear = tasks.flatMap((t) => [t.pos, ...(t.parts ?? [])]);
  for (const p of spots) {
    if (chosen.length >= want) break;
    if (chosen.every((q) => dist(p, q) > 14) && keepClear.every((q) => dist(p, q) > 6)) chosen.push(p);
  }
  const vehicles: Vehicle[] = chosen.map((p, i) => {
    const r = next(rng);
    const m = VEHICLE_MIX;
    const kind: VehicleKind = r < m.bike ? 'bike' : r < m.bike + m.sedan ? 'sedan' : r < m.bike + m.sedan + m.pickup ? 'pickup' : 'van';
    return { id: i + 1, kind, pos: { x: p.x, y: p.y }, heading: p.heading, speed: 0, health: VEHICLES[kind].health, wrecked: false, tone: next(rng), fuel: 0 };
  });

  const busy = [spawn, safehouse, ...tasks.flatMap((t) => [t.pos, ...(t.parts ?? [])])];

  // Weapon stores: buildings placed with the city, each entered from its door on the street.
  const stores: Store[] = map.storefronts.map((f, k) => ({ id: k + 1, name: STORE_NAMES[k % STORE_NAMES.length]!, pos: { ...f.door }, front: f }));
  busy.push(...stores.map((st) => st.pos));

  // Supply crates on the pavement beside the street.
  const crates: Crate[] = [];
  for (const p of shuffle(rng, map.points)) {
    if (crates.length >= CRATE_COUNT) break;
    if (busy.some((q) => dist(p, q) < 8) || crates.some((c) => dist(p, c.pos) < 20)) continue;
    const pos = pavement(map, p, chance(rng, 0.5) ? 1 : -1);
    if (!pos) continue;
    const r = next(rng); // never empty: something of its own, and below, what used to lie in the street
    const loot: Loot = r < 0.35 ? 'medkit' : r < 0.7 ? 'supplies' : 'ammo';
    crates.push({ id: crates.length + 1, pos, items: [loot], opened: false });
  }

  // Weapons, ammo, bottles, fuel and armour: packed into the supply boxes (a weapon in one well away from the start, the
  // rifle further out), a box holding three things at most; what no box can take lies in the street as it used to.
  const kinds: PickupKind[] = [
    'bat', 'bat', 'machete', 'shotgun', 'shotgun', 'rifle', ...Array<PickupKind>(AMMO_PICKUPS).fill('ammo'),
    ...Array<PickupKind>(BOTTLE_PICKUPS).fill('bottles'), ...Array<PickupKind>(JERRYCAN_PICKUPS).fill('jerrycan'),
    ...Array.from({ length: GEAR_PICKUPS }, (): PickupKind => (chance(rng, 0.5) ? 'vest' : 'helmet')),
  ];
  const taken = [...busy, ...crates.map((c) => c.pos)];
  const pickups: Pickup[] = [];
  const street = crates.slice(); // (the boxes inside buildings come after)
  for (const kind of kinds) {
    const minFromStart = kind === 'rifle' ? 70 : kind === 'shotgun' || kind === 'machete' || kind === 'vest' || kind === 'helmet' ? 30 : 12;
    const box = shuffle(rng, street.filter((c) => c.items.length < 3 && dist(c.pos, spawn) > minFromStart))
      .sort((a, b) => a.items.length - b.items.length)[0];
    if (box) { box.items.push(kind as CrateItem); continue; }
    const p = shuffle(rng, map.points).find((q) => dist(q, spawn) > minFromStart && taken.every((t) => dist(q, t) > 14));
    if (!p) continue;
    const pos = pavement(map, p, chance(rng, 0.5) ? 1 : -1) ?? { ...p };
    taken.push(pos);
    pickups.push({ id: pickups.length + 1, kind, pos, taken: false });
  }
  // Inside the walk-in buildings: things to search, mostly diamonds (the in-night funds) (their own stream: nothing else in the district moves).
  const irng = fork(seed, 'interior-loot');
  for (const it of map.interiors) {
    const n = it.spots.length >= 40 ? INTERIOR_SEARCH[1] : INTERIOR_SEARCH[0];
    const at: Vec2[] = [];
    for (const q of it.spots) { // deepest first, spread out
      if (at.length >= n) break;
      if (at.every((a) => dist(a, q) > 2.5) && dist(q, it.door) > 2.5) at.push(q);
    }
    for (const pos of at) {
      const r = next(irng);
      const loot: Loot = r < 0.56 ? 'supplies' : r < 0.74 ? 'ammo' : r < 0.9 ? 'medkit' : 'bottles';
      crates.push({ id: crates.length + 1, pos: { ...pos }, items: [loot], opened: false });
    }
  }

  // Fuel: most cars have some left in the tank, rarely much; the one by the start has enough to matter.
  const frng = fork(seed, 'fuel');
  vehicles.forEach((v, i) => { v.fuel = i === 0 ? range(frng, 0.45, 0.7) : range(frng, 0.15, 0.85); });

  // Searchable houses: the front door of a house, on the street side, reachable from the start.
  const hrng = fork(seed, 'houses');
  const doors: Vec2[] = [];
  for (const b of shuffle(hrng, map.buildings.filter((o) => o.kind === 'house'))) {
    const door = { x: b.x + b.w / 2, y: b.y + b.h + 1.2 };
    if (map.blocked[cellOf(map, door)] === 1 || (field[cellOf(map, door)] as number) === UNREACHABLE) continue;
    if ([...busy, ...doors].some((q) => dist(q, door) < 12)) continue;
    doors.push(door);
  }
  const houses: House[] = doors.slice(0, HOUSE_COUNT).map((pos, i) => {
    const r = next(hrng);
    // now and then someone left their protective gear behind
    const loot: Loot = r < 0.23 ? 'medkit' : r < 0.46 ? 'supplies' : r < 0.69 ? 'ammo' : r < 0.84 ? 'bottles' : r < 0.9 ? (r < 0.87 ? 'helmet' : 'vest') : 'empty';
    return { id: i + 1, pos, loot, ambush: chance(hrng, AMBUSH_CHANCE), searched: false, mark: null };
  });
  // What the quarantine teams painted on the doors before they pulled out. A red X: infected inside (and
  // whatever the team left behind when it ran). A white ring: cleared. No mark: they never got this far.
  const mrng = fork(seed, 'marks');
  for (const h of houses) {
    if (h.ambush) {
      if (!chance(mrng, 0.65)) continue;
      h.mark = 'infected';
      if (h.loot === 'empty' || h.loot === 'bottles' || h.loot === 'supplies') h.loot = chance(mrng, 0.6) ? 'antiviral' : 'medkit';
    } else if (chance(mrng, 0.5)) h.mark = 'clear';
  }

  // Survivors: holed up in a doorway (never out in the open road), well apart, each with something they need.
  const srng = fork(seed, 'survivors');
  const survivors: Survivor[] = [];
  const names = shuffle(srng, [...SURVIVOR_NAMES]);
  const taken2 = [...taken, ...doors];
  const shelters: Array<{ door: Vec2; pos: Vec2 }> = [];
  for (const b of map.buildings) {
    if (b.kind !== 'house' && b.kind !== 'shop' && b.kind !== 'tower' && b.kind !== 'warehouse') continue;
    for (const [nx, ny] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      const door = { x: b.x + b.w / 2 + (nx * b.w) / 2, y: b.y + b.h / 2 + (ny * b.h) / 2 };
      const pos = { x: door.x + nx * 0.9, y: door.y + ny * 0.9 };
      // the doorway opens onto street you can walk to: room in front of it to stand and talk
      if ([0.9, 2.2, 3.4].some((k) => map.reach[cellOf(map, { x: door.x + nx * k, y: door.y + ny * k })] !== 1)) continue;
      shelters.push({ door, pos });
    }
  }
  for (const sh of shuffle(srng, shelters)) {
    if (survivors.length >= SURVIVOR_COUNT) break;
    const { pos, door } = sh;
    if (dist(pos, spawn) < 40 || taken2.some((q) => dist(pos, q) < 10) || survivors.some((v) => dist(v.pos, pos) < 60)) continue;
    const p = pos;
    const request: SurvivorRequest = survivors.length === 0 ? 'fetch' : pick(srng, ['clear', 'fetch'] as const);
    const reward: SurvivorReward = pick(srng, ['funds', 'ammo', 'weapon', 'intel'] as const);
    // what they need lies 25-60 units away, on the pavement
    const far = shuffle(srng, map.points).find((q) => { const d = dist(q, pos); return d > 25 && d < 60 && taken2.every((t) => dist(q, t) > 6); }) ?? p;
    const fetchPos = pavement(map, far, 1) ?? pavement(map, far, -1) ?? { ...far };
    survivors.push({ id: survivors.length + 1, name: names[survivors.length]!, pos, request, reward, status: 'waiting', fetchPos, carrying: false, targets: [], skin: survivors.length % 2, door });
    taken2.push(pos, fetchPos);
  }

  // Antiviral doses, dropped where the clinics' runners fell: each holds the infection back a while.
  const arng = fork(seed, 'antiviral');
  for (const p of shuffle(arng, map.points)) {
    if (pickups.filter((q) => q.kind === 'antiviral').length >= ANTIVIRAL_PICKUPS + (opts.players ? opts.players * ANTIVIRAL_PER_SEAT - 1 : 0)) break; // a room: more to go round
    if (dist(p, spawn) < 35 || taken2.some((q) => dist(p, q) < 14)) continue;
    const pos = pavement(map, p, chance(arng, 0.5) ? 1 : -1) ?? { ...p };
    taken2.push(pos);
    pickups.push({ id: pickups.length + 1, kind: 'antiviral', pos, taken: false });
  }

  return { seed, map, spawn, safehouse, tasks, timeLimit, routeSeconds, vehicles, crates, pickups, stores, houses, survivors, ...(spawns ? { spawns } : {}) };
}
