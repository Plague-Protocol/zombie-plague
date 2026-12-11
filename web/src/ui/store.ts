import { gunStats, isGun, meleeStats, priceOf, throwCount, type GameState } from '../../../core/state';
import type { Command } from '../../../core/replay';
import {
  ANTIVIRAL_SECONDS, BOOTS, FIRE_SECONDS, GEAR, GLOVES, GRENADE_RADIUS, GUNS, JERRYCAN_FUEL, MEDKIT_HEAL, MELEE, PLAYER_HEALTH,
  UPGRADE_EFFECT, UPGRADE_MAX, upgradesFor, WEAPON_NAMES,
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
  baton: 'Quick and quiet. Keeps them off you.',
  bat: 'A wide swing that hits three at once.',
  machete: 'Quiet, and hits hard.',
  axe: 'Heavy and quiet. Shoves them back.',
  sledge: 'Slow, but knocks three of them flat.',
  chainsaw: 'Cuts through anything. Everyone nearby hears it.',
};
const GUN_ORDER: GunKind[] = ['pistol', 'smg', 'shotgun', 'crossbow', 'rifle', 'hunting'];
const MELEE_ORDER: MeleeKind[] = ['baton', 'bat', 'machete', 'axe', 'sledge', 'chainsaw'];
const UPGRADE_NAMES: Record<UpgradeKind, [string, string]> = {
  damage: ['Damage', `+${UPGRADE_EFFECT.damage * 100}% damage per level`],
  mag: ['Bigger magazine', `+${UPGRADE_EFFECT.mag * 100}% rounds per level`],
  reload: ['Fast reload', `${UPGRADE_EFFECT.reload * 100}% quicker reload per level`],
  quiet: ['Suppressor', `Shots are heard ${UPGRADE_EFFECT.quiet * 100}% less far`],
  scope: ['Scope', `+${UPGRADE_EFFECT.scope * 100}% range, steadier aim`],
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
const pips = (level: number, top: number) => `<span class="pips">${Array.from({ length: top }, (_, i) => `<em class="${i < level ? 'on' : ''}"></em>`).join('')}</span>`;

/** The store's page: everything on sale, what you own, what is in your hand. Pauses the game. */
export class StorePage {
  private el = $('store');
  private tab: Tab = 'weapons';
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

  private img(id: string, alt: string): HTMLImageElement {
    const img = new Image();
    img.src = art(id);
    img.alt = alt;
    img.loading = 'lazy';
    return img;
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
    b.textContent = `${price} scrap`;
    b.disabled = s.funds < price;
    b.addEventListener('click', () => this.buy(item, what));
    return b;
  }

  /** A row: a picture (optional), a name, a line about it, and a button. */
  private row(list: HTMLElement, pic: string | null, title: string, about: string, btn: HTMLElement): void {
    const row = document.createElement('div');
    row.className = 'row';
    if (pic) row.appendChild(this.img(pic, title));
    const t = document.createElement('span');
    t.innerHTML = `<b>${title}</b><small>${about}</small>`;
    row.append(t, btn);
    list.appendChild(row);
  }

  private render(): void {
    const s = this.s;
    if (!s) return;
    const a = s.arsenal;
    $('store-cash').textContent = `Scrap ${s.funds}`;
    $('store-hand').textContent = `In hand: ${a.weapon ? WEAPON_NAMES[a.weapon] : 'nothing'}`;
    for (const b of $('store-tabs').querySelectorAll('button')) b.classList.toggle('on', b.dataset.tab === this.tab);
    const list = $('store-list');
    list.innerHTML = '';
    const heading = (text: string) => { const h = document.createElement('h2'); h.textContent = text; list.appendChild(h); };
    const note = (text: string) => { const p = document.createElement('p'); p.className = 'note'; p.textContent = text; list.appendChild(p); };

    if (this.tab === 'weapons') {
      const card = (w: WeaponKind) => {
        const owned = a.owned.includes(w);
        const el = document.createElement('div');
        el.className = `card${a.weapon === w ? ' held' : ''}`;
        let stats: string, tags: string;
        if (isGun(w)) {
          const g = gunStats(a, w), dps = (g.damage * g.pellets) / g.interval;
          stats = bar('Damage', (g.damage * g.pellets) / 140, String(Math.round(g.damage * g.pellets)))
            + bar('Per second', dps / 420, String(Math.round(dps)))
            + bar('Range', g.range / 40, `${Math.round(g.range)} m`)
            + bar('Magazine', g.mag / 45, String(g.mag));
          tags = noiseTag(g.noise) + (owned ? `<span>${a.mag[w] ?? 0} + ${a.ammo[w] ?? 0} rounds</span>` : '');
        } else {
          const m = meleeStats(a, w), dps = (m.damage * m.cleave) / m.interval;
          stats = bar('Damage', m.damage / 115, String(Math.round(m.damage)))
            + bar('Per second', dps / 420, String(Math.round(m.damage / m.interval)))
            + bar('Reach', m.range / 2.8, `${m.range} m`)
            + bar('Hits at once', m.cleave / 3, String(m.cleave));
          tags = noiseTag(m.noise) + (MELEE[w].knock > 1 ? '<span>Knocks them down</span>' : '') + '<span>No ammo</span>';
        }
        el.innerHTML = `<div class="art"></div><div class="info"><b>${WEAPON_NAMES[w]}</b><small>${BLURB[w]}</small><div class="tags">${tags}</div>${stats}</div><div class="act"></div>`;
        el.querySelector('.art')!.appendChild(this.img(w, WEAPON_NAMES[w]));
        const act = el.querySelector('.act')!;
        if (owned) {
          const eq = document.createElement('button');
          eq.className = 'equip';
          eq.textContent = a.weapon === w ? 'In hand' : 'Equip';
          eq.disabled = a.weapon === w;
          eq.addEventListener('click', () => { if (this.act({ t: 'equip', weapon: w })) this.toast(`${WEAPON_NAMES[w]} in hand`); this.render(); });
          act.appendChild(eq);
        } else {
          act.appendChild(this.priceButton({ kind: 'weapon', weapon: w }, WEAPON_NAMES[w]));
        }
        list.appendChild(el);
      };
      heading('Guns: loud, and they need ammo');
      GUN_ORDER.forEach(card);
      heading('Melee: quiet (mostly), never run dry');
      MELEE_ORDER.forEach(card);
    } else if (this.tab === 'gear') {
      heading('Protection');
      for (const g of GEAR_ORDER) {
        const spec = GEAR[g];
        const left = a.gear[g] / spec.durability;
        const el = document.createElement('div');
        el.className = `card${left > 0 ? ' held' : ''}`;
        const state = left <= 0 ? 'Not wearing one.' : left >= 0.999 ? 'Wearing it: as new.' : `Wearing it: ${Math.ceil(left * 100)}% left. Buy to replace it.`;
        el.innerHTML = `<div class="art"></div><div class="info"><b>${spec.name}</b><small>${GEAR_BLURB[g]} ${state}</small>`
          + `${bar('Protection', spec.absorb / 0.5, `${spec.absorb * 100}%`)}${bar('Condition', left, `${Math.ceil(left * 100)}%`)}</div><div class="act"></div>`;
        el.querySelector('.art')!.appendChild(this.img(g, spec.name));
        el.querySelector('.act')!.appendChild(this.priceButton({ kind: 'gear', gear: g }, spec.name, 'As new'));
        list.appendChild(el);
      }
      heading('Kept all night');
      this.row(list, 'boots', BOOTS.name, `You move ${BOOTS.speed * 100}% faster on foot.${a.boots ? ' Wearing them.' : ''}`, this.priceButton({ kind: 'boots' }, BOOTS.name));
      this.row(list, 'gloves', GLOVES.name, `Swings ${GLOVES.swing * 100}% quicker, reloads ${GLOVES.reload * 100}% quicker.${a.gloves ? ' Wearing them.' : ''}`, this.priceButton({ kind: 'gloves' }, GLOVES.name));
      note('Vest and helmet wear down as they take bites. A worn one is replaced for the price of the wear.');
    } else if (this.tab === 'upgrades') {
      const owned = [...GUN_ORDER, ...MELEE_ORDER].filter((w) => a.owned.includes(w));
      for (const w of owned) {
        heading(WEAPON_NAMES[w]);
        for (const k of upgradesFor(w)) {
          const level = a.upgrades[w]?.[k] ?? 0;
          const row = document.createElement('div');
          row.className = 'row';
          row.innerHTML = `<span><b>${UPGRADE_NAMES[k][0]}</b><small>${UPGRADE_NAMES[k][1]}</small></span>${pips(level, UPGRADE_MAX[k])}`;
          row.appendChild(this.priceButton({ kind: 'upgrade', weapon: w, upgrade: k }, `${WEAPON_NAMES[w]}: ${UPGRADE_NAMES[k][0]}`, UPGRADE_MAX[k] === 1 ? 'Fitted' : 'Maxed'));
          list.appendChild(row);
        }
      }
      note('Upgrades are for weapons you have. Buy or find one in the Weapons tab first.');
    } else if (this.tab === 'ammo') {
      const guns = GUN_ORDER.filter((w) => a.owned.includes(w));
      for (const w of guns) {
        const what = w === 'crossbow' ? 'bolts' : w === 'shotgun' ? 'shells' : 'rounds';
        this.row(list, w, `${WEAPON_NAMES[w]} ${w === 'crossbow' ? 'bolts' : 'ammo'}`, `${GUNS[w].ammoPack} ${what}. You have ${a.mag[w] ?? 0} loaded, ${a.ammo[w] ?? 0} spare.`,
          this.priceButton({ kind: 'ammo', weapon: w }, `${WEAPON_NAMES[w]} ammo`));
      }
      note('Melee weapons never run dry.');
    } else {
      heading('To throw (tap THROW; tap the small arrow on it to change)');
      this.row(list, 'grenades', 'Grenade', `Blows apart everything within ${GRENADE_RADIUS} m. Very loud. You have ${throwCount(a, 'grenade')}.`, this.priceButton({ kind: 'grenade' }, 'Grenade'));
      this.row(list, 'molotovs', 'Molotovs (2)', `A patch of fire for ${FIRE_SECONDS} s. They walk into it. You have ${throwCount(a, 'molotov')}.`, this.priceButton({ kind: 'molotov' }, 'Molotovs'));
      this.row(list, 'bottles', 'Bottles (3)', `Smash one to draw them away. You have ${a.bottles}.`, this.priceButton({ kind: 'bottles' }, 'Bottles'));
      heading('Health and fuel');
      this.row(list, null, 'Medkit', `Heals ${MEDKIT_HEAL}. Your health: ${Math.round(s.player.health)}/${PLAYER_HEALTH}.`, this.priceButton({ kind: 'medkit' }, 'Medkit'));
      this.row(list, null, 'Antiviral dose', `Holds the infection back ${ANTIVIRAL_SECONDS} seconds.`, this.priceButton({ kind: 'antiviral' }, 'Antiviral dose'));
      this.row(list, null, 'Jerrycan', `Fills a car tank by ${Math.round(JERRYCAN_FUEL * 100)}%. You have ${a.cans}.`, this.priceButton({ kind: 'jerrycan' }, 'Jerrycan'));
    }
  }
}
