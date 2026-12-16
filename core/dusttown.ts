// The dust town (Dustwater's first chapter, content v7 on): an oil town on a desert highway, not a street grid. The
// highway runs straight through, and for a stretch it is Main Street: wooden false fronts shoulder to shoulder on both
// sides, a boardwalk under their porch roofs, street lamps, the gun shops among them. A few dirt streets cross it, from
// the railway in the north down into the scrub, with back lanes behind Main where the adobe houses stand in their
// yards. Dirt tracks go out to what is round a town like this: the rail depot, the water tower and its wind pump, a
// ranch with its corral, the junkyard, the chapel and its graves, a motel and the gas station on the highway, a
// drilling supply yard, a camp of the ones who ran. Between them it is open desert: sand and scrub, cactus, boulders,
// mesas standing up out of it, a dry wash, power poles along the highway, and a canyon along the far side. Every
// random choice is from the seed, and no trigonometry: the server rebuilds it the same.
import { createRng, chance, int, pick, range, shuffle } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET, WATER_ROW } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const HIGHWAY = 10;
const CROSS = 7.5; // a dirt street across Main
const LANE = 6; // a back lane
const TRACK = 5.5; // a dirt track out to a place
const WASH = 8; // the dry wash: sand and stones, walkable
const WALK = 2.6; // the boardwalk in front of the false fronts

type Kind = 'depot' | 'tower' | 'ranch' | 'junkyard' | 'chapel' | 'motel' | 'gas' | 'supply' | 'camp';
interface Site { x: number; y: number; r: number; kind: Kind }
interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateDustTown(seed: number): MapData {
  const rng = createRng(seed ^ 0xd057);
  const waterY = STREET + WATER_ROW * PITCH;
  const at = (lo: number, hi: number) => range(rng, lo, hi);

  // ---- the roads: the highway, the railway, the streets across Main, the back lanes
  const paths: Path[] = [];
  const segs: Seg[] = [];
  const addPath = (pts: Vec2[], w: number, kind: NonNullable<Path['kind']>) => {
    paths.push({ pts, w, track: kind === 'road', kind });
    for (let k = 0; k < pts.length - 1; k++) segs.push({ ax: pts[k]!.x, ay: pts[k]!.y, bx: pts[k + 1]!.x, by: pts[k + 1]!.y, half: w / 2 });
  };
  const straight = (ax: number, ay: number, bx: number, by: number): Vec2[] => {
    const n = Math.max(2, Math.round(dhypot(bx - ax, by - ay) / 8));
    return Array.from({ length: n + 1 }, (_, k) => ({ x: ax + ((bx - ax) * k) / n, y: ay + ((by - ay) * k) / n }));
  };
  const curve = (A: Vec2, B: Vec2, off: number): Vec2[] => {
    const dx = B.x - A.x, dy = B.y - A.y, l = dhypot(dx, dy) || 1;
    const C = { x: (A.x + B.x) / 2 - (dy / l) * off, y: (A.y + B.y) / 2 + (dx / l) * off };
    const n = Math.max(4, Math.round(l / 7));
    return Array.from({ length: n + 1 }, (_, k) => { const t = k / n, u = 1 - t; return { x: u * u * A.x + 2 * t * u * C.x + t * t * B.x, y: u * u * A.y + 2 * t * u * C.y + t * t * B.y }; });
  };

  const hy = at(128, 146); // the highway
  const ry = at(40, 52); // the railway
  const tx0 = at(84, 100), tx1 = tx0 + at(150, 164); // Main Street's stretch of it
  addPath(straight(0, hy, MAP_SIZE, hy), HIGHWAY, 'road');
  const crossX = [tx0 + at(30, 36), (tx0 + tx1) / 2 + at(-4, 4), tx1 - at(30, 36)];
  const southEnd = [at(196, 214), waterY - 12, at(196, 214)];
  crossX.forEach((x, k) => addPath(curve({ x, y: ry + 4 }, { x: x + at(-6, 6), y: southEnd[k]! }, at(-5, 5)), CROSS, 'dirt'));
  const laneN = hy - at(32, 36), laneS = hy + at(32, 36);
  for (const ly of [laneN, laneS]) addPath(straight(crossX[0]! - at(14, 22), ly, crossX[2]! + at(14, 22), ly), LANE, 'dirt');

  // segments by square, each in every square within 10 of it: a query in a square sees everything that near
  const SQ = 16, SN = Math.ceil(MAP_SIZE / SQ);
  const buckets: Seg[][] = Array.from({ length: SN * SN }, () => []);
  const index = (s: Seg) => {
    const x0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - 10) / SQ)), x1 = Math.min(SN - 1, Math.floor((Math.max(s.ax, s.bx) + 10) / SQ));
    const y0 = Math.max(0, Math.floor((Math.min(s.ay, s.by) - 10) / SQ)), y1 = Math.min(SN - 1, Math.floor((Math.max(s.ay, s.by) + 10) / SQ));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) buckets[y * SN + x]!.push(s);
  };
  let indexed = 0;
  const reindex = () => { for (; indexed < segs.length; indexed++) index(segs[indexed]!); };
  /** How far past the nearest road's edge p is (negative: on it); 10 if nothing is near. */
  const offRoad = (px: number, py: number): number => {
    reindex();
    const bx = Math.max(0, Math.min(SN - 1, Math.floor(px / SQ))), by = Math.max(0, Math.min(SN - 1, Math.floor(py / SQ)));
    let best = 10;
    for (const s of buckets[by * SN + bx]!) best = Math.min(best, segDist(px, py, s) - s.half);
    return best;
  };

  const obstacles: Building[] = [];
  const decor: Decor[] = [];
  const storefronts: Storefront[] = [];
  const landmarks: Array<{ name: string; at: Vec2 }> = [];
  const overlaps = (o: Building, pad: number) => obstacles.some((q) => o.x < q.x + q.w + pad && q.x < o.x + o.w + pad && o.y < q.y + q.h + pad && q.y < o.y + o.h + pad);
  /** Inside the map, off every road (corners and middle) and clear of what is already there. */
  const fits = (o: Building, pad = 1.6, road = 0.8) => {
    if (o.x < 3 || o.y < 3 || o.x + o.w > MAP_SIZE - 3 || o.y + o.h > waterY - 3) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };

  // ---- the railway: ballast and rails right across, a few boxcars left standing on it
  decor.push({ kind: 'rails', x: 0, y: ry - 1.6, w: MAP_SIZE, h: 3.2 });

  // ---- Main Street: false fronts both sides, the boardwalk before them, lamps along it, the gun shops among them
  const fronts: Array<{ b: Building; north: boolean }> = [];
  for (const north of [true, false]) {
    let x = tx0;
    while (x < tx1) {
      const w = at(7, 11), d = at(10, 13.5);
      if (crossX.some((c) => x < c + CROSS / 2 + 1.4 && x + w > c - CROSS / 2 - 1.4)) { x += 2; continue; } // a street across
      const y = north ? hy - HIGHWAY / 2 - WALK - d : hy + HIGHWAY / 2 + WALK;
      const b: Building = { kind: 'front', x, y, w, h: d, height: at(4.6, 7.2), tone: at(0, 1), ...(north ? {} : { north: true }) };
      if (!overlaps(b, 1)) { obstacles.push(b); fronts.push({ b, north }); }
      x += w + (chance(rng, 0.2) ? at(3.6, 5) : at(1.3, 2.4)); // now and then an alley you can get down
    }
  }
  // the gun shops: spread along it, on either side; their door on the boardwalk
  const shops = shuffle(rng, fronts).sort((a, b) => a.b.x - b.b.x);
  const step = Math.max(1, Math.floor(shops.length / STORE_COUNT));
  for (let k = 0; k < STORE_COUNT && k * step < shops.length; k++) {
    const { b, north } = shops[Math.min(shops.length - 1, k * step + Math.floor(step / 2))]!;
    b.kind = 'store';
    storefronts.push({ x: b.x, y: b.y, w: b.w, h: b.h, door: { x: b.x + b.w / 2, y: north ? b.y + b.h + 1.3 : b.y - 1.3 }, facing: { x: 0, y: north ? 1 : -1 } });
  }
  for (const { b, north } of fronts) decor.push({ kind: 'boardwalk', x: b.x - 0.4, y: north ? b.y + b.h : b.y - WALK, w: b.w + 0.8, h: WALK });
  for (let x = tx0 + 6; x < tx1; x += at(18, 24)) for (const side of [-1, 1]) {
    const lamp = prop('lamp', x, hy + side * (HIGHWAY / 2 + 0.2) - 0.2, false, rng);
    if (!crossX.some((c) => Math.abs(c - x) < CROSS)) obstacles.push(lamp);
  }
  const named = ["Sheriff's office", 'Saloon', 'Hotel', 'Feed store', 'Bank', 'Barber'];
  for (const { b } of shuffle(rng, fronts.filter((f) => f.b.kind === 'front')).slice(0, named.length)) landmarks.push({ name: named[landmarks.length]!, at: { x: b.x + b.w / 2, y: b.y + b.h / 2 } });
  landmarks.unshift({ name: 'Main Street', at: { x: (tx0 + tx1) / 2, y: hy } });

  // ---- behind Main: adobe houses along the back lanes and down the streets, yard walls, a pickup in the yard
  const house = (x: number, y: number) => {
    const w = at(6, 8), h = at(5.8, 7.4);
    const b: Building = { kind: 'house', x: x - w / 2, y: y - h / 2, w, h, height: at(3.2, 4.3), tone: at(0, 1) };
    if (!add(b, 2.2, 1.4)) return;
    if (chance(rng, 0.45)) add({ kind: 'fence', x: b.x - 1, y: b.y - 2.4, w: b.w + 2, h: 0.35, height: 1.3, tone: 0.8 }, 0.6, 1); // a mud wall behind it
    if (chance(rng, 0.3)) add(prop(chance(rng, 0.5) ? 'car' : 'wreck', b.x + b.w + 2, b.y + at(-1, 1), false, rng), 1.2, 1);
  };
  for (const ly of [laneN, laneS]) for (let x = crossX[0]! - 16; x < crossX[2]! + 16; x += at(10, 13)) {
    if (chance(rng, 0.8)) house(x, ly - LANE / 2 - 2.2 - 3.6); // north of the lane, its door to it
    if (chance(rng, 0.55)) house(x + at(-2, 2), ly + LANE / 2 + 2.4 + 3.6);
  }
  for (const c of crossX) for (let y = laneS + 14; y < waterY - 30; y += at(11, 15)) if (chance(rng, 0.5)) house(c + (chance(rng, 0.5) ? -1 : 1) * (CROSS / 2 + 5.5), y);

  // ---- the places round the town, each down its own track
  const sites: Site[] = [];
  const want: Array<{ kind: Kind; r: number; x: [number, number]; y: [number, number] }> = [
    { kind: 'depot', r: 13, x: [tx0 + 20, tx1 - 20], y: [ry + 14, ry + 16] },
    { kind: 'tower', r: 8, x: [tx0 + 10, tx1 - 10], y: [laneN - 24, laneN - 14] },
    { kind: 'supply', r: 13, x: [24, tx0 - 14], y: [ry + 22, hy - 30] },
    { kind: 'motel', r: 12, x: [20, tx0 - 30], y: [hy + 20, hy + 26] },
    { kind: 'gas', r: 10, x: [tx1 + 20, tx1 + 34], y: [hy + 15, hy + 18] },
    { kind: 'junkyard', r: 14, x: [tx1 + 20, MAP_SIZE - 20], y: [hy - 58, hy - 22] },
    { kind: 'ranch', r: 16, x: [22, tx0 - 4], y: [hy + 66, waterY - 30] },
    { kind: 'chapel', r: 12, x: [tx1 - 10, MAP_SIZE - 26], y: [hy + 70, waterY - 28] },
    { kind: 'camp', r: 10, x: [tx0 + 10, tx1 - 30], y: [waterY - 34, waterY - 22] },
  ];
  for (const w of want) {
    for (let tries = 0; tries < 12; tries++) {
      const x = at(w.x[0], Math.max(w.x[0] + 1, w.x[1])), y = at(w.y[0], Math.max(w.y[0] + 1, w.y[1]));
      if (sites.some((q) => dhypot(q.x - x, q.y - y) < q.r + w.r + 10)) continue;
      if (w.kind !== 'motel' && w.kind !== 'gas' && w.kind !== 'depot' && offRoad(x, y) < Math.min(9, w.r)) continue; // (nearer than that it would sit on the road)
      sites.push({ x, y, r: w.r, kind: w.kind });
      break;
    }
  }
  // a track from each to the nearest road it is not already on
  for (const s of sites) {
    if (offRoad(s.x, s.y) < 2) continue;
    let best: Vec2 | null = null, bd = Infinity;
    for (const p of paths) if (p.kind !== 'wash') for (const q of p.pts) { const d = dhypot(q.x - s.x, q.y - s.y); if (d < bd) { bd = d; best = q; } }
    if (best) addPath(curve({ x: s.x, y: s.y }, best, at(-8, 8)), TRACK, 'dirt');
  }
  // the dry wash: a sandy bed winding across the south, stones in it
  const wy = at(214, 232);
  const washPts = [...curve({ x: 0, y: wy + at(-10, 10) }, { x: MAP_SIZE / 2, y: wy + at(-8, 8) }, at(-18, 18)), ...curve({ x: MAP_SIZE / 2, y: wy }, { x: MAP_SIZE, y: wy + at(-10, 10) }, at(-18, 18)).slice(1)];
  paths.push({ pts: washPts, w: WASH, track: false, kind: 'wash' }); // not a road: things may stand at its edge

  const inSite = (x: number, y: number, pad: number) => sites.some((c) => dhypot(x - c.x, y - c.y) < c.r + pad);
  for (const c of sites) {
    decor.push({ kind: 'clearing', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 }); // the ground trodden bare round it
    const around = (n: number, kinds: Building['kind'][], from = 0.45, to = 0.95) => {
      for (let k = 0; k < n * 5 && n > 0; k++) {
        const o = prop(pick(rng, kinds), 0, 0, chance(rng, 0.5), rng);
        const fx = at(-1, 1), fy = at(-1, 1), d = dhypot(fx, fy) || 1, r = c.r * at(from, to);
        o.x = c.x + (fx / d) * r - o.w / 2; o.y = c.y + (fy / d) * r - o.h / 2;
        if (add(o, 1.4)) n--;
      }
    };
    /** A building beside the site's middle: north of it (door to the middle) if there is room, else any side. */
    const beside = (o: Omit<Building, 'x' | 'y'>): Building | null => {
      for (const [sx, sy] of [[0, -1], [-1, -1], [1, -1], [-1, 0], [1, 0], [0, 1]] as const) for (const gap of [2.5, 4, 6]) {
        const b: Building = { ...o, x: c.x - o.w / 2 + sx * (o.w / 2 + gap), y: sy < 0 ? c.y - gap - o.h : sy > 0 ? c.y + gap : c.y - o.h / 2 };
        if (add(b, 1.6, 0.6)) return b;
      }
      return null;
    };
    switch (c.kind) {
      case 'depot': { // the station on the line: its building, the platform, boxcars, a water tank for the engines
        beside({ kind: 'warehouse', w: at(12, 15), h: at(6.5, 7.5), height: at(5, 6), tone: at(0, 1) });
        decor.push({ kind: 'plaza', x: c.x - 12, y: ry + 2.2, w: 24, h: 3 });
        for (const ox of [-26, -18, 18, 26]) if (chance(rng, 0.7)) obstacles.push({ ...prop('container', c.x + ox, ry - 1.3, true, rng), tone: at(0, 1) });
        around(int(rng, 1, 3), ['barrel', 'logs']);
        landmarks.push({ name: 'Rail depot', at: c });
        break;
      }
      case 'tower': { // the water tower on its legs, the wind pump beside it
        add({ kind: 'watertower', x: c.x - 2.4, y: c.y - 2.4, w: 4.8, h: 4.8, height: 12, tone: at(0, 1) }, 1.2, 0.6);
        add({ kind: 'windpump', x: c.x + 5, y: c.y + 2, w: 2.2, h: 2.2, height: 10, tone: at(0, 1) }, 1, 0.6);
        landmarks.push({ name: 'Water tower', at: c });
        break;
      }
      case 'supply': { // a drilling supply yard: the shed, pipe on racks, drums, a flatbed
        beside({ kind: 'warehouse', w: at(11, 14), h: at(8, 9.5), height: at(5.5, 7), tone: at(0, 1) });
        around(int(rng, 3, 5), ['logs', 'barrel', 'barrel', 'container']);
        around(1, ['truck'], 0.5, 0.8);
        add(prop('lamp', c.x - c.r * 0.7, c.y + c.r * 0.6, false, rng), 0.5, 0.2);
        landmarks.push({ name: 'Supply yard', at: c });
        break;
      }
      case 'motel': { // a row of rooms facing the highway, cars where they were left
        add({ kind: 'shop', x: c.x - 11, y: c.y - 9, w: 22, h: 6.5, height: 3.8, tone: at(0, 1) }, 1, 0.6);
        around(int(rng, 1, 3), ['car', 'wreck', 'barrel'], 0.3, 0.9);
        add(prop('lamp', c.x + 12, c.y - 2, false, rng), 0.5, 0.2);
        landmarks.push({ name: 'Motel', at: c });
        break;
      }
      case 'gas': { // pumps under a canopy, the kiosk behind
        add({ kind: 'shop', x: c.x - 5, y: c.y + 3.5, w: 10, h: 6, height: 4, tone: 0.3 }, 1, 0.6);
        decor.push({ kind: 'canopy', x: c.x - 8, y: c.y - 5.5, w: 16, h: 8 });
        for (const px of [-4, 3]) add(prop('pump', c.x + px, c.y - 3, false, rng), 1.2, 0.2);
        landmarks.push({ name: 'Gas station', at: c });
        break;
      }
      case 'junkyard': { // wrecks and containers stacked inside a wall of junk
        around(int(rng, 6, 9), ['wreck', 'wreck', 'wreck', 'container', 'barrel'], 0.3, 1);
        for (const [fx, fy, w, h] of [[-1, -1, 1, 0], [-1, 1, 1, 0], [-1, -1, 0, 1]] as const) add({ kind: 'fence', x: c.x + fx * c.r, y: c.y + fy * c.r, w: w ? c.r * 1.2 : 0.4, h: h ? c.r * 1.2 : 0.4, height: 2.2, tone: 0.2 }, 0.6, 0.6);
        landmarks.push({ name: 'Junkyard', at: c });
        break;
      }
      case 'ranch': { // the house, the barn, a corral of rails, the wind pump that waters it
        beside({ kind: 'house', w: at(7.5, 9), h: at(6.5, 7.5), height: at(3.6, 4.4), tone: at(0, 1) });
        beside({ kind: 'warehouse', w: at(9, 11), h: at(8, 10), height: at(5.5, 6.5), tone: at(0, 1) });
        const kx = c.x + (chance(rng, 0.5) ? -1 : 1) * c.r * 0.55, ky = c.y + c.r * 0.45, K = 9;
        for (const [x, y, w, h] of [[kx - K / 2, ky - K / 2, K, 0.3], [kx - K / 2, ky + K / 2, K * 0.6, 0.3], [kx - K / 2, ky - K / 2, 0.3, K], [kx + K / 2, ky - K / 2, 0.3, K]] as const) add({ kind: 'fence', x, y, w, h, height: 1.3, tone: 0.95 }, 0.3, 0.6);
        add({ kind: 'windpump', x: c.x - c.r * 0.8, y: c.y - c.r * 0.2, w: 2.2, h: 2.2, height: 9, tone: at(0, 1) }, 1, 0.6);
        around(int(rng, 1, 2), ['truck', 'logs']);
        landmarks.push({ name: 'Ranch', at: c });
        break;
      }
      case 'chapel': { // white boards and a bell tower, the graves beside it, a dead tree over them
        beside({ kind: 'chapel', w: 6.5, h: 9, height: 5, tone: at(0, 1) });
        decor.push({ kind: 'graves', x: c.x + 2, y: c.y + 1, w: 9, h: 7 });
        add(prop('deadtree', c.x + 9, c.y - 1, false, rng), 1, 0.5);
        landmarks.push({ name: 'Chapel', at: c });
        break;
      }
      case 'camp': { // tents and a cold fire, cars that got no further
        around(int(rng, 3, 5), ['tent', 'tent', 'wreck']);
        decor.push({ kind: 'campfire', x: c.x - 0.8, y: c.y - 0.8, w: 1.6, h: 1.6 });
        decor.push({ kind: 'luggage', x: c.x + at(-5, 5), y: c.y + at(-5, 5), w: 1.4, h: 1 });
        landmarks.push({ name: 'Camp', at: c });
        break;
      }
    }
  }

  // ---- power poles along the highway out of town, the wires strung between them
  for (let x = 6; x < MAP_SIZE - 4; x += 16) {
    if (x > tx0 - 8 && x < tx1 + 8) continue;
    const pole: Building = { kind: 'pole', x: x - 0.2, y: hy - HIGHWAY / 2 - 1.6, w: 0.4, h: 0.4, height: 7.5, tone: 0 };
    if (!overlaps(pole, 0.6)) obstacles.push(pole);
  }

  // ---- the desert: mesas standing up out of it, then cactus, boulders, dead trees, scrub and tumbleweed
  const town = (x: number, y: number) => x > tx0 - 26 && x < tx1 + 26 && y > laneN - 16 && y < laneS + 16;
  const tr = createRng(seed ^ 0xde5e);
  let mesas = 0;
  for (let k = 0; k < 220 && mesas < 6; k++) {
    const big = mesas < 3, w = big ? range(tr, 14, 24) : range(tr, 5, 8), h = big ? range(tr, 10, 18) : range(tr, 5, 8);
    const o: Building = { kind: 'mesa', x: range(tr, 6, MAP_SIZE - w - 6), y: range(tr, 6, waterY - h - 8), w, h, height: big ? range(tr, 9, 14) : range(tr, 5, 8), tone: range(tr, 0, 1) };
    if (town(o.x + o.w / 2, o.y + o.h / 2) || inSite(o.x + o.w / 2, o.y + o.h / 2, Math.max(w, h))) continue;
    if (fits(o, 6, 5)) { obstacles.push(o); mesas++; }
  }
  const STEP = 6.5;
  for (let y = 4; y < waterY - 6; y += STEP) for (let x = 4; x < MAP_SIZE - 4; x += STEP) {
    const px = x + range(tr, 0, STEP), py = y + range(tr, 0, STEP), roll = range(tr, 0, 1);
    const inTown = town(px, py);
    if (roll > (inTown ? 0.1 : 0.27) || offRoad(px, py) < 1.6 || inSite(px, py, 1.5)) continue;
    const o = roll < 0.15 ? prop('cactus', px, py, false, tr) : roll < 0.24 ? prop('rock', px, py, chance(tr, 0.5), tr) : prop('deadtree', px, py, false, tr);
    if (!overlaps(o, 1.4) && o.y + o.h < waterY - 3) obstacles.push(o);
  }
  for (let k = 0; k < 760; k++) {
    const x = range(tr, 3, MAP_SIZE - 3), y = range(tr, 3, waterY - 3);
    if (offRoad(x, y) < 0.4 || inSite(x, y, -3)) continue;
    const s = range(tr, 1.2, 2.6), r = range(tr, 0, 1);
    decor.push({ kind: r < 0.06 ? 'tumbleweed' : r < 0.075 ? 'bones' : 'scrub', x: x - s / 2, y: y - s / 2, w: s, h: s });
  }
  // the canyon along the far side: a drop to a dry riverbed (nobody climbs down it)
  obstacles.push({ kind: 'water', x: 0, y: waterY, w: MAP_SIZE, h: MAP_SIZE - waterY, height: 0, tone: 0 });

  // ---- the blocks of the old grid: still the parts the infection takes one by one, named for what is in them
  const districtOf: Record<Kind, District> = { depot: 'industrial', supply: 'industrial', junkyard: 'industrial', tower: 'outskirts', ranch: 'outskirts', chapel: 'outskirts', camp: 'outskirts', motel: 'outskirts', gas: 'outskirts' };
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH, cx = bx + BLOCK / 2, cy = by + BLOCK / 2;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    let district: District = j === WATER_ROW ? 'water' : 'park';
    if (district !== 'water') {
      const c = sites.find(inBlock);
      if (cx > tx0 - 6 && cx < tx1 + 6 && Math.abs(cy - hy) < 24) district = 'downtown';
      else if (town(cx, cy)) district = 'residential';
      else if (c) district = districtOf[c.kind];
    }
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm && !(blocks.some((b) => b.landmark === lm.name))) block.landmark = lm.name;
    blocks.push(block);
  }

  // ---- where things can happen: along the roads and tracks, the boardwalks, the middle of every place
  const pts: Vec2[] = [];
  for (const p of paths) if (p.kind !== 'wash') for (let k = 0; k < p.pts.length; k += 2) pts.push(p.pts[k]!);
  for (const c of sites) pts.push({ x: c.x, y: c.y + 2 });
  // vehicles: on the highway's shoulder, and down the streets
  const parking: ParkingSpot[] = [];
  for (const x of shuffle(rng, Array.from({ length: 14 }, (_, k) => 12 + k * 22))) {
    if (parking.length >= 6) break;
    parking.push({ x, y: hy + (chance(rng, 0.5) ? 2.6 : -2.6), heading: chance(rng, 0.5) ? 0 : Math.PI });
  }
  for (const c of crossX) parking.push({ x: c + 1.8, y: laneS + at(6, 14), heading: Math.PI / 2 });

  // a few of the false fronts on Main Street are open: you can walk in off the boardwalk
  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['front'], out: (b) => ({ x: 0, y: b.north ? -1 : 1 }) });

  return finishMap(seed, 'dusttown', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts, parking, paths });
}
