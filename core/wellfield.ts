// The oil field (Dustwater's second chapter, content v8 on): a working field, not a street grid. A caliche field road
// runs down the middle; lease roads branch off it east and west, and short spurs off those end at the well pads:
// gravel squares each with its pump jack nodding over the wellhead, a pair of small tanks, a floodlight, and on a few a
// drilling rig standing over the hole. Between them: the tank battery inside its earth berm, the gas plant with its
// flare stack burning, the crew camp's rows of trailers, the pump station where the pipeline goes under the sand,
// black brine pits, the field office. Pipelines run across on their supports, broken where a road crosses. The rest
// is sand and scrub, a few cactus and boulders, and the canyon along the far side. Every random choice is from the
// seed, and no trigonometry: the server rebuilds it the same.
import { createRng, chance, int, pick, range, shuffle } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET, WATER_ROW } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const MAIN = 8; // the field road
const LEASE = 6.5; // a lease road
const SPUR = 5; // a spur to a pad
const PAD_W = 20, PAD_H = 15;

type Kind = 'battery' | 'plant' | 'camp' | 'pumps' | 'pits' | 'office';
interface Site { x: number; y: number; r: number; kind: Kind }
interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateWellField(seed: number): MapData {
  const rng = createRng(seed ^ 0x0e11f1d);
  const waterY = STREET + WATER_ROW * PITCH;
  const at = (lo: number, hi: number) => range(rng, lo, hi);

  // ---- the roads
  const paths: Path[] = [];
  const segs: Seg[] = [];
  const addPath = (pts: Vec2[], w: number) => {
    paths.push({ pts, w, track: w >= MAIN, kind: 'dirt' });
    for (let k = 0; k < pts.length - 1; k++) segs.push({ ax: pts[k]!.x, ay: pts[k]!.y, bx: pts[k + 1]!.x, by: pts[k + 1]!.y, half: w / 2 });
  };
  const curve = (A: Vec2, B: Vec2, off: number): Vec2[] => {
    const dx = B.x - A.x, dy = B.y - A.y, l = dhypot(dx, dy) || 1;
    const C = { x: (A.x + B.x) / 2 - (dy / l) * off, y: (A.y + B.y) / 2 + (dx / l) * off };
    const n = Math.max(3, Math.round(l / 7));
    return Array.from({ length: n + 1 }, (_, k) => { const t = k / n, u = 1 - t; return { x: u * u * A.x + 2 * t * u * C.x + t * t * B.x, y: u * u * A.y + 2 * t * u * C.y + t * t * B.y }; });
  };
  /** The point at fraction t along a path's line of points. */
  const along = (pts: Vec2[], t: number): Vec2 => {
    const f = t * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(f)), u = f - k;
    return { x: pts[k]!.x + (pts[k + 1]!.x - pts[k]!.x) * u, y: pts[k]!.y + (pts[k + 1]!.y - pts[k]!.y) * u };
  };

  const mx = at(140, 180);
  const main = curve({ x: mx + at(-10, 10), y: 0 }, { x: mx + at(-10, 10), y: waterY - 8 }, at(-12, 12));
  addPath(main, MAIN);
  const mainAt = (y: number) => along(main, Math.max(0, Math.min(1, y / (waterY - 8))));
  const leaseY: number[] = [];
  for (let y = at(30, 42); y < waterY - 30; y += at(50, 58)) leaseY.push(y);
  const leases: Vec2[][] = [];
  for (const y of leaseY) for (const dir of [-1, 1]) {
    if (!chance(rng, 0.88)) continue;
    const A = mainAt(y), end = dir < 0 ? at(10, 40) : MAP_SIZE - at(10, 40);
    const pts = curve(A, { x: end, y: y + at(-14, 14) }, at(-10, 10));
    addPath(pts, LEASE);
    leases.push(pts);
  }

  // segments by square, each in every square within 10 of it
  const SQ = 16, SN = Math.ceil(MAP_SIZE / SQ);
  const buckets: Seg[][] = Array.from({ length: SN * SN }, () => []);
  let indexed = 0;
  const reindex = () => {
    for (; indexed < segs.length; indexed++) {
      const s = segs[indexed]!;
      const x0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - 10) / SQ)), x1 = Math.min(SN - 1, Math.floor((Math.max(s.ax, s.bx) + 10) / SQ));
      const y0 = Math.max(0, Math.floor((Math.min(s.ay, s.by) - 10) / SQ)), y1 = Math.min(SN - 1, Math.floor((Math.max(s.ay, s.by) + 10) / SQ));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) buckets[y * SN + x]!.push(s);
    }
  };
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
  const fits = (o: Building, pad = 1.6, road = 0.8) => {
    if (o.x < 3 || o.y < 3 || o.x + o.w > MAP_SIZE - 3 || o.y + o.h > waterY - 3) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };
  const areas: Array<{ x: number; y: number; w: number; h: number }> = []; // pads and sites: nothing scattered in them
  const free = (x: number, y: number, w: number, h: number, gap: number) => x > 4 && y > 4 && x + w < MAP_SIZE - 4 && y + h < waterY - 6
    && areas.every((a) => x > a.x + a.w + gap || a.x > x + w + gap || y > a.y + a.h + gap || a.y > y + h + gap);

  // ---- the sites, beside the field road and the lease roads
  const sites: Site[] = [];
  const want: Array<{ kind: Kind; r: number }> = [{ kind: 'battery', r: 15 }, { kind: 'plant', r: 15 }, { kind: 'camp', r: 17 }, { kind: 'pumps', r: 12 }, { kind: 'pits', r: 14 }, { kind: 'office', r: 11 }];
  const spots: Vec2[] = [];
  for (const p of [main, ...leases]) for (let t = 0.12; t < 0.95; t += 0.11) spots.push(along(p, t));
  const order = shuffle(rng, spots);
  for (const w of want) {
    for (const p of order) {
      const side = chance(rng, 0.5) ? 1 : -1;
      // off to one side of the road, its edge a few strides from the road's
      const c = { x: p.x + (Math.abs(p.x - mx) < 20 ? side * (w.r + 7) : 0), y: p.y + (Math.abs(p.x - mx) < 20 ? 0 : side * (w.r + 6)) };
      const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([sx, sy]) => offRoad(c.x + sx! * w.r, c.y + sy! * w.r) > 0.5);
      if (offRoad(c.x, c.y) < Math.min(9.5, w.r - 1) || !corners || !free(c.x - w.r, c.y - w.r, w.r * 2, w.r * 2, 8)) continue;
      sites.push({ x: c.x, y: c.y, r: w.r, kind: w.kind });
      areas.push({ x: c.x - w.r, y: c.y - w.r, w: w.r * 2, h: w.r * 2 });
      break;
    }
  }

  // ---- the well pads: a spur off a lease road to each
  const pads: Array<{ x: number; y: number; rig: boolean; dir: number }> = []; // dir: which way the pad lies from its road
  for (const l of shuffle(rng, leases)) for (let t = 0.2; t < 0.98; t += at(0.2, 0.3)) {
    const p = along(l, t), dir = chance(rng, 0.5) ? 1 : -1, len = at(12, 20);
    const cx = p.x + at(-3, 3), cy = p.y + dir * (len + PAD_H / 2);
    const x = cx - PAD_W / 2, y = cy - PAD_H / 2;
    if (!free(x, y, PAD_W, PAD_H, 5) || offRoad(cx, cy) < PAD_H / 2) continue;
    addPath(curve(p, { x: cx, y: cy - dir * (PAD_H / 2 - 1) }, at(-2, 2)), SPUR);
    areas.push({ x, y, w: PAD_W, h: PAD_H });
    pads.push({ x: cx, y: cy, rig: false, dir });
  }
  for (const p of shuffle(rng, pads).slice(0, 3)) p.rig = true;
  for (const p of pads) {
    decor.push({ kind: 'pad', x: p.x - PAD_W / 2, y: p.y - PAD_H / 2, w: PAD_W, h: PAD_H });
    const left = chance(rng, 0.5) ? -1 : 1;
    if (p.rig) { // a drilling rig over the hole: the derrick, the doghouse beside it, pipe racked on the ground
      add({ kind: 'derrick', x: p.x - 3, y: p.y - 3, w: 6, h: 6, height: at(20, 26), tone: at(0, 1) }, 0.8, 0.4);
      add({ kind: 'shop', x: p.x + left * 5.5 - (left < 0 ? 6 : 0), y: p.y - 2, w: 6, h: 3.6, height: 3, tone: at(0, 1) }, 0.8, 0.4);
      add(prop('logs', p.x - left * 6 - 1.2, p.y - 3, false, rng), 0.8, 0.4); // drill pipe on the rack
    } else { // a pump jack over the wellhead, a pair of tanks, a floodlight
      add(prop('jack', p.x - 1.1 + left * 2, p.y - 3.3, false, rng), 0.8, 0.4);
      if (chance(rng, 0.45)) add({ kind: 'house', x: p.x + left * 7 - 2.5, y: p.dir > 0 ? p.y + 1.2 : p.y - PAD_H / 2 + 0.6, w: 5, h: 4.4, height: 3.2, tone: at(0, 1) }, 0.6, 0.4); // the pumper's shack, on the far side from the road
      for (const k of [0, 1]) add({ kind: 'tank', x: p.x - left * 5 - 1.6 + k * 3.8 * -left, y: p.y - 5, w: 3.2, h: 3.2, height: at(3.6, 4.6), tone: at(0, 1) }, 0.5, 0.4);
    }
    add(prop('lamp', p.x + left * (PAD_W / 2 - 1), p.y + PAD_H / 2 - 1.5, false, rng), 0.4, 0.2);
    if (chance(rng, 0.4)) add(prop(pick(rng, ['truck', 'wreck', 'barrel'] as const), p.x - left * 4, p.y + 3, chance(rng, 0.5), rng), 1, 0.4);
  }
  landmarks.push({ name: 'Drilling rig', at: pads.find((p) => p.rig) ?? { x: mx, y: 40 } });

  // ---- what is at each site
  for (const c of sites) {
    decor.push({ kind: 'pad', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
    switch (c.kind) {
      case 'battery': { // fat tanks in a row inside an earth berm, a catwalk along their tops
        decor.push({ kind: 'berm', x: c.x - c.r + 1, y: c.y - c.r + 1, w: c.r * 2 - 2, h: c.r * 2 - 2 });
        for (let k = 0; k < 4; k++) add({ kind: 'tank', x: c.x - c.r + 3 + k * 6.6, y: c.y - 6, w: 5.6, h: 5.6, height: at(6, 7.5), tone: at(0, 1) }, 0.6, 0.4);
        add({ kind: 'pipe', x: c.x - c.r + 3, y: c.y + 2, w: c.r * 2 - 6, h: 0.6, height: 1.2, tone: 0 }, 0.4, 0.4);
        landmarks.push({ name: 'Tank battery', at: c });
        break;
      }
      case 'plant': { // the gas plant: its shed, the vessels, and the flare stack burning off what it cannot hold
        add({ kind: 'warehouse', x: c.x - c.r + 2, y: c.y - c.r + 2, w: at(10, 13), h: at(8, 9.5), height: at(6, 7), tone: at(0, 1) }, 1, 0.4);
        for (let k = 0; k < 3; k++) add({ kind: 'tank', x: c.x + 2 + k * 3.6, y: c.y - c.r + 3, w: 2.8, h: 2.8, height: at(7, 9), tone: at(0, 1) }, 0.4, 0.4);
        add({ kind: 'flarestack', x: c.x + c.r - 4, y: c.y + c.r - 4, w: 1.6, h: 1.6, height: 18, tone: 0 }, 1, 0.4);
        add({ kind: 'pipe', x: c.x - c.r + 3, y: c.y + 3, w: c.r * 1.4, h: 0.6, height: 1.2, tone: 0 }, 0.4, 0.4);
        landmarks.push({ name: 'Gas plant', at: c });
        break;
      }
      case 'camp': { // the crew camp: two rows of trailers facing a lane down the middle, pickups, the canteen
        for (const row of [-1, 1]) for (let k = 0; k < 3; k++) {
          // the north row's doors face the lane: houses to search; the south row's you walk into
          const b: Building = { kind: row < 0 ? 'house' : 'shop', x: c.x - c.r + 2 + k * 10.5, y: row < 0 ? c.y - c.r + 2 : c.y + 4, w: 9, h: 6.8, height: 3.4, tone: at(0, 1) };
          add(b, 1, 0.4);
        }
        for (let k = int(rng, 1, 3); k > 0; k--) add(prop('car', c.x + at(-c.r + 3, c.r - 6), c.y - 1, true, rng), 1, 0.4);
        landmarks.push({ name: 'Crew camp', at: c });
        break;
      }
      case 'pumps': { // the pump station: a shed over the pumps, the pipeline going into the ground through a valve yard
        add({ kind: 'warehouse', x: c.x - 5, y: c.y - c.r + 2, w: 10, h: 7, height: 5, tone: at(0, 1) }, 1, 0.4);
        for (let k = 0; k < 3; k++) add({ kind: 'pipe', x: c.x - 6 + k * 4.5, y: c.y + 1, w: 0.6, h: c.r - 3, height: 1.2, tone: 0 }, 0.3, 0.4);
        landmarks.push({ name: 'Pump station', at: c });
        break;
      }
      case 'pits': { // brine pits: black water in lined pits, a fence half round them
        for (const [ox, oy] of [[-1, -1], [1, -1], [0, 1]] as const) add({ kind: 'pit', x: c.x + ox * 6.5 - 4.5, y: c.y + oy * 5.5 - 3.5, w: 9, h: 7, height: 0.4, tone: at(0, 1) }, 1, 0.4);
        add({ kind: 'fence', x: c.x - c.r + 1, y: c.y - c.r + 1, w: c.r * 2 - 2, h: 0.3, height: 1.6, tone: 0.2 }, 0.3, 0.4);
        landmarks.push({ name: 'Brine pits', at: c });
        break;
      }
      case 'office': { // the field office: a low building, the foreman's pickup, a flagpole
        add({ kind: 'house', x: c.x - 5, y: c.y - c.r + 2, w: 10, h: 7, height: 3.8, tone: at(0, 1) }, 1, 0.4);
        add(prop('car', c.x + 6, c.y, true, rng), 1, 0.4);
        add(prop('lamp', c.x - 7, c.y + 4, false, rng), 0.4, 0.2);
        landmarks.push({ name: 'Field office', at: c });
        break;
      }
    }
  }

  // ---- the field supply stores (they sell guns out here too): beside the field road, their doors to it
  for (let k = 0, tries = 0; storefronts.length < STORE_COUNT && tries < 60; tries++, k++) {
    const p = along(main, at(0.1, 0.9)), side = chance(rng, 0.5) ? 1 : -1;
    const b: Building = { kind: 'store', x: side > 0 ? p.x + MAIN / 2 + 2.6 : p.x - MAIN / 2 - 2.6 - 6.5, y: p.y - 4.5, w: 6.5, h: 9, height: 5, tone: 0.5 };
    if (!free(b.x - 2, b.y - 2, b.w + 4, b.h + 4, 3) || !add(b, 2, 0.3)) continue;
    areas.push({ x: b.x, y: b.y, w: b.w, h: b.h });
    storefronts.push({ x: b.x, y: b.y, w: b.w, h: b.h, door: { x: side > 0 ? b.x - 1.3 : b.x + b.w + 1.3, y: b.y + b.h / 2 }, facing: { x: -side, y: 0 } });
  }

  // ---- pipelines across the field on their supports: broken where a road crosses (you can step over nothing else)
  const run = (x0: number, y0: number, x1: number, y1: number) => {
    const horiz = y0 === y1, len = horiz ? x1 - x0 : y1 - y0;
    for (let u = 0, k = 0; u < len; u += 6, k++) {
      const l = Math.min(6, len - u), x = horiz ? x0 + u : x0 - 0.3, y = horiz ? y0 - 0.3 : y0 + u;
      const o: Building = { kind: 'pipe', x, y, w: horiz ? l : 0.6, h: horiz ? 0.6 : l, height: 1.2, tone: 0 };
      if (k % 2 === 1) { decor.push({ kind: 'pipespan', x, y, w: o.w, h: o.h }); continue; } // raised on tall frames: you walk under it
      if (offRoad(x + o.w / 2, y + o.h / 2) < 2.5 || areas.some((a) => x < a.x + a.w + 1 && a.x < x + o.w + 1 && y < a.y + a.h + 1 && a.y < y + o.h + 1)) continue;
      if (!obstacles.some((q) => q.kind !== 'pipe' && o.x < q.x + q.w + 0.8 && q.x < o.x + o.w + 0.8 && o.y < q.y + q.h + 0.8 && q.y < o.y + o.h + 0.8)) obstacles.push(o); // (its own last length it joins)
    }
  };
  for (let k = 0; k < leaseY.length - 1; k++) if (chance(rng, 0.75)) { const y = (leaseY[k]! + leaseY[k + 1]!) / 2 + at(-5, 5); run(at(8, 60), y, MAP_SIZE - at(8, 60), y); }
  run(mx + (chance(rng, 0.5) ? 12 : -12) + at(-2, 2), 8, mx, waterY - 14);

  // ---- the sand between: scrub, a few cactus, boulders, junk left by the crews
  const tr = createRng(seed ^ 0x5a2d);
  const inArea = (x: number, y: number, pad: number) => areas.some((a) => x > a.x - pad && x < a.x + a.w + pad && y > a.y - pad && y < a.y + a.h + pad);
  const STEP = 8;
  for (let y = 4; y < waterY - 6; y += STEP) for (let x = 4; x < MAP_SIZE - 4; x += STEP) {
    const px = x + range(tr, 0, STEP), py = y + range(tr, 0, STEP), roll = range(tr, 0, 1);
    if (roll > 0.185 || offRoad(px, py) < 1.6 || inArea(px, py, 1.5)) continue;
    const o = roll < 0.09 ? prop('rock', px, py, chance(tr, 0.5), tr) : roll < 0.16 ? prop('cactus', px, py, false, tr) : roll < 0.175 ? prop('barrel', px, py, false, tr) : prop('wreck', px, py, chance(tr, 0.5), tr);
    if (!overlaps(o, 1.4) && o.y + o.h < waterY - 3) obstacles.push(o);
  }
  for (let k = 0; k < 520; k++) {
    const x = range(tr, 3, MAP_SIZE - 3), y = range(tr, 3, waterY - 3);
    if (offRoad(x, y) < 0.4 || inArea(x, y, 0)) continue;
    const s = range(tr, 1.2, 2.6), r = range(tr, 0, 1);
    decor.push({ kind: r < 0.05 ? 'tumbleweed' : r < 0.12 ? 'scorch' : 'scrub', x: x - s / 2, y: y - s / 2, w: s, h: s }); // (a scorch: oil soaked into the sand)
  }
  obstacles.push({ kind: 'water', x: 0, y: waterY, w: MAP_SIZE, h: MAP_SIZE - waterY, height: 0, tone: 0 }); // the canyon

  // ---- the blocks of the old grid
  const districtOf: Record<Kind, District> = { battery: 'industrial', plant: 'industrial', pumps: 'industrial', pits: 'industrial', camp: 'residential', office: 'residential' };
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const c = sites.find(inBlock);
    const district: District = j === WATER_ROW ? 'water' : c ? districtOf[c.kind] : pads.some(inBlock) ? 'industrial' : 'outskirts';
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  // ---- where things can happen; vehicles
  const pts: Vec2[] = [];
  for (const p of paths) for (let k = 0; k < p.pts.length; k += 2) pts.push(p.pts[k]!);
  for (const c of sites) pts.push({ x: c.x, y: c.y + 2 });
  for (const p of pads) pts.push({ x: p.x, y: p.y + 4 });
  const parking: ParkingSpot[] = [];
  for (const t of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) { const p = along(main, t); parking.push({ x: p.x + 2.4, y: p.y, heading: Math.PI / 2 }); }
  for (const l of leases.slice(0, 4)) { const p = along(l, 0.5); parking.push({ x: p.x, y: p.y + 1.8, heading: 0 }); }

  // the crew camp's trailers: some you can walk into, from the lane between the rows
  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['shop'], out: (b) => {
    const c = sites.find((s) => s.kind === 'camp');
    return { x: 0, y: c && b.y + b.h / 2 < c.y ? 1 : -1 }; // (only the south row is left: its doors face north, to the lane)
  } });
  return finishMap(seed, 'wellfield', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts, parking, paths });
}
