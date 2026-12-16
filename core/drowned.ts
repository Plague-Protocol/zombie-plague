// The drowned quarter (Ashmoor's first chapter, content v10 on): the old riverside quarter the river came up into,
// not a street grid. The river runs along the bottom behind its quay wall, the Embankment road beside it, jetties out
// into the current where the boats tie up. A canal comes down through the middle of the quarter to the river, its
// towpaths either side, crossed only by its stone bridges, a lock where it meets the river. Off the High Street and
// the Embankment run cobbled lanes between brick terraces, two storeys, joined in rows, a ginnel through now and
// then. Among them: St Brennan's church and its graves, the market hall, the pumping station with its chimney, the
// flour mill on the quay, the boatyard, the park gone under water round its bandstand, the flood relief centre, the
// pub. The low half of it is still under the flood: black water lying across the streets, rowing boats left in them,
// cars up to their doors. Every random choice is from the seed, and no trigonometry: the server rebuilds it the same.
import { createRng, chance, int, pick, range } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET, WATER_ROW } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const MAIN = 9; // the High Street, the Embankment: tarmac and pavements
const SIDE = 7.5; // Church Street, the streets down to the river
const LANE = 5.5; // a cobbled back lane
const CANAL = 8; // the canal's water
const TOW = 2.8; // a towpath beside it

type Kind = 'church' | 'hall' | 'pumping' | 'mill' | 'boatyard' | 'park' | 'relief' | 'pub';
interface Site { x: number; y: number; r: number; kind: Kind }
interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateDrowned(seed: number): MapData {
  const rng = createRng(seed ^ 0xd20e);
  const waterY = STREET + WATER_ROW * PITCH;
  const at = (lo: number, hi: number) => range(rng, lo, hi);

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
  /** A path's y where it crosses x (it runs across), or x where it crosses y (it runs down). */
  const yAt = (pts: Vec2[], x: number) => { let best = pts[0]!; for (const q of pts) if (Math.abs(q.x - x) < Math.abs(best.x - x)) best = q; return best.y; };
  const xAt = (pts: Vec2[], y: number) => { let best = pts[0]!; for (const q of pts) if (Math.abs(q.y - y) < Math.abs(best.y - y)) best = q; return best.x; };

  // ---- the canal down the middle, the streets across it, the streets down to the river either side
  const cx = at(140, 180); // the canal's middle
  const cw0 = cx - CANAL / 2 - TOW, cw1 = cx + CANAL / 2 + TOW; // its towpaths' outer edges
  const ey = waterY - 9; // the Embankment
  const ny = at(38, 50); // Church Street
  const hy = at(122, 146); // the High Street
  const ly = at(198, 214); // the lower lane, across the footbridge
  const church = curve({ x: 0, y: ny + at(-4, 4) }, { x: MAP_SIZE, y: ny + at(-4, 4) }, at(-6, 6));
  const high = curve({ x: 0, y: hy + at(-6, 6) }, { x: MAP_SIZE, y: hy + at(-6, 6) }, at(-8, 8));
  addPath(church, SIDE, 'street');
  addPath(high, MAIN, 'street');
  addPath(straight(0, ey, MAP_SIZE, ey, 8), MAIN, 'street');
  // the canal and its towpaths are kept clear like a road: nothing is built on them
  addSeg({ x: cx, y: 0 }, { x: cx, y: waterY }, CANAL / 2 + TOW);
  const down: Vec2[][] = [];
  for (const [x0, x1] of [[at(40, 56), at(96, 112)], [cw1 + at(36, 50), Math.min(MAP_SIZE - 26, cw1 + at(96, 112))]] as const) {
    for (const x of [x0, x1]) {
      const pts = curve({ x: x + at(-4, 4), y: yAt(church, x) }, { x: x + at(-6, 6), y: ey }, at(-6, 6));
      addPath(pts, SIDE, 'lane');
      down.push(pts);
    }
  }
  // the back lanes: across each side from the edge to the towpath, the upper ones at their own heights, the lower one
  // straight through over the footbridge
  const upperW = at(80, 98), upperE = at(80, 98);
  addPath(straight(0, upperW, cw0, upperW + at(-3, 3)), LANE, 'lane');
  addPath(straight(cw1, upperE, MAP_SIZE, upperE + at(-3, 3)), LANE, 'lane');
  addPath(straight(0, ly, MAP_SIZE, ly), LANE, 'lane');
  const bridgesY = [yAt(church, cx), yAt(high, cx), ly, ey];
  const bridgeW = [SIDE + 2, MAIN + 2, LANE + 1.5, MAIN + 2];

  // segments by square, each in every square within 10 of it: a query in a square sees everything that near
  const SQ = 16, SN = Math.ceil(MAP_SIZE / SQ);
  const buckets: Seg[][] = Array.from({ length: SN * SN }, () => []);
  let indexed = 0;
  /** How far past the nearest street's (or the canal's) edge p is (negative: on it); 10 if nothing is near. */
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
    if (o.x < 3 || o.y < 3 || o.x + o.w > MAP_SIZE - 3 || o.y + o.h > ey - MAIN / 2 - 1) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2], [o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h], [o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };

  // ---- the river: its water either side of the jetties, the jetties out into it
  const jetties: number[] = [];
  for (const [lo, hi] of [[14, 70], [cx + 30, cx + 70], [MAP_SIZE - 70, MAP_SIZE - 16]] as const) jetties.push(at(lo, Math.max(lo + 1, hi)));
  jetties.sort((a, b) => a - b);
  {
    let x0 = 0;
    for (const jx of [...jetties, MAP_SIZE + 10]) {
      const x1 = Math.min(MAP_SIZE, jx - 2.5);
      if (x1 > x0) obstacles.push({ kind: 'water', x: x0, y: waterY, w: x1 - x0, h: MAP_SIZE - waterY, height: 0, tone: 0 });
      if (jx < MAP_SIZE) decor.push({ kind: 'pier', x: jx - 2.5, y: waterY - 1, w: 5, h: MAP_SIZE - waterY - 1 });
      x0 = jx + 2.5;
    }
  }
  landmarks.push({ name: 'Ferry jetty', at: { x: jetties[1]!, y: waterY + 12 } });

  // ---- the canal: its water between the bridges, the towpaths, the bridges, the lock above the river
  {
    const spans = bridgesY.map((y, k) => [y - bridgeW[k]! / 2, y + bridgeW[k]! / 2] as const).sort((a, b) => a[0] - b[0]);
    let y0 = 0;
    for (const [b0, b1] of [...spans, [waterY, waterY] as const]) {
      if (b0 > y0 + 0.5) obstacles.push({ kind: 'water', x: cx - CANAL / 2, y: y0, w: CANAL, h: b0 - y0, height: 0, tone: 1 });
      if (b1 > b0) decor.push({ kind: 'bridge', x: cx - CANAL / 2 - 1.2, y: b0, w: CANAL + 2.4, h: b1 - b0 });
      y0 = b1;
    }
    for (const x of [cw0, cx + CANAL / 2]) decor.push({ kind: 'towpath', x, y: 0, w: TOW, h: ey - MAIN / 2 });
    decor.push({ kind: 'lock', x: cx - CANAL / 2, y: ey - MAIN / 2 - 16, w: CANAL, h: 8 });
    landmarks.push({ name: 'The canal', at: { x: cx, y: (hy + ly) / 2 } }, { name: 'Canal lock', at: { x: cx, y: ey - MAIN / 2 - 12 } });
  }

  // ---- the gun shops: on the High Street, spread along it, either side, their doors on the pavement
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 120; tries++) {
    const x = at(16, MAP_SIZE - 26), side = chance(rng, 0.5) ? 1 : -1, y = yAt(high, x + 4.5);
    const b: Building = { kind: 'store', x, y: side > 0 ? y + MAIN / 2 + 1.8 : y - MAIN / 2 - 1.8 - 7.5, w: 9, h: 7.5, height: 6.5, tone: 0.5 };
    if (storefronts.some((f) => Math.abs(f.x - x) < 50) || !add(b, 1.5, 0.6)) continue;
    storefronts.push({ x: b.x, y: b.y, w: b.w, h: b.h, door: { x: b.x + b.w / 2, y: side > 0 ? b.y - 1.3 : b.y + b.h + 1.3 }, facing: { x: 0, y: side > 0 ? -1 : 1 } });
  }

  // ---- the places, in the room between the streets
  const sites: Site[] = [];
  const want: Array<{ kind: Kind; r: number; lo: number; hi: number }> = [
    { kind: 'church', r: 15, lo: 10, hi: hy }, { kind: 'mill', r: 13, lo: ly, hi: ey - 10 }, { kind: 'boatyard', r: 13, lo: ly, hi: ey - 10 },
    { kind: 'park', r: 18, lo: hy, hi: ey - 10 }, { kind: 'pumping', r: 12, lo: 10, hi: ey - 10 }, { kind: 'relief', r: 14, lo: 10, hi: ey - 10 },
    { kind: 'hall', r: 11, lo: 10, hi: ey - 10 }, { kind: 'pub', r: 8, lo: 10, hi: ey - 10 },
  ];
  for (const w of want) {
    for (let tries = 0; tries < 120; tries++) {
      const x = at(w.r + 4, MAP_SIZE - w.r - 4), y = at(Math.max(w.r + 4, w.lo), Math.max(w.r + 5, w.hi - w.r));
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
      case 'church': { // St Brennan's: the nave, the tower and spire at its west end, the graves round it, yews
        decor.push({ kind: 'grass', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'church', x: c.x - 9, y: c.y - 4.5, w: 18, h: 9, height: 8, tone: at(0, 1) }, 1, 0.4);
        decor.push({ kind: 'graves', x: c.x - c.r + 1, y: c.y + 6, w: c.r * 2 - 2, h: c.r - 7 });
        for (const [ox, oy] of [[-c.r + 2, -c.r + 2], [c.r - 3, -c.r + 2]] as const) add(prop('tree', c.x + ox, c.y + oy, false, rng), 0.6, 0.3);
        landmarks.push({ name: "St Brennan's", at: c });
        break;
      }
      case 'hall': { // the market hall: a brick hall you can walk into, stalls and crates left outside
        decor.push({ kind: 'plaza', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'shop', x: c.x - 7, y: c.y - c.r + 2, w: 14, h: 10, height: 6.5, tone: at(0, 1) }, 1, 0.4);
        around(int(rng, 2, 3), ['barrel', 'bench', 'dumpster'], 0.5, 0.95);
        landmarks.push({ name: 'Market hall', at: c });
        break;
      }
      case 'pumping': { // the pumping station: an engine house, its tall chimney, the pumps that could not keep up
        decor.push({ kind: 'lot', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'warehouse', x: c.x - 7, y: c.y - c.r + 1, w: 13, h: 9, height: 8, tone: at(0, 1) }, 1, 0.4);
        add({ kind: 'chimney', x: c.x + 7, y: c.y - c.r + 2, w: 2.6, h: 2.6, height: 18, tone: at(0, 1) }, 0.6, 0.4);
        around(int(rng, 1, 3), ['barrel', 'tank'], 0.55, 0.95);
        landmarks.push({ name: 'Pumping station', at: c });
        break;
      }
      case 'mill': { // the flour mill: tall, brick, on the quay, its loading doors over the water
        decor.push({ kind: 'lot', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'warehouse', x: c.x - 8, y: c.y - c.r + 1, w: 16, h: 10, height: 12, tone: at(0, 1) }, 1, 0.4);
        around(int(rng, 2, 3), ['container', 'barrel', 'truck'], 0.5, 0.95);
        landmarks.push({ name: 'Flour mill', at: c });
        break;
      }
      case 'boatyard': { // the boatyard: a boat shed, boats up on trestles, more turned over in the yard
        decor.push({ kind: 'lot', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'warehouse', x: c.x - 6, y: c.y - c.r + 1, w: 12, h: 8, height: 5, tone: at(0, 1) }, 1, 0.4);
        for (let k = 0; k < 4; k++) add({ kind: 'rowboat', x: c.x - c.r + 2 + k * 6, y: c.y + at(1, 4), w: 2, h: 5, height: 1.2, tone: at(0, 1) }, 0.8, 0.4);
        landmarks.push({ name: 'Boatyard', at: c });
        break;
      }
      case 'park': { // the park: under the flood, the bandstand standing out of it, the trees dying
        decor.push({ kind: 'flood', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'bandstand', x: c.x - 3.5, y: c.y - 3.5, w: 7, h: 7, height: 4.5, tone: at(0, 1) }, 1, 0.4);
        around(int(rng, 5, 8), ['deadtree', 'deadtree', 'tree', 'bench'], 0.55, 1);
        landmarks.push({ name: 'Mill Park', at: c });
        break;
      }
      case 'relief': { // the flood relief centre: the school, the army's tents in its yard, sandbags, an ambulance
        decor.push({ kind: 'lot', x: c.x - c.r, y: c.y - c.r, w: c.r * 2, h: c.r * 2 });
        add({ kind: 'building', x: c.x - 7, y: c.y - c.r + 1, w: 14, h: 8, height: 7, tone: at(0, 1) }, 1, 0.4);
        for (let k = 0; k < 2; k++) add(prop('tent', c.x - c.r + 3 + k * 9, c.y + 5, false, rng), 1, 0.4);
        add(prop('sandbag', c.x + c.r - 6, c.y + 2, false, rng), 0.8, 0.4);
        if (!add(prop('ambulance', c.x + c.r - 6, c.y + c.r - 5, false, rng), 1, 0.4)) around(1, ['truck']);
        landmarks.push({ name: 'Relief centre', at: c });
        break;
      }
      case 'pub': { // the Ferryman: a corner pub, its benches outside
        add({ kind: 'shop', x: c.x - 5, y: c.y - c.r + 1, w: 10, h: 8, height: 6, tone: at(0, 1) }, 1, 0.4);
        around(int(rng, 1, 2), ['bench', 'barrel'], 0.6, 1);
        landmarks.push({ name: 'The Ferryman', at: c });
        break;
      }
    }
  }
  const inSite = (x: number, y: number, pad: number) => sites.some((c) => Math.abs(x - c.x) < c.r + pad && Math.abs(y - c.y) < c.r + pad);

  // ---- the terraces: two-storey brick houses joined in rows along every street and lane, a ginnel through now and
  // then; the north side faces south onto the street, the south side north (its back to whatever is below)
  for (const p of paths) {
    const across = Math.abs(p.pts[p.pts.length - 1]!.x - p.pts[0]!.x) > Math.abs(p.pts[p.pts.length - 1]!.y - p.pts[0]!.y);
    const len = across ? MAP_SIZE : ey;
    const oneSide = p.kind === 'lane' && across ? (chance(rng, 0.5) ? -1 : 1) : 0; // a back lane: the backs of the yards on one side of it
    for (const sideSign of [-1, 1]) {
      if (oneSide && sideSign !== oneSide) continue;
      let u = at(2, 6), run = 0;
      while (u < len - 4) {
        const front = chance(rng, 0.75) ? at(10.6, 13) : at(5.4, 6.6), depth = at(7, 8.6); // mostly a pair under one roof (drawn as two houses), now and then one alone
        const set = p.w / 2 + 1.7; // the pavement before the doors
        let b: Building;
        if (across) {
          const y = yAt(p.pts, u + front / 2);
          b = { kind: 'house', x: u, y: sideSign < 0 ? y - set - depth : y + set, w: front, h: depth, height: at(6.2, 7.4), tone: at(0, 1), ...(sideSign > 0 ? { north: true } : {}) };
        } else {
          const x = xAt(p.pts, u + front / 2);
          b = { kind: 'house', x: sideSign < 0 ? x - set - depth : x + set, y: u, w: depth, h: front, height: at(6.2, 7.4), tone: at(0, 1), ...(sideSign > 0 ? { north: true } : {}) }; // end-on to the street: faces east, or (north) west
        }
        const mid = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
        if (inSite(mid.x, mid.y, 2) || !add(b, 0.25, 0.9)) { u += 1.5; run = 0; continue; }
        run++;
        u += front + 0.3;
        if (run >= int(rng, 2, 4)) { u += chance(rng, 0.55) ? at(14, 26) : at(3.2, 4.2); run = 0; } // a ginnel through to the backs, or a gap where a yard or a cleared plot is
      }
    }
  }

  // ---- the flood: the low half under black water, lying across the streets and the yards; rowing boats left in it,
  // cars drowned to their doors, sandbags at the doors that kept nothing out
  const fr = createRng(seed ^ 0xf10d);
  const fy = hy + MAIN; // below the High Street it is all under
  for (let k = 0; k < 34; k++) {
    const w = range(fr, 12, 30), h = range(fr, 10, 22), x = range(fr, -6, MAP_SIZE - w + 6), y = range(fr, fy, ey - MAIN / 2 - h * 0.6);
    decor.push({ kind: 'flood', x, y, w, h });
  }
  for (let k = 0; k < 8; k++) { // and a few higher up, where the drains backed up
    const w = range(fr, 8, 16), h = range(fr, 8, 14);
    decor.push({ kind: 'flood', x: range(fr, 0, MAP_SIZE - w), y: range(fr, ny, fy - h), w, h });
  }
  let boats = 0, cars = 0;
  for (let k = 0; k < 400 && (boats < 10 || cars < 14); k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 1, p.pts.length - 2)]!;
    const o = boats < 10 && q.y > fy
      ? { kind: 'rowboat' as const, x: q.x + range(fr, -4, 2), y: q.y + range(fr, -4, 1), w: 2, h: 5, height: 1.2, tone: range(fr, 0, 1) }
      : prop(chance(fr, 0.6) ? 'car' : 'wreck', q.x + range(fr, -2, 2), q.y + (p.w / 2 - 1.6) * (chance(fr, 0.5) ? 1 : -1) - 1.2, Math.abs(p.pts[p.pts.length - 1]!.x - p.pts[0]!.x) > 60, fr);
    if (o.kind === 'rowboat' && chance(fr, 0.5)) { o.w = 5; o.h = 2; }
    if (o.kind !== 'rowboat' && cars >= 14) continue;
    if (Math.abs(o.x + o.w / 2 - cx) < CANAL / 2 + TOW + 3 || o.y + o.h > ey - MAIN / 2 - 0.5 || overlaps(o, 1.2)) continue;
    if (storefronts.some((f) => dhypot(f.door.x - o.x - o.w / 2, f.door.y - o.y - o.h / 2) < 5)) continue;
    obstacles.push(o);
    if (o.kind === 'rowboat') boats++; else cars++;
  }
  // lamps along the High Street and the Embankment, trees along the river
  for (let x = at(6, 14); x < MAP_SIZE - 4; x += at(20, 26)) {
    if (Math.abs(x - cx) < CANAL) continue;
    add(prop('lamp', x, yAt(high, x) - MAIN / 2 - 0.6, false, rng), 0.4, -1);
    add(prop('lamp', x + 9, ey - MAIN / 2 - 0.9, false, rng), 0.4, -1);
    if (chance(rng, 0.6)) add(prop('tree', x + 3, ey - MAIN / 2 - 3.4, false, rng), 0.6, 0.2);
  }
  // in the backs and odd corners: bins, a shed of barrels, a dead tree
  const tr = createRng(seed ^ 0xd2f1);
  for (let y = 6; y < ey - 10; y += 10) for (let x = 6; x < MAP_SIZE - 6; x += 10) {
    const px = x + range(tr, 0, 10), py = y + range(tr, 0, 10), roll = range(tr, 0, 1);
    if (roll > 0.22 || offRoad(px, py) < 1.4 || inSite(px, py, 2)) continue;
    const o: Building = roll < 0.18 ? prop(roll < 0.07 ? 'dumpster' : roll < 0.13 ? 'deadtree' : 'barrel', px, py, chance(tr, 0.5), tr)
      : chance(tr, 0.5) ? { kind: 'fence', x: px - 2, y: py, w: 4, h: 0.35, height: 1.6, tone: 0.3 } : { kind: 'fence', x: px, y: py - 2, w: 0.35, h: 4, height: 1.6, tone: 0.3 }; // a yard wall
    if (!overlaps(o, 1.4) && o.y + o.h < ey - MAIN / 2 - 1) obstacles.push(o);
  }
  for (let k = 0; k < 120; k++) {
    const x = range(tr, 3, MAP_SIZE - 3), y = range(tr, 3, ey - 6), s = range(tr, 1.5, 4);
    decor.push({ kind: chance(tr, 0.6) ? 'litter' : 'rubble', x: x - s / 2, y: y - s / 2, w: s, h: s });
  }
  landmarks.push({ name: 'High Street', at: { x: cx + 40, y: hy } }, { name: 'Embankment', at: { x: 40, y: ey } });

  // ---- blocks
  const districtOf: Record<Kind, District> = { church: 'park', park: 'park', hall: 'downtown', pub: 'downtown', pumping: 'industrial', mill: 'industrial', boatyard: 'industrial', relief: 'outskirts' };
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
  for (const p of paths) if (p.w > LANE) for (let k = 0; k < p.pts.length; k += 2) pts.push(p.pts[k]!); // not the back lanes: too narrow to set a step in
  for (const p of paths) if (p.w <= LANE) for (let k = 0; k < p.pts.length; k += 6) pts.push(p.pts[k]!); // (a few, for the crates)
  for (const c of sites) pts.push({ x: c.x, y: c.y + c.r * 0.6 });
  for (let y = 8; y < ey - 8; y += 16) for (const x of [cw0 + TOW / 2, cw1 - TOW / 2]) pts.push({ x, y });
  for (const jx of jetties) for (const dy of [12, 22, 32]) pts.push({ x: jx, y: waterY + dy });
  const parking: ParkingSpot[] = [];
  for (let x = 20; x < MAP_SIZE - 10; x += 34) {
    if (Math.abs(x - cx) < 14) continue;
    parking.push({ x, y: yAt(high, x) + 2.4, heading: 0 }, { x: x + 15, y: ey - 2.4, heading: 0 });
  }

  // the market hall and the pub: walk in through the door on the street
  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['shop'], out: () => ({ x: 0, y: 1 }) });
  return finishMap(seed, 'drowned', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts, parking, paths });
}
