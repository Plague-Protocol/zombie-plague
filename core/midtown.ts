// Port Halden's downtown (its first chapter, content v18 on): a harbour city's high-rise centre, not the old street grid.
// The harbour along the south edge: the quay and its promenade, piers out into the water, the ferry terminal on the
// biggest of them with the ferry still tied up alongside. Up from the waterfront road the avenues run north between the
// towers, the streets across them each at their own spacing (some stop at a T); Harbour Way cuts across the grid on a
// slant from the ferry terminal to the edge of the city. The El, the elevated railway, runs right across downtown over
// one street on its steel columns, a station on it, a train stopped dead on it. Halden Park fills a double block, its
// walks, its pond, the bandstand; City Hall on its plaza, Mercy Hospital, the cathedral, a tower going up with its crane,
// the multistorey, the bank towers on their plazas. The subway's entrances are along the avenues, all but one shuttered:
// that one is the way out. Every random choice is from the seed, and no trigonometry: the server rebuilds it the same.
import { createRng, chance, int, pick, range, shuffle } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const AV = 12; // an avenue, north to south
const ST = 9; // a street across
const WF = 13; // the waterfront road
const DG = 12; // Harbour Way, on the slant
const WALK = 4; // a walk in the park
const PROM = 6; // the promenade between the waterfront road and the water
const EL = 7.6; // the El's deck, over its street
const D = 0.70711; // Harbour Way runs at 45 degrees

interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];
type Site = 'hall' | 'hospital' | 'cathedral' | 'works' | 'carpark' | 'bank' | 'plaza';

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateMidtown(seed: number): MapData {
  const rng = createRng(seed ^ 0x3d71);
  const at = (lo: number, hi: number) => range(rng, lo, hi);
  const M = MAP_SIZE;

  // ---- the harbour along the south edge, the waterfront road above the quay
  const SY = M - at(30, 36); // the quay's edge: water beyond it
  const QY = SY - PROM - WF / 2; // the waterfront road's middle

  // ---- the avenues, north to south, and the streets across them, each at its own spacing
  const xs: number[] = [];
  for (let x = at(20, 32); x < M - 22; x += at(50, 64)) xs.push(x);
  const ys: number[] = [];
  for (let y = at(18, 28); y < QY - 30; y += at(36, 46)) ys.push(y);

  // Halden Park: one avenue's gap wide, two streets' gaps deep; the street between them goes through it as a walk
  const pa = int(rng, 0, xs.length - 2), pb = int(rng, 0, ys.length - 3);
  const PK = { x0: xs[pa]! + AV / 2, x1: xs[pa + 1]! - AV / 2, y0: ys[pb]! + ST / 2, y1: ys[pb + 2]! - ST / 2 };
  const inPark = (x: number, y: number, pad = 0) => x > PK.x0 - pad && x < PK.x1 + pad && y > PK.y0 - pad && y < PK.y1 + pad;
  // the El: over a street that runs right across (not the one cut by the park), nearer the middle than the edges
  const elCands = ys.map((_, k) => k).filter((k) => k !== pb + 1 && k > 0 && k < ys.length - 1);
  const ek = elCands.length ? pick(rng, elCands) : ys.length > 1 ? (pb + 1 === 1 ? 0 : 1) : 0;
  const elY = ys[ek]!;
  // Harbour Way: from the ferry terminal on the waterfront, up across the grid at 45 degrees, clear of the park
  let fx = M / 2, dir = -1;
  for (let k = 0; k < 40; k++) {
    fx = at(M * 0.28, M * 0.72);
    dir = fx > M / 2 ? -1 : 1;
    let hit = false;
    for (let t = 0; t < M && !hit; t += 3) {
      const x = fx + dir * t, y = QY - WF / 2 - t;
      if (x < 0 || x > M || y < 0) break;
      hit = inPark(x, y, DG);
    }
    if (!hit && xs.every((x) => Math.abs(x - fx) > 10)) break;
  }

  const paths: Path[] = [];
  const segs: Seg[] = [];
  const addPath = (pts: Vec2[], w: number, kind: NonNullable<Path['kind']>) => {
    paths.push({ pts, w, track: false, kind });
    for (let k = 0; k < pts.length - 1; k++) segs.push({ ax: pts[k]!.x, ay: pts[k]!.y, bx: pts[k + 1]!.x, by: pts[k + 1]!.y, half: w / 2 });
  };
  const straight = (ax: number, ay: number, bx: number, by: number, step = 7): Vec2[] => {
    const n = Math.max(2, Math.round(dhypot(bx - ax, by - ay) / step));
    return Array.from({ length: n + 1 }, (_, k) => ({ x: ax + ((bx - ax) * k) / n, y: ay + ((by - ay) * k) / n }));
  };
  for (const x of xs) addPath(straight(x, 1, x, QY), AV, 'street');
  ys.forEach((y, k) => {
    if (k === pb + 1) { // cut by the park: the street to its edges, a walk across it
      addPath(straight(1, y, xs[pa]!, y), ST, 'street');
      addPath(straight(xs[pa + 1]!, y, M - 1, y), ST, 'street');
      addPath(straight(PK.x0 - 1, y, PK.x1 + 1, y, 6), WALK, 'lane');
      return;
    }
    if (k === ek || xs.length < 3 || !chance(rng, 0.3)) { addPath(straight(1, y, M - 1, y), ST, 'street'); return; }
    // a street that stops at an avenue (a T), now and then
    const a = int(rng, 1, xs.length - 2);
    if (chance(rng, 0.5)) addPath(straight(1, y, xs[a]! + AV / 2, y), ST, 'street'); else addPath(straight(xs[a]! - AV / 2, y, M - 1, y), ST, 'street');
  });
  addPath(straight(1, QY, M - 1, QY), WF, 'street');
  const way = (() => { // Harbour Way
    const a = { x: fx, y: QY - WF / 2 + 1 };
    const t = Math.min(dir > 0 ? M - 1 - a.x : a.x - 1, a.y - 1);
    const pts = straight(a.x, a.y, a.x + dir * t, a.y - t);
    addPath(pts, DG, 'boulevard');
    return pts;
  })();
  addPath(straight((PK.x0 + PK.x1) / 2, PK.y0 - 1, (PK.x0 + PK.x1) / 2, PK.y1 + 1, 6), WALK, 'lane'); // the park's walk north to south

  const SQ = 16, SN = Math.ceil(M / SQ);
  const buckets: Seg[][] = Array.from({ length: SN * SN }, () => []);
  for (const s of segs) {
    const x0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - 10 - s.half) / SQ)), x1 = Math.min(SN - 1, Math.floor((Math.max(s.ax, s.bx) + 10 + s.half) / SQ));
    const y0 = Math.max(0, Math.floor((Math.min(s.ay, s.by) - 10 - s.half) / SQ)), y1 = Math.min(SN - 1, Math.floor((Math.max(s.ay, s.by) + 10 + s.half) / SQ));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) buckets[y * SN + x]!.push(s);
  }
  /** How far a point is outside the nearest street's edge (negative: on it); 10 when none is near. */
  const offRoad = (px: number, py: number): number => {
    const bx = Math.max(0, Math.min(SN - 1, Math.floor(px / SQ))), by = Math.max(0, Math.min(SN - 1, Math.floor(py / SQ)));
    let best = 10;
    for (const s of buckets[by * SN + bx]!) best = Math.min(best, segDist(px, py, s) - s.half);
    return best;
  };
  const wayA = way[0]!, wayB = way[way.length - 1]!;
  const offWay = (x: number, y: number) => segDist(x, y, { ax: wayA.x, ay: wayA.y, bx: wayB.x, by: wayB.y, half: 0 }) - DG / 2;

  const obstacles: Building[] = [];
  const decor: Decor[] = [];
  const storefronts: Storefront[] = [];
  const landmarks: Array<{ name: string; at: Vec2 }> = [];
  const overlaps = (o: Building, pad: number) => obstacles.some((q) => o.x < q.x + q.w + pad && q.x < o.x + o.w + pad && o.y < q.y + q.h + pad && q.y < o.y + o.h + pad);
  const fits = (o: Building, pad = 1.6, road = 0.8) => {
    if (o.x < 2 || o.y < 2 || o.x + o.w > M - 2 || o.y + o.h > SY - 0.5) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2], [o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h], [o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };
  const lamp = (x: number, y: number) => { const o = prop('lamp', x - 0.2, y - 0.2, false, rng); if (!overlaps(o, 0.6)) obstacles.push(o); };

  // ---- the harbour: the water, the piers out into it, the ferry terminal on the biggest, the ferry alongside it
  const piers: Array<{ x0: number; x1: number; end: number; terminal: boolean }> = [{ x0: fx - 8, x1: fx + 8, end: M - 1, terminal: true }];
  for (let k = 0, tries = 0; k < 2 && tries < 40; tries++) {
    const x = at(20, M - 20);
    if (piers.some((p) => Math.abs((p.x0 + p.x1) / 2 - x) < 40)) continue;
    piers.push({ x0: x - 3.5, x1: x + 3.5, end: M - at(4, 12), terminal: false }); k++;
  }
  piers.sort((a, b) => a.x0 - b.x0);
  let wx = 0;
  for (const p of piers) {
    if (p.x0 > wx) obstacles.push({ kind: 'water', x: wx, y: SY, w: p.x0 - wx, h: M - SY, height: 0, tone: 0 });
    if (p.end < M) obstacles.push({ kind: 'water', x: p.x0, y: p.end, w: p.x1 - p.x0, h: M - p.end, height: 0, tone: 0.5 });
    decor.push({ kind: 'pier', x: p.x0, y: SY - 0.4, w: p.x1 - p.x0, h: p.end - SY + 0.4 });
    wx = p.x1;
    if (p.terminal) continue;
    for (const x of [p.x0 + 0.4, p.x1 - 1.3]) obstacles.push({ kind: 'barrel', x, y: p.end - 1.4, w: 0.9, h: 0.9, height: 0.8, tone: 0.2 }); // bollards
    lamp(p.x0 + 0.6, SY + (p.end - SY) / 2);
    if (chance(rng, 0.6)) obstacles.push({ kind: 'rowboat', x: p.x1 + 0.6, y: SY + at(4, (p.end - SY) - 8), w: 2, h: 5, height: 0.8, tone: at(0, 1) });
  }
  if (wx < M) obstacles.push({ kind: 'water', x: wx, y: SY, w: M - wx, h: M - SY, height: 0, tone: 0 });
  const term = piers.find((p) => p.terminal)!;
  obstacles.push({ kind: 'shop', x: fx - 6.5, y: SY + 5, w: 13, h: 12, height: 6, tone: 0.7 }); // the terminal, its doors to the quay
  obstacles.push({ kind: 'ferry', x: term.x1 + 0.8, y: SY + 3, w: 7.5, h: 24, height: 5, tone: at(0, 1) });
  for (const x of [term.x0 + 0.5, term.x1 - 1.4]) obstacles.push({ kind: 'barrel', x, y: SY + 22, w: 0.9, h: 0.9, height: 0.8, tone: 0.2 });
  landmarks.push({ name: 'Ferry terminal', at: { x: fx, y: SY + 10 } }, { name: 'The harbour', at: { x: piers[0]!.x0 > 60 ? 30 : M - 30, y: SY + 14 } });
  // the promenade along the quay: its flags, lamps, benches facing the water
  decor.push({ kind: 'plaza', x: 0, y: SY - PROM, w: M, h: PROM });
  for (let x = at(4, 10); x < M - 4; x += at(13, 18)) {
    if (piers.some((p) => x > p.x0 - 3 && x < p.x1 + 3)) continue;
    lamp(x, SY - 1.2);
    if (chance(rng, 0.5)) { const o = prop('bench', x + 3, SY - 2.2, false, rng); if (!overlaps(o, 0.6)) obstacles.push(o); }
  }
  landmarks.push({ name: 'Waterfront', at: { x: M / 2, y: QY } });

  // ---- the El: its deck over the street, steel columns at the kerbs (none across a crossing), a station, a train
  const crossing = (x: number) => xs.some((v) => Math.abs(v - x) < AV / 2 + 2.4) || Math.abs(x - (fx + dir * (QY - WF / 2 + 1 - elY))) < DG * 0.75 + 3;
  for (let x = 0; x < M; x += 40) decor.push({ kind: 'elevated', x, y: elY - EL / 2, w: Math.min(40, M - x), h: EL }); // (in lengths, for the renderer's chunks)
  for (let x = 5; x < M - 3; x += 10) {
    if (crossing(x) || inPark(x, elY, 2)) continue;
    for (const y of [elY - 3.3, elY + 3.3]) obstacles.push({ kind: 'pillar', x: x - 0.35, y: y - 0.35, w: 0.7, h: 0.7, height: 8.4, tone: 0.3 });
  }
  { // the station: on a stretch between two avenues, its stairs down to the pavement either side
    const gaps = xs.slice(0, -1).map((x, k) => [x + AV / 2 + 4, xs[k + 1]! - AV / 2 - 4] as const).filter(([a, b]) => b - a > 20 && !(Math.abs((a + b) / 2 - (fx + dir * (QY - WF / 2 - elY))) < 24));
    const [a, b] = gaps.length ? pick(rng, gaps) : [xs[0]! + 10, xs[0]! + 34];
    const sx = (a + b) / 2;
    decor.push({ kind: 'elstation', x: sx - 11, y: elY - EL / 2 - 1, w: 22, h: EL + 2 });
    obstacles.push({ kind: 'elstair', x: sx - 10, y: elY - ST / 2 - 2.4, w: 8, h: 2.2, height: 8.4, tone: 0 }, { kind: 'elstair', x: sx + 2, y: elY + ST / 2 + 0.2, w: 8, h: 2.2, height: 8.4, tone: 1 });
    landmarks.push({ name: 'El station', at: { x: sx, y: elY } });
    // the train stopped on the deck: three cars nose to tail, short of the station or past it
    const tx = chance(rng, 0.5) ? at(10, Math.max(12, sx - 60)) : at(Math.min(M - 80, sx + 20), M - 76);
    decor.push({ kind: 'eltrain', x: tx, y: elY - 1.6, w: 66, h: 3.2 });
  }
  landmarks.push({ name: 'The El', at: { x: xs[0]! + 20, y: elY } });

  // ---- Halden Park: lawns, the trees round its edge and along its walks, the pond, the bandstand where they cross
  const pcx = (PK.x0 + PK.x1) / 2, pcy = ys[pb + 1]!;
  for (const [x0, x1] of [[PK.x0, pcx - WALK / 2], [pcx + WALK / 2, PK.x1]] as const) for (const [y0, y1] of [[PK.y0, pcy - WALK / 2], [pcy + WALK / 2, PK.y1]] as const) {
    decor.push({ kind: 'grass', x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); // the lawns, between the walks
  }
  obstacles.push({ kind: 'bandstand', x: pcx - 2.6, y: pcy - 2.6, w: 5.2, h: 5.2, height: 4.6, tone: 0.5 });
  {
    const north = chance(rng, 0.5), qy0 = north ? PK.y0 + 4 : pcy + WALK / 2 + 4, qy1 = north ? pcy - WALK / 2 - 4 : PK.y1 - 4;
    const east = chance(rng, 0.5), qx0 = east ? pcx + WALK / 2 + 4 : PK.x0 + 4, qx1 = east ? PK.x1 - 4 : pcx - WALK / 2 - 4;
    if (qx1 - qx0 > 8 && qy1 - qy0 > 8) obstacles.push({ kind: 'water', x: qx0, y: qy0, w: qx1 - qx0, h: qy1 - qy0, height: 0, tone: 1 }); // the pond
  }
  for (let y = PK.y0 + 2; y < PK.y1 - 1; y += at(5, 8)) for (let x = PK.x0 + 2; x < PK.x1 - 1; x += at(5, 8)) {
    if (Math.abs(x - pcx) < WALK / 2 + 1.6 || Math.abs(y - pcy) < WALK / 2 + 1.6 || chance(rng, 0.45)) continue;
    const o = prop('tree', x + at(-1, 1), y + at(-1, 1), false, rng);
    if (!overlaps(o, 1.2)) obstacles.push(o);
  }
  for (const [x, y] of [[pcx - WALK / 2 - 1.2, pcy - 9], [pcx + WALK / 2 + 0.4, pcy + 8], [pcx - 10, pcy - WALK / 2 - 1.2], [pcx + 9, pcy + WALK / 2 + 0.4]] as const) {
    const o = prop('bench', x, y, Math.abs(x - pcx) < WALK, rng);
    if (!overlaps(o, 0.6)) obstacles.push(o);
  }
  landmarks.push({ name: 'Halden Park', at: { x: pcx, y: pcy } });

  // ---- the places, each in a block of its own between the streets (none where the park, the El or Harbour Way is)
  interface Cell { x0: number; y0: number; x1: number; y1: number; a: number; b: number }
  const xb = [0, ...xs, M], yb = [0, ...ys, QY];
  const cells: Cell[] = [];
  for (let a = 0; a < xb.length - 1; a++) for (let b = 0; b < yb.length - 1; b++) {
    const x0 = xb[a]! + (a > 0 ? AV / 2 + 2 : 3), x1 = xb[a + 1]! - (a + 1 < xb.length - 1 ? AV / 2 + 2 : 3);
    const y0 = yb[b]! + (b > 0 ? ST / 2 + 2 : 3), y1 = yb[b + 1]! - (b + 1 < yb.length - 1 ? ST / 2 + 2 : WF / 2 + 2);
    if (inPark((x0 + x1) / 2, (y0 + y1) / 2, 4)) continue;
    let cut = false;
    for (let u = 0; u <= 1 && !cut; u += 0.25) for (let v = 0; v <= 1 && !cut; v += 0.25) cut = offRoad(x0 + (x1 - x0) * u, y0 + (y1 - y0) * v) < 0;
    if (!cut) cells.push({ x0, y0, x1, y1, a, b });
  }
  const want: Array<[Site, number, number]> = [['hall', 30, 24], ['hospital', 26, 20], ['cathedral', 28, 18], ['works', 26, 20], ['bank', 22, 20], ['carpark', 24, 18], ['plaza', 20, 18]];
  const free = shuffle(rng, cells);
  const placed: Array<Cell & { site: Site }> = [];
  for (const [site, w, h] of want) {
    const k = free.findIndex((c) => c.x1 - c.x0 >= w && c.y1 - c.y0 >= h && placed.every((p) => Math.abs(p.a - c.a) + Math.abs(p.b - c.b) > 1));
    if (k < 0) continue;
    placed.push({ ...free[k]!, site });
    free.splice(k, 1);
  }
  const inSite = (x: number, y: number, pad = 0) => placed.some((c) => x > c.x0 - pad && x < c.x1 + pad && y > c.y0 - pad && y < c.y1 + pad);
  for (const c of placed) {
    const cx = (c.x0 + c.x1) / 2, cy = (c.y0 + c.y1) / 2, W = c.x1 - c.x0, H = c.y1 - c.y0;
    const scatter = (n: number, kinds: Building['kind'][], pad = 1.2) => {
      for (let k = 0; k < n * 6 && n > 0; k++) {
        const o = prop(pick(rng, kinds), at(c.x0 + 1, c.x1 - 4), at(c.y0 + 1, c.y1 - 4), chance(rng, 0.5), rng);
        if (o.x + o.w < c.x1 && o.y + o.h < c.y1 && add(o, pad, 0.6)) n--;
      }
    };
    switch (c.site) {
      case 'hall': { // City Hall: pale stone across the back of its plaza, the fountain, the statue, flagpoles
        decor.push({ kind: 'plaza', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'townhall', x: cx - 13, y: c.y0 + 1, w: 26, h: 11, height: 10, tone: at(0, 1) }, 1, 0.4);
        add({ kind: 'fountain', x: cx - 2.6, y: c.y1 - 8, w: 5.2, h: 5.2, height: 1.2, tone: 0.5 }, 1, 0.4);
        for (const ox of [-W / 2 + 2, W / 2 - 3]) add(prop('tree', cx + ox, c.y1 - 6, false, rng), 1, 0.4);
        landmarks.push({ name: 'City Hall', at: { x: cx, y: cy } });
        break;
      }
      case 'hospital': { // Mercy Hospital: the wards, the ambulances left at the doors, the tents of the triage they gave up
        decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'hospital', x: cx - Math.min(22, W - 4) / 2, y: c.y0 + 1, w: Math.min(22, W - 4), h: 11, height: 12, tone: at(0, 1) }, 1, 0.4);
        scatter(int(rng, 2, 3), ['ambulance']);
        scatter(int(rng, 1, 2), ['tent']);
        decor.push({ kind: 'litter', x: cx - 6, y: c.y1 - 7, w: 12, h: 6 });
        landmarks.push({ name: 'Mercy Hospital', at: { x: cx, y: cy } });
        break;
      }
      case 'cathedral': { // the cathedral: its nave, the tower and spire, the close round it, old trees
        decor.push({ kind: 'grass', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'church', x: cx - 13, y: cy - 6, w: 26, h: 12, height: 12, tone: at(0, 1) }, 1, 0.4);
        for (let x = c.x0 + 1.5; x < c.x1 - 1; x += at(6, 9)) for (const y of [c.y0 + 0.6, c.y1 - 1.6]) add(prop('tree', x, y, false, rng), 1, 0.4);
        landmarks.push({ name: "St Mary's Cathedral", at: { x: cx, y: cy } });
        break;
      }
      case 'works': { // a tower going up: its concrete frame, the crane over it, the site office, the hoarding round it
        decor.push({ kind: 'dirt', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'frame', x: c.x0 + 2, y: c.y0 + 2, w: Math.min(16, W - 8), h: Math.min(14, H - 6), height: at(12, 18), tone: at(0, 1) }, 1, 0.4);
        add({ kind: 'crane', x: c.x1 - 4.5, y: c.y0 + 2, w: 2.4, h: 2.4, height: at(28, 34), tone: at(0, 1) }, 0.8, 0.4);
        scatter(int(rng, 2, 3), ['container', 'logs', 'truck']);
        for (let x = c.x0; x < c.x1 - 3; x += 4.5) if (!(x > cx - 5 && x < cx + 1)) add({ kind: 'fence', x, y: c.y1 + 0.6, w: 4, h: 0.3, height: 2.2, tone: 0.6 }, 0.2, 0.4);
        landmarks.push({ name: 'Building site', at: { x: cx, y: cy } });
        break;
      }
      case 'bank': { // the bank's tower: the tallest downtown, on a plaza of its own, a fountain before it
        decor.push({ kind: 'plaza', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'tower', x: c.x0 + 2, y: c.y0 + 2, w: Math.min(16, W - 6), h: Math.min(14, H - 8), height: at(26, 30), tone: at(0, 1) }, 1, 0.4);
        add({ kind: 'fountain', x: c.x1 - 7, y: c.y1 - 7, w: 5.2, h: 5.2, height: 1.2, tone: 0.5 }, 1, 0.4);
        landmarks.push({ name: 'Halden Bank tower', at: { x: cx, y: cy } });
        break;
      }
      case 'plaza': { // an office tower set back on its plaza, planters, a sculpture
        decor.push({ kind: 'plaza', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'tower', x: cx - Math.min(14, W - 6) / 2, y: c.y0 + 1, w: Math.min(14, W - 6), h: Math.min(12, H - 7), height: at(22, 28), tone: at(0, 1) }, 1, 0.4);
        for (let k = 0; k < 3; k++) add(prop('tree', c.x0 + 2 + k * (W - 5) / 2, c.y1 - 3, false, rng), 1, 0.4);
        break;
      }
      case 'carpark': { // the multistorey: open decks on columns, a ramp, the cars people never came back for
        decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'carpark', x: cx - Math.min(W - 4, 24) / 2, y: cy - Math.min(H - 4, 16) / 2, w: Math.min(W - 4, 24), h: Math.min(H - 4, 16), height: 12, tone: at(0, 1) }, 1, 0.4);
        scatter(int(rng, 1, 3), ['car']);
        landmarks.push({ name: 'Multistorey', at: { x: cx, y: cy } });
        break;
      }
    }
  }

  // ---- the subway: its entrances along the avenues, at the kerb; most shuttered, the way out among the rest
  const cand: Vec2[] = [];
  for (const x of xs) for (let k = 0; k < yb.length - 1; k++) {
    const y = (yb[k]! + yb[k + 1]!) / 2;
    for (const sd of [-1, 1]) {
      const p = { x: x + sd * (AV / 2 - 1.8), y: y + at(-4, 4) };
      if (Math.abs(p.y - elY) < 12 || offWay(p.x, p.y) < 10 || p.y < 14 || p.y > QY - WF / 2 - 6) continue;
      cand.push(p);
    }
  }
  const entr = shuffle(rng, cand).filter((p, k, all) => all.slice(0, k).every((q) => dhypot(q.x - p.x, q.y - p.y) > 30));
  const exits = entr.slice(0, 10);
  for (const p of entr.slice(10, 15)) obstacles.push({ kind: 'kiosk', x: p.x - 1.6, y: p.y - 2.5, w: 3.2, h: 5, height: 1.2, tone: at(0, 1) });
  if (exits[0]) landmarks.push({ name: 'Subway', at: exits[0] });
  const nearExit = (x: number, y: number, r: number) => exits.some((e) => dhypot(e.x - x, e.y - y) < r);

  // ---- the gun shops: on the streets, their doors on the pavement
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 600; tries++) {
    const p = pick(rng, paths), q = p.pts[int(rng, 1, p.pts.length - 2)];
    if (!q || p.kind !== 'street' || p.w !== ST || Math.abs(q.y - elY) < 1) continue;
    const side = chance(rng, 0.5) ? 1 : -1;
    // (its front on a whole unit, so the door in front of it falls in a cell clear of the wall)
    const st: Building = { kind: 'store', x: q.x - 4.5, y: side > 0 ? Math.ceil(q.y + ST / 2 + 1.6) : Math.floor(q.y - ST / 2 - 1.6) - 7.5, w: 9, h: 7.5, height: 5, tone: 0.5 };
    if (storefronts.some((f) => dhypot(f.x - st.x, f.y - st.y) < 60) || inSite(st.x + 4.5, st.y + 3.7, 2) || inPark(st.x + 4.5, st.y + 3.7, 2)) continue;
    if (!add(st, 1.2, 0.6)) continue;
    storefronts.push({ x: st.x, y: st.y, w: st.w, h: st.h, door: { x: st.x + st.w / 2, y: side > 0 ? st.y - 1.3 : st.y + st.h + 1.3 }, facing: { x: 0, y: side > 0 ? -1 : 1 } });
  }

  // ---- the streets' buildings, wall to wall: glass towers in the middle of downtown, stone offices over shops round
  // them, a shop on its own, a hotel; an alley now and then between them
  const hr = createRng(seed ^ 0x3d72);
  const core = { x: xs[Math.floor(xs.length / 2)]!, y: ys[Math.floor(ys.length / 2)]! };
  for (const p of paths) {
    if (p.kind === 'lane') continue;
    const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!, L = dhypot(b.x - a.x, b.y - a.y), tx = (b.x - a.x) / L, ty = (b.y - a.y) / L;
    const diag = Math.abs(tx) > 0.3 && Math.abs(ty) > 0.3;
    for (const sd of [-1, 1]) {
      if (p.w === WF && sd > 0) continue; // (the quay side of the waterfront road is the promenade)
      const nx = -ty * sd, ny = tx * sd;
      let u = range(hr, 2, 6);
      while (u < L - 4) {
        const near = dhypot(a.x + tx * u - core.x, a.y + ty * u - core.y) < 95;
        const big = !diag && near && chance(hr, 0.55);
        const front = diag ? range(hr, 6, 7.5) : big ? range(hr, 11, 16) : range(hr, 7, 11), depth = diag ? front : big ? range(hr, 10, 13) : range(hr, 7, 10.5), r = range(hr, 0, 1);
        const q = { x: a.x + tx * (u + front / 2), y: a.y + ty * (u + front / 2) };
        const off = p.w / 2 + 1.9 + (diag ? front * 0.72 : depth / 2);
        const c = { x: q.x + nx * off, y: q.y + ny * off };
        const along = Math.abs(tx) > Math.abs(ty);
        const w = diag ? front : along ? front : depth, h = diag ? front : along ? depth : front;
        const o: Building = big ? { kind: 'tower', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, 16, 26), tone: range(hr, 0, 1) }
          : r < (near ? 0.6 : 0.45) ? { kind: 'building', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, near ? 10 : 8, near ? 15 : 12), tone: range(hr, 0, 1) }
          : r < 0.75 ? { kind: 'shop', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, 4.5, 6), tone: range(hr, 0, 1) }
          : !near && !diag && r < 0.95 ? { kind: 'house', x: c.x - Math.min(w, 8) / 2, y: c.y - Math.min(h, 8) / 2, w: Math.min(w, 8), h: Math.min(h, 8), height: range(hr, 6, 8), tone: range(hr, 0, 1) } // a row of townhouses
          : { kind: 'building', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, 7.5, 11), tone: range(hr, 0, 1) };
        if (inPark(c.x, c.y, 3) || inSite(c.x, c.y, 2) || !add(o, 0.4, 0.9)) { u += 1.2; continue; }
        u += front + (chance(hr, 0.12) ? range(hr, 3.5, 6) : range(hr, 0.5, 1));
      }
    }
  }
  // the yards behind: a low building, a tree, the bins
  for (let y = 6; y < QY - 8; y += 11) for (let x = 6; x < M - 8; x += 11) {
    const px = x + range(hr, 0, 5), py = y + range(hr, 0, 5);
    if (offRoad(px, py) < 7 || inSite(px, py, 3) || inPark(px, py, 4) || chance(hr, 0.55)) continue;
    const r = range(hr, 0, 1);
    const o = r < 0.35 ? { kind: 'building' as const, x: px - 3, y: py - 3, w: range(hr, 5, 7), h: range(hr, 5, 7), height: range(hr, 4, 6), tone: range(hr, 0, 1) }
      : r < 0.6 ? prop('tree', px, py, false, hr) : prop(chance(hr, 0.6) ? 'dumpster' : 'car', px, py, chance(hr, 0.5), hr);
    add(o, 1.4, 4);
  }
  // the gun shops, if the streets gave no room: a building on a street, turned into one
  {
    const cands = obstacles.filter((o) => (o.kind === 'shop' || o.kind === 'building') && o.w >= 9 && o.h >= 7.5 && o.y + o.h < SY - 1 && !inSite(o.x + o.w / 2, o.y + o.h / 2) && Math.abs(o.y + o.h / 2 - elY) > 14);
    for (const o of cands) {
      if (storefronts.length >= STORE_COUNT) break;
      if (storefronts.some((f) => dhypot(f.x - o.x, f.y - o.y) < 45)) continue;
      const sd = [{ x: 0, y: 1 }, { x: 0, y: -1 }].find((n) => offRoad(o.x + o.w / 2, o.y + o.h / 2 + n.y * (o.h / 2 + 1.3)) < 2.5);
      if (!sd) continue;
      if (sd.y > 0) o.y += o.h - 7.5;
      o.y = sd.y > 0 ? Math.floor(o.y + 7.5) - 7.5 : Math.ceil(o.y); // (its front on a whole unit)
      o.x += (o.w - 9) / 2; o.w = 9; o.h = 7.5;
      o.kind = 'store'; o.height = 5; o.tone = 0.5;
      storefronts.push({ x: o.x, y: o.y, w: o.w, h: o.h, door: { x: o.x + o.w / 2, y: o.y + o.h / 2 + sd.y * (o.h / 2 + 1.3) }, facing: { x: sd.x, y: sd.y } });
    }
  }

  // ---- the streets: the gridlock everyone left, nose to tail in the lanes (taxis, buses, a truck), the ambulances that
  // could not get through; police barriers at a crossing, a fire in a bin, what people dropped
  const fr = createRng(seed ^ 0x3d73);
  for (let k = 1; k < way.length - 1; k++) { // Harbour Way's trees and lamps
    const q = way[k]!;
    if (k % 2) { const o = prop('tree', q.x - 0.45, q.y - 0.45, false, fr); if (!overlaps(o, 0.6)) obstacles.push(o); }
    else for (const sd of [-1, 1]) lamp(q.x + sd * (DG / 2 + 0.9) * D, q.y + sd * dir * (DG / 2 + 0.9) * D);
  }
  let cars = 0;
  for (let k = 0; k < 600 && cars < 64; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 1, p.pts.length - 2)]!;
    if (p.kind === 'lane') continue;
    const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!;
    if (Math.abs(b.x - a.x) > 1 && Math.abs(b.y - a.y) > 1) { // Harbour Way: in a lane, square on
      const sd = chance(fr, 0.5) ? 1 : -1, o = prop(chance(fr, 0.8) ? 'car' : 'wreck', q.x + sd * 3.4 * D - 1.4, q.y + sd * dir * 3.4 * D - 3.2, false, fr);
      if (nearExit(q.x, q.y, 8) || overlaps(o, 0.8)) continue;
      obstacles.push(o); cars++;
      continue;
    }
    const across = Math.abs(b.x - a.x) > Math.abs(b.y - a.y), sd = (p.w / 2 - 1.7) * (chance(fr, 0.5) ? 1 : -1);
    const roll = range(fr, 0, 1);
    const o = roll < 0.06 ? prop('truck', q.x + (across ? 0 : sd) - 1.5, q.y + (across ? sd : 0) - 4, across, fr)
      : roll < 0.11 ? prop('ambulance', q.x + (across ? 0 : sd) - 3.3, q.y + (across ? sd : 0) - 1.5, !across, fr)
      : roll < 0.16 ? (across ? { kind: 'bus' as const, x: q.x - 5, y: q.y + sd - 1.5, w: 10, h: 3, height: 3, tone: range(fr, 0, 1) } : { kind: 'bus' as const, x: q.x + sd - 1.5, y: q.y - 5, w: 3, h: 10, height: 3, tone: range(fr, 0, 1) })
      : prop(roll < 0.85 ? 'car' : 'wreck', q.x + (across ? range(fr, -2, 2) : sd) - 1.4, q.y + (across ? sd : range(fr, -2, 2)) - 1.4, across, fr);
    if (nearExit(o.x + o.w / 2, o.y + o.h / 2, 7) || overlaps(o, 1.1)) continue;
    if (storefronts.some((f) => dhypot(f.door.x - o.x - o.w / 2, f.door.y - o.y - o.h / 2) < 5)) continue;
    obstacles.push(o); cars++;
  }
  for (let k = 0, n = 0; k < 200 && n < 5; k++) { // a police roadblock at a crossing, given up
    const x = pick(fr, xs), y = pick(fr, ys);
    if (Math.abs(y - elY) < 2 || inPark(x, y, 8)) continue;
    const o: Building = chance(fr, 0.5) ? { kind: 'barricade', x: x - 2, y: y + range(fr, -3, 2), w: 4, h: 0.6, height: 1.2, tone: 0.7 } : { kind: 'barricade', x: x + range(fr, -4, 1), y: y - 2, w: 0.6, h: 4, height: 1.2, tone: 0.7 };
    if (!overlaps(o, 1.5) && !nearExit(x, y, 6)) { obstacles.push(o); n++; }
  }
  for (let k = 0, fires = 0; k < 300 && fires < 6; k++) {
    const x = range(fr, 8, M - 8), y = range(fr, 8, QY);
    if (offRoad(x, y) > -0.5 || offRoad(x, y) < -2.5 || inPark(x, y)) continue;
    const o: Building = { kind: 'barrel', x: x - 0.45, y: y - 0.45, w: 0.9, h: 0.9, height: 1.3, tone: 0.8 };
    if (overlaps(o, 1.5) || nearExit(x, y, 5)) continue;
    obstacles.push(o); fires++;
  }
  for (let k = 0; k < 70; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 0, p.pts.length - 1)]!, s = range(fr, 2.5, 6);
    decor.push({ kind: chance(fr, 0.6) ? 'litter' : chance(fr, 0.6) ? 'luggage' : 'scorch', x: q.x + range(fr, -p.w / 2, p.w / 2) - s / 2, y: q.y + range(fr, -3, 3) - s / 2, w: s, h: s });
  }
  landmarks.push({ name: 'Harbour Way', at: way[Math.floor(way.length / 2)]! });

  // ---- blocks
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const mid = { x: bx + BLOCK / 2, y: by + BLOCK / 2 };
    const district: District = mid.y > SY + 6 ? 'water' : inPark(mid.x, mid.y) ? 'park' : mid.y > QY - 20 ? 'industrial' : dhypot(mid.x - core.x, mid.y - core.y) < 100 ? 'downtown' : 'residential';
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  // where jobs may be: along the streets (their middle and either side), the walks, the promenade, the terminal's pier;
  // off buildings, away from the subway's entrances, not out at the map's edges
  const pts: Vec2[] = [];
  for (const p of paths) {
    const step = p.w > WALK ? 4 : 5;
    for (let k = 0; k < p.pts.length - 1; k++) {
      const a = p.pts[k]!, b = p.pts[k + 1]!, L = dhypot(b.x - a.x, b.y - a.y);
      if (L < 0.01) continue;
      const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
      for (let d = 0; d < L; d += step) for (const o of p.w > WALK ? [0, -2.4, 2.4] : [0]) pts.push({ x: a.x + ((b.x - a.x) * d) / L + nx * o, y: a.y + ((b.y - a.y) * d) / L + ny * o });
    }
  }
  for (let x = 16; x < M - 16; x += 5) pts.push({ x, y: SY - PROM / 2 });
  const solid = obstacles.filter((o) => o.kind === 'building' || o.kind === 'tower' || o.kind === 'shop' || o.kind === 'store' || o.kind === 'townhall' || o.kind === 'hospital' || o.kind === 'church' || o.kind === 'frame' || o.kind === 'carpark' || o.kind === 'elstair' || o.kind === 'kiosk');
  const spots = pts.filter((q) => q.x > 14 && q.x < M - 14 && q.y > 14 && q.y < SY - 0.5
    && !nearExit(q.x, q.y, 9)
    && !solid.some((o) => q.x > o.x - 3.2 && q.x < o.x + o.w + 3.2 && q.y > o.y - 3.2 && q.y < o.y + o.h + 3.2));
  // where a car or a bike is left: in the road along the avenues and the streets, every so often
  const parking: ParkingSpot[] = [];
  for (const x of xs) for (let y = 16; y < QY - 10; y += 22) if (Math.abs(y - elY) > 8 && !nearExit(x, y, 9)) parking.push({ x, y, heading: Math.PI / 2 });
  for (const y of [...ys, QY]) for (let x = 16; x < M - 16; x += 26) if (Math.abs(y - elY) > 2 && !inPark(x, y, 4) && offRoad(x, y) < -2) parking.push({ x, y, heading: 0 });

  // the ways in: a shop's door on the side toward its street
  const toStreet = (b: Building): Vec2 => {
    const sides = [{ x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];
    let best = sides[0]!, d = 1e9;
    for (const n of sides) { const v = offRoad(b.x + b.w / 2 + n.x * (b.w / 2 + 2), b.y + b.h / 2 + n.y * (b.h / 2 + 2)); if (v < d) { d = v; best = n; } }
    return best;
  };
  const interiors = carveInteriors(seed, obstacles, [...storefronts.map((f) => f.door), ...exits], { kinds: ['shop'], out: toStreet });
  return finishMap(seed, 'midtown', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts: spots, parking, paths, exits });
}
