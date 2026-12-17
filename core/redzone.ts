// The red zone (Kessington's first chapter, content v13 on): the city centre the army walled off, then lost, not a
// street grid. In the middle, Kessington Square: the town hall and its clock tower on its north side, the statue, the
// army's command post dug in round it. Off the square's corners, boulevards out to the edge of the city, plane trees
// down their middle; between them, the old streets, lined wall to wall with shops and offices four or five storeys high,
// alleys between them, yards behind. Right across the city, the army's concrete walls: one north to south, one east to
// west, cutting it into sectors. Where a wall meets a street there is a checkpoint (its barriers, a watchtower, a
// floodlight) or the wall runs straight across it; here and there the infected broke a hole through. In the sectors:
// the football ground (the field hospital on its pitch), the Common and the people who camped on it, a tower-block
// estate, the bus station, a multistorey car park, the shopping centre, St Anne's. Every random choice is from the seed,
// and no trigonometry: the server rebuilds it the same.
import { createRng, chance, int, pick, range, shuffle } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const ST = 9; // a street
const BLVD = 14; // a boulevard, its trees down the middle
const SQH = 20; // half the square
const D = 0.70711; // the boulevards run at 45 degrees

interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];
type Site = 'stadium' | 'estate' | 'common' | 'bus' | 'carpark' | 'mall' | 'hospital';

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateRedzone(seed: number): MapData {
  const rng = createRng(seed ^ 0x4ed2);
  const at = (lo: number, hi: number) => range(rng, lo, hi);
  const S = { x: MAP_SIZE / 2 + at(-22, 22), y: MAP_SIZE / 2 + at(-22, 22) };

  // ---- the streets: the four round the square, then more out to the edges, a block's width apart (no two the same)
  const lines = (c: number): number[] => {
    const out = [c - SQH - ST / 2, c + SQH + ST / 2];
    for (let v = out[0]! - at(40, 64); v > 22; v -= at(40, 64)) out.unshift(v);
    for (let v = out[out.length - 1]! + at(40, 64); v < MAP_SIZE - 22; v += at(40, 64)) out.push(v);
    return out;
  };
  const xs = lines(S.x), ys = lines(S.y);
  const xb = [0, ...xs, MAP_SIZE], yb = [0, ...ys, MAP_SIZE]; // the cells' edges, the map's edges among them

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
  // a street that stops at a crossing instead of running edge to edge, now and then (never one round the square)
  const reach = (v: number, c: number, other: number[]): [number, number] => {
    if (Math.abs(v - c) < SQH + ST || other.length < 3 || !chance(rng, 0.3)) return [1, MAP_SIZE - 1];
    const k = int(rng, 1, other.length - 2);
    return chance(rng, 0.5) ? [1, other[k]! + ST / 2] : [other[k]! - ST / 2, MAP_SIZE - 1];
  };
  for (const x of xs) { const [a, b] = reach(x, S.x, ys); addPath(straight(x, a, x, b), ST, 'street'); }
  for (const y of ys) { const [a, b] = reach(y, S.y, xs); addPath(straight(a, y, b, y), ST, 'street'); }
  // ---- the boulevards, out from the square's corners (three or four of them)
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
  const arms = corners.map(() => chance(rng, 0.8));
  if (arms.filter(Boolean).length < 3) arms[int(rng, 0, 3)] = true, arms[int(rng, 0, 3)] = true;
  if (arms.filter(Boolean).length < 2) arms[0] = arms[2] = true;
  const blvds: Vec2[][] = [];
  corners.forEach(([sx, sy], k) => {
    if (!arms[k]) return;
    const a = { x: S.x + sx * (SQH + ST / 2), y: S.y + sy * (SQH + ST / 2) };
    const t = Math.min(sx > 0 ? MAP_SIZE - 1 - a.x : a.x - 1, sy > 0 ? MAP_SIZE - 1 - a.y : a.y - 1);
    const pts = straight(a.x, a.y, a.x + sx * t, a.y + sy * t);
    addPath(pts, BLVD, 'boulevard');
    blvds.push(pts);
  });

  // where the army's walls will run: down the middle of a column of blocks, and of a row, a block or more from the square
  const mids = (b: number[], c: number) => {
    const out: number[] = [];
    for (let a = 1; a < b.length - 2; a++) if (Math.abs((b[a]! + b[a + 1]!) / 2 - c) > SQH + ST + 10) out.push(a);
    return out;
  };
  const wcol = pick(rng, mids(xb, S.x)), wrow = pick(rng, mids(yb, S.y));
  // ---- the mews: cobbled lanes through the middle of some blocks, from street to street
  for (let a = 1; a < xb.length - 2; a++) for (let b = 1; b < yb.length - 2; b++) {
    if (a === wcol || b === wrow || !chance(rng, 0.3)) continue;
    const x0 = xb[a]!, x1 = xb[a + 1]!, y0 = yb[b]!, y1 = yb[b + 1]!;
    if (Math.abs((x0 + x1) / 2 - S.x) < SQH + 2 && Math.abs((y0 + y1) / 2 - S.y) < SQH + 2) continue;
    if (x1 - x0 > y1 - y0) { const x = (x0 + x1) / 2 + at(-4, 4); addPath(straight(x, y0, x, y1), 5, 'lane'); }
    else { const y = (y0 + y1) / 2 + at(-4, 4); addPath(straight(x0, y, x1, y), 5, 'lane'); }
  }

  const SQ = 16, SN = Math.ceil(MAP_SIZE / SQ);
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
  const inSquare = (x: number, y: number, pad = 0) => Math.abs(x - S.x) < SQH + pad && Math.abs(y - S.y) < SQH + pad;
  const fits = (o: Building, pad = 1.6, road = 0.8) => {
    if (o.x < 2 || o.y < 2 || o.x + o.w > MAP_SIZE - 2 || o.y + o.h > MAP_SIZE - 2) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2], [o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h], [o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };

  // ---- the square: paved, the town hall across its north side, the statue, the command post dug in round it
  decor.push({ kind: 'plaza', x: S.x - SQH, y: S.y - SQH, w: SQH * 2, h: SQH * 2 });
  obstacles.push({ kind: 'townhall', x: S.x - 12, y: S.y - SQH + 1, w: 24, h: 11, height: 9, tone: at(0, 1) });
  obstacles.push({ kind: 'statue', x: S.x - 1.2, y: S.y + 1.8, w: 2.4, h: 2.4, height: 5, tone: at(0, 1) });
  for (const [x, y, w, h] of [[S.x - 7, S.y + 7, 5, 1], [S.x + 2, S.y + 7, 5, 1], [S.x - 8, S.y - 3, 1, 5], [S.x + 7, S.y - 3, 1, 5]] as const) obstacles.push({ kind: 'sandbag', x, y, w, h, height: 1.2, tone: 0.5 });
  obstacles.push(prop('tent', S.x - 15, S.y + 4, false, rng), prop('tent', S.x + 11, S.y + 4, false, rng));
  obstacles.push(prop('truck', S.x + 12, S.y + 10.5, true, rng));
  for (const [sx, sy] of corners) obstacles.push(prop('lamp', S.x + sx * (SQH - 1.5), S.y + sy * (SQH - 1.5), false, rng));
  for (const ox of [-16, -8, 8, 16]) obstacles.push(prop('tree', S.x + ox, S.y + SQH - 2.5, false, rng));
  decor.push({ kind: 'checkpoint', x: S.x - 9, y: S.y + 9, w: 0.4, h: 0.4 });
  decor.push({ kind: 'litter', x: S.x - 6, y: S.y + 9, w: 12, h: 6 }, { kind: 'luggage', x: S.x - 14, y: S.y + 12, w: 8, h: 5 });
  landmarks.push({ name: 'Town hall', at: { x: S.x, y: S.y - SQH + 6 } }, { name: 'Kessington Square', at: { x: S.x, y: S.y + 8 } }, { name: 'Kessington Command', at: { x: S.x + 12, y: S.y + 6 } });

  // ---- the army's walls: one north to south, one east to west, a block in from the square; checkpoints where they
  // cross the streets (or the wall straight across), a hole broken through here and there
  const WX = (xb[wcol]! + xb[wcol + 1]!) / 2, WY = (yb[wrow]! + yb[wrow + 1]!) / 2;
  const walls: Array<{ vert: boolean; at: number }> = [{ vert: true, at: WX }, { vert: false, at: WY }];
  const nearWall = (x: number, y: number, pad: number) => Math.abs(x - WX) < pad || Math.abs(y - WY) < pad;
  const checkpoints: Vec2[] = [];
  for (const wall of walls) {
    const P = (u: number, o = 0): Vec2 => (wall.vert ? { x: wall.at + o, y: u } : { x: u, y: wall.at + o });
    // where the wall meets a street: the stretches of it that lie on one
    const cross: Array<[number, number]> = [];
    let open = -1;
    for (let u = 2; u <= MAP_SIZE - 2; u += 0.5) {
      const p = P(u), on = offRoad(p.x, p.y) < 0.6;
      if (on && open < 0) open = u;
      if (!on && open >= 0) { cross.push([open, u]); open = -1; }
    }
    if (open >= 0) cross.push([open, MAP_SIZE - 2]);
    const sealed = cross.map(() => chance(rng, 0.3));
    for (let k = 0; sealed.filter((s) => !s).length < Math.min(3, cross.length) && k < cross.length; k++) sealed[k] = false;
    // the holes: a stretch between streets, well clear of them
    const breaches: number[] = [];
    for (let k = 0, want = int(rng, 1, 2); k < 40 && breaches.length < want; k++) {
      const u = at(14, MAP_SIZE - 14);
      if (cross.some(([a, b]) => u > a - 9 && u < b + 9) || breaches.some((v) => Math.abs(v - u) < 30) || Math.abs(u - (wall.vert ? WY : WX)) < 8) continue;
      breaches.push(u);
    }
    const other = wall.vert ? WY : WX; // where the other wall crosses it: the watchtower there
    const blocked = (u0: number, u1: number) => cross.some(([a, b], k) => !sealed[k] && u1 > a - 0.4 && u0 < b + 0.4) || breaches.some((v) => u1 > v - 2.8 && u0 < v + 2.8) || (u1 > other - 1.9 && u0 < other + 1.9);
    for (let u = 2; u < MAP_SIZE - 2.5;) {
      let len = Math.min(8, MAP_SIZE - 2 - u);
      while (len > 0.8 && blocked(u, u + len)) len -= 0.4;
      if (len <= 0.8) { u += 0.4; continue; }
      const p = P(u);
      obstacles.push(wall.vert ? { kind: 'twall', x: p.x - 0.6, y: u, w: 1.2, h: len, height: 3.8, tone: at(0, 1) } : { kind: 'twall', x: u, y: p.y - 0.6, w: len, h: 1.2, height: 3.8, tone: at(0, 1) });
      u += len + 0.15;
    }
    for (const v of breaches) { // a section pushed over, its rubble, what came through
      const p = P(v);
      decor.push({ kind: 'rubble', x: p.x - 3.5, y: p.y - 3.5, w: 7, h: 7 });
      obstacles.push(wall.vert ? { kind: 'twall', x: p.x + 1.4, y: v - 2, w: 3.6, h: 1.2, height: 0.9, tone: at(0, 1) } : { kind: 'twall', x: v - 2, y: p.y + 1.4, w: 1.2, h: 3.6, height: 0.9, tone: at(0, 1) });
      landmarks.push({ name: 'Breach', at: p });
    }
    cross.forEach(([a, b], k) => {
      const mid = (a + b) / 2, p = P(mid);
      if (sealed[k]) { // the wall across the street, jersey barriers before it, a car rammed into them
        for (const o of [-2.4, 2.4]) for (let u = a + 0.3; u < b - 3.8; u += 4.2) { const q = P(u, o); obstacles.push(wall.vert ? { kind: 'barricade', x: q.x - 0.3, y: u, w: 0.6, h: 4, height: 1.2, tone: 0.7 } : { kind: 'barricade', x: u, y: q.y - 0.3, w: 4, h: 0.6, height: 1.2, tone: 0.7 }); }
        decor.push({ kind: 'scorch', x: p.x - 3, y: p.y - 3, w: 6, h: 6 });
        return;
      }
      // a checkpoint: a chicane of barriers each side, the watchtower and the floodlight at the kerb, sandbags
      if (b - a > 7) {
        const q1 = P(a + 0.4, -3.2), q2 = P(b - 4.4, 3.2);
        for (const q of [q1, q2]) obstacles.push(wall.vert ? { kind: 'barricade', x: q.x - 0.3, y: q.y, w: 0.6, h: 4, height: 1.2, tone: 0.7 } : { kind: 'barricade', x: q.x, y: q.y - 0.3, w: 4, h: 0.6, height: 1.2, tone: 0.7 });
      }
      const side = P(b + 2.6, -2.6), lamp = P(a - 1.4, 2.4);
      const tower: Building = { kind: 'lookout', x: side.x - 1.6, y: side.y - 1.6, w: 3.2, h: 3.2, height: 8, tone: 0.2 };
      if (!overlaps(tower, 0.3)) obstacles.push(tower);
      decor.push({ kind: 'checkpoint', x: lamp.x, y: lamp.y, w: 0.4, h: 0.4 });
      decor.push({ kind: chance(rng, 0.5) ? 'litter' : 'luggage', x: p.x - 4, y: p.y - 4, w: 8, h: 8 });
      checkpoints.push(p);
    });
  }
  obstacles.push({ kind: 'lookout', x: WX - 1.6, y: WY - 1.6, w: 3.2, h: 3.2, height: 9, tone: 0.2 });
  if (checkpoints.length) landmarks.push({ name: 'Checkpoint', at: checkpoints[0]! });
  landmarks.push({ name: 'The wall', at: { x: WX, y: WY } });

  // ---- the places, each in a block of its own between the streets (none where a wall or a boulevard runs)
  interface Cell { x0: number; y0: number; x1: number; y1: number; a: number; b: number }
  const cells: Cell[] = [];
  for (let a = 0; a < xb.length - 1; a++) for (let b = 0; b < yb.length - 1; b++) {
    if (a === wcol || b === wrow) continue;
    const x0 = xb[a]! + (a > 0 ? ST / 2 + 2 : 3), x1 = xb[a + 1]! - (a + 1 < xb.length - 1 ? ST / 2 + 2 : 3);
    const y0 = yb[b]! + (b > 0 ? ST / 2 + 2 : 3), y1 = yb[b + 1]! - (b + 1 < yb.length - 1 ? ST / 2 + 2 : 3);
    if (inSquare((x0 + x1) / 2, (y0 + y1) / 2)) continue;
    let cut = false;
    for (let u = 0; u <= 1 && !cut; u += 0.25) for (let v = 0; v <= 1 && !cut; v += 0.25) cut = offRoad(x0 + (x1 - x0) * u, y0 + (y1 - y0) * v) < 0;
    if (!cut) cells.push({ x0, y0, x1, y1, a, b });
  }
  const want: Array<[Site, number, number]> = [['stadium', 34, 28], ['common', 26, 26], ['estate', 26, 24], ['mall', 30, 22], ['bus', 26, 22], ['carpark', 24, 18], ['hospital', 24, 20]];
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
      case 'stadium': { // the football ground: stands round the pitch, open at the corners; the field hospital on the grass
        const pw = Math.min(30, W - 12), ph = Math.min(20, H - 12), px = cx - pw / 2, py = cy - ph / 2;
        decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H }, { kind: 'pitch', x: px, y: py, w: pw, h: ph });
        add({ kind: 'stand', x: px + 2, y: py - 5.2, w: pw - 4, h: 4.4, height: 4.2, tone: at(0, 1) }, 0.5, 0.4);
        add({ kind: 'stand', x: px + 2, y: py + ph + 0.8, w: pw - 4, h: 4.4, height: 4.2, tone: at(0, 1), north: true }, 0.5, 0.4);
        add({ kind: 'stand', x: px - 5.2, y: py + 2, w: 4.4, h: ph - 4, height: 4.2, tone: at(0, 1) }, 0.5, 0.4);
        add({ kind: 'stand', x: px + pw + 0.8, y: py + 2, w: 4.4, h: ph - 4, height: 4.2, tone: at(0, 1), north: true }, 0.5, 0.4);
        for (let k = 0; k < 4; k++) obstacles.push(prop('tent', px + 3 + k * ((pw - 9) / 3), cy - 1.8, false, rng));
        for (const [sx, sy] of corners) obstacles.push(prop('lamp', cx + sx * (pw / 2 + 3), cy + sy * (ph / 2 + 3), false, rng));
        add(prop('ambulance', px + 2, py + ph - 4, false, rng), 0.8, 0.4);
        landmarks.push({ name: 'Kessington Park', at: { x: cx, y: cy } }, { name: 'Field hospital', at: { x: cx, y: cy + 3 } });
        break;
      }
      case 'common': { // the Common: grass, old trees round it, the bandstand; the tents of the people who camped there
        decor.push({ kind: 'grass', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'bandstand', x: cx - 2.6, y: cy - 2.6, w: 5.2, h: 5.2, height: 4.6, tone: 0.5 }, 1, 0.4);
        for (let x = c.x0 + 1.5; x < c.x1 - 1; x += at(6, 9)) for (const y of [c.y0 + 1.2, c.y1 - 2.2]) add(prop('tree', x, y, false, rng), 1, 0.4);
        scatter(int(rng, 7, 11), ['tent', 'tent', 'tent', 'bench'], 1.6);
        decor.push({ kind: 'litter', x: cx - 8, y: cy + 3, w: 16, h: 8 });
        landmarks.push({ name: 'Kessington Common', at: { x: cx, y: cy } });
        break;
      }
      case 'estate': { // the estate: two or three slab blocks, a car park between them
        decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H });
        const n = W > 36 ? 3 : 2, sw = Math.min(11, (W - 4 * (n - 1)) / n);
        for (let k = 0; k < n; k++) add({ kind: 'tower', x: c.x0 + 1 + k * (sw + 4), y: c.y0 + 1, w: sw - 1, h: Math.min(H - 9, 18), height: at(28, 38), tone: at(0, 1) }, 1, 0.4);
        scatter(int(rng, 2, 4), ['car', 'dumpster']);
        landmarks.push({ name: 'Albion estate', at: { x: cx, y: cy } });
        break;
      }
      case 'mall': { // the shopping centre: one big box, its car park, the trolleys across it
        decor.push({ kind: 'plaza', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'building', x: cx - Math.min(W - 4, 30) / 2, y: c.y0 + 1, w: Math.min(W - 4, 30), h: Math.min(H - 8, 18), height: 9, tone: at(0, 1) }, 1, 0.4);
        scatter(int(rng, 2, 4), ['car', 'wreck', 'dumpster']);
        landmarks.push({ name: 'Kessington Centre', at: { x: cx, y: cy } });
        break;
      }
      case 'bus': { // the bus station: the buses still in their bays, the office, the shelter
        decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'shop', x: c.x0 + 1, y: c.y0 + 1, w: Math.min(16, W - 6), h: 6, height: 4.5, tone: at(0, 1) }, 1, 0.4);
        for (let k = 0, x = c.x0 + 2; k < 4 && x < c.x1 - 4; k++, x += 5.5) if (chance(rng, 0.8)) add({ kind: 'bus', x, y: c.y1 - 11, w: 3, h: 10, height: 3, tone: at(0, 1) }, 0.6, 0.4);
        landmarks.push({ name: 'Bus station', at: { x: cx, y: cy } });
        break;
      }
      case 'carpark': { // the multistorey: open decks on columns, a ramp, the cars people never came back for
        decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'carpark', x: cx - Math.min(W - 4, 24) / 2, y: cy - Math.min(H - 4, 16) / 2, w: Math.min(W - 4, 24), h: Math.min(H - 4, 16), height: 10, tone: at(0, 1) }, 1, 0.4);
        scatter(int(rng, 1, 3), ['car']);
        landmarks.push({ name: 'Multistorey', at: { x: cx, y: cy } });
        break;
      }
      case 'hospital': { // St Anne's: given up, the ambulances at the doors
        decor.push({ kind: 'lot', x: c.x0, y: c.y0, w: W, h: H });
        add({ kind: 'hospital', x: cx - 10, y: c.y0 + 1, w: Math.min(20, W - 4), h: 11, height: 11, tone: at(0, 1) }, 1, 0.4);
        scatter(int(rng, 1, 2), ['ambulance']);
        landmarks.push({ name: "St Anne's", at: { x: cx, y: cy } });
        break;
      }
    }
  }

  // ---- the gun shops: on the streets, their doors on the pavement
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 600; tries++) {
    const p = pick(rng, paths), q = p.pts[int(rng, 1, p.pts.length - 2)];
    if (!q || p.kind !== 'street' || inSquare(q.x, q.y, 6)) continue;
    const vert = Math.abs(p.pts[1]!.x - p.pts[0]!.x) < 0.5;
    if (vert) continue; // (a store's door is on its north or south face)
    const side = chance(rng, 0.5) ? 1 : -1;
    const st: Building = { kind: 'store', x: q.x - 4.5, y: side > 0 ? q.y + ST / 2 + 1.6 : q.y - ST / 2 - 1.6 - 7.5, w: 9, h: 7.5, height: 5, tone: 0.5 };
    if (storefronts.some((f) => dhypot(f.x - st.x, f.y - st.y) < 60) || inSite(st.x + 4.5, st.y + 3.7, 2) || nearWall(st.x + 4.5, st.y + 3.7, 9)) continue;
    if (!add(st, 1.2, 0.6)) continue;
    storefronts.push({ x: st.x, y: st.y, w: st.w, h: st.h, door: { x: st.x + st.w / 2, y: side > 0 ? st.y - 1.3 : st.y + st.h + 1.3 }, facing: { x: 0, y: side > 0 ? -1 : 1 } });
  }

  // ---- the streets' buildings, wall to wall: offices over shops mostly, a shop on its own, a row of townhouses, a
  // tower near the square; an alley now and then between them
  const hr = createRng(seed ^ 0x4ed3);
  for (const p of paths) {
    const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!, L = dhypot(b.x - a.x, b.y - a.y), tx = (b.x - a.x) / L, ty = (b.y - a.y) / L;
    const diag = Math.abs(tx) > 0.3 && Math.abs(ty) > 0.3;
    for (const sd of [-1, 1]) {
      const nx = -ty * sd, ny = tx * sd;
      let u = range(hr, 2, 6);
      while (u < L - 4) {
        const front = diag ? range(hr, 6, 7.5) : range(hr, 7, 11), depth = diag ? front : range(hr, 7, 10.5), r = range(hr, 0, 1);
        const q = { x: a.x + tx * (u + front / 2), y: a.y + ty * (u + front / 2) };
        const off = p.w / 2 + 1.8 + (diag ? front * 0.72 : depth / 2);
        const c = { x: q.x + nx * off, y: q.y + ny * off };
        const along = Math.abs(tx) > Math.abs(ty);
        const w = diag ? front : along ? front : depth, h = diag ? front : along ? depth : front;
        const near = dhypot(c.x - S.x, c.y - S.y) < 110;
        const o: Building = r < (near ? 0.5 : 0.36) ? { kind: 'building', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, near ? 8.5 : 7.5, near ? 13 : 11), tone: range(hr, 0, 1) }
          : r < 0.62 ? { kind: 'shop', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, 4.5, 6), tone: range(hr, 0, 1) }
          : r < 0.9 ? { kind: 'house', x: c.x - Math.min(w, 8) / 2, y: c.y - Math.min(h, 8) / 2, w: Math.min(w, 8), h: Math.min(h, 8), height: range(hr, 5, 6.5), tone: range(hr, 0, 1) }
          : near && r < 0.95 ? { kind: 'tower', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, 18, 28), tone: range(hr, 0, 1) }
          : { kind: 'building', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, 7, 10), tone: range(hr, 0, 1) };
        if (inSquare(c.x, c.y, 4) || inSite(c.x, c.y, 2) || !add(o, 0.4, 0.9)) { u += 1.2; continue; }
        u += front + (chance(hr, 0.12) ? range(hr, 3.5, 6) : range(hr, 0.5, 1));
      }
    }
  }
  // the yards behind: a mews house, a tree, the bins
  for (let y = 6; y < MAP_SIZE - 8; y += 11) for (let x = 6; x < MAP_SIZE - 8; x += 11) {
    const px = x + range(hr, 0, 5), py = y + range(hr, 0, 5);
    if (offRoad(px, py) < 7 || inSite(px, py, 3) || inSquare(px, py, 4) || chance(hr, 0.55)) continue;
    const r = range(hr, 0, 1);
    const o = r < 0.35 ? { kind: 'house' as const, x: px - 3, y: py - 3, w: range(hr, 5, 7), h: range(hr, 5, 7), height: range(hr, 3.5, 5), tone: range(hr, 0, 1) }
      : r < 0.7 ? prop('tree', px, py, false, hr) : prop(chance(hr, 0.5) ? 'dumpster' : 'car', px, py, chance(hr, 0.5), hr);
    add(o, 1.4, 4);
  }
  // the gun shops, if the streets gave no room: a building on a street, turned into one
  {
    const cands = obstacles.filter((o) => (o.kind === 'shop' || o.kind === 'building') && o.w >= 9 && o.h >= 7.5 && !inSquare(o.x, o.y, 6) && !inSite(o.x + o.w / 2, o.y + o.h / 2));
    for (const o of cands) {
      if (storefronts.length >= STORE_COUNT) break;
      if (storefronts.some((f) => dhypot(f.x - o.x, f.y - o.y) < 45)) continue;
      const sd = [{ x: 0, y: 1 }, { x: 0, y: -1 }].find((n) => offRoad(o.x + o.w / 2, o.y + o.h / 2 + n.y * (o.h / 2 + 1.3)) < 2.5);
      if (!sd) continue;
      if (sd.y > 0) o.y += o.h - 7.5;
      o.x += (o.w - 9) / 2; o.w = 9; o.h = 7.5;
      o.kind = 'store'; o.height = 5; o.tone = 0.5;
      storefronts.push({ x: o.x, y: o.y, w: o.w, h: o.h, door: { x: o.x + o.w / 2, y: o.y + o.h / 2 + sd.y * (o.h / 2 + 1.3) }, facing: { x: sd.x, y: sd.y } });
    }
  }

  // ---- the streets: the boulevards' plane trees and lamps; the cars people left when the army closed the roads, army
  // trucks, ambulances; barriers, a fire in a bin, what people dropped
  const fr = createRng(seed ^ 0x4ed4);
  for (const pts of blvds) for (let k = 1; k < pts.length - 1; k++) {
    const q = pts[k]!;
    if (inSquare(q.x, q.y, 4) || nearWall(q.x, q.y, 6)) continue;
    if (k % 2) obstacles.push(prop('tree', q.x - 0.45, q.y - 0.45, false, fr));
    else for (const sd of [-1, 1]) { const o = prop('lamp', q.x + sd * (BLVD / 2 + 0.9) * D - 0.2, q.y - sd * (BLVD / 2 + 0.9) * D - 0.2, false, fr); if (!overlaps(o, 0.4)) obstacles.push(o); }
  }
  let cars = 0;
  for (let k = 0; k < 500 && cars < 56; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 1, p.pts.length - 2)]!;
    if (p.kind === 'lane') continue; // (nothing parked in the mews: room to get through)
    const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!;
    if (Math.abs(b.x - a.x) > 1 && Math.abs(b.y - a.y) > 1) { // a boulevard: in a lane, square on, nose to tail
      const sd = chance(fr, 0.5) ? 1 : -1, o = prop(chance(fr, 0.8) ? 'car' : 'wreck', q.x + sd * 3.4 * D - 1.4, q.y - sd * 3.4 * D - 3.2, false, fr);
      if (inSquare(q.x, q.y, 6) || nearWall(q.x, q.y, 7) || overlaps(o, 0.8)) continue;
      obstacles.push(o); cars++;
      continue;
    }
    const across = Math.abs(b.x - a.x) > Math.abs(b.y - a.y), sd = (p.w / 2 - 1.7) * (chance(fr, 0.5) ? 1 : -1);
    const roll = range(fr, 0, 1);
    const o = roll < 0.08 ? prop('truck', q.x + (across ? 0 : sd) - 1.5, q.y + (across ? sd : 0) - 4, across, fr)
      : roll < 0.12 ? prop('ambulance', q.x + (across ? 0 : sd) - 3.3, q.y + (across ? sd : 0) - 1.5, !across, fr)
      : prop(roll < 0.8 ? 'car' : 'wreck', q.x + (across ? range(fr, -2, 2) : sd) - 1.4, q.y + (across ? sd : range(fr, -2, 2)) - 1.4, across, fr);
    if (inSquare(o.x, o.y, 3) || nearWall(o.x + o.w / 2, o.y + o.h / 2, 7) || overlaps(o, 1.1)) continue;
    if (storefronts.some((f) => dhypot(f.door.x - o.x - o.w / 2, f.door.y - o.y - o.h / 2) < 5)) continue;
    obstacles.push(o); cars++;
  }
  for (let k = 0, n = 0; k < 200 && n < 6; k++) { // a roadblock at a crossroads the army gave up
    const x = pick(fr, xs), y = pick(fr, ys);
    if (inSquare(x, y, 10) || nearWall(x, y, 12)) continue;
    const o: Building = chance(fr, 0.5) ? { kind: 'barricade', x: x - 2, y: y + range(fr, -3.5, 2.5), w: 4, h: 0.6, height: 1.2, tone: 0.7 } : { kind: 'sandbag', x: x + range(fr, -3.5, 0.5), y: y - 2, w: 1, h: 4, height: 1.2, tone: 0.5 };
    if (!overlaps(o, 1.5)) { obstacles.push(o); n++; }
  }
  for (let k = 0, fires = 0; k < 300 && fires < 6; k++) {
    const x = range(fr, 8, MAP_SIZE - 8), y = range(fr, 8, MAP_SIZE - 8);
    if (offRoad(x, y) > -0.5 || offRoad(x, y) < -2.5 || inSquare(x, y, 2)) continue;
    const o: Building = { kind: 'barrel', x: x - 0.45, y: y - 0.45, w: 0.9, h: 0.9, height: 1.3, tone: 0.8 };
    if (overlaps(o, 1.5)) continue;
    obstacles.push(o); fires++;
  }
  for (let k = 0; k < 60; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 0, p.pts.length - 1)]!, s = range(fr, 2.5, 6);
    decor.push({ kind: chance(fr, 0.55) ? 'litter' : chance(fr, 0.6) ? 'luggage' : 'scorch', x: q.x + range(fr, -p.w / 2, p.w / 2) - s / 2, y: q.y + range(fr, -3, 3) - s / 2, w: s, h: s });
  }
  if (blvds[0]) landmarks.push({ name: 'The boulevard', at: blvds[0][Math.floor(blvds[0].length / 2)]! });

  // ---- blocks
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const mid = { x: bx + BLOCK / 2, y: by + BLOCK / 2 };
    const district: District = placed.some((c) => c.site === 'common' && inBlock({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 })) ? 'park' : dhypot(mid.x - S.x, mid.y - S.y) < 100 ? 'downtown' : 'residential';
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  // where jobs and the way out may be: along the streets (not the boulevards or the mews), off the walls
  const pts: Vec2[] = [];
  for (const p of paths) for (let k = 1; k < p.pts.length - 1; k += 2) {
    const q = p.pts[k]!;
    if (p.kind === 'lane' || p.kind === 'boulevard') continue; // (too narrow for a job's props; the boulevards' trees in the way)
    if (nearWall(q.x, q.y, 7) || inSquare(q.x, q.y, 2)) continue;
    pts.push(q);
  }
  pts.push({ x: S.x - 10, y: S.y + 14 }, { x: S.x + 6, y: S.y + 14 });
  const parking: ParkingSpot[] = [];
  for (let k = 0; k < xs.length; k += 2) for (let m = 0; m < ys.length; m += 2) if (!nearWall(xs[k]!, ys[m]!, 8) && !inSquare(xs[k]!, ys[m]!, 6)) parking.push({ x: xs[k]!, y: ys[m]!, heading: 0 });

  // the ways in: a shop's door on the side toward its street
  const toStreet = (b: Building): Vec2 => {
    const sides = [{ x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];
    let best = sides[0]!, d = 1e9;
    for (const n of sides) { const v = offRoad(b.x + b.w / 2 + n.x * (b.w / 2 + 2), b.y + b.h / 2 + n.y * (b.h / 2 + 2)); if (v < d) { d = v; best = n; } }
    return best;
  };
  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['shop'], out: toStreet });
  return finishMap(seed, 'redzone', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts, parking, paths });
}
