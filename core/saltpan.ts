// The salt flats (Dustwater's last chapter, content v9 on): white crust to the horizon, not a street grid. The
// highway runs across it on a low causeway; by it stand the motel, its diner and the gas station, where the
// helicopter is to come down. Tracks across the salt go out to what people built on nothing: the salt works with its
// sheds, conveyor and white heaps, the evaporation ponds behind their dikes, the speedway's timing tower and
// bleachers and the racers' camp, an airstrip with its hangar and a light plane that did not get away, a rail siding
// with hopper cars. Out on the open crust there is little to get behind: boulders, salt heaps, a convoy of wrecks
// strung along the old road, cars left where they ran dry. Along the far side, the brine lake. Every random choice is
// from the seed, and no trigonometry: the server rebuilds it the same.
import { createRng, chance, int, pick, range } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET, WATER_ROW } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const HIGHWAY = 10;
const TRACK = 6;

type Kind = 'motel' | 'works' | 'ponds' | 'speedway' | 'airstrip' | 'siding' | 'convoy';
interface Site { x: number; y: number; r: number; kind: Kind }
interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateSaltPan(seed: number): MapData {
  const rng = createRng(seed ^ 0x5a17);
  const waterY = STREET + WATER_ROW * PITCH;
  const at = (lo: number, hi: number) => range(rng, lo, hi);

  const paths: Path[] = [];
  const segs: Seg[] = [];
  const addPath = (pts: Vec2[], w: number, kind: NonNullable<Path['kind']>) => {
    paths.push({ pts, w, track: kind === 'road', kind });
    for (let k = 0; k < pts.length - 1; k++) segs.push({ ax: pts[k]!.x, ay: pts[k]!.y, bx: pts[k + 1]!.x, by: pts[k + 1]!.y, half: w / 2 });
  };
  const curve = (A: Vec2, B: Vec2, off: number): Vec2[] => {
    const dx = B.x - A.x, dy = B.y - A.y, l = dhypot(dx, dy) || 1;
    const C = { x: (A.x + B.x) / 2 - (dy / l) * off, y: (A.y + B.y) / 2 + (dx / l) * off };
    const n = Math.max(4, Math.round(l / 7));
    return Array.from({ length: n + 1 }, (_, k) => { const t = k / n, u = 1 - t; return { x: u * u * A.x + 2 * t * u * C.x + t * t * B.x, y: u * u * A.y + 2 * t * u * C.y + t * t * B.y }; });
  };

  // ---- the highway, straight across on its causeway, and the old road that wanders beside it
  const hy = at(120, 150);
  const highway = curve({ x: 0, y: hy + at(-8, 8) }, { x: MAP_SIZE, y: hy + at(-8, 8) }, at(-6, 6));
  addPath(highway, HIGHWAY, 'road');
  const oldY = hy + (chance(rng, 0.5) ? 1 : -1) * at(48, 62);
  const oldRoad = curve({ x: 0, y: oldY + at(-10, 10) }, { x: MAP_SIZE, y: oldY + at(-10, 10) }, at(-22, 22));
  addPath(oldRoad, TRACK + 1, 'dirt');

  const SQ = 16, SN = Math.ceil(MAP_SIZE / SQ);
  const buckets: Seg[][] = Array.from({ length: SN * SN }, () => []);
  let indexed = 0;
  const offRoad = (px: number, py: number): number => {
    for (; indexed < segs.length; indexed++) {
      const s = segs[indexed]!;
      const x0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - 10) / SQ)), x1 = Math.min(SN - 1, Math.floor((Math.max(s.ax, s.bx) + 10) / SQ));
      const y0 = Math.max(0, Math.floor((Math.min(s.ay, s.by) - 10) / SQ)), y1 = Math.min(SN - 1, Math.floor((Math.max(s.ay, s.by) + 10) / SQ));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) buckets[y * SN + x]!.push(s);
    }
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
  const fits = (o: Building, pad = 1.6, road = 0.8) => {
    if (o.x < 3 || o.y < 3 || o.x + o.w > MAP_SIZE - 3 || o.y + o.h > waterY - 3) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };

  // ---- the places, spread over the salt; the motel on the highway, the rest down tracks
  const sites: Site[] = [];
  const hAt = (x: number) => { let best = highway[0]!; for (const q of highway) if (Math.abs(q.x - x) < Math.abs(best.x - x)) best = q; return best.y; };
  const mx = at(110, 210);
  sites.push({ kind: 'motel', x: mx, y: hAt(mx) - 18, r: 15 });
  const want: Array<{ kind: Kind; r: number }> = [{ kind: 'works', r: 18 }, { kind: 'ponds', r: 22 }, { kind: 'speedway', r: 18 }, { kind: 'airstrip', r: 20 }, { kind: 'siding', r: 13 }];
  for (const w of want) {
    for (let tries = 0; tries < 60; tries++) {
      const x = at(w.r + 6, MAP_SIZE - w.r - 6), y = at(w.r + 6, waterY - w.r - 8);
      if (sites.some((q) => dhypot(q.x - x, q.y - y) < q.r + w.r + 14)) continue;
      if (offRoad(x, y) < Math.min(9.5, w.r)) continue;
      if ([[-1, -1], [1, -1], [-1, 1], [1, 1]].some(([sx, sy]) => offRoad(x + sx! * w.r, y + sy! * w.r) < 1)) continue;
      sites.push({ x, y, r: w.r, kind: w.kind });
      break;
    }
  }
  for (const s of sites) {
    if (s.kind === 'motel') continue;
    let best: Vec2 | null = null, bd = Infinity;
    for (const p of paths) for (const q of p.pts) { const d = dhypot(q.x - s.x, q.y - s.y); if (d < bd) { bd = d; best = q; } }
    if (!best) continue;
    const d = dhypot(best.x - s.x, best.y - s.y) || 1; // from the place's edge on the road's side, not through its middle
    addPath(curve({ x: s.x + ((best.x - s.x) / d) * (s.r - 1), y: s.y + ((best.y - s.y) / d) * (s.r - 1) }, best, at(-10, 10)), TRACK, 'dirt');
  }

  for (const c of sites) {
    const around = (n: number, kinds: Building['kind'][], from = 0.45, to = 0.95) => {
      for (let k = 0; k < n * 5 && n > 0; k++) {
        const o = prop(pick(rng, kinds), 0, 0, chance(rng, 0.5), rng);
        const fx = at(-1, 1), fy = at(-1, 1), d = dhypot(fx, fy) || 1, r = c.r * at(from, to);
        o.x = c.x + (fx / d) * r - o.w / 2; o.y = c.y + (fy / d) * r - o.h / 2;
        if (add(o, 1.4)) n--;
      }
    };
    switch (c.kind) {
      case 'motel': { // the motel's row of rooms, the diner beside it, the gas station by the road, the sign on its pole
        decor.push({ kind: 'lot', x: c.x - c.r, y: c.y - c.r + 4, w: c.r * 2, h: c.r * 2 - 2 });
        add({ kind: 'shop', x: c.x - c.r + 1, y: c.y - c.r + 4, w: 20, h: 7, height: 3.8, tone: at(0, 1) }, 1, 0.4); // the rooms
        add({ kind: 'shop', x: c.x + 7, y: c.y - c.r + 4, w: 9, h: 8, height: 4.4, tone: at(0, 1) }, 1, 0.4); // the diner
        decor.push({ kind: 'canopy', x: c.x - 4, y: c.y + 5, w: 14, h: 7 });
        for (const px of [-1, 6]) add(prop('pump', c.x + px, c.y + 7, false, rng), 1.2, 0.2);
        add({ kind: 'sign', x: c.x - c.r + 2, y: c.y + 9, w: 0.6, h: 0.6, height: 9, tone: 0 }, 0.5, 0.2);
        for (const ox of [-8, 10]) add(prop('lamp', c.x + ox, c.y + 2, false, rng), 0.4, 0.2);
        add({ kind: 'house', x: c.x - c.r - 4, y: c.y - c.r - 6, w: 7, h: 6, height: 3.8, tone: at(0, 1) }, 1, 0.4); // the owner's house behind
        around(int(rng, 2, 4), ['car', 'car', 'wreck'], 0.3, 0.7);
        landmarks.push({ name: 'Starlite Motel', at: c });
        break;
      }
      case 'works': { // the salt works: two sheds, a conveyor up onto the heap, the heaps, the trucks that hauled it
        decor.push({ kind: 'lot', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'warehouse', x: c.x - c.r + 2, y: c.y - c.r + 2, w: at(12, 15), h: at(8, 10), height: at(6, 7.5), tone: at(0, 1) }, 1, 0.4);
        add({ kind: 'warehouse', x: c.x + 3, y: c.y - c.r + 3, w: at(9, 11), h: at(7, 8), height: at(5, 6), tone: at(0, 1) }, 1, 0.4);
        add({ kind: 'conveyor', x: c.x - 6, y: c.y + 1, w: 12, h: 1.2, height: 5, tone: 0 }, 0.6, 0.4);
        for (const [ox, oy] of [[-c.r + 4, 6], [c.r - 8, 4], [0, c.r - 7]] as const) add({ kind: 'saltheap', x: c.x + ox - 3, y: c.y + oy - 3, w: 6.5, h: 6.5, height: at(3.5, 5), tone: at(0, 1) }, 1, 0.4);
        around(int(rng, 1, 3), ['truck', 'barrel', 'container']);
        add(prop('lamp', c.x - 2, c.y - 3, false, rng), 0.4, 0.2);
        add({ kind: 'house', x: c.x + c.r - 9, y: c.y + c.r - 8, w: 7, h: 6, height: 3.6, tone: at(0, 1) }, 1, 0.4); // the caretaker's house
        landmarks.push({ name: 'Salt works', at: c });
        break;
      }
      case 'ponds': { // evaporation ponds: shallow pink brine in square pans, earth dikes between to walk along
        for (let a = 0; a < 3; a++) for (let b = 0; b < 2; b++) {
          const w = (c.r * 2 - 8) / 3, h = (c.r * 2 - 6) / 2;
          add({ kind: 'pond', x: c.x - c.r + a * (w + 4), y: c.y - c.r + b * (h + 6), w, h, height: 0.3, tone: at(0, 1) }, 0.5, 0.4);
        }
        landmarks.push({ name: 'Evaporation ponds', at: c });
        break;
      }
      case 'speedway': { // the speed trials: a timing tower, bleachers, the racers' trailers and tents, the course painted on the salt
        add({ kind: 'lookout', x: c.x - 1.6, y: c.y - c.r + 2, w: 3.2, h: 3.2, height: 9, tone: 0.8 }, 1, 0.4);
        add({ kind: 'bleachers', x: c.x + 4, y: c.y - c.r + 2, w: 12, h: 4, height: 3, tone: 0 }, 1, 0.4);
        decor.push({ kind: 'course', x: c.x - c.r - 30, y: c.y - c.r + 8, w: c.r * 2 + 60, h: 1 });
        for (let k = 0; k < 2; k++) add({ kind: 'house', x: c.x - c.r + 2 + k * 13, y: c.y + 2, w: 8, h: 6.5, height: 3.4, tone: at(0, 1) }, 1, 0.4); // the racers' trailers
        around(int(rng, 2, 3), ['tent', 'car', 'barrel']);
        landmarks.push({ name: 'Speedway', at: c });
        break;
      }
      case 'airstrip': { // a strip scraped flat, the hangar at its end, a windsock, the plane nosed over where it never got up
        const alongX = chance(rng, 0.5);
        decor.push(alongX ? { kind: 'strip', x: c.x - c.r - 20, y: c.y - 4, w: c.r * 2 + 40, h: 8 } : { kind: 'strip', x: c.x - 4, y: c.y - c.r - 10, w: 8, h: c.r * 2 + 20 });
        add({ kind: 'warehouse', x: alongX ? c.x - 7 : c.x + 7, y: alongX ? c.y - c.r + 1 : c.y - 6, w: 13, h: 10, height: 6, tone: at(0, 1) }, 1, 0.4); // the hangar
        add({ kind: 'plane', x: alongX ? c.x + 6 : c.x - 5, y: alongX ? c.y + 6 : c.y + 8, w: 9, h: 9, height: 2.6, tone: at(0, 1) }, 1, 0.4);
        add({ kind: 'windsock', x: alongX ? c.x - c.r + 2 : c.x - 9, y: alongX ? c.y + 7 : c.y - c.r + 2, w: 0.4, h: 0.4, height: 5, tone: 0 }, 0.5, 0.2);
        add({ kind: 'house', x: alongX ? c.x - c.r : c.x + 6, y: alongX ? c.y + 6 : c.y + c.r - 7, w: 6.5, h: 5.5, height: 3.4, tone: at(0, 1) }, 1, 0.4); // the pilot's cabin
        landmarks.push({ name: 'Airstrip', at: c });
        break;
      }
      case 'siding': { // a rail spur out to the works' loading: hopper cars standing on it, nobody coming for them
        decor.push({ kind: 'rails', x: c.x - c.r - 8, y: c.y - 1.6, w: c.r * 2 + 16, h: 3.2 });
        for (let k = 0; k < 3; k++) obstacles.push({ ...prop('container', c.x - c.r + 2 + k * 8, c.y - 1.3, true, rng) });
        add({ kind: 'saltheap', x: c.x - 3, y: c.y + 4, w: 6, h: 6, height: 3.6, tone: at(0, 1) }, 1, 0.4);
        landmarks.push({ name: 'Rail siding', at: c });
        break;
      }
      case 'convoy': break;
    }
  }

  // ---- the gun shops: two at the motel's end of the highway, one at the works (traders out here sell everything)
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 80; tries++) {
    const x = at(20, MAP_SIZE - 30), side = chance(rng, 0.5) ? 1 : -1, y = hAt(x + 4);
    const b: Building = { kind: 'store', x, y: side > 0 ? y + HIGHWAY / 2 + 3 : y - HIGHWAY / 2 - 3 - 7.5, w: 9, h: 7.5, height: 5, tone: 0.5 };
    if (storefronts.some((f) => Math.abs(f.x - x) < 40) || !add(b, 2, 0.5)) continue;
    storefronts.push({ x: b.x, y: b.y, w: b.w, h: b.h, door: { x: b.x + b.w / 2, y: side > 0 ? b.y - 1.3 : b.y + b.h + 1.3 }, facing: { x: 0, y: side > 0 ? -1 : 1 } });
  }

  // ---- a convoy that never got out, strung along the old road, nose to tail
  const ci = int(rng, 3, oldRoad.length - 8);
  for (let k = 0; k < 6; k++) {
    const p = oldRoad[ci + k]!;
    const o = prop(k === 0 ? 'truck' : 'wreck', p.x - 1.5 + (k % 2 ? 2.6 : -2.6), p.y - 3.2, true, rng);
    if (!overlaps(o, 0.8)) obstacles.push(o);
  }
  landmarks.push({ name: 'Convoy', at: oldRoad[ci + 2]! });

  // ---- the open crust: plates and cracks, a few boulders and salt heaps (all the cover there is), cars left dry
  const tr = createRng(seed ^ 0x5a1f);
  const inSite = (x: number, y: number, pad: number) => sites.some((c) => dhypot(x - c.x, y - c.y) < c.r + pad);
  const STEP = 11;
  for (let y = 4; y < waterY - 6; y += STEP) for (let x = 4; x < MAP_SIZE - 4; x += STEP) {
    const px = x + range(tr, 0, STEP), py = y + range(tr, 0, STEP), roll = range(tr, 0, 1);
    if (roll > 0.3 || offRoad(px, py) < 1.6 || inSite(px, py, 3)) continue;
    let o: Building;
    if (roll < 0.14) o = prop('rock', px, py, chance(tr, 0.5), tr);
    else if (roll < 0.22) o = { kind: 'saltheap', x: px - 2, y: py - 2, w: 4, h: 4, height: range(tr, 1.6, 2.8), tone: range(tr, 0, 1) };
    else if (roll < 0.27) o = prop('wreck', px, py, chance(tr, 0.5), tr);
    else o = prop('barrel', px, py, false, tr);
    if (!overlaps(o, 1.6) && o.y + o.h < waterY - 3) obstacles.push(o);
  }
  for (let k = 0; k < 260; k++) {
    const x = range(tr, 3, MAP_SIZE - 3), y = range(tr, 3, waterY - 3);
    if (offRoad(x, y) < 0.5 || inSite(x, y, 0)) continue;
    const s = range(tr, 5, 12), r = range(tr, 0, 1);
    decor.push({ kind: r < 0.12 ? 'tracks' : r < 0.16 ? 'bones' : 'crust', x: x - s / 2, y: y - s / 2, w: r < 0.16 && r >= 0.12 ? 1.6 : s, h: r < 0.16 && r >= 0.12 ? 1.6 : s });
  }
  obstacles.push({ kind: 'water', x: 0, y: waterY, w: MAP_SIZE, h: MAP_SIZE - waterY, height: 0, tone: 0 }); // the brine lake

  // ---- blocks
  const districtOf: Record<Kind, District> = { motel: 'residential', works: 'industrial', ponds: 'industrial', siding: 'industrial', speedway: 'outskirts', airstrip: 'outskirts', convoy: 'outskirts' };
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const c = sites.find(inBlock);
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district: j === WATER_ROW ? 'water' : c ? districtOf[c.kind] : 'outskirts' };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  const pts: Vec2[] = [];
  for (const p of paths) for (let k = 0; k < p.pts.length; k += 2) pts.push(p.pts[k]!);
  for (const c of sites) pts.push({ x: c.x, y: c.y + 2 });
  const parking: ParkingSpot[] = [];
  for (const k of [3, 9, 15, 21, 27, 33]) { const p = highway[Math.min(highway.length - 1, k)]!; parking.push({ x: p.x, y: p.y + (k % 2 ? 2.6 : -2.6), heading: 0 }); }
  for (const k of [4, 12, 20]) { const p = oldRoad[Math.min(oldRoad.length - 1, k)]!; parking.push({ x: p.x, y: p.y + 1.8, heading: 0 }); }

  // the motel's rooms and the racers' trailers: some you can walk into
  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['shop'], out: () => ({ x: 0, y: 1 }) });
  return finishMap(seed, 'saltpan', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts, parking, paths });
}
