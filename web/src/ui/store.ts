import { gunStats, isGun, meleeStats, priceOf, throwCount, type GameState } from '../../../core/state';
import type { Command } from '../../../core/replay';
import {
  ANTIVIRAL_SECONDS, BOOTS, FIRE_SECONDS, GEAR, GLOVES, GRENADE_RADIUS, GUNS, JERRYCAN_FUEL, MEDKIT_HEAL, MELEE, PLAYER_HEALTH,
  UPGRADE_EFFECT, UPGRADE_MAX, upgradesFor, WEAPON_NAMES,
  MELEE_DAMAGE_UP, MELEE_FALLOFF,
} from '../../../core/config';
import type { GearKind, GunKind, MeleeKind, Store, StoreItem, UpgradeKind, WeaponKind } from '../../../core/types';

const $ = (id: string) => document.getElementById(id)!;
/** The armoury's pictures (the game's own meshes for weapons, drawn art for the rest). */
const art = (id: string) => `${import.meta.env.BASE_URL}armoury/${['vest', 'helmet', 'boots', 'gloves', 'bottles', 'grenades', 'molotovs', 'ammo'].includes(id) ? `${id}.svg` : `${id}.webp`}`;

type Tab = 'weapons' | 'gear' | 'upgrades' | 'ammo' | 'supplies';
const TABS: Array<[Tab, string]> = [['weapons', 'Weapons'], ['upgrades', 'Upgrades'], ['ammo', 'Ammo'], ['gear', 'Gear'], ['supplies', 'Supplies']];
const GEAR_ORDER: GearKind[] = ['vest', 'helmet'];
const GEAR_BLURB: Record<GearKind, string> = {
  vest: 'Takes half of every bite until it is torn through.',
  helmet: 'Takes a quarter of every bite until it is torn through.',
};

const BLURB: Record<WeaponKind, string> = {
  pistol: 'Reliable. Loud enough to draw a crowd.',
  shotgun: 'Six pellets. Clears a doorway up close.',
  rifle: 'Fully automatic, long reach. Very loud.',
  smg: 'Sprays fast. Quieter than the rifle, shorter reach.',
  hunting: 'One shot, one kill, from very far. Slow.',
  crossbow: 'Silent. One bolt drops most of them. Reload after every shot.',
  revolver: 'Six heavy rounds. One drops most of them.',
  flamer: 'Fire through the whole crowd. They burn as they come.',
  katana: 'The best blade: quick, quiet, long reach.',
  baton: 'Quick and quiet. Keeps them off you.',
  bat: 'A wide swing that hits three at once.',
  machete: 'Quiet and quick: out-cuts the axe.',
  axe: 'Heavy and quiet. Shoves them back.',
  sledge: 'Slow, but knocks three of them flat.',
  chainsaw: 'Cuts through anything. Everyone nearby hears it.',
};
const GUN_ORDER: GunKind[] = ['pistol', 'revolver', 'smg', 'shotgun', 'crossbow', 'rifle', 'hunting', 'flamer'];
const MELEE_ORDER: MeleeKind[] = ['baton', 'bat', 'machete', 'axe', 'katana', 'sledge', 'chainsaw'];
const UPGRADE_NAMES: Record<UpgradeKind, [string, string]> = {
  damage: ['Damage', `+${UPGRADE_EFFECT.damage * 100}% damage per level (blades +${MELEE_DAMAGE_UP * 100}%); a level 3 gun hits as hard far off, and they stay down`],
  mag: ['Bigger magazine', `+${UPGRADE_EFFECT.mag * 100}% rounds per level`],
  reload: ['Fast reload', `${UPGRADE_EFFECT.reload * 100}% quicker reload per level`],
  quiet: ['Suppressor', `Shots are heard ${UPGRADE_EFFECT.quiet * 100}% less far`],
  scope: ['Scope', `+${UPGRADE_EFFECT.scope * 100}% range, steadier aim`],
  grip: ['Grip', `Swings ${UPGRADE_EFFECT.grip * 100}% quicker per level`],
};

/** How far a weapon is heard, in words. */
function noiseTag(noise: number): string {
  if (noise <= 5) return '<span class="q">Silent</span>';
  if (noise <= 20) return '<span class="q">Quiet</span>';
  if (noise <= 32) return '<span>Loud</span>';
  return '<span class="l">Very loud</span>';
}

function bar(label: string, frac: number, value: string): string {
  return `<div class="wstat"><span>${label}</span><i><b style="width:${Math.round(Math.max(0.04, Math.min(1, frac)) * 100)}%"></b></i><em>${value}</em></div>`;
}
/** How rare a thing is (the loadout points it costs in the armoury): the colour of its slot. */
const RARITY = ['', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'];
const RARE: Record<string, number> = {
  pistol: 1, baton: 1, bat: 1, machete: 2, axe: 2, crossbow: 3, sledge: 3, revolver: 3, smg: 4, shotgun: 4, katana: 4, hunting: 5, chainsaw: 5, rifle: 5, flamer: 5,
  vest: 3, helmet: 2, boots: 2, gloves: 1, grenades: 4, molotovs: 3, bottles: 1, medkit: 2, antiviral: 3, jerrycan: 1,
};
interface Entry { id: string; pic: string | null; glyph?: string; name: string; r: number; cls: string; badge: string; text?: string; tags?: string; stats?: string; actions: () => HTMLElement[] }
const pips = (level: number, top: number) => `<span class="pips">${Array.from({ length: top }, (_, i) => `<em class="${i < level ? 'on' : ''}"></em>`).join('')}</span>`;

/** The store's page: everything on sale, what you own, what is in your hand. Pauses the game. */
export class StorePage {
  private el = $('store');
  private tab: Tab = 'weapons';
  private sel: Partial<Record<Tab, string>> = {};
  private s: GameState | null = null;
  private onClose: () => void = () => {};

  /** `act` does a purchase or a swap of weapon through the game's one door for changes made outside a step
   * (so it is written into the night's replay). */
  constructor(private toast: (text: string) => void, private act: (c: Command) => boolean) {
    $('store-close').addEventListener('click', () => this.close());
    window.addEventListener('keydown', (e) => {
      if (this.open && (e.code === 'Escape' || e.code === 'KeyE')) this.close();
    });
    const tabs = $('store-tabs');
    for (const [id, name] of TABS) {
      const b = document.createElement('button');
      b.textContent = name;
      b.dataset.tab = id;
      b.addEventListener('click', () => { this.tab = id; this.render(); });
      tabs.appendChild(b);
    }
  }

  get open(): boolean {
    return this.el.style.display === 'flex';
  }

  show(s: GameState, store: Store, onClose: () => void): void {
    this.s = s;
    this.onClose = onClose;
    $('store-name').textContent = store.name.toUpperCase();
    this.tab = 'weapons';
    this.sel = {};
    this.render();
    this.el.style.display = 'flex';
  }

  /** Draw the page again from the state it was given (a purchase in a room comes back from the server a moment later). */
  refresh(): void {
    if (this.open) this.render();
  }

  close(): void {
    if (!this.open) return;
    this.el.style.display = 'none';
    this.onClose();
  }

  hide(): void {
    this.el.style.display = 'none';
  }

  private buy(item: StoreItem, what: string): void {
    if (!this.s) return;
    if (this.act({ t: 'buy', item })) this.toast(`Bought: ${what}`);
    this.render();
  }

  /** A buy button: the price, or why you cannot. */
  private priceButton(item: StoreItem, what: string, soldOut = 'Owned'): HTMLButtonElement {
    const s = this.s!;
    const price = priceOf(s, item);
    const b = document.createElement('button');
    b.className = 'buy';
    if (price === null) { b.textContent = soldOut; b.disabled = true; return b; }
    b.textContent = `◆ ${price}`;
    b.disabled = s.funds < price;
    b.addEventListener('click', () => this.buy(item, what));
    return b;
  }

  /** One slot in the grid: what it is, and what the panel beside it shows when it is picked. */
  private render(): void {
    const s = this.s;
    if (!s) return;
    const a = s.arsenal;
    $('store-cash').innerHTML = `<small>Diamonds</small>◆ ${s.funds}`;
    $('store-hand').textContent = `In hand: ${a.weapon ? WEAPON_NAMES[a.weapon] : 'nothing'}`;
    for (const b of $('store-tabs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.tab === this.tab);
    const entries = this.entries(s);
    const grid = $('store-grid'), detail = $('store-detail');
    grid.innerHTML = '';
    detail.innerHTML = '';
    if (!entries.length) {
      grid.innerHTML = `<p class="note">${this.tab === 'upgrades' ? 'Upgrades are for weapons you have. Get one in Weapons first.' : 'Nothing here yet: buy a gun in Weapons first.'}</p>`;
      return;
    }
    let pick = entries.find((e) => e.id === this.sel[this.tab]) ?? entries[0]!;
    this.sel[this.tab] = pick.id;
    for (const e of entries) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `slot r${e.r}${e === pick ? ' on' : ''}${e.cls ? ` ${e.cls}` : ''}`;
      b.innerHTML = `<span class="pic">${e.pic ? `<img src="${art(e.pic)}" alt="" loading="lazy" />` : `<i class="glyph">${e.glyph ?? ''}</i>`}</span><b>${e.name}</b><em>${e.badge}</em>`;
      b.addEventListener('click', () => { this.sel[this.tab] = e.id; this.render(); });
      grid.appendChild(b);
    }
    pick = entries.find((e) => e.id === this.sel[this.tab])!;
    const d = document.createElement('div');
    d.className = `dpanel r${pick.r} t-${this.tab}`;
    d.innerHTML = `<div class="dcase">${pick.pic ? `<img src="${art(pick.pic)}" alt="" />` : `<i class="glyph">${pick.glyph ?? ''}</i>`}<span class="rar">${RARITY[pick.r]}</span></div>
      <div class="dinfo"><h3>${pick.name}</h3>${pick.text ? `<p>${pick.text}</p>` : ''}${pick.tags ? `<div class="tags">${pick.tags}</div>` : ''}${pick.stats ?? ''}</div><div class="dact"></div>`;
    const act = d.querySelector('.dact')!;
    for (const el of pick.actions()) act.appendChild(el);
    detail.appendChild(d);
  }

  private entries(s: GameState): Entry[] {
    const a = s.arsenal;
    const priceBadge = (item: StoreItem, done = 'Owned') => { const p = priceOf(s, item); return p === null ? done : `${p}`; };
    if (this.tab === 'weapons') {
      return [...GUN_ORDER, ...MELEE_ORDER].map((w) => {
        const owned = a.owned.includes(w);
        let stats: string, tags: string;
        if (isGun(w)) {
          const g = gunStats(a, w), dps = (g.damage * g.pellets * g.mag) / (g.mag * g.interval + g.reload); // reloads counted in
          stats = bar('Damage', (g.damage * g.pellets) / 140, String(Math.round(g.damage * g.pellets)))
            + bar('Per sec', dps / 420, String(Math.round(dps)))
            + bar('Range', g.range / 40, `${Math.round(g.range)} m`)
            + bar('Magazine', g.mag / 45, String(g.mag));
          tags = noiseTag(g.noise) + (owned ? `<span>${a.mag[w] ?? 0} + ${a.ammo[w] ?? 0} rounds</span>` : '');
        } else {
          const m = meleeStats(a, w), dps = (m.damage * MELEE_FALLOFF.slice(0, m.cleave).reduce((x, y) => x + y, 0)) / m.interval; // into a crowd
          stats = bar('Damage', m.damage / 115, String(Math.round(m.damage)))
            + bar('Per sec', dps / 420, String(Math.round(dps)))
            + bar('Reach', m.range / 2.8, `${m.range} m`)
            + bar('Hits at once', m.cleave / 3, String(m.cleave));
          tags = noiseTag(m.noise) + (MELEE[w].knock > 1 ? '<span>Knocks them down</span>' : '') + '<span>No ammo</span>';
        }
        const held = a.weapon === w;
        return {
          id: w, pic: w, name: WEAPON_NAMES[w], r: RARE[w] ?? 1, cls: held ? 'held' : owned ? 'own' : '',
          badge: held ? 'In hand' : owned ? 'Owned' : priceBadge({ kind: 'weapon', weapon: w }), text: BLURB[w], tags, stats,
          actions: () => {
            if (!owned) return [this.priceButton({ kind: 'weapon', weapon: w }, WEAPON_NAMES[w])];
            const eq = document.createElement('button');
            eq.className = 'equip';
            eq.textContent = held ? 'In hand' : 'Equip';
            eq.disabled = held;
            eq.addEventListener('click', () => { if (this.act({ t: 'equip', weapon: w })) this.toast(`${WEAPON_NAMES[w]} in hand`); this.render(); });
            return [eq];
          },
        };
      });
    }
    if (this.tab === 'upgrades') {
      return [...GUN_ORDER, ...MELEE_ORDER].filter((w) => a.owned.includes(w)).map((w) => {
        const ks = upgradesFor(w), lv = ks.reduce((n, k) => n + (a.upgrades[w]?.[k] ?? 0), 0), top = ks.reduce((n, k) => n + UPGRADE_MAX[k], 0);
        return {
          id: w, pic: w, name: WEAPON_NAMES[w], r: RARE[w] ?? 1, cls: lv >= top ? 'own' : '', badge: `${lv}/${top}`,
          actions: () => ks.map((k) => {
            const level = a.upgrades[w]?.[k] ?? 0;
            const row = document.createElement('div');
            row.className = 'uprow';
            row.innerHTML = `<span><b>${UPGRADE_NAMES[k][0]}</b><small>${UPGRADE_NAMES[k][1]}</small></span>${pips(level, UPGRADE_MAX[k])}`;
            row.appendChild(this.priceButton({ kind: 'upgrade', weapon: w, upgrade: k }, `${WEAPON_NAMES[w]}: ${UPGRADE_NAMES[k][0]}`, UPGRADE_MAX[k] === 1 ? 'Fitted' : 'Maxed'));
            return row;
          }),
        };
      });
    }
    if (this.tab === 'ammo') {
      return GUN_ORDER.filter((w) => a.owned.includes(w)).map((w) => {
        const what = w === 'crossbow' ? 'bolts' : w === 'shotgun' ? 'shells' : 'rounds', item: StoreItem = { kind: 'ammo', weapon: w };
        return {
          id: w, pic: w, name: `${WEAPON_NAMES[w]} ${w === 'crossbow' ? 'bolts' : 'ammo'}`, r: 1, cls: '', badge: priceBadge(item),
          text: `A pack of ${GUNS[w].ammoPack} ${what}.`, tags: `<span>${a.mag[w] ?? 0} loaded</span><span>${a.ammo[w] ?? 0} spare</span>`,
          actions: () => [this.priceButton(item, `${WEAPON_NAMES[w]} ammo`)],
        };
      });
    }
    if (this.tab === 'gear') {
      const out: Entry[] = GEAR_ORDER.map((g) => {
        const spec = GEAR[g], left = a.gear[g] / spec.durability, item: StoreItem = { kind: 'gear', gear: g };
        return {
          id: g, pic: g, name: spec.name, r: RARE[g] ?? 2, cls: left > 0 ? 'own' : '', badge: left > 0.999 ? 'Worn' : priceBadge(item, 'As new'),
          text: `${GEAR_BLURB[g]} ${left <= 0 ? 'Not wearing one.' : left >= 0.999 ? 'Wearing it: as new.' : `Wearing it: ${Math.ceil(left * 100)}% left. Buy to replace it.`}`,
          stats: bar('Protection', spec.absorb / 0.5, `${spec.absorb * 100}%`) + bar('Condition', left, `${Math.ceil(left * 100)}%`),
          actions: () => [this.priceButton(item, spec.name, 'As new')],
        };
      });
      out.push(
        { id: 'boots', pic: 'boots', name: BOOTS.name, r: RARE.boots!, cls: a.boots ? 'own' : '', badge: priceBadge({ kind: 'boots' }), text: `You move ${BOOTS.speed * 100}% faster on foot. Kept until you get out.`, actions: () => [this.priceButton({ kind: 'boots' }, BOOTS.name)] },
        { id: 'gloves', pic: 'gloves', name: GLOVES.name, r: RARE.gloves!, cls: a.gloves ? 'own' : '', badge: priceBadge({ kind: 'gloves' }), text: `Swings ${GLOVES.swing * 100}% quicker, reloads ${GLOVES.reload * 100}% quicker. Kept until you get out.`, actions: () => [this.priceButton({ kind: 'gloves' }, GLOVES.name)] },
      );
      return out;
    }
    const sup = (id: string, pic: string | null, glyph: string | undefined, name: string, text: string, item: StoreItem, have?: string): Entry =>
      ({ id, pic, glyph, name, r: RARE[id] ?? 1, cls: '', badge: priceBadge(item, 'Full'), text, tags: have ? `<span>${have}</span>` : '', actions: () => [this.priceButton(item, name, 'Full')] });
    return [
      sup('grenades', 'grenades', undefined, 'Grenade', `Blows apart everything within ${GRENADE_RADIUS} m. Very loud. Pick what you throw with the small arrow on THROW.`, { kind: 'grenade' }, `You have ${throwCount(a, 'grenade')}`),
      sup('molotovs', 'molotovs', undefined, 'Molotovs (2)', `A patch of fire for ${FIRE_SECONDS} s. They walk into it.`, { kind: 'molotov' }, `You have ${throwCount(a, 'molotov')}`),
      sup('bottles', 'bottles', undefined, 'Bottles (3)', 'Smash one to draw them away.', { kind: 'bottles' }, `You have ${a.bottles}`),
      sup('medkit', null, '&#10010;', 'Medkit', `Heals ${MEDKIT_HEAL}.`, { kind: 'medkit' }, `Health ${Math.round(s.player.health)}/${PLAYER_HEALTH}`),
      sup('antiviral', null, '&#9763;', 'Antiviral dose', `Holds the infection back ${ANTIVIRAL_SECONDS} seconds.`, { kind: 'antiviral' }),
      sup('jerrycan', null, '&#9981;', 'Jerrycan', `Fills a car tank by ${Math.round(JERRYCAN_FUEL * 100)}%.`, { kind: 'jerrycan' }, `You have ${a.cans}`),
    ];
  }
}
