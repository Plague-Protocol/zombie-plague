// Port Halden's edge of town (its last chapter, content v20 on): where the city gives out, not a street grid. The last
// suburbs on the west, semis along their streets and a crescent, the school and its playing field, the church and its
// cemetery, the parade of shops, the petrol station; the bypass right down the middle, a roundabout where Halden Road
// crosses it, the retail park beside it. East of the bypass the country: fields behind their hedgerows, the farm and its
// silos, the allotments, Halden Woods, the caravan park, out to the clifftop road and the sea. The army marked out three
// landing fields on the cliffs, their pads lit: the helicopter comes down on one of them. Every random choice is from
// the seed, and no trigonometry: the server rebuilds it the same.
import { createRng, chance, int, pick, range, shuffle } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const SUB = 8; // a suburban street
const HR = 10; // Halden Road
const BY = 14; // the bypass, two carriageways
const CR = 7; // the clifftop road
const TRACK = 5; // a farm track
const RR = 13; // the roundabout's ring (its middle line's radius)
/** A sixteen-sided ring's directions (no trigonometry). */
const RING: ReadonlyArray<readonly [number, number]> = [[1, 0], [0.92388, 0.38268], [0.70711, 0.70711], [0.38268, 0.92388], [0, 1], [-0.38268, 0.92388], [-0.70711, 0.70711], [-0.92388, 0.38268],
  [-1, 0], [-0.92388, -0.38268], [-0.70711, -0.70711], [-0.38268, -0.92388], [0, -1], [0.38268, -0.92388], [0.70711, -0.70711], [0.92388, -0.38268]];

interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateHeadland(seed: number): MapData {
  const rng = createRng(seed ^ 0x5a17);
  const at = (lo: number, hi: number) => range(rng, lo, hi);
  const M = MAP_SIZE;

  // ---- the coast down the east side: the cliff line wanders, the headland pushes out into the sea
  const HY = Math.round(at(M * 0.38, M * 0.62));
  const ctl: number[] = [];
  for (let y = 0; y <= M + 32; y += 32) ctl.push(at(-7, 7));
  const base = M - at(36, 42);
  const coastX = (y: number): number => {
    const k = Math.max(0, Math.min(ctl.length - 2, Math.floor(y / 32))), t = (y - k * 32) / 32;
    const bulge = Math.max(0, 1 - Math.abs(y - HY) / 44);
    return base + ctl[k]! * (1 - t) + ctl[k + 1]! * t + bulge * bulge * (3 - 2 * bulge) * 20;
  };
  const coastMin = (y0: number, y1: number) => { let m = M; for (let y = y0; y <= y1; y += 2) m = Math.min(m, coastX(y)); return m; };

  // ---- the roads: the bypass down the middle, Halden Road across it at the roundabout, the clifftop road
  const BX = Math.round(at(M * 0.42, M * 0.48));
  const RY = Math.round(at(M * 0.42, M * 0.58));
  const roadX = (y: number) => coastMin(y - 8, y + 8) - 15; // the clifftop road, back from the edge

  const paths: Path[] = [];
  const segs: Seg[] = [];
  const decor: Decor[] = [];
  const addPath = (pts: Vec2[], w: number, kind: Path['kind'], track = false) => {
    paths.push(kind ? { pts, w, track, kind } : { pts, w, track });
    for (let k = 0; k < pts.length - 1; k++) segs.push({ ax: pts[k]!.x, ay: pts[k]!.y, bx: pts[k + 1]!.x, by: pts[k + 1]!.y, half: w / 2 });
  };
  const straight = (ax: number, ay: number, bx: number, by: number, step = 7): Vec2[] => {
    const n = Math.max(2, Math.round(dhypot(bx - ax, by - ay) / step));
    return Array.from({ length: n + 1 }, (_, k) => ({ x: ax + ((bx - ax) * k) / n, y: ay + ((by - ay) * k) / n }));
  };
  const via = (pts: Vec2[], step = 7): Vec2[] => [...pts.slice(0, -1).flatMap((p, k) => straight(p.x, p.y, pts[k + 1]!.x, pts[k + 1]!.y, step).slice(0, -1)), pts[pts.length - 1]!];

  addPath(straight(BX, 1, BX, RY - RR - 1), BY, 'boulevard');
  addPath(straight(BX, RY + RR + 1, BX, M - 1), BY, 'boulevard');
  addPath([...RING, RING[0]!].map(([c, s]) => ({ x: BX + c * RR, y: RY + s * RR })), 9, 'street'); // the roundabout
  addPath(straight(1, RY, BX - RR - 1, RY), HR, 'street'); // Halden Road, in from town
  const clift: Vec2[] = [];
  for (let y = 4; y <= M - 4; y += 8) clift.push({ x: roadX(y), y });
  addPath(clift, CR, 'drive'); // the clifftop road
  addPath(straight(BX + RR + 1, RY, roadX(RY), RY), HR - 2, 'drive'); // Halden Road, out to the cliffs

  // the farm tracks: one up the country north and south of Halden Road, two across to the cliff road
  const TA = Math.round(BX + at(52, 64));
  const t1 = Math.round(at(RY * 0.4, RY * 0.6)), t2 = Math.round(RY + (M - RY) * at(0.45, 0.6));
  addPath(straight(TA, 6, TA, M - 6, 6), TRACK, undefined, true);
  for (const y of [t1, t2]) addPath(straight(BX + BY / 2, y, roadX(y), y, 6), TRACK, undefined, true);

  // the suburbs: streets across, two up through them, a crescent off one; each bends a little
  const subE = BX - BY / 2;
  const sys: number[] = [];
  for (let y = Math.round(at(18, 26)); y < M - 16; y += Math.round(at(36, 44))) if (Math.abs(y - RY) > 22) sys.push(y);
  const sxs = [Math.round(at(subE * 0.28, subE * 0.36)), Math.round(at(subE * 0.64, subE * 0.72))];
  for (const y of sys) {
    const bend = at(-5, 5);
    addPath(via([{ x: 1, y }, { x: subE * 0.5, y: y + bend }, { x: subE, y }]), SUB, 'street');
  }
  for (const x of sxs) addPath(straight(x, 6, x, M - 6), SUB, 'street');
  { // the crescent: off one street and back onto it, round a green
    const y = pick(rng, sys.filter((v) => v > 50 || v < M - 50)), dn = y < M / 2 ? 1 : -1, x0 = sxs[0]! + 12, x1 = sxs[1]! - 12, d = 22;
    addPath(via([{ x: x0, y: y + dn * SUB / 2 }, { x: x0 + 2, y: y + dn * d * 0.55 }, { x: x0 + 7, y: y + dn * d * 0.9 }, { x: x0 + 14, y: y + dn * d }, { x: x1 - 14, y: y + dn * d }, { x: x1 - 7, y: y + dn * d * 0.9 }, { x: x1 - 2, y: y + dn * d * 0.55 }, { x: x1, y: y + dn * SUB / 2 }], 4), SUB - 1, 'street');
    decor.push({ kind: 'grass', x: x0 + 9, y: dn > 0 ? y + SUB / 2 + 3 : y - d + SUB / 2 + 1, w: x1 - x0 - 18, h: d - SUB - 4 });
  }

  const SQ = 16, SN = Math.ceil(M / SQ);
  const buckets: Seg[][] = Array.from({ length: SN * SN }, () => []);
  for (const s of segs) {
    const x0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - 10 - s.half) / SQ)), x1 = Math.min(SN - 1, Math.floor((Math.max(s.ax, s.bx) + 10 + s.half) / SQ));
    const y0 = Math.max(0, Math.floor((Math.min(s.ay, s.by) - 10 - s.half) / SQ)), y1 = Math.min(SN - 1, Math.floor((Math.max(s.ay, s.by) + 10 + s.half) / SQ));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) buckets[y * SN + x]!.push(s);
  }
  /** How far a point is outside the nearest road's edge (negative: on it); 10 when none is near. */
  const offRoad = (px: number, py: number): number => {
    const bx = Math.max(0, Math.min(SN - 1, Math.floor(px / SQ))), by = Math.max(0, Math.min(SN - 1, Math.floor(py / SQ)));
    let best = 10;
    for (const s of buckets[by * SN + bx]!) best = Math.min(best, segDist(px, py, s) - s.half);
    return best;
  };

  const obstacles: Building[] = [];
  const storefronts: Storefront[] = [];
  const landmarks: Array<{ name: string; at: Vec2 }> = [];
  const overlaps = (o: Building, pad: number) => obstacles.some((q) => o.x < q.x + q.w + pad && q.x < o.x + o.w + pad && o.y < q.y + q.h + pad && q.y < o.y + o.h + pad);
  const inSea = (x: number, y: number) => x > coastX(y) - 0.5;
  const fits = (o: Building, pad = 1.6, road = 0.8) => {
    if (o.x < 2 || o.y < 2 || o.y + o.h > M - 2 || inSea(o.x + o.w + 2, o.y) || inSea(o.x + o.w + 2, o.y + o.h)) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2], [o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h], [o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };
  const lamp = (x: number, y: number) => { const o = prop('lamp', x - 0.2, y - 0.2, false, rng); if (!overlaps(o, 0.6)) obstacles.push(o); };
  const tree = (x: number, y: number, pad = 1) => add(prop('tree', x, y, false, rng), pad, 0.6);

  // ---- the sea and the cliffs
  for (let y = 0; y < M; y += 4) { const x = Math.round(coastX(y + 2) * 2) / 2; obstacles.push({ kind: 'water', x, y, w: M - x, h: 4, height: 0, tone: 0 }); }
  { // a cove with a beach below the cliff road, away from the headland
    const cy = HY > M / 2 ? Math.round(at(30, HY - 70)) : Math.round(at(HY + 70, M - 40));
    decor.push({ kind: 'sand', x: coastX(cy) - 6, y: cy - 12, w: 6, h: 24 });
    landmarks.push({ name: 'Halden Cove', at: { x: coastX(cy) - 4, y: cy } });
  }
  landmarks.push({ name: 'The headland', at: { x: coastX(HY) - 10, y: HY } });

  // ---- the landing fields: three on the clifftop, inland of the cliff road, a pad marked out in each, an army post
  // by it; the helicopter comes down on one
  const lzYs = [Math.round(at(M * 0.12, M * 0.2)), HY, Math.round(at(M * 0.8, M * 0.88))];
  const exits: Vec2[] = [];
  const lzs: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];
  for (const y of lzYs) {
    const cx = roadX(y) - CR / 2 - 15;
    const f = { x0: cx - 13, y0: y - 13, x1: cx + 13, y1: y + 13 };
    lzs.push(f);
    decor.push({ kind: 'grass', x: f.x0, y: f.y0, w: f.x1 - f.x0, h: f.y1 - f.y0 });
    decor.push({ kind: 'helipad', x: cx - 7, y: y - 7, w: 14, h: 14 });
    exits.push({ x: cx, y });
    // the post: tents, a truck, a sandbag wall facing the town, a floodlight
    const post: Building[] = [prop('tent', f.x0 + 1.5, f.y0 + 1.5, false, rng), prop('tent', f.x0 + 1.5, f.y1 - 5.5, false, rng), prop('truck', f.x1 - 4, f.y0 + 1, false, rng),
      { kind: 'sandbag', x: f.x0 + 1, y: y - 3, w: 1, h: 6, height: 1.2, tone: 0.5 }];
    for (const o of post) if (!overlaps(o, 0.8)) obstacles.push(o);
    lamp(f.x1 - 2, f.y1 - 2);
  }
  landmarks.push({ name: 'Landing field', at: exits[1]! });
  const inLZ = (x: number, y: number, pad = 0) => lzs.some((f) => x > f.x0 - pad && x < f.x1 + pad && y > f.y0 - pad && y < f.y1 + pad);
  const nearExit = (x: number, y: number, r: number) => exits.some((e) => dhypot(e.x - x, e.y - y) < r);

  // ---- the roundabout's island, the bypass's lamps
  decor.push({ kind: 'turning', x: BX - RR - 4.5, y: RY - RR - 4.5, w: 2 * RR + 9, h: 2 * RR + 9 });
  decor.push({ kind: 'clearing', x: BX - RR + 4.5, y: RY - RR + 4.5, w: 2 * RR - 9, h: 2 * RR - 9 });
  for (const [ox, oy] of [[-2.5, -2.5], [1.6, -1.2], [-0.8, 1.8]] as const) obstacles.push(prop('tree', BX + ox, RY + oy, false, rng));
  landmarks.push({ name: 'Bypass roundabout', at: { x: BX, y: RY } });
  for (let y = 10; y < M - 6; y += 24) if (Math.abs(y - RY) > RR + 6) for (const sd of [-1, 1]) lamp(BX + sd * (BY / 2 + 0.9), y);

  // ---- the country east of the bypass, in fields between the tracks; some fields are places
  interface Cell { x0: number; y0: number; x1: number; y1: number; c: number; r: number }
  const rows = [6, t1, RY, t2, M - 6];
  const cells: Cell[] = [];
  for (let r = 0; r < 4; r++) {
    const y0 = rows[r]! + (r === 0 ? 0 : (r === 2 ? HR / 2 : TRACK / 2) + 2), y1 = rows[r + 1]! - (r === 3 ? 0 : (r + 1 === 2 ? HR / 2 : TRACK / 2) + 2);
    cells.push({ x0: BX + BY / 2 + 3, y0, x1: TA - TRACK / 2 - 2, y1, c: 0, r });
    cells.push({ x0: TA + TRACK / 2 + 2, y0, x1: Math.min(roadX(y0), roadX(y1)) - CR / 2 - 2, y1, c: 1, r });
  }
  const roundCell = cells.filter((c) => c.c === 0 && (c.r === 1 || c.r === 2));
  const retail = pick(rng, roundCell);
  const rest = shuffle(rng, cells.filter((c) => c !== retail));
  const westRest = rest.filter((c) => c.c === 0), eastRest = rest.filter((c) => c.c === 1);
  const farm = westRest[0], woods = westRest[1] ?? eastRest[2], allot = westRest[2] ?? eastRest[3];
  const caravans = eastRest.find((c) => !lzs.some((f) => f.y1 > c.y0 && f.y0 < c.y1)) ?? eastRest[0];
  const used = new Set([retail, farm, woods, allot, caravans]);
  const hedgeRow = (x0: number, y0: number, x1: number, y1: number) => { // a hedgerow with gates in it
    const along = x1 - x0 > y1 - y0, len = along ? x1 - x0 : y1 - y0;
    for (let u = 0; u < len - 3; u += at(9, 14)) {
      const l = Math.min(at(5, 9), len - u);
      const o: Building = along ? { kind: 'hedge', x: x0 + u, y: y0 - 0.5, w: l, h: 1, height: 1.6, tone: at(0, 1) } : { kind: 'hedge', x: x0 - 0.5, y: y0 + u, w: 1, h: l, height: 1.6, tone: at(0, 1) };
      if (!inLZ(o.x + o.w / 2, o.y + o.h / 2, 2) && !overlaps(o, 0.8) && fits(o, 0.8, 0.4)) obstacles.push(o);
      if (chance(rng, 0.25)) tree(along ? x0 + u + l / 2 : x0 - 0.4, along ? y0 - 0.4 : y0 + u + l / 2, 0.4);
    }
  };
  for (const c of cells) {
    const W = c.x1 - c.x0, H = c.y1 - c.y0, cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2;
    if (W < 10 || H < 10) continue;
    const scatter = (n: number, kinds: Building['kind'][], pad = 1.2, area = c) => {
      for (let k = 0; k < n * 8 && n > 0; k++) {
        const o = prop(pick(rng, kinds), at(area.x0 + 1, area.x1 - 4), at(area.y0 + 1, area.y1 - 4), chance(rng, 0.5), rng);
        if (o.x + o.w < area.x1 && o.y + o.h < area.y1 && !inLZ(o.x, o.y, 3) && add(o, pad, 0.6)) n--;
      }
    };
    if (c === retail) { // the retail park: the sheds round their car park, the trolleys, the cars left in the bays
      decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H });
      const n = W > 46 ? 3 : 2, sw = (W - 4 - (n - 1) * 3) / n, top = c.r === 1; // (its sheds across the back, the car park toward the road)
      for (let k = 0; k < n; k++) add({ kind: 'warehouse', x: c.x0 + 2 + k * (sw + 3), y: top ? c.y0 + 2 : c.y1 - 16, w: sw, h: 14, height: at(7, 9), tone: at(0, 1) }, 0.6, 0.4);
      const area = { ...c, y0: top ? c.y0 + 20 : c.y0 + 2, y1: top ? c.y1 - 2 : c.y1 - 20 };
      scatter(int(rng, 6, 9), ['car', 'car', 'wreck'], 1.4, area);
      for (let x = c.x0 + 6; x < c.x1 - 4; x += 14) lamp(x, (area.y0 + area.y1) / 2);
      landmarks.push({ name: 'Halden Retail Park', at: { x: cx, y: cy } });
      continue;
    }
    if (c === farm) { // the farm: the farmhouse, the barns, the silos, the yard between them, a tractor
      decor.push({ kind: 'dirt', x: c.x0 + 2, y: c.y0 + 2, w: Math.min(34, W - 4), h: Math.min(30, H - 4) });
      add({ kind: 'house', x: c.x0 + 3, y: c.y0 + 3, w: 9, h: 8, height: 7, tone: at(0, 1) }, 1, 0.4);
      add({ kind: 'barn', x: c.x0 + 16, y: c.y0 + 3, w: Math.min(16, W - 20), h: 10, height: 7, tone: at(0, 1) }, 1, 0.4);
      for (let k = 0; k < 2; k++) add({ kind: 'tank', x: c.x0 + 4 + k * 5, y: c.y0 + 15, w: 4, h: 4, height: 9, tone: 0.3 }, 0.6, 0.4);
      scatter(1, ['truck']);
      hedgeRow(c.x0, c.y1, c.x1, c.y1);
      landmarks.push({ name: 'Cliff Farm', at: { x: cx, y: cy } });
      continue;
    }
    if (c === woods) { // Halden Woods: oaks and beeches close together, a footpath through
      decor.push({ kind: 'grass', x: c.x0, y: c.y0, w: W, h: H });
      const py = cy + at(-H / 4, H / 4);
      addPathLate(straight(c.x0 - 2, py, c.x1 + 2, py + at(-6, 6), 5), 2.5);
      for (let y = c.y0 + 2; y < c.y1 - 1; y += at(5, 7.5)) for (let x = c.x0 + 2; x < c.x1 - 1; x += at(5, 7.5)) {
        if (Math.abs(y - (py + (x - c.x0) / W * 0)) < 3 || chance(rng, 0.25)) continue;
        const o = prop(chance(rng, 0.12) ? 'deadtree' : 'tree', x + at(-1, 1), y + at(-1, 1), false, rng);
        if (!overlaps(o, 0.8)) obstacles.push(o);
      }
      landmarks.push({ name: 'Halden Woods', at: { x: cx, y: cy } });
      continue;
    }
    if (c === allot) { // the allotments: rows of beds, the sheds, the water butts, a scarecrow or two
      decor.push({ kind: 'plots', x: c.x0 + 1, y: c.y0 + 1, w: W - 2, h: H - 2 });
      for (let y = c.y0 + 4; y < c.y1 - 4; y += 11) for (let x = c.x0 + 3; x < c.x1 - 4; x += at(9, 13)) add({ kind: 'building', x, y, w: 2.6, h: 2.2, height: 2.4, tone: at(0, 1) }, 1.2, 0.4);
      hedgeRow(c.x0, c.y0, c.x1, c.y0);
      landmarks.push({ name: 'Allotments', at: { x: cx, y: cy } });
      continue;
    }
    if (c === caravans) { // the caravan park: static caravans in rows on the clifftop, the shower block
      decor.push({ kind: 'grass', x: c.x0, y: c.y0, w: W, h: H });
      for (let y = c.y0 + 3; y < c.y1 - 4; y += 8) {
        if (inLZ(cx, y, 4)) continue;
        for (let x = c.x0 + 2; x < c.x1 - 10; x += 12) add({ kind: 'caravan', x, y, w: 9, h: 3.4, height: 2.8, tone: at(0, 1) }, 1.2, 0.4);
      }
      add({ kind: 'building', x: c.x1 - 9, y: c.y0 + 2, w: 7, h: 5, height: 3.4, tone: at(0, 1) }, 1, 0.4);
      landmarks.push({ name: 'Clifftop caravan park', at: { x: cx, y: cy } });
      continue;
    }
    // a field: crops or pasture, hedgerows round it with gates, a tree in the hedge now and then
    if (!used.has(c)) {
      const parts = lzs.filter((f) => f.y1 > c.y0 && f.y0 < c.y1 && f.x1 > c.x0 && f.x0 < c.x1);
      if (!parts.length) decor.push({ kind: chance(rng, 0.6) ? 'field' : 'grass', x: c.x0 + 1, y: c.y0 + 1, w: W - 2, h: H - 2 });
      hedgeRow(c.x0, c.y0, c.x1, c.y0); hedgeRow(c.x0, c.y1, c.x1, c.y1);
      if (c.c === 0) hedgeRow(c.x0, c.y0, c.x0, c.y1);
      if (chance(rng, 0.4) && !parts.length) scatter(1, ['logs']);
    }
  }
  { // the coastguard station on the headland: its lookout over the sea, the hut
    const x = roadX(HY - 30) + CR / 2 + 2, y = HY - 34;
    if (!inSea(x + 8, y) && !inSea(x + 8, y + 6)) {
      obstacles.push({ kind: 'building', x, y, w: 6, h: 5, height: 3.6, tone: 0.8 }, { kind: 'lookout', x: x + 0.5, y: y + 6.5, w: 3.2, h: 3.2, height: 7, tone: 0.8 });
      landmarks.push({ name: 'Coastguard station', at: { x: x + 3, y } });
    }
  }

  // ---- the suburbs: the places in the blocks between the streets
  const xb = [0, ...sxs, subE], yb = [0, ...[...sys, RY].sort((a, b) => a - b), M];
  interface SCell { x0: number; y0: number; x1: number; y1: number; a: number; b: number }
  const scells: SCell[] = [];
  for (let a = 0; a < xb.length - 1; a++) for (let b = 0; b < yb.length - 1; b++) {
    const x0 = xb[a]! + (a > 0 ? SUB / 2 + 2 : 3), x1 = xb[a + 1]! - (a + 1 < xb.length - 1 ? SUB / 2 + 2 : 3);
    const y0 = yb[b]! + (b > 0 ? (yb[b] === RY ? HR : SUB) / 2 + 3 : 3), y1 = yb[b + 1]! - (b + 1 < yb.length - 1 ? (yb[b + 1] === RY ? HR : SUB) / 2 + 3 : 3);
    let cut = false;
    for (let u = 0; u <= 1 && !cut; u += 0.25) for (let v = 0; v <= 1 && !cut; v += 0.25) cut = offRoad(x0 + (x1 - x0) * u, y0 + (y1 - y0) * v) < 0;
    if (!cut && x1 - x0 > 16 && y1 - y0 > 16) scells.push({ x0, y0, x1, y1, a, b });
  }
  type Site = 'school' | 'church' | 'park' | 'petrol';
  const want: Array<[Site, number, number]> = [['school', 40, 26], ['church', 26, 22], ['park', 22, 18]];
  const free = shuffle(rng, scells);
  const placed: Array<SCell & { site: Site }> = [];
  for (const [site, w, h] of want) {
    const k = free.findIndex((c) => c.x1 - c.x0 >= w && c.y1 - c.y0 >= h && placed.every((p) => Math.abs(p.a - c.a) + Math.abs(p.b - c.b) > 1));
    if (k < 0) continue;
    placed.push({ ...free[k]!, site });
    free.splice(k, 1);
  }
  // the petrol station on Halden Road by the roundabout, its forecourt to the road
  const petrol = { x0: BX - BY / 2 - 30, y0: RY - HR / 2 - 20, x1: BX - BY / 2 - 6, y1: RY - HR / 2 - 1.5, a: -1, b: -1, site: 'petrol' as Site };
  if (petrol.x0 > sxs[1]! + SUB / 2 + 2) placed.push(petrol);
  const inSite = (x: number, y: number, pad = 0) => placed.some((c) => x > c.x0 - pad && x < c.x1 + pad && y > c.y0 - pad && y < c.y1 + pad);
  for (const c of placed) {
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, W = c.x1 - c.x0, H = c.y1 - c.y0;
    switch (c.site) {
      case 'school': { // Halden Primary: the school buildings along one side, the playing field, the fence round it
        add({ kind: 'building', x: c.x0 + 1, y: c.y0 + 1, w: Math.min(24, W - 2), h: 9, height: 6, tone: at(0, 1) }, 1, 0.4);
        decor.push({ kind: 'pitch', x: c.x0 + 3, y: c.y0 + 13, w: Math.min(32, W - 6), h: Math.min(18, H - 15) });
        for (let x = c.x0; x < c.x1 - 3; x += 4.5) if (!(x > cx - 5 && x < cx + 1)) add({ kind: 'fence', x, y: c.y1 + 0.6, w: 4, h: 0.3, height: 2.2, tone: 0.4 }, 0.2, 0.4);
        landmarks.push({ name: 'Halden Primary', at: { x: cx, y: cy } });
        break;
      }
      case 'church': { // St Peter's: the church at the front, the graves round it, yews
        decor.push({ kind: 'grass', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'church', x: cx - 10, y: c.y0 + 1, w: 20, h: 9, height: 9, tone: at(0, 1) }, 1, 0.4);
        for (let y = c.y0 + 13; y < c.y1 - 5; y += 7) for (let x = c.x0 + 2; x < c.x1 - 9; x += 10) decor.push({ kind: 'graves', x, y, w: 8, h: 5 });
        for (let k = 0; k < 4; k++) tree(c.x0 + 1 + k * (W - 3) / 3, c.y1 - 1.6, 0.6);
        landmarks.push({ name: "St Peter's churchyard", at: { x: cx, y: cy } });
        break;
      }
      case 'park': { // the rec: grass, the swings, benches, trees round it
        decor.push({ kind: 'grass', x: c.x0, y: c.y0, w: W, h: H });
        for (let k = 0; k < 6; k++) tree(at(c.x0 + 1, c.x1 - 2), at(c.y0 + 1, c.y1 - 2), 1.6);
        for (let k = 0; k < 2; k++) { const o = prop('bench', at(c.x0 + 2, c.x1 - 4), at(c.y0 + 2, c.y1 - 2), false, rng); if (!overlaps(o, 1)) obstacles.push(o); }
        landmarks.push({ name: 'The rec', at: { x: cx, y: cy } });
        break;
      }
      case 'petrol': { // the petrol station: the canopy over the pumps, the kiosk shop behind
        decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H });
        decor.push({ kind: 'canopy', x: c.x0 + 3, y: c.y1 - 11, w: 14, h: 8 });
        for (const ox of [5, 11]) obstacles.push(prop('pump', c.x0 + 3 + ox, c.y1 - 8.4, false, rng));
        add({ kind: 'shop', x: c.x0 + 2, y: c.y0 + 1, w: 12, h: 6, height: 4, tone: at(0, 1) }, 0.6, 0.2);
        landmarks.push({ name: 'Petrol station', at: { x: cx, y: cy } });
        break;
      }
    }
  }

  // ---- the gun shops: on the suburban streets, their doors on the pavement
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 800; tries++) {
    const p = pick(rng, paths), k = int(rng, 1, p.pts.length - 2), q = p.pts[k];
    if (!q || p.kind !== 'street' || (p.w !== SUB && p.w !== HR) || q.x > subE - 8) continue;
    const a = p.pts[k - 1]!, b = p.pts[k + 1]!;
    const across = Math.abs(b.x - a.x) > Math.abs(b.y - a.y) * 4, upright = Math.abs(b.y - a.y) > Math.abs(b.x - a.x) * 4;
    if (!across && !upright) continue;
    const side = chance(rng, 0.5) ? 1 : -1, hw = p.w / 2;
    const st: Building = across
      ? { kind: 'store', x: q.x - 4.5, y: side > 0 ? Math.ceil(q.y + hw + 1.6) : Math.floor(q.y - hw - 1.6) - 7.5, w: 9, h: 7.5, height: 5, tone: 0.5 }
      : { kind: 'store', x: side > 0 ? Math.ceil(q.x + hw + 1.6) : Math.floor(q.x - hw - 1.6) - 7.5, y: q.y - 4.5, w: 7.5, h: 9, height: 5, tone: 0.5 };
    if (storefronts.some((f) => dhypot(f.x - st.x, f.y - st.y) < 60) || inSite(st.x + st.w / 2, st.y + st.h / 2, 2)) continue;
    if (!add(st, 1.2, 0.6)) continue;
    const n = across ? { x: 0, y: side > 0 ? -1 : 1 } : { x: side > 0 ? -1 : 1, y: 0 };
    storefronts.push({ x: st.x, y: st.y, w: st.w, h: st.h, door: { x: st.x + st.w / 2 + n.x * (st.w / 2 + 1.3), y: st.y + st.h / 2 + n.y * (st.h / 2 + 1.3) }, facing: n });
  }

  // ---- the suburbs' houses: semis in pairs set back behind front gardens, a car on the drive; the parade of shops on
  // Halden Road
  const hr = createRng(seed ^ 0x5a18);
  for (const p of paths) {
    if (p.kind !== 'street' || p.w === 9) continue; // (not the roundabout)
    for (let k = 0; k < p.pts.length - 1; k++) {
      const a = p.pts[k]!, b = p.pts[k + 1]!, L = dhypot(b.x - a.x, b.y - a.y);
      if (L < 3 || Math.max(a.x, b.x) > subE + 1) continue;
      const tx = (b.x - a.x) / L, ty = (b.y - a.y) / L, along = Math.abs(tx) > Math.abs(ty);
      for (const sd of [-1, 1]) {
        const nx = -ty * sd, ny = tx * sd;
        let u = range(hr, 0, 2);
        while (u < L - 1) {
          const parade = p.w === HR && range(hr, 0, 1) < 0.5;
          const front = parade ? range(hr, 7, 9) : range(hr, 11, 13), depth = parade ? range(hr, 7, 9) : 7;
          const set = parade ? 1.6 : range(hr, 4.5, 6); // the front garden
          const q = { x: a.x + tx * (u + front / 2), y: a.y + ty * (u + front / 2) }, off = p.w / 2 + set + depth / 2;
          const c = { x: q.x + nx * off, y: q.y + ny * off };
          const w = along ? front : depth, h = along ? depth : front;
          if (inSite(c.x, c.y, 2) || offRoad(c.x, c.y) < depth / 2 + 1) { u += 1.5; continue; }
          if (parade) {
            if (!add({ kind: 'shop', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, 4.5, 6), tone: range(hr, 0, 1) }, 0.3, 0.9)) { u += 1.5; continue; }
          } else { // a pair of semis under one roof line: two houses side by side
            const hw = along ? w / 2 - 0.15 : w, hh = along ? h : h / 2 - 0.15;
            const h1: Building = { kind: 'house', x: c.x - w / 2, y: c.y - h / 2, w: hw, h: hh, height: range(hr, 6, 7), tone: range(hr, 0, 1), north: ny < -0.5 };
            const h2: Building = { ...h1, x: along ? c.x + 0.15 : h1.x, y: along ? h1.y : c.y + 0.15, tone: h1.tone };
            if (!fits(h1, 0.2, 0.9) || !fits(h2, 0.2, 0.9) || overlaps({ ...h1, w: w, h: h }, 1.2)) { u += 1.5; continue; }
            obstacles.push(h1, h2);
            if (chance(hr, 0.4)) { const g = { x: q.x + nx * (p.w / 2 + set / 2), y: q.y + ny * (p.w / 2 + set / 2) }; const o = prop('car', g.x - 1.4, g.y - 1.4, !along, hr); if (!overlaps(o, 0.4)) obstacles.push(o); }
            decor.push({ kind: 'grass', x: Math.min(c.x - w / 2, q.x + nx * (p.w / 2 + 1)), y: Math.min(c.y - h / 2, q.y + ny * (p.w / 2 + 1)), w: along ? w : set - 1, h: along ? set - 1 : h });
          }
          u += front + (parade ? range(hr, 0.2, 0.5) : range(hr, 1.5, 3));
        }
      }
    }
  }
  // the back gardens: a shed, a tree, a trampoline gone to rust
  for (let y = 8; y < M - 8; y += 10) for (let x = 6; x < subE - 6; x += 10) {
    const px = x + range(hr, 0, 4), py = y + range(hr, 0, 4);
    if (offRoad(px, py) < 9 || inSite(px, py, 3) || chance(hr, 0.5)) continue;
    add(chance(hr, 0.6) ? prop('tree', px, py, false, hr) : { kind: 'building', x: px - 1.3, y: py - 1.1, w: 2.6, h: 2.2, height: 2.4, tone: range(hr, 0, 1) }, 1.4, 6);
  }
  // the gun shops, if the streets gave no room: a shop turned into one
  {
    const cands = obstacles.filter((o) => o.kind === 'shop' && o.w >= 9 && o.h >= 7.5);
    for (const o of cands) {
      if (storefronts.length >= STORE_COUNT) break;
      if (storefronts.some((f) => dhypot(f.x - o.x, f.y - o.y) < 40)) continue;
      const sd = [{ x: 0, y: 1 }, { x: 0, y: -1 }].find((n) => offRoad(o.x + o.w / 2, o.y + o.h / 2 + n.y * (o.h / 2 + 1.3)) < 2.5);
      if (!sd) continue;
      if (sd.y > 0) o.y += o.h - 7.5;
      o.y = sd.y > 0 ? Math.floor(o.y + 7.5) - 7.5 : Math.ceil(o.y);
      o.x += (o.w - 9) / 2; o.w = 9; o.h = 7.5;
      o.kind = 'store'; o.height = 5; o.tone = 0.5;
      storefronts.push({ x: o.x, y: o.y, w: o.w, h: o.h, door: { x: o.x + o.w / 2, y: o.y + o.h / 2 + sd.y * (o.h / 2 + 1.3) }, facing: { x: sd.x, y: sd.y } });
    }
  }

  // ---- the roads: the cars that tried for the bypass and stopped, a crash on the roundabout, the army's roadblock on
  // the cliff road; what people dropped
  const fr = createRng(seed ^ 0x5a19);
  let cars = 0;
  for (let k = 0; k < 600 && cars < 46; k++) {
    const p = pick(fr, paths);
    if (!p.kind || p.pts.length < 3) continue;
    const i = int(fr, 1, p.pts.length - 2), q = p.pts[i]!, a = p.pts[i - 1]!, b = p.pts[i + 1]!;
    const across = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
    const lane = p.kind === 'boulevard' ? (chance(fr, 0.5) ? 1 : -1) * 3.6 : (chance(fr, 0.5) ? 1 : -1) * Math.max(0, p.w / 2 - 1.8);
    const roll = range(fr, 0, 1);
    const o = roll < 0.12 ? prop('truck', q.x + (across ? 0 : lane) - 1.5, q.y + (across ? lane : 0) - 4, across, fr)
      : prop(roll < 0.85 ? 'car' : 'wreck', q.x + (across ? range(fr, -2, 2) : lane) - 1.4, q.y + (across ? lane : range(fr, -2, 2)) - 1.4, across, fr);
    if (nearExit(o.x + o.w / 2, o.y + o.h / 2, 12) || overlaps(o, 1.1) || inSea(o.x + o.w + 1, o.y)) continue;
    if (storefronts.some((f) => dhypot(f.door.x - o.x - o.w / 2, f.door.y - o.y - o.h / 2) < 5)) continue;
    obstacles.push(o); cars++;
  }
  for (let k = 0; k < 50; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 0, p.pts.length - 1)]!, s = range(fr, 2.5, 5);
    decor.push({ kind: chance(fr, 0.6) ? 'litter' : 'luggage', x: q.x + range(fr, -p.w / 2, p.w / 2) - s / 2, y: q.y + range(fr, -3, 3) - s / 2, w: s, h: s });
  }
  landmarks.push({ name: 'The bypass', at: { x: BX, y: RY - 60 } }, { name: 'Halden Road', at: { x: subE / 2, y: RY } }, { name: 'Cliff road', at: { x: roadX(HY + 50), y: HY + 50 } });

  // ---- blocks
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const mid = { x: bx + BLOCK / 2, y: by + BLOCK / 2 };
    const district: District = inSea(mid.x, mid.y) ? 'water' : mid.x < subE ? 'residential' : 'outskirts';
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  // where jobs may be: along the roads and tracks (their middle and either side of the wider ones), the footpaths, the
  // fields' edges; off buildings and the sea, away from the landing fields
  const pts: Vec2[] = [];
  for (const p of paths) {
    const wide = p.w >= SUB;
    for (let k = 0; k < p.pts.length - 1; k++) {
      const a = p.pts[k]!, b = p.pts[k + 1]!, L = dhypot(b.x - a.x, b.y - a.y);
      if (L < 0.01) continue;
      const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
      for (let d = 0; d < L; d += 4) for (const o of p.kind === 'boulevard' ? [-3.6, 3.6] : wide ? [0, -2.4, 2.4] : [0]) pts.push({ x: a.x + ((b.x - a.x) * d) / L + nx * o, y: a.y + ((b.y - a.y) * d) / L + ny * o });
    }
  }
  for (const c of cells) for (let y = c.y0 + 4; y < c.y1 - 3; y += 8) for (let x = c.x0 + 4; x < c.x1 - 3; x += 8) pts.push({ x, y }); // (across the fields)
  const solid = obstacles.filter((o) => o.kind === 'building' || o.kind === 'shop' || o.kind === 'store' || o.kind === 'house' || o.kind === 'warehouse' || o.kind === 'church' || o.kind === 'barn' || o.kind === 'tank' || o.kind === 'caravan' || o.kind === 'lookout' || o.kind === 'hedge');
  const spots = pts.filter((q) => q.x > 12 && q.y > 12 && q.y < M - 12 && q.x < coastX(q.y) - 6
    && !nearExit(q.x, q.y, 16) && dhypot(q.x - BX, q.y - RY) > RR - 3
    && !solid.some((o) => q.x > o.x - 3 && q.x < o.x + o.w + 3 && q.y > o.y - 3 && q.y < o.y + o.h + 3)
    && !obstacles.some((o) => (o.kind === 'tree' || o.kind === 'deadtree') && dhypot(q.x - o.x, q.y - o.y) < 2));
  // where a car is left: in the road along the streets and the roads, every so often
  const parking: ParkingSpot[] = [];
  for (const p of paths) {
    if (p.kind !== 'street' && p.kind !== 'drive' && p.kind !== 'boulevard') continue;
    if (p.w === 9) continue;
    for (let k = 2; k < p.pts.length - 2; k += 4) {
      const q = p.pts[k]!, a = p.pts[k - 1]!, b = p.pts[k + 1]!, across = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
      const o = p.kind === 'boulevard' ? 3.6 : 0;
      const s = across ? { x: q.x, y: q.y + o } : { x: q.x + o, y: q.y };
      if (!nearExit(s.x, s.y, 14) && offRoad(s.x, s.y) < -2 && dhypot(s.x - BX, s.y - RY) > RR + 6) parking.push({ ...s, heading: across ? 0 : Math.PI / 2 });
    }
  }

  // the ways in: a shop's door on the side toward its street
  const toStreet = (b: Building): Vec2 => {
    const sides = [{ x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];
    let best = sides[0]!, d = 1e9;
    for (const n of sides) { const v = offRoad(b.x + b.w / 2 + n.x * (b.w / 2 + 2), b.y + b.h / 2 + n.y * (b.h / 2 + 2)); if (v < d) { d = v; best = n; } }
    return best;
  };
  const interiors = carveInteriors(seed, obstacles, [...storefronts.map((f) => f.door), ...exits], { kinds: ['shop'], out: toStreet });
  return finishMap(seed, 'headland', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts: spots, parking, paths, exits });

  // (paths laid after the places: a footpath through the woods; it is in `paths` but not in the road index, so nothing
  // is kept off it but the trees)
  function addPathLate(pts: Vec2[], w: number) { paths.push({ pts, w, track: false }); }
}
