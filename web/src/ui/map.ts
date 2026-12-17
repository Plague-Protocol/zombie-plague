import { clearLeft, currentTask, fallenBlocks, finalChapter, isRevealed, requiredDone, type GameState } from '../../../core/state';
import { stepDef } from '../../../core/content';
import { objectiveFor, shortName } from '../../../core/story';
import type { MapData, Vec2 } from '../../../core/types';

// The map is drawn rotated 45 degrees so that "up" on the map is "up" on screen (the camera's
// fixed yaw). World (x, y) -> map: rotate by +45 degrees.
export const ROT = Math.PI / 4;
const PX = 3; // pixels per world unit in the cached base image (sharp when the full map is zoomed in)

const DISTRICT_COLORS: Record<string, string> = {
  downtown: '#3b3e46', residential: '#33402f', park: '#26402a', industrial: '#3d3935', outskirts: '#3a332b', water: '#0f2a3d',
};
const SOLID_COLORS: Record<string, string> = {
  tower: '#15161a', building: '#15161a', shop: '#2a2622', house: '#4a3a30', warehouse: '#24272c', container: '#5a3a2a',
  store: '#8c2422', hospital: '#c8c8c0', bus: '#6a6a60', truck: '#3f4628', sandbag: '#7a6a4a', ambulance: '#d8d8d2', tree: '#2e5a33', deadtree: '#4a4136', water: '#0f2a3d',
  wall: '#6a6258', counter: '#4a3e32',
  ruin: '#1d1b19', trunk: '#4a3a28', lookout: '#6a5038', tank: '#9a968c', jack: '#c8a020', cactus: '#4a6a34', rock: '#5a4e40',
  saltheap: '#e8e4da', pond: '#8a5a66', bleachers: '#8a8c90', plane: '#d8d4c8', conveyor: '#3a3a3c',
  derrick: '#c8a020', flarestack: '#ff7030', pipe: '#8a8c90', pit: '#0a0c0e',
  front: '#5a4430', mesa: '#7a4a30', watertower: '#5a4430', windpump: '#8a8c90', chapel: '#c8c0b0',
  church: '#8a867e', chimney: '#6a3a2a', rowboat: '#6a7a8a', bandstand: '#3a5a4a',
  heap: '#6a6660', girder: '#6a4a34', twall: '#9a9690', townhall: '#c8bca0', carpark: '#7a7a76', statue: '#4a7a6a', stand: '#8a3030', boxcar: '#6a4434', boathouse: '#5a4430', hedge: '#2a5a2a', gatehouse: '#d8cebc', tankcar: '#4a4a4c', hopper: '#5a5048', flatcar: '#5a5a5c', loco: '#c8a030', signalbox: '#c8b080', engineshed: '#5a3a30', gasholder: '#5a4a40', tram: '#3a3230', dozer: '#c89a20', engine: '#8a2a22', barricade: '#8a877e',
  ferry: '#d8d8d0', pillar: '#5a4a3a', elstair: '#5a4a3a', kiosk: '#2f5a3c', crane: '#c8a020', frame: '#8a8a86', fountain: '#6a7a8a',
  caravan: '#c8c4b4', barn: '#5a2a22', ship: '#3a3c44', leg: '#7a3226', shed: '#5a6058', drydock: '#1c1b1a', lighthouse: '#d8d4c8', fishmarket: '#3a5044',
};
/** Districts in the desert and in the burnt cities: sand, salt and ash instead of grass. */
const THEME_DISTRICTS: Record<string, Record<string, string>> = {
  desert: { residential: '#5a4a34', park: '#6a5638', outskirts: '#6a5638' },
  oilfield: { residential: '#4a4034', industrial: '#5a4a34', outskirts: '#6a5638' },
  saltflat: { residential: '#4a4540', industrial: '#8a857a', outskirts: '#9a958a' },
  wasteland: { residential: '#2e2c2a', park: '#2a2826', outskirts: '#2e2a27', downtown: '#34322f' },
  ruins: { residential: '#2e2c2a', park: '#3a3a32', outskirts: '#2e2a27', downtown: '#3a3835' },
};

/** The left safe-area inset (a phone's notch in landscape), in CSS px. */
export function insetLeft(): number {
  return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--l')) || 0;
}

/** The map image (roads, districts, buildings), drawn once per district and again each time a block falls:
 * fallen blocks are red, with the street round them stained. */
export function drawBase(map: MapData, fallen: number[] = []): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = Math.ceil(map.size * PX);
  const g = c.getContext('2d')!;
  g.scale(PX, PX);
  const woods = map.theme === 'woods' || map.theme === 'dusttown' || map.theme === 'wellfield' || map.theme === 'saltpan' || map.theme === 'drowned' || map.theme === 'burnt' || map.theme === 'zero' || map.theme === 'redzone' || map.theme === 'yards' || map.theme === 'lakeside' || map.theme === 'pinecrest' || map.theme === 'research' || map.theme === 'midtown' || map.theme === 'harbour' || map.theme === 'headland'; // no grid: the ground everywhere, roads and trails drawn on it
  g.fillStyle = map.theme === 'saltpan' ? '#a8a498' : map.theme === 'dusttown' || map.theme === 'wellfield' ? '#6a5638' : map.theme === 'drowned' ? '#262b24' : map.theme === 'burnt' ? '#2a2624' : map.theme === 'zero' ? '#2e2d2b' : map.theme === 'redzone' || map.theme === 'midtown' ? '#2a2b2e' : map.theme === 'harbour' ? '#2c2b29' : map.theme === 'headland' ? '#3a3c3a' : map.theme === 'yards' ? '#2a2928' : map.theme === 'pinecrest' || map.theme === 'research' ? '#1c2818' : woods ? '#1d2a1a' : '#5a5d63'; // roads
  g.fillRect(0, 0, map.size, map.size);
  for (const b of woods ? [] : map.blocks) {
    g.fillStyle = (map.theme && THEME_DISTRICTS[map.theme]?.[b.district]) ?? DISTRICT_COLORS[b.district] ?? '#333';
    g.fillRect(b.x, b.y, b.size, b.size);
  }
  for (const i of woods ? [] : fallen) {
    const b = map.blocks[i]!;
    g.fillStyle = 'rgba(150,24,16,.28)';
    g.fillRect(b.x - 4.5, b.y - 4.5, b.size + 9, b.size + 9);
    g.fillStyle = 'rgba(170,28,18,.5)';
    g.fillRect(b.x, b.y, b.size, b.size);
  }
  for (const d of map.decor) if (d.kind === 'clearing') { g.fillStyle = map.theme === 'dusttown' ? '#8a7050' : '#2c3a24'; g.beginPath(); g.arc(d.x + d.w / 2, d.y + d.h / 2, d.w / 2, 0, Math.PI * 2); g.fill(); }
  g.lineCap = g.lineJoin = 'round';
  for (const p of map.paths ?? []) {
    g.strokeStyle = p.kind === 'rail' ? '#4a4038' : p.kind === 'drive' ? '#4a4a4c' : p.kind === 'boulevard' ? '#6a6a68' : p.kind === 'avenue' ? '#5e5c5a' : p.kind === 'street' ? '#5a5c5e' : p.kind === 'lane' ? '#4c4842' : p.kind === 'road' ? '#4a4844' : p.kind === 'dirt' ? '#9a8058' : p.kind === 'wash' ? '#8a7a5c' : p.track ? '#7a6648' : '#5e5038';
    g.lineWidth = p.w;
    g.beginPath();
    p.pts.forEach((q, k) => (k ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
    g.stroke();
  }
  for (const i of woods ? fallen : []) { // a fallen part of the woods: its square of the old grid, washed red
    const b = map.blocks[i]!;
    g.fillStyle = 'rgba(170,28,18,.35)';
    g.fillRect(b.x - 4.5, b.y - 4.5, b.size + 9, b.size + 9);
  }
  for (const d of map.decor) {
    if (d.kind === 'towpath' || d.kind === 'bridge' || d.kind === 'lock') { g.fillStyle = d.kind === 'lock' ? '#4a3a2a' : '#6a6862'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'helipad') { g.fillStyle = '#d8d8d0'; g.beginPath(); g.arc(d.x + d.w / 2, d.y + d.h / 2, d.w / 2, 0, Math.PI * 2); g.fill(); }
    if ((map.theme === 'redzone' || map.theme === 'midtown' || map.theme === 'harbour' || map.theme === 'headland') && (d.kind === 'plaza' || d.kind === 'grass')) { g.fillStyle = d.kind === 'plaza' ? '#4e4c48' : '#2a3a24'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'rails' && map.theme === 'yards') { g.fillStyle = '#3e3630'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'turntable') { g.fillStyle = '#4a3c30'; g.beginPath(); g.arc(d.x + d.w / 2, d.y + d.h / 2, d.w / 2, 0, Math.PI * 2); g.fill(); }
    if (d.kind === 'sand' && map.theme === 'lakeside') { g.fillStyle = '#6e5e42'; g.fillRect(d.x, d.y, d.w, d.h); }
    if ((map.theme === 'pinecrest' || map.theme === 'research') && (d.kind === 'grass' || d.kind === 'green' || d.kind === 'court' || d.kind === 'pool' || d.kind === 'plaza')) { g.fillStyle = d.kind === 'grass' ? '#263a22' : d.kind === 'green' ? '#3a5a30' : d.kind === 'court' ? '#2e5a44' : d.kind === 'pool' ? '#2a6a7a' : '#4e4c48'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'turning') { g.fillStyle = '#4a4a4c'; g.beginPath(); g.arc(d.x + d.w / 2, d.y + d.h / 2, d.w / 2, 0, Math.PI * 2); g.fill(); }
    if (d.kind === 'pitch') { g.fillStyle = '#2e5a2a'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'scraped') { g.fillStyle = '#4a3e30'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'elevated') { g.fillStyle = 'rgba(90,70,56,.55)'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'field' || d.kind === 'plots') { g.fillStyle = d.kind === 'field' ? '#3a3a22' : '#3a2e22'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'pier') { g.fillStyle = '#5a4a35'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'strip' || (d.kind === 'lot' && (map.theme === 'saltpan' || map.theme === 'research'))) { g.fillStyle = '#7a776f'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'pad') { g.fillStyle = '#7a7266'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'boardwalk') { g.fillStyle = '#7a5e3e'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'rails') { g.fillStyle = '#3a3430'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'canopy') { g.fillStyle = '#7a7670'; g.fillRect(d.x, d.y, d.w, d.h); }
    if (d.kind === 'flood') { g.fillStyle = 'rgba(20,52,62,.85)'; g.fillRect(d.x, d.y, d.w, d.h); }
  }
  for (const it of map.interiors) { g.fillStyle = '#3c3830'; g.fillRect(it.x, it.y, it.w, it.h); } // a floor you can cross; its walls go over it
  for (const o of map.buildings) {
    const col = SOLID_COLORS[o.kind];
    if (!col) continue;
    g.fillStyle = col;
    if (o.kind === 'tree' || o.kind === 'deadtree' || o.kind === 'cactus') { g.beginPath(); g.arc(o.x + o.w / 2, o.y + o.h / 2, 1.6, 0, Math.PI * 2); g.fill(); }
    else g.fillRect(o.x, o.y, o.w, o.h);
  }
  return c;
}

interface Marker { pos: Vec2; color: string; size: number; label?: string; shape?: 'dot' | 'square' | 'ring' | 'cash' | 'cross' | 'ladder'; rim?: boolean }

export function markers(s: GameState): Marker[] {
  const out: Marker[] = [];
  const cur = currentTask(s);
  for (const t of s.tasks) {
    if (t.done || !isRevealed(s, t)) continue; // later steps stay hidden until they come up
    const piece = stepDef(t.id).parts?.name;
    t.parts?.forEach((q, i) => { if (!t.got![i]) out.push({ pos: q, color: '#f2b630', size: 4, shape: 'dot', label: piece }); });
    // yellow is the main mission and nothing else; optional steps are blue, and named, so they are not taken for it
    out.push({ pos: t.pos, color: t.required ? '#f2b630' : '#3f9be6', size: t === cur ? 7 : 5, shape: 'ring', label: t === cur ? objectiveFor(t, finalChapter(s), t.kind === 'clear' ? clearLeft(s, t) : null) : !t.required ? `Extra: ${shortName(t)}` : undefined });
  }
  // a clear step: each one that counts is a red dot, and the nearest keeps to the rim so you can always find it
  if (cur?.targets) {
    const pp0 = s.player.pos;
    s.zombies.filter((z) => z.action !== 'dead' && cur.targets!.includes(z.id))
      .sort((a, b) => Math.hypot(a.pos.x - pp0.x, a.pos.y - pp0.y) - Math.hypot(b.pos.x - pp0.x, b.pos.y - pp0.y))
      .forEach((z, i) => out.push({ pos: z.pos, color: '#ff3b2f', size: 4, shape: 'dot', rim: i === 0 }));
  }
  if (s.safehouseKnown) out.push({ pos: s.safehouse, color: requiredDone(s) ? '#3ddc84' : '#d9534f', size: 8, shape: 'ring', label: finalChapter(s) ? 'Evac' : 'Subway' });
  if (s.escort) out.push({ pos: s.escort.pos, color: '#7fe08a', size: 4.5, shape: 'dot', label: s.escort.name });
  if (s.flare) out.push({ pos: s.flare.pos, color: '#ff4030', size: 5, shape: 'dot', label: 'lure' });
  for (const st of s.stores) out.push({ pos: st.pos, color: '#ff4b4b', size: 6, shape: 'cash', label: 'Weapons' });
  for (const v of s.survivors) {
    if (v.status === 'done') continue;
    out.push({ pos: v.pos, color: '#7fe08a', size: 6, shape: 'ring', label: s.mode === 'room' ? 'Survivor' : v.name }); // (in a room a name would read as another player's)
    if (v.request === 'fetch' && v.status === 'asked' && !v.carrying) out.push({ pos: v.fetchPos, color: '#7fe08a', size: 4, shape: 'dot', label: s.mode === 'room' ? 'Their bag' : `${v.name}'s bag` });
  }
  for (const h of s.houses) if (!h.searched) out.push({ pos: h.pos, color: h.mark === 'infected' ? '#e0483a' : h.mark === 'clear' ? '#f2f2ee' : '#8f9ab0', size: h.mark ? 2.6 : 2.2, shape: 'dot', label: h.mark === 'infected' ? 'Infected house' : undefined });
  for (const a of s.abandoned) out.push({ pos: a.pos, color: '#c06a50', size: 3.5, shape: 'dot', label: a.name });
  // antiviral doses: a green cross, and the nearest one keeps to the minimap's rim so you always know which way the next one is
  const pp = s.player.pos;
  const doses = s.pickups.filter((p) => !p.taken && p.kind === 'antiviral')
    .sort((a, b) => Math.hypot(a.pos.x - pp.x, a.pos.y - pp.y) - Math.hypot(b.pos.x - pp.x, b.pos.y - pp.y));
  doses.forEach((p, i) => out.push({ pos: p.pos, color: '#4ad27a', size: 4.5, shape: 'cross', label: 'Antiviral', rim: i === 0 }));
  for (const p of s.pickups) if (!p.taken && p.kind === 'jerrycan') out.push({ pos: p.pos, color: '#e05030', size: 3, shape: 'square' });
  for (const p of s.pickups) if (!p.taken && p.kind === 'sponsor') out.push({ pos: p.pos, color: '#ffd25a', size: 4.5, shape: 'square', label: 'Prize box' }); // a sponsor's
  for (const p of s.pickups) if (!p.taken && p.kind !== 'ammo' && p.kind !== 'bottles' && p.kind !== 'jerrycan' && p.kind !== 'antiviral' && p.kind !== 'sponsor') out.push({ pos: p.pos, color: p.kind === 'vest' || p.kind === 'helmet' ? '#8cc4ff' : '#d0a070', size: 3.5, shape: 'dot' }); // weapons tan (yellow is the mission's)
  for (const v of s.vehicles) if (!v.wrecked && v.id !== s.player.vehicleId && v.pos.x >= 0) out.push({ pos: v.pos, color: '#e8e8e8', size: 3, shape: 'square' });
  for (const d of s.drops) if (!d.taken) out.push({ pos: d.pos, color: '#ffb347', size: 4.5, shape: 'square', label: 'Arsenal' }); // rooms: what a turned player left
  for (const it of s.map.interiors) out.push({ pos: { x: it.door.x + it.out.x * 0.8, y: it.door.y + it.out.y * 0.8 }, color: '#e8e2d6', size: 3, shape: 'square', label: 'Way in' }); // a building you can search
  for (const l of s.map.ladders) out.push({ pos: l.foot, color: '#9aa4b0', size: 3.4, shape: 'ladder', label: 'Ladder' }); // a way up (steel, not the mission's yellow)
  return out;
}

export function drawMarker(g: CanvasRenderingContext2D, m: Marker, x: number, y: number, scale: number, labels: boolean): void {
  const r = m.size * scale;
  g.fillStyle = m.color;
  g.strokeStyle = m.color;
  g.lineWidth = Math.max(1.5, 2 * scale);
  switch (m.shape) {
    case 'ring': g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(x, y, r * 0.35, 0, Math.PI * 2); g.fill(); break;
    case 'square': g.fillRect(x - r, y - r, r * 2, r * 2); break;
    case 'cross': {
      const t = r * 0.42;
      g.fillStyle = '#06140b'; g.fillRect(x - r - 1, y - t - 1, r * 2 + 2, t * 2 + 2); g.fillRect(x - t - 1, y - r - 1, t * 2 + 2, r * 2 + 2);
      g.fillStyle = m.color; g.fillRect(x - r, y - t, r * 2, t * 2); g.fillRect(x - t, y - r, t * 2, r * 2);
      break;
    }
    case 'ladder': {
      g.lineWidth = Math.max(1, 1.2 * scale);
      g.beginPath();
      g.moveTo(x - r * 0.5, y - r); g.lineTo(x - r * 0.5, y + r); g.moveTo(x + r * 0.5, y - r); g.lineTo(x + r * 0.5, y + r);
      for (const k of [-0.5, 0, 0.5]) { g.moveTo(x - r * 0.5, y + k * r); g.lineTo(x + r * 0.5, y + k * r); }
      g.stroke();
      break;
    }
    case 'cash': g.fillRect(x - r, y - r, r * 2, r * 2); g.fillStyle = '#000'; g.font = `bold ${Math.round(r * 1.6)}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', x, y + 0.5); break;
    default: g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  if (labels && m.label) {
    g.font = `${Math.round(11 * Math.max(1, scale))}px system-ui`;
    g.textAlign = 'center';
    g.textBaseline = 'bottom';
    g.fillStyle = '#fff';
    g.shadowColor = '#000';
    g.shadowBlur = 3;
    g.fillText(m.label, x, y - r - 3);
    g.shadowBlur = 0;
  }
}

export function drawPlayer(g: CanvasRenderingContext2D, x: number, y: number, heading: number, size: number): void {
  g.save();
  g.translate(x, y);
  g.rotate(heading + ROT + Math.PI / 2);
  g.fillStyle = '#fff';
  g.strokeStyle = '#000';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(0, -size);
  g.lineTo(size * 0.7, size * 0.8);
  g.lineTo(0, size * 0.4);
  g.lineTo(-size * 0.7, size * 0.8);
  g.closePath();
  g.fill();
  g.stroke();
  g.restore();
}

export class CityMap {
  private base: HTMLCanvasElement | null = null;
  private seed = -1;
  private fallen = -1;
  private mini: HTMLCanvasElement;
  readonly full: HTMLCanvasElement;
  readonly overlay: HTMLElement;
  open = false;
  /** Where the player is (the full map opens on them). */
  player: Vec2 | null = null;
  /** The full-screen map: pan, pinch and draw. Loaded the first time it is opened. */
  private view: { opened(): void; closed(): void; draw(s: GameState, base: HTMLCanvasElement): void } | null = null;

  /** `live`: whether a night is on screen (the site and the title cover the game: no map over them). */
  constructor(onToggle: (open: boolean) => void, live: () => boolean = () => true) {
    this.mini = document.getElementById('minimap') as HTMLCanvasElement;
    this.full = document.getElementById('fullmap') as HTMLCanvasElement;
    this.overlay = document.getElementById('map-screen')!;
    const toggle = () => {
      this.open = !this.open;
      this.overlay.style.display = this.open ? 'flex' : 'none';
      if (this.open) {
        if (this.view) this.view.opened();
        else void import('./fullmap').then(({ FullMap }) => { this.view ??= new FullMap(this); if (this.open) this.view.opened(); });
      } else this.view?.closed();
      onToggle(this.open);
    };
    this.mini.addEventListener('pointerdown', (e) => { e.stopPropagation(); toggle(); });
    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return; // typing, not asking for the map
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyM' && (this.open || live())) toggle();
      else if (e.code === 'Escape' && this.open) toggle();
    });
    this.toggle = toggle;
  }

  toggle: () => void;

  private ensureBase(s: GameState): HTMLCanvasElement {
    if (!this.base || this.seed !== s.seed || this.fallen !== s.fallenN) {
      this.base = drawBase(s.map, fallenBlocks(s));
      this.seed = s.seed;
      this.fallen = s.fallenN;
    }
    return this.base;
  }

  /** Where the ghost you are racing is (null: no race). */
  ghost: { x: number; y: number } | null = null;
  /** The corner minimap, centred on the player, ~60 m around. */
  drawMini(s: GameState): void {
    this.player = s.player.pos; // the full map opens on the player
    const base = this.ensureBase(s);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = this.mini.clientWidth || 120;
    if (this.mini.width !== Math.round(size * dpr)) { this.mini.width = this.mini.height = Math.round(size * dpr); }
    const g = this.mini.getContext('2d')!;
    const R = (size * dpr) / 2;
    const worldR = 55;
    const k = R / worldR; // px per world unit
    const p = s.player.pos;
    g.save();
    g.clearRect(0, 0, R * 2, R * 2);
    g.beginPath();
    g.arc(R, R, R - 1, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#0b0c0f';
    g.fillRect(0, 0, R * 2, R * 2);
    g.translate(R, R);
    g.rotate(ROT);
    g.drawImage(base, -p.x * k, -p.y * k, base.width * (k / PX), base.height * (k / PX));
    g.restore();
    // markers (positions rotated into minimap space, clamped to the rim when out of range)
    const cos = Math.cos(ROT), sin = Math.sin(ROT);
    g.save();
    for (const m of markers(s)) {
      const dx = m.pos.x - p.x, dy = m.pos.y - p.y;
      let x = (dx * cos - dy * sin) * k, y = (dx * sin + dy * cos) * k;
      const d = Math.hypot(x, y);
      const edge = R - 8 * dpr;
      if (d > edge) {
        if (m.shape !== 'ring' && !m.rim) continue; // only objectives (and the nearest vaccine) stick to the rim
        x *= edge / d; y *= edge / d;
      }
      drawMarker(g, m, R + x, R + y, dpr * 0.8, false);
    }
    if (this.ghost) { // the ghost you are racing: a pale dot, on the rim when it is out of sight
      let x = ((this.ghost.x - p.x) * cos - (this.ghost.y - p.y) * sin) * k, y = ((this.ghost.x - p.x) * sin + (this.ghost.y - p.y) * cos) * k;
      const d = Math.hypot(x, y), edge = R - 8 * dpr;
      if (d > edge) { x *= edge / d; y *= edge / d; }
      g.fillStyle = 'rgba(200,225,255,0.95)';
      g.strokeStyle = 'rgba(40,60,90,0.9)';
      g.lineWidth = 1.5 * dpr;
      g.beginPath(); g.arc(R + x, R + y, 4 * dpr, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    drawPlayer(g, R, R, s.player.heading, 7 * dpr);
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 2 * dpr;
    g.beginPath();
    g.arc(R, R, R - 1, 0, Math.PI * 2);
    g.stroke();
  }

  /** The full city map, while it is open. */
  drawFull(s: GameState): void {
    if (this.open && this.view) this.view.draw(s, this.ensureBase(s));
  }
}
