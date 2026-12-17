import { createRng, chance, fork, int, next, pick, range, shuffle, type Rng } from './rng';
import type { Block, Building, Decor, District, HideSpot, Interior, Ladder, MapData, ObstacleKind, ParkingSpot, Storefront, Theme, Vec2 } from './types';
import { INTERIORS, LADDERS, PILEUPS, STORE_COUNT } from './config';
import { dhypot } from './dmath';
import { generateWoods } from './woods';
import { generateDustTown } from './dusttown';
import { generateWellField } from './wellfield';
import { generateSaltPan } from './saltpan';
import { generateDrowned } from './drowned';
import { generateBurnt } from './burnt';
import { generateZero } from './zero';
import { generateRedzone } from './redzone';
import { generateYards } from './yards';
import { generateLakeside } from './lakeside';
import { generatePinecrest } from './pinecrest';
import { generateResearch } from './research';
import { generateMidtown } from './midtown';
import { generateHarbour } from './harbour';
import { generateHeadland } from './headland';

// World scale: a character is 2.8 units tall (about 1.75 m), so 1 unit is about 0.63 m.
export const BLOCKS = 8;
export const STREET = 9; // two lanes, about 5.7 m
export const BLOCK = 30; // about 19 m
export const PITCH = BLOCK + STREET; // 39
export const MAP_SIZE = BLOCKS * PITCH + STREET; // 321
const NAV_CLEARANCE = 1.0; // a nav cell is blocked if its center is this close to an obstacle
const GRID_CELL = 16;
export const UNREACHABLE = 32767;
export const WATER_ROW = BLOCKS - 1; // the harbour runs along the far edge

export const CITY_NAME = 'Port Halden';

/** Footprint (along x, along y) and height of props, in world units. */
export const PROP: Partial<Record<ObstacleKind, [number, number, number]>> = {
  car: [2.9, 6.4, 2.3],
  wreck: [2.9, 6.4, 1.9],
  dumpster: [2.0, 3.4, 2.2],
  barrel: [0.9, 0.9, 1.4],
  barricade: [4.0, 0.6, 1.6],
  lamp: [0.4, 0.4, 7.5],
  tree: [0.9, 0.9, 6.5],
  deadtree: [0.7, 0.7, 5],
  bench: [2.2, 0.8, 1],
  pump: [1.2, 2.8, 2.2],
  container: [2.6, 6.2, 2.7],
  ambulance: [6.6, 3.0, 2.8],
  logs: [2.4, 6.0, 1.5],
  tent: [3.2, 3.6, 2.1],
  sandbag: [4.0, 0.7, 1.1],
  truck: [3.0, 8.0, 3.2],
  cactus: [0.8, 0.8, 3.2],
  rock: [2.4, 1.9, 1.5],
  jack: [2.2, 6.6, 4.6],
  tank: [7.5, 7.5, 6.5],
};

export function prop(kind: ObstacleKind, x: number, y: number, rotate: boolean, rng: Rng): Building {
  const [a, b, height] = PROP[kind]!;
  const [w, h] = rotate ? [b, a] : [a, b];
  return { kind, x, y, w, h, height, tone: range(rng, 0, 1) };
}

function overlaps(a: Building, b: Building, pad: number): boolean {
  return a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
}

/** The hospital's name in the newer cities' districts (Port Halden's is Mercy Hospital). */
/** Park and warehouse names for the newer towns (Port Halden keeps its own). */
const PARK_NAME: Partial<Record<Theme, string>> = { estate: 'Pinecrest Green', lab: 'Research gardens', blockade: 'Kessington Common', rail: 'Station gardens', desert: 'Dry wash', marsh: 'The bog', wasteland: 'Dead orchard' };
const YARD_NAME: Partial<Record<Theme, string>> = { lake: 'Boat yard', estate: 'Service yard', lab: 'Lab stores', blockade: 'Army depot', rail: 'Goods sheds', oilfield: 'Pipe yard', saltflat: 'Salt works' };

const HOSPITAL_NAME: Partial<Record<Theme, string>> = {
  lake: 'Lakeside Clinic', estate: 'Pinecrest Medical', lab: 'Research Infirmary', blockade: 'Field Hospital', rail: 'Kessington General',
  desert: 'Dustwater Clinic', oilfield: 'Company Infirmary', saltflat: 'Roadside Clinic', marsh: "St Brennan's", wasteland: 'Ashmoor General', ruins: 'Last Field Hospital',
};

/** The rail yard's row of blocks in the docks. */
const RAIL_ROW = 3;

function assignDistricts(rng: Rng, theme: Theme): District[][] {
  const d: District[][] = [];
  const rim = (i: number, j: number) => i === 0 || i === BLOCKS - 1 || j === 0;
  for (let i = 0; i < BLOCKS; i++) {
    d.push([]);
    for (let j = 0; j < BLOCKS; j++) {
      let k: District = 'residential';
      if (j === WATER_ROW) k = 'water';
      else if (theme === 'lake') k = j === WATER_ROW - 1 ? 'outskirts' : (i + j) % 3 === 0 ? 'park' : 'residential'; // cottages in the trees, the shore with its boathouses
      else if (theme === 'estate') k = rim(i, j) ? (chance(rng, 0.5) ? 'park' : 'outskirts') : 'residential'; // villas behind fences, a ring of grounds
      else if (theme === 'lab') k = i >= 2 && i <= 5 && j >= 1 && j <= 4 ? 'downtown' : j === WATER_ROW - 1 ? 'industrial' : rim(i, j) ? 'outskirts' : 'park'; // labs in the middle, lawns, tanks by the water
      else if (theme === 'blockade') k = i >= 2 && i <= 5 && j >= 2 && j <= 4 ? 'downtown' : j === WATER_ROW - 1 ? 'industrial' : 'residential'; // a city held by the army
      else if (theme === 'rail') k = j % 2 === 1 || j === WATER_ROW - 1 ? 'industrial' : rim(i, j) ? 'outskirts' : 'residential'; // freight yards between rows of workers' houses
      else if (theme === 'docks') k = j >= 2 ? 'industrial' : rim(i, j) && chance(rng, 0.5) ? 'outskirts' : 'residential'; // yards, sheds, rows of workers' houses
      else if (theme === 'edge') k = i >= 2 && i <= 5 && j >= 2 && j <= 3 ? 'residential' : 'outskirts'; // a last few streets, then open ground
      else if (theme === 'desert') k = rim(i, j) || j === WATER_ROW - 1 ? 'outskirts' : i >= 2 && i <= 5 && j >= 1 && j <= 4 && (i + j) % 3 !== 0 ? 'residential' : 'park'; // an adobe town in open desert
      else if (theme === 'oilfield') k = j === WATER_ROW - 1 || (rim(i, j) && chance(rng, 0.5)) ? 'outskirts' : (i + j) % 4 === 0 ? 'residential' : 'industrial'; // wells and tanks, crew camps between
      else if (theme === 'saltflat') k = (i === 3 || i === 4) && (j === 2 || j === 3) ? 'residential' : (i === 1 && j === 1) || (i === 6 && j === 4) ? 'industrial' : 'outskirts'; // white and empty: a motel, two salt works
      else if (theme === 'marsh') k = j === WATER_ROW - 1 || (i + j) % 3 === 0 ? 'park' : rim(i, j) && chance(rng, 0.4) ? 'outskirts' : 'residential'; // streets gone under the water, bog between
      else if (theme === 'wasteland') k = i >= 2 && i <= 5 && j >= 2 && j <= 3 ? 'downtown' : rim(i, j) ? 'outskirts' : (i + j) % 3 === 0 ? 'park' : 'residential'; // burnt to the ground
      else if (theme === 'ruins') k = i >= 1 && i <= 6 && j >= 1 && j <= 4 ? ((i * 7 + j) % 5 === 0 ? 'park' : 'downtown') : rim(i, j) ? 'outskirts' : 'residential'; // the towers fell here
      else if (j === WATER_ROW - 1) k = 'industrial';
      else if (i >= 2 && i <= 5 && j >= 2 && j <= 3) k = 'downtown';
      else if (rim(i, j)) k = chance(rng, 0.8) ? 'outskirts' : 'residential';
      d[i]!.push(k);
    }
  }
  // 2x2 parks (woods, at the edge of town) in what is left
  const host: District = theme === 'edge' ? 'outskirts' : 'residential';
  const parks = theme === 'edge' ? 3 : theme === 'docks' || theme === 'rail' || theme === 'lab' || theme === 'oilfield' || theme === 'saltflat' || theme === 'ruins' ? 0 : 1;
  for (let n = parks; n > 0; n--) {
    const spots: Array<[number, number]> = [];
    for (let i = 1; i < BLOCKS - 2; i++) for (let j = 1; j < WATER_ROW - 2; j++) {
      if ([[0, 0], [1, 0], [0, 1], [1, 1]].every(([a, b]) => d[i + a!]![j + b!] === host)) spots.push([i, j]);
    }
    if (!spots.length) break;
    const [pi, pj] = pick(rng, spots);
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) d[pi + a!]![pj + b!] = 'park';
  }
  return d;
}

const STORE_W = 9; // frontage
const STORE_D = 6.5; // depth
const STORE_SETBACK = 0.6; // from the kerb
const DOOR_OUT = 1.3; // the door point, out from the facade

/**
 * Weapon stores: one building per chosen block, on the block's edge with its door to the street.
 * Chosen with their own random stream so the rest of the city does not shift. Blocks in town are
 * preferred, spread at least three blocks apart.
 */
function chooseStorefronts(seed: number, districts: District[][]): Map<number, Storefront> {
  const rng = createRng(seed ^ 0x5f0e57);
  const cands: Array<[number, number]> = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) cands.push([i, j]);
  const rank = (d: District) => (d === 'downtown' || d === 'residential' ? 0 : d === 'industrial' || d === 'outskirts' ? 1 : 2);
  const order = shuffle(rng, cands).sort((a, b) => rank(districts[a[0]]![a[1]]!) - rank(districts[b[0]]![b[1]]!));
  const out = new Map<number, Storefront>();
  const picked: Array<[number, number]> = [];
  for (const [i, j] of order) {
    if (out.size >= STORE_COUNT) break;
    if (rank(districts[i]![j]!) === 2) break;
    if (picked.some(([a, b]) => Math.max(Math.abs(a - i), Math.abs(b - j)) < 3)) continue;
    const bx = STREET + i * PITCH, by = STREET + j * PITCH, mid = BLOCK / 2;
    let f: Storefront;
    switch (int(rng, 0, 3)) {
      case 0: f = { x: bx + mid - STORE_W / 2, y: by + STORE_SETBACK, w: STORE_W, h: STORE_D, door: { x: bx + mid, y: by + STORE_SETBACK - DOOR_OUT }, facing: { x: 0, y: -1 } }; break;
      case 1: f = { x: bx + mid - STORE_W / 2, y: by + BLOCK - STORE_SETBACK - STORE_D, w: STORE_W, h: STORE_D, door: { x: bx + mid, y: by + BLOCK - STORE_SETBACK + DOOR_OUT }, facing: { x: 0, y: 1 } }; break;
      case 2: f = { x: bx + STORE_SETBACK, y: by + mid - STORE_W / 2, w: STORE_D, h: STORE_W, door: { x: bx + STORE_SETBACK - DOOR_OUT, y: by + mid }, facing: { x: -1, y: 0 } }; break;
      default: f = { x: bx + BLOCK - STORE_SETBACK - STORE_D, y: by + mid - STORE_W / 2, w: STORE_D, h: STORE_W, door: { x: bx + BLOCK - STORE_SETBACK + DOOR_OUT, y: by + mid }, facing: { x: 1, y: 0 } };
    }
    picked.push([i, j]);
    out.set(i * BLOCKS + j, f);
  }
  return out;
}

/** The hospital (a residential block) and the gas station (an outskirts block), chosen up front. */
function chooseSpecialBlocks(seed: number, districts: District[][], stores: Map<number, Storefront>): { hospital: number; gas: number } {
  const rng = createRng(seed ^ 0x40591);
  const cands = (d: District, ok: (i: number, j: number) => boolean) => {
    const out: number[] = [];
    for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) if (districts[i]![j] === d && ok(i, j) && !stores.has(i * BLOCKS + j)) out.push(i * BLOCKS + j);
    return shuffle(rng, out);
  };
  const hospital = cands('residential', (i, j) => i > 0 && i < BLOCKS - 1 && j > 0)[0] ?? -1;
  const gas = cands('outskirts', (i) => i >= 2)[0] ?? cands('outskirts', () => true)[0] ?? -1;
  return { hospital, gas };
}

/**
 * The nearest spot on the street network to `p` (it may be `p`): the centre of the closest joined cell within
 * `maxR`, or `p` unchanged if there is none. Keeps anything placed by a scatter out of pockets behind a wreck.
 */
export function onStreets(map: MapData, p: Vec2, maxR = 12): Vec2 {
  const cols = map.cols, cx = Math.floor(p.x), cy = Math.floor(p.y);
  if (cx >= 0 && cy >= 0 && cx < cols && cy < cols && map.reach[cy * cols + cx] === 1) return p;
  for (let r = 1; r <= maxR; r++) {
    let best = -1, bd = Infinity;
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r || x < 0 || y < 0 || x >= cols || y >= cols) continue;
      if (map.reach[y * cols + x] !== 1) continue;
      const d = (x + 0.5 - p.x) ** 2 + (y + 0.5 - p.y) ** 2;
      if (d < bd) { bd = d; best = y * cols + x; }
    }
    if (best >= 0) return { x: (best % cols) + 0.5, y: Math.floor(best / cols) + 0.5 };
  }
  return p;
}

const WALL = 0.3; // a walk-in building's walls
const DOORWAY = 2.6; // wide enough that a nav cell always fits through (its middle is put on a cell's middle)

/**
 * Open up a few low buildings and shops to walk into, from their own random stream (so nothing else moves): each
 * becomes four walls with a doorway on its street side, and the roomier ones get a counter and a row of shelving. The
 * building's own entry in `obstacles` becomes its first wall (indices others keep stay right); the rest go on the end.
 */
export function carveInteriors(seed: number, obstacles: Building[], keepAway: Vec2[], opts: { kinds?: ObstacleKind[]; out?: (b: Building) => Vec2 } = {}): Interior[] {
  const rng = fork(seed, 'interiors');
  const out: Interior[] = [];
  const free = (x: number, y: number, w: number, h: number, self: Building) =>
    obstacles.every((o) => o === self || o.x >= x + w || o.x + o.w <= x || o.y >= y + h || o.y + o.h <= y);
  const roomy = (b: Building) => Math.min(b.w, b.h);
  const cands = shuffle(rng, obstacles.filter((b) => (opts.kinds ? opts.kinds.includes(b.kind) : b.kind === 'building' || b.kind === 'shop') && roomy(b) >= 6.6))
    .sort((a, b) => (roomy(b) >= 9 ? 1 : 0) - (roomy(a) >= 9 ? 1 : 0)); // a low block first: room for a counter and shelving
  for (const b of cands) {
    if (out.length >= INTERIORS) break;
    if (out.some((q) => dhypot(q.x - b.x, q.y - b.y) < 40) || keepAway.some((k) => dhypot(k.x - (b.x + b.w / 2), k.y - (b.y + b.h / 2)) < 12)) continue;
    // the door goes on the side nearest the street, if the pavement in front of it is clear
    const bi = Math.floor((b.x - STREET) / PITCH), bj = Math.floor((b.y - STREET) / PITCH);
    const bx = STREET + bi * PITCH, by = STREET + bj * PITCH;
    const sides = opts.out ? [{ n: opts.out(b), gap: 0 }] : ([
      { n: { x: -1, y: 0 }, gap: b.x - bx }, { n: { x: 1, y: 0 }, gap: bx + BLOCK - (b.x + b.w) },
      { n: { x: 0, y: -1 }, gap: b.y - by }, { n: { x: 0, y: 1 }, gap: by + BLOCK - (b.y + b.h) },
    ]).sort((p, q) => p.gap - q.gap);
    let made: Interior | null = null;
    for (const sd of sides) {
      const alongX = sd.n.y !== 0; // the door's wall runs along x
      const lo = alongX ? b.x : b.y, len = alongX ? b.w : b.h;
      // the doorway's middle on a cell's middle, with at least 1.2 of wall either side of it
      const cMin = lo + 1.2 + DOORWAY / 2, cMax = lo + len - 1.2 - DOORWAY / 2;
      const c = Math.min(Math.floor(cMax - 0.5) + 0.5, Math.max(Math.ceil(cMin - 0.5) + 0.5, Math.floor(lo + len / 2 + range(rng, -len / 6, len / 6)) + 0.5));
      if (c < cMin || c > cMax) continue;
      const wallAt = sd.n.x < 0 ? b.x : sd.n.x > 0 ? b.x + b.w : sd.n.y < 0 ? b.y : b.y + b.h;
      const door = alongX ? { x: c, y: wallAt } : { x: wallAt, y: c };
      // the pavement in front, a doorway wide and a couple of steps deep
      const fx = alongX ? c - DOORWAY / 2 : sd.n.x > 0 ? wallAt : wallAt - 2.5, fy = alongX ? (sd.n.y > 0 ? wallAt : wallAt - 2.5) : c - DOORWAY / 2;
      if (!free(fx, fy, alongX ? DOORWAY : 2.5, alongX ? 2.5 : DOORWAY, b)) continue;
      made = { id: out.length, x: b.x, y: b.y, w: b.w, h: b.h, height: b.height, tone: b.tone, door, out: sd.n, spots: [] };
      break;
    }
    if (!made) continue;
    const it = made, idx = obstacles.indexOf(b);
    const wall = (x: number, y: number, w: number, h: number): Building => ({ kind: 'wall', x, y, w, h, height: b.height, tone: b.tone });
    const walls: Building[] = [];
    const side = (n: Vec2, seg: [number, number, number, number]) => { // a wall, split round the doorway if it is on this side
      const [x, y, w, h] = seg;
      if (n.x !== it.out.x || n.y !== it.out.y) { walls.push(wall(x, y, w, h)); return; }
      if (n.y !== 0) { const g0 = it.door.x - DOORWAY / 2, g1 = it.door.x + DOORWAY / 2; walls.push(wall(x, y, g0 - x, h), wall(g1, y, x + w - g1, h)); }
      else { const g0 = it.door.y - DOORWAY / 2, g1 = it.door.y + DOORWAY / 2; walls.push(wall(x, y, w, g0 - y), wall(x, g1, w, y + h - g1)); }
    };
    side({ x: 0, y: -1 }, [b.x, b.y, b.w, WALL]);
    side({ x: 0, y: 1 }, [b.x, b.y + b.h - WALL, b.w, WALL]);
    side({ x: -1, y: 0 }, [b.x, b.y + WALL, WALL, b.h - 2 * WALL]);
    side({ x: 1, y: 0 }, [b.x + b.w - WALL, b.y + WALL, WALL, b.h - 2 * WALL]);
    // inside: a counter along a side wall, and in a big one a free-standing row of shelving across the middle
    const inner = { x: b.x + WALL, y: b.y + WALL, w: b.w - 2 * WALL, h: b.h - 2 * WALL };
    const fit: Building[] = [];
    if (Math.min(inner.w, inner.h) >= 8) {
      const alongX = it.out.y !== 0; // the door's wall runs along x: the side walls run along y
      const L = (alongX ? inner.h : inner.w) * 0.45, back = alongX ? (it.out.y > 0 ? inner.y : inner.y + inner.h - L) : (it.out.x > 0 ? inner.x : inner.x + inner.w - L);
      const onLeft = chance(rng, 0.5);
      fit.push(alongX
        ? { kind: 'counter', x: onLeft ? inner.x : inner.x + inner.w - 0.8, y: back, w: 0.8, h: L, height: 1.0, tone: b.tone }
        : { kind: 'counter', x: back, y: onLeft ? inner.y : inner.y + inner.h - 0.8, w: L, h: 0.8, height: 1.0, tone: b.tone });
      if (Math.min(inner.w, inner.h) >= 9.2) {
        const cx = inner.x + inner.w / 2, cy = inner.y + inner.h / 2, sl = Math.min(3.2, (alongX ? inner.w : inner.h) * 0.35);
        fit.push(alongX
          ? { kind: 'counter', x: cx - sl / 2, y: cy - 0.3, w: sl, h: 0.6, height: 1.9, tone: b.tone }
          : { kind: 'counter', x: cx - 0.3, y: cy - sl / 2, w: 0.6, h: sl, height: 1.9, tone: b.tone });
      }
    }
    obstacles[idx] = walls[0]!;
    obstacles.push(...walls.slice(1), ...fit);
    out.push(it);
  }
  return out;
}

/** The four sides of a box: the middle of each, and its outward normal. */
const SIDES = [[0, 1], [0, -1], [1, 0], [-1, 0]] as const;

/**
 * Where you can climb and where you can hide, from their own random stream (so nothing else in the district moves):
 * a ladder up the side of some flat-roofed buildings, from a spot in the street you can walk to; and a hiding place
 * beside every dumpster and wreck that has open, reachable ground next to it.
 */
function climbAndHide(seed: number, obstacles: Building[], reach: Uint8Array, cols: number): { ladders: Ladder[]; hides: HideSpot[] } {
  const rng = createRng(seed ^ 0x1add3e);
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < cols && reach[Math.floor(y) * cols + Math.floor(x)] === 1;
  const ladders: Ladder[] = [];
  const flat = obstacles.map((b, i) => [b, i] as const)
    .filter(([b]) => (b.kind === 'shop' || b.kind === 'warehouse' || b.kind === 'container' || b.kind === 'bus' || b.kind === 'building' || b.kind === 'lab') && b.w >= 2.2 && b.h >= 2.2 && b.height >= 2.4 && b.height <= 10);
  for (const [b, i] of shuffle(rng, flat)) {
    if (ladders.length >= LADDERS) break;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    for (const [nx, ny] of shuffle(rng, [...SIDES])) {
      const ex = cx + (nx * b.w) / 2, ey = cy + (ny * b.h) / 2; // the middle of this side
      const foot = { x: ex + nx * 0.9, y: ey + ny * 0.9 };
      if (!open(foot.x, foot.y) || !open(foot.x + nx * 0.8, foot.y + ny * 0.8)) continue;
      if (ladders.some((l) => dhypot(l.foot.x - foot.x, l.foot.y - foot.y) < 16)) continue; // spread out
      const inset = Math.min(0.45, b.w / 4, b.h / 4);
      ladders.push({
        id: ladders.length, building: i, foot, top: { x: ex - nx * 0.9, y: ey - ny * 0.9 }, out: { x: nx, y: ny },
        roof: { x0: b.x + inset, y0: b.y + inset, x1: b.x + b.w - inset, y1: b.y + b.h - inset }, height: b.height,
      });
      break;
    }
  }
  const hides: HideSpot[] = [];
  obstacles.forEach((b, i) => {
    if (b.kind !== 'dumpster' && b.kind !== 'wreck') return;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    for (const [nx, ny] of SIDES) {
      const pos = { x: cx + nx * (b.w / 2 + 0.75), y: cy + ny * (b.h / 2 + 0.75) };
      if (!open(pos.x, pos.y)) continue;
      hides.push({ id: hides.length, pos, kind: b.kind, building: i });
      break;
    }
  });
  return { ladders, hides };
}

/** Plain 4-neighbour BFS over a blocked grid (for the connectivity check). */
function bfs(blocked: Uint8Array, cols: number, from: Vec2): Int16Array {
  const out = new Int16Array(cols * cols).fill(UNREACHABLE);
  const q = new Int32Array(cols * cols);
  const start = Math.floor(from.y) * cols + Math.floor(from.x);
  out[start] = 0;
  let h = 0, t = 0;
  q[t++] = start;
  while (h < t) {
    const c = q[h++]!;
    const x = c % cols, y = (c - x) / cols, d = out[c]! + 1;
    for (const n of [x > 0 ? c - 1 : -1, x < cols - 1 ? c + 1 : -1, y > 0 ? c - cols : -1, y < cols - 1 ? c + cols : -1]) {
      if (n < 0 || blocked[n] || out[n] !== UNREACHABLE) continue;
      out[n] = Math.min(d, UNREACHABLE - 1);
      q[t++] = n;
    }
  }
  return out;
}

/**
 * Damage in the streets, with its own random stream: pile-ups of crashed cars (and an overturned
 * bus) across a few street segments, an overrun military checkpoint, and debris everywhere.
 * Pile-ups span the roadway so cars cannot pass; segments never share an intersection, so the
 * grid stays connected.
 */
function streetDamage(seed: number, obstacles: Building[], decor: Decor[], labels: Array<{ name: string; x: number; y: number }>, keepClear: Vec2[]): void {
  const rng = createRng(seed ^ 0xc4a5);
  // interior segments: [vertical?, street line k, segment b]
  const segs: Array<[boolean, number, number]> = [];
  for (let k = 1; k < BLOCKS; k++) for (let b = 0; b < WATER_ROW - 1; b++) segs.push([true, k, b]);
  for (let k = 1; k < WATER_ROW; k++) for (let b = 0; b < BLOCKS; b++) segs.push([false, k, b]);
  const used = new Set<string>();
  const ends = ([v, k, b]: [boolean, number, number]) => (v ? [`${k},${b}`, `${k},${b + 1}`] : [`${b},${k}`, `${b + 1},${k}`]);
  const take = (n: number) => {
    const out: Array<[boolean, number, number]> = [];
    for (const sg of shuffle(rng, segs)) {
      if (out.length >= n) break;
      const e = ends(sg);
      if (e.some((x) => used.has(x))) continue;
      // never in front of a store's door
      const [v, k, b] = sg, c = STREET / 2 + k * PITCH, m = STREET + b * PITCH + BLOCK / 2;
      const mid = v ? { x: c, y: m } : { x: m, y: c };
      if (keepClear.some((d) => dhypot(d.x - mid.x, d.y - mid.y) < 20)) continue;
      e.forEach((x) => used.add(x));
      out.push(sg);
    }
    return out;
  };
  // a box in street-local coords (u across the street from its centre line, v along it from the
  // segment's middle), turned into a world obstacle
  const place = (vert: boolean, c: number, m: number) => (kind: ObstacleKind, u0: number, u1: number, v0: number, v1: number, height: number, tone = range(rng, 0, 1)): Building =>
    vert ? { kind, x: c + u0, y: m + v0, w: u1 - u0, h: v1 - v0, height, tone } : { kind, x: m + v0, y: c + u0, w: v1 - v0, h: u1 - u0, height, tone };
  const deco = (vert: boolean, c: number, m: number) => (kind: Decor['kind'], u: number, v: number, w: number, h: number): Decor =>
    vert ? { kind, x: c + u, y: m + v, w, h } : { kind, x: m + v, y: c + u, w: h, h: w };

  const segsChosen = take(PILEUPS + 1);
  segsChosen.forEach(([vert, k, b], n) => {
    const c = STREET / 2 + k * PITCH, m = STREET + b * PITCH + BLOCK / 2;
    const P = place(vert, c, m), D = deco(vert, c, m);
    const flip = chance(rng, 0.5) ? 1 : -1;
    if (n < PILEUPS) {
      // two cars crashed across the road, a bus on its side behind them, glass and luggage
      obstacles.push(P('wreck', -5.5, 1.5, -1.6, 1.4, 1.9));
      obstacles.push(P('wreck', -1, 5.5, 0.6, 3.5, 1.9));
      obstacles.push(flip > 0 ? P('bus', 1.6, 4.6, -12, -2, 3) : P('bus', -4.6, -1.6, 4, 14, 3));
      decor.push(D('scorch', -3, -3, 5, 4), D('luggage', -2, 4.5, 1.6, 1.2), D('rubble', 2, -1, 2, 2.5), D('litter', -4, -6, 3, 4));
    } else {
      // the checkpoint: sandbag walls from both kerbs, an army truck, a barricade, a floodlight
      obstacles.push(P('sandbag', -5, -1.9, -0.5, 0.6, 1.1), P('sandbag', 1.9, 5, -0.5, 0.6, 1.1));
      obstacles.push(P('truck', -4.3, -1.3, 2.5, 10.5, 3.2));
      obstacles.push(P('barricade', 0.6, 4.6, -4, -3.4, 1.6, 0.5));
      decor.push(D('checkpoint', 3.6, 1.8, 0.4, 0.4), D('luggage', 1, 3.5, 1.5, 1.2), D('litter', -1, -7, 3, 3));
      labels.push({ name: 'Checkpoint', x: vert ? c : m, y: vert ? m : c });
    }
  });
  // debris along the streets: paper and trash, a few abandoned suitcases, scorch marks, rubble
  for (let k = 0; k < 110; k++) {
    const vert = chance(rng, 0.5), line = STREET / 2 + int(rng, 0, BLOCKS) * PITCH, along = range(rng, 2, MAP_SIZE - 2);
    const off = range(rng, -4.2, 4.2);
    const r = next(rng);
    const kind: Decor['kind'] = r < 0.62 ? 'litter' : r < 0.74 ? 'luggage' : r < 0.88 ? 'scorch' : 'rubble';
    const size = kind === 'luggage' ? 1.2 : kind === 'litter' ? range(rng, 1.5, 3.5) : range(rng, 1.5, 3);
    const x = vert ? line + off : along, y = vert ? along : line + off;
    if (y > STREET + WATER_ROW * PITCH - 1) continue; // not in the harbour
    decor.push({ kind, x: x - size / 2, y: y - size / 2, w: size, h: size * (kind === 'luggage' ? 0.7 : 1) });
  }
}

interface BlockKit {
  bx: number; by: number; block: Block; decor: Decor[]; rng: Rng; xr: Rng; edge: boolean;
  /** This block is the gas station (left to the blocks every city has). */
  gas?: boolean;
  tryAdd: (o: Building, pad?: number) => boolean;
  scatter: (kinds: readonly ObstacleKind[], n: number) => void;
  lampCorners: () => void;
}

/**
 * The blocks only the newer cities have (Redwater's woods, lakeside, estate and labs; Kessington's army-held
 * streets). True if it filled the block; false leaves it to the blocks every city has.
 */
function themedBlock(theme: Theme, district: District, i: number, j: number, k: BlockKit): boolean {
  const { bx, by, block, decor, rng, tryAdd, scatter, lampCorners } = k;
  const at = (lo: number, hi: number) => range(rng, lo, hi);
  const house = (x: number, y: number, w: number, h: number, height: number) => tryAdd({ kind: 'house', x, y, w, h, height, tone: next(rng) });
  if (theme === 'lake' && district === 'residential') {
    // cabins among the pines, a dirt track, a log pile by the door
    decor.push({ kind: 'grass', x: bx + 0.5, y: by + 0.5, w: BLOCK - 1, h: BLOCK - 1 });
    decor.push({ kind: 'dirt', x: bx + at(2, 10), y: by + at(2, 10), w: at(8, 14), h: at(6, 12) });
    for (const [lx, ly] of [[2, 2], [16, 3], [3, 17], [17, 16]] as const) if (chance(rng, 0.62)) house(bx + lx + at(0, 2), by + ly + at(0, 2), at(6, 8.5), at(5.5, 7.5), at(3.6, 5));
    if (chance(rng, 0.6)) tryAdd(prop('logs', bx + at(1, 24), by + at(1, 20), chance(rng, 0.5), rng));
    for (let n = int(rng, 4, 8); n > 0; n--) tryAdd(prop(chance(rng, 0.25) ? 'deadtree' : 'tree', bx + at(1, BLOCK - 2), by + at(1, BLOCK - 2), false, rng), 1.4);
    if (chance(rng, 0.4)) tryAdd(prop(chance(rng, 0.5) ? 'car' : 'wreck', bx + 12, by + 12, chance(rng, 0.5), rng));
    if (theme === 'lake' && chance(rng, 0.3)) lampCorners();
    return true;
  }
  if (theme === 'lake' && district === 'outskirts') {
    // a clearing: the campsite people fled to, tents left standing, a fire long out
    decor.push({ kind: 'dirt', x: bx + 1, y: by + 1, w: BLOCK - 2, h: BLOCK - 2 });
    if (theme === 'lake' && j === WATER_ROW - 1) { // the shore: boathouses with their doors to the water
      for (const lx of [2, 17]) if (chance(rng, 0.75)) tryAdd({ kind: 'shop', x: bx + lx, y: by + at(14, 18), w: at(7, 9), h: at(7, 9), height: at(3.4, 4.4), tone: next(rng) });
      scatter(['barrel', 'bench', 'logs'], int(rng, 1, 3));
      lampCorners();
      block.landmark = 'Boathouses';
      return true;
    }
    for (let n = int(rng, 2, 5); n > 0; n--) tryAdd(prop('tent', bx + at(1, 25), by + at(1, 25), chance(rng, 0.5), rng), 1.4);
    decor.push({ kind: 'scorch', x: bx + at(10, 18), y: by + at(10, 18), w: 2.5, h: 2.5 });
    scatter(['deadtree', 'logs', 'wreck', 'tree'], int(rng, 2, 4));
    if (i === 0 || i === BLOCKS - 1) block.landmark = 'Campsite';
    return true;
  }
  if (theme === 'estate' && district === 'residential') {
    // a villa behind a fence: a lawn, a pool, a car on the drive; the gate in the fence is the gap on one side
    lampCorners();
    decor.push({ kind: 'grass', x: bx + 0.5, y: by + 0.5, w: BLOCK - 1, h: BLOCK - 1 });
    const big = chance(rng, 0.7);
    if (big) house(bx + at(3, 7), by + at(3, 6), at(11, 14), at(9, 11), at(5.5, 7.5));
    else for (const [lx, ly] of [[2, 2], [16, 2], [2, 16], [16, 16]] as const) if (chance(rng, 0.75)) house(bx + lx + at(0, 3), by + ly + at(0, 3), at(7, 9), at(6.5, 8.5), at(4.5, 6));
    if (chance(rng, 0.65)) decor.push({ kind: 'pool', x: bx + at(14, 18), y: by + at(16, 20), w: at(6, 9), h: at(4, 6) });
    if (chance(rng, 0.5)) tryAdd(prop('car', bx + at(3, 6), by + at(20, 22), true, rng));
    for (let n = int(rng, 2, 4); n > 0; n--) tryAdd(prop('tree', bx + at(1, BLOCK - 2), by + at(1, BLOCK - 2), false, rng), 1.6);
    const gap = int(rng, 0, 3); // the fence on every side but one
    for (let side = 0; side < 4; side++) {
      if (side === gap) continue;
      for (let seg = 0; seg < 2; seg++) {
        const a = seg * 15 + 1;
        tryAdd(side < 2
          ? { kind: 'fence', x: bx + a, y: side === 0 ? by + 0.2 : by + BLOCK - 0.45, w: 13, h: 0.25, height: 1.6, tone: 0.5 }
          : { kind: 'fence', x: side === 2 ? bx + 0.2 : bx + BLOCK - 0.45, y: by + a, w: 0.25, h: 13, height: 1.6, tone: 0.5 }, 0.3);
      }
    }
    if (i === 3 && j === 3) block.landmark = 'Pinecrest Estate';
    return true;
  }
  if (theme === 'lab' && district === 'downtown') {
    // a research building: long, pale and low, a fenced yard, hazard stripes, the army at the door
    lampCorners();
    decor.push({ kind: 'plaza', x: bx + 0.5, y: by + 0.5, w: BLOCK - 1, h: BLOCK - 1 });
    const wide = chance(rng, 0.5);
    tryAdd({ kind: 'lab', x: bx + 2, y: by + 2, w: wide ? at(22, 26) : at(12, 15), h: wide ? at(10, 13) : at(18, 24), height: at(6, 9.5), tone: next(rng) });
    decor.push({ kind: 'hazard', x: bx + at(4, 14), y: by + at(18, 22), w: 9, h: 5 });
    scatter(['barrel', 'barrel', 'sandbag', 'container'], int(rng, 1, 3));
    if (chance(rng, 0.35)) tryAdd(prop('truck', bx + at(16, 24), by + at(14, 20), false, rng));
    if (i === 3 && j === 2) block.landmark = 'Redwater Research';
    return true;
  }
  if (theme === 'blockade' && (district === 'downtown' || district === 'residential') && chance(k.xr, 0.42)) {
    // an army post where a block used to be: tents in rows, sandbag walls, a truck, the floodlight
    lampCorners();
    decor.push({ kind: 'lot', x: bx, y: by, w: BLOCK, h: BLOCK });
    for (let n = int(rng, 3, 6); n > 0; n--) tryAdd(prop('tent', bx + at(1, 25), by + at(1, 25), chance(rng, 0.5), rng), 1.2);
    for (let n = int(rng, 1, 3); n > 0; n--) tryAdd(prop('sandbag', bx + at(1, 24), by + at(1, 27), chance(rng, 0.5), rng), 0.8);
    if (chance(rng, 0.6)) tryAdd(prop('truck', bx + at(2, 24), by + at(2, 20), chance(rng, 0.5), rng));
    decor.push({ kind: 'checkpoint', x: bx + at(3, 26), y: by + at(3, 26), w: 0.4, h: 0.4 });
    if (chance(rng, 0.5)) decor.push({ kind: 'scorch', x: bx + at(4, 22), y: by + at(4, 22), w: 3, h: 3 });
    if (i === 3 && j === 3) block.landmark = 'Army post';
    return true;
  }
  return newerBlock(theme, district, i, j, k);
}

/** Dustwater's and Ashmoor's blocks: desert, oil field, salt flats; floodwater, wasteland, ruins. */
function newerBlock(theme: Theme, district: District, i: number, j: number, k: BlockKit): boolean {
  const { bx, by, block, decor, rng, tryAdd, scatter, lampCorners } = k;
  const at = (lo: number, hi: number) => range(rng, lo, hi);
  const house = (x: number, y: number, w: number, h: number, height: number) => tryAdd({ kind: 'house', x, y, w, h, height, tone: next(rng) });
  const shop = (x: number, y: number, w: number, h: number, height: number) => tryAdd({ kind: 'shop', x, y, w, h, height, tone: next(rng) });
  const ruin = (x: number, y: number, w: number, h: number, height: number) => tryAdd({ kind: 'ruin', x, y, w, h, height, tone: next(rng) });
  const floor = (kind: Decor['kind']) => decor.push({ kind, x: bx, y: by, w: BLOCK, h: BLOCK });
  const patch = (kind: Decor['kind'], lo: number, hi: number) => decor.push({ kind, x: bx + at(0, BLOCK - hi), y: by + at(0, BLOCK - hi), w: at(lo, hi), h: at(lo, hi) });
  const some = (kind: ObstacleKind, lo: number, hi: number, pad = 1.4) => { for (let n = int(rng, lo, hi); n > 0; n--) tryAdd(prop(kind, bx + at(1, BLOCK - 3), by + at(1, BLOCK - 3), chance(rng, 0.5), rng), pad); };
  const lots = (fill: (x: number, y: number) => void) => { for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) if (!(a === 1 && b === 1)) fill(bx + a * 10, by + b * 10); };
  if (k.gas && district === 'outskirts') return false; // the gas station, as in every city

  if (theme === 'desert') {
    floor('sand');
    if (district === 'residential') { // flat-roofed adobe round a yard, a mud wall in places, a car baking in the sun
      lots((x, y) => {
        const r = next(rng);
        if (r < 0.62) house(x + at(1, 3), y + at(1, 3), at(5.5, 7), at(5.5, 7), at(3.2, 4.6));
        else if (r < 0.82) shop(x + at(0.8, 2.5), y + at(0.8, 2.5), at(6, 7.4), at(5.5, 7), at(3.4, 4.2));
        else decor.push({ kind: 'dirt', x: x + 1, y: y + 1, w: 8, h: 8 });
      });
      if (chance(rng, 0.5)) tryAdd({ kind: 'fence', x: bx + 1.5, y: by + 0.2, w: at(8, 14), h: 0.35, height: 1.4, tone: 0.8 }, 1);
      some('cactus', 0, 2, 1);
      scatter(['barrel', 'wreck', 'car'], int(rng, 0, 2));
      if (chance(rng, 0.5)) lampCorners();
      if (i === 3 && j === 2) block.landmark = 'Old town';
      return true;
    }
    if (district === 'park') { // the open desert between the streets: cactus, boulders, a car that never made it
      patch('dirt', 6, 14);
      some('cactus', 4, 8, 1.6);
      some('rock', 1, 3, 1.6);
      some('deadtree', 0, 2);
      if (chance(rng, 0.4)) tryAdd(prop('wreck', bx + at(4, 20), by + at(4, 18), chance(rng, 0.5), rng));
      if (i === 2 && j === 4) block.landmark = PARK_NAME.desert;
      return true;
    }
    if (district === 'outskirts') { // a camp of the ones who ran, or nothing at all
      if (chance(rng, 0.4)) {
        some('tent', 2, 4, 1.4);
        decor.push({ kind: 'scorch', x: bx + at(10, 18), y: by + at(10, 18), w: 2.5, h: 2.5 });
        if (i === 0 && j === 3) block.landmark = 'Nomad camp';
      }
      some('rock', 1, 3, 1.6);
      some('cactus', 1, 4, 1.4);
      scatter(['wreck', 'barrel', 'deadtree'], int(rng, 1, 3));
      return true;
    }
  }

  if (theme === 'oilfield') {
    if (district === 'industrial') {
      floor('sand');
      patch('lot', 10, 18);
      lampCorners(); // the floodlights on their masts
      if ((i + j) % 3 === 0) { // a tank farm: fat round tanks inside a sandbagged bund
        for (const [tx, ty] of [[2, 2], [14, 2], [2, 15], [14, 15]] as const) if (chance(rng, 0.8)) tryAdd(prop('tank', bx + tx + at(0, 3), by + ty + at(0, 3), false, rng), 1.2);
        if (i === 3 || i === 4) block.landmark = 'Tank farm';
      } else { // well heads: pump jacks nodding over the sand, a truck, drums of something
        for (let n = int(rng, 2, 4); n > 0; n--) tryAdd(prop('jack', bx + at(1, 26), by + at(1, 22), chance(rng, 0.5), rng), 2);
        if (chance(rng, 0.6)) tryAdd(prop('truck', bx + at(2, 24), by + at(2, 20), chance(rng, 0.5), rng));
        if (chance(rng, 0.4)) tryAdd({ kind: 'warehouse', x: bx + at(1, 14), y: by + at(1, 16), w: at(10, 13), h: at(7, 9), height: at(5, 6.5), tone: next(rng) });
        if (i === 2 && j === 2) block.landmark = 'Well site';
      }
      scatter(['barrel', 'barrel', 'container'], int(rng, 1, 3));
      return true;
    }
    if (district === 'residential') { // the crew camp: rows of trailers, a canteen, pickups left running dry
      floor('dirt');
      lampCorners();
      for (let r = 0; r < 3; r++) {
        if (chance(rng, 0.75)) shop(bx + at(1, 4), by + 1.5 + r * 9.5, at(9, 11), at(3.4, 4), at(3.2, 3.6));
        if (chance(rng, 0.65)) house(bx + at(16, 19), by + 1.5 + r * 9.5, at(7, 9), at(5.5, 6.5), at(3.4, 4));
      }
      scatter(['car', 'barrel', 'dumpster'], int(rng, 1, 3));
      if (i === 4 && j === 4) block.landmark = 'Crew camp';
      return true;
    }
    if (district === 'outskirts') {
      floor('sand');
      some('rock', 1, 3, 1.6);
      some('cactus', 1, 3, 1.4);
      if (chance(rng, 0.4)) tryAdd(prop('jack', bx + at(4, 22), by + at(4, 18), chance(rng, 0.5), rng), 2);
      scatter(['wreck', 'barrel'], int(rng, 0, 2));
      return true;
    }
  }

  if (theme === 'saltflat') {
    if (district === 'outskirts') { // white crust to the horizon, nowhere to hide
      floor('salt');
      if (chance(rng, 0.5)) patch('sand', 6, 12);
      some('rock', 1, 4, 1.6); // boulders: the only cover out here, so there is some in every block
      if (chance(rng, 0.45)) { // a convoy that never got out: a truck and the cars behind it, nose to tail
        const along = chance(rng, 0.5), x0 = bx + at(2, 8), y0 = by + at(2, 8);
        tryAdd(prop('truck', x0, y0, along, rng), 0.6);
        for (let n = 1; n <= 2; n++) tryAdd(prop('wreck', along ? x0 + n * 9.5 : x0, along ? y0 : y0 + n * 9.5, along, rng), 0.6);
      } else scatter(['wreck', 'wreck', 'barrel'], int(rng, 1, 2));
      if (chance(rng, 0.3)) tryAdd(prop(chance(rng, 0.5) ? 'deadtree' : 'cactus', bx + at(2, 26), by + at(2, 26), false, rng));
      if (chance(rng, 0.2)) decor.push({ kind: 'scorch', x: bx + at(4, 22), y: by + at(4, 22), w: 3, h: 3 });
      return true;
    }
    if (district === 'residential') { // the motel by the highway, its rooms in a row, a few houses behind
      floor('lot');
      lampCorners();
      shop(bx + 2, by + at(1.5, 3), at(20, 24), at(6, 7), at(3.6, 4.2)); // the motel's row of rooms
      house(bx + at(2, 5), by + at(17, 19), at(6, 7.5), at(6, 7.5), at(3.6, 4.6));
      house(bx + at(15, 18), by + at(17, 19), at(6, 7.5), at(6, 7.5), at(3.6, 4.6));
      scatter(['car', 'wreck', 'barrel', 'dumpster'], int(rng, 1, 3));
      if (i === 3 && j === 2) block.landmark = 'Starlite Motel';
      return true;
    }
    if (district === 'industrial') { // the salt works: a long shed, the heaps, the trucks that hauled it
      floor('salt');
      lampCorners();
      tryAdd({ kind: 'warehouse', x: bx + 1, y: by + 1, w: at(14, 18), h: at(8, 10), height: at(5.5, 7), tone: next(rng) });
      for (let n = int(rng, 2, 4); n > 0; n--) decor.push({ kind: 'rubble', x: bx + at(2, 24), y: by + at(14, 26), w: at(2, 4), h: at(2, 4) });
      some('truck', 1, 2, 1.6);
      scatter(['barrel', 'container'], int(rng, 1, 2));
      block.landmark = YARD_NAME.saltflat;
      return true;
    }
  }

  if (theme === 'marsh') {
    if (district === 'residential') { // houses standing in the floodwater, a car up to its doors, the trees drowning
      floor('grass');
      lots((x, y) => { if (chance(rng, 0.72)) house(x + at(1.2, 3), y + at(1.2, 3), at(5.5, 7), at(5.5, 7), at(3.6, 5.4)); });
      for (let n = int(rng, 2, 4); n > 0; n--) patch('flood', 8, 16);
      some('deadtree', 1, 3);
      if (chance(rng, 0.5)) tryAdd(prop(chance(rng, 0.5) ? 'wreck' : 'car', bx + 11.5, by + 12, chance(rng, 0.5), rng));
      if (chance(rng, 0.35)) lampCorners();
      return true;
    }
    if (district === 'park') { // the bog: black water, reeds, trees dead to the knee
      floor('flood');
      for (let n = int(rng, 2, 3); n > 0; n--) patch('weeds', 5, 10);
      some('deadtree', 5, 9, 1.6);
      some('tree', 1, 3, 1.6);
      if (chance(rng, 0.5)) some('logs', 1, 2);
      if (i === 2 && j === 3) block.landmark = PARK_NAME.marsh;
      return true;
    }
    if (district === 'outskirts') { // the boat sheds, up on the higher ground
      floor('dirt');
      patch('flood', 8, 14);
      for (const lx of [2, 17]) if (chance(rng, 0.7)) shop(bx + lx, by + at(2, 18), at(7, 9), at(6, 8), at(3.4, 4.4));
      scatter(['logs', 'barrel', 'wreck'], int(rng, 1, 3));
      if (i === 0 && j === 2) block.landmark = 'Boat sheds';
      return true;
    }
  }

  if (theme === 'wasteland' || theme === 'ruins') {
    if (district === 'downtown') {
      floor(theme === 'ruins' ? 'plaza' : 'ash');
      // four lots: a burnt-out shell on most, a crater or a heap of what fell on the rest
      for (const [lx, ly] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
        const x0 = bx + lx * 15.5 + 0.8, y0 = by + ly * 15.5 + 0.8;
        if (chance(rng, theme === 'ruins' ? 0.72 : 0.6)) {
          const w = at(9, 12.5), h = at(9, 12.5);
          ruin(x0 + at(0, 12.8 - w), y0 + at(0, 12.8 - h), w, h, theme === 'ruins' ? at(6, 16) : at(4, 9));
        } else if (chance(rng, 0.5)) {
          decor.push({ kind: 'crater', x: x0 + 1, y: y0 + 1, w: at(7, 10), h: at(7, 10) });
        } else {
          decor.push({ kind: 'rubble', x: x0 + 1, y: y0 + 1, w: at(5, 9), h: at(5, 9) });
          if (chance(rng, 0.6)) shop(x0 + 2, y0 + 2, at(6, 8), at(5.5, 7), at(3.4, 4.2)); // one still standing, the way in open
        }
      }
      for (let n = int(rng, 1, 3); n > 0; n--) decor.push({ kind: 'rubble', x: bx + at(1, 24), y: by + at(1, 24), w: at(2, 4), h: at(2, 4) });
      scatter(['wreck', 'wreck', 'barricade'], int(rng, 0, 2));
      if (i === 3 && j === 2) block.landmark = theme === 'ruins' ? 'Ground zero' : 'The burnt mile';
      return true;
    }
    if (district === 'park') {
      floor('ash');
      if (theme === 'ruins') { // the army's last camp, dug in among the rubble
        lampCorners();
        some('tent', 3, 5, 1.2);
        some('sandbag', 2, 4, 0.8);
        if (chance(rng, 0.7)) tryAdd(prop('truck', bx + at(2, 24), by + at(2, 20), chance(rng, 0.5), rng));
        decor.push({ kind: 'checkpoint', x: bx + at(3, 26), y: by + at(3, 26), w: 0.4, h: 0.4 });
        if (i === 1 && j === 4) block.landmark = 'Last camp';
        return true;
      }
      some('deadtree', 6, 11, 1.4); // an orchard burnt to sticks
      decor.push({ kind: 'crater', x: bx + at(4, 16), y: by + at(4, 16), w: at(6, 9), h: at(6, 9) });
      if (i === 2 && j === 4) block.landmark = PARK_NAME.wasteland;
      return true;
    }
    if (district === 'residential') { // a street of houses: some gutted to the walls, some still with a door that shuts
      floor('ash');
      lots((x, y) => {
        const r = next(rng);
        if (r < 0.4) ruin(x + at(1, 3), y + at(1, 3), at(5.5, 7), at(5.5, 7), at(2.4, 4));
        else if (r < 0.78) house(x + at(1, 3), y + at(1, 3), at(5.5, 7), at(5.5, 7), at(3.6, 5));
        else decor.push({ kind: 'rubble', x: x + 1.5, y: y + 1.5, w: at(4, 7), h: at(4, 7) });
      });
      some('deadtree', 0, 2);
      if (chance(rng, 0.5)) tryAdd(prop('wreck', bx + 11.5, by + 12, chance(rng, 0.5), rng));
      if (chance(rng, 0.4)) decor.push({ kind: 'scorch', x: bx + at(4, 22), y: by + at(4, 22), w: 3, h: 3 });
      return true;
    }
    if (district === 'outskirts') {
      floor('ash');
      if (chance(rng, 0.5)) decor.push({ kind: 'crater', x: bx + at(3, 18), y: by + at(3, 18), w: at(6, 10), h: at(6, 10) });
      some('rock', 0, 2, 1.6);
      scatter(['wreck', 'wreck', 'deadtree', 'barricade'], int(rng, 2, 4));
      if (chance(rng, 0.4)) { const w = at(5, 8), h = at(5, 7); ruin(bx + at(1, BLOCK - w - 1), by + at(1, BLOCK - h - 1), w, h, at(2.4, 4)); }
      return true;
    }
  }
  return false;
}

/**
 * A port city on a street grid: downtown towers, residential streets, a park, docklands on the
 * harbour, and desolate outskirts. Obstacles only ever sit inside blocks (or the harbour), so the
 * street grid stays open and connected.
 */
export function generateMap(seed: number, theme: Theme = 'downtown'): MapData {
  if (theme === 'woods') return generateWoods(seed);
  if (theme === 'dusttown') return generateDustTown(seed);
  if (theme === 'wellfield') return generateWellField(seed);
  if (theme === 'saltpan') return generateSaltPan(seed);
  if (theme === 'drowned') return generateDrowned(seed);
  if (theme === 'burnt') return generateBurnt(seed);
  if (theme === 'zero') return generateZero(seed);
  if (theme === 'redzone') return generateRedzone(seed);
  if (theme === 'yards') return generateYards(seed);
  if (theme === 'lakeside') return generateLakeside(seed);
  if (theme === 'pinecrest') return generatePinecrest(seed);
  if (theme === 'research') return generateResearch(seed);
  if (theme === 'midtown') return generateMidtown(seed);
  if (theme === 'harbour') return generateHarbour(seed);
  if (theme === 'headland') return generateHeadland(seed);
  const rng = createRng(seed);
  const xr = createRng(seed ^ 0xb111d5); // the buildings added later have their own stream, so the rest of the city does not move
  const districts = assignDistricts(rng, theme);
  const storeBlocks = chooseStorefronts(seed, districts);
  const special = chooseSpecialBlocks(seed, districts, storeBlocks);
  const labels: Array<{ name: string; x: number; y: number }> = [];
  const obstacles: Building[] = [];
  const decor: Decor[] = [];
  const blocks: Block[] = [];

  for (let i = 0; i < BLOCKS; i++) {
    for (let j = 0; j < BLOCKS; j++) {
      const bx = STREET + i * PITCH;
      const by = STREET + j * PITCH;
      const district = districts[i]![j]!;
      const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
      blocks.push(block);
      const inBlock: Building[] = [];
      const tryAdd = (o: Building, pad = 1.8): boolean => {
        if (o.x < bx || o.y < by || o.x + o.w > bx + BLOCK || o.y + o.h > by + BLOCK) return false;
        if (inBlock.some((q) => overlaps(o, q, pad))) return false;
        inBlock.push(o);
        return true;
      };
      const front = storeBlocks.get(i * BLOCKS + j);
      if (front) tryAdd({ kind: 'store', x: front.x, y: front.y, w: front.w, h: front.h, height: 5, tone: 0.5 });
      const edge = i === 1 || i === BLOCKS - 2 || j === 1; // the town thins out toward the outskirts


      const lampCorners = () => {
        for (const [cx, cy] of [[bx + 0.3, by + 0.3], [bx + BLOCK - 0.7, by + BLOCK - 0.7], [bx + 0.3, by + BLOCK - 0.7], [bx + BLOCK - 0.7, by + 0.3]]) {
          if (!chance(rng, 0.55)) continue;
          if (chance(rng, 0.18)) {
            // knocked down: the pole lies along the kerb (no collision, you step over it)
            const alongX = chance(rng, 0.5), dir = cx! < bx + BLOCK / 2 ? 1 : -1, dirY = cy! < by + BLOCK / 2 ? 1 : -1;
            decor.push(alongX
              ? { kind: 'fallenlamp', x: dir > 0 ? cx! : cx! - 7, y: cy!, w: 7, h: 0.3 }
              : { kind: 'fallenlamp', x: cx!, y: dirY > 0 ? cy! : cy! - 7, w: 0.3, h: 7 });
          } else tryAdd(prop('lamp', cx!, cy!, false, rng), 0.5);
        }
      };
      const scatter = (kinds: readonly ObstacleKind[], n: number) => {
        for (let k = 0; k < n; k++) {
          const kind = pick(rng, kinds);
          const [a, b] = PROP[kind]!;
          const rot = chance(rng, 0.5);
          tryAdd(prop(kind, bx + range(rng, 0.5, BLOCK - Math.max(a, b) - 0.5), by + range(rng, 0.5, BLOCK - Math.max(a, b) - 0.5), rot, rng));
        }
      };

      if (special.hospital === i * BLOCKS + j) {
        // Mercy Hospital: a pale block of wards, ambulances abandoned at the doors
        block.landmark = HOSPITAL_NAME[theme] ?? 'Mercy Hospital';
        decor.push({ kind: 'plaza', x: bx + 0.5, y: by + 0.5, w: BLOCK - 1, h: BLOCK - 1 });
        lampCorners();
        tryAdd({ kind: 'hospital', x: bx + 3, y: by + 2.5, w: 22, h: 14, height: 10, tone: 0.5 });
        tryAdd({ ...prop('ambulance', bx + 4, by + 20, false, rng) }, 1);
        tryAdd({ ...prop('ambulance', bx + 14, by + 21.5, false, rng) }, 1);
        tryAdd(prop('barricade', bx + 23, by + 25, false, rng));
        decor.push({ kind: 'luggage', x: bx + 11, y: by + 24, w: 2, h: 1.5 }, { kind: 'litter', x: bx + 6, y: by + 25, w: 5, h: 3 });
        obstacles.push(...inBlock);
        continue;
      }

      // ---- the newer cities' own blocks (the rest fall through to the ones every city has)
      if (themedBlock(theme, district, i, j, { bx, by, block, decor, tryAdd, scatter, lampCorners, rng, xr, edge, gas: special.gas === i * BLOCKS + j })) { obstacles.push(...inBlock); continue; }

      switch (district) {
        case 'downtown': {
          lampCorners();
          // four lots split by alleys; towers on most, a plaza on the rest
          for (const [lx, ly] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
            const x0 = bx + lx! * 15.5 + 0.8, y0 = by + ly! * 15.5 + 0.8;
            if (chance(rng, 0.82)) {
              const w = range(rng, 10, 12.8), h = range(rng, 10, 12.8);
              const t: Building = { kind: 'tower', x: x0 + range(rng, 0, 12.8 - w), y: y0 + range(rng, 0, 12.8 - h), w, h, height: range(rng, 12, 24), tone: range(rng, 0, 1) };
              if (chance(xr, 0.35)) { t.kind = 'building'; t.height = range(xr, 6.5, 9.5); } // an older, lower block among the towers: a flat roof you can get up on
              tryAdd(t);
            } else {
              decor.push({ kind: 'plaza', x: x0, y: y0, w: 12.8, h: 12.8 });
              const kiosk = chance(xr, 0.5);
              if (kiosk) tryAdd({ kind: 'shop', x: x0 + 1, y: y0 + 1, w: range(xr, 5, 7), h: range(xr, 4.5, 6), height: range(xr, 3.4, 4.4), tone: range(xr, 0, 1) }); // a kiosk
              tryAdd(prop('bench', x0 + 3, y0 + (kiosk ? 8.5 : 6), false, rng));
              tryAdd(prop('tree', x0 + (kiosk ? 10 : 9), y0 + 3, false, rng));
            }
          }
          scatter(['dumpster', 'barricade', 'wreck'], int(rng, 0, 2));
          if (chance(rng, 0.5)) decor.push({ kind: 'rubble', x: bx + range(rng, 1, 24), y: by + range(rng, 1, 24), w: range(rng, 2, 4), h: range(rng, 2, 4) });
          break;
        }
        case 'residential': {
          lampCorners();
          decor.push({ kind: 'grass', x: bx + 0.5, y: by + 0.5, w: BLOCK - 1, h: BLOCK - 1 });
          if (edge) decor.push({ kind: 'dirt', x: bx + range(rng, 1, 12), y: by + range(rng, 1, 12), w: range(rng, 8, 16), h: range(rng, 8, 16) });
          // a 3x3 grid of house lots, a few left empty or with a car in the drive
          for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
            if (a === 1 && b === 1) continue; // back gardens meet in the middle
            const lx = bx + a * 10, ly = by + b * 10;
            if (chance(rng, 0.8)) {
              const w = range(rng, 5.5, 7.2), h = range(rng, 5.5, 7.2);
              tryAdd({ kind: 'house', x: lx + range(rng, 1.2, 8.8 - w), y: ly + range(rng, 1.2, 8.8 - h), w, h, height: range(rng, 3.6, 6), tone: range(rng, 0, 1) });
            } else if (chance(xr, 0.5)) { // a corner shop, flat roofed
              const w = range(xr, 6, 7.6), h = range(xr, 5.5, 7.2);
              tryAdd({ kind: 'shop', x: lx + range(xr, 0.8, 8.8 - w), y: ly + range(xr, 0.8, 8.8 - h), w, h, height: range(xr, 3.6, 4.6), tone: range(xr, 0, 1) });
            } else {
              decor.push({ kind: 'weeds', x: lx + 0.8, y: ly + 0.8, w: 8.4, h: 8.4 }); // an overgrown empty lot
            }
            if (chance(rng, 0.35)) tryAdd(prop(edge && chance(rng, 0.6) ? 'deadtree' : 'tree', lx + range(rng, 1, 8), ly + range(rng, 1, 8), false, rng), 0.8);
          }
          if (chance(rng, 0.5)) tryAdd(prop(chance(rng, 0.5) ? 'car' : 'wreck', bx + 11.5, by + 12, false, rng));
          // fences along part of the front, with gaps
          if (chance(rng, 0.6)) {
            const along = chance(rng, 0.5);
            for (let s = 0; s < 3; s++) {
              if (chance(rng, 0.45)) continue;
              const f: Building = along
                ? { kind: 'fence', x: bx + s * 10 + 1.5, y: by + 0.2, w: 6, h: 0.25, height: 1.3, tone: 0.5 }
                : { kind: 'fence', x: bx + 0.2, y: by + s * 10 + 1.5, w: 0.25, h: 6, height: 1.3, tone: 0.5 };
              tryAdd(f, 1.2);
            }
          }
          break;
        }
        case 'park': {
          decor.push({ kind: 'grass', x: bx, y: by, w: BLOCK, h: BLOCK });
          const woods = theme === 'edge' || theme === 'lake'; // no lamps out here: thick trees, half of them dead
          if (!woods) lampCorners();
          const n = woods ? int(rng, 12, 18) : int(rng, 6, 10);
          for (let k = 0; k < n; k++) tryAdd(prop(woods && chance(rng, 0.45) ? 'deadtree' : 'tree', bx + range(rng, 1, BLOCK - 2), by + range(rng, 1, BLOCK - 2), false, rng), woods ? 1.6 : 2.2);
          if (!woods) scatter(['bench', 'bench', 'barricade'], int(rng, 1, 3));
          if (theme !== 'lake') block.landmark = PARK_NAME[theme] ?? (woods ? 'Halden Woods' : 'Halden Park'); // (a town in the pines names none: they are everywhere)
          break;
        }
        case 'industrial': {
          if (theme === 'docks' || theme === 'rail') lampCorners();
          if ((theme === 'docks' && j === RAIL_ROW) || (theme === 'rail' && j % 2 === 1)) {
            // the rail yard: two tracks across the block, freight wagons standing on them
            for (const ty of [8, 21]) {
              decor.push({ kind: 'rails', x: bx, y: by + ty - 1, w: BLOCK, h: 2 });
              for (let k = 0; k < 3; k++) if (chance(rng, 0.6)) tryAdd(prop('container', bx + 1 + k * 9.6, by + ty - 1.3, true, rng), 1.2);
            }
            scatter(['barrel', 'barrel'], int(rng, 0, 2));
            if (i === 3 || i === 4) block.landmark = theme === 'rail' ? 'Freight yard' : 'Rail yard';
            break;
          }
          // a warehouse and rows of shipping containers
          const ww = range(rng, 14, 18), wh = range(rng, 11, 14);
          const left = chance(rng, 0.5);
          tryAdd({ kind: 'warehouse', x: left ? bx + 1 : bx + BLOCK - ww - 1, y: by + range(rng, 1, BLOCK - wh - 1), w: ww, h: wh, height: range(rng, 7, 9), tone: range(rng, 0, 1) });
          const cx0 = left ? bx + ww + 3.5 : bx + 1;
          for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
            if (chance(rng, 0.3)) continue;
            const o = prop('container', cx0 + c * 4.6, by + 1 + r * 9.4, false, rng);
            if (chance(rng, 0.35)) o.height = 5.4; // stacked two high
            tryAdd(o, 1.6);
          }
          decor.push({ kind: 'lot', x: bx, y: by, w: BLOCK, h: BLOCK });
          scatter(['barrel', 'barrel', 'dumpster'], int(rng, 1, 3));
          if (i === 3 || i === 4) block.landmark = YARD_NAME[theme] ?? 'Docklands';
          break;
        }
        case 'outskirts': {
          decor.push({ kind: 'dirt', x: bx, y: by, w: BLOCK, h: BLOCK });
          if (special.gas === i * BLOCKS + j) {
            block.landmark = theme === 'blockade' ? 'Checkpoint fuel' : 'Gas station';
            tryAdd({ kind: 'shop', x: bx + 2, y: by + 2, w: 10, h: 7, height: 4.2, tone: 0.3 });
            decor.push({ kind: 'canopy', x: bx + 8, y: by + 13, w: 16, h: 11 });
            for (const px of [12, 19]) tryAdd(prop('pump', bx + px, by + 17, false, rng), 1.5);
            scatter(['wreck', 'barrel'], 2);
          } else {
            if (chance(rng, 0.45)) {
              const w = range(rng, 5, 8), h = range(rng, 5, 7);
              tryAdd({ kind: 'shop', x: bx + range(rng, 1, BLOCK - w - 1), y: by + range(rng, 1, BLOCK - h - 1), w, h, height: range(rng, 3.2, 4.5), tone: range(rng, 0, 1) });
            }
            if (chance(xr, 0.6)) { // a shed, a lock-up, a roadside shop
              const w = range(xr, 5, 8), h = range(xr, 5, 7);
              tryAdd({ kind: 'shop', x: bx + range(xr, 1, BLOCK - w - 1), y: by + range(xr, 1, BLOCK - h - 1), w, h, height: range(xr, 3.2, 4.5), tone: range(xr, 0, 1) }, 3);
            }
            scatter(['deadtree', 'deadtree', 'wreck', 'barrel', 'barricade'], int(rng, 2, 5));
          }
          break;
        }
        case 'water':
          break;
      }
      obstacles.push(...inBlock);
    }
  }

  // The harbour: water from the top of the last block row to the map edge, with two piers.
  const waterY = STREET + WATER_ROW * PITCH;
  const pierStreets = shuffle(rng, [1, 2, 3, 4, 5, 6]).slice(0, theme === 'lake' ? 4 : 2).sort((a, b) => a - b); // a lake has jetties all along it
  let x0 = 0;
  for (const k of [...pierStreets, BLOCKS + 1]) {
    const px = k * PITCH; // pier occupies this vertical street's width
    const x1 = k <= BLOCKS ? px : MAP_SIZE;
    if (x1 > x0) obstacles.push({ kind: 'water', x: x0, y: waterY, w: x1 - x0, h: MAP_SIZE - waterY, height: 0, tone: 0 });
    if (k <= BLOCKS) decor.push({ kind: 'pier', x: px, y: waterY, w: STREET, h: MAP_SIZE - waterY - 1 });
    x0 = px + STREET;
  }

  if (theme === 'marsh') { // the water has the streets too: wide sheets of it lying across the crossings
    const fr = createRng(seed ^ 0xf100d);
    for (let n = 0; n < 22; n++) {
      const a = int(fr, 0, BLOCKS), b = int(fr, 0, WATER_ROW - 1), w = range(fr, 8, 18), h = range(fr, 8, 18);
      decor.push({ kind: 'flood', x: STREET / 2 + a * PITCH - w / 2, y: STREET / 2 + b * PITCH - h / 2, w, h });
    }
  }

  // Buildings to walk into, then the streets after the outbreak (pile-ups, an overrun checkpoint, debris), clear of their doors.
  const storeDoors = [...storeBlocks.values()].map((f) => f.door);
  const interiors = carveInteriors(seed, obstacles, storeDoors);
  streetDamage(seed, obstacles, decor, labels, [...storeDoors, ...interiors.map((it) => ({ x: it.door.x + it.out.x * 2, y: it.door.y + it.out.y * 2 }))]);

  // Candidate street points: intersections plus points along every street segment.
  const pts: Vec2[] = [];
  for (let a = 0; a <= BLOCKS; a++) {
    for (let b = 0; b <= BLOCKS; b++) pts.push({ x: STREET / 2 + a * PITCH, y: STREET / 2 + b * PITCH });
    for (let b = 0; b < BLOCKS; b++) {
      for (const f of [0.25, 0.5, 0.75]) {
        const along = STREET + b * PITCH + f * BLOCK;
        pts.push({ x: along, y: STREET / 2 + a * PITCH });
        pts.push({ x: STREET / 2 + a * PITCH, y: along });
      }
    }
  }

  // Kerbside parking for drivable vehicles, between the candidate points.
  const parking: ParkingSpot[] = [];
  for (let a = 0; a <= BLOCKS; a++) for (let b = 0; b < BLOCKS; b++) {
    const along = STREET + b * PITCH + pick(rng, [0.12, 0.38, 0.62, 0.88]) * BLOCK;
    const kerb = STREET / 2 + a * PITCH + (chance(rng, 0.5) ? 1 : -1) * (STREET / 2 - 1.7);
    if (chance(rng, 0.5)) parking.push({ x: along, y: kerb, heading: chance(rng, 0.5) ? 0 : Math.PI });
    else parking.push({ x: kerb, y: along, heading: chance(rng, 0.5) ? Math.PI / 2 : -Math.PI / 2 });
  }

  return finishMap(seed, theme, { obstacles, decor, blocks, labels, interiors, storefronts: [...storeBlocks.values()], pts, parking });
}

/** What a district's own generator hands over: its obstacles, ground, blocks and street points, before the nav grid. */
export interface MapParts {
  obstacles: Building[]; decor: Decor[]; blocks: Block[]; labels: Array<{ name: string; x: number; y: number }>;
  interiors: Interior[]; storefronts: Storefront[]; pts: Vec2[]; parking: ParkingSpot[]; paths?: MapData['paths']; exits?: Vec2[];
}

/** The nav grid, the walkable points joined to one network, the collision hash, ladders and hiding places: the same
 * for every district, whatever made its ground. */
export function finishMap(seed: number, theme: Theme, parts: MapParts): MapData {
  const { obstacles, decor, blocks, labels, interiors, storefronts, pts, parking } = parts;
  // nav grid: mark cells near each obstacle (cheaper than testing every cell against everything)
  const cols = MAP_SIZE;
  const blocked = new Uint8Array(cols * cols);
  for (const b of obstacles) {
    const cx0 = Math.max(0, Math.floor(b.x - NAV_CLEARANCE)), cx1 = Math.min(cols - 1, Math.ceil(b.x + b.w + NAV_CLEARANCE));
    const cy0 = Math.max(0, Math.floor(b.y - NAV_CLEARANCE)), cy1 = Math.min(cols - 1, Math.ceil(b.y + b.h + NAV_CLEARANCE));
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const px = cx + 0.5, py = cy + 0.5;
      const nx = Math.max(b.x, Math.min(px, b.x + b.w)), ny = Math.max(b.y, Math.min(py, b.y + b.h));
      if ((px - nx) ** 2 + (py - ny) ** 2 < NAV_CLEARANCE * NAV_CLEARANCE) blocked[cy * cols + cx] = 1;
    }
  }
  // walkable points, all on one connected street network (a pile-up must never cut part of it off)
  const open = pts.filter((p) => blocked[Math.floor(p.y) * cols + Math.floor(p.x)] === 0);
  const centre = open.reduce((a, b) => (dhypot(b.x - MAP_SIZE / 2, b.y - MAP_SIZE / 2) < dhypot(a.x - MAP_SIZE / 2, a.y - MAP_SIZE / 2) ? b : a));
  const field = bfs(blocked, cols, centre);
  const points = open.filter((p) => field[Math.floor(p.y) * cols + Math.floor(p.x)]! !== UNREACHABLE);
  const reach = new Uint8Array(cols * cols);
  for (let i = 0; i < reach.length; i++) reach[i] = field[i]! !== UNREACHABLE ? 1 : 0;
  // keep store doors clear of parked cars
  const parkingFree = parking.filter((p) => blocked[Math.floor(p.y) * cols + Math.floor(p.x)] === 0 && field[Math.floor(p.y) * cols + Math.floor(p.x)]! !== UNREACHABLE && storefronts.every((f) => dhypot(p.x - f.door.x, p.y - f.door.y) > 7));

  // spatial hash for collision queries
  const gridN = Math.ceil(MAP_SIZE / GRID_CELL);
  const grid: number[][] = Array.from({ length: gridN * gridN }, () => []);
  obstacles.forEach((b, idx) => {
    const gx0 = Math.max(0, Math.floor((b.x - 1) / GRID_CELL)), gx1 = Math.min(gridN - 1, Math.floor((b.x + b.w + 1) / GRID_CELL));
    const gy0 = Math.max(0, Math.floor((b.y - 1) / GRID_CELL)), gy1 = Math.min(gridN - 1, Math.floor((b.y + b.h + 1) / GRID_CELL));
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) grid[gy * gridN + gx]!.push(idx);
  });

  const { ladders, hides } = climbAndHide(seed, obstacles, reach, cols);
  // the floor inside each walk-in building: the cells you can stand on, deepest first
  for (const it of interiors) {
    const cells: Vec2[] = [];
    for (let y = Math.floor(it.y); y < it.y + it.h; y++) for (let x = Math.floor(it.x); x < it.x + it.w; x++) {
      const c = { x: x + 0.5, y: y + 0.5 };
      if (c.x < it.x + WALL || c.y < it.y + WALL || c.x > it.x + it.w - WALL || c.y > it.y + it.h - WALL) continue;
      if (blocked[y * cols + x] === 0 && reach[y * cols + x] === 1) cells.push(c);
    }
    it.spots = cells.sort((a, b) => dhypot(b.x - it.door.x, b.y - it.door.y) - dhypot(a.x - it.door.x, a.y - it.door.y));
  }
  return { size: MAP_SIZE, theme, cols, buildings: obstacles, blocked, reach, ladders, hides, interiors, points, blocks, decor, parking: parkingFree, storefronts, labels, grid, gridCell: GRID_CELL, gridN, ...(parts.paths ? { paths: parts.paths } : {}), ...(parts.exits ? { exits: parts.exits } : {}) };
}

export function districtAt(map: MapData, p: Vec2): Block | null {
  const i = Math.floor((p.x - STREET / 2) / PITCH), j = Math.floor((p.y - STREET / 2) / PITCH);
  return map.blocks.find((b) => b.i === i && b.j === j) ?? null;
}

export function cellOf(map: MapData, p: Vec2): number {
  const cx = Math.max(0, Math.min(map.cols - 1, Math.floor(p.x)));
  const cy = Math.max(0, Math.min(map.cols - 1, Math.floor(p.y)));
  return cy * map.cols + cx;
}

/**
 * 4-neighbour BFS distance (in cells) from a point over walkable cells.
 * The source cell may itself be blocked (player hugging a wall).
 */
export function distanceField(map: MapData, from: Vec2, out?: Int16Array): Int16Array {
  const n = map.cols * map.cols;
  const dist = out ?? new Int16Array(n);
  dist.fill(UNREACHABLE);
  const queue = new Int32Array(n);
  let head = 0, tail = 0;
  const src = cellOf(map, from);
  dist[src] = 0;
  queue[tail++] = src;
  const cols = map.cols;
  const blocked = map.blocked;
  while (head < tail) {
    const c = queue[head++] as number;
    const d = (dist[c] as number) + 1;
    const x = c % cols;
    if (x > 0 && blocked[c - 1] === 0 && dist[c - 1] === UNREACHABLE) { dist[c - 1] = d; queue[tail++] = c - 1; }
    if (x < cols - 1 && blocked[c + 1] === 0 && dist[c + 1] === UNREACHABLE) { dist[c + 1] = d; queue[tail++] = c + 1; }
    if (c >= cols && blocked[c - cols] === 0 && dist[c - cols] === UNREACHABLE) { dist[c - cols] = d; queue[tail++] = c - cols; }
    if (c < n - cols && blocked[c + cols] === 0 && dist[c + cols] === UNREACHABLE) { dist[c + cols] = d; queue[tail++] = c + cols; }
  }
  return dist;
}

export function reachable(map: MapData, from: Vec2, to: Vec2): boolean {
  return (distanceField(map, from)[cellOf(map, to)] as number) !== UNREACHABLE;
}
