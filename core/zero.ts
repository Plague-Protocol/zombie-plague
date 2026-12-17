// Ground zero (Ashmoor's last chapter, content v12 on): the middle of the city, where the towers came down and where
// the plague began, not a street grid. In the middle, a crater, and the shell of the Ashmoor Institute where it
// started, its quarantine ward of tents round it behind hazard tape. Round that, a field of rubble where the towers
// fell: mounds of concrete and twisted steel, the stumps of the two towers standing up out of it, one lying full length
// across it; the army cut lanes through it with dozers. Round the field, a ring road; off it, streets out to the edges
// between office blocks gutted to their frames. In one corner, behind its walls of sandbags, the army's last camp and
// the helicopter's pad, the only way out. Every random choice is from the seed, and no trigonometry: the server
// rebuilds it the same (the directions round the ring are written out below).
import { createRng, chance, int, pick, range } from './rng';
import { dhypot } from './dmath';
import { BLOCK, BLOCKS, carveInteriors, finishMap, MAP_SIZE, PITCH, prop, STREET } from './map';
import type { Block, Building, Decor, District, MapData, ParkingSpot, Storefront, Vec2 } from './types';
import { STORE_COUNT } from './config';

const RING = 10; // the ring road
const SPOKE = 9; // a street out from it
const CUT = 7; // a lane the dozers cut through the rubble
/** cos and sin of k * 22.5 degrees, k = 0..15 */
const DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [0.92388, 0.38268], [0.70711, 0.70711], [0.38268, 0.92388], [0, 1], [-0.38268, 0.92388], [-0.70711, 0.70711], [-0.92388, 0.38268],
  [-1, 0], [-0.92388, -0.38268], [-0.70711, -0.70711], [-0.38268, -0.92388], [0, -1], [0.38268, -0.92388], [0.70711, -0.70711], [0.92388, -0.38268],
];

interface Seg { ax: number; ay: number; bx: number; by: number; half: number }
type Path = NonNullable<MapData['paths']>[number];

function segDist(px: number, py: number, s: Seg): number {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - s.ax) * dx + (py - s.ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return dhypot(px - (s.ax + t * dx), py - (s.ay + t * dy));
}

export function generateZero(seed: number): MapData {
  const rng = createRng(seed ^ 0x2e70);
  const at = (lo: number, hi: number) => range(rng, lo, hi);
  const C = { x: MAP_SIZE / 2 + at(-12, 12), y: MAP_SIZE / 2 + at(-12, 12) };
  const R = at(88, 98); // the ring road's radius
  const FIELD = R - RING / 2 - 4; // the rubble field inside it
  const PLAZA = 17; // the crater and the Institute in the middle
  const corner = int(rng, 0, 3); // which corner the camp is in
  const camp = { x: corner % 2 ? MAP_SIZE - 42 : 42, y: corner < 2 ? 42 : MAP_SIZE - 42 };
  const CAMP = 30;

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
  const clampIn = (p: Vec2) => ({ x: Math.max(1, Math.min(MAP_SIZE - 1, p.x)), y: Math.max(1, Math.min(MAP_SIZE - 1, p.y)) });

  // ---- the ring road: sixteen straight lengths round the field
  const ring: Vec2[] = [];
  for (let k = 0; k <= 16; k++) { const [c, s] = DIRS[k % 16]!; ring.push({ x: C.x + c * R, y: C.y + s * R }); }
  addPath(ring.flatMap((p, k) => (k ? straight(ring[k - 1]!.x, ring[k - 1]!.y, p.x, p.y).slice(1) : [p])), RING, 'street');
  // ---- streets out to the edges, every other direction; the one toward the camp always
  const out = [0, 2, 4, 6, 8, 10, 12, 14].map((k) => (k + (chance(rng, 0.5) ? 1 : 0)) % 16);
  const campDir = corner === 0 ? 10 : corner === 1 ? 14 : corner === 2 ? 6 : 2;
  if (!out.includes(campDir)) out[out.findIndex((k) => Math.abs(k - campDir) === 1)] = campDir;
  for (const k of out) {
    const [c, s] = DIRS[k]!;
    const a = { x: C.x + c * R, y: C.y + s * R };
    let t = 200;
    for (const lim of [(c > 0 ? MAP_SIZE - 2 - a.x : c < 0 ? a.x - 2 : 1e9) / Math.abs(c || 1e-9), (s > 0 ? MAP_SIZE - 2 - a.y : s < 0 ? a.y - 2 : 1e9) / Math.abs(s || 1e-9)]) t = Math.min(t, lim);
    const b = clampIn({ x: a.x + c * t, y: a.y + s * t });
    addPath(straight(a.x, a.y, b.x, b.y), SPOKE, 'street');
  }
  // ---- the lanes the dozers cut through the rubble, from the ring in to the crater
  const cuts = [1, 5, 9, 13].map((k) => (k + (chance(rng, 0.5) ? 2 : 0)) % 16);
  for (const k of cuts) {
    const [c, s] = DIRS[k]!;
    addPath(straight(C.x + c * (R - 2), C.y + s * (R - 2), C.x + c * (PLAZA - 2), C.y + s * (PLAZA - 2)), CUT, 'dirt');
  }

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
  const inCamp = (x: number, y: number, pad = 0) => Math.abs(x - camp.x) < CAMP + pad && Math.abs(y - camp.y) < CAMP + pad;
  const fits = (o: Building, pad = 1.6, road = 0.8) => {
    if (o.x < 2 || o.y < 2 || o.x + o.w > MAP_SIZE - 2 || o.y + o.h > MAP_SIZE - 2) return false;
    if (inCamp(o.x + o.w / 2, o.y + o.h / 2, Math.max(o.w, o.h) / 2 + 2)) return false;
    for (const [px, py] of [[o.x, o.y], [o.x + o.w, o.y], [o.x, o.y + o.h], [o.x + o.w, o.y + o.h], [o.x + o.w / 2, o.y + o.h / 2], [o.x + o.w / 2, o.y], [o.x + o.w / 2, o.y + o.h], [o.x, o.y + o.h / 2], [o.x + o.w, o.y + o.h / 2]] as const) if (offRoad(px, py) < road) return false;
    return !overlaps(o, pad);
  };
  const add = (o: Building, pad?: number, road?: number) => { if (!fits(o, pad, road)) return false; obstacles.push(o); return true; };

  // ---- the last camp: sandbag walls round it, open toward the city, the pad in the middle, tents, trucks, lights
  {
    const x0 = camp.x - CAMP, x1 = camp.x + CAMP, y0 = camp.y - CAMP, y1 = camp.y + CAMP;
    const inward = { x: Math.sign(C.x - camp.x), y: Math.sign(C.y - camp.y) };
    const wall = (ax: number, ay: number, bx: number, by: number) => {
      const along = Math.abs(bx - ax) > Math.abs(by - ay), len = along ? Math.abs(bx - ax) : Math.abs(by - ay);
      for (let u = 0; u < len - 0.5; u += 4.2) {
        const mid = u + 2.1; // a gap in the middle of each side that faces the city
        const facing = along ? (ay === (inward.y > 0 ? y1 : y0)) : (ax === (inward.x > 0 ? x1 : x0));
        if (facing && Math.abs(mid - len / 2) < 9) continue;
        const o: Building = along ? { kind: 'sandbag', x: Math.min(ax, bx) + u, y: ay - 0.5, w: 4, h: 1, height: 1.3, tone: 0.5 } : { kind: 'sandbag', x: ax - 0.5, y: Math.min(ay, by) + u, w: 1, h: 4, height: 1.3, tone: 0.5 };
        obstacles.push(o);
      }
    };
    wall(x0, y0, x1, y0); wall(x0, y1, x1, y1); wall(x0, y0, x0, y1); wall(x1, y0, x1, y1);
    decor.push({ kind: 'lot', x: x0 + 1, y: y0 + 1, w: CAMP * 2 - 2, h: CAMP * 2 - 2 });
    decor.push({ kind: 'helipad', x: camp.x - 7, y: camp.y - 7, w: 14, h: 14 });
    // tents and trucks along the walls on the far sides, floodlights at the corners
    const back = { x: -inward.x, y: -inward.y };
    for (let k = 0; k < 4; k++) {
      const t = -CAMP + 9 + k * 13;
      obstacles.push(prop('tent', camp.x + back.x * (CAMP - 5) - 1.6 + (back.x ? 0 : t), camp.y + (back.x ? t : back.y * (CAMP - 5)) - 1.8, false, rng));
    }
    for (let k = 0; k < 3; k++) {
      const t = -CAMP + 10 + k * 16;
      obstacles.push(prop('truck', camp.x + (back.y ? t : back.x * (CAMP - 12)) - 1.5, camp.y + (back.y ? back.y * (CAMP - 12) : t) - 4, false, rng));
    }
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) obstacles.push(prop('lamp', camp.x + sx * (CAMP - 2.5), camp.y + sy * (CAMP - 2.5), false, rng));
    landmarks.push({ name: 'Last camp', at: camp });
  }
  const exits = [{ x: camp.x, y: camp.y }];

  // ---- the middle: the crater, the Institute's shell, its quarantine ward of tents behind hazard tape
  decor.push({ kind: 'crater', x: C.x - PLAZA + 2, y: C.y - PLAZA + 2, w: PLAZA * 2 - 4, h: PLAZA * 2 - 4 });
  for (const [x, y, w, h] of [[C.x - PLAZA, C.y - PLAZA, PLAZA * 2, 1], [C.x - PLAZA, C.y + PLAZA - 1, PLAZA * 2, 1], [C.x - PLAZA, C.y - PLAZA, 1, PLAZA * 2], [C.x + PLAZA - 1, C.y - PLAZA, 1, PLAZA * 2]] as const) decor.push({ kind: 'hazard', x, y, w, h }); // the tape round it
  obstacles.push({ kind: 'lab', x: C.x - 6, y: C.y - 12, w: 12, h: 8, height: 6, tone: 0.2 });
  for (const [ox, oy] of [[-12, 2], [7, 2], [-3, 8]] as const) obstacles.push(prop('tent', C.x + ox, C.y + oy, false, rng));
  landmarks.push({ name: 'Ashmoor Institute', at: { x: C.x, y: C.y - 8 } }, { name: 'Quarantine ward', at: { x: C.x, y: C.y + 6 } });

  // ---- the rubble field: the towers' stumps, the one that fell across it, mounds of concrete, steel, the dust over it
  const stumps: Vec2[] = [];
  for (const half of [0, 8]) for (let tries = 0; tries < 30; tries++) {
    const [c, s] = DIRS[half + int(rng, 0, 7)]!, r = at(PLAZA + 16, FIELD - 14), sz = at(11, 14);
    const p = { x: C.x + c * r, y: C.y + s * r };
    const o: Building = { kind: 'ruin', x: p.x - sz / 2, y: p.y - sz / 2, w: sz, h: sz, height: at(18, 26), tone: at(0, 1) };
    if (offRoad(p.x, p.y) > sz * 0.72 && !overlaps(o, 2)) { obstacles.push(o); stumps.push(p); break; }
  }
  landmarks.push(...stumps.map((p, k) => ({ name: k ? 'South tower' : 'North tower', at: p })));
  {
    const alongX = chance(rng, 0.5), L = at(36, 46);
    for (let tries = 0; tries < 30; tries++) {
      const p = { x: C.x + at(-FIELD + 26, FIELD - 26), y: C.y + at(-FIELD + 26, FIELD - 26) };
      const o: Building = alongX ? { kind: 'ruin', x: p.x - L / 2, y: p.y - 4, w: L, h: 8, height: 4, tone: at(0, 1) } : { kind: 'ruin', x: p.x - 4, y: p.y - L / 2, w: 8, h: L, height: 4, tone: at(0, 1) };
      if (dhypot(p.x - C.x, p.y - C.y) < PLAZA + 10 || overlaps(o, 3)) continue;
      let clear = true;
      for (let u = 0; u <= 1 && clear; u += 0.1) clear = offRoad(alongX ? o.x + u * o.w : p.x, alongX ? p.y : o.y + u * o.h) > 3;
      if (!clear) continue;
      obstacles.push(o);
      landmarks.push({ name: 'The fallen tower', at: p });
      break;
    }
  }
  const fr = createRng(seed ^ 0x2e71);
  for (let y = C.y - FIELD; y < C.y + FIELD; y += 7) for (let x = C.x - FIELD; x < C.x + FIELD; x += 7) {
    const px = x + range(fr, 0, 7), py = y + range(fr, 0, 7), d = dhypot(px - C.x, py - C.y);
    if (d > FIELD || d < PLAZA + 3 || offRoad(px, py) < 2.2 || chance(fr, 0.42)) continue;
    const roll = range(fr, 0, 1);
    const o: Building = roll < 0.12
      ? (chance(fr, 0.5) ? { kind: 'girder', x: px - 4, y: py - 0.4, w: 8, h: 0.8, height: range(fr, 1, 3.5), tone: range(fr, 0, 1) } : { kind: 'girder', x: px - 0.4, y: py - 4, w: 0.8, h: 8, height: range(fr, 1, 3.5), tone: range(fr, 0, 1) })
      : roll < 0.16 ? prop('wreck', px, py, chance(fr, 0.5), fr)
      : roll < 0.18 ? (chance(fr, 0.5) ? { kind: 'bus', x: px - 5, y: py - 1.5, w: 10, h: 3, height: 3, tone: range(fr, 0, 1) } : { kind: 'bus', x: px - 1.5, y: py - 5, w: 3, h: 10, height: 3, tone: range(fr, 0, 1) })
      : { kind: 'heap', x: px - 2.5, y: py - 2.5, w: range(fr, 4, 6.5), h: range(fr, 4, 6.5), height: range(fr, 1.4, 4.6) * (1 - d / (FIELD * 1.6)), tone: range(fr, 0, 1) };
    if (!overlaps(o, 1.3)) obstacles.push(o);
  }
  for (let k = 0; k < 40; k++) {
    const w = range(fr, 10, 24), h = range(fr, 10, 24);
    decor.push({ kind: 'ash', x: C.x + range(fr, -R, R) - w / 2, y: C.y + range(fr, -R, R) - h / 2, w, h });
  }
  for (let k = 0; k < 50; k++) {
    const s = range(fr, 2, 5), d = range(fr, PLAZA, R + 10), [c, sn] = DIRS[int(fr, 0, 15)]!;
    decor.push({ kind: 'rubble', x: C.x + c * d - s / 2, y: C.y + sn * d - s / 2, w: s, h: s });
  }
  landmarks.push({ name: 'Ground zero', at: { x: C.x + FIELD * 0.6, y: C.y + FIELD * 0.6 } });

  // ---- the gun shops: in the blocks still standing, along the streets out
  // (any street: the store goes above or below a point on it, as near as it fits, its door toward the street)
  for (let tries = 0; storefronts.length < STORE_COUNT && tries < 600; tries++) {
    const p = pick(rng, paths.slice(0, 9)), q = p.pts[int(rng, 1, p.pts.length - 2)];
    if (!q || dhypot(q.x - C.x, q.y - C.y) < R - 4) continue;
    const side = chance(rng, 0.5) ? 1 : -1;
    for (let gap = 0.8; gap < 7; gap += 0.6) {
      const st: Building = { kind: 'store', x: q.x - 4.5, y: side > 0 ? q.y + gap : q.y - gap - 7.5, w: 9, h: 7.5, height: 5, tone: 0.5 };
      const door = { x: st.x + st.w / 2, y: side > 0 ? st.y - 1.3 : st.y + st.h + 1.3 };
      if (offRoad(door.x, door.y) > 3.5 || storefronts.some((f) => dhypot(f.x - st.x, f.y - st.y) < 50)) break; // too far back, or too near another
      if (!add(st, 1.5, 0.6)) continue;
      storefronts.push({ x: st.x, y: st.y, w: st.w, h: st.h, door, facing: { x: 0, y: side > 0 ? -1 : 1 } });
      break;
    }
  }

  // ---- downtown round the field: office blocks gutted to their frames, a few still whole, shops at their feet, a row of
  // townhouses here and there; filling the ground between the ring and the edges on a loose grid, off every street
  const hr = createRng(seed ^ 0x2e72);
  for (let y = 4; y < MAP_SIZE - 10; y += 15) for (let x = 4; x < MAP_SIZE - 10; x += 15) {
    const px = x + range(hr, 0, 4), py = y + range(hr, 0, 4);
    if (dhypot(px + 6 - C.x, py + 6 - C.y) < R + 8) continue;
    const r = range(hr, 0, 1);
    const w = range(hr, 8, 13), h = range(hr, 8, 13);
    const o: Building = r < 0.3 ? { kind: 'tower', x: px, y: py, w, h, height: range(hr, 14, 30), tone: range(hr, 0, 1) }
      : r < 0.62 ? { kind: 'ruin', x: px, y: py, w, h, height: range(hr, 6, 16), tone: range(hr, 0, 1) }
      : r < 0.78 ? { kind: 'house', x: px, y: py, w: Math.min(w, 8), h: Math.min(h, 7.5), height: range(hr, 4, 6), tone: range(hr, 0, 1) }
      : r < 0.86 ? { kind: 'shop', x: px, y: py, w, h: Math.min(h, 9), height: range(hr, 4, 5.5), tone: range(hr, 0, 1) }
      : r < 0.93 ? { kind: 'heap', x: px + 1, y: py + 1, w: w - 2, h: h - 2, height: range(hr, 1.5, 3.5), tone: range(hr, 0, 1) }
      : { kind: 'ruin', x: px, y: py, w: 0, h: 0, height: 0, tone: 0 };
    if (o.w === 0) { decor.push({ kind: 'rubble', x: px, y: py, w, h }); continue; }
    if (!add(o, 2.2, 1.6)) { o.w *= 0.7; o.h *= 0.7; add(o, 2.2, 1.6); }
  }
  // the gun shops, if the streets did not give room for them: a downtown block with a side on a street, turned into one
  {
    const cands = obstacles.filter((o) => (o.kind === 'shop' || o.kind === 'ruin' || o.kind === 'tower') && o.w >= 9 && o.h >= 7.5 && dhypot(o.x + o.w / 2 - C.x, o.y + o.h / 2 - C.y) > R + 8);
    for (const o of cands) {
      if (storefronts.length >= STORE_COUNT) break;
      if (storefronts.some((f) => dhypot(f.x - o.x, f.y - o.y) < 45)) continue;
      const sides = [{ x: 0, y: 1 }, { x: 0, y: -1 }]; // (a store's door is on its north or south face)
      const sd = sides.find((n) => { const d = { x: o.x + o.w / 2 + n.x * (o.w / 2 + 1.3), y: o.y + o.h / 2 + n.y * (o.h / 2 + 1.3) }; return offRoad(d.x, d.y) < 2.5; }); // the door a step or two from the street
      if (!sd) continue;
      if (sd.y > 0) o.y += o.h - 7.5; // the standard store, against the street side
      o.x += (o.w - 9) / 2; o.w = 9; o.h = 7.5;
      o.kind = 'store'; o.height = 5; o.tone = 0.5;
      storefronts.push({ x: o.x, y: o.y, w: o.w, h: o.h, door: { x: o.x + o.w / 2 + sd.x * (o.w / 2 + 1.3), y: o.y + o.h / 2 + sd.y * (o.h / 2 + 1.3) }, facing: { x: sd.x, y: sd.y } });
    }
  }
  // the streets: wrecks, a crushed fire engine, barricades, fires
  for (let k = 0; k < 300 && obstacles.filter((o) => o.kind === 'wreck' || o.kind === 'engine').length < 30; k++) {
    const p = pick(fr, paths), q = p.pts[int(fr, 1, p.pts.length - 2)]!;
    if (p.kind === 'dirt' || !q) continue;
    const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!, across = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
    const sd = (p.w / 2 - 1.6) * (chance(fr, 0.5) ? 1 : -1);
    const o = chance(fr, 0.1) ? { kind: 'engine' as const, x: q.x - 1.5, y: q.y - 4, w: 3, h: 8, height: 3.2, tone: range(fr, 0, 1) } : prop('wreck', q.x + (across ? range(fr, -2, 2) : sd) - 1, q.y + (across ? sd : range(fr, -2, 2)) - 1.2, across, fr);
    if (inCamp(o.x, o.y, 4) || overlaps(o, 1.2)) continue;
    if (storefronts.some((f) => dhypot(f.door.x - o.x - o.w / 2, f.door.y - o.y - o.h / 2) < 5)) continue;
    obstacles.push(o);
  }
  let fires = 0;
  for (let k = 0; k < 300 && fires < 10; k++) {
    const x = range(fr, 8, MAP_SIZE - 8), y = range(fr, 8, MAP_SIZE - 8);
    if (offRoad(x, y) < 1.5 || inCamp(x, y, 4)) continue;
    const o: Building = { kind: 'barrel', x: x - 0.45, y: y - 0.45, w: 0.9, h: 0.9, height: 1.3, tone: 0.8 };
    if (overlaps(o, 1)) continue;
    obstacles.push(o); fires++;
  }
  landmarks.push({ name: 'Ring road', at: ring[3]! });

  // ---- blocks
  const blocks: Block[] = [];
  for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
    const bx = STREET + i * PITCH, by = STREET + j * PITCH;
    const inBlock = (p: Vec2) => p.x >= bx - STREET / 2 && p.x < bx + BLOCK + STREET / 2 && p.y >= by - STREET / 2 && p.y < by + BLOCK + STREET / 2;
    const mid = { x: bx + BLOCK / 2, y: by + BLOCK / 2 };
    const district: District = inCamp(mid.x, mid.y) ? 'park' : dhypot(mid.x - C.x, mid.y - C.y) < R ? 'downtown' : 'residential';
    const block: Block = { i, j, x: bx, y: by, size: BLOCK, district };
    const lm = landmarks.find((m) => inBlock(m.at) && !blocks.some((b) => b.landmark === m.name));
    if (lm) block.landmark = lm.name;
    blocks.push(block);
  }

  const pts: Vec2[] = [];
  for (const p of paths) for (let k = 0; k < p.pts.length; k += 2) if (!inCamp(p.pts[k]!.x, p.pts[k]!.y, -2)) pts.push(p.pts[k]!);
  for (const [c, s] of DIRS) pts.push({ x: C.x + c * (PLAZA + 1), y: C.y + s * (PLAZA + 1) }); // round the crater's lip
  pts.push({ x: camp.x, y: camp.y + (C.y > camp.y ? 12 : -12) });
  const parking: ParkingSpot[] = [];
  for (let k = 1; k < ring.length; k += 2) parking.push({ x: ring[k]!.x, y: ring[k]!.y, heading: 0 });

  const interiors = carveInteriors(seed, obstacles, storefronts.map((f) => f.door), { kinds: ['shop'], out: () => ({ x: 0, y: 1 }) });
  return finishMap(seed, 'zero', { obstacles, decor, blocks, labels: [], interiors, storefronts, pts, parking, paths, exits });
}
