import {
  AdditiveBlending, AlwaysStencilFunc, CanvasTexture, Color, Group, InstancedMesh, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Object3D, PlaneGeometry, ReplaceStencilOp, Vector3,
} from 'three';
import { MeshBuilder } from './mesh';
import { weather } from './weather';
import { BLOCKS, PITCH, STREET } from '../../../core/map';
import { createRng, chance, int, next, pick, range } from '../../../core/rng';
import type { Building, MapData, Theme } from '../../../core/types';

export interface LightSource {
  pos: Vector3;
  color: number;
  kind: 'lamp' | 'fire' | 'flood';
  broken: boolean; // flickers
}

export interface CityMeshes {
  group: Group; // every chunk mesh; frustum culling skips the ones out of view
  pools: InstancedMesh; // additive light pools on the ground
  lights: LightSource[];
  triangles: number;
  /** The woods: where the player and the camera are, for the treetops to open between them (set every frame). */
  canopy?: { player: Vector3; camera: Vector3 };
}

const BLOCK = PITCH - STREET;
const CHUNK = PITCH * 2; // two blocks per chunk side
const CAR_COLORS = [0xd9d4c7, 0x9aa1a8, 0x7a1f1f, 0x1f3a5c, 0x1b1d20, 0x2f4a33, 0xc9a227];
const CONTAINER_COLORS = [0x8a2e22, 0x24507a, 0x2f6b3a, 0xb0a99a, 0x9c6a1c];

/** Soft round light pool texture (generated, no image files). */
function poolTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

/** How a part of the city's ground and houses look: asphalt, the land beyond it, block tops by district, and walls. */
interface Palette { asphalt: number; beyond: number; top: Partial<Record<string, number>>; wall?: (tone: number) => Color; flatRoofs?: boolean; burnt?: number }
const DUST: Palette = {
  asphalt: 0x3a3227, beyond: 0x4a3c2a, top: { park: 0x5e4c32, outskirts: 0x5e4c32, residential: 0x4e4232, industrial: 0x4a4034, downtown: 0x4e4436 },
  wall: (t) => new Color().setHSL(0.07 + t * 0.03, 0.32, 0.42 + t * 0.12), flatRoofs: true, burnt: 0.06, // sun-baked adobe, pink to ochre
};
const PALETTE: Partial<Record<Theme, Palette>> = {
  desert: DUST, oilfield: DUST,
  saltflat: { ...DUST, asphalt: 0x3e3b36, beyond: 0x8a8578, top: { ...DUST.top, outskirts: 0x9a958a, industrial: 0x8a8578 } },
  marsh: { asphalt: 0x1a1f1c, beyond: 0x111712, top: { park: 0x18221a, outskirts: 0x252219, residential: 0x1e271c, industrial: 0x262826, downtown: 0x2a2d2b }, wall: (t) => new Color().setHSL(0.2 + t * 0.1, 0.1, 0.26 + t * 0.08) },
  wasteland: { asphalt: 0x1d1c1b, beyond: 0x141312, top: { park: 0x262422, outskirts: 0x2a2725, residential: 0x2a2826, industrial: 0x2a2a2a, downtown: 0x2e2c2a }, burnt: 0.55 },
  // the woods: no tarmac anywhere, the forest floor (needles and dead leaves) under everything, the trails on it
  woods: { asphalt: 0x1a1d13, beyond: 0x0f120c, top: {} },
  // the dust town: sand and baked earth everywhere, the highway's tarmac and the dirt streets laid on it
  dusttown: { ...DUST, asphalt: 0x5a4831, beyond: 0x4a3b28, top: {} },
  wellfield: { ...DUST, asphalt: 0x56442e, beyond: 0x463725, top: {} },
  saltpan: { ...DUST, asphalt: 0x8a877e, beyond: 0x6e6b64, top: {} }, // the salt flats: white crust everywhere, grey under the night // the oil field: the same sand, darker where the oil got into it
  // the drowned quarter: wet earth and old tarmac, red-brown brick terraces black to the knee where the water stood
  drowned: { asphalt: 0x2a2c2c, beyond: 0x1b2019, top: {}, wall: (t) => new Color().setHSL(0.025 + t * 0.03, 0.4, 0.32 + t * 0.1), burnt: 0.04 },
  // the burnt mile: ash over everything, the tarmac scorched, the few houses left standing grey with smoke
  burnt: { asphalt: 0x1d1c1b, beyond: 0x1a1816, top: {}, wall: (t) => new Color().setHSL(0.07, 0.06, 0.24 + t * 0.1), burnt: 0.3 },
  // ground zero: grey dust over everything, the towers' concrete, the offices round it gutted
  zero: { asphalt: 0x242424, beyond: 0x2a2826, top: {}, wall: (t) => new Color().setHSL(0.08, 0.05, 0.3 + t * 0.1), burnt: 0.35 },
  // the red zone: an old city centre, its tarmac and grey flags, red brick and sandstone four and five storeys high
  redzone: { asphalt: 0x26272a, beyond: 0x1e1f21, top: {}, wall: (t) => new Color().setHSL(0.04 + t * 0.06, 0.28, 0.3 + t * 0.12), burnt: 0.06 },
  // the freight yards: ballast and oily tarmac, soot-dark brick warehouses and terraces
  yards: { asphalt: 0x27272a, beyond: 0x1e1c1a, top: {}, wall: (t) => new Color().setHSL(0.03 + t * 0.04, 0.3, 0.26 + t * 0.1), burnt: 0.06 },
  // the lakeside: the forest floor down to the shore, the lake road's old tarmac, cabins and lodges of dark-stained timber
  lakeside: { asphalt: 0x1a1d13, beyond: 0x0f120c, top: {}, wall: (t) => new Color().setHSL(0.06 + t * 0.03, 0.3, 0.2 + t * 0.1), burnt: 0.06 },
  // Pinecrest: lawns and pine needles under everything, the drives' clean tarmac, cream and white villas
  pinecrest: { asphalt: 0x182014, beyond: 0x10150d, top: {}, wall: (t) => new Color().setHSL(0.1 + t * 0.03, 0.22, 0.6 + t * 0.12), burnt: 0.05 },
  // Redwater Research: mown grass and pine needles, the campus's concrete and tarmac, the staff houses' pale brick
  research: { asphalt: 0x182014, beyond: 0x10150d, top: {}, wall: (t) => new Color().setHSL(0.08 + t * 0.03, 0.2, 0.42 + t * 0.12), burnt: 0.08 },
  // Port Halden's downtown: worn tarmac and grey flags, sandstone and brick offices, the glass towers over them
  midtown: { asphalt: 0x232528, beyond: 0x1a1b1e, top: {}, wall: (t) => new Color().setHSL(0.07 + t * 0.04, 0.16, 0.3 + t * 0.14), burnt: 0.08 },
  // Port Halden's edge: grass and hedgerows, the suburbs' tarmac, pebbledash and brick semis
  headland: { asphalt: 0x1c2316, beyond: 0x141a10, top: {}, wall: (t) => new Color().setHSL(0.08 + t * 0.04, 0.14, 0.42 + t * 0.16), burnt: 0.06 },
  // Port Halden's docks: oily tarmac and granite setts, yellow-grey stock brick gone black with soot and salt
  harbour: { asphalt: 0x242322, beyond: 0x1b1a19, top: {}, wall: (t) => new Color().setHSL(0.09 + t * 0.03, 0.24, 0.28 + t * 0.12), burnt: 0.06 },
  ruins: { asphalt: 0x222222, beyond: 0x151413, top: { park: 0x2a2826, outskirts: 0x2a2725, residential: 0x2c2a28, industrial: 0x2a2a2a, downtown: 0x34332f }, burnt: 0.6 },
};

export function buildCity(map: MapData, seed: number, lampColor = 0xffcf8a): CityMeshes {
  const pal = map.theme ? PALETTE[map.theme] : undefined;
  const woods = map.theme === 'woods'; // trails and trees, not streets and blocks
  const field = map.theme === 'wellfield'; // caliche roads, well pads and pipelines across the sand
  const salt = map.theme === 'saltpan'; // white crust, the highway across it, tracks out to what was built on nothing
  const dust = map.theme === 'dusttown' || field || salt; // a highway, dirt streets and tracks across open desert
  const drowned = map.theme === 'drowned'; // terraces, cobbled lanes, the canal and its bridges, the river
  const burntMile = map.theme === 'burnt'; // the Mile, the side streets of shells, the army line
  const zero = map.theme === 'zero'; // the rubble field, the ring road round it, the last camp
  const redZone = map.theme === 'redzone'; // the walled city centre: the square, the boulevards, the army's walls
  const yards = map.theme === 'yards'; // the fan of sidings and its trains, the depot, the container terminal
  const lakeside = map.theme === 'lakeside'; // the shore road, the marina and its jetties, cabins in the trees
  const estate = map.theme === 'pinecrest'; // the gated estate: the drive and its closes, villas, the clubhouse
  const campus = map.theme === 'research'; // the research campus behind its fence, the quad, the landing ground
  const midtown = map.theme === 'midtown'; // Port Halden's downtown: the towers, the El, the park, the harbour
  const kess = redZone || yards; // Kessington: an old brick city, its streets cobbled, cast-iron lamps
  const docks = map.theme === 'harbour'; // Port Halden's docks: the piers and basins, the ships, the cranes, the army's wall
  const edge = map.theme === 'headland'; // Port Halden's edge: the suburbs, the bypass, the fields, the cliffs
  const forest = woods || lakeside || estate || campus; // tall pines and oaks whose crowns open over you
  const noGrid = woods || dust || drowned || burntMile || zero || redZone || yards || lakeside || estate || campus || midtown || docks || edge;
  const rng = createRng(seed ^ 0x51ed);
  const n = Math.ceil(map.size / CHUNK);
  const solids = Array.from({ length: n * n }, () => new MeshBuilder());
  // the ground (asphalt, pavements, floors, marks on them) apart from the rest: it must not mark the screen for the
  // x-ray silhouette, or a body lying on it (dead, caught, a corpse) shows through it in blue and red specks
  const grounds = Array.from({ length: n * n }, () => new MeshBuilder());
  const glows = Array.from({ length: n * n }, () => new MeshBuilder());
  const chunkOf = (x: number, z: number) => {
    const i = Math.max(0, Math.min(n - 1, Math.floor(x / CHUNK))), j = Math.max(0, Math.min(n - 1, Math.floor(z / CHUNK)));
    return j * n + i;
  };
  const crowns = Array.from({ length: n * n }, () => new MeshBuilder()); // the woods' leaves, drawn apart so they can open over you
  const S = (x: number, z: number) => solids[chunkOf(x, z)]!;
  const C = (x: number, z: number) => crowns[chunkOf(x, z)]!;
  const G = (x: number, z: number) => glows[chunkOf(x, z)]!;
  const F = (x: number, z: number) => grounds[chunkOf(x, z)]!;
  const lights: LightSource[] = [];

  // --- ground: asphalt per chunk, a wasteland beyond, raised pavements, lane dashes, crossings
  F(0, 0).floor(-300, -300, map.size + 300, map.size + 300, -0.05, pal?.beyond ?? 0x0b0c0f);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x0 = i * CHUNK, z0 = j * CHUNK;
    F(x0 + 1, z0 + 1).floor(x0, z0, Math.min(map.size, x0 + CHUNK), Math.min(map.size, z0 + CHUNK), 0, pal?.asphalt ?? 0x1b1e23);
  }
  for (const b of map.blocks) {
    if (b.district === 'water' || noGrid) continue;
    const top = pal?.top[b.district] ?? (b.district === 'park' ? 0x1d2a1b : b.district === 'outskirts' ? 0x2b2620 : b.district === 'industrial' ? 0x2a2b2d : 0x34363b);
    F(b.x + 1, b.y + 1).box(b.x + BLOCK / 2, 0.075, b.y + BLOCK / 2, BLOCK, 0.15, BLOCK, 0x2b2d31, top);
  }
  for (const d of map.decor) {
    const sb = S(d.x + d.w / 2, d.y + d.h / 2), fb = F(d.x + d.w / 2, d.y + d.h / 2); // fb: flat on the ground
    switch (d.kind) {
      case 'grass': fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.16, 0x1e2b1c); break;
      case 'dirt': fb.floor(d.x + 0.5, d.y + 0.5, d.x + d.w - 0.5, d.y + d.h - 0.5, 0.16, 0x2e2821); break;
      case 'plaza': fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.16, 0x3d3c39); break;
      case 'lot': fb.floor(d.x + 0.5, d.y + 0.5, d.x + d.w - 0.5, d.y + d.h - 0.5, 0.16, 0x26272a); break;
      case 'turning': fb.disc(d.x + d.w / 2, d.y + d.h / 2, d.w / 2 + 0.5, 0.022, 0x6a6a66, 18).disc(d.x + d.w / 2, d.y + d.h / 2, d.w / 2, 0.03, 0x2a2b2d, 18); break; // a close's turning circle, kerbed
      case 'court': { // a tennis court: green, its white lines, the net across the middle
        fb.floor(d.x - 1, d.y - 1, d.x + d.w + 1, d.y + d.h + 1, 0.16, 0x3a4a3e).floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.165, 0x2e5a44);
        for (const [x0, z0, x1, z1] of [[d.x, d.y, d.x + d.w, d.y + 0.12], [d.x, d.y + d.h - 0.12, d.x + d.w, d.y + d.h], [d.x, d.y, d.x + 0.12, d.y + d.h], [d.x + d.w - 0.12, d.y, d.x + d.w, d.y + d.h], [d.x + 1.4, d.y, d.x + 1.52, d.y + d.h], [d.x + d.w - 1.52, d.y, d.x + d.w - 1.4, d.y + d.h], [d.x + d.w / 2 - 0.06, d.y + 5, d.x + d.w / 2 + 0.06, d.y + d.h - 5]] as const) fb.floor(x0, z0, x1, z1, 0.17, 0xd8d8d0);
        for (const z of [d.y + 5, d.y + d.h - 5]) fb.floor(d.x + 1.4, z - 0.06, d.x + d.w - 1.4, z + 0.06, 0.17, 0xd8d8d0);
        sb.box(d.x + d.w / 2, 0.5, d.y + d.h / 2, d.w + 0.6, 0.9, 0.06, 0x1a1a1a, 0xd8d8d0);
        for (const x of [d.x - 0.3, d.x + d.w + 0.3]) sb.box(x, 0.55, d.y + d.h / 2, 0.1, 1.1, 0.1, 0x3a3c40);
        break;
      }
      case 'green': { // a golf green: mown short and pale, a fringe round it, the flag in its hole
        const cx = d.x + d.w / 2, cz = d.y + d.h / 2;
        fb.disc(cx, cz, Math.max(d.w, d.h) / 2, 0.16, 0x22321d, 16, 0.3, int(rng, 1, 1e6)); // the fairway round it
        fb.disc(cx, cz, Math.min(d.w, d.h) / 2 - 1, 0.165, 0x2f4a28, 14, 0.25, int(rng, 1, 1e6));
        const fx = cx + range(rng, -d.w / 5, d.w / 5), fz = cz + range(rng, -d.h / 6, d.h / 6);
        fb.disc(fx, fz, 0.18, 0.17, 0x0a0a0a, 8);
        sb.box(fx, 1.3, fz, 0.06, 2.6, 0.06, 0xd8d8d0).box(fx + 0.4, 2.35, fz, 0.8, 0.5, 0.03, 0xc82020);
        break;
      }
      case 'pool': { // tiles round a still, dark pool
        fb.floor(d.x - 0.6, d.y - 0.6, d.x + d.w + 0.6, d.y + d.h + 0.6, 0.165, 0x8a8e90);
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.17, 0x1d4a5a);
        break;
      }
      case 'hazard': { // yellow and black stripes painted on the yard
        for (let k = 0; k * 1.2 < d.w; k++) fb.floor(d.x + k * 1.2, d.y, Math.min(d.x + d.w, d.x + k * 1.2 + 0.6), d.y + d.h, 0.165, k % 2 ? 0x1a1a1a : 0xc9a227);
        break;
      }
      case 'pier': {
        sb.box(d.x + d.w / 2, -0.1, d.y + d.h / 2, d.w, 0.3, d.h, 0x2d2419, 0x3b2f22);
        for (let z = d.y + 1.5; z < d.y + d.h; z += 1.2) fb.floor(d.x + 0.1, z, d.x + d.w - 0.1, z + 0.08, 0.06, 0x241c13);
        break;
      }
      case 'canopy': {
        for (const [px, pz] of [[d.x + 1, d.y + 1], [d.x + d.w - 1, d.y + 1], [d.x + 1, d.y + d.h - 1], [d.x + d.w - 1, d.y + d.h - 1]]) {
          sb.box(px!, 2.4, pz!, 0.4, 4.8, 0.4, 0xb8b4ab);
        }
        sb.box(d.x + d.w / 2, 5, d.y + d.h / 2, d.w, 0.5, d.h, 0xd6d1c4, 0xc0bbb0);
        const gb = G(d.x + d.w / 2, d.y + d.h / 2);
        gb.facade('z+', d.y + d.h + 0.02, d.x, d.x + d.w, 4.78, 5.22, 0xc4302b); // the brand stripe
        gb.facade('x+', d.x + d.w + 0.02, d.y, d.y + d.h, 4.78, 5.22, 0xc4302b);
        lights.push({ pos: new Vector3(d.x + d.w / 2, 4.4, d.y + d.h / 2), color: 0xe8f0ff, kind: 'flood', broken: true });
        break;
      }
      case 'rubble': { // broken concrete and brick
        const n2 = int(rng, 5, 9);
        for (let k = 0; k < n2; k++) {
          const x = d.x + range(rng, 0, d.w), z = d.y + range(rng, 0, d.h), sz = range(rng, 0.3, 0.9);
          sb.box(x, sz * 0.3, z, sz, sz * 0.6, sz * range(rng, 0.6, 1.2), pick(rng, [0x4a4a4c, 0x5a5550, 0x5a3a2e, 0x3a3a3c]), pick(rng, [0x5a5a5c, 0x6a6560]));
        }
        break;
      }
      case 'litter': { // paper, cups, a newspaper blowing about
        const n2 = int(rng, 3, 6);
        for (let k = 0; k < n2; k++) {
          const x = d.x + range(rng, 0, d.w), z = d.y + range(rng, 0, d.h), sz = range(rng, 0.15, 0.45);
          fb.floor(x, z, x + sz, z + sz * range(rng, 0.6, 1.4), 0.03 + k * 0.002, pick(rng, [0x9a9690, 0x7a7670, 0x8a8a92, 0x6a5a48]));
        }
        break;
      }
      case 'luggage': { // a suitcase or two, dropped running
        const col = pick(rng, [0x2a3a5a, 0x5a2222, 0x222428, 0x3a4a2a]);
        sb.box(d.x + d.w * 0.3, 0.2, d.y + d.h * 0.5, 0.75, 0.4, 0.5, col, new Color(col).offsetHSL(0, 0, 0.06).getHex());
        if (chance(rng, 0.6)) sb.box(d.x + d.w * 0.75, 0.15, d.y + d.h * 0.3, 0.55, 0.3, 0.4, 0x4a3a2a);
        if (chance(rng, 0.5)) fb.floor(d.x + d.w * 0.5, d.y + d.h * 0.6, d.x + d.w * 0.5 + 0.5, d.y + d.h * 0.6 + 0.35, 0.03, 0xb8b4a8); // spilled clothes
        break;
      }
      case 'weeds': { // an overgrown lot
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.165, 0x26331f);
        const n2 = int(rng, 6, 10);
        for (let k = 0; k < n2; k++) sb.prism(d.x + range(rng, 0.5, d.w - 0.5), 0.45, d.y + range(rng, 0.5, d.h - 0.5), range(rng, 0.25, 0.5), range(rng, 0.5, 1.1), 4, 0x2f4a24, 0x3a5a2c);
        break;
      }
      case 'fallenlamp': { // a street light knocked down across the pavement
        const alongX = d.w > d.h;
        const x1 = alongX ? d.x + d.w : d.x, z1 = alongX ? d.y : d.y + d.h;
        sb.box(d.x + d.w / 2, 0.3, d.y + d.h / 2, alongX ? d.w : 0.22, 0.22, alongX ? 0.22 : d.h, 0x3a3d42);
        sb.box(x1, 0.3, z1, 0.5, 0.25, 0.5, 0x2a2a2a);
        fb.disc(x1, z1, 0.8, 0.02, 0x6a7078, 7, 0.6, int(rng, 1, 1e6)); // shattered glass
        break;
      }
      case 'scorch': fb.disc(d.x + d.w / 2, d.y + d.h / 2, Math.max(d.w, d.h) / 2, 0.018, 0x0d0c0b, 10, 0.55, int(rng, 1, 1e6)); break;
      case 'sand': { // drifted sand, ripples blown across it
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.16, 0x6e5a3c);
        if (d.w >= 8) for (let k = int(rng, 3, 6); k > 0; k--) { const x = d.x + range(rng, 1, d.w - 6), z = d.y + range(rng, 1, d.h - 1); fb.floor(x, z, x + range(rng, 3, 6), z + 0.25, 0.165, 0x7e6a48); } // (a narrow strip of a beach: none)
        break;
      }
      case 'salt': { // white crust, cracked into plates
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.16, 0xa8a398);
        for (let k = int(rng, 4, 8); k > 0; k--) { const x = d.x + range(rng, 0, d.w - 4), z = d.y + range(rng, 0, d.h); fb.floor(x, z, x + range(rng, 2, 5), z + 0.06, 0.165, 0x7a766c); }
        break;
      }
      case 'ash': { // grey ash over everything, darker where something burned
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.16, 0x2c2a28);
        for (let k = int(rng, 1, 3); k > 0; k--) fb.disc(d.x + range(rng, 2, d.w - 2), d.y + range(rng, 2, d.h - 2), range(rng, 1, 3), 0.165, 0x161514, 9, 0.5, int(rng, 1, 1e6));
        break;
      }
      case 'flood': { // standing water, black and still, a little higher than the ground under it
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.19, 0x0c1a1c);
        fb.floor(d.x + 0.4, d.y + 0.4, d.x + d.w - 0.4, d.y + d.h - 0.4, 0.195, 0x10262a);
        if (chance(rng, 0.5)) fb.floor(d.x + d.w * 0.3, d.y + d.h * 0.4, d.x + d.w * 0.6, d.y + d.h * 0.42, 0.2, 0x3a5a60); // a glint of sky on it
        break;
      }
      case 'crater': { // a blast crater: a black bowl, a lip of thrown earth
        const cx = d.x + d.w / 2, cz = d.y + d.h / 2, r = Math.min(d.w, d.h) / 2;
        fb.disc(cx, cz, r, 0.17, 0x3a342c, 12, 0.35, int(rng, 1, 1e6));
        fb.disc(cx, cz, r * 0.72, 0.175, 0x0d0c0b, 12, 0.3, int(rng, 1, 1e6));
        for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2 + range(rng, 0, 0.6); sb.box(cx + Math.cos(a) * r * 0.9, 0.2, cz + Math.sin(a) * r * 0.9, range(rng, 0.5, 1.1), 0.35, range(rng, 0.5, 1.1), 0x3e3a34); }
        break;
      }
      case 'rails': { // ballast, sleepers and two rails
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.165, 0x2c2723);
        for (let x = d.x + 0.3; x < d.x + d.w; x += 1.1) fb.floor(x, d.y + 0.15, x + 0.35, d.y + d.h - 0.15, 0.17, 0x3a2a1e);
        for (const y of [d.y + 0.55, d.y + d.h - 0.65]) sb.box(d.x + d.w / 2, 0.22, y, d.w, 0.1, 0.1, 0x6a6c70, 0x8a8c90);
        break;
      }
      case 'clearing': fb.disc(d.x + d.w / 2, d.y + d.h / 2, d.w / 2, 0.012, dust ? 0x6a5539 : 0x1f2a17, 16, 0.25, int(rng, 1, 1e6)); break; // grass, where the trees stop (in the desert, trodden earth)
      case 'brush': { // ferns and brush under the trees, a darker patch of leaf litter beneath
        const cx = d.x + d.w / 2, cz = d.y + d.h / 2;
        fb.disc(cx, cz, d.w * 0.6, 0.01, 0x14170f, 7, 0.4, int(rng, 1, 1e6));
        for (let k = int(rng, 2, 4); k > 0; k--) {
          const r = range(rng, 0.35, 0.8);
          sb.cone(cx + range(rng, -d.w / 2, d.w / 2), 0, cz + range(rng, -d.h / 2, d.h / 2), r, range(rng, 0.5, 1.2), 5, pick(rng, [0x1f3a1c, 0x264422, 0x2e4c26, 0x3e3a22]), 0x18301a);
        }
        break;
      }
      case 'stump': { // a sawn stump, pale on top
        const cx = d.x + d.w / 2, cz = d.y + d.h / 2;
        sb.prism(cx, 0.3, cz, 0.45, 0.6, 7, 0x3a2a1c, 0x9a7a52);
        break;
      }
      case 'campfire': { // stones round the embers, still glowing
        const cx = d.x + d.w / 2, cz = d.y + d.h / 2;
        for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; sb.box(cx + Math.cos(a) * 0.75, 0.12, cz + Math.sin(a) * 0.75, 0.35, 0.24, 0.3, 0x4a4844, 0x5a5854); }
        fb.disc(cx, cz, 0.6, 0.03, 0x0d0a08, 8, 0.2, int(rng, 1, 1e6));
        G(cx, cz).cone(cx, 0.05, cz, 0.35, 0.6, 5, 0xff6a1a, 0xffb347);
        lights.push({ pos: new Vector3(cx, 1.4, cz), color: 0xff8a3a, kind: 'fire', broken: true });
        break;
      }
      case 'bank': { // the river's bank: mud, stones, reeds at the water's edge
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h + 0.6, 0.015, 0x231e16);
        for (let x = d.x + 0.5; x < d.x + d.w; x += range(rng, 1.2, 2.6)) {
          const z = d.y + d.h - range(rng, 0, 1.2);
          if (chance(rng, 0.2)) sb.box(x, 0.15, z, range(rng, 0.4, 0.9), 0.3, range(rng, 0.4, 0.8), 0x4a4640, 0x5a5650);
          else for (let k = int(rng, 2, 5); k > 0; k--) sb.box(x + range(rng, -0.4, 0.4), 0.5, z + range(rng, -0.3, 0.3), 0.06, range(rng, 0.7, 1.5), 0.06, pick(rng, [0x3a4a24, 0x4a5228, 0x5a5a30]));
        }
        break;
      }
      case 'pad': { // a gravel pad, levelled and edged, stained dark round the wellhead
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.02, 0x5e564a);
        fb.floor(d.x + 0.4, d.y + 0.4, d.x + d.w - 0.4, d.y + d.h - 0.4, 0.025, 0x6e665a);
        for (let k = int(rng, 1, 3); k > 0; k--) fb.disc(d.x + range(rng, 2, d.w - 2), d.y + range(rng, 2, d.h - 2), range(rng, 0.8, 2), 0.03, 0x1e1a16, 8, 0.5, int(rng, 1, 1e6));
        break;
      }
      case 'crust': { // the salt's crust: a patch of plates paler or darker than the rest, one pushed up
        const x = d.x + d.w / 2, z = d.y + d.h / 2, r = d.w / 2;
        fb.disc(x, z, r, 0.01, chance(rng, 0.5) ? 0x9a968c : 0x86827a, 6, 0.35, int(rng, 1, 1e6));
        fb.disc(x + range(rng, -r * 0.3, r * 0.3), z + range(rng, -r * 0.3, r * 0.3), r * 0.45, 0.012, 0xb4b0a6, 5, 0.4, int(rng, 1, 1e6)); // a plate pushed up, catching the light
        break;
      }
      case 'tracks': { // tyre tracks across the salt, two dark lines that wander off
        const x = d.x, z = d.y + d.h / 2;
        for (const o of [-0.8, 0.8]) fb.floor(x, z + o - 0.12, x + d.w * 1.6, z + o + 0.12, 0.012, 0x6a675f);
        break;
      }
      case 'course': // the speed course: a long black line painted down the salt, a marker every so often
        fb.floor(d.x, d.y, d.x + d.w, d.y + 0.4, 0.014, 0x18181a);
        for (let x = d.x + 4; x < d.x + d.w; x += 20) sb.box(x, 0.6, d.y + 1.5, 0.15, 1.2, 0.15, 0xd0d0d0).box(x, 1.1, d.y + 1.5, 0.6, 0.3, 0.05, 0xc82020);
        break;
      case 'strip': { // an airstrip scraped flat, white edge markers down both sides
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.012, 0x7a776f);
        const alongX = d.w > d.h;
        for (let u = 2; u < (alongX ? d.w : d.h); u += 8) {
          if (alongX) { fb.floor(d.x + u, d.y + 0.3, d.x + u + 3, d.y + 0.6, 0.016, 0xe8e4d8); fb.floor(d.x + u, d.y + d.h - 0.6, d.x + u + 3, d.y + d.h - 0.3, 0.016, 0xe8e4d8); }
          else { fb.floor(d.x + 0.3, d.y + u, d.x + 0.6, d.y + u + 3, 0.016, 0xe8e4d8); fb.floor(d.x + d.w - 0.6, d.y + u, d.x + d.w - 0.3, d.y + u + 3, 0.016, 0xe8e4d8); }
        }
        break;
      }
      case 'pipespan': { // the pipeline rises over a crossing on tall H-frames: you walk under it
        const horiz = d.w > d.h, L = horiz ? d.w : d.h, cx = d.x + d.w / 2, cz = d.y + d.h / 2;
        if (horiz) sb.box(cx, 3.0, cz, L, 0.5, 0.5, 0x7a7c80, 0x8a8c90); else sb.box(cx, 3.0, cz, 0.5, 0.5, L, 0x7a7c80, 0x8a8c90);
        for (const e of [0.2, L - 0.2]) { // an elbow up from the low run at each end, on a tall frame
          const x = horiz ? d.x + e : cx, z = horiz ? cz : d.y + e;
          sb.box(x, 1.9, z, 0.5, 2.2, 0.5, 0x7a7c80, 0x8a8c90);
          for (const o of [-0.6, 0.6]) sb.box(x + (horiz ? 0 : o), 1.6, z + (horiz ? o : 0), 0.14, 3.2, 0.14, 0x4a3c30);
        }
        break;
      }
      case 'berm': { // a low earth bank round the tanks, to hold what leaks
        for (const [x0, z0, x1, z1] of [[d.x, d.y, d.x + d.w, d.y + 1], [d.x, d.y + d.h - 1, d.x + d.w, d.y + d.h], [d.x, d.y, d.x + 1, d.y + d.h], [d.x + d.w - 1, d.y, d.x + d.w, d.y + d.h]] as const)
          sb.box((x0 + x1) / 2, 0.3, (z0 + z1) / 2, x1 - x0, 0.6, z1 - z0, 0x5a4632, 0x6a5440);
        break;
      }
      case 'boardwalk': { // planks raised off the dirt, a gap between each
        fb.box(d.x + d.w / 2, 0.12, d.y + d.h / 2, d.w, 0.24, d.h, 0x3a2c1e, 0x5e4630);
        for (let x = d.x + 0.4; x < d.x + d.w - 0.2; x += 0.75) fb.floor(x, d.y + 0.05, x + 0.05, d.y + d.h - 0.05, 0.245, 0x3a2c1e);
        break;
      }
      case 'scrub': { // a low dry bush, grey-green, a darker patch under it
        const x = d.x + d.w / 2, z = d.y + d.h / 2, r = d.w / 2;
        fb.disc(x, z, r * 1.1, 0.014, 0x4a3b28, 6, 0.4, int(rng, 1, 1e6));
        sb.prism(x, r * 0.28, z, r * 0.6, r * 0.55, 5, chance(rng, 0.5) ? 0x5a5a3a : 0x6a6040, 0x6e6a46);
        if (chance(rng, 0.5)) sb.prism(x + r * 0.4, r * 0.22, z - r * 0.3, r * 0.4, r * 0.45, 5, 0x55553a, 0x66623e);
        break;
      }
      case 'tumbleweed': { // a ball of dead twigs, caught against nothing
        const x = d.x + d.w / 2, z = d.y + d.h / 2, r = Math.min(0.6, d.w / 3);
        sb.prism(x, r, z, r, r * 1.6, 6, 0x8a7448, 0x9a8456);
        sb.box(x, r, z, r * 2.2, 0.08, 0.08, 0x7a6440).box(x, r, z, 0.08, 0.08, r * 2.2, 0x7a6440);
        break;
      }
      case 'bones': { // bleached bones in the sand: a skull, ribs
        const x = d.x + d.w / 2, z = d.y + d.h / 2;
        sb.box(x, 0.15, z, 0.45, 0.3, 0.5, 0xd8d0bc).box(x - 0.15, 0.32, z - 0.1, 0.5, 0.08, 0.08, 0xc8c0aa);
        for (let k = 0; k < 4; k++) sb.box(x + 0.6 + k * 0.22, 0.05, z + 0.2, 0.08, 0.06, 0.9, 0xd0c8b2);
        break;
      }
      case 'turntable': { // the depot's turntable: a round pit lined with brick, the bridge across it, its rails
        const cx = d.x + d.w / 2, cz = d.y + d.h / 2, r = d.w / 2;
        fb.disc(cx, cz, r + 0.4, 0.168, 0x5a4a3c, 20).disc(cx, cz, r, 0.17, 0x16140f, 20);
        sb.box(cx, 0.35, cz, 2.6, 0.5, d.h - 0.6, 0x2a2826, 0x3a3836);
        for (const o of [-0.6, 0.6]) sb.box(cx + o, 0.65, cz, 0.12, 0.1, d.h - 0.6, 0x8a8c90);
        break;
      }
      case 'gantry': { // a gantry crane over a block of stacks: four legs on rails, the girder across, its trolley
        const H = 13, legs = [[d.x, d.y], [d.x + d.w, d.y], [d.x, d.y + d.h], [d.x + d.w, d.y + d.h]] as const;
        for (const [lx, lz] of legs) sb.box(lx, H / 2, lz, 0.8, H, 0.8, 0xb8902a, 0xc8a03a);
        for (const lx of [d.x, d.x + d.w]) sb.box(lx, H + 0.6, d.y + d.h / 2, 1, 1.2, d.h + 0.8, 0xb8902a, 0xc8a03a).box(lx, 0.5, d.y + d.h / 2, 1.2, 1, d.h, 0x8a6a1a);
        for (const lz of [d.y, d.y + d.h]) sb.box(d.x + d.w / 2, H + 1.4, lz, d.w + 0.8, 1, 0.8, 0xb8902a, 0xc8a03a);
        const tx = d.x + range(rng, 3, d.w - 3);
        sb.box(tx, H + 2.2, d.y + d.h / 2, 3, 1.2, d.h * 0.4, 0x5a5c60).box(tx, H - 3, d.y + d.h / 2, 0.08, 6, 0.08, 0x2a2a2a);
        G(d.x, d.y).box(d.x, H + 1.3, d.y, 0.3, 0.3, 0.3, 0xff3a2a);
        break;
      }
      case 'footbridge': { // the footbridge over the yard: brick stair towers either end, a lattice deck between them
        const cx = d.x + d.w / 2, H = 6.4;
        for (const z of [d.y + 1.3, d.y + d.h - 1.3]) sb.box(cx, H / 2 + 0.6, z, 3, H + 1.2, 2.6, 0x4a3026, 0x3a3a3c);
        sb.box(cx, H + 0.3, d.y + d.h / 2, 2.4, 0.3, d.h - 2.6, 0x3a3c40, 0x4a4c50);
        for (const ox of [-1.15, 1.15]) {
          sb.box(cx + ox, H + 1.6, d.y + d.h / 2, 0.12, 0.12, d.h - 2.6, 0x3a3c40);
          for (let z = d.y + 3; z < d.y + d.h - 2.6; z += 1.6) sb.box(cx + ox, H + 0.95, z, 0.08, 1.3, 0.08, 0x3a3c40);
        }
        break;
      }
      case 'signals': { // a signal gantry across the tracks: a lattice beam on two posts, the lamps hung under it
        const cx = d.x + d.w / 2;
        for (const z of [d.y, d.y + d.h]) sb.box(cx, 3.6, z, 0.4, 7.2, 0.4, 0x3a3c40);
        sb.box(cx, 7.1, d.y + d.h / 2, 0.6, 0.5, d.h, 0x3a3c40);
        for (let z = d.y + 3; z < d.y + d.h - 1; z += 5.2) {
          sb.box(cx + 0.35, 6.2, z, 0.3, 1.2, 0.5, 0x1a1a1a);
          G(cx, z).box(cx + 0.52, 6.5, z, 0.05, 0.22, 0.22, chance(rng, 0.5) ? 0xff2a1a : 0x2aff6a);
        }
        break;
      }
      case 'pitch': { // the football pitch: grass gone long, its white lines, the centre circle, the goalmouths
        fb.floor(d.x - 1, d.y - 1, d.x + d.w + 1, d.y + d.h + 1, 0.17, 0x22361f);
        for (let k = 0; k * 2.4 < d.w; k++) if (k % 2) fb.floor(d.x + k * 2.4, d.y, Math.min(d.x + d.w, d.x + k * 2.4 + 2.4), d.y + d.h, 0.172, 0x263c22); // mown stripes
        const line = (x0: number, z0: number, x1: number, z1: number) => fb.floor(x0, z0, x1, z1, 0.175, 0xb8bcb0);
        line(d.x, d.y, d.x + d.w, d.y + 0.15); line(d.x, d.y + d.h - 0.15, d.x + d.w, d.y + d.h); line(d.x, d.y, d.x + 0.15, d.y + d.h); line(d.x + d.w - 0.15, d.y, d.x + d.w, d.y + d.h);
        line(d.x + d.w / 2 - 0.08, d.y, d.x + d.w / 2 + 0.08, d.y + d.h);
        fb.disc(d.x + d.w / 2, d.y + d.h / 2, 2.6, 0.174, 0xb8bcb0, 16).disc(d.x + d.w / 2, d.y + d.h / 2, 2.45, 0.176, 0x22361f, 16);
        for (const [x0, x1] of [[d.x, d.x + 3.5], [d.x + d.w - 3.5, d.x + d.w]] as const) {
          const z0 = d.y + d.h / 2 - 4, z1 = d.y + d.h / 2 + 4;
          line(x0, z0, x1, z0 + 0.15); line(x0, z1 - 0.15, x1, z1); line(x0 === d.x ? x1 - 0.15 : x0, z0, x0 === d.x ? x1 : x0 + 0.15, z1);
          const gx = x0 === d.x ? d.x - 0.3 : d.x + d.w + 0.3; // the goal: two posts and the bar
          sb.box(gx, 1.1, d.y + d.h / 2 - 1.8, 0.12, 2.2, 0.12, 0xd8d8d0).box(gx, 1.1, d.y + d.h / 2 + 1.8, 0.12, 2.2, 0.12, 0xd8d8d0).box(gx, 2.2, d.y + d.h / 2, 0.12, 0.12, 3.7, 0xd8d8d0);
        }
        break;
      }
      case 'helipad': { // the helicopter's pad: a ring of white on dark tarmac, the H, lights round its edge
        const cx = d.x + d.w / 2, cz = d.y + d.h / 2, r = Math.min(d.w, d.h) / 2;
        fb.disc(cx, cz, r, 0.17, 0x2a2c2e, 24).disc(cx, cz, r - 0.6, 0.175, 0xd8d8d0, 24).disc(cx, cz, r - 1.2, 0.18, 0x2a2c2e, 24); // (over the camp's lot)
        fb.floor(cx - 2.2, cz - 3, cx - 1.2, cz + 3, 0.185, 0xd8d8d0).floor(cx + 1.2, cz - 3, cx + 2.2, cz + 3, 0.185, 0xd8d8d0).floor(cx - 1.2, cz - 0.5, cx + 1.2, cz + 0.5, 0.185, 0xd8d8d0);
        for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; glows[chunkOf(cx, cz)]!.box(cx + Math.cos(a) * (r + 0.3), 0.15, cz + Math.sin(a) * (r + 0.3), 0.3, 0.3, 0.3, 0x9fe8a0); }
        lights.push({ pos: new Vector3(cx, 3, cz), color: 0x9fe8a0, kind: 'lamp', broken: false });
        break;
      }
      case 'scraped': { // the firebreak: bulldozed to bare earth, the blade's furrows across it, the tracks of the dozers
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.03, 0x3a3026);
        for (let z = d.y + 1.5; z < d.y + d.h - 0.5; z += 2.2) fb.floor(d.x, z, d.x + d.w, z + 0.25, 0.035, 0x2e261e);
        break;
      }
      case 'towpath': { // the towpath: stone flags along the canal's edge, worn smooth, a joint every so often
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.04, 0x4a4844);
        for (let z = d.y + 1.4; z < d.y + d.h; z += 1.6) fb.floor(d.x, z, d.x + d.w, z + 0.08, 0.045, 0x3a3834);
        break;
      }
      case 'bridge': { // a stone bridge over the canal: its deck, a parapet each side, the arch's shadow under it
        const cx = d.x + d.w / 2, cz = d.y + d.h / 2;
        sb.box(cx, 0.05, cz, d.w, 0.1, d.h, 0x55524c, 0x4e4c48);
        for (const z of [d.y + 0.25, d.y + d.h - 0.25]) sb.box(cx, 0.5, z, d.w, 1.0, 0.45, 0x6a6660, 0x7a766e);
                break;
      }
      case 'lock': { // the lock: two pairs of timber gates across the canal, their balance beams out over the towpath
        const cx = d.x + d.w / 2;
        for (const z of [d.y + 0.6, d.y + d.h - 0.6]) {
          sb.box(cx, -0.2, z, d.w, 1.4, 0.5, 0x3a2a1c, 0x4a3a28);
          for (const sx of [-1, 1]) sb.box(cx + sx * (d.w / 2 + 2), 0.9, z, 4, 0.35, 0.35, 0x3a2a1c, 0xd0d0c8);
        }
        sb.floor(d.x, d.y + 0.9, d.x + d.w, d.y + d.h - 0.9, 0.016, 0x10201c);
        break;
      }
      case 'graves': { // rows of crosses and stones, a mound before each
        for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) {
          const x = d.x + 1 + c * (d.w - 2) / 3, z = d.y + 1.5 + r * (d.h - 3);
          fb.box(x, 0.12, z + 0.9, 0.9, 0.24, 1.6, 0x4a3a28, 0x5a4830);
          if (chance(rng, 0.5)) sb.box(x, 0.6, z, 0.12, 1.2, 0.12, 0x8a7a5a).box(x, 0.85, z, 0.6, 0.12, 0.12, 0x8a7a5a); // a wooden cross
          else sb.box(x, 0.4, z, 0.6, 0.8, 0.18, 0x6a665e, 0x7a766e); // a stone
        }
        break;
      }
      case 'elevated': { // the El: a steel deck high over the street, a plate girder down each side, the cross beams, two tracks
        const H = 8.4, cz = d.y + d.h / 2, cx = d.x + d.w / 2;
        sb.box(cx, H, cz, d.w, 0.45, d.h, 0x2c2824, 0x2e2a26);
        for (const z of [d.y + 0.2, d.y + d.h - 0.2]) sb.box(cx, H - 0.35, z, d.w, 1.5, 0.3, 0x4a3a2e, 0x3a2e26);
        for (let x = d.x + 5 - ((d.x + 5) % 10 === 0 ? 0 : (d.x + 5) % 10); x < d.x + d.w; x += 10) if (x > d.x) sb.box(x, H - 0.75, cz, 0.5, 0.7, d.h - 0.6, 0x3a2e26);
        for (const o of [-2.6, -1.2, 1.2, 2.6]) sb.box(cx, H + 0.3, cz + o, d.w, 0.14, 0.12, 0x8a8c90);
        for (let x = d.x + 0.6; x < d.x + d.w; x += 1.4) for (const o of [-1.9, 1.9]) sb.box(x, H + 0.24, cz + o, 0.3, 0.06, 2.2, 0x2a2018);
        break;
      }
      case 'elstation': { // the El's station: the platforms either side of the tracks, a canopy on posts, the name boards lit
        const H = 8.4, cz = d.y + d.h / 2, cx = d.x + d.w / 2;
        for (const z of [d.y + 0.9, d.y + d.h - 0.9]) {
          sb.box(cx, H + 0.25, z, d.w, 0.5, 1.8, 0x4a4844, 0x6a6862);
          for (let x = d.x + 1; x < d.x + d.w; x += 5) sb.box(x, H + 1.9, z, 0.18, 3, 0.18, 0x2e4a3a);
          sb.box(cx, H + 3.5, z, d.w, 0.2, 2.6, 0x2e4a3a, 0x3a5a48);
          G(cx, z).box(cx, H + 2.8, z + (z < cz ? -0.05 : 0.05), 3, 0.5, 0.06, 0xe8f0e0);
          lights.push({ pos: new Vector3(cx, H + 3, z), color: 0xe8f0d8, kind: 'lamp', broken: true });
        }
        break;
      }
      case 'eltrain': { // a train stopped on the El: three cars nose to tail, silver gone grey, a lit window or two, doors open
        const H = 8.4, cz = d.y + d.h / 2, n = 3, L = d.w / n;
        for (let k = 0; k < n; k++) {
          const x0 = d.x + k * L + 0.3, x1 = x0 + L - 0.6, xc = (x0 + x1) / 2;
          S(xc, cz).box(xc, H + 2.1, cz, x1 - x0, 2.9, d.h, 0x8a8c90, 0x6a6c70);
          const sb2 = S(xc, cz), gb2 = G(xc, cz);
          for (const [face, z] of [['z+', d.y + d.h + 0.02], ['z-', d.y - 0.02]] as const) {
            sb2.facade(face, z, x0, x1, H + 1.1, H + 1.4, 0x7a2a24); // the stripe
            for (let x = x0 + 0.8; x < x1 - 1; x += 2.2) {
              if (chance(rng, 0.12)) gb2.facade(face, z + (face === 'z+' ? 0.01 : -0.01), x, x + 1.4, H + 1.9, H + 2.9, 0xd8e0c8);
              else sb2.facade(face, z, x, x + 1.4, H + 1.9, H + 2.9, 0x141619);
            }
          }
        }
        break;
      }
      case 'field': { // a field of crops in their rows, along its longer side; a darker headland round it
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.16, 0x2a2a1a);
        const alongX = d.w > d.h, len = alongX ? d.h : d.w, c = pick(rng, [0x3a3a1e, 0x2c3a1c, 0x4a3e22]);
        for (let u = 1.2; u < len - 1; u += 1.4) {
          if (alongX) fb.floor(d.x + 1.5, d.y + u, d.x + d.w - 1.5, d.y + u + 0.6, 0.165, c); else fb.floor(d.x + u, d.y + 1.5, d.x + u + 0.6, d.y + d.h - 1.5, 0.165, c);
        }
        break;
      }
      case 'plots': { // the allotments: beds of earth between grass paths, canes and netting, a water butt here and there
        fb.floor(d.x, d.y, d.x + d.w, d.y + d.h, 0.16, 0x223018);
        for (let z = d.y + 1; z < d.y + d.h - 2; z += 5.5) for (let x = d.x + 1; x < d.x + d.w - 3; x += 4.5) {
          fb.floor(x, z, x + 3.5, z + 4.2, 0.165, chance(rng, 0.3) ? 0x2a3a1e : 0x3a2c1e);
          if (chance(rng, 0.25)) for (let k = 0; k < 4; k++) sb.box(x + 0.5 + k * 0.8, 0.6, z + 2, 0.05, 1.2, 0.05, 0x8a7a50);
          if (chance(rng, 0.12)) sb.prism(x + 3.3, 0.5, z + 0.3, 0.35, 1, 8, 0x2a3a5a);
        }
        break;
      }
      case 'craneway': // the portal cranes' rails, set flush in the quayside's setts
        for (const x of [d.x + 0.4, d.x + d.w - 0.4]) fb.box(x, 0.05, d.y + d.h / 2, 0.22, 0.1, d.h, 0x4a4c50, 0x7a7c80);
        break;
      case 'portal': { // a portal crane: its frame over the rails (the legs are solid), the machinery house turning on it,
        // the cab, the jib luffed up and out over the water beside it, the hook hanging; a red light at the jib's head
        const H = 9, cx = d.x + d.w / 2, cz = d.y + d.h / 2, R = 0x7a3226, R2 = 0x8a3c2e;
        const west = map.buildings.some((o) => o.kind === 'water' && d.x - 4 > o.x && d.x - 4 < o.x + o.w && cz > o.y && cz < o.y + o.h);
        const out = west ? -1 : 1;
        for (const z of [d.y + 0.4, d.y + d.h - 0.4]) sb.box(cx, H + 0.4, z, d.w, 0.9, 0.7, R, R2); // the portal's girders
        for (const x of [d.x + 0.4, d.x + d.w - 0.4]) sb.box(x, H + 0.4, cz, 0.7, 0.9, d.h, R, R2);
        for (const z of [d.y + 0.4, d.y + d.h - 0.4]) for (let k = 0; k < 4; k++) sb.box(d.x + 0.8 + k * ((d.w - 1.6) / 3), H - 1.2, z, 0.12, 2.2, 0.12, R); // the bracing under them
        sb.prism(cx, H + 1.1, cz, 2.2, 0.5, 12, 0x3a3a3c); // the slewing ring
        sb.box(cx - out * 0.6, H + 2.8, cz, 4.2, 2.8, 3.6, R, 0x5a5a58); // the machinery house
        sb.box(cx - out * 3.1, H + 2.2, cz, 1.4, 1.8, 2.6, 0x4a4a4a); // the counterweight
        sb.box(cx + out * 1.9, H + 2.2, cz + 1.2, 1.4, 1.6, 1.3, 0xc8c4b8); // the cab
        G(cx, cz).facade(west ? 'x-' : 'x+', cx + out * 2.62, cz + 0.6, cz + 1.8, H + 2.1, H + 2.8, 0xd8c890);
        const N = 9, seg = 2;
        for (let k = 0; k < N; k++) { // the jib, rising as it goes out
          const x = cx + out * (2.4 + k * seg + seg / 2), y = H + 3.6 + k * 0.62;
          S(x, cz).box(x, y, cz, seg + 0.1, 0.5, 0.9, R, R2);
          if (k % 2 === 0) S(x, cz).box(x, y - 0.6, cz, 0.1, 0.9, 0.1, R);
        }
        const tipX = cx + out * (2.4 + N * seg), tipY = H + 3.6 + N * 0.62;
        sb.box(cx - out * 0.4, H + 6.6, cz, 0.5, 4.2, 0.5, R); // the A-frame, the ties to the jib
        S(tipX, cz).box(tipX, tipY / 2 + 1, cz, 0.05, tipY - 2, 0.05, 0x2a2a2a).box(tipX, 2.4, cz, 0.7, 0.8, 0.7, 0x3a3a3c); // the hook
        G(tipX, cz).box(tipX, tipY + 0.4, cz, 0.3, 0.3, 0.3, 0xff3a2a);
        break;
      }
      case 'checkpoint': { // a floodlight mast, half the lamps dead
        const x = d.x, z = d.y;
        sb.box(x, 3.2, z, 0.2, 6.4, 0.2, 0x2a2b2e);
        sb.box(x, 6.4, z, 1.6, 0.5, 0.4, 0x2a2b2e);
        G(x, z).box(x - 0.4, 6.35, z + 0.22, 0.5, 0.35, 0.05, 0xf4f7ff);
        G(x, z).box(x + 0.4, 6.35, z + 0.22, 0.5, 0.35, 0.05, 0x2a2a2a);
        lights.push({ pos: new Vector3(x, 6, z + 1), color: 0xe8f0ff, kind: 'flood', broken: true });
        break;
      }
    }
  }
  for (let k = 0; k <= BLOCKS && !noGrid; k++) {
    const c = STREET / 2 + k * PITCH;
    for (let i = 0; i < BLOCKS; i++) {
      const a0 = STREET + i * PITCH;
      for (let d = a0 + 1.5; d < a0 + BLOCK - 1.5; d += 3.5) {
        F(d, c).floor(d, c - 0.1, d + 1.8, c + 0.1, 0.01, 0x6b6247);
        F(c, d).floor(c - 0.1, d, c + 0.1, d + 1.8, 0.01, 0x6b6247);
      }
      if (chance(rng, 0.45)) for (let s = 0; s < 8; s++) F(a0, c).floor(a0 + 0.3, c - 3.9 + s * 1.05, a0 + 2.1, c - 3.4 + s * 1.05, 0.012, 0x55575c);
    }
  }
  // the trails: a logging track is bare dirt with two ruts worn by the trucks; a footpath is narrower and darker, its
  // edges lost in the needles
  for (const p of map.paths ?? []) {
    const mid = p.pts[Math.floor(p.pts.length / 2)]!, fb = F(mid.x, mid.y);
    const side = (o: number) => p.pts.map((q, k) => { const a = p.pts[Math.max(0, k - 1)]!, b = p.pts[Math.min(p.pts.length - 1, k + 1)]!, l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: q.x - ((b.y - a.y) / l) * o, y: q.y + ((b.x - a.x) / l) * o }; });
    if (p.kind === 'street' && kess) { // Kessington: granite setts gone dark with the soot, a gutter each side, narrow flags
      for (let k = 0; k < p.pts.length - 1; k++) {
        const seg = p.pts.slice(k, k + 2), sf = F(seg[0]!.x, seg[0]!.y);
        sf.ribbon(seg, p.w + 3.0, 0.02, 0x403d38).ribbon(seg, p.w + 0.5, 0.025, 0x5e5a52).ribbon(seg, p.w, 0.03, 0x2e2a26);
        const a = seg[0]!, b = seg[1]!, l = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / l, uz = (b.y - a.y) / l;
        for (let t = 0.4; t < l; t += 1.3) { // the courses of setts, across the street
          const x = a.x + ux * t, z = a.y + uz * t;
          sf.ribbon([{ x: x - uz * (p.w / 2 - 0.2), y: z + ux * (p.w / 2 - 0.2) }, { x: x + uz * (p.w / 2 - 0.2), y: z - ux * (p.w / 2 - 0.2) }], 0.12, 0.034, 0x24211e);
        }
        if (chance(rng, 0.3)) sf.disc(a.x + ux * range(rng, 0, l), a.y + uz * range(rng, 0, l), range(rng, 0.6, 1.4), 0.036, 0x1a2024, 7, 0.5, int(rng, 1, 1e6)); // a puddle
      }
      for (const o of [-(p.w / 2 - 0.5), p.w / 2 - 0.5]) fb.ribbon(side(o), 0.35, 0.035, 0x23201c);
      continue;
    }
    if (p.kind === 'street' && (midtown || edge)) { // Port Halden: smooth tarmac, a white line down the middle, yellow lines at the kerbs
      for (let k = 0; k < p.pts.length - 1; k++) {
        const seg = p.pts.slice(k, k + 2), sf = F(seg[0]!.x, seg[0]!.y);
        sf.ribbon(seg, p.w + 3.4, 0.02, 0x55554f).ribbon(seg, p.w + 0.4, 0.025, 0x77756e).ribbon(seg, p.w, 0.03, 0x1d1f21);
        const a = seg[0]!, b = seg[1]!, l = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / l, uz = (b.y - a.y) / l;
        for (let t = 0.5; t < l - 1; t += 4) sf.ribbon([{ x: a.x + ux * t, y: a.y + uz * t }, { x: a.x + ux * (t + 2), y: a.y + uz * (t + 2) }], 0.16, 0.035, 0x9a9a92);
      }
      for (const o of [-(p.w / 2 - 0.4), p.w / 2 - 0.4]) fb.ribbon(side(o), 0.12, 0.035, 0x8a7a2a);
      continue;
    }
    if (p.kind === 'street') { // an old street: pavements of grey flags, tarmac patched and potholed, the centre line nearly gone
      for (let k = 0; k < p.pts.length - 1; k++) {
        const seg = p.pts.slice(k, k + 2), sf = F(seg[0]!.x, seg[0]!.y);
        sf.ribbon(seg, p.w + 3.4, 0.02, 0x46464a).ribbon(seg, p.w + 0.4, 0.025, 0x5a5a58).ribbon(seg, p.w, 0.03, 0x232527);
        const a = seg[0]!, b = seg[1]!;
        if (k % 2 === 0) sf.floor(a.x + (b.x - a.x) * 0.3 - 0.9, a.y + (b.y - a.y) * 0.3 - 0.08, a.x + (b.x - a.x) * 0.3 + 0.9, a.y + (b.y - a.y) * 0.3 + 0.08, 0.035, 0x6a6a62);
        if (chance(rng, 0.35)) sf.disc(a.x + range(rng, 0, b.x - a.x), a.y + range(rng, -p.w / 3, p.w / 3), range(rng, 0.5, 1.2), 0.036, 0x18191a, 7, 0.5, int(rng, 1, 1e6));
      }
      continue;
    }
    if (p.kind === 'avenue') { // the Mile: wide tarmac blistered by the fire, the tram rails down its middle on their setts
      for (let k = 0; k < p.pts.length - 1; k++) {
        const seg = p.pts.slice(k, k + 2), sf = F(seg[0]!.x, seg[0]!.y);
        sf.ribbon(seg, p.w + 3.4, 0.02, 0x3a3836).ribbon(seg, p.w, 0.025, 0x1e1d1c).ribbon(seg, 3.2, 0.03, 0x34302c);
        if (chance(rng, 0.4)) { const a = seg[0]!; sf.disc(a.x + range(rng, -4, 4), a.y + range(rng, -2, 2), range(rng, 0.8, 2), 0.036, 0x0c0b0a, 8, 0.5, int(rng, 1, 1e6)); }
      }
      for (const o of [-0.75, 0.75]) fb.ribbon(side(o), 0.14, 0.04, 0x6a6660);
      continue;
    }
    if (p.kind === 'rail') { // a ladder of points: ballast, sleepers, the two rails
      const a = p.pts[0]!, b = p.pts[p.pts.length - 1]!, l = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / l, uz = (b.y - a.y) / l;
      fb.ribbon(p.pts, 2.4, 0.165, 0x2c2723);
      for (let t = 0.6; t < l; t += 1.1) fb.ribbon([{ x: a.x + ux * t - uz * 1.1, y: a.y + uz * t + ux * 1.1 }, { x: a.x + ux * t + uz * 1.1, y: a.y + uz * t - ux * 1.1 }], 0.35, 0.17, 0x3a2a1e);
      for (const o of [-0.6, 0.6]) fb.ribbon(side(o), 0.12, 0.25, 0x8a8c90);
      continue;
    }
    if (p.kind === 'drive') { // the estate's drives: smooth dark tarmac, granite kerbs, a white line at the give-ways
      for (let k = 0; k < p.pts.length - 1; k++) {
        const seg = p.pts.slice(k, k + 2), sf = F(seg[0]!.x, seg[0]!.y);
        sf.ribbon(seg, p.w + 0.7, 0.022, 0x6a6a66).ribbon(seg, p.w, 0.03, 0x2a2b2d);
      }
      continue;
    }
    if (p.kind === 'boulevard' && kess) { // Kessington's boulevards: setts, a stone refuge down the middle for the plane
      // trees, the tram lines either side of it
      for (let k = 0; k < p.pts.length - 1; k++) {
        const seg = p.pts.slice(k, k + 2), sf = F(seg[0]!.x, seg[0]!.y);
        sf.ribbon(seg, p.w + 3.4, 0.02, 0x403d38).ribbon(seg, p.w + 0.5, 0.025, 0x5e5a52).ribbon(seg, p.w, 0.03, 0x2e2a26);
        sf.ribbon(seg, 2.9, 0.05, 0x5e5a52).ribbon(seg, 2.4, 0.07, 0x45413a);
      }
      for (const o of [-3.9, -2.5, 2.5, 3.9]) fb.ribbon(side(o), 0.13, 0.04, 0x6a6660);
      continue;
    }
    if (p.kind === 'boulevard') { // a boulevard: two carriageways, their lane lines, a planted strip down the middle
      for (let k = 0; k < p.pts.length - 1; k++) {
        const seg = p.pts.slice(k, k + 2), sf = F(seg[0]!.x, seg[0]!.y);
        sf.ribbon(seg, p.w + 3.6, 0.02, 0x4a4a4c).ribbon(seg, p.w + 0.4, 0.025, 0x5c5c5a).ribbon(seg, p.w, 0.03, 0x222426);
        sf.ribbon(seg, 2.8, 0.05, 0x6a6a66).ribbon(seg, 2.3, 0.07, 0x23301f); // the kerb, the grass on it
        const a = seg[0]!, b = seg[1]!, l = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / l, nz = (b.x - a.x) / l;
        for (const o of [-3.6, 3.6]) for (let t = 0.15; t < 1; t += 0.4) { // the lane lines, dashed
          const x = a.x + (b.x - a.x) * t + nx * o, z = a.y + (b.y - a.y) * t + nz * o;
          sf.ribbon([{ x, y: z }, { x: x + ((b.x - a.x) / l) * 1.6, y: z + ((b.y - a.y) / l) * 1.6 }], 0.16, 0.035, 0x8a8a84);
        }
      }
      continue;
    }
    if (p.kind === 'lane' && midtown) { // a walk in the park: raked gravel, a stone edge
      fb.ribbon(p.pts, p.w + 0.5, 0.02, 0x4a4844).ribbon(p.pts, p.w, 0.03, 0x5e5850);
      continue;
    }
    if (p.kind === 'lane' && campus) { // a campus walk: pale concrete flags, their joints
      fb.ribbon(p.pts, p.w + 0.4, 0.02, 0x4a4a48).ribbon(p.pts, p.w, 0.03, 0x6a6a66);
      continue;
    }
    if (p.kind === 'lane') { // a cobbled lane: setts gone dark with the wet, a gutter down the middle
      fb.ribbon(p.pts, p.w + 1.2, 0.02, 0x2c2b28).ribbon(p.pts, p.w, 0.03, 0x3c3934).ribbon(p.pts, 0.5, 0.035, 0x262422);
      for (const o of [-1.4, 1.4]) fb.ribbon(side(o), 0.12, 0.034, 0x2e2c28);
      continue;
    }
    if (p.kind === 'road') { // the highway: grey tarmac gone pale in the sun, crumbling at the edges, a broken yellow line
      for (let k = 0; k < p.pts.length - 1; k++) { // one chunk per stretch (it crosses the whole map)
        const seg = p.pts.slice(k, k + 2), sf = F(seg[0]!.x, seg[0]!.y);
        sf.ribbon(seg, p.w + 1.6, 0.02, 0x4a3c2a).ribbon(seg, p.w, 0.03, 0x34322e);
        const a = seg[0]!, b = seg[1]!;
        for (let t = 0.1; t < 1; t += 0.34) sf.floor(a.x + (b.x - a.x) * t - 1.1, a.y + (b.y - a.y) * t - 0.1, a.x + (b.x - a.x) * t + 1.1, a.y + (b.y - a.y) * t + 0.1, 0.035, 0x8a7430);
        if (chance(rng, 0.5)) sf.disc(a.x + range(rng, 0, b.x - a.x), a.y + range(rng, -p.w / 2, p.w / 2), range(rng, 0.6, 1.4), 0.036, 0x2a2824, 7, 0.5, int(rng, 1, 1e6)); // a pothole
      }
      continue;
    }
    if (p.kind === 'dirt') { // a dirt street or track: packed earth, paler than the sand, wheel ruts down it (on the oil field, pale caliche)
      fb.ribbon(p.pts, p.w + 1.4, 0.02, 0x4e3e2a).ribbon(p.pts, p.w, 0.03, field ? 0x8a7a60 : 0x6e5a3e);
      if (p.w > 5) for (const o of [-1.3, 1.3]) fb.ribbon(side(o), 0.6, 0.035, 0x5a4832);
      continue;
    }
    if (p.kind === 'wash') { // the dry wash: a pale bed of sand and pebbles, darker banks, stones lying in it
      fb.ribbon(p.pts, p.w + 2.4, 0.015, 0x463724).ribbon(p.pts, p.w, 0.025, 0x7e6c50);
      for (let k = 0; k < p.pts.length; k++) if (chance(rng, 0.7)) { const q = p.pts[k]!; F(q.x, q.y).disc(q.x + range(rng, -3, 3), q.y + range(rng, -3, 3), range(rng, 0.3, 0.7), 0.04, 0x6a6258, 6, 0.4, int(rng, 1, 1e6)); }
      continue;
    }
    if (p.track) {
      fb.ribbon(p.pts, p.w + 1.2, 0.02, 0x241f16).ribbon(p.pts, p.w, 0.03, 0x3a3123);
      for (const o of [-1.5, 1.5]) {
        const rut = p.pts.map((q, k) => { const a = p.pts[Math.max(0, k - 1)]!, b = p.pts[Math.min(p.pts.length - 1, k + 1)]!, l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: q.x - ((b.y - a.y) / l) * o, y: q.y + ((b.x - a.x) / l) * o }; });
        fb.ribbon(rut, 0.7, 0.035, 0x2a2318);
      }
    } else {
      fb.ribbon(p.pts, p.w + 1, 0.02, 0x221d15).ribbon(p.pts, p.w - 0.6, 0.03, 0x342c20);
    }
  }
  const stains = int(rng, 40, 60);
  for (let k = 0; k < stains; k++) {
    const p = pick(rng, map.points);
    const blood = chance(rng, 0.6);
    const x = p.x + range(rng, -3.5, 3.5), z = p.y + range(rng, -3.5, 3.5);
    F(x, z).disc(x, z, range(rng, 0.5, 1.8), 0.015, blood ? 0x3a0d0d : 0x15161a, 11, 0.5, int(rng, 1, 1e6));
  }

  // --- the floor inside each walk-in building: dirty tiles, a stain or two
  for (const it of map.interiors) {
    const sb = F(it.x + it.w / 2, it.y + it.h / 2);
    sb.floor(it.x + 0.05, it.y + 0.05, it.x + it.w - 0.05, it.y + it.h - 0.05, 0.17, 0x34302a);
    for (let k = 0; k < 3; k++) {
      const x = it.x + range(rng, 1, it.w - 1), z = it.y + range(rng, 1, it.h - 1);
      sb.disc(x, z, range(rng, 0.4, 1.1), 0.175, chance(rng, 0.5) ? 0x3a0d0d : 0x1f1c18, 9, 0.5, int(rng, 1, 1e6));
    }
  }

  // --- obstacles
  for (const b of map.buildings) {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const s = S(cx, cz), g = G(cx, cz);
    switch (b.kind) {
      case 'water': {
        if (salt) { // the brine lake: shallow, pale, a white rim of salt where it dries at the edge
          s.floor(b.x, b.y, b.x + b.w, b.y + b.h, -0.25, 0x3a4a52);
          s.box(cx, -0.05, b.y + 0.6, b.w, 0.2, 1.4, 0xb8b4aa, 0xd0ccc2);
          break;
        }
        if (drowned) { // the river and the canal: brown-black water, a stone wall along its edge, mooring rings
          const wy = 0.012; // just over the ground, which is drawn under the whole map
          s.floor(b.x, b.y, b.x + b.w, b.y + b.h, wy, 0x0d1814);
          if (chance(rng, 0.6)) s.floor(b.x + b.w * 0.2, b.y + b.h * 0.3, b.x + b.w * 0.5, b.y + b.h * 0.33, wy + 0.004, 0x2a3a38); // a glint
          if (b.tone === 1) for (const x of [b.x - 0.2, b.x + b.w + 0.2]) s.box(x, 0.1, cz, 0.4, 0.2, b.h, 0x4a4844, 0x5a5854); // the canal's stone sides
          else { s.box(cx, 0.2, b.y - 0.25, b.w, 0.4, 0.5, 0x4a4844, 0x5a5854); for (let x = b.x + 3; x < b.x + b.w - 1; x += 9) s.prism(x, 0.35, b.y - 0.3, 0.22, 0.7, 6, 0x1a1a1c); } // the quay wall, bollards
          break;
        }
        if (midtown) { // the harbour: black water, the moon on it, the quay's stone edge; or the park's pond in its rim
          if (b.tone === 1) {
            s.floor(b.x - 0.6, b.y - 0.6, b.x + b.w + 0.6, b.y + b.h + 0.6, 0.17, 0x5a5854).floor(b.x, b.y, b.x + b.w, b.y + b.h, 0.18, 0x0b1a1c);
            for (let k = int(rng, 2, 5); k > 0; k--) s.disc(b.x + range(rng, 1, b.w - 1), b.y + range(rng, 1, b.h - 1), range(rng, 0.3, 0.6), 0.185, 0x2a4a2a, 7);
            break;
          }
          const wy = 0.012;
          s.floor(b.x, b.y, b.x + b.w, b.y + b.h, wy, 0x0a1620);
          for (let z = b.y + range(rng, 2, 8); z < b.y + b.h - 1; z += range(rng, 6, 14)) if (chance(rng, 0.5)) { const x = b.x + range(rng, 0, Math.max(0.1, b.w - 6)); s.floor(x, z, Math.min(b.x + b.w, x + range(rng, 3, 12)), z + range(rng, 0.12, 0.3), wy + 0.004, 0x223644); }
          if (b.tone === 0) s.box(cx, 0.15, b.y + 0.2, b.w, 0.3, 0.4, 0x4a4a48, 0x6a6862); // the quay's edge
          break;
        }
        if (edge) { // the sea under the cliffs: black water, the surf white along the rocks, the cliff's broken edge
          const wy = 0.012;
          s.floor(b.x, b.y, b.x + b.w, b.y + b.h, wy, 0x081218);
          s.floor(b.x, b.y, b.x + 1.2, b.y + b.h, wy + 0.004, 0x5a6a70).floor(b.x + 1.2, b.y, b.x + 2.4, b.y + b.h, wy + 0.004, 0x1e3038);
          for (let z = b.y; z < b.y + b.h; z += 1.3) s.box(b.x - range(rng, 0.2, 0.9), range(rng, 0.1, 0.45), z + 0.65, range(rng, 0.8, 1.8), range(rng, 0.3, 0.9), 1.4, 0x4a453e, 0x5a5448);
          if (chance(rng, 0.3)) s.floor(b.x + range(rng, 6, 20), b.y + 1, b.x + range(rng, 22, 30), b.y + 1.2, wy + 0.004, 0x1e3038);
          break;
        }
        if (docks) { // the basins: black water with the oil on it, granite quay walls round them, the fenders along them
          const wy = 0.012;
          s.floor(b.x, b.y, b.x + b.w, b.y + b.h, wy, 0x0a141a);
          for (let z = b.y + range(rng, 3, 8); z < b.y + b.h - 1; z += range(rng, 6, 14)) if (chance(rng, 0.5)) { const x = b.x + range(rng, 0, Math.max(0.1, b.w - 6)); s.floor(x, z, Math.min(b.x + b.w, x + range(rng, 3, 10)), z + range(rng, 0.12, 0.3), wy + 0.004, chance(rng, 0.3) ? 0x2a2430 : 0x1e3038); }
          const wall = (x0: number, z0: number, x1: number, z1: number) => s.box((x0 + x1) / 2, 0.12, (z0 + z1) / 2, x1 - x0, 0.3, z1 - z0, 0x4a4844, 0x6a6660);
          wall(b.x, b.y, b.x + b.w, b.y + 0.4);
          if (b.tone === 0) {
            // (down the pier's side as far as its end: the water off its end beyond)
            const pierEnd = (x: number) => map.buildings.find((o) => o.kind === 'water' && o.tone === 0.5 && Math.abs(x - o.x) < 0.5 || o.kind === 'water' && o.tone === 0.5 && Math.abs(x - o.x - o.w) < 0.5)?.y ?? b.y + b.h;
            if (b.x > 0) { const e = pierEnd(b.x); wall(b.x, b.y, b.x + 0.4, e); for (let z = b.y + 4; z < e - 2; z += 7) s.box(b.x + 0.45, -0.1, z, 0.3, 0.7, 1.4, 0x141414); }
            if (b.x + b.w < map.size) { const e = pierEnd(b.x + b.w); wall(b.x + b.w - 0.4, b.y, b.x + b.w, e); for (let z = b.y + 4; z < e - 2; z += 7) s.box(b.x + b.w - 0.45, -0.1, z, 0.3, 0.7, 1.4, 0x141414); }
          }
          break;
        }
        if (lakeside) { // the lake: still, black-green water, the moon on it here and there
          const wy = 0.012;
          s.floor(b.x, b.y, b.x + b.w, b.y + b.h, wy, 0x0a171a);
          for (let z = b.y + range(rng, 2, 12); z < b.y + b.h - 1; z += range(rng, 9, 22)) if (chance(rng, 0.45)) s.floor(b.x + 0.4, z, b.x + b.w - 0.4, z + range(rng, 0.15, 0.4), wy + 0.004, 0x1e3236);
          break;
        }
        if (dust) { // the canyon: the ground breaks off in a layered rock lip, a long drop to a dry riverbed
          s.floor(b.x, b.y, b.x + b.w, b.y + b.h, -6, 0x2a2016);
          for (let x = b.x; x < b.x + b.w; x += 3) {
            const d = range(rng, 0.2, 1.4);
            s.box(x + 1.5, -1.2, b.y + d / 2, 3.05, 2.6, d + 0.4, 0x6a4a32, 0x7a5a3c);
            s.box(x + 1.5, -4.2, b.y + d + 0.6, 3.05, 3.4, 0.6, 0x5a3c28);
          }
          break;
        }
        s.floor(b.x, b.y, b.x + b.w, b.y + b.h, -0.6, woods ? 0x0a1618 : 0x0a1a24);
        if (!woods) s.box(cx, -0.2, b.y - 0.15, b.w, 0.7, 0.3, 0x3a3c40); // the quay edge (a river has a bank)
        break;
      }
      case 'tower': case 'building': if (edge && b.kind === 'building' && b.w < 4) { // a garden shed: boards, a felt roof
          const wood = new Color().setHSL(0.07, 0.35, 0.18 + b.tone * 0.1).getHex();
          s.box(cx, b.height / 2 - 0.2, cz, b.w, b.height - 0.4, b.h, wood, wood).gable(cx, cz, b.w + 0.3, b.h + 0.3, b.height - 0.4, 0.6, b.w > b.h, 0x1a1a1c, wood);
          s.facade('z+', b.y + b.h + 0.02, cx - 0.4, cx + 0.4, 0, 1.8, 0x0e0c0a);
        } else if (midtown && b.kind === 'tower') glassTower(b); else if (kess && b.kind === 'tower') { if (b.height >= 28) councilBlock(b); else cityFront(b, false); } else if ((redZone || yards || midtown || docks) && b.kind === 'building') cityFront(b, false); else if (lakeside && b.kind === 'building') lodge(b, false); else tower(b, 0.2, 0.12); break;
      case 'boathouse': boathouse(b); break;
      case 'pillar': // a column of the El: riveted steel, flared at its foot, a brace up under the deck
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0x4a3a2e, 0x3a2e26).box(cx, 0.3, cz, b.w + 0.5, 0.6, b.h + 0.5, 0x5a5854);
        s.box(cx, b.height - 1.2, cz, 0.3, 0.3, 2.4, 0x4a3a2e);
        break;
      case 'elstair': { // the stairs up to the El's station: a steel flight rising along the pavement, its rail, a landing at the top
        const up = b.tone > 0.5 ? 1 : -1, steps = 10, run = b.w / steps;
        for (let k = 0; k < steps; k++) {
          const hgt = ((k + 1) / steps) * b.height, x = up > 0 ? b.x + (k + 0.5) * run : b.x + b.w - (k + 0.5) * run;
          s.box(x, hgt - 0.2, cz, run, 0.4, b.h, 0x3a3632, 0x5a5650);
        }
        for (const z of [b.y + 0.05, b.y + b.h - 0.05]) for (let k = 0; k <= steps; k += 2) { const x = up > 0 ? b.x + k * run : b.x + b.w - k * run; s.box(x, (k / steps) * b.height + 0.5, z, 0.08, 1, 0.08, 0x2e4a3a); }
        s.box(up > 0 ? b.x + 0.4 : b.x + b.w - 0.4, b.height / 2, cz, 0.3, b.height, 0.3, 0x4a3a2e);
        break;
      }
      case 'kiosk': { // a subway entrance shuttered for the night: the stairwell's railings, the shutter down, the sign dead
        s.box(cx, 0.03, cz, b.w, 0.04, b.h, 0x050607);
        for (const x of [b.x + 0.1, b.x + b.w - 0.1]) s.box(x, 0.55, cz, 0.12, 1.1, b.h, 0x3a3c40, 0x44474c).box(x, 1.25, cz, 0.07, 0.07, b.h, 0x2f5a3c);
        s.box(cx, 0.55, b.y + 0.06, b.w, 1.1, 0.12, 0x3a3c40, 0x44474c);
        for (let k = 0; k < 6; k++) s.box(cx, 0.12 + k * 0.17, b.y + b.h - 0.1, b.w, 0.15, 0.06, k % 2 ? 0x6a6c70 : 0x5a5c60);
        s.box(b.x + b.w + 0.5, 1.6, b.y + b.h - 0.3, 0.14, 3.2, 0.14, 0x2a2c30).box(b.x + b.w + 0.5, 3.35, b.y + b.h - 0.3, 0.12, 0.6, 1.6, 0x5a2a24);
        break;
      }
      case 'ferry': { // the ferry tied up at the terminal: a dark hull, two white decks, the bridge, the funnel, lifeboats
        s.box(cx, 0.5, cz, b.w, 1.6, b.h, 0x1a2a44, 0x5a5a56);
        s.box(cx, 0.05, b.y - 1.2, b.w * 0.6, 1.4, 2.4, 0x1a2a44); // the bow, narrowing
        s.box(cx, 2.4, cz + 1, b.w - 1, 2.2, b.h * 0.7, 0xd8d8d0, 0xb8b8b0).box(cx, 4.2, cz + 2, b.w - 2, 1.4, b.h * 0.4, 0xd8d8d0, 0xa8a8a0);
        s.box(cx, 5.4, b.y + b.h * 0.36, b.w - 2.4, 1.2, 2.4, 0xd8d8d0, 0x9a9a94);
        g.facade('z-', b.y + b.h * 0.36 - 1.22, b.x + 1.4, b.x + b.w - 1.4, 5.1, 5.7, 0xd8e8f0); // the bridge's windows, lit
        for (const [face, x] of [['x+', b.x + b.w - 0.48], ['x-', b.x + 0.48]] as const) for (let z = b.y + b.h * 0.2; z < b.y + b.h - 1.5; z += 1.6) {
          if (chance(rng, 0.15)) g.facade(face, x + (face === 'x+' ? 0.01 : -0.01), z, z + 0.9, 2.2, 2.9, 0xffd890); else s.facade(face, x, z, z + 0.9, 2.2, 2.9, 0x1a1c22);
        }
        s.prism(cx, 6.6, b.y + b.h * 0.62, 0.9, 2.6, 10, 0xc8a030).prism(cx, 8.1, b.y + b.h * 0.62, 0.92, 0.5, 10, 0x1a1a1a);
        for (const x of [b.x + 0.4, b.x + b.w - 0.4]) for (const z of [b.y + b.h * 0.45, b.y + b.h * 0.75]) s.box(x, 3.4, z, 0.8, 0.6, 2.6, 0xe86a20, 0xf07a30);
        lights.push({ pos: new Vector3(cx, 6, b.y + b.h * 0.36 - 2), color: 0xd8e8f0, kind: 'lamp', broken: false });
        break;
      }
      case 'crane': { // a tower crane over the site: a yellow lattice mast, the jib out over the frame, the counterweight, the cab
        const Y = 0xc9a227, H = b.height, J = 26;
        for (const [ox, oz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]] as const) s.box(cx + ox, H / 2, cz + oz, 0.18, H, 0.18, Y);
        for (let y = 2; y < H; y += 2.4) { s.box(cx, y, cz - 0.9, 1.8, 0.12, 0.12, Y).box(cx, y, cz + 0.9, 1.8, 0.12, 0.12, Y).box(cx - 0.9, y, cz, 0.12, 0.12, 1.8, Y).box(cx + 0.9, y, cz, 0.12, 0.12, 1.8, Y); }
        s.box(cx - J / 2 + 1, H + 0.6, cz, J, 1.0, 1.0, Y).box(cx + 5, H + 0.6, cz, 9, 0.8, 1.2, Y);
        s.box(cx + 8.4, H - 0.2, cz, 2.2, 1.6, 1.8, 0x7a7a76); // the counterweight
        s.box(cx, H + 2.4, cz, 0.3, 3.4, 0.3, Y).box(cx + 1.2, H - 0.6, cz + 1.2, 1.6, 1.6, 1.6, 0xd8d8d0);
        s.box(cx - J + 6, H - 6, cz, 0.06, 12, 0.06, 0x2a2a2a).box(cx - J + 6, H - 12, cz, 0.9, 0.5, 0.9, 0x3a3a3c); // the hook, a load on it
        g.box(cx - J + 1.4, H + 1.3, cz, 0.3, 0.3, 0.3, 0xff3a2a).box(cx, H + 4.2, cz, 0.3, 0.3, 0.3, 0xff3a2a);
        break;
      }
      case 'frame': { // a tower going up: bare concrete slabs on columns, open on every side, rebar out of the top, a net or two
        const floors = Math.max(2, Math.floor(b.height / 3.4));
        for (let f = 1; f <= floors; f++) s.box(cx, f * 3.4 - 0.15, cz, b.w, 0.3, b.h, 0x8a8a86, 0x9a9a94);
        for (let x = b.x + 0.3; x <= b.x + b.w - 0.2; x += Math.max(3, (b.w - 0.6) / Math.round((b.w - 0.6) / 4.5))) for (const z of [b.y + 0.3, cz, b.y + b.h - 0.3]) s.box(x, (floors * 3.4) / 2, z, 0.5, floors * 3.4, 0.5, 0x7a7a76);
        for (let k = 0; k < 10; k++) s.box(b.x + range(rng, 0.4, b.w - 0.4), floors * 3.4 + 0.6, b.y + range(rng, 0.4, b.h - 0.4), 0.06, 1.2, 0.06, 0x6a3a24);
        if (chance(rng, 0.7)) s.facade('z+', b.y + b.h + 0.05, b.x + 1, b.x + b.w * 0.5, 3.4, 9, 0x2a4a3a);
        break;
      }
      case 'fountain': { // a fountain on the plaza: a stone basin, black water in it, the bowl on its column, dry
        const r = b.w / 2;
        s.prism(cx, 0.35, cz, r, 0.7, 14, 0x7a7670, 0x8a8680).prism(cx, 0.4, cz, r - 0.35, 0.72, 14, 0x0e1a1e);
        s.prism(cx, 1.1, cz, 0.3, 1.6, 8, 0x7a7670).prism(cx, 1.95, cz, 1.2, 0.25, 12, 0x7a7670, 0x5a5650);
        break;
      }
      case 'caravan': { // a static caravan: cream panels, a stripe along it, its windows, the steps to the door, on blocks
        const along = b.w > b.h, cl = pick(rng, [0xd8d4c4, 0xc8ccc4, 0xd0c8b0]), stripe = pick(rng, [0x2a5a8a, 0x8a3a2a, 0x3a6a4a]);
        s.box(cx, 0.35, cz, b.w - 0.6, 0.7, b.h - 0.6, 0x2a2a2a).box(cx, 1.7, cz, b.w, 2.1, b.h, cl, 0xb8b4a8);
        s.box(cx, 2.85, cz, b.w + 0.1, 0.2, b.h + 0.1, 0x9a968c);
        if (along) {
          s.facade('z+', b.y + b.h + 0.02, b.x, b.x + b.w, 1.1, 1.3, stripe);
          for (let x = b.x + 0.8; x < b.x + b.w - 1; x += 2.2) if (chance(rng, 0.1)) g.facade('z+', b.y + b.h + 0.03, x, x + 1.2, 1.6, 2.4, 0xffd890); else s.facade('z+', b.y + b.h + 0.02, x, x + 1.2, 1.6, 2.4, 0x1a1e24);
          s.box(b.x + b.w * 0.7, 0.3, b.y + b.h + 0.5, 1, 0.6, 0.8, 0x6a6c70);
        } else {
          s.facade('x+', b.x + b.w + 0.02, b.y, b.y + b.h, 1.1, 1.3, stripe);
          for (let z = b.y + 0.8; z < b.y + b.h - 1; z += 2.2) s.facade('x+', b.x + b.w + 0.02, z, z + 1.2, 1.6, 2.4, 0x1a1e24);
        }
        break;
      }
      case 'barn': { // the barn: dark red boards, a curved tin roof (two pitches), the big doors open on the dark
        const red = new Color().setHSL(0.01, 0.45, 0.2 + b.tone * 0.08).getHex();
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, red, red);
        s.gable(cx, cz, b.w + 0.6, b.h + 0.6, b.height, 2.6, b.w > b.h, 0x4a4c4a, red);
        for (let x = b.x + 0.6; x < b.x + b.w - 0.3; x += 0.9) s.facade('z+', b.y + b.h + 0.02, x, x + 0.08, 0, b.height, 0x2a1210);
        s.facade('z+', b.y + b.h + 0.03, cx - 2.2, cx + 2.2, 0, 4.4, 0x0a0a0a);
        break;
      }
      case 'ship': vessel(b.x, b.y, b.w, b.h, b.tone, -0.3); break;
      case 'leg': // a portal crane's leg: riveted steel down to its bogie on the rail
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0x7a3226, 0x8a3c2e).box(cx, 0.35, cz, b.w + 0.3, 0.7, b.h + 1.6, 0x2a2a2c);
        break;
      case 'shed': { // a transit shed down the pier: corrugated sides, a sliding door every few yards each side under the
        // canopy, the roof's ridge along the pier, its number painted on the end
        const wall = new Color().setHSL(0.3 + b.tone * 0.25, 0.1, 0.3 + b.tone * 0.08).getHex(), dark = new Color(wall).multiplyScalar(0.7).getHex();
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, wall, wall).gable(cx, cz, b.w + 0.6, b.h + 0.4, b.height, 1.8, false, 0x2e3034, dark);
        for (const [face, x, sx] of [['x+', b.x + b.w + 0.02, 1], ['x-', b.x - 0.02, -1]] as const) {
          for (let z = b.y + 0.8; z < b.y + b.h - 0.4; z += 1.1) s.facade(face, x, z, z + 0.14, 0.2, b.height - 0.3, dark);
          for (let z = b.y + 2; z < b.y + b.h - 4.4; z += 6) {
            const open = chance(rng, 0.25);
            s.facade(face, x + sx * 0.01, z, z + 3.8, 0, 4.4, open ? 0x0c0d0e : 0x4a4038);
            if (open && chance(rng, 0.4)) g.facade(face, x + sx * 0.02, z + 0.4, z + 3.4, 0.1, 1.2, 0x8a6a3a);
          }
          s.box(x + sx * 0.7, 5, cz, 1.4, 0.18, b.h, 0x3a3c40, 0x4a4c50); // the canopy over the doors
        }
        for (const [face, z] of [['z+', b.y + b.h + 0.03], ['z-', b.y - 0.03]] as const) s.facade(face, z, cx - 1.6, cx + 1.6, b.height - 2.4, b.height - 1, 0xd8d4c8);
        break;
      }
      case 'drydock': { // the dry dock: its granite altars stepping down into the dark, the keel blocks, the ship up on them
        // (her red bottom showing, shores against her sides), the caisson shut at the end against the harbour
        s.box(cx, 0.12, b.y + 0.3, b.w + 0.8, 0.3, 0.6, 0x5a5854, 0x7a7670);
        for (const x of [b.x - 0.1, b.x + b.w + 0.1]) s.box(x, 0.12, cz, 0.6, 0.3, b.h, 0x5a5854, 0x7a7670);
        const shades = [0x3a3936, 0x302f2c, 0x262523, 0x1c1b1a];
        shades.forEach((c, k) => s.floor(b.x + k * 0.7, b.y + 0.6 + k * 0.7, b.x + b.w - k * 0.7, b.y + b.h - 1.6, 0.02 + k * 0.004, c));
        s.floor(b.x + 2.8, b.y + 3.4, b.x + b.w - 2.8, b.y + b.h - 1.6, 0.04, 0x121212);
        s.box(cx, 0.8, b.y + b.h - 0.9, b.w, 1.6, 1.4, 0x3a3c40, 0x5a5c60); // the caisson
        const sw = Math.min(b.w - 4.4, 7), sl = b.h - 14;
        for (let z = b.y + 6; z < b.y + 6 + sl; z += 3) s.box(cx, 0.3, z, 1.2, 0.5, 1, 0x5a4a36); // the keel blocks
        vessel(cx - sw / 2, b.y + 6, sw, sl, b.tone, 0.55);
        for (let z = b.y + 9; z < b.y + 4 + sl; z += 6) for (const sx of [-1, 1]) s.box(cx + sx * (sw / 2 + (b.w / 2 - sw / 2) / 2), 1.6, z, b.w / 2 - sw / 2, 0.16, 0.16, 0x6a5236); // the shores
        for (let z = b.y + 10; z < b.y + 2 + sl; z += 2.6) s.box(cx + sw / 2 + 0.6, 2.4, z, 0.08, 4.4, 0.08, 0x6a6c70); // a scaffold up one side
        lights.push({ pos: new Vector3(b.x - 1, 6, b.y + b.h * 0.3), color: 0xe8f0ff, kind: 'flood', broken: false });
        break;
      }
      case 'lighthouse': { // the lighthouse at the pier's end: white and red bands narrowing up, the gallery, the lantern lit
        const H = b.height, r = b.w / 2, n = 4;
        for (let k = 0; k < n; k++) s.prism(cx, (k + 0.5) * (H / n), cz, r - k * 0.18, H / n, 14, k % 2 ? 0xa82a22 : 0xd8d4c8, k % 2 ? 0xa82a22 : 0xd8d4c8);
        s.prism(cx, H + 0.15, cz, r + 0.5, 0.3, 14, 0x2a2a2c).prism(cx, H + 2.6, cz, r - 0.55, 0.3, 12, 0x2a2a2c);
        g.prism(cx, H + 1.25, cz, r - 0.9, 1.9, 10, 0xfff0b0);
        s.cone(cx, H + 2.75, cz, r - 0.55, 1.3, 12, 0x2a2a2c);
        g.facade('z+', b.y + b.h + 0.02, cx - 0.3, cx + 0.3, 3, 3.8, 0xffd890);
        lights.push({ pos: new Vector3(cx, H + 1.4, cz), color: 0xfff0b0, kind: 'lamp', broken: false });
        break;
      }
      case 'fishmarket': { // the fish market: an open hall on green iron columns under a glazed lantern roof, its stalls and
        // the boxes of the last catch nobody sold, a lamp or two still lit; its back wall to the street behind
        const C = 0x2a4034, H = b.height;
        s.floor(b.x, b.y, b.x + b.w, b.y + b.h, 0.18, 0x4a4c48);
        s.box(cx, H / 2, b.y + 0.3, b.w, H, 0.6, 0x5a4a3e, 0x5a4a3e);
        for (let x = b.x + 0.3; x <= b.x + b.w - 0.2; x += (b.w - 0.6) / Math.max(1, Math.round((b.w - 0.6) / 4))) for (const z of [b.y + b.h - 0.3, cz]) s.box(x, H / 2, z, 0.35, H, 0.35, C);
        for (const x of [b.x + 0.3, b.x + b.w - 0.3]) s.box(x, H / 2, cz, 0.35, H, b.h, C);
        s.gable(cx, cz, b.w + 0.8, b.h + 0.8, H, 2.2, true, 0x3a4a4e, 0x2a3a34);
        s.box(cx, H + 1.6, cz, b.w * 0.7, 1, 2.2, 0x3a4a4e, 0x5a7078);
        g.facade('z+', b.y + b.h + 0.45, cx - b.w * 0.3, cx + b.w * 0.3, H + 1.25, H + 1.9, 0x6a8890);
        for (let x = b.x + 2; x < b.x + b.w - 2; x += 4) for (const z of [b.y + 3, b.y + 7.5]) {
          s.box(x, 0.45, z, 2.6, 0.9, 1.4, 0x6a6c68, 0x8a8c88);
          if (chance(rng, 0.6)) s.box(x + range(rng, -0.6, 0.6), 1.1, z, 0.9, 0.4, 0.6, chance(rng, 0.5) ? 0x2a5a8a : 0xd8d8d0);
        }
        for (let k = 0; k < 2; k++) {
          const x = b.x + b.w * (0.3 + k * 0.4);
          s.box(x, H - 0.8, cz, 0.05, 1.2, 0.05, 0x1a1a1a);
          if (chance(rng, 0.6)) { g.box(x, H - 1.5, cz, 0.5, 0.3, 0.5, 0xffd890); lights.push({ pos: new Vector3(x, H - 1.8, cz), color: 0xffd890, kind: 'lamp', broken: false }); }
        }
        s.facade('z+', b.y + b.h + 0.42, cx - 3.5, cx + 3.5, H - 0.9, H - 0.1, 0x1a2a3a); // the sign, its letters gone
        break;
      }
      case 'hedge': { // a clipped hedge, darker at its foot, uneven along the top
        const along = b.w > b.h, len = along ? b.w : b.h, c = pick(rng, [0x1c3a1e, 0x1f4020, 0x224424]);
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, c, new Color(c).offsetHSL(0, 0, 0.04).getHex());
        for (let k = 1.5; k < len - 1; k += range(rng, 2, 4)) s.box(along ? b.x + k : cx, b.height + 0.1, along ? cz : b.y + k, along ? 1.2 : b.w * 0.9, 0.25, along ? b.h * 0.9 : 1.2, c);
        break;
      }
      case 'gatehouse': { // the gatehouse: a little rendered lodge, its window lit, the barrier arm across the avenue; or a gate pier
        if (b.w < 3) { s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0xb8ae98, 0xc8bea8).box(cx, b.height + 0.25, cz, b.w + 0.3, 0.3, b.h + 0.3, 0x8a8478); g.box(cx, b.height + 0.6, cz, 0.35, 0.4, 0.35, 0xffd890); break; }
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0xc8bea8, 0xd8cebc);
        s.gable(cx, cz, b.w + 0.8, b.h + 0.8, b.height, 1.4, true, 0x2a2d33, 0xb8ae98);
        g.facade('x-', b.x - 0.03, b.y + 1, b.y + b.h - 1, 1.1, 2.3, 0xffd890);
        s.box(b.x - 0.5, 0.6, b.y + b.h + 0.5, 0.5, 1.2, 0.5, 0x3a3c40);
        for (let k = 0; k < 7; k++) s.box(b.x - 1.4 - k * 1.2, 1.05, b.y + b.h + 0.5, 1.2, 0.14, 0.14, k % 2 ? 0xd8d8d0 : 0xc82020); // the barrier, down
        lights.push({ pos: new Vector3(b.x - 1, 2.6, cz), color: 0xffd890, kind: 'lamp', broken: false });
        break;
      }
      case 'shop': {
        if (redZone || yards || midtown || docks) { cityFront(b, true); break; }
        if (lakeside) { lodge(b, true); break; }
        if (estate) { villa(b, true); break; }
        tower(b, 0.08, 0.3);
        // awning and a lit window on the street side
        const awn = pick(rng, [0x7a2a24, 0x245a6a, 0x6a5a24, 0x3a3a44]);
        s.box(cx, 2.9, b.y + b.h + 0.6, b.w * 0.8, 0.15, 1.2, awn);
        if (chance(rng, 0.35)) g.facade('z+', b.y + b.h + 0.03, b.x + 1, b.x + b.w - 1, 0.6, 2.3, 0xd8c08a);
        else if (chance(rng, 0.5)) for (let x = b.x + 1.2; x < b.x + b.w - 1; x += 0.9) s.box(x, 1.45, b.y + b.h + 0.05, 0.8, 1.8, 0.05, 0x6a5236); // boarded up
        else s.disc(cx, b.y + b.h + 1, 1.2, 0.02, 0x5a6068, 8, 0.6, int(rng, 1, 1e6)); // the window is glass on the pavement
        break;
      }
      case 'house': if (estate) villa(b, false); else house(b); break;
      case 'warehouse': {
        if (edge) { // a retail park's shed: grey cladding, its sign band, the glazed entrance, the trolley bay
          const clad = new Color().setHSL(0.58, 0.04, 0.42 + b.tone * 0.1).getHex(), sign = pick(rng, [0xc8302a, 0x2a5aa8, 0xe8a020, 0x3a8a3a, 0xd85a1a]);
          s.box(cx, b.height / 2, cz, b.w, b.height, b.h, clad, 0x3a3c3e);
          const f = b.y + b.h + 0.02;
          s.facade('z+', f, b.x, b.x + b.w, b.height - 1.6, b.height - 0.2, sign).facade('z-', b.y - 0.02, b.x, b.x + b.w, b.height - 1.6, b.height - 0.2, sign);
          g.facade('z+', f + 0.01, cx - 2.2, cx + 2.2, b.height - 1.4, b.height - 0.4, 0xf0f0e8);
          if (chance(rng, 0.4)) g.facade('z+', f + 0.01, cx - 3, cx + 3, 0, 3, 0xd8e0e0); else s.facade('z+', f, cx - 3, cx + 3, 0, 3, 0x14181c);
          s.box(cx + 5, 1.2, b.y + b.h + 1.5, 3, 2.4, 2, 0x5a5c60, 0x6a6c70);
          break;
        }
        const base = new Color().setHSL(0.55 + b.tone * 0.1, 0.06, 0.2 + b.tone * 0.08);
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, base.getHex(), base.clone().offsetHSL(0, 0, -0.05).getHex());
        if (docks) { // a dock warehouse: a row of pitched roofs side by side, their gables to the street
          const n = Math.max(1, Math.round(b.w / 9)), sw = b.w / n;
          for (let k = 0; k < n; k++) s.gable(b.x + sw * (k + 0.5), cz, sw, b.h + 0.3, b.height, Math.min(2.6, sw * 0.3), false, 0x2e2a28, base.getHex());
        }
        for (let x = b.x + 0.8; x < b.x + b.w - 0.5; x += 1.2) {
          s.facade('z+', b.y + b.h + 0.02, x, x + 0.12, 0.2, b.height - 0.2, 0x1a1c1f);
          s.facade('z-', b.y - 0.02, x, x + 0.12, 0.2, b.height - 0.2, 0x1a1c1f);
        }
        s.facade('z+', b.y + b.h + 0.03, cx - 2.5, cx + 2.5, 0.15, 4.2, 0x5a5048); // roller door
        if (chance(rng, 0.5)) g.facade('z+', b.y + b.h + 0.04, cx - 0.4, cx + 0.4, 4.6, 4.9, 0xffe6a0);
        break;
      }
      case 'container': {
        const col = CONTAINER_COLORS[Math.floor(b.tone * CONTAINER_COLORS.length)]!;
        const dark = new Color(col).multiplyScalar(0.55).getHex();
        const tiers = b.height > 6 ? 3 : b.height > 3 ? 2 : 1;
        for (let t = 0; t < tiers; t++) {
          const c2 = t === 0 ? col : CONTAINER_COLORS[(Math.floor(b.tone * 7) + 2) % CONTAINER_COLORS.length]!;
          s.box(cx, t * 2.7 + 1.35, cz, b.w, 2.6, b.h, c2, new Color(c2).multiplyScalar(0.8).getHex());
        }
        for (let z = b.y + 0.6; z < b.y + b.h - 0.3; z += 0.9) s.facade('x+', b.x + b.w + 0.02, z, z + 0.15, 0.1, b.height - 0.1, dark);
        break;
      }
      case 'car': car(b, false); break;
      case 'wreck': car(b, true); break;
      case 'dumpster':
        s.box(cx, 0.95, cz, b.w, 1.6, b.h, 0x23402c, 0x1d3324);
        s.box(cx, 1.85, cz, b.w + 0.1, 0.12, b.h + 0.1, 0x1a2a1f);
        break;
      case 'barrel': {
        const fire = b.tone > 0.5;
        s.prism(cx, 0.65, cz, 0.45, 1.3, 8, fire ? 0x3a2a1e : 0x6e3b1e, 0x1a1410);
        if (fire) {
          g.prism(cx, 1.45, cz, 0.32, 0.5, 6, 0xff7a1a, 0xffb347);
          g.prism(cx + 0.05, 1.8, cz - 0.05, 0.16, 0.45, 5, 0xffc04d, 0xffe08a);
          lights.push({ pos: new Vector3(cx, 2.2, cz), color: 0xff7a2a, kind: 'fire', broken: true });
        }
        break;
      }
      case 'barricade': {
        const along = b.w > b.h;
        const len = along ? b.w : b.h;
        for (const t of [-0.4, 0.4]) s.box(along ? cx + t * len : cx, 0.55, along ? cz : cz + t * len, 0.15, 1.1, 0.15, 0x3b3b3b);
        for (let k = 0; k < 6; k++) {
          const o = -len / 2 + (k + 0.5) * (len / 6);
          s.box(along ? cx + o : cx, 1.15, along ? cz : cz + o, along ? len / 6 : 0.12, 0.35, along ? 0.12 : len / 6, k % 2 === 0 ? 0xb8402e : 0xd8d3c8);
        }
        break;
      }
      case 'tree': if (forest) { forestTree(b); break; } {
        s.prism(cx, 1.4, cz, 0.22, 2.8, 6, 0x3a2a1c);
        s.prism(cx, 3.6, cz, 1.9, 2.4, 8, 0x1c3320, 0x22402a);
        s.prism(cx, 5.3, cz, 1.25, 1.6, 8, 0x1f3a24, 0x274a2e);
        break;
      }
      case 'deadtree': if (forest) { deadTree(b); break; } {
        s.prism(cx, 2.4, cz, 0.2, 4.8, 5, 0x2a241e);
        s.box(cx + 0.6, 3.4, cz, 1.2, 0.12, 0.12, 0x2a241e);
        s.box(cx - 0.4, 4.1, cz + 0.2, 0.9, 0.12, 0.12, 0x2a241e);
        s.box(cx, 2.8, cz - 0.5, 0.12, 0.12, 1, 0x2a241e);
        break;
      }
      case 'fence': if (campus && b.height > 3) { // the security fence: concrete posts leaning out at the top, the wire, coils of razor wire
          const along = b.w > b.h, len = along ? b.w : b.h;
          for (let k = 0; k <= len; k += 2.5) s.box(along ? b.x + k : cx, b.height / 2, along ? cz : b.y + k, 0.18, b.height, 0.18, 0x8a8a86);
          s.box(cx, b.height / 2, cz, along ? len : 0.03, b.height - 0.2, along ? 0.03 : len, 0x4a5058);
          s.box(cx, b.height + 0.2, cz, along ? len : 0.4, 0.4, along ? 0.4 : len, 0x8a8e94, 0x9a9ea4); // the razor wire's coil along the top
          break;
        }
        if (estate && b.height > 2.5) { // the tennis courts' wire: posts, the mesh between them
          const along = b.w > b.h, len = along ? b.w : b.h;
          for (let k = 0; k <= len; k += 3) s.box(along ? b.x + k : cx, b.height / 2, along ? cz : b.y + k, 0.1, b.height, 0.1, 0x2a2c30);
          s.box(cx, b.height / 2, cz, along ? len : 0.03, b.height - 0.1, along ? 0.03 : len, 0x3a4048);
          break;
        } else if (estate) { // the estate's wall: rendered blockwork, a coping along the top, a pier every length
          s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0xb8ae98, 0xc8bea8).box(cx, b.height + 0.08, cz, b.w + 0.1, 0.16, b.h + 0.3, 0x8a8478);
          s.box(b.x + 0.3, b.height / 2 + 0.1, cz, 0.6, b.height + 0.2, b.h + 0.4, 0xa89e88, 0x8a8478);
          break;
        }
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, pal?.flatRoofs ? 0x8a6a48 : 0x5d6066, pal?.flatRoofs ? 0x9a7a58 : 0x6a6d73); break; // a mud wall in the desert
      case 'cactus': { // a saguaro: the trunk, an arm or two turned up
        s.prism(cx, 1.6, cz, 0.32, 3.2, 7, 0x3a5a2a, 0x4a6a34);
        for (const side of [-1, 1]) {
          if (!chance(rng, 0.7)) continue;
          const y = range(rng, 1.2, 2.2), ax = cx + side * 0.6;
          s.box(cx + side * 0.35, y, cz, 0.6, 0.38, 0.38, 0x3a5a2a);
          s.prism(ax, y + 0.55, cz, 0.22, 1.1, 6, 0x3a5a2a, 0x4a6a34);
        }
        break;
      }
      case 'rock': s.prism(cx, b.height / 2, cz, Math.min(b.w, b.h) / 2 + 0.2, b.height, 6, 0x5a4e40, 0x6a5e4e); break;
      case 'jack': { // an oil pump jack: the frame, the walking beam, the horse head over the well
        const alongZ = b.h > b.w, L = alongZ ? b.h : b.w;
        const at = (t: number, y: number, w: number, h: number, d: number, c: number) => (alongZ ? s.box(cx, y, cz + t, w, h, d, c) : s.box(cx + t, y, cz, d, h, w, c));
        at(0, 0.2, 2.2, 0.4, L, 0x3a3c40); // skid
        at(-L * 0.05, 1.8, 0.5, 3.2, 0.5, 0x4a4e54); // samson post
        at(-L * 0.1, 3.5, 0.45, 0.45, L * 0.8, 0xc8a020); // walking beam
        at(L * 0.33, 3.0, 0.5, 1.5, 0.9, 0xc8a020); // horse head
        at(-L * 0.35, 1.2, 1.4, 1.6, 1.6, 0x2a2c30); // gearbox and counterweights
        at(L * 0.4, 1.1, 0.12, 2.2, 0.12, 0x1a1a1a); // the polished rod into the well
        break;
      }
      case 'tank': { // a round storage tank, a ladder up its side, rust bleeding down
        const r = Math.min(b.w, b.h) / 2;
        s.prism(cx, b.height / 2, cz, r, b.height, 16, 0xb8b4aa, 0x9a968c);
        s.facade('z+', cz + r * 0.98, cx - 0.4, cx + 0.4, 0, b.height, 0x3a3c40);
        for (let k = 0; k < 3; k++) { const x = cx + range(rng, -r * 0.7, r * 0.7); s.facade('z+', cz + r + 0.01, x, x + range(rng, 0.2, 0.6), b.height * range(rng, 0.2, 0.6), b.height - 0.2, 0x6a4a30); }
        if (chance(rng, 0.4)) g.box(cx, b.height + 0.2, cz, 0.3, 0.3, 0.3, 0xff3a2a);
        break;
      }
      case 'ruin': ruin(b); break;
      case 'trunk': { // a fallen tree: the trunk along the ground, its root plate torn up at one end, a broken branch or two
        const alongX = b.w > b.h, L = alongX ? b.w : b.h, end = chance(rng, 0.5) ? 1 : -1;
        s.box(cx, 0.45, cz, alongX ? L : 0.85, 0.85, alongX ? 0.85 : L, 0x3a2c1e, 0x46362a);
        const ex = alongX ? cx + (end * L) / 2 : cx, ez = alongX ? cz : cz + (end * L) / 2;
        s.box(ex, 0.9, ez, alongX ? 0.4 : 2.2, 1.8, alongX ? 2.2 : 0.4, 0x2a2016, 0x3a3020); // the root plate, earth still on it
        for (let k = int(rng, 1, 3); k > 0; k--) {
          const t = range(rng, -0.3, 0.35) * L, side = chance(rng, 0.5) ? 1 : -1;
          s.box(alongX ? cx + t : cx + side * 0.9, 0.7, alongX ? cz + side * 0.9 : cz + t, alongX ? 0.14 : 1.6, 0.14, alongX ? 1.6 : 0.14, 0x3a2c1e);
        }
        break;
      }
      case 'front': front(b); break;
      case 'derrick': { // a drilling rig: the rig floor on its substructure, the derrick tapering up to the crown, its lights
        const H = b.height, fl = 3, half = b.w / 2;
        s.box(cx, fl / 2, cz, b.w, fl, b.h, 0x5a5c60, 0x4a4c50); // substructure
        s.box(cx, fl + 0.1, cz, b.w + 1, 0.2, b.h + 1, 0x3a3c40); // the rig floor
        for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) { // four legs, leaning in: stacked, each a little further in
          for (let k = 0; k < 4; k++) { const t0 = k / 4, r = half * (1 - t0 * 0.7) - 0.2; s.box(cx + ox * r, fl + (H - fl) * (t0 + 0.125), cz + oz * r, 0.22, (H - fl) / 4 + 0.1, 0.22, 0xc8a020); }
        }
        for (let k = 1; k < 8; k++) { const t0 = k / 8, r = half * (1 - t0 * 0.7) - 0.2, y = fl + (H - fl) * t0; s.box(cx, y, cz - r, r * 2, 0.1, 0.1, 0xb89018).box(cx, y, cz + r, r * 2, 0.1, 0.1, 0xb89018).box(cx - r, y, cz, 0.1, 0.1, r * 2, 0xb89018).box(cx + r, y, cz, 0.1, 0.1, r * 2, 0xb89018); }
        s.box(cx, H + 0.3, cz, half * 0.7 + 0.6, 0.6, half * 0.7 + 0.6, 0x5a5c60); // the crown block
        g.box(cx, H + 0.8, cz, 0.3, 0.3, 0.3, 0xff3020); // the warning light
        for (const y of [H * 0.4, H * 0.7]) g.box(cx + half * 0.5, y, cz + half * 0.55, 0.25, 0.25, 0.1, 0xfff0c0);
        lights.push({ pos: new Vector3(cx, fl + 4, cz + b.h / 2 + 1), color: 0xfff0c0, kind: 'flood', broken: false });
        break;
      }
      case 'flarestack': { // a tall stack on guy wires, the gas burning off at its top in a long ragged flame
        s.prism(cx, b.height / 2, cz, 0.45, b.height, 8, 0x6a6c70, 0x4a4c50);
        for (const [ox, oz] of [[-1, -1], [1, -1], [0, 1.2]] as const) s.box(cx + ox * 2.5, 0.2, cz + oz * 2.5, 0.4, 0.4, 0.4, 0x3a3c40);
        g.cone(cx, b.height, cz, 0.9, 3.2, 6, 0xff6a1a, 0xffd060).cone(cx + 0.3, b.height + 0.4, cz - 0.2, 0.5, 4.2, 5, 0xffb040, 0xfff0a0);
        lights.push({ pos: new Vector3(cx, b.height + 1, cz), color: 0xff8030, kind: 'fire', broken: true });
        break;
      }
      case 'pipe': { // a pipeline on H-frame supports, a little off the sand
        const horiz = b.w > b.h, L = horiz ? b.w : b.h;
        if (horiz) s.box(cx, 0.85, cz, L, 0.5, 0.5, 0x7a7c80, 0x8a8c90); else s.box(cx, 0.85, cz, 0.5, 0.5, L, 0x7a7c80, 0x8a8c90);
        for (let u = 0.6; u < L; u += 3) {
          const x = horiz ? b.x + u : cx, z = horiz ? cz : b.y + u;
          s.box(x, 0.3, z, horiz ? 0.15 : 1.0, 0.6, horiz ? 1.0 : 0.15, 0x4a3c30);
        }
        break;
      }
      case 'saltheap': { // a heap of salt, white and stepped, a darker skirt where it has been rained on
        const r = Math.min(b.w, b.h) / 2;
        s.cone(cx, 0, cz, r, b.height, 8, 0xc8c4ba, 0xe8e6e0).cone(cx + r * 0.25, 0, cz - r * 0.2, r * 0.7, b.height * 0.75, 7, 0xd0ccc2, 0xeeece6);
        break;
      }
      case 'pond': { // an evaporation pond: brine pink with algae, a crust of salt round its edge, a low dike
        s.box(cx, 0.15, cz, b.w, 0.3, b.h, 0x8a7a68, 0x9a8a76);
        s.floor(b.x + 0.5, b.y + 0.5, b.x + b.w - 0.5, b.y + b.h - 0.5, 0.32, b.tone > 0.5 ? 0x8a5a66 : 0x6a7a80);
        s.floor(b.x + 0.5, b.y + 0.5, b.x + b.w - 0.5, b.y + 1.1, 0.33, 0xd8d4ca);
        break;
      }
      case 'bleachers': { // stepped benches for the crowd at the speed trials, a rail behind
        for (let k = 0; k < 4; k++) s.box(cx, 0.35 + k * 0.7, b.y + b.h - 0.5 - k * 1.0, b.w, 0.18, 0.9, 0x8a8c90, 0xa8aab0).box(cx, 0.17 + k * 0.35, b.y + b.h - 0.5 - k * 1.0, b.w, 0.34 + k * 0.7, 0.1, 0x4a4c50);
        s.box(cx, 3.2, b.y + 0.1, b.w, 0.8, 0.08, 0x5a5c60);
        break;
      }
      case 'plane': { // a light plane nosed over: fuselage tipped onto its propeller, one wing in the salt, the tail up
        const m = s.mark();
        s.box(cx, 1.2, cz, 1.1, 1.1, 6.5, 0xd8d4c8, 0xe8e4d8).box(cx, 1.6, cz + 0.4, 8.5, 0.12, 1.6, 0xc82a20, 0xd83a30); // body, wing
        s.box(cx, 2.2, cz - 3.0, 0.12, 1.4, 1.0, 0xc82a20).box(cx, 1.6, cz - 3.0, 3.0, 0.1, 0.8, 0xd8d4c8); // tail
        s.box(cx, 1.2, cz + 3.4, 0.08, 1.8, 0.2, 0x2a2a2a); // the bent propeller
        s.tiltZ(m, 0.18, cx, 0.6);
        break;
      }
      case 'conveyor': { // a belt on a lattice, climbing to the top of the heap
        for (let k = 0; k < 4; k++) { const x = b.x + (k + 0.5) * (b.w / 4); s.box(x, (0.5 + k) * b.height / 8, cz, 0.2, (1 + k * 2) * b.height / 8, 0.9, 0x5a5c60); }
        const m = s.mark(); s.box(cx, b.height / 2, cz, b.w * 1.05, 0.25, 1.1, 0x2a2a2c, 0x3a3a3c); s.tiltZ(m, Math.atan2(b.height * 0.8, b.w), cx, b.height / 2);
        break;
      }
      case 'windsock': // a pole and an orange sock, hanging limp
        s.box(cx, b.height / 2, cz, 0.12, b.height, 0.12, 0xd0d0d0).box(cx + 0.7, b.height - 0.5, cz, 1.4, 0.4, 0.4, 0xff7a1a);
        break;
      case 'sign': { // the motel's sign high on its pole, the neon half dead
        s.box(cx, b.height / 2, cz, 0.3, b.height, 0.3, 0x3a3c40).box(cx, b.height - 1.2, cz, 4.2, 2.0, 0.3, 0x1a2a3a);
        g.facade('z+', cz + 0.16, cx - 1.8, cx + 1.4, b.height - 1.8, b.height - 0.6, 0xff4a8a);
        lights.push({ pos: new Vector3(cx, b.height - 1.2, cz + 1.5), color: 0xff5a9a, kind: 'lamp', broken: true });
        break;
      }
      case 'pit': { // a brine pit: black, oily water in a lined pit, a bank of spoil round it
        s.box(cx, 0.2, cz, b.w, 0.4, b.h, 0x4a3c2c, 0x5a4a36);
        s.floor(b.x + 0.6, b.y + 0.6, b.x + b.w - 0.6, b.y + b.h - 0.6, 0.42, 0x0a0c0e);
        g.floor(b.x + 1.5, b.y + 1.2, b.x + b.w * 0.5, b.y + 1.5, 0.43, 0x2a3a4a); // a sheen on it
        break;
      }
      case 'watertower': { // a round wooden tank on four braced legs, a cone of a roof, a ladder up
        const r = Math.min(b.w, b.h) / 2, legs = b.height * 0.62;
        for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) s.box(cx + ox * r * 0.7, legs / 2, cz + oz * r * 0.7, 0.3, legs, 0.3, 0x3a2c1e);
        for (const y of [legs * 0.35, legs * 0.7]) s.box(cx, y, cz - r * 0.7, r * 1.4, 0.14, 0.14, 0x3a2c1e).box(cx, y, cz + r * 0.7, r * 1.4, 0.14, 0.14, 0x3a2c1e).box(cx - r * 0.7, y, cz, 0.14, 0.14, r * 1.4, 0x3a2c1e).box(cx + r * 0.7, y, cz, 0.14, 0.14, r * 1.4, 0x3a2c1e);
        s.box(cx, legs + 0.1, cz, r * 2.1, 0.2, r * 2.1, 0x3a2c1e);
        s.prism(cx, legs + 0.2 + (b.height - legs - 1.2) / 2, cz, r, b.height - legs - 1.2, 12, 0x6a5038, 0x5a4430);
        for (const y of [legs + 0.8, b.height - 1.8]) s.prism(cx, y, cz, r + 0.06, 0.14, 12, 0x2a2420);
        s.cone(cx, b.height - 1.0, cz, r + 0.3, 1.4, 12, 0x4a3a2c, 0x3a2c20);
        s.box(cx, b.height * 0.45, cz + r * 0.72, 0.5, b.height * 0.9, 0.08, 0x2a2420); // the ladder
        break;
      }
      case 'windpump': { // a steel lattice tower, a wheel of blades on top, a tail vane
        const H = b.height;
        for (const [ox, oz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) s.box(cx + ox * 0.6, H / 2 - 0.5, cz + oz * 0.6, 0.12, H - 1, 0.12, 0x5a5c60);
        for (let y = 1.5; y < H - 1; y += 2) s.box(cx, y, cz + 0.6, 1.2, 0.08, 0.08, 0x5a5c60).box(cx, y, cz - 0.6, 1.2, 0.08, 0.08, 0x5a5c60);
        const m = s.mark(), hub = H - 0.2;
        for (let k = 0; k < 12; k++) { const m2 = s.mark(); s.box(cx + 0.95, hub, cz + 0.75, 1.5, 0.22, 0.04, 0x9a9ca0); s.tiltZ(m2, (k / 12) * Math.PI * 2 + range(rng, 0, 0.2), cx, hub); }
        void m;
        s.box(cx, hub, cz + 0.6, 0.3, 0.3, 0.5, 0x3a3c40).box(cx, hub, cz - 1.2, 0.08, 0.9, 1.6, 0x8a8c90); // hub, tail vane
        break;
      }
      case 'mesa': { // layered rock standing out of the desert: each band a little in from the one below, a flat top
        const layers = Math.max(3, Math.round(b.height / 2.4)), lh = b.height / layers;
        for (let k = 0; k < layers; k++) {
          const inset = k * 0.35 + range(rng, 0, 0.3), c = new Color().setHSL(0.05 + b.tone * 0.03, 0.36, 0.24 + (k % 2) * 0.05 + b.tone * 0.05);
          s.box(cx + range(rng, -0.2, 0.2), k * lh + lh / 2, cz + range(rng, -0.2, 0.2), Math.max(1, b.w - inset * 2), lh, Math.max(1, b.h - inset * 2), c.getHex(), c.clone().offsetHSL(0, -0.05, 0.06).getHex());
        }
        for (let k = int(rng, 2, 5); k > 0; k--) s.prism(b.x + range(rng, -1, b.w + 1), 0.5, b.y + range(rng, -1, b.h + 1), range(rng, 0.6, 1.3), 1, 5, 0x5a4232, 0x6a5040); // fallen boulders at its foot
        break;
      }
      case 'pole': // a power pole: the pole, a crossarm with insulators (the wires are strung after)
        s.box(cx, b.height / 2, cz, 0.28, b.height, 0.28, 0x3a2c20).box(cx, b.height - 0.6, cz, 0.16, 0.16, 2.4, 0x3a2c20);
        for (const o of [-1, 0.2, 1]) s.box(cx, b.height - 0.4, cz + o, 0.1, 0.25, 0.1, 0x8a9098);
        break;
      case 'church': { // St Brennan's: a stone nave under slate, the tower at its west end with its spire, the clock lit
        const tw = Math.min(4, b.h - 1), tx = b.x + tw / 2 + 0.2;
        s.box(cx + tw / 2, b.height / 2, cz, b.w - tw, b.height, b.h, 0x6a6660, 0x5a5650);
        s.gable(cx + tw / 2, cz, b.w - tw + 0.6, b.h + 0.6, b.height, 3.6, true, 0x262a30, 0x5a5650);
        s.box(tx, (b.height + 7) / 2, cz, tw, b.height + 7, tw, 0x726e66, 0x5a5650);
        s.cone(tx, b.height + 7, cz, tw * 0.62, 8, 4, 0x2a2d33);
        g.facade('z+', cz + tw / 2 + 0.03, tx - 0.6, tx + 0.6, b.height + 4, b.height + 5.2, 0xf0e0b0); // the clock
        for (let x = b.x + tw + 1.4; x < b.x + b.w - 1; x += 3) for (const [face, z] of [['z+', b.y + b.h + 0.03], ['z-', b.y - 0.03]] as const) {
          if (chance(rng, 0.3)) g.facade(face, z, x, x + 0.9, 2.2, 5.2, 0xd8a860); else s.facade(face, z, x, x + 0.9, 2.2, 5.2, 0x1a1c22);
        }
        s.facade('x-', b.x - 0.02, cz - 0.8, cz + 0.8, 0.1, 3.2, 0x2a1d14); // the west door, in the tower
        lights.push({ pos: new Vector3(tx, b.height + 4.6, cz + tw / 2 + 1), color: 0xf0e0b0, kind: 'lamp', broken: false });
        break;
      }
      case 'boxcar': case 'tankcar': case 'hopper': case 'flatcar': case 'loco': { // wagons standing on the sidings
        const along = b.w > b.h, L = along ? b.w : b.h, W = along ? b.h : b.w;
        const bx = (l: number, h: number, w: number, y: number, o: number, c: number, t = c) => along ? s.box(cx + o, y, cz, l, h, w, c, t) : s.box(cx, y, cz + o, w, h, l, c, t);
        bx(L - 1.2, 0.5, W - 0.6, 0.55, 0, 0x1a1a1a); // the underframe, the bogies
        for (const o of [-L / 2 + 1.6, L / 2 - 1.6]) bx(2, 0.7, W - 0.4, 0.4, o, 0x141414);
        const c = new Color(b.kind === 'loco' ? pick(rng, [0xb8902a, 0x2a4a7a, 0x8a2a22]) : pick(rng, [0x6a3424, 0x4a3a2e, 0x3a4a3a, 0x5a5048, 0x2a3a4a])).multiplyScalar(0.8 + b.tone * 0.3).getHex();
        const dark = new Color(c).multiplyScalar(0.75).getHex();
        if (b.kind === 'boxcar') {
          bx(L, b.height - 0.9, W, 0.9 + (b.height - 0.9) / 2, 0, c, dark);
          if (along) for (const sd of [1, -1]) s.facade(sd > 0 ? 'z+' : 'z-', cz + sd * (W / 2 + 0.02), cx - 1.2, cx + 1.2, 1.0, b.height - 0.2, dark);
          else for (const sd of [1, -1]) s.facade(sd > 0 ? 'x+' : 'x-', cx + sd * (W / 2 + 0.02), cz - 1.2, cz + 1.2, 1.0, b.height - 0.2, dark);
          if (chance(rng, 0.3)) bx(L * 0.6, 0.05, W * 0.6, b.height + 0.03, 0, 0x2a2a2a); // a tarp over a hole in the roof
        } else if (b.kind === 'tankcar') {
          if (along) { const mk = s.mark(); s.prism(cx, 2.1, cz, W / 2 - 0.15, L - 0.8, 10, c, dark); s.tiltZ(mk, Math.PI / 2, cx, 2.1); } // the barrel, lying along the wagon
          else bx(L - 0.8, W - 0.3, W - 0.3, 2.1, 0, c, dark);
          bx(1.2, 0.5, 1.2, b.height - 0.1, 0, dark); // the dome
          bx(0.1, 0.4, W + 0.1, 2.1, -L * 0.3, 0xd8c8a0); // a hazard band
        } else if (b.kind === 'hopper') {
          bx(L, b.height - 1.6, W, 1.6 + (b.height - 1.6) / 2, 0, c, 0x2a2622);
          for (const o of [-L / 4, L / 4]) bx(L / 3, 0.8, W - 0.8, 1.0, o, dark);
        } else if (b.kind === 'flatcar') {
          bx(L, 0.35, W, 1.05, 0, 0x3a3a3c);
          if (b.height > 2) { const cc = CONTAINER_COLORS[Math.floor(b.tone * CONTAINER_COLORS.length)]!; bx(L - 0.6, 2.6, W - 0.2, 2.55, 0, cc, new Color(cc).multiplyScalar(0.8).getHex()); }
        } else { // a locomotive: the long hood, the cab at one end, its lights
          bx(L * 0.62, 2.6, W - 0.6, 2.2, -L * 0.15, c, dark);
          bx(L * 0.24, 3.3, W, 2.55, L * 0.32, c, dark);
          bx(L * 0.24 - 0.4, 0.8, W + 0.04, 3.2, L * 0.32, 0x141a20); // the cab's windows
          bx(0.3, 0.3, W * 0.8, 1.3, -L / 2 + 0.1, 0xd8b020); // the stripe on its nose
          if (chance(rng, 0.4)) G(cx, cz).box(along ? cx - L / 2 - 0.02 : cx, 2.8, along ? cz : cz - L / 2 - 0.02, along ? 0.05 : 0.4, 0.3, along ? 0.4 : 0.05, 0xfff0c0);
        }
        break;
      }
      case 'signalbox': { // the yard's control tower: a brick shaft, the glazed cab on top looking over the yard, lit
        s.box(cx, (b.height - 3.4) / 2, cz, b.w - 1.6, b.height - 3.4, b.h - 1.6, 0x4a2e24, 0x3a3a3c);
        s.box(cx, b.height - 1.7, cz, b.w, 3.4, b.h, 0x2a3036, 0x2a2c30);
        for (const [face, plane, a0, a1] of [['z+', b.y + b.h + 0.02, b.x + 0.3, b.x + b.w - 0.3], ['z-', b.y - 0.02, b.x + 0.3, b.x + b.w - 0.3], ['x+', b.x + b.w + 0.02, b.y + 0.3, b.y + b.h - 0.3], ['x-', b.x - 0.02, b.y + 0.3, b.y + b.h - 0.3]] as const) g.facade(face, plane, a0, a1, b.height - 2.9, b.height - 0.9, 0xd8c890);
        s.box(cx, b.height + 0.25, cz, b.w + 0.6, 0.5, b.h + 0.6, 0x2a2a2a);
        for (let y = 1.2; y < b.height - 4; y += 3) s.facade('z+', b.y + b.h - 0.78, cx - 0.5, cx + 0.5, y, y + 1.4, 0x14171c);
        lights.push({ pos: new Vector3(cx, b.height - 2, cz), color: 0xffd890, kind: 'lamp', broken: false });
        break;
      }
      case 'engineshed': { // the engine shed: soot-black brick, a roof of smoke vents, four arched doors to the tracks
        const front = b.north ? b.y - 0.02 : b.y + b.h + 0.02, face = b.north ? 'z-' : 'z+';
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0x3a2620, 0x2a2a2c);
        for (let k = 0; k < 4; k++) {
          const dx = b.x + 3 + k * 8;
          s.facade(face, front, dx - 2.2, dx + 2.2, 0, 5.6, 0x0a0a0b);
          s.facade(face, front + (b.north ? -0.01 : 0.01), dx - 2.5, dx + 2.5, 5.6, 6.1, 0x6a5a48);
          s.box(dx, b.height + 0.35, cz, 2.4, 0.7, b.h - 3, 0x2a2a2c, 0x161616); // the smoke vents along the roof
        }
        for (let z = b.y + 2; z < b.y + b.h - 2; z += 3) { s.facade('x+', b.x + b.w + 0.02, z, z + 1.4, 3, 6, 0x14171c); s.facade('x-', b.x - 0.02, z, z + 1.4, 3, 6, 0x14171c); }
        break;
      }
      case 'twall': { // the army's T-walls: tall concrete slabs side by side on their feet, a red band, stencils; or one pushed over
        const along = b.w > b.h, L = along ? b.w : b.h, conc = new Color(0x6a6864).multiplyScalar(0.85 + b.tone * 0.25).getHex();
        if (b.height < 2) { s.box(cx, b.height / 2, cz, b.w, b.height, b.h, conc, new Color(conc).multiplyScalar(1.1).getHex()); break; }
        s.box(cx, b.height / 2, cz, along ? L : 0.4, b.height, along ? 0.4 : L, conc, 0x7a7874);
        s.box(cx, 0.35, cz, along ? L : b.w, 0.7, along ? b.h : L, new Color(conc).multiplyScalar(0.85).getHex());
        s.box(cx, b.height - 0.7, cz, along ? L : 0.44, 0.35, along ? 0.44 : L, 0x8a2422);
        for (let u = 1.5; u < L - 0.2; u += 1.5) { // the joins between the slabs
          if (along) { s.facade('z+', cz + 0.21, b.x + u - 0.04, b.x + u + 0.04, 0.7, b.height, 0x2a2a2a).facade('z-', cz - 0.21, b.x + u - 0.04, b.x + u + 0.04, 0.7, b.height, 0x2a2a2a); }
          else { s.facade('x+', cx + 0.21, b.y + u - 0.04, b.y + u + 0.04, 0.7, b.height, 0x2a2a2a).facade('x-', cx - 0.21, b.y + u - 0.04, b.y + u + 0.04, 0.7, b.height, 0x2a2a2a); }
        }
        if (chance(rng, 0.35)) { const u = range(rng, 0.5, Math.max(0.6, L - 2.5)); if (along) s.facade('z+', cz + 0.22, b.x + u, b.x + u + 2, 1.2, 2.1, 0xc8c0b0); else s.facade('x+', cx + 0.22, b.y + u, b.y + u + 2, 1.2, 2.1, 0xc8c0b0); } // a stencilled notice
        break;
      }
      case 'townhall': { // the town hall: pale stone, a portico of columns onto the square, the clock tower over it, its face lit
        const stone = new Color().setHSL(0.11, 0.16, 0.5 + b.tone * 0.08).getHex(), dark = new Color(stone).multiplyScalar(0.8).getHex(), fz = b.y + b.h;
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, stone, dark);
        s.box(cx, b.height + 0.3, cz, b.w + 0.4, 0.6, b.h + 0.4, dark); // the cornice
        for (const face of ['z+', 'z-'] as const) for (let x = b.x + 1.2; x < b.x + b.w - 1.4; x += 2.2) for (const y of [1.4, 5]) s.facade(face, face === 'z+' ? fz + 0.02 : b.y - 0.02, x, x + 1, y, y + 2.2, 0x14171c);
        s.box(cx, 0.25, fz + 1.6, 12, 0.5, 3.2, 0x8a8478).box(cx, 0.55, fz + 0.9, 11, 0.4, 1.6, 0x8a8478); // the steps
        for (let k = 0; k < 6; k++) s.prism(cx - 5 + k * 2, 3.6, fz + 2.4, 0.38, 6.2, 8, 0xc8c0b0);
        s.box(cx, 6.9, fz + 1.4, 11.6, 0.6, 2.6, stone).gable(cx, fz + 1.4, 11.6, 2.6, 7.2, 1.6, true, dark, stone);
        s.facade('z+', fz + 0.03, cx - 1.2, cx + 1.2, 0.6, 3.6, 0x2a1d14); // the great doors
        const th = b.height + 9; // the clock tower
        s.box(cx, th / 2, cz, 4.4, th, 4.4, stone, dark).box(cx, th + 0.3, cz, 5, 0.6, 5, dark);
        s.cone(cx, th + 0.6, cz, 3, 4, 4, 0x2e4a3e);
        for (const [face, plane] of [['z+', cz + 2.22], ['z-', cz - 2.22]] as const) g.facade(face, plane, cx - 1.2, cx + 1.2, th - 3.4, th - 1, 0xf2e2b0);
        for (const [face, plane] of [['x+', cx + 2.22], ['x-', cx - 2.22]] as const) g.facade(face, plane, cz - 1.2, cz + 1.2, th - 3.4, th - 1, 0xf2e2b0);
        s.box(cx, th - 2.2, cz + 2.26, 0.1, 1, 0.05, 0x1a1a1a).box(cx + 0.35, th - 2.2, cz + 2.26, 0.7, 0.1, 0.05, 0x1a1a1a); // the hands
        lights.push({ pos: new Vector3(cx, th - 2, cz + 4), color: 0xf2d8a0, kind: 'lamp', broken: false });
        break;
      }
      case 'carpark': { // the multistorey: bare concrete decks on columns, open sides, a stair tower, cars left on the roof
        const conc = new Color(0x6a6a66).multiplyScalar(0.85 + b.tone * 0.2).getHex(), levels = Math.max(2, Math.floor(b.height / 2.6));
        for (let f = 1; f <= levels; f++) {
          const y = f * 2.6;
          s.box(cx, y - 0.2, cz, b.w, 0.4, b.h, conc, f === levels ? 0x3a3a3c : conc);
          s.box(cx, y + 0.45, b.y + 0.1, b.w, 0.9, 0.2, conc).box(cx, y + 0.45, b.y + b.h - 0.1, b.w, 0.9, 0.2, conc);
          s.box(b.x + 0.1, y + 0.45, cz, 0.2, 0.9, b.h, conc).box(b.x + b.w - 0.1, y + 0.45, cz, 0.2, 0.9, b.h, conc);
          s.facade('z+', b.y + b.h + 0.02, b.x, b.x + b.w, y - 2.2, y - 0.4, 0x0e0f10).facade('z-', b.y - 0.02, b.x, b.x + b.w, y - 2.2, y - 0.4, 0x0e0f10);
          s.facade('x+', b.x + b.w + 0.02, b.y, b.y + b.h, y - 2.2, y - 0.4, 0x0e0f10).facade('x-', b.x - 0.02, b.y, b.y + b.h, y - 2.2, y - 0.4, 0x0e0f10);
        }
        for (let x = b.x + 0.4; x < b.x + b.w; x += 6) for (const z of [b.y + 0.4, b.y + b.h - 0.4]) s.box(x, levels * 1.3, z, 0.5, levels * 2.6, 0.5, conc);
        s.box(b.x + 1.6, levels * 1.3 + 1.2, b.y + 1.6, 3.2, levels * 2.6 + 2.4, 3.2, conc, 0x3a3a3c); // the stair tower
        const top = levels * 2.6 + 0.05;
        for (let k = int(rng, 2, 5); k > 0; k--) s.box(b.x + range(rng, 4, b.w - 2), top + 0.6, b.y + range(rng, 2, b.h - 2), 1.8, 1.2, 4, pick(rng, [0x7a2a24, 0x2a4a6a, 0x8a8a84, 0x2a2a2a, 0x5a6a3a]));
        for (let x = b.x + 4; x < b.x + b.w - 1; x += 2.6) s.floor(x, b.y + 2, x + 0.1, b.y + b.h - 2, top + 0.01, 0x9a9a92); // the bay lines
        break;
      }
      case 'statue': { // the statue in the square: a stone plinth, a bronze gone green, one arm out over the city
        s.box(cx, 1.1, cz, b.w, 2.2, b.h, 0x8a8478, 0x9a9488).box(cx, 2.3, cz, b.w - 0.4, 0.2, b.h - 0.4, 0x7a7468);
        s.prism(cx, 3.6, cz, 0.45, 2.4, 6, 0x2a4a3e).prism(cx, 5.0, cz, 0.28, 0.5, 6, 0x2a4a3e);
        s.box(cx + 0.6, 4.4, cz + 0.2, 1.1, 0.2, 0.2, 0x2a4a3e);
        break;
      }
      case 'stand': { // a stand at the football ground: rows of seats stepping up away from the pitch, a roof on posts
        const wide = b.w > b.h, back = b.north ? 1 : -1; // which way it rises: north (or west) unless flagged
        const seat = pick(rng, [0x7a2222, 0x7a2222, 0x22406a]), D2 = wide ? b.h : b.w;
        for (let k = 0; k < 5; k++) {
          const o = (D2 / 2 - 0.45 - k * ((D2 - 0.9) / 5)) * -back, y = 0.35 + k * 0.7;
          if (wide) s.box(cx, y, cz - o, b.w, 0.7 + k * 0.0, (D2 - 0.9) / 5 + 0.05, 0x4a4c50, seat);
          else s.box(cx - o, y, cz, (D2 - 0.9) / 5 + 0.05, 0.7, b.h, 0x4a4c50, seat);
        }
        const bo = (D2 / 2 - 0.2) * back;
        if (wide) s.box(cx, 2, cz + bo, b.w, 4, 0.3, 0x4a4c50).box(cx, 5.4, cz, b.w + 0.4, 0.2, D2 + 0.6, 0x3a3c40, 0x5a5c60);
        else s.box(cx + bo, 2, cz, 0.3, 4, b.h, 0x4a4c50).box(cx, 5.4, cz, D2 + 0.6, 0.2, b.h + 0.4, 0x3a3c40, 0x5a5c60);
        for (let u = 0.5; u < (wide ? b.w : b.h); u += 6) s.box(wide ? b.x + u : cx + bo, 3.7, wide ? cz + bo : b.y + u, 0.25, 3.4, 0.25, 0x2a2c30);
        break;
      }
      case 'heap': { // a mound of the towers' rubble: slabs of concrete heaped and tilted, rebar sticking out, dust over it
        const H = Math.max(1, b.height), r = Math.min(b.w, b.h) / 2, tone = 0.8 + b.tone * 0.3;
        const grey = (c: number) => new Color(c).multiplyScalar(tone).getHex();
        s.box(cx, 0.25, cz, b.w, 0.5, b.h, grey(0x3e3c3a), grey(0x4a4744)); // the spill round its foot
        s.cone(cx + range(rng, -0.4, 0.4), 0.4, cz + range(rng, -0.4, 0.4), r * 1.05, H, int(rng, 5, 7), grey(0x4e4b47), grey(0x625e58)); // the heap
        for (let k = int(rng, 2, 4); k > 0; k--) { // slabs tipped against it
          const sx = b.x + range(rng, 0.5, b.w - 0.5), sz = b.y + range(rng, 0.5, b.h - 0.5), y = H * range(rng, 0.15, 0.55);
          s.box(sx, y, sz, range(rng, 1.4, 2.6), range(rng, 0.25, 0.4), range(rng, 1, 2), grey(0x6a665e), grey(0x7e7a72));
        }
        for (let k = int(rng, 0, 2); k > 0; k--) s.box(cx + range(rng, -r * 0.6, r * 0.6), H * range(rng, 0.5, 0.9), cz + range(rng, -r * 0.6, r * 0.6), 0.07, range(rng, 1, 2), 0.07, 0x5a3a2a); // rebar
        break;
      }
      case 'girder': { // a steel girder from the towers lying in the rubble, one end up on a heap, rusted
        const along = b.w > b.h, L = along ? b.w : b.h;
        for (let u = 0; u < 6; u++) { const t = (u + 0.5) / 6, y = 0.3 + t * b.height; s.box(along ? b.x + t * L : cx, y, along ? cz : b.y + t * L, along ? L / 6 + 0.05 : 0.5, 0.6, along ? 0.5 : L / 6 + 0.05, 0x5a3a2a, 0x6a4a34); }
        break;
      }
      case 'gasholder': { // the gasholder: its iron frame of columns and rings, the bell gone down inside it, black
        const r = b.w / 2, H = b.height;
        for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; s.box(cx + Math.cos(a) * r, H / 2, cz + Math.sin(a) * r, 0.5, H, 0.5, 0x3a3230); }
        for (const y of [H * 0.33, H * 0.66, H - 0.3]) s.prism(cx, y, cz, r + 0.2, 0.35, 12, 0x2e2826, 0x2e2826, false); // its rings, open
        s.prism(cx, 1.2, cz, r - 0.6, 2.4, 12, 0x1e1a18, 0x141210); // the bell, sunk to the bottom
        break;
      }
      case 'tram': { // a burnt tram on its rails: the body black and buckled, the windows empty, the pole down
        const along = b.h > b.w, L = along ? b.h : b.w;
        s.box(cx, b.height / 2 + 0.3, cz, b.w, b.height - 0.2, b.h, 0x2a2420, 0x1a1614);
        for (let u = -L / 2 + 1; u < L / 2 - 1; u += 1.4) for (const sd of [-1, 1]) {
          if (along) s.facade(sd > 0 ? 'x+' : 'x-', cx + sd * (b.w / 2 + 0.01), cz + u, cz + u + 1, 1.6, 2.8, 0x060505);
          else s.facade(sd > 0 ? 'z+' : 'z-', cz + sd * (b.h / 2 + 0.01), cx + u, cx + u + 1, 1.6, 2.8, 0x060505);
        }
        s.box(along ? cx : cx + L * 0.2, b.height + 0.4, along ? cz + L * 0.2 : cz, along ? 0.1 : L * 0.5, 0.1, along ? L * 0.5 : 0.1, 0x3a3a3a);
        break;
      }
      case 'dozer': { // a bulldozer on the firebreak: yellow, its blade down, its tracks
        const along = b.w > b.h;
        s.box(cx, 0.6, cz, b.w * (along ? 0.8 : 1), 1.0, b.h * (along ? 1 : 0.8), 0x1e1e1e);
        s.box(cx, 1.6, cz, b.w * 0.6, 1.2, b.h * 0.6, 0xc89a20, 0xd8aa30).box(along ? cx - b.w * 0.1 : cx, 2.6, along ? cz : cz - b.h * 0.1, b.w * 0.3, 1.2, b.h * 0.3, 0xc89a20, 0x2a2a2a);
        if (along) s.box(b.x + 0.2, 0.7, cz, 0.3, 1.4, b.h + 0.6, 0x8a7020); else s.box(cx, 0.7, b.y + 0.2, b.w + 0.6, 1.4, 0.3, 0x8a7020);
        break;
      }
      case 'engine': { // a fire engine, back in its bay burnt: red gone dark, the ladder on top, the lockers open
        const along = b.h > b.w;
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0x6a1a16, 0x4a1210);
        s.box(cx, b.height + 0.25, cz, along ? 0.9 : b.w * 0.8, 0.2, along ? b.h * 0.8 : 0.9, 0x8a8a84);
        for (const o of [-0.3, 0.1]) if (along) s.box(cx, 0.5, cz + o * b.h, b.w + 0.1, 0.9, 0.9, 0x0b0b0c); else s.box(cx + o * b.w, 0.5, cz, 0.9, 0.9, b.h + 0.1, 0x0b0b0c);
        break;
      }
      case 'chimney': { // the pumping station's chimney: tall brick, a band of darker brick near the top, the black mouth
        s.prism(cx, b.height / 2, cz, b.w / 2, b.height, 8, 0x5a3024, 0x5a3024);
        s.prism(cx, b.height - 1.2, cz, b.w / 2 + 0.2, 1, 8, 0x3a2018, 0x0a0a0a);
        s.box(cx, 0.6, cz, b.w + 0.8, 1.2, b.w + 0.8, 0x4a4844);
        break;
      }
      case 'rowboat': { // a rowing boat left where the water went down: a painted hull, its thwarts, the oars across it
        const along = b.w > b.h, L = along ? b.w : b.h, W = along ? b.h : b.w;
        const hull = pick(rng, [0x2a5a7a, 0x8a2a22, 0xc8c0a8, 0x3a5a3a, 0x5a4a3a]);
        const bx = (w: number, h: number, d: number, y: number, o: number, c: number, t = c) => along ? s.box(cx + o, y, cz, w, h, d, c, t) : s.box(cx, y, cz + o, d, h, w, c, t);
        bx(L * 0.7, 0.7, W, 0.35, 0, hull, 0x3a2a1c);
        bx(L * 0.16, 0.6, W * 0.6, 0.4, L * 0.42, hull, 0x3a2a1c);
        bx(L * 0.12, 0.6, W * 0.7, 0.4, -L * 0.41, hull, 0x3a2a1c);
        for (const o of [-L * 0.15, L * 0.15]) bx(0.3, 0.1, W * 0.9, 0.62, o, 0x7a6a50);
        break;
      }
      case 'bandstand': { // the park's bandstand: a stone base above the flood, iron posts, a green roof
        const r = b.w / 2;
        s.prism(cx, 0.4, cz, r, 0.8, 8, 0x5a5854, 0x6a6862);
        for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; s.box(cx + Math.cos(a) * (r - 0.4), 0.8 + (b.height - 1.6) / 2, cz + Math.sin(a) * (r - 0.4), 0.15, b.height - 1.6, 0.15, 0x1a2a22); }
        s.cone(cx, b.height - 0.8, cz, r + 0.4, 2, 8, 0x2a4a3a, 0x3a6a4a);
        break;
      }
      case 'chapel': { // white boards, a steep roof, a bell tower over the door, a cross on it, a lamp in the window
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0xb8b0a0, 0xa8a090);
        s.gable(cx, cz, b.w + 0.5, b.h + 0.5, b.height, 3, false, 0x3a2c24, 0xa8a090);
        const fz = b.y + b.h;
        s.box(cx, b.height + 2, fz - 1.2, 2.2, b.height + 4, 2.2, 0xc0b8a8, 0x3a2c24);
        s.cone(cx, b.height * 2 + 2, fz - 1.2, 1.6, 2.6, 4, 0x3a2c24);
        s.box(cx, b.height * 2 + 5.3, fz - 1.2, 0.15, 1.4, 0.15, 0xe8e0d0).box(cx, b.height * 2 + 5.5, fz - 1.2, 0.8, 0.15, 0.15, 0xe8e0d0);
        s.facade('z+', fz + 0.02, cx - 0.6, cx + 0.6, 0.1, 2.4, 0x2a1d14);
        for (const ox of [-b.w * 0.33, b.w * 0.33]) g.facade('z+', fz + 0.03, cx + ox - 0.35, cx + ox + 0.35, 1.4, 3.0, 0xffc87a);
        lights.push({ pos: new Vector3(cx, 2, fz + 1.5), color: 0xffc070, kind: 'lamp', broken: false });
        break;
      }
      case 'lookout': { // a fire lookout: four legs braced, a ladder, a cabin on top with a window still lit
        const H = b.height, top = H - 2.6, ix = b.w / 2 - 0.3, iz = b.h / 2 - 0.3;
        for (const [ox, oz] of [[-ix, -iz], [ix, -iz], [-ix, iz], [ix, iz]] as const) s.box(cx + ox, top / 2, cz + oz, 0.25, top, 0.25, 0x4a3a2a);
        for (let y = 2.5; y < top; y += 2.8) { s.box(cx, y, cz - iz, b.w - 0.6, 0.14, 0.14, 0x4a3a2a).box(cx, y, cz + iz, b.w - 0.6, 0.14, 0.14, 0x4a3a2a).box(cx - ix, y, cz, 0.14, 0.14, b.h - 0.6, 0x4a3a2a).box(cx + ix, y, cz, 0.14, 0.14, b.h - 0.6, 0x4a3a2a); }
        for (let y = 0.4; y < top; y += 0.5) s.box(cx, y, cz + iz + 0.2, 0.7, 0.06, 0.06, 0x6a5a48); // the ladder's rungs
        s.box(cx, top + 0.1, cz, b.w + 0.8, 0.2, b.h + 0.8, 0x4a3a2a, 0x5a4a38); // the deck
        s.box(cx, top + 1.2, cz, b.w, 2.0, b.h, 0x5a4632, 0x5a4632);
        s.gable(cx, cz, b.w + 0.8, b.h + 0.8, top + 2.2, 1.2, true, 0x2a2d33, 0x5a4632);
        if (chance(rng, 0.6)) { g.facade('z+', cz + b.h / 2 + 0.02, cx - 1, cx + 1, top + 0.9, top + 1.7, 0xffc070); lights.push({ pos: new Vector3(cx, top + 1, cz + b.h / 2 + 1), color: 0xffb060, kind: 'lamp', broken: true }); }
        else s.facade('z+', cz + b.h / 2 + 0.02, cx - 1, cx + 1, top + 0.9, top + 1.7, 0x14171c);
        break;
      }
      case 'pump': {
        s.box(cx, 0.15, cz, b.w + 0.6, 0.3, b.h + 0.6, 0x55575c);
        s.box(cx, 1.1, cz, b.w * 0.7, 1.7, b.h * 0.5, 0xd8d3c8, 0xc4302b);
        g.facade('x+', cx + b.w * 0.35 + 0.02, cz - 0.3, cz + 0.3, 1.3, 1.6, 0x9fd0ff);
        break;
      }
      case 'bench':
        s.box(cx, 0.5, cz, b.w, 0.12, b.h, 0x4a3524);
        s.box(cx, 0.25, cz, b.w * 0.9, 0.5, 0.1, 0x2a2a2a);
        break;
      case 'lamp': lamp(b); break;
      case 'wall': break; // a walk-in building's walls are drawn by the view, which cuts them away while you are inside
      case 'counter': {
        if (b.height < 1.5) { // a shop counter: dark wood, a scuffed top, a till left open
          s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0x3a2a1e, 0x5a4636);
          s.box(cx, b.height + 0.12, cz, 0.35, 0.24, 0.3, 0x2a2c30);
        } else { // a row of shelving, picked half bare
          s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0x44484e, 0x55595f);
          for (let k = 0; k < 4; k++) {
            if (!chance(rng, 0.6)) continue;
            const along = b.w > b.h, t = (k + 0.5) / 4 - 0.5, L = Math.max(b.w, b.h);
            s.box(along ? cx + t * L : cx, 0.55 + (k % 2) * 0.7, along ? cz : cz + t * L, along ? L / 5 : b.w + 0.06, 0.32, along ? b.h + 0.06 : L / 5, pick(rng, [0x7a3a2a, 0x3a5a7a, 0x8a7a3a, 0x4a6a3a]));
          }
        }
        break;
      }
      case 'bus': { // a city bus on its side: windows face the sky, wheels face the street
        const alongZ = b.h > b.w;
        const L = alongZ ? b.h : b.w;
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0xb8b2a2, 0xc8c2b2);
        const stripe = (lo: number, hi: number, col: number) => (alongZ
          ? s.facade('x+', b.x + b.w + 0.02, b.y + 0.4, b.y + b.h - 0.4, lo, hi, col)
          : s.facade('z+', b.y + b.h + 0.02, b.x + 0.4, b.x + b.w - 0.4, lo, hi, col));
        stripe(1.1, 1.5, 0x2a4a7a);
        for (let k = 0; k < 8; k++) { // the windows, now on top
          const t0 = -L / 2 + 0.8 + k * ((L - 1.6) / 8);
          if (alongZ) s.floor(b.x + 0.5, cz + t0, b.x + b.w - 0.5, cz + t0 + 0.9, b.height + 0.01, k % 3 === 1 ? 0x06070a : 0x161b22);
          else s.floor(cx + t0, b.y + 0.5, cx + t0 + 0.9, b.y + b.h - 0.5, b.height + 0.01, k % 3 === 1 ? 0x06070a : 0x161b22);
        }
        for (const t of [-L * 0.32, L * 0.3]) { // wheels sticking out of the underside
          if (alongZ) s.box(b.x - 0.25, b.height * 0.5, cz + t, 0.5, 1.1, 1.1, 0x0b0b0c);
          else s.box(cx + t, b.height * 0.5, b.y - 0.25, 1.1, 1.1, 0.5, 0x0b0b0c);
        }
        break;
      }
      case 'truck': { // an army truck: cab, and a canvas-covered bed
        const alongZ = b.h > b.w;
        const L = alongZ ? b.h : b.w, W = alongZ ? b.w : b.h;
        const at = (t: number) => (alongZ ? [cx, cz + t] : [cx + t, cz]) as [number, number];
        const dims = (l: number, w: number) => (alongZ ? [w, l] : [l, w]) as [number, number];
        const [c1x, c1z] = at(L * 0.36), [d1w, d1d] = dims(L * 0.26, W);
        s.box(c1x, 1.35, c1z, d1w, 2.1, d1d, 0x3f4628, 0x4b5330);
        const [c2x, c2z] = at(-L * 0.13), [d2w, d2d] = dims(L * 0.72, W);
        s.box(c2x, 1.1, c2z, d2w, 0.5, d2d, 0x2f3420);
        s.box(c2x, 2.3, c2z, d2w * (alongZ ? 0.98 : 1), 1.9, d2d * (alongZ ? 1 : 0.98), 0x5a5a3a, 0x666646);
        for (const t of [L * 0.34, -L * 0.05, -L * 0.36]) for (const side of [-1, 1]) {
          const [wx, wz] = at(t);
          if (alongZ) s.box(wx + side * W * 0.45, 0.5, wz, 0.4, 1, 1, 0x0b0b0c);
          else s.box(wx, 0.5, wz + side * W * 0.45, 1, 1, 0.4, 0x0b0b0c);
        }
        break;
      }
      case 'sandbag': { // a low wall of sandbags, two courses
        const alongX = b.w > b.h;
        const len = alongX ? b.w : b.h;
        for (let row = 0; row < 2; row++) {
          for (let o = 0.35 + (row ? 0.35 : 0); o < len - 0.3; o += 0.7) {
            const x = alongX ? b.x + o : cx, z = alongX ? cz : b.y + o;
            s.box(x, 0.28 + row * 0.5, z, alongX ? 0.66 : b.w, 0.48, alongX ? b.h : 0.66, 0x7a6a4a, 0x8a7a5a);
          }
        }
        break;
      }
      case 'ambulance': { // a box ambulance, doors open, light bar dead
        const alongZ = b.h > b.w;
        s.box(cx, 1.3, cz, b.w, 2.2, b.h, 0xd8d8d2, 0xe2e2dc);
        if (alongZ) s.facade('x+', b.x + b.w + 0.02, b.y + 0.4, b.y + b.h - 0.4, 0.9, 1.2, 0xb02020);
        else s.facade('z+', b.y + b.h + 0.02, b.x + 0.4, b.x + b.w - 0.4, 0.9, 1.2, 0xb02020);
        g.box(cx, 2.5, cz, alongZ ? 1.2 : 0.4, 0.2, alongZ ? 0.4 : 1.2, chance(rng, 0.5) ? 0xff3030 : 0x3a1a1a);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box(cx + sx * b.w * 0.36, 0.35, cz + sz * b.h * 0.36, alongZ ? 0.3 : 0.7, 0.7, alongZ ? 0.7 : 0.3, 0x0b0b0c);
        break;
      }
      case 'logs': { // felled trunks stacked in a pyramid, cut ends pale
        const alongX = b.w > b.h, len = alongX ? b.w : b.h, wide = alongX ? b.h : b.w;
        for (let row = 0; row < 3; row++) for (let k = 0; k < 3 - row; k++) {
          const o = -wide / 2 + 0.45 + k * 0.8 + row * 0.4, y = 0.4 + row * 0.62;
          const x = alongX ? cx : cx + o, z = alongX ? cz + o : cz;
          s.box(x, y, z, alongX ? len : 0.7, 0.66, alongX ? 0.7 : len, 0x4a3524, 0x5a4230);
          for (const e of [-1, 1]) s.box(alongX ? cx + (e * len) / 2 : x, y, alongX ? z : cz + (e * len) / 2, alongX ? 0.04 : 0.62, 0.58, alongX ? 0.62 : 0.04, 0xb89a6a);
        }
        break;
      }
      case 'tent': { // a ridge tent, flap open, guy ropes pegged out
        const alongX = b.w > b.h;
        const color = chance(rng, 0.5) ? 0x4a5a3a : pick(rng, [0x2f5a7a, 0x8a5a2a, 0x6a2a2a]);
        s.gable(cx, cz, b.w, b.h, 0, b.height, alongX, color, new Color(color).multiplyScalar(0.8).getHex());
        s.box(alongX ? b.x + b.w + 0.02 : cx, 0.6, alongX ? cz : b.y + b.h + 0.02, alongX ? 0.04 : 0.9, 1.1, alongX ? 0.9 : 0.04, 0x050506); // the open flap
        break;
      }
      case 'lab': { // a research block: pale panels, a band of blue-lit windows, a biohazard sign, roof plant
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0xc8ccd0, 0xa8acb0);
        for (const face of ['z+', 'x+'] as const) {
          const plane = face === 'z+' ? b.y + b.h + 0.02 : b.x + b.w + 0.02, a0 = face === 'z+' ? b.x : b.y, a1 = face === 'z+' ? b.x + b.w : b.y + b.h;
          for (let f = 0; f < Math.floor(b.height / 3); f++) {
            const y0 = 1 + f * 3;
            if (chance(rng, 0.25)) g.facade(face, plane + 0.01, a0 + 1, a1 - 1, y0, y0 + 1.2, 0x9fd8ff);
            else s.facade(face, plane, a0 + 1, a1 - 1, y0, y0 + 1.2, 0x1a2430);
          }
        }
        g.facade('z+', b.y + b.h + 0.04, cx - 0.9, cx + 0.9, b.height - 2.2, b.height - 0.6, 0xf2c230); // the hazard sign
        s.box(cx - b.w * 0.25, b.height + 0.6, cz, 2.4, 1.2, 2.4, 0x7a7e84); // roof plant
        lights.push({ pos: new Vector3(cx, b.height - 1, b.y + b.h + 1.2), color: 0x9fd8ff, kind: 'lamp', broken: chance(rng, 0.4) });
        break;
      }
      case 'hospital': { // pale wards, rows of windows (a few still lit), a red cross over the doors
        s.box(cx, b.height / 2, cz, b.w, b.height, b.h, 0xb8b8b0, 0x9a9a94);
        for (let f = 0; f < 3; f++) for (let x = b.x + 1; x < b.x + b.w - 1.5; x += 2.2) {
          const y0 = 1 + f * 3;
          if (chance(rng, 0.12)) g.facade('z+', b.y + b.h + 0.03, x, x + 1.4, y0, y0 + 1.6, 0xd8f0ff);
          else s.facade('z+', b.y + b.h + 0.02, x, x + 1.4, y0, y0 + 1.6, chance(rng, 0.2) ? 0x050506 : 0x1a2028);
        }
        s.box(cx, 3.3, b.y + b.h + 1.3, 6, 0.25, 2.6, 0x8a8a84); // entrance canopy
        g.facade('z+', b.y + b.h + 0.04, cx - 0.35, cx + 0.35, 6.2, 8.2, 0xe02a2a); // red cross
        g.facade('z+', b.y + b.h + 0.04, cx - 1, cx + 1, 6.85, 7.55, 0xe02a2a);
        lights.push({ pos: new Vector3(cx, 7, b.y + b.h + 1.5), color: 0xff4040, kind: 'lamp', broken: true });
        break;
      }
    }
  }
  // the wires between the power poles along the highway, three of them, sagging a little
  const poles = map.buildings.filter((b) => b.kind === 'pole').sort((a, b) => a.x - b.x);
  for (let k = 0; k < poles.length - 1; k++) {
    const a = poles[k]!, b = poles[k + 1]!;
    if (b.x - a.x > 20 || Math.abs(a.y - b.y) > 1) continue;
    const mx = (a.x + b.x) / 2 + 0.2, z = a.y + 0.2, sb = S(mx, z);
    for (const o of [-1, 0.2, 1]) sb.box(mx, a.height - 0.55, z + o, b.x - a.x, 0.04, 0.04, 0x1a1a1a);
  }

  /** A tree in the woods: a pine, tall in narrowing tiers, or (a third of them) an oak, its branches out and up under
   * a broad, lumpy crown. `height` and `tone` come from the map; the rest is the city's own random stream. */
  function forestTree(b: Building): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2, H = b.height, s = S(cx, cz), leaves = C(cx, cz);
    const bark = pick(rng, [0x3a2a1c, 0x34261a, 0x40301f]);
    if (b.tone < 0.66) {
      s.prism(cx, H * 0.2, cz, 0.26, H * 0.4, 5, bark, bark, false);
      const tiers = H > 11 ? 4 : 3, spread = range(rng, 0.85, 1.15);
      for (let k = 0; k < tiers; k++) {
        const y0 = H * 0.22 + k * ((H * 0.62) / tiers), r = (2.5 - k * (1.9 / tiers)) * spread;
        const c = pick(rng, [0x16291a, 0x1a301e, 0x1d3522, 0x203a24]);
        leaves.cone(cx + range(rng, -0.15, 0.15), y0, cz + range(rng, -0.15, 0.15), r, H * 0.34, 6, c, new Color(c).offsetHSL(0, 0, 0.03).getHex());
      }
      return;
    }
    s.prism(cx, H * 0.27, cz, 0.36, H * 0.54, 5, bark, bark, false);
    for (let k = 2; k > 0; k--) { // limbs, out and up from the trunk
      const y = H * range(rng, 0.35, 0.55), len = range(rng, 1.4, 2.4), m = s.mark();
      s.box(cx + len / 2, y, cz, len, 0.18, 0.18, bark);
      s.tiltZ(m, range(rng, 0.35, 0.8), cx, y);
      for (let q = int(rng, 0, 4); q > 0; q--) s.turnY(m, cx, cz);
    }
    const c0 = pick(rng, [0x1f3318, 0x243a1a, 0x283e1c, 0x2c3a18]);
    for (let k = 3; k > 0; k--) { // the crown: overlapping clumps of leaves, each a low dome
      const x = cx + range(rng, -1.3, 1.3), z = cz + range(rng, -1.3, 1.3), y = H * range(rng, 0.6, 0.78), r = range(rng, 1.3, 2.0);
      const c = new Color(c0).offsetHSL(range(rng, -0.02, 0.02), 0, range(rng, -0.03, 0.03)).getHex();
      leaves.cone(x, y, z, r, H * 0.1, 7, c, new Color(c).offsetHSL(0, 0, 0.02).getHex()); // a broad, low dome of leaves
      leaves.cone(x, y + H * 0.05, z, r * 0.68, H * 0.12, 6, new Color(c).offsetHSL(0, 0, 0.03).getHex(), c);
    }
  }

  /** A dead tree in the woods: a bare, grey trunk, snapped off or with its branches still reaching. */
  function deadTree(b: Building): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2, H = b.height, s = S(cx, cz), col = pick(rng, [0x3a342c, 0x46403a, 0x2e2822]);
    s.prism(cx, H / 2, cz, 0.24, H, 5, col);
    for (let k = int(rng, 2, 4); k > 0; k--) {
      const y = H * range(rng, 0.4, 0.92), len = range(rng, 0.9, 2.0), m = s.mark();
      s.box(cx + len / 2, y, cz, len, 0.12, 0.12, col);
      s.tiltZ(m, range(rng, 0.2, 0.9), cx, y);
      for (let q = int(rng, 0, 4); q > 0; q--) s.turnY(m, cx, cz);
    }
  }

  function tower(b: Building, satBoost: number, lit: number): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const s = S(cx, cz), g = G(cx, cz);
    const burned = chance(rng, 0.2); // gutted by fire: sooty walls, black windows, nothing lit
    if (burned) lit = 0;
    const base = burned ? new Color(0x1c1a19) : new Color().setHSL(0.06 + b.tone * 0.5, 0.05 + satBoost * b.tone, 0.18 + b.tone * 0.12);
    s.box(cx, b.height / 2, cz, b.w, b.height, b.h, base.getHex(), base.clone().offsetHSL(0, -0.03, -0.06).getHex());
    const shutter = pick(rng, [0x5b2f22, 0x2f4f5b, 0x5b5b2f, 0x3d3d44]);
    const faces: Array<['x+' | 'x-' | 'z+' | 'z-', number, number, number]> = [
      ['z+', b.y + b.h + 0.02, b.x, b.x + b.w], ['z-', b.y - 0.02, b.x, b.x + b.w],
      ['x+', b.x + b.w + 0.02, b.y, b.y + b.h], ['x-', b.x - 0.02, b.y, b.y + b.h],
    ];
    const floors = Math.floor((b.height - 0.6) / 3);
    for (const [face, plane, a0, a1] of faces) {
      const span = a1 - a0;
      if (chance(rng, 0.6)) s.facade(face, plane, a0 + 0.6, a1 - 0.6, 0.15, 2.4, shutter);
      const cols = Math.max(1, Math.floor(span / 2.6));
      const step = span / cols;
      for (let f = 1; f <= floors; f++) {
        const y0 = f * 3 - 0.4;
        for (let c = 0; c < cols; c++) {
          const w0 = a0 + c * step + step * 0.25, w1 = w0 + step * 0.5;
          if (chance(rng, lit * 0.6)) g.facade(face, plane + (face[1] === '+' ? 0.01 : -0.01), w0, w1, y0, y0 + 1.5, pick(rng, [0xffd27a, 0xffc36a, 0xc9d9ff]));
          else s.facade(face, plane, w0, w1, y0, y0 + 1.5, burned || chance(rng, 0.15) ? 0x070809 : 0x14171c);
          if (f === 1 && face === 'z+' && c === 0 && chance(rng, 0.25)) smear(s, w0, plane + 0.005);
          if (burned && chance(rng, 0.35)) s.facade(face, plane + (face[1] === '+' ? 0.005 : -0.005), w0 - 0.2, w1 + 0.2, y0 + 1.5, y0 + 2.6, 0x0a0908); // soot above the window
        }
      }
    }
    if (b.height > 6 && chance(rng, 0.7)) s.prism(b.x + range(rng, 1.2, b.w - 1.2), b.height + 0.8, b.y + range(rng, 1.2, b.h - 1.2), 0.8, 1.6, 8, 0x111214, 0x18191c);
    if (chance(rng, 0.6)) s.box(b.x + range(rng, 1, b.w - 1), b.height + 0.4, b.y + range(rng, 1, b.h - 1), 1.2, 0.8, 0.9, 0x6d7075);
    if (b.height > 16 && chance(rng, 0.5)) g.box(cx, b.height + 2.2, cz, 0.25, 0.25, 0.25, 0xff2a2a); // aircraft warning light
    if (b.height > 16) s.box(cx, b.height + 1.1, cz, 0.12, 2.2, 0.12, 0x2a2a2a);
  }

  /** A lakeside lodge (the big one in its clearing) or a shop (the sailing club, the kiosk, bait and tackle): dark-stained
   * log walls on a stone footing, a steep shingle roof, a porch along the front with its posts, windows, a lit lamp. */
  function lodge(b: Building, shop: boolean): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2, H = b.height;
    const s = S(cx, cz), g = G(cx, cz);
    const wall = new Color().setHSL(0.06 + b.tone * 0.03, 0.34, 0.17 + b.tone * 0.08), dark = wall.clone().offsetHSL(0, 0, -0.06).getHex();
    s.box(cx, 0.25, cz, b.w + 0.2, 0.5, b.h + 0.2, 0x3e3c38, 0x4a4844); // the stone footing
    s.box(cx, 0.5 + (H - 0.5) / 2, cz, b.w, H - 0.5, b.h, wall.getHex(), dark);
    for (let y = 0.9; y < H - 0.2; y += 0.42) { // the logs' joints, front and back
      s.facade('z+', b.y + b.h + 0.02, b.x, b.x + b.w, y, y + 0.05, dark);
      s.facade('z-', b.y - 0.02, b.x, b.x + b.w, y, y + 0.05, dark);
    }
    for (const x of [b.x - 0.1, b.x + b.w + 0.1]) for (const z of [b.y - 0.1, b.y + b.h + 0.1]) s.box(x, H / 2, z, 0.32, H, 0.32, dark); // the log ends at the corners
    const roof = pick(rng, [0x2a241e, 0x33291f, 0x242a24]);
    s.gable(cx, cz, b.w + 1, b.h + 1, H, Math.min(3.4, b.h * 0.42), true, roof, dark);
    // the porch along the front: a deck, posts and a lean-to roof
    const pd = shop ? 1.6 : 2.2;
    s.box(cx, 0.3, b.y + b.h + pd / 2, b.w * 0.9, 0.2, pd, 0x3a2c1e, 0x4a3828);
    for (let x = b.x + b.w * 0.07; x <= b.x + b.w * 0.93 + 0.01; x += (b.w * 0.86) / Math.max(2, Math.round(b.w / 4))) s.box(x, 1.5, b.y + b.h + pd - 0.15, 0.2, 2.6, 0.2, dark);
    s.box(cx, 2.85, b.y + b.h + pd / 2, b.w * 0.92, 0.14, pd + 0.3, roof);
    s.facade('z+', b.y + b.h + 0.03, cx - 0.6, cx + 0.6, 0.5, 2.5, 0x1e160e); // the door
    for (let x = b.x + 1.2; x < b.x + b.w - 1.4; x += 3) {
      if (Math.abs(x + 0.6 - cx) < 1.4) continue;
      if (chance(rng, 0.25)) g.facade('z+', b.y + b.h + 0.04, x, x + 1.2, 1.2, 2.3, 0xffcf7a);
      else s.facade('z+', b.y + b.h + 0.03, x, x + 1.2, 1.2, 2.3, 0x0e1012);
    }
    if (chance(rng, 0.5)) g.box(cx + 1.1, 2.4, b.y + b.h + 0.12, 0.2, 0.28, 0.2, 0xffd890); // the porch lamp
    if (!shop) s.box(b.x + b.w * 0.75, H + 1.4, cz, 1, 3, 1, 0x4a4640, 0x2a2826); // the chimney
    else s.box(cx, 3.3, b.y + b.h + 0.1, b.w * 0.6, 0.6, 0.1, pick(rng, [0x1e3a5a, 0x6a2a20, 0x2a4a30])); // its board over the porch
  }

  /** A villa on the estate: two storeys of cream or white render on a plinth, a hipped slate roof (a gable here), tall
   * windows with white frames, a porch on columns over the front door, a garage wing at one end, a chimney. The
   * clubhouse (and the estate office) is the same in a bigger way, its name over the door. */
  function villa(b: Building, club: boolean): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2, H = b.height;
    const s = S(cx, cz), g = G(cx, cz);
    const burned = !club && next(rng) < 0.07;
    const wall = burned ? new Color(0x2a2622) : pal!.wall!(b.tone), trim = burned ? 0x1a1816 : 0xe8e4da, dark = wall.clone().offsetHSL(0, 0, -0.08).getHex();
    s.box(cx, 0.2, cz, b.w + 0.3, 0.4, b.h + 0.3, 0x5a5650);
    s.box(cx, 0.4 + (H - 0.4) / 2, cz, b.w, H - 0.4, b.h, wall.getHex(), dark);
    s.box(cx, H - 0.1, cz, b.w + 0.25, 0.25, b.h + 0.25, trim); // the eaves' band
    if (burned) for (let k = 0; k < 5; k++) s.box(b.x + (k + 0.5) * (b.w / 5), H + 0.3, cz, 0.2, 0.2, b.h * range(rng, 0.4, 1), 0x0d0b0a);
    else s.gable(cx, cz, b.w + 0.8, b.h + 0.8, H, Math.min(3.2, Math.min(b.w, b.h) * 0.36), b.w >= b.h, pick(rng, [0x2a2d33, 0x33302c, 0x2c3036]), dark);
    if (!burned && !club) s.box(b.x + b.w * range(rng, 0.2, 0.8), H + 2.2, b.y + b.h * range(rng, 0.3, 0.7), 0.9, 2.6, 0.9, dark, 0x2a2826); // the chimney
    const faces: Array<['x+' | 'x-' | 'z+' | 'z-', number, number, number]> = [
      ['z+', b.y + b.h + 0.02, b.x, b.x + b.w], ['z-', b.y - 0.02, b.x, b.x + b.w], ['x+', b.x + b.w + 0.02, b.y, b.y + b.h], ['x-', b.x - 0.02, b.y, b.y + b.h],
    ];
    for (const [face, plane, a0, a1] of faces) {
      const span = a1 - a0, cols = Math.max(1, Math.floor(span / 3)), step = span / cols, out = face[1] === '+' ? 0.01 : -0.01;
      for (let f = 0; f < 2; f++) {
        const y0 = 1.0 + f * (H - 0.6) / 2;
        for (let c = 0; c < cols; c++) {
          const w0 = a0 + c * step + step * 0.3, w1 = a0 + (c + 1) * step - step * 0.3;
          s.facade(face, plane, w0 - 0.12, w1 + 0.12, y0 - 0.12, y0 + 1.72, trim);
          if (!burned && chance(rng, club ? 0.45 : 0.12)) g.facade(face, plane + out, w0, w1, y0, y0 + 1.6, pick(rng, [0xffd9a0, 0xffe6b8]));
          else s.facade(face, plane + out, w0, w1, y0, y0 + 1.6, burned ? 0x050505 : 0x101418);
        }
      }
    }
    // the porch over the front door, on the side to the road (`north`: north, or west if it is deeper than wide), a
    // slab on two columns; the clubhouse's name board over it
    const along = b.w >= b.h, sgn = b.north ? -1 : 1;
    const plane = along ? (b.north ? b.y - 0.03 : b.y + b.h + 0.03) : (b.north ? b.x - 0.03 : b.x + b.w + 0.03);
    const px = along ? cx : plane + sgn * 1, pz = along ? plane + sgn * 1 : cz;
    s.box(px, H * 0.48, pz, along ? 4.2 : 2.2, 0.25, along ? 2.2 : 4.2, trim);
    for (const o of [-1.8, 1.8]) s.prism(along ? px + o : px + sgn * 0.8, H * 0.24, along ? pz + sgn * 0.8 : pz + o, 0.16, H * 0.48, 8, trim);
    const face = (along ? (b.north ? 'z-' : 'z+') : (b.north ? 'x-' : 'x+')) as 'x+' | 'x-' | 'z+' | 'z-';
    s.facade(face, plane, (along ? cx : cz) - 0.7, (along ? cx : cz) + 0.7, 0.4, 2.6, burned ? 0x0a0908 : 0x2a1e18);
    if (club) s.box(along ? cx : plane + sgn * 0.05, H * 0.62, along ? plane + sgn * 0.05 : cz, along ? b.w * 0.5 : 0.1, 0.6, along ? 0.1 : b.h * 0.5, 0x1e3a2a);
  }

  /** A boathouse at the water: board walls on stilts, a gable roof, its big doors open to the lake (south), the slip
   * running out from them. */
  function boathouse(b: Building): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2, H = b.height;
    const s = S(cx, cz);
    const wall = new Color().setHSL(0.07 + b.tone * 0.04, 0.22, 0.2 + b.tone * 0.08), dark = wall.clone().offsetHSL(0, 0, -0.07).getHex();
    s.box(cx, H / 2, cz, b.w, H, b.h, wall.getHex(), dark);
    for (let x = b.x + 0.4; x < b.x + b.w - 0.2; x += 0.6) s.facade('z-', b.y - 0.02, x, x + 0.06, 0.2, H - 0.1, dark); // the boards
    s.gable(cx, cz, b.w + 0.6, b.h + 0.6, H, 2.4, false, pick(rng, [0x2a2d33, 0x3a2a20, 0x2c302a]), dark);
    s.facade('z+', b.y + b.h + 0.03, b.x + 1.2, b.x + b.w - 1.2, 0, H - 0.6, 0x07090a); // the doors, open on the dark inside
    for (const x of [b.x + 1.2, b.x + b.w - 1.2]) s.box(x, (H - 0.6) / 2, b.y + b.h + 0.1, 0.2, H - 0.6, 0.2, dark);
    s.box(cx, 0.1, b.y + b.h + 1.5, b.w - 2.4, 0.15, 3, 0x2d2419, 0x3b2f22); // the slip
  }

  /** A red zone building on its street: red brick or sandstone, shops along its ground floor (their fascias, glass,
   * shutters down), tall sash windows above, a cornice, chimney stacks on the roof; a shop alone is one storey of it. */
  /** A glass tower downtown: a stone podium with its lobby, the curtain wall above (dark glass, a band at every floor, the
   * mullions up it), a few offices still lit, a set-back crown with the plant, a mast and its warning light. */
  function glassTower(b: Building): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const s = S(cx, cz), g = G(cx, cz);
    const glass = new Color().setHSL(0.56 + b.tone * 0.06, 0.22, 0.1 + b.tone * 0.07).getHex();
    const frame = new Color().setHSL(0.58, 0.06, 0.3 + b.tone * 0.12).getHex();
    const stone = new Color().setHSL(0.09, 0.12, 0.36 + b.tone * 0.1).getHex();
    const P = 5; // the podium
    s.box(cx, P / 2, cz, b.w + 0.4, P, b.h + 0.4, stone, 0x3a3c40);
    s.box(cx, P + (b.height - P) / 2, cz, b.w, b.height - P, b.h, glass, 0x26282c);
    const faces: Array<['x+' | 'x-' | 'z+' | 'z-', number, number, number]> = [
      ['z+', b.y + b.h + 0.02, b.x, b.x + b.w], ['z-', b.y - 0.02, b.x, b.x + b.w],
      ['x+', b.x + b.w + 0.02, b.y, b.y + b.h], ['x-', b.x - 0.02, b.y, b.y + b.h],
    ];
    const lobby = chance(rng, 0.4);
    for (const [face, plane, a0, a1] of faces) {
      const out = face[1] === '+' ? 0.01 : -0.01, pod = plane + out * 20; // (the podium stands 0.2 proud of the glass)
      if (lobby) g.facade(face, pod + out, a0 + 0.8, a1 - 0.8, 0.3, 3.8, 0x8a9a9a); else s.facade(face, pod, a0 + 0.8, a1 - 0.8, 0.3, 3.8, 0x101317);
      for (let y = P + 3.2; y < b.height - 0.5; y += 3.2) s.facade(face, plane, a0, a1, y, y + 0.3, frame); // a band at every floor
      const cols = Math.max(2, Math.round((a1 - a0) / 2.4)), step = (a1 - a0) / cols;
      for (let c = 1; c < cols; c++) s.facade(face, plane + out * 0.5, a0 + c * step - 0.06, a0 + c * step + 0.06, P, b.height, frame);
      for (let k = int(rng, 1, 5); k > 0; k--) { // a few offices with the lights left on
        const c = int(rng, 0, cols - 1), y = P + 3.2 * int(rng, 0, Math.max(0, Math.floor((b.height - P) / 3.2) - 2)) + 0.4;
        g.facade(face, plane + out, a0 + c * step + 0.1, a0 + (c + 1) * step - 0.1, y, y + 2.4, pick(rng, [0xd8e4ff, 0xffe2a8, 0xc9d9ff]));
      }
    }
    const cw = b.w * 0.6, ch = b.h * 0.6;
    s.box(cx, b.height + 1.6, cz, cw, 3.2, ch, frame, 0x2a2c30); // the crown, the plant inside it
    s.box(cx, b.height + 0.25, cz, b.w + 0.2, 0.5, b.h + 0.2, frame, 0x34363a);
    s.box(cx, b.height + 3.2 + 3, cz, 0.16, 6, 0.16, 0x2a2a2a);
    g.box(cx, b.height + 9.3, cz, 0.3, 0.3, 0.3, 0xff2a2a);
  }

  /** A ship, `w` across her beam and `h` long, her bow to the south: a cargo ship (her bridge and funnel aft, the hatches
   * and derricks forward), or if she is small a trawler or a tug. `base` is where her keel is: under the water, or up on
   * the blocks in the dry dock (her red bottom showing). */
  function vessel(x: number, y: number, w: number, h: number, tone: number, base: number): void {
    const cx = x + w / 2, cz = y + h / 2, s = S(cx, cz), g = G(cx, cz);
    const hulls = [0x1a1c20, 0x4a1a14, 0x1a2a44, 0x1f3a2a, 0x2a2a2a];
    const hull = hulls[Math.floor(tone * hulls.length) % hulls.length]!, deck = 0x4a4642;
    if (h > 20) {
      const top = 3.2, bow = 6, L = h - bow;
      s.box(cx, (base + top) / 2, y + L / 2, w, top - base, L, hull, deck);
      for (let k = 0; k < bow; k++) { const bw = w * (1 - (k + 0.5) / (bow + 1)); s.box(cx, (base + top + 0.3) / 2, y + L + k + 0.5, bw, top + 0.3 - base, 1, hull, deck); }
      s.box(cx, base < 0 ? 0.45 : base + 1, y + L / 2, w + 0.02, base < 0 ? 0.5 : 2, L, 0x7a2a1e); // the red below her waterline
      s.facade('z+', y + h + 0.01, cx - 0.6, cx + 0.6, top - 0.5, top, 0xd8d8d0);
      // aft: the accommodation block and bridge, its windows, the funnel
      s.box(cx, top + 3, y + 4.5, w - 1.6, 6, 7, 0xd8d4c8, 0xb8b4a8).box(cx, top + 6.3, y + 6, w + 0.6, 0.6, 2.4, 0xd8d4c8, 0x9a9690);
      for (let k = 0; k < 3; k++) for (let xx = x + 1.4; xx < x + w - 1.4; xx += 1.2) {
        if (chance(rng, 0.12)) g.facade('z+', y + 8.02, xx, xx + 0.6, top + 0.8 + k * 1.8, top + 1.6 + k * 1.8, 0xffd890); else s.facade('z+', y + 8.01, xx, xx + 0.6, top + 0.8 + k * 1.8, top + 1.6 + k * 1.8, 0x1a1c22);
      }
      g.facade('z+', y + 7.22, x + 0.6, x + w - 0.6, top + 6.65, top + 7.25, 0xa8c8d8);
      const fc = [0xc8a030, 0x2a2a2a, 0xa82a22, 0x2a4a8a][Math.floor(tone * 7) % 4]!;
      s.box(cx, top + 8.2, y + 2.4, 2.2, 3.4, 2.6, fc, 0x1a1a1a).box(cx, top + 9.4, y + 2.4, 2.24, 0.5, 2.64, 0x1a1a1a);
      // forward: the hatches, the masts and derricks between them, the foremast with its light
      const hatchC = [0x2a4a3a, 0x3a3c40, 0x2a3a5a, 0x5a3a24][Math.floor(tone * 11) % 4]!;
      for (let z = y + 10; z < y + L - 3; z += 9) {
        s.box(cx, top + 0.45, z + 3, w - 3, 0.9, 6, hatchC, new Color(hatchC).multiplyScalar(1.2).getHex());
        s.box(cx, top + 3.2, z - 0.2, 0.4, 6.4, 0.4, 0xd8d4c8).box(cx, top + 5.4, z - 0.2, w - 2.6, 0.25, 0.25, 0xd8d4c8);
        for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) s.box(cx + sx * 0.9, top + 1.2 + k * 0.6, z + 0.6 + k * 0.9, 0.18, 0.18, 1, 0x8a8680);
      }
      s.box(cx, top + 4, y + L - 1, 0.3, 8, 0.3, 0xd8d4c8);
      g.box(cx, top + 8.1, y + L - 1, 0.25, 0.25, 0.25, 0xfff0d0);
      if (base < 0) for (const z of [y + 1, y + h - 2]) s.box(x + (tone > 0.5 ? -0.6 : w + 0.6), top - 0.3, z, 1.2, 0.08, 0.08, 0x8a8070); // her mooring lines
      lights.push({ pos: new Vector3(cx, top + 7, y + 8.5), color: 0xffd890, kind: 'lamp', broken: false });
      return;
    }
    const tug = w < 4.2, top = tug ? 1.8 : 1.6, L = h - 2.4;
    const small = tug ? 0x1a1a1a : [0x2a4a8a, 0xa82a22, 0x2a5a3a, 0xd8d4c8][Math.floor(tone * 4) % 4]!;
    s.box(cx, (base + top) / 2, y + L / 2, w, top - base, L, small, 0x5a5048);
    for (let k = 0; k < 3; k++) s.box(cx, (base + top) / 2, y + L + k * 0.8 + 0.4, w * (1 - (k + 1) / 4), top - base, 0.8, small, 0x5a5048);
    if (tug) {
      for (let z = y + 1; z < y + h - 2; z += 1.4) for (const xx of [x - 0.15, x + w + 0.15]) s.box(xx, top - 0.5, z, 0.3, 0.7, 0.9, 0x141414); // the tyres along her side
      s.box(cx, top + 1, cz, w - 1, 2, 3.6, 0xd8d4c8).box(cx, top + 2.8, cz - 1.8, 1.4, 1.8, 1.4, 0xa82a22, 0x1a1a1a);
      g.facade('z+', cz + 1.82, x + 0.8, x + w - 0.8, top + 1.2, top + 1.8, 0xd8e8f0);
    } else { // a trawler: the wheelhouse forward, the gantry over her stern, the nets on their drum
      s.box(cx, top + 1.1, y + h * 0.62, w - 1.2, 2.2, 2.6, 0xd8d4c8, 0x9a9690);
      if (chance(rng, 0.4)) g.facade('z+', y + h * 0.62 + 1.32, x + 0.9, x + w - 0.9, top + 1.3, top + 1.9, 0xffd890);
      for (const xx of [x + 0.4, x + w - 0.4]) s.box(xx, top + 2, y + 1.2, 0.2, 4, 0.2, 0xc8a030);
      s.box(cx, top + 4, y + 1.2, w - 0.6, 0.25, 0.25, 0xc8a030);
      s.prism(cx, top + 0.6, y + 3.2, 0.8, 1.2, 8, 0x2a4a3a);
      s.box(cx, top + 3.4, y + h * 0.62, 0.15, 4.4, 0.15, 0xd8d4c8);
      g.box(cx, top + 5.7, y + h * 0.62, 0.2, 0.2, 0.2, 0x4aff6a);
    }
  }

  /** Kessington's council tower block: grey concrete panels, a balcony slab along each floor with the washing still on
   * some, the stair and lift core up one end, a few windows lit, the roof's water tank. */
  function councilBlock(b: Building): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2, s = S(cx, cz), g = G(cx, cz);
    const c = new Color().setHSL(0.08, 0.04, 0.36 + b.tone * 0.1);
    s.box(cx, b.height / 2, cz, b.w, b.height, b.h, c.getHex(), 0x3a3b3d);
    const alongX = b.w >= b.h, len = alongX ? b.w : b.h;
    s.box(alongX ? b.x - 1 : cx, b.height / 2 + 1, alongX ? cz : b.y - 1, alongX ? 2 : b.w * 0.4, b.height + 2, alongX ? b.h * 0.4 : 2, c.clone().multiplyScalar(0.85).getHex(), 0x3a3b3d); // the core
    const face = alongX ? 'z+' : 'x+', plane = alongX ? b.y + b.h : b.x + b.w, a0 = alongX ? b.x : b.y;
    for (let y = 3; y < b.height - 1; y += 2.8) {
      if (alongX) s.box(cx, y - 0.1, b.y + b.h + 0.5, b.w, 0.2, 1, 0x6a6864); else s.box(b.x + b.w + 0.5, y - 0.1, cz, 1, 0.2, b.h, 0x6a6864); // the balcony slab
      for (let u = a0 + 0.8; u < a0 + len - 1.2; u += 2.2) {
        if (chance(rng, 0.08)) g.facade(face, plane + 0.01, u, u + 1.2, y + 0.5, y + 1.9, pick(rng, [0xffd27a, 0xe8e0c8, 0x9ab0d0]));
        else s.facade(face, plane, u, u + 1.2, y + 0.5, y + 1.9, chance(rng, 0.15) ? 0x070809 : 0x161a20);
        if (chance(rng, 0.05)) s.facade(face, plane + 0.9, u, u + 1.4, y + 0.6, y + 1.1, pick(rng, [0xc8c0b0, 0x8a3a2a, 0x3a5a8a])); // washing
      }
    }
    for (const [f, pl] of (alongX ? [['z-', b.y]] : [['x-', b.x]]) as Array<['z-' | 'x-', number]>) for (let y = 3; y < b.height - 1; y += 2.8) for (let u = a0 + 1; u < a0 + len - 1.2; u += 2.6) s.facade(f, pl - 0.01, u, u + 0.9, y + 0.6, y + 1.6, 0x161a20);
    s.box(cx, b.height + 1, cz, Math.min(4, b.w * 0.5), 2, Math.min(3, b.h * 0.5), 0x4a4a48);
  }

  function cityFront(b: Building, shop: boolean): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const s = S(cx, cz), g = G(cx, cz);
    // Kessington: soot-dark red brick, white sashes, stone bands, slate roofs; Port Halden's downtown: pale stone, wide
    // windows between stone piers, flat roofs; the docks: either
    const brick = kess || (!midtown && b.tone < 0.6);
    const wall = kess ? new Color().setHSL(0.015 + b.tone * 0.035, 0.45, 0.22 + b.tone * 0.1)
      : midtown ? new Color().setHSL(0.1 + b.tone * 0.03, 0.14, 0.5 + b.tone * 0.14)
      : brick ? new Color().setHSL(0.025 + b.tone * 0.03, 0.42, 0.26 + b.tone * 0.1) : new Color().setHSL(0.1, 0.2, 0.42 + (b.tone - 0.6) * 0.3);
    const trim = kess ? 0xb8ae98 : brick ? 0xa89a84 : new Color(wall).multiplyScalar(0.82).getHex();
    s.box(cx, b.height / 2, cz, b.w, b.height, b.h, wall.getHex(), 0x2e2f31);
    const pitched = kess && !shop && b.height < 16 && Math.min(b.w, b.h) < 14;
    if (pitched) { // a slate roof, its ridge along the longer side, a dormer or two
      const alongX = b.w >= b.h;
      s.gable(cx, cz, b.w + 0.5, b.h + 0.5, b.height, Math.min(3.2, Math.min(b.w, b.h) * 0.32), alongX, 0x2a2d33, wall.getHex());
      for (let k = int(rng, 0, 2); k > 0; k--) {
        const u = range(rng, 0.25, 0.75), dx = alongX ? b.x + b.w * u : cx + b.w * 0.2, dz = alongX ? cz + b.h * 0.2 : b.y + b.h * u;
        s.box(dx, b.height + 0.9, dz, 1.2, 1.2, 1.2, 0x2a2d33);
        g.facade(alongX ? 'z+' : 'x+', alongX ? dz + 0.61 : dx + 0.61, (alongX ? dx : dz) - 0.35, (alongX ? dx : dz) + 0.35, b.height + 0.5, b.height + 1.2, chance(rng, 0.2) ? 0xffd27a : 0x14171c);
      }
    } else s.box(cx, b.height + 0.35, cz, b.w + 0.3, 0.7, b.h + 0.3, trim, 0x3a3b3d); // the cornice and the parapet over it
    if (midtown && !shop && b.w > 7 && b.h > 7) s.box(cx + range(rng, -1, 1), b.height + 1.4, cz + range(rng, -1, 1), b.w * 0.35, 1.4, b.h * 0.3, 0x5a5c5e, 0x6a6c6e); // the plant room on the roof
    const faces: Array<['x+' | 'x-' | 'z+' | 'z-', number, number, number]> = [
      ['z+', b.y + b.h + 0.02, b.x, b.x + b.w], ['z-', b.y - 0.02, b.x, b.x + b.w],
      ['x+', b.x + b.w + 0.02, b.y, b.y + b.h], ['x-', b.x - 0.02, b.y, b.y + b.h],
    ];
    const floors = Math.max(0, Math.floor((b.height - 3.8) / 3));
    for (const [face, plane, a0, a1] of faces) {
      const span = a1 - a0, out = face[1] === '+' ? 0.01 : -0.01;
      // the shopfront: its fascia, a stall riser, glass or a shutter
      const fascia = pick(rng, [0x2a3a2a, 0x3a1e1a, 0x1e2a3a, 0x2a2a2a, 0x5a4a1a]);
      s.facade(face, plane, a0 + 0.3, a1 - 0.3, 3.0, 3.6, fascia);
      const r = next(rng);
      if (r < 0.4) s.facade(face, plane, a0 + 0.6, a1 - 0.6, 0.5, 2.8, 0x5a5c60); // the shutter down
      else if (r < 0.55) g.facade(face, plane + out, a0 + 0.6, a1 - 0.6, 0.5, 2.8, 0xd8b878); // still lit inside
      else { s.facade(face, plane, a0 + 0.6, a1 - 0.6, 0.5, 2.8, 0x101317); if (r > 0.85) s.disc(face[0] === 'z' ? cx : plane + (face[1] === '+' ? 1 : -1), face[0] === 'z' ? plane + (face[1] === '+' ? 1 : -1) : cz, 1, 0.02, 0x5a6068, 8, 0.6, int(rng, 1, 1e6)); }
      const cols = Math.max(1, Math.floor(span / (midtown ? 2.6 : 2.2))), step = span / cols;
      for (let f = 0; f < floors; f++) {
        const y0 = 4.5 + f * 3;
        if (kess) s.facade(face, plane + out * 0.3, a0, a1, y0 - 0.5, y0 - 0.3, trim); // a stone band at each floor
        for (let c = 0; c < cols; c++) {
          const ww = midtown ? 0.7 : kess ? 0.36 : 0.4, w0 = a0 + c * step + step * (1 - ww) / 2, w1 = w0 + step * ww, wy1 = y0 + (kess ? 2.1 : 1.8);
          if (kess) s.facade(face, plane + out * 0.4, w0 - 0.1, w1 + 0.1, y0 - 0.08, wy1 + 0.1, 0xd8d4c8); // the white sash frame
          if (chance(rng, 0.06)) g.facade(face, plane + out, w0, w1, y0, wy1, pick(rng, [0xffd27a, 0xffc36a]));
          else s.facade(face, plane + out * (kess ? 0.6 : 0), w0, w1, y0, wy1, chance(rng, 0.12) ? 0x070809 : midtown ? 0x1a2230 : 0x161a20);
          if (kess) s.facade(face, plane + out * 0.8, w0, w1, (y0 + wy1) / 2 - 0.05, (y0 + wy1) / 2 + 0.05, 0xd8d4c8); // the meeting rail
          else s.facade(face, plane + out * 0.5, w0 - 0.12, w1 + 0.12, y0 - 0.15, y0, trim); // the sill
        }
      }
    }
    for (let k = shop || midtown ? 0 : int(rng, 1, 3); k > 0; k--) { // chimney stacks, their pots
      const x = b.x + range(rng, 0.8, b.w - 0.8), z = b.y + range(rng, 0.8, b.h - 0.8);
      const ch = pitched ? 2.2 : 0;
      s.box(x, b.height + 1.1 + ch / 2, z, 1.2, 2.2 + ch, 0.7, wall.clone().multiplyScalar(0.85).getHex(), 0x2a2a2a);
      s.prism(x - 0.25, b.height + 2.4 + ch, z, 0.14, 0.5, 6, 0x8a5a3a).prism(x + 0.25, b.height + 2.4 + ch, z, 0.14, 0.5, 6, 0x8a5a3a);
    }
    if (shop) { const awn = pick(rng, [0x7a2a24, 0x245a6a, 0x6a5a24, 0x3a3a44]); s.box(cx, 2.9, b.y + b.h + 0.6, b.w * 0.8, 0.15, 1.2, awn); }
  }

  function house(b: Building): void {
    if (drowned) { terrace(b); return; }
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const s = S(cx, cz), g = G(cx, cz);
    const r = next(rng);
    const burned = r < (pal?.burnt ?? 0.12), boarded = !burned && r < 0.4;
    const wall = burned ? new Color(0x221e1b) : pal?.wall ? pal.wall(b.tone) : new Color().setHSL(0.05 + b.tone * 0.12, 0.18, 0.32 + b.tone * 0.14);
    s.box(cx, b.height / 2, cz, b.w, b.height, b.h, wall.getHex());
    const roof = pick(rng, [0x3a2420, 0x2a2d33, 0x3d3226, 0x24302a]);
    if (pal?.flatRoofs && !burned) { // adobe: a flat roof behind a low parapet, the roof beams poking through the wall
      s.box(cx, b.height + 0.25, cz, b.w + 0.1, 0.5, b.h + 0.1, wall.clone().offsetHSL(0, 0, -0.04).getHex(), wall.clone().offsetHSL(0, 0, -0.12).getHex());
      for (let x = b.x + 0.6; x < b.x + b.w - 0.4; x += 1.1) s.box(x, b.height - 0.5, b.y + b.h + 0.15, 0.16, 0.16, 0.3, 0x4a3420);
    } else if (burned) {
      // the roof fell in: charred rafters over an open top
      for (let k = 0; k < 4; k++) s.box(cx - b.w / 2 + (k + 0.5) * (b.w / 4), b.height + 0.4, cz, 0.2, 0.2, b.h * range(rng, 0.4, 1), 0x0d0b0a);
      s.floor(b.x + 0.2, b.y + 0.2, b.x + b.w - 0.2, b.y + b.h - 0.2, b.height + 0.01, 0x0a0908);
    } else {
      s.gable(cx, cz, b.w + 0.6, b.h + 0.6, b.height, 2.2, b.w > b.h, roof, wall.clone().offsetHSL(0, 0, -0.05).getHex());
    }
    // a door and two windows on the street side: lit, dark, burned out or boarded over
    s.facade('z+', b.y + b.h + 0.02, cx - 0.5, cx + 0.5, 0.15, 2.1, burned ? 0x050505 : 0x2a1d14);
    const plank = 0x6a5236;
    for (const ox of [-b.w * 0.3, b.w * 0.3]) {
      if (!burned && !boarded && chance(rng, 0.15)) g.facade('z+', b.y + b.h + 0.03, cx + ox - 0.55, cx + ox + 0.55, 1.2, 2.2, 0xffcf7a);
      else s.facade('z+', b.y + b.h + 0.02, cx + ox - 0.55, cx + ox + 0.55, 1.2, 2.2, burned ? 0x050505 : 0x14171c);
      if (boarded) for (const y of [1.4, 1.75, 2.05]) s.box(cx + ox, y, b.y + b.h + 0.06, 1.3, 0.16, 0.05, plank);
      if (burned) s.facade('z+', b.y + b.h + 0.025, cx + ox - 0.8, cx + ox + 0.8, 2.2, 3.2, 0x0a0908); // soot
    }
    if (boarded) {
      s.box(cx, 1.0, b.y + b.h + 0.07, 1.2, 0.16, 0.05, plank);
      s.box(cx, 1.5, b.y + b.h + 0.07, 1.2, 0.16, 0.05, plank);
      chance(rng, 0.7); // (search-team sprays are gone from houses: a mark on a door now means something, see render/plague.ts)
    }
    if (!burned && chance(rng, 0.18)) smear(s, cx + range(rng, -b.w * 0.4, b.w * 0.2), b.y + b.h + 0.025);
    s.facade('x+', b.x + b.w + 0.02, cz - 0.6, cz + 0.6, 1.2, 2.2, 0x14171c);
  }

  /** A drowned quarter terrace: two storeys of brick under a slate roof, one house or a pair (a house about every 5.5
   * along the front), each with its painted door, a window beside it and two above, chimney stacks on the ridge, and
   * the wall black to the knee where the flood stood. Faces south (north set: north); end-on to a street, east or west. */
  function terrace(b: Building): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const s = S(cx, cz), g = G(cx, cz);
    const across = b.w >= b.h; // its front runs along x
    const face: 'x+' | 'x-' | 'z+' | 'z-' = across ? (b.north ? 'z-' : 'z+') : (b.north ? 'x-' : 'x+');
    const plane = face === 'z+' ? b.y + b.h : face === 'z-' ? b.y : face === 'x+' ? b.x + b.w : b.x;
    const out = face === 'z+' || face === 'x+' ? 1 : -1;
    const lo = across ? b.x : b.y, len = across ? b.w : b.h;
    const wall = pal!.wall!(b.tone);
    const H = b.height;
    s.box(cx, H / 2, cz, b.w, H, b.h, wall.getHex());
    s.gable(cx, cz, b.w + 0.4, b.h + 0.4, H, 2.3, across, pick(rng, [0x2a2d33, 0x30333a, 0x26292e]), wall.clone().offsetHSL(0, 0, -0.04).getHex());
    const units = Math.max(1, Math.round(len / 5.5)), uw = len / units;
    const f = (a0: number, a1: number, y0: number, y1: number, col: number, lit = false) => (lit ? g : s).facade(face, plane + out * (lit ? 0.03 : 0.02), a0, a1, y0, y1, col);
    f(lo, lo + len, 0.05, 1.1, wall.clone().multiplyScalar(0.45).getHex()); // the flood line
    for (let u = 0; u < units; u++) {
      const a = lo + u * uw, mirror = u % 2 === 1; // a pair: the doors side by side at the party wall
      const door = mirror ? a + 0.5 : a + uw - 1.5, win = mirror ? a + uw - 2.2 : a + 0.7;
      f(door, door + 1, 0.1, 2.2, pick(rng, [0x2a3a5a, 0x5a1a1a, 0x1a3a2a, 0x2a1d14, 0x3a3a3a]));
      const lit = chance(rng, 0.08), boarded = !lit && chance(rng, 0.25);
      f(win, win + 1.5, 1.0, 2.3, lit ? 0xffcf7a : 0x14171c, lit);
      for (const wx of [a + 0.7, a + uw - 2.2]) f(wx, wx + 1.5, 3.6, 5.0, chance(rng, 0.06) ? 0xffcf7a : 0x14171c, false);
      if (boarded) for (const y of [1.3, 1.7, 2.05]) f(win - 0.1, win + 1.6, y, y + 0.14, 0x6a5236);
      if (u > 0 || units === 1) { const at = units === 1 ? a + uw / 2 : a; s.box(across ? at : cx, H + 2.3, across ? cz : at, 0.8, 1.6, 0.8, wall.clone().offsetHSL(0, 0, -0.06).getHex()); } // a chimney stack on the ridge, at the party wall
      const dc = door + 0.5; // the doorstep
      if (across) s.box(dc, 0.1, plane + out * 0.3, 1.3, 0.2, 0.6, 0x5a5854); else s.box(plane + out * 0.3, 0.1, dc, 0.6, 0.2, 1.3, 0x5a5854);
    }
    if (face === 'z+' && chance(rng, 0.1)) smear(s, cx + range(rng, -len / 3, len / 4), plane + 0.025);
  }

  /** A false front on Main Street: a plank building with a tall flat facade standing above its roof to make it look
   * bigger, a sign board across it, the porch roof out over the boardwalk on posts, windows lit or dark or boarded. */
  function front(b: Building): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const s = S(cx, cz), g = G(cx, cz);
    const out = b.north ? -1 : 1, face = b.north ? 'z-' : 'z+', plane = b.north ? b.y : b.y + b.h;
    const paint = pick(rng, [0x7a5a3a, 0x8a6a48, 0x5a6668, 0x7a3a2a, 0x9a8866, 0x6a5848, 0x4a5a48]);
    const wall = new Color(paint).multiplyScalar(0.8 + b.tone * 0.25).getHex(), trim = new Color(paint).multiplyScalar(0.6).getHex();
    const body = b.height - range(rng, 1.2, 2.2);
    s.box(cx, body / 2, cz, b.w, body, b.h, wall, 0x3a3028);
    s.box(cx, b.height / 2, plane - out * 0.15, b.w + 0.1, b.height, 0.3, wall, trim); // the false front
    s.box(cx, b.height + 0.12, plane - out * 0.15, b.w + 0.5, 0.25, 0.55, trim); // its cornice
    s.facade(face, plane + out * 0.02, cx - b.w * 0.36, cx + b.w * 0.36, b.height - 1.7, b.height - 0.6, pick(rng, [0xd8cfb4, 0x2a2420, 0x7a2a22, 0x1f3a4a])); // the sign
    const r = next(rng), boarded = r < 0.3, lit = !boarded && r > 0.72;
    s.facade(face, plane + out * 0.02, cx - 0.6, cx + 0.6, 0.25, 2.5, 0x2a1d14); // the door
    for (const ox of [-b.w * 0.3, b.w * 0.3]) {
      if (lit) g.facade(face, plane + out * 0.03, cx + ox - 0.9, cx + ox + 0.9, 0.9, 2.4, 0xffc472);
      else s.facade(face, plane + out * 0.02, cx + ox - 0.9, cx + ox + 0.9, 0.9, 2.4, 0x14120f);
      if (boarded) for (const y of [1.2, 1.7, 2.2]) s.box(cx + ox, y, plane + out * 0.07, 2.0, 0.18, 0.05, 0x6a5236);
      if (b.height > 5.4) s.facade(face, plane + out * 0.02, cx + ox - 0.45, cx + ox + 0.45, 3.4, 4.4, chance(rng, 0.15) ? 0xffc472 : 0x14120f); // upstairs
    }
    if (lit) lights.push({ pos: new Vector3(cx, 1.6, plane + out * 2), color: 0xffb860, kind: 'lamp', broken: chance(rng, 0.3) });
    // the porch roof over the boardwalk, on posts at its edge
    const pz = plane + out * 1.3;
    s.box(cx, 3.05, pz, b.w + 0.3, 0.12, 2.7, 0x4a3a2a, 0x5a4a36);
    for (const ox of [-b.w / 2 + 0.2, b.w / 2 - 0.2]) s.box(cx + ox, 1.5, plane + out * 2.5, 0.16, 3.0, 0.16, 0x4a3a2a);
    if (chance(rng, 0.35)) s.box(cx + range(rng, -b.w * 0.3, b.w * 0.3), 0.5, plane + out * 1.6, 0.9, 0.9, 0.9, 0x5a4230); // a barrel on the boardwalk
  }

  /** A burnt-out shell: four walls torn down to ragged tops, black window holes, nothing inside but the dark. */
  function ruin(b: Building): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const s = S(cx, cz);
    const wall = new Color().setHSL(0.06, 0.07, 0.07 + b.tone * 0.05), soot = 0x050404, T = 0.35; // charred: what is left is black with soot
    s.floor(b.x + T, b.y + T, b.x + b.w - T, b.y + b.h - T, 0.2, 0x0a0908); // what is left of the floors, fallen to the ground
    // each wall in short runs of different heights: the ragged top of a building that burned and fell in
    const run = (alongX: boolean, fixed: number, a0: number, a1: number) => {
      for (let u = a0; u < a1 - 0.05; u += 1.6) {
        const len = Math.min(1.6, a1 - u), h = b.height * range(rng, 0.35, 1);
        const x = alongX ? u + len / 2 : fixed, z = alongX ? fixed : u + len / 2;
        s.box(x, h / 2, z, alongX ? len : T, h, alongX ? T : len, wall.getHex(), wall.clone().offsetHSL(0, 0, -0.06).getHex());
        if (h > 3 && chance(rng, 0.6)) { // a window hole, scorched above
          const y0 = range(rng, 1, Math.min(h - 1.6, 4));
          if (alongX) s.facade(fixed > cz ? 'z+' : 'z-', fixed + (fixed > cz ? T / 2 + 0.01 : -T / 2 - 0.01), u + 0.3, u + len - 0.3, y0, y0 + 1.2, soot);
          else s.facade(fixed > cx ? 'x+' : 'x-', fixed + (fixed > cx ? T / 2 + 0.01 : -T / 2 - 0.01), u + 0.3, u + len - 0.3, y0, y0 + 1.2, soot);
        }
      }
    };
    run(true, b.y + T / 2, b.x, b.x + b.w);
    run(true, b.y + b.h - T / 2, b.x, b.x + b.w);
    run(false, b.x + T / 2, b.y + T, b.y + b.h - T);
    run(false, b.x + b.w - T / 2, b.y + T, b.y + b.h - T);
    for (let k = int(rng, 1, 3); k > 0; k--) s.box(b.x + range(rng, 1, b.w - 1), range(rng, 0.3, b.height * 0.5), b.y + range(rng, 1, b.h - 1), range(rng, 1.5, 3), 0.3, 0.3, 0x1a1816); // a fallen beam
  }

  /** A dark smear of blood at hand height on a z+ wall, with a couple of drips. */
  function smear(s: MeshBuilder, x: number, z: number): void {
    s.facade('z+', z, x, x + range(rng, 0.5, 1.1), range(rng, 0.7, 1.0), range(rng, 1.2, 1.6), 0x3a0707);
    for (let k = 0; k < 2; k++) {
      const dx = x + range(rng, 0.1, 0.5);
      s.facade('z+', z + 0.002, dx, dx + 0.06, range(rng, 0.25, 0.6), 0.9, 0x340606);
    }
  }

  function car(b: Building, wreck: boolean): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const s = S(cx, cz), g = G(cx, cz);
    const alongZ = b.h > b.w;
    const L = alongZ ? b.h : b.w, W = alongZ ? b.w : b.h;
    const body = wreck ? 0x2a221e : CAR_COLORS[Math.floor(b.tone * CAR_COLORS.length)]!;
    const bx = (l: number, w: number) => (alongZ ? [w, l] : [l, w]) as [number, number];
    const [w1, d1] = bx(L, W);
    s.box(cx, 0.75, cz, w1, 0.9, d1, body, wreck ? 0x1d1816 : new Color(body).offsetHSL(0, 0, 0.05).getHex());
    const [w2, d2] = bx(L * 0.5, W * 0.88);
    s.box(cx, 1.5, cz, w2, 0.6, d2, wreck ? 0x0e0c0b : 0x0f1418, wreck ? 0x15110f : body);
    if (!wreck) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const [ox, oz] = alongZ ? [sx * W * 0.42, sz * L * 0.3] : [sx * L * 0.3, sz * W * 0.42];
        s.box(cx + ox, 0.35, cz + oz, alongZ ? 0.3 : 0.7, 0.7, alongZ ? 0.7 : 0.3, 0x0b0b0c);
      }
    } else if (chance(rng, 0.4)) {
      g.prism(cx, 1.6, cz, 0.3, 0.6, 5, 0xff6a1a, 0xffa040); // still smouldering
      lights.push({ pos: new Vector3(cx, 2.2, cz), color: 0xff6020, kind: 'fire', broken: true });
    }
  }

  function lamp(b: Building): void {
    const cx = b.x + b.w / 2, cz = b.y + b.h / 2;
    const s = S(cx, cz), g = G(cx, cz);
    if (kess) { // a cast-iron lamp: a fluted post on its plinth, the ladder bar, a four-paned lantern with its cap
      const IRON = 0x1c2620, H = 4.6;
      s.box(cx, 0.35, cz, 0.42, 0.7, 0.42, IRON).box(cx, H / 2, cz, 0.16, H, 0.16, IRON).box(cx, H - 0.9, cz, 0.9, 0.08, 0.08, IRON);
      const dead = next(rng) < 0.35, broken = next(rng) < 0.4;
      g.box(cx, H + 0.35, cz, 0.42, 0.6, 0.42, dead ? 0x2a2a2a : lampColor);
      s.cone(cx, H + 0.65, cz, 0.32, 0.35, 4, IRON);
      if (!dead) lights.push({ pos: new Vector3(cx, H + 0.2, cz), color: lampColor, kind: 'lamp', broken });
      return;
    }
    if (midtown || edge) { // a modern street light: a tall slim steel column, its arm out over the road, the lantern flat under it
      const STEEL = 0x7a7c80, H = 8;
      s.box(cx, H / 2, cz, 0.18, H, 0.18, STEEL, 0x8a8c90);
      const nb = map.paths?.length ? map.paths.reduce((best, p) => { for (const q of p.pts) { const d = Math.hypot(q.x - cx, q.y - cz); if (d < best.d) best = { d, q }; } return best; }, { d: 1e9, q: { x: cx, y: cz + 1 } }) : { d: 0, q: { x: cx, y: cz + 1 } };
      const ddx = nb.q.x - cx, ddz = nb.q.y - cz, dl = Math.hypot(ddx, ddz) || 1, ox = (ddx / dl) * 1.8, oz = (ddz / dl) * 1.8;
      s.box(cx + ox / 2, H, cz + oz / 2, Math.abs(ox) + 0.12, 0.1, Math.abs(oz) + 0.12, STEEL);
      const dead = next(rng) < 0.3, broken = next(rng) < 0.3;
      g.box(cx + ox, H - 0.12, cz + oz, 0.9, 0.12, 0.9, dead ? 0x2a2a2a : 0xe8ecf0);
      if (!dead) lights.push({ pos: new Vector3(cx + ox, H - 0.4, cz + oz), color: lampColor, kind: 'lamp', broken });
      return;
    }
    const i = Math.floor((cx - STREET) / PITCH), j = Math.floor((cz - STREET) / PITCH);
    const bcx = STREET + i * PITCH + BLOCK / 2, bcz = STREET + j * PITCH + BLOCK / 2;
    const dx = Math.sign(cx - bcx) || 1, dz = Math.sign(cz - bcz) || 1;
    s.box(cx, b.height / 2, cz, 0.22, b.height, 0.22, 0x3a3d42);
    const ax = cx + dx * 1.2, az = cz + dz * 1.2;
    s.box((cx + ax) / 2, b.height - 0.1, (cz + az) / 2, Math.abs(ax - cx) + 0.15, 0.12, Math.abs(az - cz) + 0.15, 0x3a3d42);
    const broken = next(rng) < 0.4; // flickering
    const dead = next(rng) < 0.35; // out
    g.box(ax, b.height - 0.3, az, 0.45, 0.2, 0.45, dead ? 0x2a2a2a : lampColor);
    if (!dead) lights.push({ pos: new Vector3(ax, b.height - 0.5, az), color: lampColor, kind: 'lamp', broken });
  }

  quarantineLine();

  /**
   * The edge of the district: the cordon the army put round it when it pulled out. Concrete barriers, a wire fence
   * twice a man's height topped with razor wire, hazard boards, and floodlight towers (half of them dead) looking in.
   * Drawn just outside the line nobody can cross; along the water the harbour is the edge.
   */
  function quarantineLine(): void {
    const size = map.size;
    const water = map.buildings.filter((b) => b.kind === 'water').reduce((m, b) => Math.min(m, b.y), size);
    const CONCRETE = 0x5f5e5a, CONCRETE_TOP = 0x75736e, STEEL = 0x2b2d31, WIRE = 0x575b61, RAZOR = 0x8a8e94;
    // one side: `along` runs from a to b at `at` across, with `out` the way out of the district (-1 or +1)
    const side = (alongX: boolean, at: number, a: number, b: number, out: number) => {
      const P = (u: number, v: number): [number, number] => (alongX ? [u, at + v * out] : [at + v * out, u]);
      const box = (u: number, y: number, v: number, len: number, h: number, thick: number, col: number, top = col) => {
        const [x, z] = P(u, v);
        S(x, z).box(x, y, z, alongX ? len : thick, h, alongX ? thick : len, col, top);
      };
      // jersey barriers, end to end with a hand's gap
      for (let u = a; u < b - 0.5; u += 3.8) {
        const len = Math.min(3.6, b - u);
        box(u + len / 2, 0.35, 0.55, len, 0.7, 0.8, CONCRETE, CONCRETE_TOP);
        box(u + len / 2, 0.9, 0.55, len, 0.45, 0.4, CONCRETE, CONCRETE_TOP);
      }
      // the fence behind them: posts, and the wire in runs between every few posts
      const FENCE = 1.15, H = 5.6;
      for (let u = a; u <= b; u += 4) box(u, H / 2, FENCE, 0.14, H, 0.14, STEEL);
      for (let u = a; u < b; u += 16) {
        const len = Math.min(16, b - u);
        for (let y = 1.4; y < H - 0.2; y += 0.55) box(u + len / 2, y, FENCE, len, 0.035, 0.035, WIRE);
        for (let k = 0.5; k < len; k += 1.0) box(u + k, (1.2 + H) / 2, FENCE, 0.03, H - 1.2, 0.03, WIRE); // the mesh's uprights
        // razor wire along the top: two strands and the barbs between them
        box(u + len / 2, H + 0.15, FENCE - 0.25, len, 0.05, 0.05, RAZOR);
        box(u + len / 2, H + 0.45, FENCE + 0.1, len, 0.05, 0.05, RAZOR);
        for (let k = 0.3; k < len; k += 0.6) box(u + k, H + 0.3, FENCE - 0.07, 0.05, 0.42, 0.4, RAZOR);
      }
      // hazard boards on the wire, black and yellow
      for (let u = a + 10; u < b - 4; u += 28) {
        box(u, 2.6, FENCE - 0.12, 2.4, 1.3, 0.05, 0x1a1a1a);
        for (let k = 0; k < 5; k++) box(u - 1.0 + k * 0.5, 2.6, FENCE - 0.15, 0.24, 1.1, 0.04, 0xd8b020);
      }
      // floodlight towers outside the wire, lamps facing in; some still burning
      for (let u = a + 22; u < b - 10; u += 56) {
        box(u, 4.5, 2.4, 0.3, 9, 0.3, STEEL);
        box(u, 9, 2.4, 2.2, 0.6, 0.5, STEEL);
        const live = chance(rng, 0.55);
        const [lx, lz] = P(u, 2.4 - 0.32);
        G(lx, lz).box(lx, 8.95, lz, alongX ? 1.8 : 0.06, 0.4, alongX ? 0.06 : 1.8, live ? 0xf4f7ff : 0x2a2a2a);
        if (live) { const [x, z] = P(u, 0.5 - 6); lights.push({ pos: new Vector3(x, 8, z), color: 0xe8f0ff, kind: 'flood', broken: chance(rng, 0.4) }); }
      }
    };
    side(true, 0, 0, size, -1); // along the near edge
    side(false, 0, 0, water, -1); // the two ends, down to the water
    side(false, size, 0, water, 1);
  }

  const solidMat = weather(new MeshLambertMaterial({
    vertexColors: true,
    // mark pixels for the player's x-ray silhouette (drawn only where the city hides them)
    stencilWrite: true, stencilRef: 1, stencilFunc: AlwaysStencilFunc, stencilZPass: ReplaceStencilOp,
  }));
  const groundMat = weather(new MeshLambertMaterial({ vertexColors: true }));
  const glowMat = new MeshBasicMaterial({ vertexColors: true });
  const group = new Group();
  let triangles = 0;
  const canopy = forest ? { player: new Vector3(0, -100, 0), camera: new Vector3() } : undefined;
  const crownMat = canopy ? openCanopy(new MeshLambertMaterial({
    vertexColors: true, stencilWrite: true, stencilRef: 1, stencilFunc: AlwaysStencilFunc, stencilZPass: ReplaceStencilOp,
  }), canopy) : solidMat;
  for (const cb of crowns) if (cb.triangles > 0) { group.add(new Mesh(cb.build(), crownMat)); triangles += cb.triangles; }
  for (let k = 0; k < n * n; k++) {
    if (grounds[k]!.triangles > 0) { group.add(new Mesh(grounds[k]!.build(), groundMat)); triangles += grounds[k]!.triangles; }
    if (solids[k]!.triangles > 0) { group.add(new Mesh(solids[k]!.build(), solidMat)); triangles += solids[k]!.triangles; }
    if (glows[k]!.triangles > 0) { group.add(new Mesh(glows[k]!.build(), glowMat)); triangles += glows[k]!.triangles; }
  }

  // light pools on the ground under every light (cheap fake lighting for lights without a real light)
  const pools = new InstancedMesh(
    new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ map: poolTexture(), transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0.5 }),
    Math.max(1, lights.length),
  );
  const o = new Object3D();
  const c = new Color();
  lights.forEach((l, k) => {
    const r = l.kind === 'fire' ? 6 : l.kind === 'flood' ? 16 : 9;
    o.position.set(l.pos.x, 0.2, l.pos.z);
    o.scale.set(r, 1, r);
    o.updateMatrix();
    pools.setMatrixAt(k, o.matrix);
    pools.setColorAt(k, c.setHex(l.color).multiplyScalar(l.kind === 'fire' ? 0.5 : 0.35));
  });
  pools.count = lights.length;
  pools.frustumCulled = false;
  pools.renderOrder = 1;

  return { group, pools, lights, triangles, ...(canopy ? { canopy } : {}) };
}

/**
 * Leaves that open over you: anything more than head height within a few metres of the line from the player up to the
 * camera is dithered away (more of it the nearer the line), so in the woods you see the trail you are on, not the tops
 * of the trees over it. The player and the camera come in from the view each frame.
 */
function openCanopy(m: MeshLambertMaterial, at: { player: Vector3; camera: Vector3 }): MeshLambertMaterial {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uPlayer = { value: at.player };
    shader.uniforms.uCam = { value: at.camera };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeafP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vLeafP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeafP;\nuniform vec3 uPlayer;\nuniform vec3 uCam;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  if (uPlayer.y > -50.0) { // (no one there yet: the district viewer, the first frame)
    vec3 pc = uCam - uPlayer;
    float L = max(length(pc), 0.001);
    vec3 d = pc / L, rel = vLeafP - uPlayer;
    float off = length(rel - d * clamp(dot(rel, d), 0.0, L));
    float keep = smoothstep(3.2, 6.5, off) + step(vLeafP.y, 1.9);
    vec2 q = mod(floor(gl_FragCoord.xy), 4.0);
    float bayer = (mod(q.x + q.y * 2.0, 4.0) + mod(q.y, 2.0) * 0.5) / 4.5;
    if (keep < 1.0 && bayer > keep * 0.95) discard;
  }`);
  };
  return m;
}
