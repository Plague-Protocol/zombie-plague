// Redwater Research (Redwater's last chapter, content v17 on): the research campus where the cure was made, not a
// street grid. A security fence round it in the pines, three storeys of wire with a gate on the access road and a
// service gate, holes cut and driven through it since; a patrol track round the outside. Inside, the ring road, and in
// the middle the quad: lawns crossed by paved walks, the main building across its north side, lab blocks down the others,
// the isolation ward, the canteen. Between the ring road and the fence: the car parks, the utility yard (tanks, the
// boiler house's chimney, the water tower), the security office by the gate, and in one corner the army's landing
// ground behind its sandbags, the pad where the helicopter comes down: the only way out. Outside the gate, the staff
// houses down the access road. Every random choice is from the seed, and no trigonometry: the server rebuilds it the
// same.
import { createRng, chance, int, pick, range } from './rng';
import { datan2, dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const RING = 9; // the campus ring road
const ACCESS = 9; // the access road in from the south
const TRACK = 6; // the patrol track round the outside of the fence
const WALK = 4; // a paved walk across the quad
const TREE_STEP = 4.6;
const FENCE = 3.2; // the fence's height

interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

/** Corner-cutting smoothing of a closed ring of points (each pass doubles them). */
function smoothRing(pts: Vec2[], passes: number): Vec2[] {
  let r = pts;
  for (let p = 0; p < passes; p++) {
    const out: Vec2[] = [];
    for (let k = 0; k < r.length; k++) {
      const a = r[k]!, b = r[(k + 1) % r.length]!;
      out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    r = out;
  }
  return r;
}

export function generateResearch(seed: number): MapData {
  const rng = createRng(seed ^ 0x7e5c);
  const at = (lo: number, hi: number) => range(rng, lo, hi);

  // ---- the fence's line, and the ring road inside it
  const F = { x0: at(26, 32), y0: at(18, 24), x1: MAP_SIZE - at(26, 32), y1: MAP_SIZE - at(72, 80) }; // (room for the staff houses below)
  const GAP = 36; // between the fence and the ring road: the car parks, the yard, the landing ground
  const I = { x0: F.x0 + GAP, y0: F.y0 + GAP, x1: F.x1 - GAP, y1: F.y1 - GAP }; // the ring road's line
  const gx = (F.x0 + F.x1) / 2 + at(-30, 30); // the main gate, on the south side
  const westService = chance(rng, 0.5); // the service gate, on the west side or the east
  const sy = (F.y0 + F.y1) / 2 + at(-25, 25);

  const paths: Path[] = [];
  const segs: Seg[] = [];
  const addSeg = (ax: number, ay: number, bx: number, by: number, half: number) => segs.push({ ax, ay, bx, by, half });
  const addPath = (pts: Vec2[], w: number, kind: Path['kind'], track = false) => {
    paths.push(kind ? { pts, w, track, kind } : { pts, w, track });
    for (let k = 0; k < pts.length - 1; k++) addSeg(pts[k]!.x, pts[k]!.y, pts[k + 1]!.x, pts[k + 1]!.y, w / 2);
  };

  // the ring road: a rectangle with its corners rounded
  const ring = smoothRing([
    { x: I.x0, y: I.y0 }, { x: (I.x0 + I.x1) / 2, y: I.y0 }, { x: I.x1, y: I.y0 }, { x: I.x1, y: (I.y0 + I.y1) / 2 },
    { x: I.x1, y: I.y1 }, { x: gx, y: I.y1 }, { x: I.x0, y: I.y1 }, { x: I.x0, y: (I.y0 + I.y1) / 2 },
  ], 2);
  addPath([...ring, ring[0]!], RING, 'drive');
  // the access road: from the south edge, through the gate, up to the ring road
  addPath([{ x: gx, y: MAP_SIZE - 1 }, { x: gx, y: F.y1 }, { x: gx, y: I.y1 }], ACCESS, 'road');
  // the service road: through the service gate, out to the patrol track
  const svcX = westService ? F.x0 : F.x1, svcIn = westService ? I.x0 : I.x1;
  addPath([{ x: svcIn, y: sy }, { x: svcX + (westService ? -14 : 14), y: sy }], 7, 'drive');
  // the patrol track round the outside of the fence, 12 out from it, its corners cut short
  const P = { x0: Math.max(8, F.x0 - 12), y0: Math.max(8, F.y0 - 12), x1: Math.min(MAP_SIZE - 8, F.x1 + 12), y1: F.y1 + 12 }, CH = 10;
  const track = [
    { x: P.x0 + CH, y: P.y0 }, { x: (P.x0 + P.x1) / 2 + at(-20, 20), y: P.y0 + at(-2, 2) }, { x: P.x1 - CH, y: P.y0 }, { x: P.x1, y: P.y0 + CH },
    { x: P.x1 + at(-2, 2), y: (P.y0 + P.y1) / 2 + at(-20, 20) }, { x: P.x1, y: P.y1 - CH }, { x: P.x1 - CH, y: P.y1 }, { x: (P.x0 + P.x1) / 2 + at(-20, 20), y: P.y1 + at(-2, 2) },
    { x: P.x0 + CH, y: P.y1 }, { x: P.x0, y: P.y1 - CH }, { x: P.x0 + at(-2, 2), y: (P.y0 + P.y1) / 2 + at(-20, 20) }, { x: P.x0, y: P.y0 + CH },
  ];
  addPath([...track, track[0]!], TRACK, 'dirt');

  // ---- the quad in the middle: its lawn, the walks across it (a cross, and one to the main gate's road)
  const Q = { x0: I.x0 + 44, y0: I.y0 + 44, x1: I.x1 - 44, y1: I.y1 - 30 };
  const qc = { x: (Q.x0 + Q.x1) / 2 + at(-6, 6), y: (Q.y0 + Q.y1) / 2 + at(-4, 4) };
  addPath([{ x: Q.x0 - 1, y: qc.y }, { x: Q.x1 + 1, y: qc.y }], WALK, 'lane');
  addPath([{ x: qc.x, y: Q.y0 - 1 }, { x: qc.x, y: Q.y1 + 1 }], WALK, 'lane');
  addPath([{ x: qc.x, y: Q.y1 + 1 }, { x: gx, y: I.y1 }], WALK, 'lane');
  // walks from the quad's corners out to the ring road, between the buildings
  for (const [cx, cy, rx2, ry2] of [[Q.x0, Q.y0, I.x0 + 9, I.y0 + 9], [Q.x1, Q.y0, I.x1 - 9, I.y0 + 9], [Q.x0, Q.y1, I.x0 + 9, I.y1 - 9], [Q.x1, Q.y1, I.x1 - 9, I.y1 - 9]] as const) { // (to the ring road's corners, clear of the blocks down the quad's sides)
    addPath([{ x: cx, y: cy }, { x: rx2, y: ry2 }], WALK, 'lane');
  }

  const SQ = 16, SN = Math.ceil(MAP_SIZE / SQ);
  const buckets: Seg[][] = Array.from({ length: SN * SN }, () => []);
  let indexed = 0;
  /** How far a point is outside the nearest road's or path's edge (negative: on it); 10 when none is near. */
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
  const overlaps = (o: Building, pad: number) => obstacles.some((q) => o.x < q.x + q.w + pad && q.x < o.x + o.w + pad && o.y < q.y + q.h + pad && q.y < o.y + o.h + pad);
  const corners = (x: number, y: number, w: number, h: number) => [[x, y], [x + w, y], [x, y + h], [x + w, y + h], [x + w / 2, y + h / 2], [x + w / 2, y], [x + w / 2, y + h], [x, y + h / 2], [x + w, y + h / 2]] as const;
  const clear = (x: number, y: number, w: number, h: number, path: number) => corners(x, y, w, h).every(([px, py]) => offPath(px, py) >= path);
  const fits = (o: Building, pad = 1.4, path = 0.8) => o.x >= 3 && o.y >= 3 && o.x + o.w <= MAP_SIZE - 3 && o.y + o.h <= MAP_SIZE - 3 && clear(o.x, o.y, o.w, o.h, path) && !overlaps(o, pad);
  const add = (o: Building, pad?: number, path?: number) => { if (!fits(o, pad, path)) return false; obstacles.push(o); return true; };
  const ground: Array<{ x: number; y: number; w: number; h: number }> = []; // lawns, lots, the pad: no trees on them
  const onGround = (x: number, y: number, pad: number) => ground.some((g) => x > g.x - pad && x < g.x + g.w + pad && y > g.y - pad && y < g.y + g.h + pad);
  const lay = (d: Decor, keep = true) => { decor.push(d); if (keep) ground.push(d); };
  const inFence = (x: number, y: number, pad = 0) => x > F.x0 + pad && x < F.x1 - pad && y > F.y0 + pad && y < F.y1 - pad;

  // ---- the fence: wire on posts all the way round, the gates in it, and the holes (cut, or a truck through it)
  {
    const gaps: Array<{ side: 'n' | 's' | 'w' | 'e'; at: number; w: number }> = [
      { side: 's', at: gx, w: ACCESS + 4 }, { side: westService ? 'w' : 'e', at: sy, w: 11 },
    ];
    const sides = ['n', 's', 'w', 'e'] as const;
    for (let n = int(rng, 5, 6), tries = 0; n > 0 && tries < 60; tries++) { // the breaches, apart from the gates and each other
      const side = pick(rng, sides), along = side === 'n' || side === 's', lo = along ? F.x0 + 20 : F.y0 + 20, hi = along ? F.x1 - 20 : F.y1 - 20, a = at(lo, hi);
      if (gaps.some((g) => g.side === side && Math.abs(g.at - a) < 34)) continue;
      gaps.push({ side, at: a, w: at(8, 12) }); n--;
    }
    const run = (side: 'n' | 's' | 'w' | 'e') => {
      const along = side === 'n' || side === 's', fixed = side === 'n' ? F.y0 : side === 's' ? F.y1 : side === 'w' ? F.x0 : F.x1;
      const a0 = along ? F.x0 : F.y0, a1 = along ? F.x1 : F.y1;
      const holes = gaps.filter((g) => g.side === side).map((g) => [g.at - g.w / 2, g.at + g.w / 2] as const).sort((p, q) => p[0] - q[0]);
      let a = a0;
      for (const [h0, h1] of [...holes, [a1, a1] as const]) {
        for (let u = a; u < h0 - 0.5; u += 10) {
          const len = Math.min(10, h0 - u);
          obstacles.push(along ? { kind: 'fence', x: u, y: fixed - 0.2, w: len, h: 0.4, height: FENCE, tone: 0.3 } : { kind: 'fence', x: fixed - 0.2, y: u, w: 0.4, h: len, height: FENCE, tone: 0.3 });
        }
        a = h1;
      }
    };
    for (const s of sides) run(s);
    for (const g of gaps.slice(2)) { // a breach: a wreck through it, or the wire peeled back
      if (chance(rng, 0.4)) {
        const along = g.side === 'n' || g.side === 's', fixed = g.side === 'n' ? F.y0 : g.side === 's' ? F.y1 : g.side === 'w' ? F.x0 : F.x1;
        const o = prop('wreck', 0, 0, !along, rng);
        o.x = (along ? g.at : fixed + (g.side === 'w' ? -5 : 5)) - o.w / 2; o.y = (along ? fixed + (g.side === 'n' ? -5 : 5) : g.at) - o.h / 2;
        if (!overlaps(o, 1)) obstacles.push(o);
      }
    }
    // the main gate: the barrier and the security hut, the sandbags of the army's checkpoint before it
    obstacles.push({ kind: 'gatehouse', x: gx + ACCESS / 2 + 2.5, y: F.y1 + 1.5, w: 5, h: 4.5, height: 3.2, tone: 0.5 });
    for (const s of [-1, 1]) obstacles.push({ kind: 'sandbag', x: gx + s * (ACCESS / 2 + 3) - 2 + (s < 0 ? -2 : 4), y: F.y1 + 12, w: 4, h: 1, height: 1.3, tone: 0.5 });
    landmarks.push({ name: 'Main gate', at: { x: gx, y: F.y1 } }, { name: 'Service gate', at: { x: svcX, y: sy } });
  }

  // ---- the main building across the quad's north side; lab blocks down its sides; the isolation ward; the canteen
  const labs: Building[] = [];
  {
    const hw = WALK / 2 + 0.3; // the lawn in four, the walks between them
    for (const [x0, x1] of [[Q.x0, qc.x - hw], [qc.x + hw, Q.x1]] as const) for (const [y0, y1] of [[Q.y0, qc.y - hw], [qc.y + hw, Q.y1]] as const) lay({ kind: 'grass', x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    const mw = Math.min(56, Q.x1 - Q.x0 + 16), mh = 20, main: Building = { kind: 'lab', x: qc.x - mw / 2, y: Q.y0 - 6 - mh, w: mw, h: mh, height: 12, tone: 0.9 };
    if (add(main, 1, 1)) { labs.push(main); landmarks.push({ name: 'Redwater Research', at: { x: qc.x, y: main.y + mh / 2 } }); }
    lay({ kind: 'plaza', x: main.x + mw / 2 - 9, y: main.y + mh, w: 18, h: Q.y0 - main.y - mh }, false);
    for (const west of [true, false]) {
      let y = Q.y0 + 2;
      for (let n = 0; n < 3 && y < Q.y1; n++) {
        const w = at(20, 26), h = at(20, 28), x = west ? Q.x0 - 6 - w : Q.x1 + 6;
        const o: Building = { kind: n === 1 && west ? 'shop' : 'lab', x, y, w, h, height: n === 1 && west ? 5 : at(7, 10), tone: at(0, 1) };
        if (add(o, 2, 1.2)) { if (o.kind === 'lab') labs.push(o); else landmarks.push({ name: 'Canteen', at: { x: x + w / 2, y: y + h / 2 } }); }
        y += h + at(8, 12);
      }
    }
    const ward = labs.filter((b) => b.tone < 0.9).sort((a, b) => b.y - a.y)[0];
    if (ward) { landmarks.push({ name: 'Isolation ward', at: { x: ward.x + ward.w / 2, y: ward.y + ward.h / 2 } }); ward.tone = 0.1; }
    for (const [ox, oy] of [[0.25, 0.3], [0.75, 0.3], [0.25, 0.75], [0.75, 0.75], [0.12, 0.12], [0.88, 0.12], [0.12, 0.88], [0.88, 0.88]] as const) { // trees in the lawn, a bench under each
      const x = Q.x0 + (Q.x1 - Q.x0) * ox, y = Q.y0 + (Q.y1 - Q.y0) * oy;
      add({ kind: 'tree', x: x - 0.5, y: y - 0.5, w: 1, h: 1, height: at(7, 10), tone: 0.8 }, 1, 1.5);
      add(prop('bench', x - 1.1, y + 2, false, rng), 0.8, 1);
    }
    landmarks.push({ name: 'The quad', at: qc });
  }

  // ---- between the ring road and the fence: the landing ground in one corner, the yard in another, car parks
  const corner = (k: number) => ({ x: k % 2 ? F.x1 - 17 : F.x0 + 17, y: k < 2 ? F.y0 + 17 : F.y1 - 17 });
  const cornersFree = [0, 1, 2, 3];
  for (let k = 3; k > 0; k--) { const j = int(rng, 0, k); [cornersFree[k], cornersFree[j]] = [cornersFree[j]!, cornersFree[k]!]; }
  const padK = cornersFree.find((k) => k < 2) ?? 0; // the pad is on the north side, away from the gate
  const exits: Vec2[] = [];
  {
    // the pad: on the open ground beside the ring road's north side, sandbags round it, the army's tents and trucks
    const c = corner(padK), dx = padK % 2 ? -1 : 1;
    const pad = { x: c.x + dx * 22, y: F.y0 + 19 };
    const ok = (p: Vec2) => clear(p.x - 9, p.y - 9, 18, 18, 1);
    let at2 = pad;
    for (const o of [0, 8, 16, 24, -8]) { const p = { x: pad.x + dx * o, y: pad.y }; if (ok(p)) { at2 = p; break; } }
    lay({ kind: 'helipad', x: at2.x - 7, y: at2.y - 7, w: 14, h: 14 });
    exits.push({ x: at2.x, y: at2.y });
    for (const [ox, oy, w, h] of [[-12, -11, 9, 1], [3, -11, 9, 1], [-12.5, -10, 1, 7], [11.5, -10, 1, 7]] as const) {
      const o: Building = { kind: 'sandbag', x: at2.x + ox, y: at2.y + oy, w, h, height: 1.3, tone: 0.5 };
      if (!overlaps(o, 0.5) && clear(o.x, o.y, o.w, o.h, 0.4)) obstacles.push(o);
    }
    for (const ox of [-22, 20]) { const t = prop('tent', at2.x + ox, at2.y - 4, false, rng); add(t, 1, 1); }
    const tr = prop('truck', at2.x + (dx > 0 ? 30 : -33), at2.y - 6, false, rng); add(tr, 1.2, 0.8);
    landmarks.push({ name: 'Landing ground', at: at2 });
  }
  const others = cornersFree.filter((k) => k !== padK);
  { // the utility yard: tanks, the boiler house and its chimney, the water tower, containers, hazard stripes round it
    const c = corner(others[0]!);
    lay({ kind: 'lot', x: c.x - 13, y: c.y - 13, w: 26, h: 26 });
    add({ kind: 'tank', x: c.x - 12, y: c.y - 12, w: 7.5, h: 7.5, height: 6.5, tone: 0.5 }, 0.8, 0.8);
    add({ kind: 'tank', x: c.x - 3.5, y: c.y - 12, w: 7.5, h: 7.5, height: 6.5, tone: 0.6 }, 0.8, 0.8);
    add({ kind: 'building', x: c.x + 5, y: c.y - 12, w: 7.5, h: 8, height: 6, tone: 0.3 }, 0.8, 0.8); // the boiler house
    add({ kind: 'chimney', x: c.x + 9.5, y: c.y - 2.5, w: 2.4, h: 2.4, height: 20, tone: 0.5 }, 0.4, 0.8);
    add({ kind: 'watertower', x: c.x - 12, y: c.y + 3, w: 5, h: 5, height: 12, tone: 0.5 }, 0.8, 0.8);
    for (let k = 0; k < 2; k++) add(prop('container', c.x - 4 + k * 4, c.y + 3, false, rng), 0.8, 0.8);
    landmarks.push({ name: 'Utility yard', at: c });
  }
  const parking: ParkingSpot[] = [];
  for (const k of others.slice(1)) { // car parks: rows of bays, the cars still in them
    const c = corner(k);
    lay({ kind: 'lot', x: c.x - 13, y: c.y - 13, w: 26, h: 26 });
    for (let r = 0; r < 2; r++) for (let q = 0; q < 4; q++) {
      if (!chance(rng, 0.6)) continue;
      const o = prop(chance(rng, 0.85) ? 'car' : 'wreck', c.x - 12 + q * 6, c.y - 11 + r * 13, false, rng);
      add(o, 0.6, 0.6);
    }
    parking.push({ x: c.x, y: c.y, heading: 0 });
    landmarks.push({ name: 'Car park', at: c });
  }

  // ---- the gun shops: inside the fence, on the ring road's outer side (the security armoury, the shop, the post room)
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 400; tries++) {
    const q = pick(rng, ring);
    const horiz = Math.abs(q.y - I.y0) < 2 || Math.abs(q.y - I.y1) < 2, vert = Math.abs(q.x - I.x0) < 2 || Math.abs(q.x - I.x1) < 2;
    if (!horiz && !vert) continue;
    let st: Building, door: Vec2, facing: Vec2;
    if (horiz) {
      const north = q.y < (I.y0 + I.y1) / 2;
      st = { kind: 'store', x: q.x - 4.5, y: north ? q.y - RING / 2 - 2 - 7.5 : q.y + RING / 2 + 2, w: 9, h: 7.5, height: 5, tone: 0.5 };
      door = { x: q.x, y: north ? st.y + st.h + 1.3 : st.y - 1.3 }; facing = { x: 0, y: north ? 1 : -1 };
    } else {
      const west = q.x < (I.x0 + I.x1) / 2;
      st = { kind: 'store', x: west ? q.x - RING / 2 - 2 - 7.5 : q.x + RING / 2 + 2, y: q.y - 4.5, w: 7.5, h: 9, height: 5, tone: 0.5 };
      door = { x: west ? st.x + st.w + 1.3 : st.x - 1.3, y: q.y }; facing = { x: west ? 1 : -1, y: 0 };
    }
    if (storefronts.some((f) => dhypot(f.x - st.x, f.y - st.y) < 50) || !inFence(st.x, st.y, 2) || !inFence(st.x + st.w, st.y + st.h, 2) || !add(st, 1.6, 0.8)) continue;
    storefronts.push({ x: st.x, y: st.y, w: st.w, h: st.h, door, facing });
  }
  { // the security office, by the main gate inside the fence
    const o: Building = { kind: 'shop', x: gx - ACCESS / 2 - 3 - 12, y: I.y1 + RING / 2 + 3, w: 12, h: 8, height: 4.5, tone: 0.4 };
    for (let k = 0; k < 6 && !add(o, 1.2, 0.8); k++) o.x -= 4;
    landmarks.push({ name: 'Security office', at: { x: o.x + 6, y: o.y + 4 } });
  }

  // ---- the staff houses down the access road outside the gate, both sides
  for (let y = F.y1 + 20; y < MAP_SIZE - 12; y += at(13, 16)) for (const s of [-1, 1]) {
    const w = at(9, 11), h = at(7.5, 9), x = s < 0 ? gx - ACCESS / 2 - 5 - w : gx + ACCESS / 2 + 5;
    const o: Building = { kind: 'house', x, y, w, h, height: at(4.2, 5.4), tone: at(0, 1) };
    if (add(o, 2, 2.5)) { lay({ kind: 'grass', x: x - 2, y: y - 2, w: w + 4, h: h + 4 }, true); if (chance(rng, 0.5)) add(prop('car', s < 0 ? x - 4 : x + w + 1.5, y + 1, false, rng), 0.8, 1); }
  }
  for (let k = 0, n = 0; k < 200 && n < 4; k++) { // a few more along the patrol track: the old farm cottages
    const q = pick(rng, track);
    if (q.y < F.y1 && q.y > F.y0 + 10) continue;
    const w = at(8, 10), h = at(7, 8.5), o: Building = { kind: 'house', x: q.x - w / 2, y: q.y < F.y0 ? q.y - TRACK / 2 - 4 - h : q.y + TRACK / 2 + 4, w, h, height: at(4.2, 5), tone: at(0, 1) };
    if (add(o, 3, 2)) n++;
  }
  landmarks.push({ name: 'Staff houses', at: { x: gx, y: (F.y1 + MAP_SIZE) / 2 } });

  // ---- on the roads: cars left where they stopped, fires, lamps along the ring road, barricades the staff put up
  const fr = createRng(seed ^ 0x7e5d);
  for (let k = 0, n = 0; k < 300 && n < 8; k++) {
    const q = pick(fr, ring);
    const o = prop(chance(fr, 0.6) ? 'wreck' : 'car', q.x + range(fr, -2, 2) - 1.5, q.y + range(fr, -2, 2) - 3.2, chance(fr, 0.5), fr);
    if (overlaps(o, 1.6) || exits.some((e) => dhypot(e.x - q.x, e.y - q.y) < 22)) continue;
    obstacles.push(o); n++;
  }
  for (let k = 0, n = 0; k < 200 && n < 5; k++) {
    const q = pick(fr, ring), x = q.x + range(fr, -3, 3), y = q.y + range(fr, -3, 3);
    const o: Building = { kind: 'barrel', x: x - 0.45, y: y - 0.45, w: 0.9, h: 0.9, height: 1.3, tone: 0.8 };
    if (!overlaps(o, 2)) { obstacles.push(o); n++; }
  }
  for (let k = 0; k < ring.length; k += 3) {
    const a = ring[k]!, b = ring[(k + 1) % ring.length]!, L = dhypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
    const o = prop('lamp', a.x + nx * (RING / 2 + 1.4) - 0.2, a.y + ny * (RING / 2 + 1.4) - 0.2, false, fr);
    if (!overlaps(o, 0.6) && clear(o.x, o.y, 0.4, 0.4, 0.4)) obstacles.push(o);
  }
  for (const L of labs) { // the hazard stripe painted round each lab block's yard, a drum or two by its door
    lay({ kind: 'hazard', x: L.x - 1.2, y: L.y + L.h + 0.6, w: L.w + 2.4, h: 0.4 }, false);
    for (let k = int(fr, 0, 2); k > 0; k--) add({ kind: 'barrel', x: L.x + range(fr, 0, L.w - 1), y: L.y + L.h + 1.6, w: 0.9, h: 0.9, height: 1.3, tone: 0.2 }, 0.8, 0.6);
  }

  // ---- the pines: thick outside the fence, a few inside it along the ring road's edges
  const tr = createRng(seed ^ 0x7e5e);
  for (let y = 3; y < MAP_SIZE - 3; y += TREE_STEP) for (let x = 3; x < MAP_SIZE - 3; x += TREE_STEP) {
    const px = x + range(tr, 0, TREE_STEP), py = y + range(tr, 0, TREE_STEP), roll = range(tr, 0, 1);
    const inside = inFence(px, py, -3);
    if (roll > (inside ? 0.05 : 0.62)) continue;
    if (offPath(px, py) < 1.6 || onGround(px, py, 1.2)) continue;
    const tone = range(tr, 0, 1), dead = roll > 0.56 && !inside;
    const o: Building = roll < 0.012 ? prop('rock', px, py, chance(tr, 0.5), tr)
      : { kind: dead ? 'deadtree' : 'tree', x: px - 0.5, y: py - 0.5, w: 1, h: 1, height: dead ? range(tr, 4.5, 7) : tone < 0.72 ? range(tr, 8, 13.5) : range(tr, 6.5, 9), tone };
    if (!overlaps(o, 1.2)) obstacles.push(o);
  }
  for (let k = 0; k < 500; k++) {
    const x = range(tr, 3, MAP_SIZE - 3), y = range(tr, 3, MAP_SIZE - 3);
    if (inFence(x, y, -4) || offPath(x, y) < 0.3) continue;
    const s = range(tr, 1.4, 3.2);
    decor.push({ kind: chance(tr, 0.1) ? 'stump' : 'brush', x: x - s / 2, y: y - s / 2, w: s, h: s });
  }

  // ---- blocks
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const mid = { x: bx + BLOCK / 2, y: by + BLOCK / 2 };
    const district: District = !inFence(mid.x, mid.y) ? (mid.y > F.y1 && Math.abs(mid.x - gx) < 30 ? 'residential' : 'park') : mid.x > Q.x0 - 30 && mid.x < Q.x1 + 30 && mid.y > Q.y0 - 30 && mid.y < Q.y1 + 10 ? 'downtown' : 'industrial';
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  // where jobs may be: along the roads (their middle and either side), the track and the walks, the lots and the quad,
  // and out among the trees just off the paths; off buildings, and not out at the map's edges
  const pts: Vec2[] = [];
  for (const p of paths) {
    const step = p.w > WALK ? 4 : 6;
    for (let k = 0; k < p.pts.length - 1; k++) {
      const a = p.pts[k]!, b = p.pts[k + 1]!, L = dhypot(b.x - a.x, b.y - a.y);
      if (L < 0.01) continue;
      const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
      for (let d = 0; d < L; d += step) for (const o of p.w > WALK ? [0, -2.4, 2.4] : [0]) pts.push({ x: a.x + ((b.x - a.x) * d) / L + nx * o, y: a.y + ((b.y - a.y) * d) / L + ny * o });
    }
  }
  {
    const pr = createRng(seed ^ 0x7e5f);
    for (let k = 0; k < 1200; k++) {
      const x = range(pr, 8, MAP_SIZE - 8), y = range(pr, 8, MAP_SIZE - 8), off = offPath(x, y);
      if (off < 2 || off > 7 || overlaps({ kind: 'rock', x: x - 1, y: y - 1, w: 2, h: 2, height: 1, tone: 0 }, 0.8)) continue;
      pts.push({ x, y });
    }
  }
  const solid = obstacles.filter((o) => o.kind === 'house' || o.kind === 'shop' || o.kind === 'store' || o.kind === 'lab' || o.kind === 'building' || o.kind === 'gatehouse');
  const spots = pts.filter((q) => q.x > 14 && q.x < MAP_SIZE - 14 && q.y > 14 && q.y < MAP_SIZE - 14
    && !exits.some((e) => dhypot(e.x - q.x, e.y - q.y) < 9)
    && !solid.some((o) => q.x > o.x - 3.2 && q.x < o.x + o.w + 3.2 && q.y > o.y - 3.2 && q.y < o.y + o.h + 3.2));
  for (let k = 2; k < ring.length; k += 8) {
    const A = ring[k]!, B = ring[(k + 1) % ring.length]!;
    parking.push({ x: A.x, y: A.y, heading: datan2(B.y - A.y, B.x - A.x) });
  }

  const toPath = (b: Building): Vec2 => {
    const sides = [{ x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];
    let best = sides[0]!, d = 1e9;
    for (const n of sides) { const v = offPath(b.x + b.w / 2 + n.x * (b.w / 2 + 2), b.y + b.h / 2 + n.y * (b.h / 2 + 2)); if (v < d) { d = v; best = n; } }
    return best;
  };
  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['shop'], out: toPath });
  return finishMap(seed, 'research', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts: spots, parking, paths, exits });
}
