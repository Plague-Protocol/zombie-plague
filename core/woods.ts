// The woods (Redwater's first chapter, content v6 on): a forest, not a town. No streets: trails wind between the
// trees, footpaths a couple of strides wide and one logging track a truck can use, all of them joined, with the army's
// firebreak running inside the wire. Clearings open off them: the sawmill, the ranger station under its fire lookout,
// cabins, campsites, a hunters' camp, the trading posts that sell guns. Between the trails it is trees: pines and
// broad oaks close enough that you squeeze between them, dead ones, boulders, fallen trunks, ferns and brush. A river
// runs along the far side. Every random choice is from the seed, and no trigonometry: the server rebuilds it the same.
import { createRng, chance, int, pick, range, shuffle } from './rng';
import { datan2, dhypot } from './dmath';
import { BLOCK, BLOCKS, finishMap, MAP_SIZE, PITCH, prop, STREET, WATER_ROW } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const TRACK = 7; // the logging track: a truck's width and a bit
const FIREBREAK = 5; // inside the wire, cleared by the army
const FOOTPATH = 4.6;
/** How close a trunk may stand to a trail's middle, past its edge (the crowns hang over it). */
const TREE_GAP = 1.4;
const TREE_STEP = 4.4; // one tree tried per square this wide: close enough to be a wood, open enough to squeeze through

type Kind = 'sawmill' | 'ranger' | 'store' | 'cabins' | 'camp' | 'hunters';
interface Clearing { x: number; y: number; r: number; kind: Kind }
interface Seg { ax: number; ay: number; bx: number; by: number; half: number }

/** The shortest distance from p to the segment. */
function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateWoods(seed: number): MapData {
  const rng = createRng(seed ^ 0x7000d5);
  const waterY = STREET + WATER_ROW * PITCH;
  const line = (k: number) => STREET / 2 + k * PITCH;

  // ---- the trail network: the old survey grid's crossings, pushed about, joined by curving trails (a spanning tree,
  // so every part is reachable, and a few loops), the rim kept as the firebreak and one row as the logging track
  const NA = BLOCKS + 1, NB = WATER_ROW + 1;
  const node: Vec2[][] = [];
  for (let a = 0; a < NA; a++) {
    node.push([]);
    for (let b = 0; b < NB; b++) {
      const rimX = a === 0 || a === NA - 1, rimY = b === 0 || b === NB - 1;
      node[a]!.push({ x: line(a) + (rimX ? 0 : range(rng, rimY ? -6 : -9, rimY ? 6 : 9)), y: line(b) + (rimY ? 0 : range(rng, rimX ? -6 : -9, rimX ? 6 : 9)) });
    }
  }
  const trackRow = int(rng, 2, 5), trackCol = int(rng, 2, 6);
  type Edge = { a: [number, number]; b: [number, number]; w: number; track: boolean };
  const all: Edge[] = [];
  for (let a = 0; a < NA; a++) for (let b = 0; b < NB; b++) {
    if (a < NA - 1) {
      const rim = b === 0 || b === NB - 1, track = b === trackRow;
      all.push({ a: [a, b], b: [a + 1, b], w: track ? TRACK : rim ? FIREBREAK : FOOTPATH, track });
    }
    if (b < NB - 1) {
      const rim = a === 0 || a === NA - 1, track = a === trackCol && b < trackRow;
      all.push({ a: [a, b], b: [a, b + 1], w: track ? TRACK : rim ? FIREBREAK : FOOTPATH, track });
    }
  }
  const parent = Array.from({ length: NA * NB }, (_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; } return i; };
  const id = (p: [number, number]) => p[0] * NB + p[1];
  const kept: Edge[] = [];
  const must = (e: Edge) => e.track || e.w === FIREBREAK;
  for (const e of all.filter(must)) { parent[find(id(e.a))] = find(id(e.b)); kept.push(e); }
  for (const e of shuffle(rng, all.filter((e) => !must(e)))) {
    const ra = find(id(e.a)), rb = find(id(e.b));
    if (ra !== rb) { parent[ra] = rb; kept.push(e); } else if (chance(rng, 0.22)) kept.push(e);
  }

  const paths: NonNullable<MapData['paths']> = [];
  const segs: Seg[] = [];
  for (const e of kept) {
    const A = node[e.a[0]]![e.a[1]]!, B = node[e.b[0]]![e.b[1]]!;
    const dx = B.x - A.x, dy = B.y - A.y, l = dhypot(dx, dy) || 1;
    const rimLine = e.w === FIREBREAK;
    const off = rimLine ? 0 : range(rng, e.track ? -5 : -11, e.track ? 5 : 11);
    const C = { x: (A.x + B.x) / 2 - (dy / l) * off, y: (A.y + B.y) / 2 + (dx / l) * off };
    const pts: Vec2[] = [];
    for (let k = 0; k <= 10; k++) {
      const t = k / 10, u = 1 - t;
      pts.push({ x: u * u * A.x + 2 * t * u * C.x + t * t * B.x, y: u * u * A.y + 2 * t * u * C.y + t * t * B.y });
    }
    paths.push({ pts, w: e.w, track: e.track });
    for (let k = 0; k < pts.length - 1; k++) segs.push({ ax: pts[k]!.x, ay: pts[k]!.y, bx: pts[k + 1]!.x, by: pts[k + 1]!.y, half: e.w / 2 });
  }
  // segments by square, each in every square within 8 of it: a query in a square sees everything that near
  const SQ = 16, SN = Math.ceil(MAP_SIZE / SQ);
  const buckets: Seg[][] = Array.from({ length: SN * SN }, () => []);
  for (const s of segs) {
    const x0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - 8) / SQ)), x1 = Math.min(SN - 1, Math.floor((Math.max(s.ax, s.bx) + 8) / SQ));
    const y0 = Math.max(0, Math.floor((Math.min(s.ay, s.by) - 8) / SQ)), y1 = Math.min(SN - 1, Math.floor((Math.max(s.ay, s.by) + 8) / SQ));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) buckets[y * SN + x]!.push(s);
  }
  /** How far past the nearest trail's edge p is (negative: on it); 8 if nothing is near. */
  const offTrail = (px: number, py: number): number => {
    const bx = Math.max(0, Math.min(SN - 1, Math.floor(px / SQ))), by = Math.max(0, Math.min(SN - 1, Math.floor(py / SQ)));
    let best = 8;
    for (const s of buckets[by * SN + bx]!) best = Math.min(best, segDist(px, py, s) - s.half);
    return best;
  };

  // ---- clearings, at crossings well apart: what is in them decides what they are
  const want: Kind[] = ['sawmill', 'ranger', ...Array.from({ length: STORE_COUNT }, (): Kind => 'store'), 'cabins', 'cabins', 'camp', 'camp', 'hunters'];
  const R: Record<Kind, number> = { sawmill: 15, ranger: 12, store: 10, cabins: 12.5, camp: 10.5, hunters: 9.5 };
  const crossings: Array<{ p: Vec2; track: boolean }> = [];
  for (let a = 1; a < NA - 1; a++) for (let b = 1; b < NB - 1; b++) crossings.push({ p: node[a]![b]!, track: b === trackRow || (a === trackCol && b < trackRow) });
  const clearings: Clearing[] = [];
  const order = shuffle(rng, crossings);
  for (const kind of want) {
    const ok = (c: { p: Vec2; track: boolean }) => clearings.every((q) => dhypot(q.x - c.p.x, q.y - c.p.y) > 46) && (kind !== 'sawmill' || c.track);
    const c = order.find(ok) ?? order.find((q) => clearings.every((x) => dhypot(x.x - q.p.x, x.y - q.p.y) > 40));
    if (!c) continue;
    clearings.push({ x: c.p.x, y: c.p.y, r: R[kind], kind });
  }

  // ---- what stands in the clearings
  const obstacles: Building[] = [];
  const decor: Decor[] = [];
  const storefronts: Storefront[] = [];
  const landmarks: Array<{ name: string; at: Vec2 }> = [];
  const overlaps = (o: Building, pad: number) => obstacles.some((q) => o.x < q.x + q.w + pad && q.x < o.x + o.w + pad && o.y < q.y + q.h + pad && q.y < o.y + o.h + pad);
  /** Off every trail (its corners too) and clear of what is already there. */
  const fits = (o: Building, pad = 1.6, trail = 0.8) => {
    if (o.x < 3 || o.y < 3 || o.x + o.w > MAP_SIZE - 3 || o.y + o.h > waterY - 4) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2]] as const) if (offTrail(px, py) < trail) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, trail?: number) => { if (!fits(o, pad, trail)) return false; obstacles.push(o); return true; };
  const at = (lo: number, hi: number) => range(rng, lo, hi);
  /** A building in one of the corners between the trails that meet at a clearing: north of the middle (`north`), or
   * either side; it comes back placed, or null if no corner had room. */
  const corner = (c: Clearing, o: Omit<Building, 'x' | 'y'>, north: boolean | null): Building | null => {
    const sides = shuffle(rng, [-1, 1]), rows = north === null ? shuffle(rng, [true, false]) : [north];
    for (const n of rows) for (const sx of sides) for (const gap of [3, 4.5, 6]) {
      const b: Building = { ...o, x: c.x + (sx > 0 ? gap : -gap - o.w), y: n ? c.y - gap - o.h : c.y + gap };
      if (add(b, 1.6, 0.6)) return b;
    }
    return null;
  };
  /** A cabin north of the clearing's middle, its door (on its south wall, where the game looks for a house's door) on it. */
  const cabin = (c: Clearing, w: number, h: number, height: number) => corner(c, { kind: 'house', w, h, height, tone: at(0, 1) }, true);

  for (const c of clearings) {
    decor.push({ kind: 'clearing', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
    const around = (n: number, kinds: Building['kind'][], from = 0.45, to = 0.95) => {
      for (let k = 0; k < n * 4 && n > 0; k++) {
        const kind = pick(rng, kinds), o = prop(kind, 0, 0, chance(rng, 0.5), rng);
        const fx = at(-1, 1), fy = at(-1, 1), d = dhypot(fx, fy) || 1, r = c.r * at(from, to);
        o.x = c.x + (fx / d) * r - o.w / 2; o.y = c.y + (fy / d) * r - o.h / 2;
        if (add(o, 1.4)) n--;
      }
    };
    switch (c.kind) {
      case 'sawmill': {
        decor.push({ kind: 'dirt', x: c.x - c.r + 2, y: c.y - c.r + 2, w: c.r * 2 - 4, h: c.r * 2 - 4 });
        corner(c, { kind: 'warehouse', w: at(10, 12), h: at(7.5, 8.5), height: at(5.5, 6.5), tone: at(0, 1) }, null);
        around(int(rng, 4, 6), ['logs', 'logs', 'logs', 'barrel']);
        around(1, ['truck'], 0.5, 0.8);
        for (const [ox, oy] of [[-0.7, -0.7], [0.7, 0.7]] as const) add(prop('lamp', c.x + ox * c.r, c.y + oy * c.r, false, rng), 0.5, 0.2); // the yard's floodlights
        landmarks.push({ name: 'Sawmill', at: c });
        break;
      }
      case 'ranger': {
        cabin(c, at(7, 8), at(6, 7), at(3.8, 4.4));
        corner(c, { kind: 'lookout', w: 3.2, h: 3.2, height: 11, tone: 0.5 }, null);
        around(1, ['car'], 0.5, 0.8);
        decor.push({ kind: 'campfire', x: c.x + at(-3, 3), y: c.y + at(2, 5), w: 1.6, h: 1.6 });
        landmarks.push({ name: 'Ranger station', at: c });
        break;
      }
      case 'store': { // a trading post: guns and bait, its door on the clearing
        const b = corner(c, { kind: 'store', w: 9, h: 6.5, height: 5, tone: 0.5 }, null);
        if (b) { // the door on the side facing the clearing's middle
          const n = b.y < c.y;
          storefronts.push({ x: b.x, y: b.y, w: b.w, h: b.h, door: { x: b.x + b.w / 2, y: n ? b.y + b.h + 1.3 : b.y - 1.3 }, facing: { x: 0, y: n ? 1 : -1 } });
        }
        around(int(rng, 1, 3), ['logs', 'barrel', 'wreck']);
        break;
      }
      case 'cabins': {
        for (let k = int(rng, 2, 4); k > 0; k--) cabin(c, at(5.8, 7), at(5.2, 6.4), at(3.4, 4.2)) ?? corner(c, { kind: 'house', w: at(5.8, 7), h: at(5.2, 6.4), height: at(3.4, 4.2), tone: at(0, 1) }, false);
        around(int(rng, 1, 3), ['logs', 'wreck', 'car']);
        decor.push({ kind: 'campfire', x: c.x + at(-3, 3), y: c.y + at(2, 5), w: 1.6, h: 1.6 });
        landmarks.push({ name: 'Cabins', at: c });
        break;
      }
      case 'camp': {
        around(int(rng, 3, 6), ['tent', 'tent', 'tent', 'logs']);
        decor.push({ kind: 'campfire', x: c.x - 0.8, y: c.y - 0.8, w: 1.6, h: 1.6 });
        decor.push({ kind: 'luggage', x: c.x + at(-5, 5), y: c.y + at(-5, 5), w: 1.4, h: 1 });
        landmarks.push({ name: 'Campsite', at: c });
        break;
      }
      case 'hunters': {
        around(int(rng, 2, 3), ['tent', 'logs', 'barrel']);
        around(1, ['truck', 'wreck'], 0.5, 0.85);
        decor.push({ kind: 'campfire', x: c.x - 0.8, y: c.y - 0.8, w: 1.6, h: 1.6 });
        landmarks.push({ name: "Hunters' camp", at: c });
        break;
      }
    }
  }
  const inClearing = (x: number, y: number, pad: number) => clearings.some((c) => dhypot(x - c.x, y - c.y) < c.r + pad);

  // ---- the forest: one tree tried in each square, pushed about; trails and clearings kept open, the river bank bare
  const tr = createRng(seed ^ 0x7ee5);
  for (let y = 3; y < waterY - 5; y += TREE_STEP) for (let x = 3; x < MAP_SIZE - 3; x += TREE_STEP) {
    const px = x + range(tr, 0, TREE_STEP), py = y + range(tr, 0, TREE_STEP), roll = range(tr, 0, 1);
    if (roll > 0.7) continue;
    const off = offTrail(px, py);
    if (off < TREE_GAP || inClearing(px, py, 1.2)) continue;
    let o: Building;
    if (roll < 0.018) o = { ...prop('rock', px, py, chance(tr, 0.5), tr) };
    else {
      const dead = roll > 0.6;
      // a pine (tone < 0.66) stands tall and narrow, an oak (the rest) lower and broad; the dead ones are bare
      const tone = range(tr, 0, 1);
      o = { kind: dead ? 'deadtree' : 'tree', x: px - 0.5, y: py - 0.5, w: 1, h: 1, height: dead ? range(tr, 4.5, 7) : tone < 0.66 ? range(tr, 8, 13.5) : range(tr, 6.5, 9), tone };
    }
    if (!overlaps(o, 1.2)) obstacles.push(o);
  }
  // fallen trunks across the forest floor (never across a trail), boulders, brush and stumps
  for (let k = 0; k < 90; k++) {
    const along = chance(tr, 0.5), L = range(tr, 6, 10);
    const o: Building = { kind: 'trunk', x: range(tr, 4, MAP_SIZE - 14), y: range(tr, 4, waterY - 16), w: along ? L : 0.9, h: along ? 0.9 : L, height: 0.9, tone: range(tr, 0, 1) };
    if (obstacles.filter((q) => q.kind === 'trunk').length >= 34) break;
    if (inClearing(o.x + o.w / 2, o.y + o.h / 2, 2)) continue;
    if (fits(o, 0.8, 1.2)) obstacles.push(o);
  }
  for (let k = 0; k < 900; k++) {
    const x = range(tr, 3, MAP_SIZE - 3), y = range(tr, 3, waterY - 3);
    const off = offTrail(x, y);
    if (off < 0.3 || inClearing(x, y, -2)) continue;
    const s = range(tr, 1.4, 3.2);
    decor.push({ kind: chance(tr, 0.1) ? 'stump' : 'brush', x: x - s / 2, y: y - s / 2, w: s, h: s });
  }
  decor.push({ kind: 'bank', x: 0, y: waterY - 4, w: MAP_SIZE, h: 4 });
  obstacles.push({ kind: 'water', x: 0, y: waterY, w: MAP_SIZE, h: MAP_SIZE - waterY, height: 0, tone: 0 });

  // ---- the blocks of the old grid: still the parts the infection takes one by one, named for what is in them
  const districtOf: Partial<Record<Kind, District>> = { sawmill: 'industrial', cabins: 'residential', ranger: 'residential', camp: 'outskirts', hunters: 'outskirts' };
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district: j === WATER_ROW ? 'water' : 'park' };
    const c = clearings.find((q) => q.x >= bx - STREET / 2 && q.x < bx + BLOCK + STREET / 2 && q.y >= by - STREET / 2 && q.y < by + BLOCK + STREET / 2);
    if (c && districtOf[c.kind]) block.district = districtOf[c.kind]!;
    const lm = landmarks.find((m) => m.at.x >= bx - STREET / 2 && m.at.x < bx + BLOCK + STREET / 2 && m.at.y >= by - STREET / 2 && m.at.y < by + BLOCK + STREET / 2);
    if (lm && !blocks.some((b) => b.landmark === lm.name)) block.landmark = lm.name;
    blocks.push(block);
  }

  // ---- where things can happen: along the trails, and the middle of every clearing
  const pts: Vec2[] = [];
  for (const p of paths) for (let k = 0; k < p.pts.length; k += 2) pts.push(p.pts[k]!);
  for (const c of clearings) pts.push({ x: c.x, y: c.y + 2 });
  // vehicles: on the logging track, pulled to one side
  const parking: ParkingSpot[] = [];
  for (const p of shuffle(rng, paths.filter((q) => q.track))) {
    if (parking.length >= 8) break;
    const k = int(rng, 2, p.pts.length - 3), A = p.pts[k]!, B = p.pts[k + 1]!;
    const dx = B.x - A.x, dy = B.y - A.y, l = dhypot(dx, dy) || 1, side = chance(rng, 0.5) ? 1.6 : -1.6;
    parking.push({ x: A.x - (dy / l) * side, y: A.y + (dx / l) * side, heading: datan2(dy, dx) });
  }

  return finishMap(seed, 'woods', { obstacles, decor, blocks, labels: [], interiors: [], storefronts, pts, parking, paths });
}

