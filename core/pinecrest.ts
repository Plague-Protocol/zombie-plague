// Pinecrest Estate (Redwater's third chapter, content v16 on): the gated estate on the rich side of town, not a street
// grid. One way in, from the south, through the gatehouse and its barrier, past the parade (the gun shops, the estate
// office) up the avenue to the roundabout and the clubhouse at the middle; Pinecrest Drive loops round the estate, and
// closes run off it, in towards the golf course and out towards the pines, each ending in a turning circle. Villas on
// their plots along all of them: big houses set back behind their lawns, hedges between them, a pool behind, a car on
// the drive. Round the outside the pines, a footpath through them from the end of one close to the next. The way down
// to the tunnel is a manhole somewhere in the roads. Every random choice is from the seed, and no trigonometry: the
// server rebuilds it the same.
import { createRng, chance, int, pick, range } from './rng';
import { datan2, dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const DRIVE = 9; // Pinecrest Drive and the closes
const AVENUE = 13; // the avenue in from the gate
const FOOT = 4; // the footpath through the pines
const TURN = 7.5; // a turning circle's radius
const TREE_STEP = 4.6;

/** Sixteen directions round the compass (x, y), a sixteenth of a turn apart: no trigonometry at run time. */
const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [0.9239, 0.3827], [0.7071, 0.7071], [0.3827, 0.9239], [0, 1], [-0.3827, 0.9239], [-0.7071, 0.7071], [-0.9239, 0.3827],
  [-1, 0], [-0.9239, -0.3827], [-0.7071, -0.7071], [-0.3827, -0.9239], [0, -1], [0.3827, -0.9239], [0.7071, -0.7071], [0.9239, -0.3827],
];
const CLOSES = ['Larch Close', 'Rowan Close', 'Birch Close', 'Cedar Close', 'Alder Close', 'Hazel Close', 'Juniper Close', 'Willow Close', 'Spruce Close', 'Holly Close'];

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

export function generatePinecrest(seed: number): MapData {
  const rng = createRng(seed ^ 0x9c3e);
  const at = (lo: number, hi: number) => range(rng, lo, hi);

  const paths: Path[] = [];
  const segs: Seg[] = [];
  const addSeg = (ax: number, ay: number, bx: number, by: number, half: number) => segs.push({ ax, ay, bx, by, half });
  const addPath = (pts: Vec2[], w: number, kind: Path['kind'], track = false) => {
    paths.push(kind ? { pts, w, track, kind } : { pts, w, track });
    for (let k = 0; k < pts.length - 1; k++) addSeg(pts[k]!.x, pts[k]!.y, pts[k + 1]!.x, pts[k + 1]!.y, w / 2);
  };

  // ---- Pinecrest Drive: a loop round the middle, a little north of it (the avenue comes in from the south)
  const C = { x: MAP_SIZE / 2 + at(-8, 8), y: MAP_SIZE / 2 - 12 + at(-6, 6) };
  const rx = at(98, 108), ry = at(82, 92);
  const ring = smoothRing(DIRS.map(([dx, dy], k) => {
    const j = k === 4 ? 1 : 1 + at(-0.07, 0.07); // (due south, where the avenue meets it, kept true)
    return { x: C.x + dx * rx * j, y: C.y + dy * ry * j };
  }), 2);
  const south = ring.reduce((m, q) => (q.y > m.y ? q : m), ring[0]!);
  addPath([...ring, ring[0]!], DRIVE, 'drive');

  // ---- the avenue: from the gate in the south up to the drive, then on to the roundabout before the clubhouse
  const gx = south.x;
  const R = { x: gx, y: C.y + at(14, 22) }; // the roundabout
  addPath([{ x: gx, y: MAP_SIZE - 1 }, { x: gx, y: south.y }], AVENUE, 'boulevard');
  addPath([{ x: gx, y: south.y }, { x: gx, y: R.y + TURN }], DRIVE, 'drive');
  const turns: Vec2[] = [R];
  addSeg(R.x, R.y, R.x, R.y, TURN + 1);

  // ---- the closes: out from the drive towards the pines, and in towards the golf course; a turning circle at the end
  const ends: Vec2[] = [];
  const inner: Vec2[] = [];
  const closes: Array<{ pts: Vec2[]; name: string }> = [];
  const names = CLOSES.slice();
  for (let k = names.length - 1; k > 0; k--) { const j = int(rng, 0, k); [names[k], names[j]] = [names[j]!, names[k]!]; }
  const taken: number[] = [];
  const close = (k: number, outward: boolean) => {
    const p = ring[k]!, dx = p.x - C.x, dy = p.y - C.y, l = dhypot(dx, dy) || 1, ux = (outward ? dx : -dx) / l, uy = (outward ? dy : -dy) / l;
    let len = outward ? at(30, 42) : at(24, 34);
    if (outward) { // stop well short of the edge
      for (; len > 18; len -= 2) { const ex = p.x + ux * len, ey = p.y + uy * len; if (ex > 26 && ex < MAP_SIZE - 26 && ey > 26 && ey < MAP_SIZE - 40) break; }
      if (len <= 18) return false;
    } else if (dhypot(p.x + ux * len - R.x, p.y + uy * len - R.y) < 46) return false;
    const off = at(-5, 5);
    const pts = [{ x: p.x, y: p.y }, { x: p.x + ux * len * 0.5 - uy * off, y: p.y + uy * len * 0.5 + ux * off }, { x: p.x + ux * len, y: p.y + uy * len }];
    addPath(pts, DRIVE, 'drive');
    const e = pts[2]!;
    addSeg(e.x, e.y, e.x, e.y, TURN + 1);
    turns.push(e);
    (outward ? ends : inner).push(e);
    closes.push({ pts, name: names.pop() ?? 'Close' });
    taken.push(k);
    return true;
  };
  const N = ring.length; // 64
  const nearSouth = (k: number) => Math.abs(ring[k]!.x - gx) < 30 && ring[k]!.y > C.y;
  for (let k0 = int(rng, 0, 7), tries = 0; tries < N && ends.length < 7; tries++) {
    const k = (k0 + tries * 9) % N;
    if (nearSouth(k) || taken.some((t) => Math.min(Math.abs(t - k), N - Math.abs(t - k)) < 6)) continue;
    close(k, true);
  }
  for (let tries = 0, k0 = int(rng, 0, N - 1); tries < 40 && inner.length < 4; tries++) {
    const k = (k0 + tries * 13) % N;
    if (nearSouth(k) || ring[k]!.y < C.y - ry * 0.55 || taken.some((t) => Math.min(Math.abs(t - k), N - Math.abs(t - k)) < 5)) continue;
    close(k, false);
  }

  // ---- the footpaths: through the pines from the end of each outer close to the next, round the estate; from the
  // inner closes to the clubhouse's roundabout
  {
    const around = ends.slice().sort((a, b) => datan2(a.y - C.y, a.x - C.x) - datan2(b.y - C.y, b.x - C.x));
    for (let k = 0; k < around.length; k++) {
      const a = around[k]!, b = around[(k + 1) % around.length]!;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = mx - C.x, dy = my - C.y, l = dhypot(dx, dy) || 1;
      const push = Math.max(0, 128 - l) * 0.9; // bowed outwards, round the plots on the drive
      const m = { x: Math.max(14, Math.min(MAP_SIZE - 14, mx + (dx / l) * push)), y: Math.max(14, Math.min(MAP_SIZE - 30, my + (dy / l) * push)) };
      addPath([a, { x: (a.x + m.x) / 2 + at(-3, 3), y: (a.y + m.y) / 2 + at(-3, 3) }, m, { x: (m.x + b.x) / 2 + at(-3, 3), y: (m.y + b.y) / 2 + at(-3, 3) }, b], FOOT, undefined, false);
    }
    for (const e of inner) addPath([e, { x: (e.x + R.x) / 2 + at(-6, 6), y: (e.y + R.y) / 2 + at(-6, 6) }, R], FOOT, undefined, false);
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
  const ground: Array<{ x: number; y: number; w: number; h: number }> = []; // lawns, pools, courts, greens: no trees on them
  const onGround = (x: number, y: number, pad: number) => ground.some((g) => x > g.x - pad && x < g.x + g.w + pad && y > g.y - pad && y < g.y + g.h + pad);
  const lay = (d: Decor, keep = true) => { decor.push(d); if (keep) ground.push(d); };

  for (const t of turns) lay({ kind: 'turning', x: t.x - TURN, y: t.y - TURN, w: TURN * 2, h: TURN * 2 }, false);

  // ---- the gate: the estate's wall across the south, the gatehouse and its barrier on the avenue
  {
    const wy = MAP_SIZE - 9;
    for (const [x0, x1] of [[4, gx - AVENUE / 2 - 4], [gx + AVENUE / 2 + 4, MAP_SIZE - 4]] as const) {
      for (let x = x0; x < x1 - 1; x += 12) obstacles.push({ kind: 'fence', x, y: wy, w: Math.min(12, x1 - x), h: 0.8, height: 2.4, tone: 0.9 });
    }
    obstacles.push({ kind: 'gatehouse', x: gx + AVENUE / 2 + 1.2, y: wy - 6, w: 5.5, h: 5, height: 3.4, tone: 0.5 });
    obstacles.push({ kind: 'gatehouse', x: gx - AVENUE / 2 - 3.2, y: wy - 1.2, w: 2, h: 2, height: 2.8, tone: 0 }); // the far pillar
    landmarks.push({ name: 'Pinecrest Estate', at: { x: gx, y: wy - 10 } });
  }

  // ---- the parade on the avenue: the gun shops and the estate office, both sides, their doors to it
  {
    const slots: Array<{ y: number; west: boolean }> = [];
    for (let y = south.y + DRIVE / 2 + 4; y < MAP_SIZE - 24; y += 11) for (const west of [true, false]) slots.push({ y, west });
    let office = false;
    for (const s of slots) {
      const shop = storefronts.length >= STORE_COUNT;
      if (shop && office) break;
      const w = shop ? 8 : 7.5, h = shop ? 10 : 9;
      const x = s.west ? gx - AVENUE / 2 - 2 - w : gx + AVENUE / 2 + 2;
      const o: Building = { kind: shop ? 'shop' : 'store', x, y: s.y, w, h, height: 5, tone: at(0, 1) };
      if (shop && !s.west) o.north = true; // (the estate office's door to the avenue)
      if (!add(o, 1.2, 0.8)) continue;
      if (shop) { office = true; landmarks.push({ name: 'Estate office', at: { x: x + w / 2, y: s.y + h / 2 } }); continue; }
      storefronts.push({ x, y: s.y, w, h, door: { x: s.west ? x + w + 1.3 : x - 1.3, y: s.y + h / 2 }, facing: { x: s.west ? 1 : -1, y: 0 } });
    }
    for (let tries = 0; storefronts.length < STORE_COUNT && tries < 300; tries++) { // (none fit on the parade: along the drive)
      const q = pick(rng, ring);
      if (q.y < C.y) continue;
      const st: Building = { kind: 'store', x: q.x - 4.5, y: q.y + DRIVE / 2 + 2, w: 9, h: 7.5, height: 5, tone: 0.5 };
      if (storefronts.some((f) => dhypot(f.x - st.x, f.y - st.y) < 40) || !add(st, 1.4, 0.8)) continue;
      storefronts.push({ x: st.x, y: st.y, w: st.w, h: st.h, door: { x: st.x + st.w / 2, y: st.y - 1.3 }, facing: { x: 0, y: -1 } });
    }
  }

  // ---- the clubhouse at the middle, north of the roundabout; the founder's statue on it; tennis courts beside
  {
    const w = 22, h = 13, x = R.x - w / 2, y = R.y - TURN - 3 - h;
    lay({ kind: 'plaza', x: x - 3, y: y + h, w: w + 6, h: R.y - TURN - (y + h) + 1 }, false);
    add({ kind: 'shop', x, y, w, h, height: 6, tone: at(0, 1) }, 1, 0.5);
    obstacles.push({ kind: 'statue', x: R.x - 1.2, y: R.y - 1.2, w: 2.4, h: 2.4, height: 4.5, tone: 0.5 });
    landmarks.push({ name: 'Clubhouse', at: { x: R.x, y: y + h / 2 } });
    for (const side of [-1, 1]) { // a pair of courts each side, a low fence along their long sides
      const cw = 12, ch = 22, cx = side < 0 ? x - 6 - cw : x + w + 6, cy = y - 2;
      if (!clear(cx - 1, cy - 1, cw + 2, ch + 2, 1.5) || overlaps({ kind: 'fence', x: cx, y: cy, w: cw, h: ch, height: 1, tone: 0 }, 1.5)) continue;
      lay({ kind: 'court', x: cx, y: cy, w: cw, h: ch });
      for (const fx of [cx - 0.6, cx + cw + 0.3]) obstacles.push({ kind: 'fence', x: fx, y: cy + 2, w: 0.3, h: ch - 4, height: 2.6, tone: 0.2 });
      if (!landmarks.some((m) => m.name === 'Tennis courts')) landmarks.push({ name: 'Tennis courts', at: { x: cx + cw / 2, y: cy + ch / 2 } });
    }
  }

  // ---- the golf course: inside the drive, north of the clubhouse; fairways, greens with their flags, bunkers
  {
    let n = 0;
    for (let tries = 0; tries < 60 && n < 5; tries++) {
      const w = at(16, 30), h = at(12, 20), x = C.x + at(-rx * 0.7, rx * 0.7) - w / 2, y = C.y + at(-ry * 0.8, -4) - h / 2;
      if (!clear(x, y, w, h, 3) || onGround(x + w / 2, y + h / 2, Math.max(w, h) / 2 + 2) || obstacles.some((q) => q.x < x + w + 3 && x < q.x + q.w + 3 && q.y < y + h + 3 && y < q.y + q.h + 3)) continue;
      lay({ kind: 'green', x, y, w, h });
      if (chance(rng, 0.7)) lay({ kind: 'sand', x: x + (chance(rng, 0.5) ? -4 : w + 0.5), y: y + at(1, h - 6), w: 3.5, h: at(3.5, 5) });
      n++;
    }
    if (n) landmarks.push({ name: 'Golf course', at: { x: C.x, y: C.y - ry * 0.45 } });
  }

  // ---- the villas: along the drive and the closes, both sides, set back behind their lawns; hedges between, a pool
  // behind, a car on the drive, a tree or two in the garden
  const houseRng = createRng(seed ^ 0x9c3f);
  const hr = (lo: number, hi: number) => range(houseRng, lo, hi);
  const frontage: Vec2[][] = [[...ring, ring[0]!], ...closes.map((c) => c.pts)];
  for (const line of frontage) {
    const due = [hr(4, 10), hr(4, 10)]; // how far along the road each side's next plot may start
    let run = 0;
    for (let k = 0; k < line.length - 1; k++) {
      const a = line[k]!, b = line[k + 1]!, L = dhypot(b.x - a.x, b.y - a.y);
      if (L < 0.01) continue;
      const tx = (b.x - a.x) / L, ty = (b.y - a.y) / L;
      for (let d = 0; d < L; d += 2, run += 2) {
        const p = { x: a.x + tx * d, y: a.y + ty * d };
        for (const [si, side] of [[0, 1], [1, -1]] as const) {
          if (run < due[si]!) continue;
          due[si] = run + 2; // (if it does not fit, a little further on)
          const nx = -ty * side, ny = tx * side, acrossX = Math.abs(nx) > Math.abs(ny);
          const wide = hr(13, 17), deep = hr(10, 12.5), set = DRIVE / 2 + hr(6, 9);
          const w = acrossX ? deep : wide, h = acrossX ? wide : deep;
          const cx = p.x + nx * (set + deep / 2), cy = p.y + ny * (set + deep / 2);
          const o: Building = { kind: 'house', x: cx - w / 2, y: cy - h / 2, w, h, height: hr(6, 7.6), tone: hr(0, 1) };
          if (acrossX ? nx > 0 : ny > 0) o.north = true; // its front to the road (north, or west when it is deeper than wide)
          if (!fits(o, 3.2, 3)) continue;
          obstacles.push(o);
          due[si] = run + wide + hr(7, 10);
          // the lawn round it, kept off the road
          const lx = o.x - 3, ly = o.y - 3, lw = o.w + 6, lh = o.h + 6;
          if (clear(lx, ly, lw, lh, 0.4)) lay({ kind: 'grass', x: lx, y: ly, w: lw, h: lh }); else ground.push({ x: lx, y: ly, w: lw, h: lh });
          // the pool behind
          const bx = cx + nx * (deep / 2 + 6), by = cy + ny * (deep / 2 + 6), pw = acrossX ? 4.6 : 7.5, ph = acrossX ? 7.5 : 4.6;
          if (chance(houseRng, 0.7) && clear(bx - pw / 2 - 1, by - ph / 2 - 1, pw + 2, ph + 2, 1.5) && !overlaps({ kind: 'fence', x: bx - pw / 2, y: by - ph / 2, w: pw, h: ph, height: 0, tone: 0 }, 1.2)) lay({ kind: 'pool', x: bx - pw / 2, y: by - ph / 2, w: pw, h: ph });
          // the hedges down the plot's sides, from the lawn's front to past the pool
          for (const s2 of [-1, 1]) {
            const ex = cx + (-ny) * s2 * (wide / 2 + 3.4), ey = cy + nx * s2 * (wide / 2 + 3.4);
            const f0 = -deep / 2 - 1, f1 = deep / 2 + 10; // along the normal, from the front to the back
            const hx0 = ex + nx * f0, hy0 = ey + ny * f0, hx1 = ex + nx * f1, hy1 = ey + ny * f1;
            const hg: Building = { kind: 'hedge', x: Math.min(hx0, hx1) - 0.45, y: Math.min(hy0, hy1) - 0.45, w: Math.abs(hx1 - hx0) + 0.9, h: Math.abs(hy1 - hy0) + 0.9, height: 1.7, tone: hr(0, 1) };
            if (acrossX) { hg.h = 0.9; hg.y = ey - 0.45; } else { hg.w = 0.9; hg.x = ex - 0.45; }
            add(hg, 0.6, 1.2);
          }
          // the car on the drive, between the house and the road
          if (chance(houseRng, 0.6)) {
            const ox = (-ny) * (wide / 2 - 2.5), oy = nx * (wide / 2 - 2.5);
            const qx = p.x + nx * (DRIVE / 2 + 3.6) + ox, qy = p.y + ny * (DRIVE / 2 + 3.6) + oy;
            const c = prop(chance(houseRng, 0.85) ? 'car' : 'wreck', 0, 0, !acrossX, houseRng);
            c.x = qx - c.w / 2; c.y = qy - c.h / 2;
            add(c, 0.8, 0.3);
          }
          for (let t = int(houseRng, 0, 2); t > 0; t--) {
            const tx2 = bx + hr(-6, 6), ty2 = by + hr(-6, 6);
            add({ kind: 'tree', x: tx2 - 0.5, y: ty2 - 0.5, w: 1, h: 1, height: hr(7, 11), tone: hr(0.66, 1) }, 1.5, 1.5);
          }
        }
      }
    }
  }
  for (const c of closes) landmarks.push({ name: c.name, at: c.pts[2]! });
  landmarks.push({ name: 'Pinecrest Drive', at: ring[Math.floor(N * 0.75)]! });

  // ---- on the roads: cars left where they stopped, a fire or two, lamps along the drive, a barricade across a close
  const fr = createRng(seed ^ 0x9c40);
  const roadPts = ring.concat(...closes.map((c) => c.pts));
  for (let k = 0, n = 0; k < 300 && n < 9; k++) {
    const q = pick(fr, roadPts);
    const o = prop(chance(fr, 0.6) ? 'wreck' : 'car', q.x + range(fr, -2, 2) - 1.5, q.y + range(fr, -2, 2) - 3.2, chance(fr, 0.5), fr);
    if (overlaps(o, 1.6) || dhypot(q.x - R.x, q.y - R.y) < 16 || dhypot(q.x - gx, q.y - south.y) < 16) continue;
    obstacles.push(o); n++;
  }
  for (let k = 0, n = 0; k < 200 && n < 4; k++) {
    const q = pick(fr, roadPts), x = q.x + range(fr, -3, 3), y = q.y + range(fr, -3, 3);
    const o: Building = { kind: 'barrel', x: x - 0.45, y: y - 0.45, w: 0.9, h: 0.9, height: 1.3, tone: 0.8 };
    if (!overlaps(o, 2)) { obstacles.push(o); n++; }
  }
  for (let k = 0; k < N; k += 4) {
    const a = ring[k]!, b = ring[(k + 1) % N]!, L = dhypot(b.x - a.x, b.y - a.y) || 1, nx = (b.y - a.y) / L, ny = -(b.x - a.x) / L;
    const o = prop('lamp', a.x + nx * (DRIVE / 2 + 1.4) - 0.2, a.y + ny * (DRIVE / 2 + 1.4) - 0.2, false, fr);
    if (!overlaps(o, 0.6)) obstacles.push(o);
  }
  for (const y of [south.y + 12, MAP_SIZE - 20]) for (const s of [-1, 1]) {
    const o = prop('lamp', gx + s * (AVENUE / 2 + 1.2) - 0.2, y, false, fr);
    if (!overlaps(o, 0.6)) obstacles.push(o);
  }
  if (closes.length > 2) { // the residents of one close barricaded its mouth (a car's width left at one side)
    const c = closes[int(fr, 0, closes.length - 1)]!, a = c.pts[0]!, b = c.pts[1]!, L = dhypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, mx = a.x + ux * 11, my = a.y + uy * 11, along = Math.abs(ux) > Math.abs(uy);
    const o: Building = along ? { kind: 'barricade', x: mx - 0.4, y: my - DRIVE / 2, w: 0.8, h: DRIVE - 3.2, height: 1.2, tone: 0.5 } : { kind: 'barricade', x: mx - DRIVE / 2, y: my - 0.4, w: DRIVE - 3.2, h: 0.8, height: 1.2, tone: 0.5 };
    if (!overlaps(o, 0.8)) obstacles.push(o);
  }

  // ---- the pines: thick round the outside of the estate, a few among the gardens and over the golf course
  const tr = createRng(seed ^ 0x9c41);
  for (let y = 3; y < MAP_SIZE - 12; y += TREE_STEP) for (let x = 3; x < MAP_SIZE - 3; x += TREE_STEP) {
    const px = x + range(tr, 0, TREE_STEP), py = y + range(tr, 0, TREE_STEP), roll = range(tr, 0, 1);
    const ex = (px - C.x) / rx, ey = (py - C.y) / ry, out = ex * ex + ey * ey;
    if (roll > (out > 1.9 ? 0.6 : out > 1.2 ? 0.14 : 0.08)) continue;
    if (offPath(px, py) < 1.6 || onGround(px, py, 1.2)) continue;
    const tone = range(tr, 0, 1), dead = roll > 0.57 && out > 1.9;
    const o: Building = roll < 0.012 ? prop('rock', px, py, chance(tr, 0.5), tr)
      : { kind: dead ? 'deadtree' : 'tree', x: px - 0.5, y: py - 0.5, w: 1, h: 1, height: dead ? range(tr, 4.5, 7) : tone < 0.72 ? range(tr, 8, 13.5) : range(tr, 6.5, 9), tone };
    if (!overlaps(o, 1.2)) obstacles.push(o);
  }
  for (let k = 0; k < 500; k++) {
    const x = range(tr, 3, MAP_SIZE - 3), y = range(tr, 3, MAP_SIZE - 12), ex = (x - C.x) / rx, ey = (y - C.y) / ry;
    if (ex * ex + ey * ey < 1.9 || offPath(x, y) < 0.3) continue;
    const s = range(tr, 1.4, 3.2);
    decor.push({ kind: chance(tr, 0.1) ? 'stump' : 'brush', x: x - s / 2, y: y - s / 2, w: s, h: s });
  }

  // ---- blocks
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const mid = { x: bx + BLOCK / 2, y: by + BLOCK / 2 }, ex = (mid.x - C.x) / rx, ey = (mid.y - C.y) / ry, out = ex * ex + ey * ey;
    const district: District = out > 1.9 ? 'park' : out < 0.45 && mid.y < C.y ? 'park' : 'residential';
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  // where jobs may be: along the roads (their middle and either side), the footpaths, the turning circles, the
  // clubhouse's forecourt, and out on the lawns and the golf course where nothing stands; off buildings, and not out
  // at the map's edges
  const pts: Vec2[] = [];
  for (const p of paths) {
    const step = p.w > FOOT ? 4 : 6;
    for (let k = 0; k < p.pts.length - 1; k++) {
      const a = p.pts[k]!, b = p.pts[k + 1]!, L = dhypot(b.x - a.x, b.y - a.y);
      if (L < 0.01) continue;
      const nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L;
      for (let d = 0; d < L; d += step) for (const o of p.w > FOOT ? [0, -2.4, 2.4] : [0]) pts.push({ x: a.x + ((b.x - a.x) * d) / L + nx * o, y: a.y + ((b.y - a.y) * d) / L + ny * o });
    }
  }
  for (const t of turns) for (const [fx, fy] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]] as const) pts.push({ x: t.x + TURN * fx, y: t.y + TURN * fy });
  {
    const pr = createRng(seed ^ 0x9c42);
    for (let k = 0; k < 1200; k++) {
      const x = range(pr, 8, MAP_SIZE - 8), y = range(pr, 8, MAP_SIZE - 14), off = offPath(x, y);
      if (off < 2 || off > 7 || overlaps({ kind: 'rock', x: x - 1, y: y - 1, w: 2, h: 2, height: 1, tone: 0 }, 0.8)) continue;
      pts.push({ x, y });
    }
  }
  const pools = decor.filter((d) => d.kind === 'pool');
  const solid = obstacles.filter((o) => o.kind === 'house' || o.kind === 'shop' || o.kind === 'store' || o.kind === 'gatehouse');
  const spots = pts.filter((q) => q.x > 14 && q.x < MAP_SIZE - 14 && q.y > 14 && q.y < MAP_SIZE - 14
    && !pools.some((d) => q.x > d.x - 1 && q.x < d.x + d.w + 1 && q.y > d.y - 1 && q.y < d.y + d.h + 1)
    && !solid.some((o) => q.x > o.x - 3.2 && q.x < o.x + o.w + 3.2 && q.y > o.y - 3.2 && q.y < o.y + o.h + 3.2));
  const parking: ParkingSpot[] = [];
  for (let k = 2; k < N; k += 6) {
    const A = ring[k]!, B = ring[(k + 1) % N]!;
    parking.push({ x: A.x, y: A.y, heading: datan2(B.y - A.y, B.x - A.x) });
  }

  const toPath = (b: Building): Vec2 => {
    const sides = [{ x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }];
    let best = sides[0]!, d = 1e9;
    for (const n of sides) { const v = offPath(b.x + b.w / 2 + n.x * (b.w / 2 + 2), b.y + b.h / 2 + n.y * (b.h / 2 + 2)); if (v < d) { d = v; best = n; } }
    return best;
  };
  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['shop'], out: toPath });
  return finishMap(seed, 'pinecrest', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts: spots, parking, paths });
}
