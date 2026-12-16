// The burnt mile (Ashmoor's second chapter, content v11 on): the district the fire went through, not a street grid.
// You come off the boat at the river landing along the bottom. From there the Mile, the old tram avenue, runs up
// through it to the army line: a wall of concrete blocks, sandbags and containers right across the top, its gates the
// only way through, watchtowers and the army's camp behind. In front of the line the army bulldozed a firebreak, bare
// earth with nothing on it to hide behind, the dozers left standing on it. Either side of the Mile the side streets are
// burnt-out shells, a house still standing here and there, fires still going in the rubble; the traffic that tried to
// get out burned where it stood, nose to tail up the Mile, the tram in the middle of it. Among the streets: the
// gasworks and its gasholder frame, the fire station with its engines, the gutted department store, the crater where
// the petrol station was, the school, Ashmoor General. Every random choice is from the seed, and no trigonometry: the
// server rebuilds it the same.
import { createRng, chance, int, pick, range } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET, WATER_ROW } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const AVENUE = 13; // the Mile: two lanes each side of the tram rails
const MAIN = 9; // a side street
const LANE = 6; // a back street
const LINE = 24; // the army line's middle (y)
const BREAK = 22; // how deep the firebreak in front of it is

type Kind = 'gasworks' | 'fire' | 'store' | 'crater' | 'school' | 'hospital' | 'park';
interface Site { x: number; y: number; r: number; kind: Kind }
interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateBurnt(seed: number): MapData {
  const rng = createRng(seed ^ 0xb042);
  const waterY = STREET + WATER_ROW * PITCH;
  const at = (lo: number, hi: number) => range(rng, lo, hi);
  const front0 = LINE + 3; // the line's south face
  const top = front0 + BREAK; // where the streets stop and the firebreak begins

  const paths: Path[] = [];
  const segs: Seg[] = [];
  const addSeg = (a: Vec2, b: Vec2, half: number) => segs.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, half });
  const addPath = (pts: Vec2[], w: number, kind: NonNullable<Path['kind']>) => {
    paths.push({ pts, w, track: false, kind });
    for (let k = 0; k < pts.length - 1; k++) addSeg(pts[k]!, pts[k + 1]!, w / 2);
  };
  const straight = (ax: number, ay: number, bx: number, by: number, step = 7): Vec2[] => {
    const n = Math.max(2, Math.round(dhypot(bx - ax, by - ay) / step));
    return Array.from({ length: n + 1 }, (_, k) => ({ x: ax + ((bx - ax) * k) / n, y: ay + ((by - ay) * k) / n }));
  };
  const curve = (A: Vec2, B: Vec2, off: number): Vec2[] => {
    const dx = B.x - A.x, dy = B.y - A.y, l = dhypot(dx, dy) || 1;
    const C = { x: (A.x + B.x) / 2 - (dy / l) * off, y: (A.y + B.y) / 2 + (dx / l) * off };
    const n = Math.max(4, Math.round(l / 6));
    return Array.from({ length: n + 1 }, (_, k) => { const t = k / n, u = 1 - t; return { x: u * u * A.x + 2 * t * u * C.x + t * t * B.x, y: u * u * A.y + 2 * t * u * C.y + t * t * B.y }; });
  };
  const yAt = (pts: Vec2[], x: number) => { let best = pts[0]!; for (const q of pts) if (Math.abs(q.x - x) < Math.abs(best.x - x)) best = q; return best.y; };
  const xAt = (pts: Vec2[], y: number) => { let best = pts[0]!; for (const q of pts) if (Math.abs(q.y - y) < Math.abs(best.y - y)) best = q; return best.x; };

  // ---- the gates in the army line: one at the Mile's top, one either side of it
  const mileTop = at(140, 180);
  const gates = [at(40, 80), mileTop, at(244, 284)];
  const exits = gates.map((x) => ({ x, y: LINE + 2.2 })); // in the gap, against the line: the gate stands there

  // ---- the Mile from the river landing up to the middle gate; the quay road; the side streets across; two streets up
  const ey = waterY - 9;
  const mile = curve({ x: at(100, 220), y: ey }, { x: mileTop, y: front0 + 1 }, at(-26, 26));
  addPath(mile, AVENUE, 'avenue');
  addPath(straight(0, ey, MAP_SIZE, ey, 8), MAIN, 'street');
  const crossY = [at(92, 108), at(158, 172), at(216, 232)];
  for (const y of crossY) addPath(curve({ x: 0, y: y + at(-5, 5) }, { x: MAP_SIZE, y: y + at(-5, 5) }, at(-8, 8)), MAIN, 'street');
  const upX = [at(22, 40), at(MAP_SIZE - 40, MAP_SIZE - 22)];
  for (const [k, x] of upX.entries()) addPath(curve({ x, y: ey }, { x: gates[k === 0 ? 0 : 2]!, y: front0 + 1 }, at(-10, 10)), MAIN, 'street');
  // back streets between them, the narrow ones the fire went down fastest
  for (const y of [at(126, 138), at(192, 204), at(250, 260)]) {
    const mx = xAt(mile, y);
    if (chance(rng, 0.8)) addPath(straight(xAt(paths[5]!.pts, y), y, mx, y + at(-3, 3)), LANE, 'lane');
    if (chance(rng, 0.8)) addPath(straight(mx, y, xAt(paths[6]!.pts, y), y + at(-3, 3)), LANE, 'lane');
  }
  // the firebreak's own track along the line, from gate to gate
  addPath(straight(4, front0 + 5, MAP_SIZE - 4, front0 + 5, 9), LANE, 'dirt');

  const SQ = 16, SN = Math.ceil(MAP_SIZE / SQ);
  const buckets: Seg[][] = Array.from({ length: SN * SN }, () => []);
  let indexed = 0;
  const offRoad = (px: number, py: number): number => {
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
  const overlaps = (o: Building, pad: number) => obstacles.some((q) => o.x < q.x + q.w + pad && q.x < o.x + o.w + pad && o.y < q.y + q.h + pad && q.y < o.y + o.h + pad);
  const fits = (o: Building, pad = 1.6, road = 0.8) => {
    if (o.x < 3 || o.y < top || o.x + o.w > MAP_SIZE - 3 || o.y + o.h > ey - MAIN / 2 - 1) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2], [o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h], [o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };

  // ---- the army line: concrete blocks and sandbags, a container now and then, right across; behind each gate's gap
  // a second wall of sandbags so the way through is only through the gate. Behind it, the camp.
  {
    let x = 0;
    const gapAt = (x0: number, x1: number) => gates.some((g) => x1 > g - 5 && x0 < g + 5);
    while (x < MAP_SIZE) {
      if (gapAt(x, x + 1.8)) { x += 1; continue; }
      if (chance(rng, 0.12) && !gapAt(x, x + 6.4)) { obstacles.push({ kind: 'container', x, y: LINE - 1.3, w: 6.2, h: 2.6, height: 2.7, tone: at(0, 1) }); x += 6.4; continue; }
      obstacles.push({ kind: 'barricade', x, y: LINE - 0.5, w: 1.8, h: 1.1, height: 1.2, tone: 0.7 });
      x += 1.8;
    }
    for (const g of gates) obstacles.push({ kind: 'sandbag', x: g - 6, y: LINE - 3.6, w: 12, h: 1, height: 1.2, tone: 0.5 });
    decor.push({ kind: 'scraped', x: 0, y: front0, w: MAP_SIZE, h: BREAK - 1 });
    for (let k = 0; k < 4; k++) { // the dozers that cut it, left where they stopped
      const o: Building = { kind: 'dozer', x: at(10, MAP_SIZE - 20), y: front0 + at(8, BREAK - 7), w: 6, h: 3.6, height: 3, tone: at(0, 1) };
      if (!overlaps(o, 6) && exits.every((e) => dhypot(e.x - o.x - 3, e.y - o.y - 1.8) > 12) && offRoad(o.x + 3, o.y + 1.8) > -2) obstacles.push(o);
    }
    // behind the line: watchtowers, tents, trucks, floodlights (out of reach, there to be seen)
    for (let x2 = at(10, 30); x2 < MAP_SIZE - 6; x2 += at(44, 60)) if (gates.every((g) => Math.abs(g - x2) > 12)) obstacles.push({ kind: 'lookout', x: x2 - 1.6, y: 5, w: 3.2, h: 3.2, height: 8, tone: 0.2 });
    for (let x2 = at(20, 40); x2 < MAP_SIZE - 10; x2 += at(30, 42)) if (gates.every((g) => Math.abs(g - x2) > 9)) obstacles.push(chance(rng, 0.6) ? prop('tent', x2, 12, false, rng) : prop('truck', x2, 11, true, rng));
    for (const g of gates) obstacles.push(prop('lamp', g + 8, LINE - 3, false, rng));
    landmarks.push({ name: 'Army line', at: { x: mileTop, y: LINE } }, { name: 'Firebreak', at: { x: MAP_SIZE / 2 + 60, y: front0 + 10 } });
  }

  // ---- the river along the bottom, the landing stage where the boat came in
  obstacles.push({ kind: 'water', x: 0, y: waterY, w: MAP_SIZE, h: MAP_SIZE - waterY, height: 0, tone: 0 });
  const landX = xAt(mile, ey);
  decor.push({ kind: 'pier', x: landX - 3, y: waterY - 1, w: 6, h: 10 });
  landmarks.push({ name: 'River landing', at: { x: landX, y: waterY } });

  // ---- the gun shops: still trading out of the cellars, on the side streets either side of the Mile
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 120; tries++) {
    const p = paths[1 + int(rng, 1, 3)]!, x = at(16, MAP_SIZE - 26), side = chance(rng, 0.5) ? 1 : -1, y = yAt(p.pts, x + 4.5);
    const b: Building = { kind: 'store', x, y: side > 0 ? y + MAIN / 2 + 1.8 : y - MAIN / 2 - 1.8 - 7.5, w: 9, h: 7.5, height: 4.5, tone: 0.5 };
    if (storefronts.some((f) => dhypot(f.x - x, f.y - b.y) < 60) || !add(b, 1.5, 0.6)) continue;
    storefronts.push({ x: b.x, y: b.y, w: b.w, h: b.h, door: { x: b.x + b.w / 2, y: side > 0 ? b.y - 1.3 : b.y + b.h + 1.3 }, facing: { x: 0, y: side > 0 ? -1 : 1 } });
  }

  // ---- the places
  const sites: Site[] = [];
  const want: Array<{ kind: Kind; r: number }> = [
    { kind: 'gasworks', r: 16 }, { kind: 'fire', r: 11 }, { kind: 'store', r: 13 }, { kind: 'crater', r: 11 },
    { kind: 'hospital', r: 13 }, { kind: 'school', r: 12 }, { kind: 'park', r: 14 },
  ];
  for (const w of want) {
    for (let tries = 0; tries < 140; tries++) {
      const x = at(w.r + 4, MAP_SIZE - w.r - 4), y = at(top + w.r + 3, ey - w.r - 8);
      if (sites.some((q) => dhypot(q.x - x, q.y - y) < q.r + w.r + 6)) continue;
      if (offRoad(x, y) < Math.min(7, w.r)) continue;
      if ([[-1, -1], [1, -1], [-1, 1], [1, 1]].some(([sx, sy]) => offRoad(x + sx! * w.r * 0.8, y + sy! * w.r * 0.8) < 0.6)) continue;
      if (storefronts.some((f) => dhypot(f.x + f.w / 2 - x, f.y + f.h / 2 - y) < w.r + 6)) continue;
      sites.push({ x, y, r: w.r, kind: w.kind });
      break;
    }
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
      case 'gasworks': { // the gasholder's iron frame, the bell gone down inside it; the retort house a shell; pipes
        decor.push({ kind: 'lot', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'gasholder', x: c.x - 8, y: c.y - c.r + 1, w: 16, h: 16, height: 14, tone: at(0, 1) }, 1, 0.4);
        add({ kind: 'ruin', x: c.x + c.r - 10, y: c.y + c.r - 9, w: 9, h: 7, height: 6, tone: at(0, 1) }, 1, 0.4);
        around(int(rng, 2, 3), ['barrel', 'tank'], 0.8, 1);
        landmarks.push({ name: 'Gasworks', at: c });
        break;
      }
      case 'fire': { // the fire station: its bays open, two engines that went out and came back burnt
        decor.push({ kind: 'lot', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'warehouse', x: c.x - 8, y: c.y - c.r + 1, w: 16, h: 8, height: 7, tone: 0.9 }, 1, 0.4);
        for (const ox of [-6, 1]) add({ kind: 'engine', x: c.x + ox, y: c.y + 0.5, w: 3, h: 8, height: 3.2, tone: at(0, 1) }, 0.8, 0.4);
        landmarks.push({ name: 'Fire station', at: c });
        break;
      }
      case 'store': { // the department store, gutted: four floors of black windows round nothing
        decor.push({ kind: 'rubble', x: c.x - c.r, y: c.y + 2, w: c.r * 2, h: c.r - 3 });
        add({ kind: 'ruin', x: c.x - 11, y: c.y - c.r + 1, w: 22, h: 13, height: 13, tone: at(0, 1) }, 1, 0.4);
        landmarks.push({ name: 'Department store', at: c });
        break;
      }
      case 'crater': { // where the petrol station was: a crater, the canopy down across it, wrecks thrown about
        decor.push({ kind: 'crater', x: c.x - c.r + 1, y: c.y - c.r + 1, w: c.r * 2 - 2, h: c.r * 2 - 2 });
        decor.push({ kind: 'scorch', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        around(int(rng, 2, 4), ['wreck', 'wreck', 'pump'], 0.7, 1);
        landmarks.push({ name: 'Petrol station', at: c });
        break;
      }
      case 'hospital': { // Ashmoor General: it did not burn, it was given up; the ambulances left at the door
        decor.push({ kind: 'lot', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'hospital', x: c.x - 9, y: c.y - c.r + 1, w: 18, h: 11, height: 10, tone: at(0, 1) }, 1, 0.4);
        around(int(rng, 1, 2), ['ambulance', 'wreck']);
        landmarks.push({ name: 'Ashmoor General', at: c });
        break;
      }
      case 'school': { // the school, its roof gone, its yard full of what people dropped
        decor.push({ kind: 'lot', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'ruin', x: c.x - 9, y: c.y - c.r + 1, w: 18, h: 9, height: 7, tone: at(0, 1) }, 1, 0.4);
        decor.push({ kind: 'luggage', x: c.x - 6, y: c.y + 3, w: 12, h: 6 });
        landmarks.push({ name: 'School', at: c });
        break;
      }
      case 'park': { // the park: grass gone to ash, the trees burnt to sticks
        decor.push({ kind: 'ash', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        around(int(rng, 7, 11), ['deadtree', 'deadtree', 'deadtree', 'bench'], 0.2, 1);
        landmarks.push({ name: 'Dead orchard', at: c });
        break;
      }
    }
  }
  const inSite = (x: number, y: number, pad: number) => sites.some((c) => Math.abs(x - c.x) < c.r + pad && Math.abs(y - c.y) < c.r + pad);

  // ---- the streets' buildings: shells mostly, roofless and black, a house still standing now and then, a shop with
  // its way in open; gaps where one came down altogether (its rubble in the plot)
  const hr = createRng(seed ^ 0xb0e5);
  for (const p of paths) {
    if (p.kind === 'dirt') continue;
    const across = Math.abs(p.pts[p.pts.length - 1]!.x - p.pts[0]!.x) > Math.abs(p.pts[p.pts.length - 1]!.y - p.pts[0]!.y);
    const lo = across ? Math.min(p.pts[0]!.x, p.pts[p.pts.length - 1]!.x) : Math.min(p.pts[0]!.y, p.pts[p.pts.length - 1]!.y);
    const hi = across ? Math.max(p.pts[0]!.x, p.pts[p.pts.length - 1]!.x) : Math.max(p.pts[0]!.y, p.pts[p.pts.length - 1]!.y);
    for (const sideSign of [-1, 1]) {
      let u = lo + range(hr, 2, 8);
      while (u < hi - 4) {
        const front = range(hr, 7, 11), depth = range(hr, 7, 10), r = range(hr, 0, 1);
        const set = p.w / 2 + 1.6;
        const q = across ? { x: u + front / 2, y: yAt(p.pts, u + front / 2) } : { x: xAt(p.pts, u + front / 2), y: u + front / 2 };
        const b: Building = across
          ? { kind: 'ruin', x: u, y: sideSign < 0 ? q.y - set - depth : q.y + set, w: front, h: depth, height: 0, tone: range(hr, 0, 1) }
          : { kind: 'ruin', x: sideSign < 0 ? q.x - set - depth : q.x + set, y: u, w: depth, h: front, height: 0, tone: range(hr, 0, 1) };
        if (r < 0.16) { // came down: only its rubble
          if (fits(b, 0.4, 0.9) && !inSite(b.x + b.w / 2, b.y + b.h / 2, 2)) decor.push({ kind: 'rubble', x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 });
          u += front + range(hr, 1, 3);
          continue;
        }
        if (r < 0.36) { b.kind = 'house'; b.w = across ? Math.min(front, 8) : depth; b.h = across ? depth : Math.min(front, 8); b.height = range(hr, 3.8, 5); }
        else if (r < 0.42) { b.kind = 'shop'; b.height = range(hr, 4, 5); }
        else b.height = range(hr, 3, 9);
        if (inSite(b.x + b.w / 2, b.y + b.h / 2, 2) || !add(b, 0.6, 0.9)) { u += 2; continue; }
        u += front + (chance(hr, 0.3) ? range(hr, 4, 12) : range(hr, 0.8, 2.2));
      }
    }
  }

  // ---- the traffic that never got out: nose to tail up the Mile toward the line, burnt where it stood; the tram
  // among it; a bus slewed across a side street; fires still going in the shells; ash, scorch, what people dropped
  const fr = createRng(seed ^ 0xf12e);
  {
    let tram = false;
    for (let k = mile.length - 3; k > 2; k--) {
      const q = mile[k]!, lane = (k % 2 ? 1 : -1) * range(fr, 2.4, 4);
      if (!tram && k < mile.length * 0.6) { // the tram, on its rails in the middle
        const o: Building = { kind: 'tram', x: q.x - 1.3, y: q.y - 6, w: 2.6, h: 12, height: 3.4, tone: range(fr, 0, 1) };
        if (!overlaps(o, 0.6)) { obstacles.push(o); tram = true; landmarks.push({ name: 'Burnt tram', at: q }); continue; }
      }
      if (chance(fr, 0.55)) {
        const o: Building = chance(fr, 0.1) ? { kind: 'bus', x: q.x + lane - 1.5, y: q.y - 5, w: 3, h: 10, height: 3, tone: range(fr, 0, 1) } : prop('wreck', q.x + lane - 1, q.y - 2, false, fr);
        if (!overlaps(o, 0.8) && o.y > top + 2 && o.y + o.h < ey - 6) obstacles.push(o);
      }
    }
  }
  for (let k = 0; k < 300 && obstacles.filter((o) => o.kind === 'wreck').length < 40; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 1, p.pts.length - 2)]!;
    if (p.kind === 'avenue' || p.kind === 'dirt') continue;
    const o = prop('wreck', q.x + range(fr, -2, 2), q.y + (p.w / 2 - 1.6) * (chance(fr, 0.5) ? 1 : -1) - 1.2, Math.abs(p.pts[p.pts.length - 1]!.x - p.pts[0]!.x) > 60, fr);
    if (o.y < top + 2 || o.y + o.h > ey - MAIN / 2 - 0.5 || overlaps(o, 1.2)) continue;
    if (storefronts.some((f) => dhypot(f.door.x - o.x - o.w / 2, f.door.y - o.y - o.h / 2) < 5)) continue;
    obstacles.push(o);
  }
  let fires = 0;
  for (let k = 0; k < 400 && fires < 16; k++) { // fires still burning in the shells' doorways and the rubble
    const x = range(fr, 8, MAP_SIZE - 8), y = range(fr, top + 6, ey - 10);
    if (offRoad(x, y) < 1.5 || inSite(x, y, 1)) continue;
    const o: Building = { kind: 'barrel', x: x - 0.45, y: y - 0.45, w: 0.9, h: 0.9, height: 1.3, tone: 0.8 };
    if (overlaps(o, 1)) continue;
    obstacles.push(o); fires++;
  }
  for (let k = 0; k < 60; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 0, p.pts.length - 1)]!;
    const s = range(fr, 2.5, 6);
    decor.push({ kind: chance(fr, 0.4) ? 'scorch' : chance(fr, 0.5) ? 'luggage' : 'litter', x: q.x + range(fr, -p.w / 2, p.w / 2) - s / 2, y: q.y + range(fr, -3, 3) - s / 2, w: s, h: s });
  }
  for (let k = 0; k < 50; k++) {
    const w = range(fr, 8, 20), h = range(fr, 8, 18);
    decor.push({ kind: 'ash', x: range(fr, 0, MAP_SIZE - w), y: range(fr, top, ey - h), w, h });
  }
  // dead trees along the Mile
  for (let k = 1; k < mile.length - 1; k += 2) for (const sd of [-1, 1]) {
    const a = mile[k - 1]!, b = mile[k + 1]!, l = dhypot(b.x - a.x, b.y - a.y) || 1, q = mile[k]!;
    const x = q.x - ((b.y - a.y) / l) * sd * (AVENUE / 2 + 1), y = q.y + ((b.x - a.x) / l) * sd * (AVENUE / 2 + 1);
    const o = prop('deadtree', x, y, false, fr);
    if (!overlaps(o, 0.8) && y > top) obstacles.push(o);
  }
  landmarks.push({ name: 'The Mile', at: mile[Math.floor(mile.length * 0.45)]! });

  // ---- blocks
  const districtOf: Record<Kind, District> = { gasworks: 'industrial', fire: 'industrial', store: 'downtown', crater: 'outskirts', hospital: 'residential', school: 'residential', park: 'park' };
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const c = sites.find(inBlock);
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district: j === WATER_ROW ? 'water' : c ? districtOf[c.kind] : 'residential' };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  const pts: Vec2[] = [];
  for (const p of paths) if (p.w > LANE) for (let k = 0; k < p.pts.length; k += 2) if (p.pts[k]!.y > top) pts.push(p.pts[k]!);
  for (const p of paths) if (p.w <= LANE && p.kind !== 'dirt') for (let k = 0; k < p.pts.length; k += 5) pts.push(p.pts[k]!);
  for (const c of sites) pts.push({ x: c.x, y: c.y + c.r * 0.6 });
  for (let x = 10; x < MAP_SIZE - 10; x += 30) pts.push({ x, y: front0 + 12 }); // out on the firebreak
  pts.push({ x: landX, y: waterY + 4 });
  const parking: ParkingSpot[] = [];
  for (const y of crossY) for (let x = 24; x < MAP_SIZE - 10; x += 60) parking.push({ x, y: y + 2.4, heading: 0 });

  // the shops still standing: walk in through the door on the street
  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['shop'], out: () => ({ x: 0, y: 1 }) });
  return finishMap(seed, 'burnt', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts, parking, paths, exits });
}
