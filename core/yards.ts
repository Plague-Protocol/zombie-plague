// The freight yards (Kessington's last chapter, content v14 on): a marshalling yard, not a street grid. Right across
// the middle, the fan of sidings: the main line straight through, the sidings either side of it, joined at each end by
// a ladder of points; trains left standing on them (boxcars, tank wagons, hoppers, container flats, a locomotive at the
// head), cut here and there where the shunters split them, so you can get between. Two level crossings over it, a
// footbridge, signal gantries. On one side of it, the container terminal: stacks of containers in rows, gantry cranes
// over them, and in the open hardstand the army's helicopter on its pad, the only way out. On the other, the depot (the
// engine shed, its turntable, the water tower), the goods sheds and the control tower; behind both, the streets of
// warehouses and terraces running out to the edge of the city. Every random choice is from the seed, and no
// trigonometry: the server rebuilds it the same.
import { createRng, chance, int, pick, range } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET } from './map';
import type { Block, Building, Decor, District, MapData, ObstacleKind, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const ST = 9; // a street
const SP = 5.2; // between two tracks
const CROSS = 8; // a level crossing's road

interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

/** A wagon's length along the track, its width, its height. */
const WAGON: Record<'boxcar' | 'tankcar' | 'hopper' | 'flatcar' | 'loco', [number, number, number]> = {
  boxcar: [9, 2.8, 3.8], tankcar: [8, 2.8, 3.4], hopper: [7, 2.8, 3.4], flatcar: [9, 2.8, 1.2], loco: [12, 3, 4.2],
};

export function generateYards(seed: number): MapData {
  const rng = createRng(seed ^ 0x7a2d);
  const at = (lo: number, hi: number) => range(rng, lo, hi);

  // ---- the yard: its tracks, the main line in the middle of them
  const N = int(rng, 12, 15), m = Math.floor(N / 2);
  const Y0 = at(116, 136), ty = (k: number) => Y0 + k * SP, YN = ty(N - 1);
  const XA = at(26, 46), XB = MAP_SIZE - at(26, 46);
  const roadN = Y0 - 14, roadS = YN + 14; // the yard road along the top, the terminal road along the bottom
  const termNorth = chance(rng, 0.5); // which side the container terminal (and the helicopter) is on

  const paths: Path[] = [];
  const segs: Seg[] = [];
  const addPath = (pts: Vec2[], w: number, kind: NonNullable<Path['kind']>) => {
    paths.push({ pts, w, track: false, kind });
    if (kind !== 'rail') for (let k = 0; k < pts.length - 1; k++) segs.push({ ax: pts[k]!.x, ay: pts[k]!.y, bx: pts[k + 1]!.x, by: pts[k + 1]!.y, half: w / 2 });
  };
  const straight = (ax: number, ay: number, bx: number, by: number, step = 7): Vec2[] => {
    const n = Math.max(2, Math.round(dhypot(bx - ax, by - ay) / step));
    return Array.from({ length: n + 1 }, (_, k) => ({ x: ax + ((bx - ax) * k) / n, y: ay + ((by - ay) * k) / n }));
  };

  const decor: Decor[] = [];
  const sidings: Array<{ y: number; x0: number; x1: number; main: boolean }> = [];
  for (let k = 0; k < N; k++) {
    const d = Math.abs(k - m) * SP, main = k === m;
    const x0 = main ? 0 : XA + d, x1 = main ? MAP_SIZE : XB - d;
    sidings.push({ y: ty(k), x0, x1, main });
    decor.push({ kind: 'rails', x: x0, y: ty(k) - 1.1, w: x1 - x0, h: 2.2 });
  }
  // the ladders of points at either end, from the main line out to the outermost sidings
  for (const [x, dir] of [[XA, 1], [XB, -1]] as const) {
    addPath([{ x, y: ty(m) }, { x: x + dir * m * SP, y: ty(0) }], 2.2, 'rail');
    addPath([{ x, y: ty(m) }, { x: x + dir * (N - 1 - m) * SP, y: ty(N - 1) }], 2.2, 'rail');
  }
  // the level crossings, and where the footbridge and the signal gantries go over
  const c1 = at(84, 122), c2 = at(196, 236);
  const crossings = [c1, c2];
  for (const c of crossings) addPath(straight(c, roadN, c, roadS), CROSS, 'street');
  const fbX = chance(rng, 0.5) ? at(140, 175) : pick(rng, [at(58, 72), at(252, 266)]);
  decor.push({ kind: 'footbridge', x: fbX - 1.5, y: Y0 - 7, w: 3, h: YN - Y0 + 14 });
  for (const gx of [at(XA + 30, XA + 44), at(XB - 44, XB - 30)]) decor.push({ kind: 'signals', x: gx - 0.5, y: Y0 - 3, w: 1, h: YN - Y0 + 6 });

  // ---- the roads either side of the yard, edge to edge
  addPath(straight(1, roadN, MAP_SIZE - 1, roadN), ST, 'street');
  addPath(straight(1, roadS, MAP_SIZE - 1, roadS), ST, 'street');

  // ---- the two sides: the big site on each (the terminal on one, the depot on the other), streets round it
  const sideN = { y0: 4, y1: roadN - ST / 2 - 2 }, sideS = { y0: roadS + ST / 2 + 2, y1: MAP_SIZE - 4 };
  const term = termNorth ? sideN : sideS, dep = termNorth ? sideS : sideN;
  const TW = at(112, 128), tx0 = at(14, MAP_SIZE - TW - 14), DW = at(64, 74), dx0 = at(14, MAP_SIZE - DW - 14);
  const sites = [
    { x0: tx0, x1: tx0 + TW, y0: term.y0, y1: term.y1, north: termNorth, kind: 'terminal' as const },
    { x0: dx0, x1: dx0 + DW, y0: dep.y0, y1: dep.y1, north: !termNorth, kind: 'depot' as const },
  ];
  const xsOf = (s: (typeof sites)[number]): number[] => {
    const out: number[] = [];
    for (let x = at(24, 44); x < MAP_SIZE - 18; x += at(50, 68)) if (x < s.x0 - 9 || x > s.x1 + 9) out.push(x);
    return out;
  };
  const sideStreets: Array<{ s: (typeof sites)[number]; xs: number[]; back: number }> = [];
  for (const s of sites) {
    const xs = xsOf(s), road = s.north ? roadN : roadS, edge = s.north ? 1 : MAP_SIZE - 1;
    for (const x of xs) addPath(straight(x, road, x, edge), ST, 'street');
    const back = (s.y0 + s.y1) / 2 + at(-6, 6); // a back street across the side, either side of the big site
    if (s.x0 > 30) addPath(straight(1, back, s.x0 - 5, back), ST, 'street');
    if (s.x1 < MAP_SIZE - 30) addPath(straight(s.x1 + 5, back, MAP_SIZE - 1, back), ST, 'street');
    sideStreets.push({ s, xs, back });
  }

  const SQ = 16, SN = Math.ceil(MAP_SIZE / SQ);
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
  const inYard = (y: number, pad = 0) => y > Y0 - 3 - pad && y < YN + 3 + pad;
  const inSite = (x: number, y: number, pad = 0) => sites.some((s) => x > s.x0 - pad && x < s.x1 + pad && y > s.y0 - pad && y < s.y1 + pad);
  const fits = (o: Building, pad = 1.6, road = 0.8) => {
    if (o.x < 2 || o.y < 2 || o.x + o.w > MAP_SIZE - 2 || o.y + o.h > MAP_SIZE - 2) return false;
    if (o.y < YN + 4 && o.y + o.h > Y0 - 4) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2], [o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h], [o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };

  // ---- the footbridge's stairs, either side of the yard
  obstacles.push({ kind: 'wall', x: fbX - 1.5, y: Y0 - 7, w: 3, h: 2.6, height: 3, tone: 0.5 }, { kind: 'wall', x: fbX - 1.5, y: YN + 4.4, w: 3, h: 2.6, height: 3, tone: 0.5 });
  landmarks.push({ name: 'Footbridge', at: { x: fbX, y: (Y0 + YN) / 2 } });

  // ---- the trains: on the sidings, a locomotive at the head now and then; cut every few wagons, and clear of the
  // level crossings and the footbridge's stairs
  const tr = createRng(seed ^ 0x7a2e);
  const kinds: Array<keyof typeof WAGON> = ['boxcar', 'tankcar', 'hopper', 'flatcar'];
  for (const sd of sidings) {
    if (sd.main || !chance(tr, 0.72)) continue;
    const main = pick(tr, kinds);
    let x = sd.x0 + range(tr, 3, 14), run = 0, cut = int(tr, 3, 5);
    if (chance(tr, 0.5)) { // a locomotive at the head
      const [L, W, H] = WAGON.loco;
      if (crossings.every((c) => x + L < c - CROSS / 2 - 3 || x > c + CROSS / 2 + 3)) { obstacles.push({ kind: 'loco', x, y: sd.y - W / 2, w: L, h: W, height: H, tone: range(tr, 0, 1) }); x += L + 0.6; run++; }
    }
    while (x < sd.x1 - 4) {
      const kind = chance(tr, 0.75) ? main : pick(tr, kinds);
      const [L, W, H] = WAGON[kind];
      if (x + L > sd.x1 - 2) break;
      const clash = crossings.find((c) => x + L > c - CROSS / 2 - 3 && x < c + CROSS / 2 + 3);
      if (clash !== undefined) { x = clash + CROSS / 2 + range(tr, 3.5, 9); run = 0; continue; }
      if (run >= cut) { x += range(tr, 3.6, 8); run = 0; cut = int(tr, 3, 5); if (chance(tr, 0.2)) break; continue; } // a cut between wagons
      const height = kind === 'flatcar' && chance(tr, 0.6) ? 3.9 : H; // a container on the flat wagon
      obstacles.push({ kind, x, y: sd.y - W / 2, w: L, h: W, height, tone: range(tr, 0, 1) });
      x += L + 0.6; run++;
    }
  }
  landmarks.push({ name: 'The yard', at: { x: MAP_SIZE / 2, y: ty(m) } }, { name: 'Level crossing', at: { x: c1, y: ty(m) } });
  for (const c of crossings) for (const [y, sx] of [[Y0 - 4.5, -1], [YN + 4.5, 1]] as const) { // the crossing's barriers, up
    obstacles.push({ kind: 'barricade', x: c + sx * (CROSS / 2 + 0.6) - 0.3, y: y - 0.3, w: 0.6, h: 0.6, height: 1.2, tone: 0.7 });
  }

  // ---- the container terminal: stacks in blocks, the gantry cranes over them, the hardstand, the army and the helicopter
  const T = sites[0]!, D = sites[1]!;
  decor.push({ kind: 'lot', x: T.x0, y: T.y0, w: T.x1 - T.x0, h: T.y1 - T.y0 });
  const padAt = { x: T.x0 + at(24, T.x1 - T.x0 - 24), y: T.north ? T.y1 - 22 : T.y0 + 22 };
  decor.push({ kind: 'helipad', x: padAt.x - 7, y: padAt.y - 7, w: 14, h: 14 });
  for (const [ox, oy, w, h] of [[-13, -13, 8, 1], [5, -13, 8, 1], [-13, 12, 8, 1], [5, 12, 8, 1]] as const) obstacles.push({ kind: 'sandbag', x: padAt.x + ox, y: padAt.y + oy, w, h, height: 1.2, tone: 0.5 });
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) obstacles.push(prop('lamp', padAt.x + sx * 15, padAt.y + sy * 15, false, rng));
  obstacles.push(prop('truck', padAt.x - 24, padAt.y - 4, false, rng), prop('tent', padAt.x + 18, padAt.y - 6, false, rng), prop('tent', padAt.x + 18, padAt.y + 2, false, rng));
  landmarks.push({ name: 'Helicopter', at: padAt }, { name: 'Container terminal', at: { x: (T.x0 + T.x1) / 2, y: (T.y0 + T.y1) / 2 } });
  const exits = [{ x: padAt.x, y: padAt.y }];
  {
    // blocks of stacks: rows of containers end to end, an aisle between blocks; none on the hardstand round the pad
    const yA = T.north ? T.y0 + 4 : padAt.y + 20, yB = T.north ? padAt.y - 20 : T.y1 - 4;
    for (let bx = T.x0 + 4; bx < T.x1 - 20; bx += 26 + 6) {
      for (let by = yA; by < yB - 8; by += 4 * 2.9 + 6) {
        const rows = Math.min(4, Math.floor((yB - by) / 2.9));
        for (let r = 0; r < rows; r++) for (let c = 0; c < 4; c++) {
          if (chance(rng, 0.1)) continue; // a gap where one was lifted out
          const tiers = int(rng, 1, 3);
          obstacles.push({ kind: 'container', x: bx + c * 6.5, y: by + r * 2.9, w: 6.2, h: 2.6, height: 2.7 * tiers, tone: range(rng, 0, 0.999) });
        }
        if (chance(rng, 0.45)) decor.push({ kind: 'gantry', x: bx - 2, y: by - 2.5, w: 30, h: rows * 2.9 + 5 });
      }
    }
  }

  // ---- the depot: the engine shed, the turntable before it, locomotives waiting, the water tower
  {
    const cx = (D.x0 + D.x1) / 2, toYard = D.north ? 1 : -1;
    const shedY = D.north ? D.y0 + 6 : D.y1 - 6 - 24;
    decor.push({ kind: 'lot', x: D.x0, y: D.y0, w: D.x1 - D.x0, h: D.y1 - D.y0 });
    obstacles.push({ kind: 'engineshed', x: cx - 16, y: shedY, w: 32, h: 24, height: 9, tone: at(0, 1), north: !D.north });
    const tt = { x: cx, y: D.north ? shedY + 24 + 16 : shedY - 16 };
    decor.push({ kind: 'turntable', x: tt.x - 9, y: tt.y - 9, w: 18, h: 18 });
    for (let k = 0; k < 4; k++) decor.push({ kind: 'rails', x: cx - 13 + k * 8 - 1.1, y: D.north ? shedY + 24 : tt.y + 9, w: 2.2, h: D.north ? tt.y - 9 - shedY - 24 : shedY - tt.y - 9 });
    decor.push(D.north ? { kind: 'rails', x: cx - 1.1, y: tt.y + 9, w: 2.2, h: D.y1 - tt.y - 9 + 4 } : { kind: 'rails', x: cx - 1.1, y: roadS + ST / 2, w: 2.2, h: tt.y - 9 - roadS - ST / 2 }); // the line out to the yard
    for (const ox of [-12, 9]) add({ kind: 'loco', x: cx + ox, y: tt.y + toYard * 14 - 1.5, w: 3, h: 12, height: 4.2, tone: at(0, 1) }, 0.6, 0.4);
    add({ kind: 'watertower', x: D.x0 + 4, y: D.north ? D.y1 - 12 : D.y0 + 4, w: 6, h: 6, height: 11, tone: 0.5 }, 1, 0.4);
    add(prop('tank', D.x1 - 12, D.north ? D.y1 - 12 : D.y0 + 4, false, rng), 1, 0.4); // the diesel tank
    for (let k = 0, n = int(rng, 6, 9); k < 60 && n > 0; k++) { // sleepers stacked, oil drums, a spare container, a wagon off its bogies
      const kind = pick(rng, ['logs', 'logs', 'barrel', 'container', 'barrel'] as const);
      const o = prop(kind, at(D.x0 + 3, D.x1 - 8), at(D.y0 + 3, D.y1 - 8), chance(rng, 0.5), rng);
      if (kind === 'barrel') o.tone = range(rng, 0, 0.45); // (not alight)
      if (Math.abs(o.x + o.w / 2 - cx) < 18 && Math.abs(o.y + o.h / 2 - tt.y) < 16) continue; // clear of the turntable and the line out
      if (Math.abs(o.x + o.w / 2 - cx) < 4) continue;
      if (add(o, 1.6, 0.6)) n--;
    }
    landmarks.push({ name: 'Engine shed', at: { x: cx, y: shedY + 12 } }, { name: 'Turntable', at: tt });
  }

  // ---- the control tower over the yard, by the yard road; the goods sheds along the roads
  const tone = at(0, 1);
  for (const towerX of [pick(rng, [c1 + 14, c2 - 22]), c1 + 14, c2 - 22, c1 - 22, c2 + 14, (c1 + c2) / 2 - 4, 20, MAP_SIZE - 28]) {
    for (const y of [roadN - ST / 2 - 10, roadS + ST / 2 + 2]) {
      if (!add({ kind: 'signalbox', x: towerX, y, w: 8, h: 8, height: 14, tone }, 1, 0.4)) continue;
      landmarks.push({ name: 'Control tower', at: { x: towerX + 4, y: y + 4 } });
      break;
    }
    if (obstacles.some((o) => o.kind === 'signalbox')) break;
  }

  // ---- the gun shops: on the side streets, their doors on the pavement
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 800; tries++) {
    const p = pick(rng, paths), q = p.pts[int(rng, 1, Math.max(1, p.pts.length - 2))];
    if (!q || p.kind !== 'street' || Math.abs(p.pts[1]!.y - p.pts[0]!.y) > 0.5 || inYard(q.y, 12) || inSite(q.x, q.y, 10)) continue;
    const side = chance(rng, 0.5) ? 1 : -1;
    const st: Building = { kind: 'store', x: q.x - 4.5, y: side > 0 ? q.y + ST / 2 + 1.6 : q.y - ST / 2 - 1.6 - 7.5, w: 9, h: 7.5, height: 5, tone: 0.5 };
    if (storefronts.some((f) => dhypot(f.x - st.x, f.y - st.y) < 60) || inSite(st.x + 4.5, st.y + 3.7, 2)) continue;
    if (!add(st, 1.2, 0.6)) continue;
    storefronts.push({ x: st.x, y: st.y, w: st.w, h: st.h, door: { x: st.x + st.w / 2, y: side > 0 ? st.y - 1.3 : st.y + st.h + 1.3 }, facing: { x: 0, y: side > 0 ? -1 : 1 } });
  }

  // ---- the streets' buildings: warehouses and goods sheds along the yard's roads, workshops, the yard's offices, a
  // pub, terraces toward the edge of the city
  const hr = createRng(seed ^ 0x7a2f);
  for (const p of paths) {
    if (p.kind !== 'street') continue;
    const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!, L = dhypot(b.x - a.x, b.y - a.y), tx = (b.x - a.x) / L, ty2 = (b.y - a.y) / L;
    const along = Math.abs(tx) > Math.abs(ty2), yardRoad = along && (Math.abs(a.y - roadN) < 1 || Math.abs(a.y - roadS) < 1);
    for (const sd of [-1, 1]) {
      const nx = -ty2 * sd, ny = tx * sd;
      let u = range(hr, 2, 6);
      while (u < L - 4) {
        const edgeward = (q: Vec2) => Math.min(q.y, MAP_SIZE - q.y) < 40;
        const q = { x: a.x + tx * u, y: a.y + ty2 * u };
        const r = range(hr, 0, 1);
        const big = (yardRoad || r < 0.4) && !edgeward(q);
        const front = big ? range(hr, 16, 26) : range(hr, 7, 11), depth = big ? range(hr, 10, 14) : range(hr, 7, 10);
        const off = p.w / 2 + 1.8 + depth / 2;
        const c = { x: q.x + tx * front / 2 + nx * off, y: q.y + ty2 * front / 2 + ny * off };
        const w = along ? front : depth, h = along ? depth : front;
        const o: Building = big ? { kind: 'warehouse', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, 6, 8.5), tone: range(hr, 0, 1) }
          : edgeward(q) && r < 0.75 ? { kind: 'house', x: c.x - Math.min(w, 8) / 2, y: c.y - Math.min(h, 8) / 2, w: Math.min(w, 8), h: Math.min(h, 8), height: range(hr, 4.5, 6), tone: range(hr, 0, 1) }
          : r < 0.7 ? { kind: 'shop', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, 4.5, 6), tone: range(hr, 0, 1) }
          : { kind: 'building', x: c.x - w / 2, y: c.y - h / 2, w, h, height: range(hr, 7, 11), tone: range(hr, 0, 1) };
        if (inSite(c.x, c.y, 3) || !add(o, 0.6, 0.9)) { u += 1.5; continue; }
        u += front + (chance(hr, 0.18) ? range(hr, 4, 8) : range(hr, 0.6, 1.4));
      }
    }
  }
  // the yards behind: lorries, skips, a tree
  for (let y = 6; y < MAP_SIZE - 8; y += 12) for (let x = 6; x < MAP_SIZE - 8; x += 12) {
    const px = x + range(hr, 0, 5), py = y + range(hr, 0, 5);
    if (offRoad(px, py) < 6 || inSite(px, py, 3) || inYard(py, 6) || chance(hr, 0.6)) continue;
    const k: ObstacleKind = pick(hr, ['truck', 'dumpster', 'tree', 'container', 'car'] as const);
    add(prop(k, px, py, chance(hr, 0.5), hr), 1.4, 3);
  }
  // the gun shops, if the streets gave no room: a shop or a building on a street, turned into one
  {
    const cands = obstacles.filter((o) => (o.kind === 'shop' || o.kind === 'building') && o.w >= 9 && o.h >= 7.5 && !inSite(o.x + o.w / 2, o.y + o.h / 2));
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

  // ---- the roads: lorries and cars left on them, a fire, what people dropped; floodlight masts along the yard
  const fr = createRng(seed ^ 0x7a30);
  for (let k = 0, n = 0; k < 400 && n < 34; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 1, Math.max(1, p.pts.length - 2))]!;
    if (p.kind !== 'street' || !q || inYard(q.y, 2)) continue;
    const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!, across = Math.abs(b.x - a.x) > Math.abs(b.y - a.y), sd = (p.w / 2 - 1.7) * (chance(fr, 0.5) ? 1 : -1);
    const o = chance(fr, 0.25) ? prop('truck', q.x + (across ? 0 : sd) - 1.5, q.y + (across ? sd : 0) - 4, across, fr)
      : prop(chance(fr, 0.75) ? 'car' : 'wreck', q.x + (across ? range(fr, -2, 2) : sd) - 1.4, q.y + (across ? sd : range(fr, -2, 2)) - 1.4, across, fr);
    if (overlaps(o, 1.1) || dhypot(o.x - padAt.x, o.y - padAt.y) < 20) continue;
    if (storefronts.some((f) => dhypot(f.door.x - o.x - o.w / 2, f.door.y - o.y - o.h / 2) < 5)) continue;
    obstacles.push(o); n++;
  }
  for (let x = at(20, 40); x < MAP_SIZE - 10; x += at(44, 60)) for (const y of [Y0 - 6.5, YN + 6.5]) {
    if (crossings.some((c) => Math.abs(c - x) < 8) || Math.abs(fbX - x) < 5) continue;
    decor.push({ kind: 'checkpoint', x, y, w: 0.4, h: 0.4 }); // a floodlight mast
  }
  for (let k = 0, fires = 0; k < 300 && fires < 7; k++) {
    const x = range(fr, 8, MAP_SIZE - 8), y = range(fr, 8, MAP_SIZE - 8);
    if (offRoad(x, y) > -0.5 || offRoad(x, y) < -2.5 || inYard(y, 4)) continue;
    const o: Building = { kind: 'barrel', x: x - 0.45, y: y - 0.45, w: 0.9, h: 0.9, height: 1.3, tone: 0.8 };
    if (overlaps(o, 1.5)) continue;
    obstacles.push(o); fires++;
  }
  for (let k = 0; k < 50; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 0, p.pts.length - 1)]!, s = range(fr, 2.5, 6);
    if (p.kind === 'rail') continue;
    decor.push({ kind: chance(fr, 0.6) ? 'litter' : 'luggage', x: q.x + range(fr, -p.w / 2, p.w / 2) - s / 2, y: q.y + range(fr, -3, 3) - s / 2, w: s, h: s });
  }
  landmarks.push({ name: 'Yard road', at: { x: MAP_SIZE / 2, y: roadN } });

  // ---- blocks
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const mid = { x: bx + BLOCK / 2, y: by + BLOCK / 2 };
    const district: District = inYard(mid.y, 6) || inSite(mid.x, mid.y) ? 'industrial' : Math.min(mid.y, MAP_SIZE - mid.y) < 40 ? 'residential' : 'industrial';
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m2) => inBlock(m2.at) && !blocks.some((b) => b.landmark === m2.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  // where jobs may be: along the streets (the level crossings among them, between the trains), off the pad
  const pts: Vec2[] = [];
  for (const p of paths) {
    if (p.kind !== 'street') continue;
    for (let k = 1; k < p.pts.length - 1; k++) { const q = p.pts[k]!; if (dhypot(q.x - padAt.x, q.y - padAt.y) > 18) pts.push(q); }
  }
  // and in the open: the terminal's hardstand beside the pad, the depot's yard, where nothing stands
  for (const [s0, n] of [[T, 10], [D, 10]] as const) for (let k = 0, got = 0; k < 200 && got < n; k++) {
    const q = { x: range(fr, s0.x0 + 4, s0.x1 - 4), y: range(fr, s0.y0 + 4, s0.y1 - 4) };
    if (dhypot(q.x - padAt.x, q.y - padAt.y) < 18 || obstacles.some((o) => q.x > o.x - 4 && q.x < o.x + o.w + 4 && q.y > o.y - 4 && q.y < o.y + o.h + 4)) continue;
    pts.push(q); got++;
  }
  const solid = obstacles.filter((o) => o.kind === 'warehouse' || o.kind === 'building' || o.kind === 'shop' || o.kind === 'house' || o.kind === 'store' || o.kind === 'signalbox' || o.kind === 'engineshed');
  const spots = pts.filter((q) => !solid.some((o) => q.x > o.x - 3.2 && q.x < o.x + o.w + 3.2 && q.y > o.y - 3.2 && q.y < o.y + o.h + 3.2));
  const parking: ParkingSpot[] = [];
  for (const x of [...sideStreets[0]!.xs, ...sideStreets[1]!.xs]) parking.push({ x, y: roadN, heading: 0 }, { x, y: roadS, heading: 0 });

  const toStreet = (b: Building): Vec2 => {
    const sides = [{ x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];
    let best = sides[0]!, d = 1e9;
    for (const n of sides) { const v = offRoad(b.x + b.w / 2 + n.x * (b.w / 2 + 2), b.y + b.h / 2 + n.y * (b.h / 2 + 2)); if (v < d) { d = v; best = n; } }
    return best;
  };
  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['shop'], out: toStreet });
  return finishMap(seed, 'yards', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts: spots, parking, paths, exits });
}
