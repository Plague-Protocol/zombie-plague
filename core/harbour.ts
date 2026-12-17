// Port Halden's docks (its second chapter, content v19 on): the old harbour, not a street grid. Finger docks: long
// concrete piers out into the harbour with the water basins between them, ships tied up alongside, the portal cranes on
// their rails along the quaysides, the transit sheds down the middle of each pier, a lighthouse on the end of the
// outermost. One pier is the dry dock, a ship on its blocks in it, the tower crane over it. The fishing boats are moored
// at the head of one basin, the fish market across the quay road from them. Up from the quay the dock streets: warehouses
// and offices nearer the water, the dockers' terraces further up, the harbour master's office, the seamen's mission, the
// customs house, a timber yard. Along the top the army's wall of stacked containers, right across: its gates are the way
// out. Every random choice is from the seed, and no trigonometry: the server rebuilds it the same.
import { createRng, chance, int, pick, range, shuffle } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const LINE = 24; // the army's wall (its middle, y)
const DOCK = 12; // the dock road, along the wall
const QR = 12; // the quay road, along the water
const ST = 9; // a dock street
const APRON = 9; // a pier's quayside, each side of its sheds: the cranes' rails, the way along it
const TIP = 8; // the way round a pier's end
const CUT = 6; // a way across a pier between two of its sheds

interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];
type Site = 'fish' | 'harbour' | 'mission' | 'customs' | 'timber' | 'lorries' | 'bonded';

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateHarbour(seed: number): MapData {
  const rng = createRng(seed ^ 0x4e2b);
  const at = (lo: number, hi: number) => range(rng, lo, hi);
  const M = MAP_SIZE;

  const DR = LINE + 16; // the dock road's middle
  const SY = M - Math.round(at(132, 146)); // the quay's edge: the basins beyond it
  const QY = SY - 4 - QR / 2; // the quay road's middle, the quayside between it and the water
  const MY = Math.round((DR + QY) / 2 + at(-8, 8)); // the street across the middle

  // ---- the piers out into the harbour, the basins between them; one of them the dry dock's
  interface Pier { x0: number; x1: number; end: number; dry: boolean }
  const piers: Pier[] = [];
  const dryK = int(rng, 1, 2);
  for (let x = Math.round(at(30, 40)); ;) {
    const dry = piers.length === dryK, w = Math.round(at(30, 34)) + (dry ? 8 : 0);
    if (x + w > M - 8) break;
    piers.push({ x0: x, x1: x + w, end: M - Math.round(at(5, 14)), dry });
    x += w + Math.round(at(38, 46));
  }
  if (!piers.some((p) => p.dry)) piers[piers.length - 2]!.dry = true; // (a short harbour: the dry dock on the next to last)
  const basins: Array<{ x0: number; x1: number }> = [];
  { let wx = 0; for (const p of piers) { basins.push({ x0: wx, x1: p.x0 }); wx = p.x1; } basins.push({ x0: wx, x1: M }); }
  // the fishing boats' basin: between two piers, not beside the dry dock's
  const fishCands = basins.map((_, k) => k).filter((k) => k > 0 && k < basins.length - 1 && !piers[k - 1]!.dry && !piers[k]!.dry);
  const fishK = fishCands.length ? pick(rng, fishCands) : 1;
  const onPier = (x: number, y: number, pad = 0) => y > SY - pad && piers.some((p) => x > p.x0 - pad && x < p.x1 + pad && y < p.end + pad);
  const inWater = (x: number, y: number) => y > SY && !piers.some((p) => x >= p.x0 && x <= p.x1 && y <= p.end);

  // ---- the dock streets: up from the quay road between the basins and the piers' heads, to the dock road
  const xs: number[] = [];
  for (const p of piers) xs.push((p.x0 + p.x1) / 2);
  for (const b of basins) { const c = (b.x0 + b.x1) / 2; if (c > 18 && c < M - 18) xs.push(c); }
  xs.sort((a, b) => a - b);
  const third = (lo: number, hi: number) => { const c = xs.filter((x) => x > M * lo && x < M * hi); return c.length ? pick(rng, c) : M * (lo + hi) / 2; };
  const gates = [third(0.08, 0.36), third(0.38, 0.62), third(0.64, 0.92)];
  const exits = gates.map((x) => ({ x, y: LINE + 2.2 })); // in the gap in the wall, the gate stands there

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
  addPath(straight(1, DR, M - 1, DR), DOCK, 'street');
  addPath(straight(1, QY, M - 1, QY), QR, 'street');
  addPath(straight(1, MY, M - 1, MY), ST, 'street');
  for (const x of xs) {
    const pierHead = piers.some((p) => Math.abs((p.x0 + p.x1) / 2 - x) < 1);
    // now and then a street between two piers stops at the middle street (a T), the block above it a big one
    if (!pierHead && !gates.includes(x) && chance(rng, 0.35)) addPath(straight(x, MY, x, QY), ST, 'street');
    else addPath(straight(x, DR, x, QY), ST, 'street');
  }
  for (const g of gates) addPath(straight(g, DR, g, LINE + 2.6, 4), ST, 'street'); // up to the gate
  // the piers: the quaysides down each side (cobbled, the cranes' rails in them), round the end, across between sheds
  const crossY: number[][] = piers.map(() => []);
  piers.forEach((p, k) => {
    const lx = p.x0 + APRON / 2, rx = p.x1 - APRON / 2;
    for (const x of [lx, rx]) addPath(straight(x, QY + QR / 2 - 1, x, p.end - 1.5, 6), APRON, 'lane');
    if (!p.dry) {
      addPath(straight(lx, p.end - TIP / 2 - 0.5, rx, p.end - TIP / 2 - 0.5, 5), TIP, 'lane');
      for (let y = SY + Math.round(at(34, 46)); y < p.end - TIP - 24; y += Math.round(at(34, 46))) {
        addPath(straight(lx, y, rx, y, 5), CUT, 'lane');
        crossY[k]!.push(y);
      }
    }
  });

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

  const obstacles: Building[] = [];
  const decor: Decor[] = [];
  const storefronts: Storefront[] = [];
  const landmarks: Array<{ name: string; at: Vec2 }> = [];
  const overlaps = (o: Building, pad: number) => obstacles.some((q) => o.x < q.x + q.w + pad && q.x < o.x + o.w + pad && o.y < q.y + q.h + pad && q.y < o.y + o.h + pad);
  const fits = (o: Building, pad = 1.6, road = 0.8) => {
    if (o.x < 2 || o.y < LINE + 3 || o.x + o.w > M - 2 || o.y + o.h > SY - 0.5) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2], [o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h], [o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };
  const lamp = (x: number, y: number) => { const o = prop('lamp', x - 0.2, y - 0.2, false, rng); if (!overlaps(o, 0.6)) obstacles.push(o); };
  const bollard = (x: number, y: number) => obstacles.push({ kind: 'barrel', x: x - 0.45, y: y - 0.45, w: 0.9, h: 0.9, height: 0.8, tone: 0.2 });

  // ---- the army's wall: containers stacked two and three high right across, a second row behind; at each gate a gap,
  // sandbags behind it so the way through is only through the gate. Behind the wall, their camp.
  {
    const gapAt = (x0: number, x1: number, pad: number) => gates.some((g) => x1 > g - pad && x0 < g + pad);
    for (const [y, pad] of [[LINE - 1.3, 5], [LINE - 3.9, 6]] as const) {
      let x = 0;
      while (x < M) {
        if (!gapAt(x, x + 6.2, pad)) { obstacles.push({ kind: 'container', x, y, w: 6.2, h: 2.6, height: chance(rng, 0.55) ? 8.1 : 5.4, tone: at(0, 1) }); x += 6.25; continue; }
        if (!gapAt(x, x + 1.8, pad)) { obstacles.push({ kind: 'barricade', x, y: y + 0.75, w: 1.8, h: 1.1, height: 1.2, tone: 0.7 }); x += 1.8; continue; }
        x += 0.5;
      }
    }
    for (const g of gates) obstacles.push({ kind: 'sandbag', x: g - 6, y: LINE - 3.6, w: 12, h: 1, height: 1.2, tone: 0.5 });
    decor.push({ kind: 'scraped', x: 0, y: LINE + 1.3, w: M, h: DR - DOCK / 2 - LINE - 1.3 });
    for (let x2 = at(10, 30); x2 < M - 6; x2 += at(44, 60)) if (gates.every((g) => Math.abs(g - x2) > 12)) obstacles.push({ kind: 'lookout', x: x2 - 1.6, y: 5, w: 3.2, h: 3.2, height: 8, tone: 0.2 });
    for (let x2 = at(20, 40); x2 < M - 10; x2 += at(30, 42)) if (gates.every((g) => Math.abs(g - x2) > 9)) obstacles.push(chance(rng, 0.6) ? prop('tent', x2, 11, false, rng) : prop('truck', x2, 10, true, rng));
    for (const g of gates) obstacles.push(prop('lamp', g + 8, LINE + 3, false, rng));
    landmarks.push({ name: 'Army wall', at: { x: gates[1]!, y: LINE } });
  }

  // ---- the harbour: the basins, the water off the piers' ends; the quayside's bollards and lamps
  for (const b of basins) obstacles.push({ kind: 'water', x: b.x0, y: SY, w: b.x1 - b.x0, h: M - SY, height: 0, tone: 0 });
  for (const p of piers) obstacles.push({ kind: 'water', x: p.x0, y: p.end, w: p.x1 - p.x0, h: M - p.end, height: 0, tone: 0.5 });
  decor.push({ kind: 'plaza', x: 0, y: QY + QR / 2, w: M, h: SY - QY - QR / 2 }); // the quayside's flags
  for (const b of basins) {
    for (let x = b.x0 + 4; x < b.x1 - 3; x += 9) bollard(x, SY - 0.8);
    for (let x = b.x0 + 8; x < b.x1 - 6; x += 18) lamp(x, SY - 2.6);
  }

  // ---- the ships: tied up alongside the piers (bow out to sea), the fishing boats at the head of their basin, a tug
  const ships: Building[] = [];
  basins.forEach((b, k) => {
    if (k === fishK) { // the trawlers, side by side against the quay, their sterns to it
      for (let x = b.x0 + 3; x < b.x1 - 7; x += at(6, 8)) ships.push({ kind: 'ship', x, y: SY + 0.8, w: 4.4, h: 13, height: 3, tone: at(0, 1) });
      landmarks.push({ name: 'Fish quay', at: { x: (b.x0 + b.x1) / 2, y: SY } });
      return;
    }
    const sides: Array<-1 | 1> = [];
    if (k > 0) sides.push(-1); // against the pier to the west
    if (k < piers.length) sides.push(1); // against the pier to the east
    for (const sd of shuffle(rng, sides).slice(0, chance(rng, 0.55) ? 2 : 1)) {
      const p = sd < 0 ? piers[k - 1]! : piers[k]!, L = Math.round(at(44, 70)), y = SY + Math.round(at(8, 18));
      if (y + L > p.end - 2 || b.x1 - b.x0 < 26) continue;
      ships.push({ kind: 'ship', x: sd < 0 ? p.x1 + 1.2 : p.x0 - 11.2, y, w: 10, h: L, height: 6, tone: at(0, 1) });
    }
  });
  { // a tug, tied up at a pier's end
    const p = pick(rng, piers.filter((q) => !q.dry)), sd = chance(rng, 0.5);
    ships.push({ kind: 'ship', x: sd ? p.x1 + 1 : p.x0 - 5, y: p.end - 15, w: 4, h: 11, height: 3.5, tone: at(0, 1) });
  }
  obstacles.push(...ships);

  // ---- the piers: the transit sheds down the middle, the cranes along the quaysides over the ships, the dry dock, the
  // lighthouse on the end of the outermost; loose cargo on the quaysides
  const legs: Building[] = [];
  const portal = (p: Pier, west: boolean, y: number) => { // a portal crane straddling its rails, its jib out over the water
    const x = west ? p.x0 + 0.8 : p.x1 - 7.3;
    const d: Decor = { kind: 'portal', x, y: y - 3, w: 6.5, h: 6 };
    if (legs.some((l) => Math.abs(l.y - y) < 14 && Math.abs(l.x - x) < 8)) return;
    decor.push(d);
    for (const lx of [x, x + d.w - 0.8]) for (const ly of [d.y, d.y + d.h - 0.8]) legs.push({ kind: 'leg', x: lx, y: ly, w: 0.8, h: 0.8, height: 9, tone: west ? 0 : 1 });
  };
  piers.forEach((p, k) => {
    const lx = p.x0 + APRON / 2, s0 = p.x0 + APRON + 1, s1 = p.x1 - APRON - 1;
    for (const west of [true, false]) decor.push({ kind: 'craneway', x: west ? p.x0 + 0.8 : p.x1 - 7.3, y: SY + 1, w: 6.5, h: p.end - SY - 2 });
    for (const sd of [-1, 1] as const) { // the ships alongside: two cranes over each; a quayside with none, one crane idle
      const ship = ships.find((s) => s.w === 10 && (sd < 0 ? Math.abs(s.x + s.w - (p.x0 - 1.2)) < 0.5 : Math.abs(s.x - (p.x1 + 1.2)) < 0.5));
      if (ship) for (const t of [0.3, 0.7]) portal(p, sd < 0, ship.y + ship.h * t);
      else portal(p, sd < 0, at(SY + 16, p.end - 16));
    }
    for (const x of [p.x0 + 1, p.x1 - 1]) for (let y = SY + 6; y < p.end - 2; y += 12) bollard(x, y);
    if (p.dry) { // the dry dock down the middle, open to the harbour at the end; the pump house and the workshops behind
      const L = Math.round(at(64, 84)), y0 = p.end - L;
      obstacles.push({ kind: 'drydock', x: s0, y: y0, w: s1 - s0, h: L + 0.5, height: 0, tone: at(0, 1) });
      obstacles.push({ kind: 'crane', x: s1 - 2.6, y: y0 - 5, w: 2.4, h: 2.4, height: at(26, 30), tone: at(0, 1) });
      obstacles.push({ kind: 'warehouse', x: s0, y: SY + 3, w: s1 - s0, h: Math.min(24, y0 - SY - 12), height: 8, tone: at(0, 1) });
      landmarks.push({ name: 'Dry dock', at: { x: (s0 + s1) / 2, y: y0 + L / 2 } });
    } else { // the transit sheds, end to end with the ways across between them
      const cuts = [SY + 2, ...crossY[k]!, p.end - TIP - 1];
      for (let c = 0; c < cuts.length - 1; c++) {
        const y0 = cuts[c]! + (c === 0 ? 1 : CUT / 2 + 1), y1 = cuts[c + 1]! - (c + 1 === cuts.length - 1 ? 0 : CUT / 2 + 1);
        if (y1 - y0 < 12) continue;
        obstacles.push({ kind: 'shed', x: s0, y: y0, w: s1 - s0, h: y1 - y0, height: at(6.5, 8), tone: at(0, 1) });
      }
      decor.push({ kind: 'plaza', x: s0 - 0.5, y: SY, w: s1 - s0 + 1, h: p.end - SY - TIP - 1 });
    }
    // loose cargo on the quaysides, in by the sheds: crates, timber, drums, a container off a ship
    for (let n = 0, tries = 0; n < 4 && tries < 30; tries++) {
      const west = chance(rng, 0.5), x = west ? p.x0 + APRON - 3 : p.x1 - APRON + 0.4, y = at(SY + 8, p.end - 14);
      const kind = pick(rng, ['logs', 'barrel', 'container', 'barrel'] as const);
      const o = kind === 'barrel' ? { kind, x, y, w: 0.9, h: 0.9, height: 1.3, tone: 0.3 } : prop(kind, x - (kind === 'logs' ? 0 : 0.3), y, false, rng);
      if (o.w > 3) continue;
      if (overlaps(o, 2) || legs.some((l) => Math.abs(l.y - o.y) < 6 && Math.abs(l.x - o.x) < 8)) continue;
      obstacles.push(o); n++;
    }
    for (let y = SY + 14; y < p.end - 6; y += 26) { lamp(lx + (k % 2 ? 1 : -1) * 3.6, y); }
    landmarks.push({ name: `Pier ${k + 1}`, at: { x: (p.x0 + p.x1) / 2, y: SY + 20 } });
  });
  obstacles.push(...legs);
  { // the lighthouse: on the end of the outermost pier, the side open to the sea
    const p = chance(rng, 0.5) ? piers[0]! : piers[piers.length - 1]!;
    if (!p.dry) {
      const cx = (p.x0 + p.x1) / 2;
      // (on the tip, inside the way round it: the shed before it is cut short)
      for (const o of obstacles) if (o.kind === 'shed' && o.x > p.x0 && o.x < p.x1 && o.y + o.h > p.end - TIP - 12) o.h = Math.max(12, p.end - TIP - 12 - o.y);
      obstacles.push({ kind: 'lighthouse', x: cx - 2.2, y: p.end - TIP - 7.5, w: 4.4, h: 4.4, height: 16, tone: at(0, 1) });
      landmarks.push({ name: 'Lighthouse', at: { x: cx, y: p.end - 6 } });
    }
  }

  // ---- the places, each in a block of its own between the streets
  interface Cell { x0: number; y0: number; x1: number; y1: number; a: number; b: number }
  const xb = [0, ...xs, M], yb = [DR, MY, QY];
  const cells: Cell[] = [];
  for (let a = 0; a < xb.length - 1; a++) for (let b = 0; b < yb.length - 1; b++) {
    const x0 = xb[a]! + (a > 0 ? ST / 2 + 2 : 3), x1 = xb[a + 1]! - (a + 1 < xb.length - 1 ? ST / 2 + 2 : 3);
    const y0 = yb[b]! + (b > 0 ? ST / 2 + 2 : DOCK / 2 + 2), y1 = yb[b + 1]! - (b + 1 < yb.length - 1 ? ST / 2 + 2 : QR / 2 + 2);
    let cut = false;
    for (let u = 0; u <= 1 && !cut; u += 0.25) for (let v = 0; v <= 1 && !cut; v += 0.25) cut = offRoad(x0 + (x1 - x0) * u, y0 + (y1 - y0) * v) < 0;
    if (!cut) cells.push({ x0, y0, x1, y1, a, b });
  }
  const fb = basins[fishK]!, fcx = (fb.x0 + fb.x1) / 2;
  const want: Array<[Site, number, number, (c: Cell) => boolean]> = [
    ['fish', 20, 18, (c) => c.b === 1 && Math.abs((c.x0 + c.x1) / 2 - fcx) < 36], // across the quay road from the fishing boats
    ['harbour', 20, 18, (c) => c.b === 1],
    ['mission', 20, 18, () => true],
    ['customs', 20, 18, () => true],
    ['timber', 22, 18, () => true],
    ['bonded', 22, 18, (c) => c.b === 1],
    ['lorries', 20, 16, (c) => c.b === 0],
  ];
  const free = shuffle(rng, cells);
  const placed: Array<Cell & { site: Site }> = [];
  for (const [site, w, h, ok] of want) {
    const fit = (c: Cell) => c.x1 - c.x0 >= w && c.y1 - c.y0 >= h && ok(c) && placed.every((p) => Math.abs(p.a - c.a) + Math.abs(p.b - c.b) > 1);
    // (the fish market: the block nearest the fishing boats)
    const k = site === 'fish' ? free.reduce((best, c, i) => fit(c) && (best < 0 || Math.abs((c.x0 + c.x1) / 2 - fcx) < Math.abs((free[best]!.x0 + free[best]!.x1) / 2 - fcx)) ? i : best, -1) : free.findIndex(fit);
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
      case 'fish': { // the fish market: an open hall on iron columns, its front to the quay; the ice house beside it
        decor.push({ kind: 'plaza', x: c.x0, y: c.y0, w: W, h: H });
        const w = Math.min(26, W - 2);
        add({ kind: 'fishmarket', x: cx - w / 2, y: c.y1 - 14, w, h: 13, height: 7, tone: at(0, 1) }, 0.6, 0.4);
        if (H > 24) add({ kind: 'building', x: c.x0 + 1, y: c.y0 + 1, w: Math.min(12, W - 4), h: Math.min(8, H - 18), height: 5, tone: at(0, 1) }, 1, 0.4);
        scatter(int(rng, 2, 3), ['barrel', 'dumpster']);
        landmarks.push({ name: 'Fish market', at: { x: cx, y: cy } });
        break;
      }
      case 'harbour': { // the harbour master's office: stone, its clock tower to see the harbour from, the flags
        decor.push({ kind: 'plaza', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'townhall', x: cx - Math.min(18, W - 4) / 2, y: cy - 5, w: Math.min(18, W - 4), h: 10, height: 8, tone: at(0, 1) }, 1, 0.4);
        landmarks.push({ name: "Harbour master's office", at: { x: cx, y: cy } });
        break;
      }
      case 'mission': { // the seamen's mission: its chapel, the hostel behind
        decor.push({ kind: 'grass', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'church', x: cx - Math.min(18, W - 4) / 2, y: c.y1 - 11, w: Math.min(18, W - 4), h: 9, height: 9, tone: at(0, 1) }, 1, 0.4);
        add({ kind: 'building', x: c.x0 + 1, y: c.y0 + 1, w: Math.min(14, W - 4), h: Math.min(8, H - 14), height: 8, tone: at(0, 1) }, 1, 0.4);
        for (let x = c.x0 + 1.5; x < c.x1 - 1; x += at(6, 9)) add(prop('tree', x, c.y1 - 1.4, false, rng), 0.8, 0.4);
        landmarks.push({ name: "Seamen's mission", at: { x: cx, y: cy } });
        break;
      }
      case 'customs': { // the customs house: a long stone front on its forecourt, the seized goods' store behind
        decor.push({ kind: 'plaza', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'building', x: c.x0 + 1, y: c.y0 + 1, w: W - 2, h: Math.min(12, H - 6), height: 11, tone: at(0, 1) }, 1, 0.4);
        scatter(1, ['truck']);
        landmarks.push({ name: 'Customs house', at: { x: cx, y: cy } });
        break;
      }
      case 'timber': { // the timber yard: stacks of sawn timber, its open shed, the saw
        decor.push({ kind: 'dirt', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'warehouse', x: c.x0 + 1, y: c.y0 + 1, w: Math.min(16, W - 6), h: 8, height: 6, tone: at(0, 1) }, 1, 0.4);
        scatter(int(rng, 4, 6), ['logs']);
        for (let x = c.x0; x < c.x1 - 3; x += 4.5) if (!(x > cx - 5 && x < cx + 1)) add({ kind: 'fence', x, y: c.y1 + 0.6, w: 4, h: 0.3, height: 2.2, tone: 0.6 }, 0.2, 0.4);
        landmarks.push({ name: 'Timber yard', at: { x: cx, y: cy } });
        break;
      }
      case 'bonded': { // the bonded warehouse: the biggest, brick, its loading doors
        decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'warehouse', x: c.x0 + 1, y: c.y0 + 1, w: Math.min(30, W - 2), h: Math.min(18, H - 8), height: 10, tone: at(0, 1) }, 0.6, 0.4);
        scatter(int(rng, 1, 2), ['truck']);
        landmarks.push({ name: 'Bonded warehouse', at: { x: cx, y: cy } });
        break;
      }
      case 'lorries': { // the lorry park: the trucks that queued for the boats and never got on one
        decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H });
        scatter(int(rng, 3, 4), ['truck']);
        scatter(int(rng, 1, 2), ['car']);
        landmarks.push({ name: 'Lorry park', at: { x: cx, y: cy } });
        break;
      }
    }
  }

  const nearExit = (x: number, y: number, r: number) => exits.some((e) => dhypot(e.x - x, e.y - y) < r);

  // ---- the gun shops: on the dock streets, their doors on the pavement
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 600; tries++) {
    const p = pick(rng, paths), q = p.pts[int(rng, 1, p.pts.length - 2)];
    if (!q || p.kind !== 'street' || p.w !== ST) continue;
    const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!, across = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
    const side = chance(rng, 0.5) ? 1 : -1;
    // (its front on a whole unit, so the door in front of it falls in a cell clear of the wall)
    const st: Building = across
      ? { kind: 'store', x: q.x - 4.5, y: side > 0 ? Math.ceil(q.y + ST / 2 + 1.6) : Math.floor(q.y - ST / 2 - 1.6) - 7.5, w: 9, h: 7.5, height: 5, tone: 0.5 }
      : { kind: 'store', x: side > 0 ? Math.ceil(q.x + ST / 2 + 1.6) : Math.floor(q.x - ST / 2 - 1.6) - 7.5, y: q.y - 4.5, w: 7.5, h: 9, height: 5, tone: 0.5 };
    if (st.y < DR + 6 || storefronts.some((f) => dhypot(f.x - st.x, f.y - st.y) < 60) || inSite(st.x + st.w / 2, st.y + st.h / 2, 2)) continue;
    if (!add(st, 1.2, 0.6)) continue;
    const n = across ? { x: 0, y: side > 0 ? -1 : 1 } : { x: side > 0 ? -1 : 1, y: 0 };
    storefronts.push({ x: st.x, y: st.y, w: st.w, h: st.h, door: { x: st.x + st.w / 2 + n.x * (st.w / 2 + 1.3), y: st.y + st.h / 2 + n.y * (st.h / 2 + 1.3) }, facing: n });
  }

  // ---- the dock streets' buildings, wall to wall: warehouses and shipping offices down by the quay, the ship
  // chandlers, the pubs; the dockers' terraces up toward the dock road
  const hr = createRng(seed ^ 0x4e2c);
  for (const p of paths) {
    if (p.kind === 'lane') continue;
    const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!, L = dhypot(b.x - a.x, b.y - a.y), tx = (b.x - a.x) / L, ty = (b.y - a.y) / L;
    if (L < 20) continue; // (the way up to a gate)
    for (const sd of [-1, 1]) {
      const nx = -ty * sd, ny = tx * sd;
      if (p.w === QR && ny > 0) continue; // (the water side of the quay road is the quayside)
      if (p.w === DOCK && ny < 0) continue; // (the wall side of the dock road is the strip they cleared)
      let u = range(hr, 2, 6);
      while (u < L - 4) {
        const q = { x: a.x + tx * u, y: a.y + ty * u };
        const low = q.y > MY; // down by the quay
        const r = range(hr, 0, 1);
        const kind: Building['kind'] = low ? (r < 0.4 ? 'warehouse' : r < 0.7 ? 'building' : 'shop') : (r < 0.5 ? 'house' : r < 0.68 ? 'shop' : r < 0.86 ? 'building' : 'warehouse');
        const big = kind === 'warehouse';
        const front = kind === 'house' ? range(hr, 6, 7.5) : big ? range(hr, 14, 20) : range(hr, 7, 11), depth = kind === 'house' ? range(hr, 7, 8) : big ? range(hr, 11, 14) : range(hr, 7, 10);
        const off = p.w / 2 + 1.9 + depth / 2;
        const c = { x: q.x + tx * front / 2 + nx * off, y: q.y + ty * front / 2 + ny * off };
        const along = Math.abs(tx) > Math.abs(ty);
        const w = along ? front : depth, h = along ? depth : front;
        const height = kind === 'house' ? range(hr, 6, 7.5) : kind === 'warehouse' ? range(hr, 6.5, 9.5) : kind === 'shop' ? range(hr, 4.5, 6) : range(hr, 7, 11);
        const o: Building = { kind, x: c.x - w / 2, y: c.y - h / 2, w, h, height, tone: range(hr, 0, 1) };
        if (inSite(c.x, c.y, 2) || !add(o, kind === 'house' ? 0.3 : 0.4, 0.9)) { u += 1.2; continue; }
        u += front + (kind === 'house' ? range(hr, 0.3, 0.5) : chance(hr, 0.15) ? range(hr, 3.5, 6) : range(hr, 0.5, 1));
      }
    }
  }
  // the yards behind: a lean-to, a stack of pallets, the bins, a skip
  for (let y = DR + 8; y < QY - 8; y += 11) for (let x = 6; x < M - 8; x += 11) {
    const px = x + range(hr, 0, 5), py = y + range(hr, 0, 5);
    if (offRoad(px, py) < 7 || inSite(px, py, 3) || chance(hr, 0.5)) continue;
    const r = range(hr, 0, 1);
    const o = r < 0.35 ? { kind: 'building' as const, x: px - 3, y: py - 3, w: range(hr, 5, 7), h: range(hr, 5, 7), height: range(hr, 3.5, 5), tone: range(hr, 0, 1) }
      : r < 0.5 ? prop('tree', px, py, false, hr) : prop(r < 0.8 ? 'dumpster' : 'logs', px, py, chance(hr, 0.5), hr);
    add(o, 1.4, 4);
  }
  // the gun shops, if the streets gave no room: a building on a street, turned into one
  {
    const cands = obstacles.filter((o) => (o.kind === 'shop' || o.kind === 'building') && o.w >= 9 && o.h >= 7.5 && o.y > DR && o.y + o.h < SY - 1 && !inSite(o.x + o.w / 2, o.y + o.h / 2));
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

  // ---- the roads: lorries that queued for the boats, cars, a forklift's load dropped; the army's barriers at the
  // crossings below the wall, a fire in a drum, what people dropped
  const fr = createRng(seed ^ 0x4e2d);
  let cars = 0;
  for (let k = 0; k < 500 && cars < 44; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 1, p.pts.length - 2)]!;
    if (p.kind === 'lane') continue;
    const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!;
    const across = Math.abs(b.x - a.x) > Math.abs(b.y - a.y), sd = (p.w / 2 - 1.7) * (chance(fr, 0.5) ? 1 : -1);
    const roll = range(fr, 0, 1);
    const o = roll < 0.22 ? prop('truck', q.x + (across ? 0 : sd) - 1.5, q.y + (across ? sd : 0) - 4, across, fr)
      : roll < 0.26 ? prop('ambulance', q.x + (across ? 0 : sd) - 3.3, q.y + (across ? sd : 0) - 1.5, !across, fr)
      : prop(roll < 0.85 ? 'car' : 'wreck', q.x + (across ? range(fr, -2, 2) : sd) - 1.4, q.y + (across ? sd : range(fr, -2, 2)) - 1.4, across, fr);
    if (nearExit(o.x + o.w / 2, o.y + o.h / 2, 9) || overlaps(o, 1.1)) continue;
    if (storefronts.some((f) => dhypot(f.door.x - o.x - o.w / 2, f.door.y - o.y - o.h / 2) < 5)) continue;
    obstacles.push(o); cars++;
  }
  for (let k = 0, fires = 0; k < 300 && fires < 6; k++) {
    const x = range(fr, 8, M - 8), y = range(fr, DR, SY + 40);
    if (offRoad(x, y) > -0.5 || offRoad(x, y) < -2.5 || inWater(x, y)) continue;
    const o: Building = { kind: 'barrel', x: x - 0.45, y: y - 0.45, w: 0.9, h: 0.9, height: 1.3, tone: 0.8 };
    if (overlaps(o, 1.5) || nearExit(x, y, 5)) continue;
    obstacles.push(o); fires++;
  }
  for (let k = 0; k < 60; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 0, p.pts.length - 1)]!, s = range(fr, 2.5, 6);
    decor.push({ kind: chance(fr, 0.6) ? 'litter' : chance(fr, 0.5) ? 'luggage' : 'scorch', x: q.x + range(fr, -p.w / 2, p.w / 2) - s / 2, y: q.y + range(fr, -3, 3) - s / 2, w: s, h: s });
  }
  landmarks.push({ name: 'Dock road', at: { x: M / 2, y: DR } }, { name: 'Quay road', at: { x: M / 2, y: QY } });

  // ---- blocks
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const mid = { x: bx + BLOCK / 2, y: by + BLOCK / 2 };
    const district: District = inWater(mid.x, mid.y) ? 'water' : mid.y > MY ? 'industrial' : 'residential';
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  // where jobs may be: along the streets (their middle and either side), the quaysides, the quay; off buildings and out
  // of the water, away from the gates, not out at the map's edges
  const pts: Vec2[] = [];
  for (const p of paths) {
    const step = p.w > CUT ? 4 : 5;
    for (let k = 0; k < p.pts.length - 1; k++) {
      const a = p.pts[k]!, b = p.pts[k + 1]!, L = dhypot(b.x - a.x, b.y - a.y);
      if (L < 0.01) continue;
      const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
      for (let d = 0; d < L; d += step) for (const o of p.w > CUT ? [0, -2.4, 2.4] : [0]) pts.push({ x: a.x + ((b.x - a.x) * d) / L + nx * o, y: a.y + ((b.y - a.y) * d) / L + ny * o });
    }
  }
  for (let x = 16; x < M - 16; x += 5) pts.push({ x, y: SY - 2 });
  const solid = obstacles.filter((o) => o.kind === 'building' || o.kind === 'shop' || o.kind === 'store' || o.kind === 'warehouse' || o.kind === 'shed' || o.kind === 'townhall' || o.kind === 'church' || o.kind === 'fishmarket' || o.kind === 'drydock' || o.kind === 'lighthouse' || o.kind === 'leg' || o.kind === 'crane');
  const spots = pts.filter((q) => q.x > 14 && q.x < M - 14 && q.y > LINE + 10 && q.y < M - 6 && !inWater(q.x, q.y) && onPier(q.x, q.y, 0) === (q.y > SY)
    && !nearExit(q.x, q.y, 9)
    && !solid.some((o) => q.x > o.x - 3.2 && q.x < o.x + o.w + 3.2 && q.y > o.y - 3.2 && q.y < o.y + o.h + 3.2)
    && !obstacles.some((o) => o.kind === 'water' && q.x > o.x - 1.5 && q.x < o.x + o.w + 1.5 && q.y > o.y - 1.5 && q.y < o.y + o.h + 1.5));
  // where a car or a lorry is left: in the road along the streets, every so often
  const parking: ParkingSpot[] = [];
  for (const x of xs) for (let y = DR + 12; y < QY - 10; y += 22) if (!nearExit(x, y, 9) && offRoad(x, y) < -2 && Math.abs(y - MY) > 6) parking.push({ x, y, heading: Math.PI / 2 });
  for (const y of [DR, MY, QY]) for (let x = 16; x < M - 16; x += 26) if (offRoad(x, y) < -2 && xs.every((v) => Math.abs(v - x) > 8)) parking.push({ x, y, heading: 0 });

  // the ways in: a shop's door on the side toward its street
  const toStreet = (b: Building): Vec2 => {
    const sides = [{ x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];
    let best = sides[0]!, d = 1e9;
    for (const n of sides) { const v = offRoad(b.x + b.w / 2 + n.x * (b.w / 2 + 2), b.y + b.h / 2 + n.y * (b.h / 2 + 2)); if (v < d) { d = v; best = n; } }
    return best;
  };
  const interiors = carveInteriors(seed, obstacles, [...storefronts.map((f) => f.door), ...exits], { kinds: ['shop'], out: toStreet });
  return finishMap(seed, 'harbour', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts: spots, parking, paths, exits });
}
