// The lake (Redwater's second chapter, content v15 on): a lake in the pines, not a street grid. The water fills the
// south of the map behind a shore that wanders (a bay, a point, the land coming down round both ends), an island of
// pines out in it. The lakeside road follows the shore; between the road and the water, the marina (its jetties, the
// boathouses, the sailing club, the fuel pump), the beach (sand, the lifeguard's tower, the kiosk), picnic tables,
// rowing boats pulled up on the bank, jetties out into the lake: the speedboat waits at the end of one of them, the
// only way out. Above the road, the pines climb away to the north, dirt tracks winding up through them to the lodge,
// the campsite, cabins in their clearings. Every random choice is from the seed, and no trigonometry: the server
// rebuilds it the same.
import { createRng, chance, int, pick, range } from './rng';
import { datan2, dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const ROAD = 7; // the lakeside road
const TRACK = 7; // a dirt track up through the pines
const FOOT = 3.6; // a footpath between them
const JETTY = 4;
const TREE_STEP = 4.6;

interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];
type Kind = 'lodge' | 'campsite' | 'cabins' | 'picnic';

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateLakeside(seed: number): MapData {
  const rng = createRng(seed ^ 0x1a4e);
  const at = (lo: number, hi: number) => range(rng, lo, hi);

  // ---- the shore: control points across the map, the land coming down at both ends, a bay somewhere in the middle;
  // joined straight, then smoothed
  const cps: number[] = [];
  for (let k = 0; k <= 9; k++) { const x = -20 + k * 40; cps.push(x < 50 || x > 270 ? at(248, 282) : at(180, 212)); }
  const bay = int(rng, 3, 6); cps[bay] = cps[bay]! - at(18, 32);
  const raw: number[] = [];
  for (let x = 0; x <= MAP_SIZE; x++) { const u = (x + 20) / 40, k = Math.min(8, Math.floor(u)), f = u - k; raw.push(cps[k]! * (1 - f) + cps[k + 1]! * f); }
  const shoreAt: number[] = raw.map((_, x) => { let s = 0, n = 0; for (let d = -12; d <= 12; d++) { const v = raw[x + d]; if (v !== undefined) { s += v; n++; } } return s / n; });
  const shore = (x: number) => shoreAt[Math.max(0, Math.min(MAP_SIZE, Math.round(x)))]!;
  const roadY = (x: number) => shore(x) - 24;
  /** The lowest the road's south edge comes between x0 and x1 (where something below it must start). */
  const below = (x0: number, x1: number) => { let m = 0; for (let x = x0; x <= x1 + 0.5; x += 1) m = Math.max(m, roadY(x)); return m + ROAD / 2; };

  const paths: Path[] = [];
  const segs: Seg[] = [];
  const addPath = (pts: Vec2[], w: number, kind: Path['kind'], track = false) => {
    paths.push(kind ? { pts, w, track, kind } : { pts, w, track });
    for (let k = 0; k < pts.length - 1; k++) segs.push({ ax: pts[k]!.x, ay: pts[k]!.y, bx: pts[k + 1]!.x, by: pts[k + 1]!.y, half: w / 2 });
  };
  // ---- the lakeside road, edge to edge along the shore
  const road: Vec2[] = [];
  for (let x = 0; x <= MAP_SIZE; x += 8) road.push({ x: Math.min(MAP_SIZE - 1, Math.max(1, x)), y: roadY(x) });
  addPath(road, ROAD, 'road');
  // ---- the tracks up through the pines from the road, wandering, every sixty yards or so; two across the slope
  // joining them, one high up, one halfway, so there is always another way round
  const tracks: Vec2[][] = [];
  for (const x0 of [at(14, 40), at(78, 104), at(142, 168), at(206, 232), at(270, 300)]) {
    const pts: Vec2[] = [];
    let x = x0;
    for (let y = roadY(x0); y > 6; y -= 12) { pts.push({ x, y }); x = Math.max(12, Math.min(MAP_SIZE - 12, x + at(-6, 6))); }
    pts.push({ x, y: 2 });
    addPath(pts, TRACK, undefined, true);
    tracks.push(pts);
  }
  { // footpaths through the trees between each track and the next, two or three of them, wandering
    const ups = tracks.slice();
    for (let k = 0; k < ups.length - 1; k++) {
      const A = ups[k]!, B = ups[k + 1]!;
      for (let n = int(rng, 2, 3); n > 0; n--) {
        const a = A[int(rng, 2, A.length - 3)]!, b = B.reduce((m, q) => (Math.abs(q.y - a.y) < Math.abs(m.y - a.y) ? q : m), B[0]!);
        const pts: Vec2[] = [a];
        for (let f = 1; f < 4; f++) pts.push({ x: a.x + ((b.x - a.x) * f) / 4, y: a.y + ((b.y - a.y) * f) / 4 + at(-6, 6) });
        pts.push(b);
        addPath(pts, FOOT, undefined, false);
      }
    }
  }
  for (const [lo, hi] of [[40, 80], [104, 150]] as const) {
    const pts: Vec2[] = [];
    let y = at(lo, hi);
    for (let x = 1; x < MAP_SIZE; x += 12) { pts.push({ x, y: Math.min(y, roadY(x) - 22) }); y = Math.max(lo, Math.min(hi, y + at(-5, 5))); }
    pts.push({ x: MAP_SIZE - 1, y: Math.min(y, roadY(MAP_SIZE - 1) - 22) });
    addPath(pts, TRACK, undefined, true);
    tracks.push(pts);
  }

  const SQ = 16, SN = Math.ceil(MAP_SIZE / SQ);
  const buckets: Seg[][] = Array.from({ length: SN * SN }, () => []);
  let indexed = 0;
  /** How far a point is outside the nearest path's edge (negative: on it); 10 when none is near. */
  const offPath = (px: number, py: number): number => {
    for (; indexed < segs.length; indexed++) {
      const s = segs[indexed]!;
      const x0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - 10 - s.half) / SQ)), x1 = Math.min(SN - 1, Math.floor((Math.max(s.ax, s.bx) + 10 + s.half) / SQ));
      const y0 = Math.max(0, Math.floor((Math.min(s.ay, s.by) - 10 - s.half) / SQ)), y1 = Math.min(SN - 1, Math.floor((Math.max(s.ay, s.by) + 10 + s.half) / SQ));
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
  const overlaps = (o: Building, pad: number, dry = false) => obstacles.some((q) => !(dry && q.kind === 'water') && o.x < q.x + q.w + pad && q.x < o.x + o.w + pad && o.y < q.y + q.h + pad && q.y < o.y + o.h + pad);
  const wet = (x: number, y: number) => y > shore(x) - 0.5;
  const fits = (o: Building, pad = 1.4, path = 0.8) => {
    if (o.x < 2 || o.y < 2 || o.x + o.w > MAP_SIZE - 2) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2], [o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h], [o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]] as const) {
      if (offPath(px, py) < path || wet(px, py)) return false;
    }
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, path?: number) => { if (!fits(o, pad, path)) return false; obstacles.push(o); return true; };
  /** Add it, stepping it away from the road (dy a step, + south, - north) until it is clear of it: where the road
   * climbs, what is straight below it is nearer than it looks. */
  const shove = (o: Building, dy: number, pad?: number, path?: number) => { for (let k = 0; k < 14; k++, o.y += dy) if (add(o, pad, path)) return true; return false; };

  // ---- the jetties: three at the marina, two more along the shore; the island, out past them
  let marinaX = at(60, MAP_SIZE - 120); // where the shore runs flattest, of a few tries
  for (let k = 0, best = Math.abs(shore(marinaX + 40) - shore(marinaX - 20)); k < 6; k++) {
    const x = at(60, MAP_SIZE - 120), d = Math.abs(shore(x + 40) - shore(x - 20));
    if (d < best) { best = d; marinaX = x; }
  }
  const jetties: Array<{ x: number; len: number }> = [0, 14, 28].map((o) => ({ x: marinaX + o, len: at(22, 27) }));
  for (let tries = 0; jetties.length < 5 && tries < 200; tries++) {
    const x = at(22, MAP_SIZE - 22);
    if (jetties.some((j) => Math.abs(j.x - x) < 34)) continue;
    jetties.push({ x, len: at(17, 23) });
  }
  jetties.sort((a, b) => a.x - b.x);
  let beach = { x0: 0, x1: 0 };
  for (let tries = 0; tries < 200; tries++) {
    const x0 = at(10, MAP_SIZE - 70);
    if (jetties.some((j) => j.x > x0 - 10 && j.x < x0 + 60)) continue;
    beach = { x0, x1: x0 + 50 };
    break;
  }
  let island: { x: number; y: number; r: number } | null = null;
  for (let tries = 0; tries < 100 && !island; tries++) {
    const x = at(50, MAP_SIZE - 50), r = at(10, 14), y = shore(x) + at(42, 62);
    if (y + r > MAP_SIZE - 6 || jetties.some((j) => Math.abs(j.x - x) < r + 12 && shore(j.x) + j.len > y - r - 10)) continue;
    island = { x, y, r };
  }

  // ---- the water: strips down from the shore to the edge, cut round the jetties and the island; the bank above it
  {
    const cuts = jetties.map((j) => [j.x - JETTY / 2, j.x + JETTY / 2] as const);
    let x = 0;
    while (x < MAP_SIZE) {
      const inJ = cuts.find(([a, b]) => x >= a - 0.01 && x < b);
      if (inJ) { // under the jetty: water past its end only
        const j = jetties.find((q) => q.x - JETTY / 2 === inJ[0])!, end = shore(j.x) + j.len;
        obstacles.push({ kind: 'water', x: inJ[0], y: end, w: JETTY, h: MAP_SIZE - end, height: 0, tone: 0 });
        decor.push({ kind: 'pier', x: inJ[0], y: shore(j.x) - 2, w: JETTY, h: j.len + 2 });
        x = inJ[1];
        continue;
      }
      const next = Math.min(x + 2, MAP_SIZE, ...cuts.map(([a]) => a).filter((a) => a > x));
      const mx = (x + next) / 2, top = shore(mx);
      if (island && Math.abs(mx - island.x) < island.r) {
        const hh = Math.sqrt(island.r * island.r - (mx - island.x) * (mx - island.x));
        obstacles.push({ kind: 'water', x, y: top, w: next - x, h: island.y - hh - top, height: 0, tone: 0 });
        obstacles.push({ kind: 'water', x, y: island.y + hh, w: next - x, h: MAP_SIZE - island.y - hh, height: 0, tone: 0 });
      } else obstacles.push({ kind: 'water', x, y: top, w: next - x, h: MAP_SIZE - top, height: 0, tone: 0 });
      if (mx < beach.x0 || mx > beach.x1) decor.push({ kind: 'bank', x, y: top - 2.5, w: next - x + 0.05, h: 2.5 });
      x = next;
    }
  }
  const exits = jetties.map((j) => ({ x: j.x, y: shore(j.x) + j.len - 2.5 }));
  landmarks.push({ name: 'The lake', at: { x: MAP_SIZE / 2, y: shore(MAP_SIZE / 2) + 40 } });
  if (island) {
    decor.push({ kind: 'clearing', x: island.x - island.r, y: island.y - island.r, w: island.r * 2, h: island.r * 2 });
    for (let k = 0; k < 14; k++) {
      const x = island.x + at(-island.r + 2, island.r - 2), y = island.y + at(-island.r + 2, island.r - 2);
      if (dhypot(x - island.x, y - island.y) > island.r - 2) continue;
      const o: Building = { kind: 'tree', x: x - 0.5, y: y - 0.5, w: 1, h: 1, height: at(8, 13), tone: at(0, 0.66) };
      if (!overlaps(o, 1.2)) obstacles.push(o);
    }
    landmarks.push({ name: 'The island', at: island });
  }

  // ---- the marina: the gravel, the boathouses at the water's edge, the sailing club, the fuel pump, boats moored
  {
    const x0 = marinaX - 22, x1 = marinaX + 44, y0 = below(x0, x1) + 2;
    decor.push({ kind: 'lot', x: x0, y: y0, w: x1 - x0, h: shore(marinaX + 14) - y0 - 1 });
    for (const bx of [marinaX - 16, marinaX + 34]) {
      const top = shore(bx + 4);
      const o: Building = { kind: 'boathouse', x: bx, y: top - 7, w: 8, h: 9.5, height: 4.6, tone: at(0, 1) };
      if (!overlaps(o, 1, true) && offPath(o.x, o.y) > 0.8 && offPath(o.x + o.w, o.y) > 0.8) obstacles.push(o); // (its far end out over the water)
    }
    for (const ox of [2, 0, 4, -4, 8]) if (shove({ kind: 'shop', x: marinaX + ox, y: below(marinaX + ox, marinaX + ox + 12) + 1.4, w: 12, h: 8, height: 4.6, tone: at(0, 1) }, 0.6, 1, 0.6)) break; // the sailing club
    add({ kind: 'pump', x: marinaX + 15.6, y: shore(marinaX + 14) - 4, w: 1.2, h: 2.8, height: 2.2, tone: 0.5 }, 0.8, 0.4);
    for (const j of jetties.slice(0, 5)) if (Math.abs(j.x - marinaX - 14) < 20) { // a rowing boat on the west side of each
      const o: Building = { kind: 'rowboat', x: j.x - JETTY / 2 - 2.4, y: shore(j.x) + at(4, j.len - 10), w: 2, h: 5.5, height: 0.8, tone: at(0, 1) };
      obstacles.push(o);
    }
    landmarks.push({ name: 'Marina', at: { x: marinaX + 14, y: shore(marinaX + 14) - 6 } }, { name: 'Sailing club', at: { x: marinaX + 8, y: y0 + 5 } });
  }
  // ---- the beach: sand from the road to the water, the lifeguard's tower, the kiosk, a bench or two
  if (beach.x1 > 0) {
    for (let x = beach.x0; x < beach.x1; x += 2) decor.push({ kind: 'sand', x, y: roadY(x + 1) + ROAD / 2 + 1, w: 2.05, h: shore(x + 1) - roadY(x + 1) - ROAD / 2 + 0.6 });
    const mx = (beach.x0 + beach.x1) / 2;
    shove({ kind: 'lookout', x: mx - 1.5, y: shore(mx) - 9, w: 3, h: 3, height: 5.6, tone: 0.5 }, 0.5, 1, 0.4);
    for (const ox of [6, 12, 20, 30]) if (shove({ kind: 'shop', x: beach.x0 + ox, y: below(beach.x0 + ox, beach.x0 + ox + 7) + 1.4, w: 7, h: 6.6, height: 3.8, tone: at(0, 1) }, 0.6, 1, 0.5)) break; // the kiosk
    for (let k = 0; k < 4; k++) add(prop('bench', at(beach.x0 + 16, beach.x1 - 4), shore(mx) - at(5, 12), false, rng), 1.5, 0.4);
    landmarks.push({ name: 'The beach', at: { x: mx, y: shore(mx) - 6 } });
  }

  // ---- the gun shops: on the road's far side, their doors to it
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 400; tries++) {
    const q = pick(rng, road);
    if (q.x < 12 || q.x > MAP_SIZE - 12) continue;
    const st: Building = { kind: 'store', x: q.x - 4.5, y: Math.min(roadY(q.x - 4.5), roadY(q.x + 4.5)) - ROAD / 2 - 1.6 - 7.5, w: 9, h: 7.5, height: 5, tone: 0.5 };
    if (storefronts.some((f) => dhypot(f.x - st.x, f.y - st.y) < 60) || !shove(st, -0.6, 1.4, 0.6)) continue;
    storefronts.push({ x: st.x, y: st.y, w: st.w, h: st.h, door: { x: st.x + st.w / 2, y: st.y + st.h + 1.3 }, facing: { x: 0, y: 1 } });
  }

  // ---- holiday cottages along the road's far side, looking out over it at the lake
  for (let tries = 0, n = int(rng, 5, 7); n > 0 && tries < 200; tries++) {
    const q = pick(rng, road), w = at(6.5, 8.5), h = at(5.5, 7);
    if (q.x < 10 || q.x > MAP_SIZE - 12) continue;
    const o: Building = { kind: 'house', x: q.x - w / 2, y: Math.min(roadY(q.x - w / 2), roadY(q.x + w / 2)) - ROAD / 2 - 2.4 - h, w, h, height: at(3.6, 4.6), tone: at(0, 1) };
    if (shove(o, -0.6, 3, 1.2)) n--;
  }

  // ---- the clearings up the tracks: the lodge, the campsite, cabins, picnic tables
  const clearings: Array<{ x: number; y: number; r: number; kind: Kind }> = [];
  const want: Kind[] = ['lodge', 'campsite', 'cabins', 'cabins', 'cabins', 'cabins', 'picnic'];
  for (const kind of want) {
    const r = kind === 'lodge' ? 17 : kind === 'campsite' ? 18 : kind === 'picnic' ? 10 : 12;
    for (let tries = 0; tries < 80; tries++) {
      const t = pick(rng, tracks), k = int(rng, 1, t.length - 2), a = t[k]!, b = t[k + 1]!;
      const L = dhypot(b.x - a.x, b.y - a.y) || 1, side = chance(rng, 0.5) ? 1 : -1, off = r * 0.75 + TRACK / 2;
      const q = { x: a.x - ((b.y - a.y) / L) * side * off, y: a.y + ((b.x - a.x) / L) * side * off }; // beside the track, just off it
      if (q.y > roadY(q.x) - r - 8 || q.y < r + 4 || q.x < r + 4 || q.x > MAP_SIZE - r - 4) continue;
      if (clearings.some((c) => dhypot(c.x - q.x, c.y - q.y) < c.r + r + 8) || storefronts.some((f) => dhypot(f.x - q.x, f.y - q.y) < r + 10)) continue;
      clearings.push({ x: q.x, y: q.y, r, kind });
      break;
    }
  }
  for (const c of clearings) {
    decor.push({ kind: 'clearing', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
    const around = (n: number, make: () => Building, pad = 1.4) => {
      for (let k = 0; k < n * 20 && n > 0; k++) {
        const o = make(), fx = at(-1, 1), fy = at(-1, 1), d = dhypot(fx, fy) || 1, r = Math.max(0, c.r - Math.max(o.w, o.h) / 2) * at(0, 1);
        o.x = c.x + (fx / d) * r - o.w / 2; o.y = c.y + (fy / d) * r - o.h / 2;
        if (add(o, pad, 1)) n--;
      }
    };
    switch (c.kind) {
      case 'lodge': // the lodge: a long timber building, its porch, the guests' cars
        around(1, () => ({ kind: 'building', x: 0, y: 0, w: 20, h: 11, height: 7, tone: at(0, 1) }));
        around(int(rng, 2, 3), () => prop(chance(rng, 0.7) ? 'car' : 'wreck', 0, 0, chance(rng, 0.5), rng));
        around(1, () => ({ kind: 'shop', x: 0, y: 0, w: 9, h: 7.5, height: 4.2, tone: at(0, 1) })); // the bait and tackle shop
        landmarks.push({ name: 'Lakeside Lodge', at: c });
        break;
      case 'campsite': // tents left standing, a fire still warm, the cars, a camper's van
        around(int(rng, 4, 7), () => prop('tent', 0, 0, chance(rng, 0.5), rng));
        around(int(rng, 1, 3), () => prop(chance(rng, 0.5) ? 'car' : 'truck', 0, 0, chance(rng, 0.5), rng));
        decor.push({ kind: 'campfire', x: c.x - 1, y: c.y - 1, w: 2, h: 2 });
        landmarks.push({ name: 'Campsite', at: c });
        break;
      case 'cabins': // a cabin or two, the log pile, a car
        around(int(rng, 1, 2), () => ({ kind: 'house', x: 0, y: 0, w: at(6, 8), h: at(5.5, 7), height: at(3.6, 4.6), tone: at(0, 1) }), 2);
        around(1, () => prop('logs', 0, 0, chance(rng, 0.5), rng));
        if (chance(rng, 0.5)) around(1, () => prop('car', 0, 0, chance(rng, 0.5), rng));
        if (!landmarks.some((m) => m.name === 'Cabins')) landmarks.push({ name: 'Cabins', at: c });
        break;
      case 'picnic':
        around(int(rng, 3, 5), () => prop('bench', 0, 0, chance(rng, 0.5), rng));
        landmarks.push({ name: 'Picnic site', at: c });
        break;
    }
  }
  const inClearing = (x: number, y: number, pad: number) => clearings.some((c) => dhypot(x - c.x, y - c.y) < c.r + pad);

  // ---- along the shore: rowing boats pulled up on the bank, benches, a fire
  const fr = createRng(seed ^ 0x1a4f);
  for (let k = 0, n = 0; k < 200 && n < 10; k++) {
    const x = range(fr, 8, MAP_SIZE - 12), y = shore(x) - range(fr, 3, 6);
    if ((x > beach.x0 - 4 && x < beach.x1 + 4) || Math.abs(x - marinaX - 14) < 40) continue;
    const o: Building = chance(fr, 0.6) ? { kind: 'rowboat', x: x - 2.75, y: y - 1, w: 5.5, h: 2, height: 0.8, tone: range(fr, 0, 1) } : prop('bench', x, y, false, fr);
    if (add(o, 1.6, 0.8)) n++;
  }
  for (let k = 0, n = 0; k < 200 && n < 5; k++) {
    const x = range(fr, 8, MAP_SIZE - 8), y = range(fr, 8, roadY(x) - 4);
    if (offPath(x, y) > -0.5 || offPath(x, y) < -2) continue;
    const o: Building = { kind: 'barrel', x: x - 0.45, y: y - 0.45, w: 0.9, h: 0.9, height: 1.3, tone: 0.8 };
    if (!overlaps(o, 1.5)) { obstacles.push(o); n++; }
  }
  for (let k = 0, n = 0; k < 300 && n < 14; k++) { // the cars people left on the road when they ran for the boats
    const q = pick(fr, road);
    const o = prop(chance(fr, 0.7) ? 'car' : 'wreck', q.x + range(fr, -3, 3) - 3.2, q.y + (chance(fr, 0.5) ? 1.6 : -1.6) - 1.45, true, fr);
    if (overlaps(o, 1.4) || q.x < 6 || q.x > MAP_SIZE - 8) continue;
    obstacles.push(o); n++;
  }
  for (const x of [...jetties.map((j) => j.x - 4), beach.x0 + 25]) if (x > 4) { const o = prop('lamp', x, roadY(x) + ROAD / 2 + 0.8, false, fr); if (!overlaps(o, 0.4)) obstacles.push(o); }

  // ---- the forest: pines and a few broad trees, thick above the road, thinner along the shore; trails and clearings
  // kept open; fallen trunks, boulders, brush
  const tr = createRng(seed ^ 0x1a50);
  for (let y = 3; y < MAP_SIZE - 3; y += TREE_STEP) for (let x = 3; x < MAP_SIZE - 3; x += TREE_STEP) {
    const px = x + range(tr, 0, TREE_STEP), py = y + range(tr, 0, TREE_STEP), roll = range(tr, 0, 1);
    if (py > shore(px) - 3.5) continue;
    const below = py > roadY(px);
    if (roll > (below ? 0.3 : 0.68)) continue;
    if (offPath(px, py) < 1.4 || inClearing(px, py, 1.2)) continue;
    if (below && ((px > beach.x0 - 3 && px < beach.x1 + 3) || (px > marinaX - 24 && px < marinaX + 46))) continue;
    const tone = range(tr, 0, 1), dead = roll > 0.62;
    const o: Building = roll < 0.015 ? prop('rock', px, py, chance(tr, 0.5), tr)
      : { kind: dead ? 'deadtree' : 'tree', x: px - 0.5, y: py - 0.5, w: 1, h: 1, height: dead ? range(tr, 4.5, 7) : tone < 0.72 ? range(tr, 8, 13.5) : range(tr, 6.5, 9), tone };
    if (!overlaps(o, 1.2)) obstacles.push(o);
  }
  for (let k = 0, n = 0; k < 100 && n < 22; k++) {
    const along = chance(tr, 0.5), L = range(tr, 6, 10);
    const o: Building = { kind: 'trunk', x: range(tr, 4, MAP_SIZE - 14), y: range(tr, 4, 200), w: along ? L : 0.9, h: along ? 0.9 : L, height: 0.9, tone: range(tr, 0, 1) };
    if (o.y + o.h > roadY(o.x) - 6 || inClearing(o.x + o.w / 2, o.y + o.h / 2, 2)) continue;
    if (add(o, 0.8, 1.2)) n++;
  }
  for (let k = 0; k < 600; k++) {
    const x = range(tr, 3, MAP_SIZE - 3), y = range(tr, 3, MAP_SIZE - 3);
    if (y > roadY(x) - 5 || offPath(x, y) < 0.3 || inClearing(x, y, -2)) continue;
    const s = range(tr, 1.4, 3.2);
    decor.push({ kind: chance(tr, 0.1) ? 'stump' : 'brush', x: x - s / 2, y: y - s / 2, w: s, h: s });
  }
  landmarks.push({ name: 'Lakeside road', at: { x: MAP_SIZE / 2, y: roadY(MAP_SIZE / 2) } });

  // ---- blocks
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const mid = { x: bx + BLOCK / 2, y: by + BLOCK / 2 };
    const district: District = wet(mid.x, mid.y + 8) ? 'water' : clearings.some((c) => c.kind === 'cabins' && inBlock(c)) ? 'residential' : mid.y > roadY(mid.x) - 10 ? 'outskirts' : 'park';
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  // where jobs may be: along the road and the tracks, the clearings, the marina's gravel and the beach, among the trees
  // just off them; off buildings, and not out at the map's edges (no room round them there for the pieces of a job)
  const pts: Vec2[] = [];
  for (let k = 0; k < road.length - 1; k++) { // its middle and either side of it (a car left in the road takes one)
    const A = road[k]!, B = road[k + 1]!;
    for (const q of [A, { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }]) if (q.x > 6 && q.x < MAP_SIZE - 4) for (const o of [0, -2.2, 2.2]) pts.push({ x: q.x, y: q.y + o });
  }
  for (const t of tracks) for (let k = 1; k < t.length - 1; k++) { pts.push(t[k]!); pts.push({ x: (t[k]!.x + t[k + 1]!.x) / 2, y: (t[k]!.y + t[k + 1]!.y) / 2 }); }
  for (const c of clearings) for (const [fx, fy] of [[0, 0], [0.55, 0], [-0.55, 0], [0, 0.55], [0, -0.55]] as const) pts.push({ x: c.x + c.r * fx, y: c.y + c.r * fy });
  for (const x of [marinaX - 6, marinaX + 7, marinaX + 21, (beach.x0 + beach.x1) / 2 + 8]) pts.push({ x, y: shore(x) - 7 });
  { // and in among the trees just off them, where nothing stands (a can dropped, a car run off the road)
    const pr = createRng(seed ^ 0x1a51);
    for (let k = 0; k < 1400; k++) {
      const x = range(pr, 8, MAP_SIZE - 8), y = range(pr, 8, MAP_SIZE - 8), off = offPath(x, y);
      if (off < 2 || off > 4.5 || wet(x, y + 3) || overlaps({ kind: 'rock', x: x - 1, y: y - 1, w: 2, h: 2, height: 1, tone: 0 }, 0.8)) continue;
      pts.push({ x, y });
    }
  }
  const solid = obstacles.filter((o) => o.kind === 'house' || o.kind === 'shop' || o.kind === 'store' || o.kind === 'building' || o.kind === 'boathouse');
  const spots = pts.filter((q) => q.x > 14 && q.x < MAP_SIZE - 14 && q.y > 12 && !wet(q.x, q.y + 2) && !solid.some((o) => q.x > o.x - 3.2 && q.x < o.x + o.w + 3.2 && q.y > o.y - 3.2 && q.y < o.y + o.h + 3.2));
  const parking: ParkingSpot[] = [];
  for (let k = 2; k < road.length - 2; k += 4) {
    const A = road[k]!, B = road[k + 1]!;
    parking.push({ x: A.x, y: A.y - 1.6, heading: datan2(B.y - A.y, B.x - A.x) });
  }

  const toPath = (b: Building): Vec2 => {
    const sides = [{ x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];
    let best = sides[0]!, d = 1e9;
    for (const n of sides) { const v = offPath(b.x + b.w / 2 + n.x * (b.w / 2 + 2), b.y + b.h / 2 + n.y * (b.h / 2 + 2)); if (v < d) { d = v; best = n; } }
    return best;
  };
  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['shop'], out: toPath });
  return finishMap(seed, 'lakeside', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts: spots, parking, paths, exits });
}
