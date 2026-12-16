// The Armoury page: the bank, the two loadouts (ranked, inside the budget everyone shares; campaign, without a limit),
// the shop (kit to buy or borrow for a night), weapon upgrades, and loans. Loaded only when the page opens; the
// catalogue and rules are core/armoury.ts, the same file the server checks against.
import {
  ALL_WEAPONS, DAILY_RATION, DIAMONDS_PER_ZP, KIT, kitDef, LATE_DAYS, LEND_RATES, lendFee, lenderCut, loanFee, LOAN_DAYS, loadoutPoints, MAX_LOANS, RANKED_POINTS, ROUND_PAY,
  STANDARD, UPGRADE_NAMES, UPGRADE_POINTS, upgradable, upgradePrice, weaponsOf, type KitId, type LendRate, type LoanDays, type Loadout, type UpId,
  MAX_GRIT, packNew, perkAt, ROSTER, salePrice, SURVIVORS, svLevel, svPrice, type SurvivorId, type SaleScope,
} from '../../../core/armoury';
import { survivorPerks, TRAIT_MAX, TRAIT_OF, TRAIT_STEP, traitOf, type Trait } from '../../../core/survivors';
import { GUNS, MELEE, MELEE_DAMAGE_UP, UPGRADE_EFFECT, UPGRADE_MAX, WEAPON_NAMES } from '../../../core/config';
import type { UpgradeKind, WeaponKind } from '../../../core/types';
import { armoury, armouryPost, esc, fmt, inMiniPay, itemArt, keepImages, type ArmouryView } from './kit';
import { ADD_CASH } from '../net/account';
import { plain } from '../net/errors';

type Slot = 'ranked' | 'open';
type Tab = 'shop' | 'upgrades' | 'loadout' | 'survivors' | 'bank';
const TABS: Array<[Tab, string]> = [['shop', 'Shop'], ['upgrades', 'Upgrade'], ['loadout', 'Loadout'], ['survivors', 'Survivors'], ['bank', 'Bank']];
const GROUPS: Array<[string, string]> = [['weapon', 'Weapons'], ['gear', 'Gear'], ['supply', 'Supplies']];
const SHELF_ICON: Record<string, string> = { weapon: '&#9876;', gear: '&#9960;', supply: '&#9707;' };
/** Loadout points as pips (out of the most any one thing costs). */
const ptsPips = (n: number) => `<span class="ppips" title="${n} loadout point${n > 1 ? 's' : ''}">${Array.from({ length: 6 }, (_, k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}<small>${n} PT${n > 1 ? 'S' : ''}</small></span>`;
const coin = '<i class="coin">Z</i>';
const clone = (l: Loadout): Loadout => ({ ...l, kit: [...l.kit], ups: { ...l.ups } });

/** How rare a thing is, by the loadout points it costs: the colour its case, tag and button take. */
const RARITY = ['Common', 'Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'] as const;
const rarity = (points: number) => Math.max(1, Math.min(5, points));
const pointsOf = (id: string) => (KIT.find((k) => k.id === id)?.points ?? 0);
const CLASS: Record<string, string> = {
  pistol: 'Sidearm', shotgun: 'Shotgun', rifle: 'Assault', smg: 'SMG', hunting: 'Marksman', crossbow: 'Silent', revolver: 'Sidearm', flamer: 'Fire',
  baton: 'Melee', bat: 'Melee', machete: 'Blade', axe: 'Melee', sledge: 'Heavy', chainsaw: 'Power tool', katana: 'Blade',
};
const classOf = (id: string) => CLASS[id] ?? (KIT.find((k) => k.id === id)?.group === 'gear' ? 'Gear' : 'Supply');
/** A display case: the picture lit on its shelf, corner marks, and what it is. */
const showcase = (id: string, cls = '') => `<div class="case${cls ? ` ${cls}` : ''}"><span class="lbl">${esc(classOf(id))}</span><img src="${itemArt(id)}" alt="" loading="lazy" width="320" height="200" /><i class="cn"></i></div>`;
/** The four traits as bars, in the shop's colours, and what each does, in words, for a bar's tooltip. */
const CATS: Array<[Trait, string, string]> = [['fight', 'FIGHT', ''], ['stealth', 'STEALTH', ' b'], ['survive', 'SURVIVE', ' r'], ['supply', 'SUPPLY', ' y']];
const TRAIT_WORDS: Record<Trait, string> = { fight: 'quicker reloads, harder melee', stealth: 'quieter gunfire, harder to spot', survive: 'a bite costs less clock, a touch quicker', supply: 'quicker searching, more diamonds to start' };
const PERK_WORD: Record<string, string> = { reload: 'reload', melee: 'melee', quiet: 'quiet', bite: 'bite', speed: 'speed', search: 'search' };
/** A weapon's numbers as bars (the base weapon, before upgrades), on one scale for guns and blades so they compare:
 *  damage a hit (a blade that cuts several says how many), the real rate (a gun's reloads counted in), reach, noise. */
function statBars(id: string): string {
  const bar = (k: string, frac: number, v: string, cls = '') => `<div class="sb${cls}"><span>${k}</span><i><b style="width:${Math.round(Math.max(0.05, Math.min(1, frac)) * 100)}%"></b></i><em>${v}</em></div>`;
  const noise = (n: number) => bar('NOISE', n / 45, n <= 5 ? 'silent' : String(n), ' r');
  if (id in GUNS) {
    const g = GUNS[id as keyof typeof GUNS], hit = g.damage * g.pellets, rate = g.mag / (g.mag * g.interval + g.reload);
    return `<div class="bars">${bar('DMG', hit / 140, String(hit))}${bar('RATE', rate / 9, `${rate.toFixed(1)}/s`, ' y')}${bar('RANGE', g.range / 36, `${g.range}m`, ' b')}${noise(g.noise)}</div>`;
  }
  if (id in MELEE) {
    const m = MELEE[id as keyof typeof MELEE];
    return `<div class="bars">${bar('DMG', m.damage / 140, m.cleave > 1 ? `${m.damage}&times;${m.cleave}` : String(m.damage))}${bar('RATE', (1 / m.interval) / 9, `${(1 / m.interval).toFixed(1)}/s`, ' y')}${bar('REACH', m.range / 2.8, `${m.range}m`, ' b')}${noise(m.noise)}</div>`;
  }
  return '';
}

/** Each trait's mark; a survivor's perk level as diamonds; their best trait as a chip in its colour. */
const TICON: Record<Trait, string> = { fight: '&#9876;', stealth: '&#9673;', survive: '&#10010;', supply: '&#9707;' };
const lvPips = (lv: number) => `<span class="lvpips" title="Perk level ${Math.max(0, lv - 1)} of ${MAX_GRIT}">${Array.from({ length: MAX_GRIT }, (_, k) => `<i class="${k < lv - 1 ? 'on' : ''}"></i>`).join('')}</span>`;
const best = (id: SurvivorId) => { const k = TRAIT_OF[SURVIVORS[id].perk]!; const c = CATS.find(([t]) => t === k)!; return `<span class="best${c[2]}"><span class="hex"><b>${TICON[k]}</b></span>Best at ${c[1].toLowerCase()}</span>`; };
/** A survivor's rarity tier, by price. */
const tierOf = (id: SurvivorId) => (ROSTER[id].price === 0 ? 1 : ROSTER[id].price <= 200 ? 2 : ROSTER[id].price <= 400 ? 3 : 4);

export function mountArmoury(root: HTMLElement): void {
  let v: ArmouryView | null = null;
  let slot: Slot = 'ranked';
  let tab: Tab = (['shop', 'upgrades', 'loadout', 'survivors', 'bank'] as const).find((t) => location.hash === `#${t}`) ?? 'shop';
  let group = 'weapon'; // the shop's shelf
  let upw: string = 'pistol'; // the weapon on the workbench
  let draft: Record<Slot, Loadout> = { ranked: { kit: [], ups: {} }, open: { kit: [], ups: {} } };
  let dirty = false, msg = '', err = '', busy = false;
  /** Just bought or borrowed: shown as a card saying it is packed for the next run. */
  let reveal: { item: string; level: number } | null = null;
  let term: LoanDays = 3; // what the shop's borrow prices are for
  const lendRate: Partial<Record<KitId, LendRate>> = {};
  /** When something is due, in words: the day and time, and how long from now (by the server's clock). */
  const due = (iso: string): string => {
    const d = new Date(iso), left = d.getTime() - new Date(v!.now).getTime();
    const when = d.toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    if (left <= 0) return `was due ${when}`;
    const h = Math.round(left / 36e5);
    return `due ${when} &middot; in ${h >= 48 ? `${Math.round(h / 24)} days` : h >= 1 ? `${h} h` : `${Math.max(1, Math.round(left / 6e4))} min`}`;
  };
  const listed = (id: KitId) => v?.listings.find((x) => x.item === id);

  const take = (next: ArmouryView, keepDraft = false) => {
    v = next;
    if (!keepDraft || !dirty) { draft = { ranked: clone(next.loadouts.ranked), open: clone(next.loadouts.open) }; dirty = false; }
  };
  const borrowed = () => (v?.loans ?? []).map((l) => l.item as KitId);
  const has = (id: KitId) => !!v && ((v.owned.kit.includes(id) && !listed(id)) || borrowed().includes(id));

  function draw(): void {
    if (!v) return;
    const ids = Object.keys(SURVIVORS) as SurvivorId[];
    const sale = v.sale;
    const saleWhat: Record<SaleScope, string> = { all: 'everything', weapon: 'weapons', gear: 'gear', supply: 'supplies', upgrade: 'upgrades', survivor: 'survivors and perks' };
    keepImages(root, `
    ${sale ? `<div class="salebar"><span class="tag r">🏷️ Sale</span> <b>${esc(sale.title)}</b> <span>${sale.discount}% off ${saleWhat[sale.scope]} until ${new Date(sale.endsAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span></div>` : ''}
    <div class="status"${tab === 'bank' ? ' hidden' : ''} style="margin-bottom:14px">
      <span class="k">Bank</span><span><b style="${v.cash < 0 ? 'color:#ff7a6b' : ''}">${fmt(v.cash)}</b> <span class="muted">ZP</span></span>
      <span class="muted">Earned today <b style="font-size:20px">${fmt(v.earnedToday)}</b> of ${fmt(v.dailyCap)}</span>
      ${v.cash < 0 ? '<span class="tag r">You owe from a loan: your next games pay it back</span>' : ''}
    </div>

    <div class="seg atabs" role="tablist">${TABS.map(([t, name]) => `<button type="button" role="tab" data-a="tab:${t}" class="${tab === t ? 'on' : ''}" aria-selected="${tab === t}">${name}</button>`).join('')}</div>
    ${msg || err ? `<p class="${err ? 'err' : 'muted'}" style="margin:0 0 14px">${esc(err || msg)}${err && short && inMiniPay() ? ` <a href="${ADD_CASH}" target="_blank" rel="noopener">Add cash</a>` : ''}</p>` : ''}
    ${tab === 'shop' ? `
    <div class="shopbar2"><div class="shelf2" role="tablist">${GROUPS.map(([g, title]) => { const all = KIT.filter((k) => k.group === g), have = all.filter((k) => v!.owned.kit.includes(k.id)).length; return `<button type="button" role="tab" data-a="group:${g}" class="${group === g ? 'on' : ''}" aria-selected="${group === g}"><span class="si">${SHELF_ICON[g]}</span><b>${title}</b><small>${have}/${all.length}</small></button>`; }).join('')}</div>
      <div class="term2"><span class="k">Borrow for</span>${LOAN_DAYS.map((d) => `<button type="button" data-a="term:${d}" class="${term === d ? 'on' : ''}"><b>${d}</b>day${d > 1 ? 's' : ''}</button>`).join('')}</div></div>
    ${group === 'weapon' ? featured() : ''}
    <div class="grid shopgrid">${KIT.filter((k) => k.group === group).sort((a, b) => a.points - b.points || a.price - b.price).map((k) => shopCard(k.id)).join('')}</div>
    <p class="sub" style="margin-top:14px;font-size:14px">Buy to keep, or borrow for a few days (from the armoury, or another player for less). What you own you can lend out and bank ${Math.round(lenderCut(100))}% of the fee.</p>` : ''}
    ${tab === 'upgrades' ? bench() : ''}
    ${tab === 'loadout' ? kitOut() : ''}
    ${tab === 'survivors' ? roster(ids) : ''}
    ${tab === 'bank' ? vault() : ''}`);
    if (reveal) root.insertAdjacentHTML('beforeend', revealCard(reveal.item, reveal.level));
  }

  /** The card after buying or borrowing: what it is, that it is packed (or why not, for ranked), and where to go next. */
  function revealCard(item: string, level: number): string {
    const up = item.includes('.'), w = up ? item.split('.')[0]! : item, u = up ? item.split('.')[1] as UpgradeKind : null;
    const weapon = (ALL_WEAPONS as readonly string[]).includes(w);
    const name = up ? `${WEAPON_NAMES[w as WeaponKind]}: ${UPGRADE_NAMES[u!]} ${UPGRADE_MAX[u!] > 1 ? `Lv ${level}` : ''}` : kitDef(item as KitId).name;
    const inR = up ? (v!.loadouts.ranked.ups[item as UpId] ?? 0) >= level : v!.loadouts.ranked.kit.includes(item as KitId);
    const inO = up ? (v!.loadouts.open.ups[item as UpId] ?? 0) >= level : v!.loadouts.open.kit.includes(item as KitId);
    const r = rarity(pointsOf(w) || 1);
    const line = (ok: boolean, what: string, why: string) => `<li class="${ok ? 'ok' : 'no'}"><i aria-hidden="true">${ok ? '&#10003;' : '&#10005;'}</i><span><b>${what}</b>${ok ? '' : ` <small>${why}</small>`}</span></li>`;
    return `<div class="reveal" role="dialog" aria-modal="true" aria-label="${esc(name)}"><div class="rvcard r${r}">
      <span class="rvtag">${up ? 'Upgraded' : 'Yours'}</span>
      ${showcase(w, 'big')}
      <h2>${esc(name)}</h2>
      <ul class="rvlist">
        ${line(inO, 'Packed for the campaign', '')}
        ${line(inR, 'Packed for the daily challenge', `over the ${RANKED_POINTS}-point ranked budget: make room in Loadout`)}
        ${weapon && !up && (inO || inR) ? line(true, 'In your hand when your next game starts', '') : ''}
      </ul>
      <p class="fine">${weapon ? 'In a game, SWAP (or Q) changes weapons. ' : ''}You can change what you take any time in Loadout.</p>
      <div class="rvgo">${weapon ? `<button class="btn ghost" type="button" data-a="rvup:${w}">Upgrade it</button>` : `<button class="btn ghost" type="button" data-a="rvclose">Keep shopping</button>`}<a class="btn red" href="/play">Play now</a></div>
      <button class="rvx" type="button" data-a="rvclose" aria-label="Close">&#10005;</button>
    </div></div>`;
  }

  /** What buying costs now (a sale may take some off), and that price as shown (the old one struck through). */
  function cost(base: number, what: Exclude<SaleScope, 'all'>): number { return salePrice(base, what, v!.sale); }
  function priced(base: number, now: number): string { return now < base ? `<s class="was">${fmt(base)}</s> ${fmt(now)}` : fmt(now); }

  /** The top of the weapons shelf: the best weapon you do not have yet, shown big. */
  function featured(): string {
    const pick = KIT.filter((k) => k.group === 'weapon' && !v!.owned.kit.includes(k.id)).sort((a, b) => b.points - a.points || b.price - a.price)[0];
    if (!pick) return '';
    const r = rarity(pick.points), price = cost(pick.price, 'weapon');
    const short = v!.cash < price ? price - v!.cash : 0;
    return `<div class="feat feat2 r${r}"><span class="ribbon">${price < pick.price ? 'On sale' : 'Top of the rack'}</span>${showcase(pick.id, 'big')}<div class="fbody"><span class="rar">${RARITY[r]} &middot; ${esc(classOf(pick.id))}</span><h2>${esc(pick.name)}</h2><p>${esc(pick.blurb)}</p>${statBars(pick.id)}</div>
      <div class="fbuy"><b class="ptag">${coin}${priced(pick.price, price)}</b>${ptsPips(pick.points)}<button class="btn sm" type="button" data-a="buy:${pick.id}"${short || busy ? ' disabled' : ''}>Buy</button>${short ? `<small class="need">${fmt(short)} ZP short</small>` : ''}</div></div>`;
  }

  /** The workbench: your weapons in a row of slots; the one picked on the bench with all its upgrades. */
  /** The workbench: your weapons as slots (how far each is upgraded), the picked one lit in its case with a stat sheet
   *  (the base, what your upgrades add, and what is still to come, faint), and each upgrade as a mod card: what the next
   *  level changes, in numbers, its levels as pips, and the price. */
  function bench(): string {
    const mine = ALL_WEAPONS.filter((w) => (STANDARD as readonly string[]).includes(w) || v!.owned.kit.includes(w as KitId));
    if (!mine.includes(upw as WeaponKind)) upw = mine[0]!;
    const has = (w: string, u: UpgradeKind) => v!.owned.ups[`${w}.${u}` as UpId] ?? 0;
    const lv = (w: string) => upgradable(w as WeaponKind).reduce((n, u) => n + has(w, u), 0);
    const top = (w: string) => upgradable(w as WeaponKind).reduce((n, u) => n + UPGRADE_MAX[u], 0);
    const w = upw as WeaponKind, r = rarity(pointsOf(w)), gun = w in GUNS;
    /** A weapon's numbers at a set of levels. */
    const at = (lvl: Partial<Record<UpgradeKind, number>>): Record<string, number> => {
      const e = UPGRADE_EFFECT, n = (u: UpgradeKind) => lvl[u] ?? 0;
      if (!gun) { const m = MELEE[w as keyof typeof MELEE]; return { damage: m.damage * (1 + MELEE_DAMAGE_UP * n('damage')), swing: m.interval * (1 - e.grip * n('grip')) }; }
      const g = GUNS[w as keyof typeof GUNS];
      return { damage: g.damage * g.pellets * (1 + e.damage * n('damage')), mag: Math.round(g.mag * (1 + e.mag * n('mag'))), reload: g.reload * (1 - e.reload * n('reload')),
        noise: g.noise * (1 - e.quiet * n('quiet')), range: g.range * (1 + e.scope * n('scope')) };
    };
    const ups = upgradable(w), own = Object.fromEntries(ups.map((u) => [u, has(w, u)])), full = Object.fromEntries(ups.map((u) => [u, UPGRADE_MAX[u]]));
    const base = at({}), now = at(own), max = at(full);
    // the stat sheet: one row a number; for reload and noise less is better, so the bar is how far below the worst it is
    type Row = [label: string, key: 'damage' | 'mag' | 'reload' | 'noise' | 'range' | 'swing', scale: (x: number) => number, show: (x: number) => string, cls: string];
    const sheet: Row[] = gun ? [
      ['DMG', 'damage', (x) => x / 220, (x) => String(Math.round(x)), ''],
      ['MAG', 'mag', (x) => x / 72, (x) => String(x), ' y'],
      ['RELOAD', 'reload', (x) => 1 - x / 2.8, (x) => `${x.toFixed(1)}s`, ' y'],
      ['RANGE', 'range', (x) => x / 48, (x) => `${Math.round(x)}m`, ' b'],
      ['QUIET', 'noise', (x) => 1 - x / 55, (x) => (x <= 5 ? 'silent' : `${Math.round(x)} loud`), ' r'],
    ] : [['DMG', 'damage', (x) => x / 160, (x) => String(Math.round(x)), ''], ['SWING', 'swing', (x) => 1 - x / 1.1, (x) => `${x.toFixed(2)}s`, ' y']];
    const pct = (x: number) => `${Math.round(Math.max(0, Math.min(1, x)) * 100)}%`;
    const stats = sheet.map(([label, k, f, show, cls]) => {
      const b = (base as Record<string, number>)[k]!, n = (now as Record<string, number>)[k]!, m = (max as Record<string, number>)[k]!;
      const lo = Math.min(f(b), f(n)), hi = Math.max(f(b), f(n)), far = Math.max(f(m), hi);
      const better = n !== b;
      return `<div class="wstat${cls}"><span>${label}</span><i><s style="width:${pct(far)}"></s><b style="width:${pct(hi)}"></b><u style="width:${pct(lo)}"></u></i><em>${better ? `<small>${show(b)}</small> ` : ''}${show(n)}</em></div>`;
    }).join('');
    const WHAT: Record<UpgradeKind, [string, string, Row[1]]> = {
      damage: ['Damage', gun ? `+${UPGRADE_EFFECT.damage * 100}% a level; level 3: full damage at any range` : `+${MELEE_DAMAGE_UP * 100}% a level`, 'damage'], mag: ['Magazine', `+${UPGRADE_EFFECT.mag * 100}% rounds a level`, 'mag'],
      reload: ['Reload', `${UPGRADE_EFFECT.reload * 100}% quicker a level`, 'reload'], quiet: ['Suppressor', `${UPGRADE_EFFECT.quiet * 100}% quieter`, 'noise'],
      scope: ['Scope', `+${UPGRADE_EFFECT.scope * 100}% reach, half the spread`, 'range'], grip: ['Grip', `${UPGRADE_EFFECT.grip * 100}% quicker swings a level`, 'swing'],
    };
    const ICON: Record<UpgradeKind, string> = { damage: '&#10022;', mag: '&#9776;', reload: '&#8635;', quiet: '&#8767;', scope: '&#8853;', grip: '&#9995;' };
    const mods = ups.map((u) => {
      const mx = UPGRADE_MAX[u], n = has(w, u), done = n >= mx, basePrice = done ? 0 : upgradePrice(w, u, n + 1), price = cost(basePrice, 'upgrade');
      const [name, what, key] = WHAT[u], row = sheet.find((x) => x[1] === key)!;
      const nowV = (at(own) as Record<string, number>)[key]!, nextV = (at({ ...own, [u]: n + 1 }) as Record<string, number>)[key]!;
      const short = done ? 0 : price - v!.cash;
      return `<div class="wmod${done ? ' done' : ''}${n ? ' some' : ''}"><span class="hex mi2"><b>${ICON[u]}</b></span><div class="mt"><b>${name}</b><small>${what}</small></div>
        <span class="mp">${Array.from({ length: mx }, (_, k) => `<em class="${k < n ? 'on' : k === n && !done ? 'nx' : ''}"></em>`).join('')}</span>
        <div class="mv">${done ? `<b>${row[3](nowV)}</b>` : `<small>${row[3](nowV)}</small><span>&rarr;</span><b>${row[3](nextV)}</b>`}</div>
        ${done ? '<span class="mmax">&#9733; Maxed</span>' : `<button class="btn sm mbuy" type="button" data-a="buy:${w}.${u}"${short > 0 || busy ? ' disabled' : ''}>Lv ${n + 1} <span class="bp">${coin}${priced(basePrice, price)}</span></button>${short > 0 ? `<small class="need">${fmt(short)} ZP short</small>` : ''}`}</div>`;
    }).join('');
    const done = lv(w), all = top(w);
    return `<div class="benchwrap">
      <div class="slots wslots wslots2" role="tablist">${mine.map((x) => `<button type="button" role="tab" class="slot r${rarity(pointsOf(x))}${x === w ? ' on' : ''}${lv(x) >= top(x) ? ' max' : ''}" data-a="upw:${x}" aria-selected="${x === w}">${lv(x) >= top(x) ? '<span class="ribbon y">Max</span>' : ''}<img src="${itemArt(x)}" alt="" /><b>${WEAPON_NAMES[x as WeaponKind]}</b><span class="wprog"><i style="width:${Math.round((lv(x) / top(x)) * 100)}%"></i></span><small>${lv(x)}/${top(x)}</small></button>`).join('')}</div>
      <div class="benchpanel wb bench2 r${r}">
        <div class="wbl"><div class="whead"><span class="rar">${RARITY[r]} &middot; ${esc(classOf(w))}</span><h2>${WEAPON_NAMES[w]}</h2></div>${showcase(w, 'big')}<div class="wsheet">${stats}</div><p class="wkey"><b></b> base <b class="up"></b> your upgrades <b class="go"></b> still to come</p></div>
        <div class="bbody"><div class="whead"><span class="rar">${RARITY[r]} &middot; ${esc(classOf(w))}</span><h2>${WEAPON_NAMES[w]}</h2></div>
          <div class="wtotal wtotal2${done >= all ? ' full' : ''}"><span>Upgraded</span><i class="wcells">${Array.from({ length: all }, (_, k) => `<u class="${k < done ? 'on' : ''}"></u>`).join('')}</i><em>${done}/${all}</em></div>
          <div class="wmods">${mods}</div>
          <p class="fine">Upgrades are yours for good. Each level you bring into the daily challenge costs a loadout point.${gun ? '' : w === 'chainsaw' ? ' A chainsaw takes damage only.' : ' Blades and clubs take damage and a grip.'}</p></div></div>
      <p class="fine">More weapons in the <a href="#shop" data-a="tab:shop">Shop</a>.</p></div>`;
  }

  /** A shop card: buy it; borrow it (from the armoury, or the cheapest player offer) for the chosen term; or, owned, lend it out. */
  function shopCard(id: KitId): string {
    const k = kitDef(id), own = v!.owned.kit.includes(id), loan = v!.loans.find((x) => x.item === id), mineListed = listed(id), price = cost(k.price, k.group);
    const offer = v!.offers[id], full = v!.loans.length >= MAX_LOANS, broke = v!.cash < 0;
    let actions: string;
    if (own && mineListed) actions = mineListed.status === 'open' ? `<button class="btn ghost sm" type="button" data-a="unlist:${mineListed.id}"${busy ? ' disabled' : ''}>Take back</button>` : `<span class="muted" style="font-size:14px">With ${esc(mineListed.borrower ?? 'someone')}, ${due(mineListed.dueAt!)}</span>`;
    else if (own) {
      const r = lendRate[id] ?? 100;
      actions = `<div class="lrates"><span>Lend at</span>${LEND_RATES.map((x) => `<button type="button" data-a="lrate:${id}:${x}" class="${x === r ? 'on' : ''}">${x === 100 ? 'Full' : `${x}%`}</button>`).join('')}</div>
        <button class="btn ghost sm" type="button" data-a="lend:${id}"${busy ? ' disabled' : ''}>Lend out</button>
        <small class="muted lendnote">You bank ${fmt(lenderCut(lendFee(id, 1, r)))} / ${fmt(lenderCut(lendFee(id, 3, r)))} / ${fmt(lenderCut(lendFee(id, 7, r)))} when it goes for 1 / 3 / 7 days</small>`;
    } else if (loan) actions = `<button class="btn sm" type="button" data-a="buy:${id}"${v!.cash < price || busy ? ' disabled' : ''}>Buy ${priced(k.price, price)}</button><span class="muted" style="font-size:14px">Borrowed, ${due(loan.dueAt)}</span>`;
    else {
      const off = offer ? lendFee(id, term, offer.rate as LendRate) : 0;
      actions = `<button class="btn sm" type="button" data-a="buy:${id}"${v!.cash < price || busy ? ' disabled' : ''}>Buy ${priced(k.price, price)}</button>
        <button class="btn ghost sm" type="button" data-a="borrow:${id}"${broke || full || busy ? ' disabled' : ''} title="From the armoury, ${term} day${term > 1 ? 's' : ''}">Borrow ${fmt(loanFee(id, term))}</button>
        ${offer ? `<button class="btn ghost sm offer" type="button" data-a="borrowp:${id}:${offer.listing}"${broke || full || busy || v!.cash < off ? ' disabled' : ''} title="From ${esc(offer.lender)}, ${term} day${term > 1 ? 's' : ''}">From ${esc(offer.lender)} &middot; ${fmt(off)}</button>` : ''}`;
    }
    const r = rarity(k.points), short = !own && v!.cash < price ? price - v!.cash : 0;
    const ribbon = own ? (mineListed ? (mineListed.status === 'lent' ? '<span class="ribbon b">Lent out</span>' : '<span class="ribbon b">For loan</span>') : '<span class="ribbon g">Owned</span>') : loan ? '<span class="ribbon y">Borrowed</span>' : '';
    return `<div class="card shop shop2 r${r}${own ? ' own' : ''}">${ribbon}<span class="rar">${RARITY[r]}</span>${showcase(id)}<h3>${esc(k.name)}</h3><p>${esc(k.blurb)}</p>
      ${statBars(id)}<div class="pr pr2"><b class="ptag">${coin}${priced(k.price, price)}</b>${ptsPips(k.points)}</div>
      <div class="buy">${actions}</div>${short && !loan ? `<small class="need">${fmt(short)} ZP short</small>` : ''}</div>`;
  }

  /** The survivors as cards, each in a lit case, compared on the same four bars (fight, stealth, survive, supply): a
   *  perk fills its bar to the level you have, the next level shown faint, so who does what reads at a glance. */
  function roster(ids: SurvivorId[]): string {
    const bars = (id: SurvivorId, lv: number) => {
      const sv = SURVIVORS[id], mine = TRAIT_OF[sv.perk], grit = Math.max(0, lv - 1), got = survivorPerks(id, grit);
      const pct = (x: number) => `+${Math.round(x * 100)}%`;
      return `<div class="bars svbars">${CATS.map(([k, label, cls]) => {
        const pts = traitOf(id, k), spec = k === mine, perk = spec ? grit : 0, next = spec && lv && grit < MAX_GRIT ? 1 : 0;
        const cells = Array.from({ length: TRAIT_MAX + MAX_GRIT }, (_, c) => `<u class="${c < pts ? 'f' : c < pts + perk ? 'p' : c < pts + perk + next ? 'n' : ''}"></u>`).join('');
        const step = Object.entries(TRAIT_STEP[k])[0]!;
        const value = !spec ? pct((step[1] as number) * pts)
          : sv.perk === 'funds' ? `+${got.funds} diamonds` : sv.perk === 'bottles' ? `+${got.bottles} bottle${got.bottles === 1 ? '' : 's'}`
          : `${pct(got.perks[sv.perk as keyof typeof got.perks] ?? 0)} ${PERK_WORD[sv.perk]}`;
        return `<div class="sb${cls}${spec ? ' spec' : ''}" title="${label}: ${TRAIT_WORDS[k]}"><span>${label}</span><i class="seg">${cells}</i><em>${value}</em></div>`;
      }).join('')}</div>`;
    };
    const buyBtn = (id: SurvivorId, lv: number) => {
      const next = lv + 1;
      if (next > MAX_GRIT + 1) return '<span class="maxed">&#9733; Fully upgraded</span>';
      const base = svPrice(id, next), price = cost(base, 'survivor'), short = price - v!.cash;
      return `<button class="btn${lv ? ' ghost' : ''} sm" type="button" data-a="buy:sv.${id}"${short > 0 || busy ? ' disabled' : ''}>${lv ? `Perk ${lv}` : 'Unlock'} <span class="bp">${coin}${priced(base, price)}</span></button>${short > 0 ? `<small class="need">${fmt(short)} ZP short</small>` : ''}`;
    };
    const mineN = ids.filter((id) => svLevel(v!.owned, id) > 0).length;
    const ranked = draft.ranked.survivor ?? 'sam', open = draft.open.survivor ?? 'sam', star = ranked;
    const slv = svLevel(v!.owned, star);
    const bar = `<div class="svbar2">
        <div class="svteam"><span class="kh">Roster <b>${mineN}/${ids.length}</b></span><div class="svfaces">${ids.map((id) => { const own = svLevel(v!.owned, id) > 0; return `<button type="button" data-a="svgo:${id}" class="svface${own ? ' own' : ''}${id === ranked ? ' on' : ''}" title="${SURVIVORS[id].name}${own ? '' : ' (locked)'}"><img src="/survivors/${id}.webp" alt="" width="40" height="48" />${own ? '' : '<i class="lk">&#128274;</i>'}</button>`; }).join('')}</div></div>
        <div class="svlegend">${CATS.map(([k, label, cls]) => `<span class="tchip${cls}" title="${TRAIT_WORDS[k]}"><span class="hex"><b>${TICON[k]}</b></span><b>${label}</b><small>${TRAIT_WORDS[k]}</small></span>`).join('')}</div>
      </div>`;
    const hero = `<div class="svhero r${tierOf(star)}"><span class="ribbon y">Your ranked pick</span>
        <div class="case big svcase"><span class="lbl">${esc(ROSTER[star].role)}</span><img src="/survivors/${star}.webp" alt="" width="150" height="180" /><i class="cn"></i></div>
        <div class="svhbody"><span class="rar">${RARITY[tierOf(star)]} &middot; ${esc(ROSTER[star].role)}</span><h2>${SURVIVORS[star].name}</h2>
          <div class="svhmeta">${best(star)}${lvPips(slv)}<small>${slv > 1 ? `Perk level ${slv - 1} of ${MAX_GRIT}` : 'Base perk'}</small></div>
          <p class="svperk"><b>${esc(ROSTER[star].perk)}</b> ${perkAt(star, Math.max(0, slv - 1))}</p>
          ${bars(star, slv)}<p class="svblurb">${esc(ROSTER[star].blurb)}</p></div>
        <div class="svhbuy">${buyBtn(star, slv)}<a class="btn ghost sm" href="#loadout" data-a="tab:loadout">Change survivor</a>${open !== ranked ? `<small class="muted">Campaign: ${SURVIVORS[open].name}</small>` : ''}</div>
      </div>`;
    return `<p class="sub svintro">Who you play. Everyone has the same eight points, spread their own way, and one perk that grows their best trait over ${MAX_GRIT} levels. A level brought into the daily challenge costs a loadout point.</p>
      ${bar}<div class="svk"><span class="kh">Playing ranked as</span></div>${hero}
      <div class="svk"><span class="kh">All survivors <b>${mineN} of ${ids.length} yours</b></span><small>Tap one for its traits</small></div>
      <div class="grid shopgrid roster2">${ids.map((id) => {
        const lv = svLevel(v!.owned, id), next = lv + 1, r = tierOf(id);
        const ribbon = id === ranked ? '<span class="ribbon y">Ranked</span>' : id === open ? '<span class="ribbon y">Campaign</span>' : lv ? '<span class="ribbon">Yours</span>' : '';
        return `<div class="card shop shop2 sv2 r${r}${lv ? ' own' : ' locked'}" id="sv-${id}">${ribbon}<span class="rar">${RARITY[r]}</span>
          <div class="case big svcase"><span class="lbl">${esc(ROSTER[id].role)}</span><img src="/survivors/${id}.webp" alt="" loading="lazy" width="150" height="180" /><i class="cn"></i>${lv ? '' : '<span class="svlock" aria-hidden="true">&#128274;</span>'}</div>
          <div class="svname"><h3>${SURVIVORS[id].name}</h3>${lv ? lvPips(lv) : ''}</div>
          ${best(id)}
          <button type="button" class="svtog" data-a="svd:${id}" aria-expanded="false">Traits &amp; perk <span>&#9662;</span></button>
          <div class="svdet"><p class="svperk"><b>${esc(ROSTER[id].perk)}</b> ${lv ? perkAt(id, lv - 1) : perkAt(id, 0)}${next <= MAX_GRIT + 1 && lv ? ` <span class="nx">&rarr; ${perkAt(id, lv)}</span>` : ''}</p>
          ${bars(id, lv)}
          <p class="svblurb">${esc(ROSTER[id].blurb)}</p></div>
          <div class="buy">${buyBtn(id, lv)}</div></div>`;
      }).join('')}</div>`;
  }

  /** The kit-out: ranked or campaign as two mode tabs; the survivor in a lit case with their best trait, perk level as
   *  chips and the others as hex tokens; what you carry as slots (rarity by points); the points as a bar coloured by what
   *  spends them (ranked has a budget); upgrades and what is in hand as chips; save. */
  function kitOut(): string {
    const l = draft[slot], pts = loadoutPoints(l), over = slot === 'ranked' && pts > RANKED_POINTS;
    const avail = KIT.filter((k) => has(k.id));
    const ids = Object.keys(SURVIVORS) as SurvivorId[];
    const mine = ids.filter((id) => svLevel(v!.owned, id) > 0), who = l.survivor ?? 'sam', grit = l.grit ?? 0;
    const brings = weaponsOf(l);
    const upRows = brings.flatMap((w) => upgradable(w).map((u) => [w, u, v!.owned.ups[`${w}.${u}` as UpId] ?? 0] as const)).filter(([, , n]) => n > 0);
    // the points, one cell each, coloured by what spends them: kit in its rarity, upgrades blue, the perk gold
    const spend: Array<[string, string]> = [
      ...l.kit.flatMap((id) => Array.from({ length: pointsOf(id) }, () => [`r${rarity(pointsOf(id))}`, KIT.find((k) => k.id === id)?.name ?? id] as [string, string])),
      ...Object.entries(l.ups).flatMap(([key, n]) => Array.from({ length: (n ?? 0) * UPGRADE_POINTS }, () => ['u', `${WEAPON_NAMES[key.split('.')[0] as WeaponKind]} ${UPGRADE_NAMES[key.split('.')[1] as UpgradeKind]}`] as [string, string])),
      ...Array.from({ length: grit }, () => ['g', `${SURVIVORS[who].name}'s perk`] as [string, string]),
    ];
    const cells = slot === 'ranked' ? Math.max(RANKED_POINTS, pts) : Math.max(pts, 1);
    const meter = `<div class="kmeter${slot === 'ranked' ? '' : ' free'}">${Array.from({ length: cells }, (_, k) => { const sp = spend[k]; return `<i class="${sp ? sp[0] : ''}${slot === 'ranked' && k >= RANKED_POINTS ? ' x' : ''}"${sp ? ` title="${esc(sp[1])}"` : ''}></i>`; }).join('')}</div>`;
    const left = RANKED_POINTS - pts;
    const ptsHead = slot === 'ranked'
      ? `<b class="kbig${over ? ' bad' : ''}">${pts}<small>/${RANKED_POINTS}</small></b><span class="kleft">${over ? `${-left} over` : left ? `${left} left` : 'All spent'}</span>`
      : `<b class="kbig">${pts}<small> pts</small></b><span class="kleft">No limit</span>`;
    const kslot = (id: string, name: string, on: boolean, fixed: boolean, extra = '') => {
      const p = fixed ? 0 : pointsOf(id), r = rarity(fixed ? 1 : p);
      const attrs = fixed ? 'role="checkbox" aria-checked="true" aria-disabled="true" title="Always carried"' : `role="checkbox" aria-checked="${on}" data-a="kit:${id}" title="${on ? 'Packed: tap to leave it behind' : 'Tap to take it in'}"`;
      const tag = fixed ? 'span' : 'button';
      const pips = fixed ? '<small class="kalways">Always</small>' : `<span class="kpp">${Array.from({ length: p }, () => '<i></i>').join('')}<small>${p} pt${p > 1 ? 's' : ''}</small></span>`;
      return `<${tag}${fixed ? '' : ' type="button"'} class="kslot r${r}${on ? ' on' : ''}${fixed ? ' fixed' : ''}" ${attrs}><span class="tick" aria-hidden="true"></span><img src="${itemArt(id)}" alt="" /><b>${esc(name)}</b>${pips}${extra}</${tag}>`;
    };
    const chip = (a: string, on: boolean, label: string, title = '') => `<button type="button" class="kchip${on ? ' on' : ''}" data-a="${a}" aria-pressed="${on}"${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
    const lv = svLevel(v!.owned, who);
    return `<div class="kitout kit2">
      <div class="kmode kmode2" role="tablist">
        <button type="button" role="tab" data-a="slot:ranked" class="${slot === 'ranked' ? 'on' : ''}" aria-selected="${slot === 'ranked'}"><span class="hex"><b>&#9733;</b></span><span><b>Ranked</b><small>Solo today &middot; rooms</small></span><em>${loadoutPoints(draft.ranked)}/${RANKED_POINTS}</em></button>
        <button type="button" role="tab" data-a="slot:open" class="${slot === 'open' ? 'on' : ''}" aria-selected="${slot === 'open'}"><span class="hex"><b>&#9873;</b></span><span><b>Campaign</b><small>Your cities</small></span><em>No limit</em></button>
      </div>
      <p class="slotnote">${slot === 'ranked'
        ? `<b>The daily challenge: the games that count on the leaderboard.</b> Everyone gets the same ${RANKED_POINTS} points to spend on what they own, so it is fair: owning more gives you choice, not more power. Points only decide what you take into this mode: you keep everything you own, and the campaign has no limit.`
        : '<b>The campaign:</b> the cities you have opened, each harder than the one before. Not ranked, so bring anything you own. Campaign games bank half the ZP.'}</p>
      <div class="kgrid">
        <section class="kpanel kop r${tierOf(who)}">
          <div class="kh">Survivor</div>
          <div class="kportrait"><span class="lbl">${esc(ROSTER[who].role)}</span><img src="/survivors/${who}.webp" alt="" width="150" height="180" /><i class="cn"></i></div>
          <div class="svname"><h2>${SURVIVORS[who].name}</h2>${lvPips(lv)}</div>
          ${best(who)}
          <p class="kperk"><b>${esc(ROSTER[who].perk)}</b> ${perkAt(who, grit)}</p>
          <div class="kh">Perk level</div>
          <div class="kchips">${Array.from({ length: lv }, (_, k) => chip(`gritset:${k}`, grit === k, k ? `Lv ${k} <small>${k} pt${k > 1 ? 's' : ''}</small>` : 'Base <small>free</small>', perkAt(who, k))).join('')}${lv < MAX_GRIT + 1 ? `<a class="kchip more" href="#survivors" data-a="tab:survivors" title="Raise the perk in Survivors">+</a>` : ''}</div>
          <div class="kh">Play as</div>
          <div class="kfaces kfaces2">${mine.map((id) => `<button type="button" class="kface${who === id ? ' on' : ''}" data-a="sv:${id}" title="${SURVIVORS[id].name}: ${esc(ROSTER[id].perk)}"><img src="/survivors/${id}.webp" alt="" width="60" height="72" /><span>${SURVIVORS[id].name}</span></button>`).join('')}${mine.length < ids.length ? `<a class="kface more" href="#survivors" data-a="tab:survivors" title="More survivors"><b>+${ids.length - mine.length}</b><span>More</span></a>` : ''}</div>
        </section>
        <section class="kpanel kkit">
          <div class="kpts kpts2${over ? ' over' : ''}"><div class="kptop"><span class="kh">Loadout points</span>${ptsHead}</div>${meter}
            <div class="kkey"><span><i class="r3"></i>Kit</span><span><i class="u"></i>Upgrades</span><span><i class="g"></i>Perk</span></div></div>
          <div class="kh">Kit <small>tap to pack</small></div>
          <div class="kslots">${STANDARD.map((w) => kslot(w, WEAPON_NAMES[w], true, true)).join('')}${avail.map((k) => kslot(k.id, k.name, l.kit.includes(k.id), false, v!.owned.kit.includes(k.id) ? '' : '<span class="kbor">Borrowed</span>')).join('')}</div>
          ${avail.length ? '' : '<p class="fine">You start with the pistol and baton. Buy or borrow kit in the <a href="#shop" data-a="tab:shop">Shop</a> to bring more.</p>'}
          ${upRows.length ? `<div class="kh">Upgrades <small>a point a level</small></div><div class="kups2">${upRows.map(([w, u, n]) => { const on = l.ups[`${w}.${u}` as UpId] ?? 0; return `<div class="kuprow"><span class="kupn"><img src="${itemArt(w)}" alt="" /><b>${WEAPON_NAMES[w]}</b> ${UPGRADE_NAMES[u]}</span><span class="kchips">${Array.from({ length: n + 1 }, (_, k) => chip(`upset:${w}.${u}:${k}`, on === k, k ? `Lv ${k}` : 'Off')).join('')}</span></div>`; }).join('')}</div>` : ''}
          <div class="kh">In hand at the start</div>
          <div class="khand2">${brings.map((w) => `<button type="button" class="khw${(l.hand ?? 'pistol') === w ? ' on' : ''}" data-a="handset:${w}" aria-pressed="${(l.hand ?? 'pistol') === w}"><img src="${itemArt(w)}" alt="" /><span>${WEAPON_NAMES[w]}</span></button>`).join('')}</div>
          <div class="ksave ksave2${dirty ? ' dirty' : ''}">
            <span class="${over ? 'err' : dirty ? 'warn' : 'ok'}"><i></i>${over ? `${pts - RANKED_POINTS} over the ranked budget: leave something behind` : dirty ? 'Not saved yet' : 'Saved. Used from your next game.'}</span>
            <button class="btn" type="button" data-a="save"${!dirty || over || busy ? ' disabled' : ''}>Save loadouts</button>
          </div>
        </section>
      </div>
    </div>`;
  }

  /** The vault: the balance and today's earning, how ZP is earned, loans and what is lent out as slots, and the deposit packs. */
  function vault(): string {
    const frac = Math.min(1, v!.earnedToday / Math.max(1, v!.dailyCap));
    /** Time left on a loan as a timer chip: days, then hours; red once it is late, gold in its last day. */
    const timer = (iso: string, late = false) => {
      const left = new Date(iso).getTime() - new Date(v!.now).getTime(), h = Math.max(0, Math.round(left / 36e5));
      const txt = late || left <= 0 ? 'Overdue' : h >= 24 ? `${Math.round(h / 24)}d left` : `${Math.max(1, h)}h left`;
      return `<span class="vtimer${late || left <= 0 ? ' late' : h < 24 ? ' soon' : ''}"><i aria-hidden="true">&#9201;</i>${txt}</span>`;
    };
    const loanSlot = (x: ArmouryView['loans'][number]) => `<li class="vslot vslot2 r${rarity(pointsOf(x.item))}${x.overdue ? ' late' : ''}"><span class="vimg"><img src="${itemArt(x.item)}" alt="" /></span><span class="body"><b>${esc(kitDef(x.item as KitId).name)}</b><small>${x.lender ? `from ${esc(x.lender)}` : 'from the armoury'} &middot; ${due(x.dueAt)}</small>${x.overdue ? `<small class="err">Overdue: ${fmt(x.lateFee)} ZP a day until it is back</small>` : ''}</span>${timer(x.dueAt, x.overdue)}<button class="btn ghost sm" type="button" data-a="return:${x.id}"${busy ? ' disabled' : ''}>Return</button></li>`;
    const free = Math.max(0, MAX_LOANS - v!.loans.length);
    return `<div class="vault">
      <div class="vhero${v!.cash < 0 ? ' debt' : ''}">
        <div class="vcoin" aria-hidden="true">ZP</div>
        <div class="vbal"><span class="kh">Bank</span><b>${fmt(v!.cash)}<small>ZP</small></b>${v!.cash < 0 ? '<span class="tag r">You owe from a loan: your next games pay it back</span>' : ''}</div>
        <div class="vday"><span class="kh">Earned today</span><div class="vdbar"><i style="width:${Math.round(frac * 100)}%"></i></div><small><b>${fmt(v!.earnedToday)}</b> of ${fmt(v!.dailyCap)}${frac >= 1 ? ' &middot; capped until tomorrow' : ''}</small></div>
      </div>
      <div class="vearn vearn2">
        <div class="g"><span class="hex"><b>&#9733;</b></span><span><em>Every game</em><b>Share of score</b><small>Each game that passes its replay check (campaign games half)</small></span></div>
        <div class="c"><span class="hex"><b>&#9670;</b></span><span><em>Every game</em><b>Diamonds &rarr; ZP</b><small>1 ZP for every ${DIAMONDS_PER_ZP} diamonds you end a game with over what you started with (campaign games half)</small></span></div>
        <div class="y"><span class="hex"><b>&#9788;</b></span><span><em>Daily</em><b>+${fmt(DAILY_RATION)} <i class="coin">Z</i></b><small>Your first game of the day</small></span></div>
        <div class="b"><span class="hex"><b>&#10070;</b></span><span><em>Rooms</em><b>+${fmt(ROUND_PAY.played)} &middot; +${fmt(ROUND_PAY.escaped)} <i class="coin">Z</i></b><small>A room round, and more if you get out</small></span></div>
      </div>
      <div class="vgrid vgrid2">
        <section class="kpanel">
          <div class="vhead"><span class="kh">Borrowed kit</span><span class="kpips">${Array.from({ length: MAX_LOANS }, (_, k) => `<em class="${k < v!.loans.length ? 'on' : ''}"></em>`).join('')}</span><small>${v!.loans.length} of ${MAX_LOANS}</small></div>
          <ul class="vslots">${v!.loans.map(loanSlot).join('')}${Array.from({ length: free }, () => '<li class="vslot empty"><span>Free loan place</span><a href="#shop" data-a="tab:shop">Borrow from the shop</a></li>').join('')}</ul>
          <p class="fine">Borrow for 1, 3 or 7 days; the fee is paid when you borrow. Give it back any time to free a place. Kept past its due time it costs a late fee for each day started, and after ${LATE_DAYS} days it goes back by itself.</p>
        </section>
        <section class="kpanel">
          <div class="vhead"><span class="kh">Lent out</span><small>${v!.listings.length || 'none'}</small></div>
          ${v!.listings.length ? `<ul class="vslots">${v!.listings.map((x) => `<li class="vslot vslot2 r${rarity(pointsOf(x.item))}"><span class="vimg"><img src="${itemArt(x.item)}" alt="" /></span><span class="body"><b>${esc(kitDef(x.item as KitId).name)}</b><small>${x.status === 'lent' ? `with ${esc(x.borrower ?? 'someone')} &middot; ${due(x.dueAt!)}` : `on the rack at ${x.rate === 100 ? 'the armoury’s price' : `${x.rate}% of the armoury’s price`}`}</small></span>${x.status === 'open' ? `<span class="vstat open">On the rack</span><button class="btn ghost sm" type="button" data-a="unlist:${x.id}"${busy ? ' disabled' : ''}>Take back</button>` : `<span class="vstat out">Out</span>${timer(x.dueAt!)}`}</li>`).join('')}</ul>`
            : '<ul class="vslots"><li class="vslot empty"><span>Nothing on the rack</span><a href="#shop" data-a="tab:shop">Lend kit you own</a></li></ul>'}
          <p class="fine">Lend what you own from the Shop and bank ${Math.round(lenderCut(100))}% of every fee. It comes off your loadouts while it is out.</p>
        </section>
      </div>
      ${topupCard()}
    </div>`;
  }

  /** The stablecoin deposit: packs, paid from the signed-in wallet; a paid transaction is kept until the server has counted it. */
  /** Small amounts first: a first deposit should cost a few hundred naira. */
  const TOPUPS = [0.2, 0.5, 1, 3];
  /** The last error was the wallet being short: MiniPay's Add cash goes beside it. */
  let short = false;
  function topupCard(): string {
    const t = v!.topup;
    if (!t) return '<section class="kpanel vdep soon"><span class="vlock" aria-hidden="true"><i></i></span><div><div class="vhead"><span class="kh">Deposit</span><span class="tag">Coming soon</span></div><p>Buy ZP with a stablecoin (USDT, USDC or USDm), for players who would rather not wait. Earning by playing stays the main way in.</p></div></section>';
    const wallet = !!(window as unknown as { ethereum?: unknown }).ethereum;
    const owed = pendingTx();
    const names = (t.tokens ?? [t]).map((x) => x.symbol), dollars = names.length > 1;
    const label = (n: number) => (dollars ? `$${n}` : `${n} ${esc(t.symbol)}`);
    const zpFor = (n: number) => Math.floor(n * t.rate) * (t.firstBonus ? 2 : 1) + Math.floor((Math.floor(n * t.rate) * (t.deal?.bonus ?? 0)) / 100);
    return `<section class="kpanel vdep"><div class="vhead"><span class="kh">Deposit</span><small>${esc(names.join(' · '))} on Celo</small></div>
      ${t.firstBonus || t.deal ? `<p>${t.firstBonus ? '<span class="tag g">First deposit: double ZP</span> ' : ''}${t.deal ? `<span class="tag g">⚡ ${esc(t.deal.title)}: +${t.deal.bonus}% ZP until ${new Date(t.deal.endsAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</span>` : ''}</p>` : ''}
      ${owed ? `<p class="err">A payment is waiting to be counted.</p><div class="buy"><button class="btn sm" type="button" data-a="topup-retry"${busy ? ' disabled' : ''}>Count my payment</button></div>` : ''}
      <div class="vpacks vpacks2">${TOPUPS.map((n, i) => `<button type="button" class="vpack r${i + 2}" data-a="topup:${n}"${!wallet || busy || owed ? ' disabled' : ''}>${i === TOPUPS.length - 1 ? '<span class="ribbon y">Biggest</span>' : ''}<span class="vstack" aria-hidden="true">${Array.from({ length: i + 1 }, () => '<i class="coin">Z</i>').join('')}</span><b>${fmt(zpFor(n))}</b><small>ZP</small><span class="vprice">${label(n)}</span></button>`).join('')}</div>
      <p class="fine">${fmt(t.rate)} ZP for each ${dollars ? `dollar, paid in ${esc(names.join(', ').replace(/, ([^,]*)$/, ' or $1'))} (whichever your wallet holds)` : esc(t.symbol)}, sent from the wallet you signed in with, plus a network fee of under $0.01. The server checks the payment on the chain before it adds the ZP. ZP is for the armoury and ZP rooms: it cannot be withdrawn.</p>
      ${wallet ? '' : '<p class="muted" style="font-size:14px">Paying needs a wallet in the browser: open the game in MiniPay or a wallet app.</p>'}</section>`;
  }
  const PENDING = 'zp.topup.pending';
  const pendingTx = (): string | null => { try { return localStorage.getItem(PENDING); } catch { return null; } };
  async function count(tx: string): Promise<void> {
    const r = await armouryPost('topup', { tx });
    if (r.view) { take(r.view, true); try { localStorage.removeItem(PENDING); } catch { /* fine */ } msg = `Paid. ${fmt(r.view.credited ?? 0)} ZP added.`; err = ''; }
    else if (/already been counted/.test(r.error ?? '')) { try { localStorage.removeItem(PENDING); } catch { /* fine */ } msg = 'That payment was already counted.'; }
    else err = `${r.error ?? 'The server did not count it yet.'} Your payment is safe: try "Count my payment" again in a moment.`;
  }
  async function topup(n: number): Promise<void> {
    const t = v!.topup!;
    busy = true; err = ''; short = false; msg = 'Checking your wallet…'; draw();
    let m: typeof import('../net/stake') | null = null;
    try {
      m = await import('../net/stake');
      const pay = await m.pickToken(t.tokens ?? [t], Math.round(n * 100)); // the stablecoin the wallet holds enough of
      msg = 'Confirm the payment in your wallet…'; draw();
      const tx = await m.payToken({ token: pay.token, chainId: t.chainId, decimals: pay.decimals, symbol: pay.symbol }, t.treasury, BigInt(Math.round(n * 100)) * 10n ** BigInt(pay.decimals) / 100n);
      try { localStorage.setItem(PENDING, tx); } catch { /* counted now or never shown */ }
      msg = 'Paid. Counting it…'; draw();
      await count(tx);
    } catch (e) {
      short = !!m && e instanceof m.ShortOfFunds;
      err = short ? (e as Error).message : plain(e, 'The payment did not go through. Nothing was spent.'); msg = '';
    }
    busy = false; draw();
  }

  async function act(path: 'buy' | 'borrow' | 'return' | 'lend' | 'unlist' | 'loadout', body: unknown, done: string): Promise<void> {
    busy = true; err = ''; msg = ''; draw();
    const r = await armouryPost(path, body);
    busy = false;
    if (r.view) {
      take(r.view, path !== 'loadout');
      if (path === 'loadout') dirty = false;
      msg = done;
      const item = (body as { item?: string }).item;
      if ((path === 'buy' || path === 'borrow') && item && !item.startsWith('sv.')) {
        const level = item.includes('.') ? (r.view.owned.ups[item as UpId] ?? 1) : 1;
        // the server packed it; an unsaved draft gets the same, so saving it does not take it out again
        if (dirty) draft = { ranked: packNew(draft.ranked, item, level, true), open: packNew(draft.open, item, level, false) };
        reveal = { item, level };
      }
    } else err = r.error ?? 'Failed.';
    draw();
  }

  root.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-a]');
    if (!b || b.tagName === 'SELECT' || !v) return;
    const [k, arg, arg2] = b.dataset.a!.split(':') as [string, string, string | undefined];
    if (k === 'slot') { slot = arg as Slot; draw(); }
    else if (k === 'rvclose') { reveal = null; draw(); }
    else if (k === 'rvup') { reveal = null; tab = 'upgrades'; upw = arg; msg = ''; history.replaceState(null, '', `${location.pathname}${location.search}#upgrades`); draw(); root.scrollIntoView({ block: 'start' }); }
    else if (k === 'gritset' || k === 'upset' || k === 'handset') {
      const l = draft[slot];
      if (k === 'handset') { if (arg === 'pistol') delete l.hand; else l.hand = arg as WeaponKind; }
      else if (k === 'gritset') { const n = Number(arg); if (n) { l.grit = n; l.survivor = l.survivor ?? 'sam'; } else { delete l.grit; if (l.survivor === 'sam') delete l.survivor; } }
      else { const key = arg as UpId, n = Number(arg2); if (n) l.ups[key] = n; else delete l.ups[key]; }
      dirty = true; msg = ''; draw();
    }
    else if (k === 'svgo') { const c = root.querySelector(`#sv-${arg}`); c?.classList.add('open'); c?.querySelector('.svtog')?.setAttribute('aria-expanded', 'true'); c?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
    else if (k === 'svd') { const c = root.querySelector(`#sv-${arg}`); const on = !!c?.classList.toggle('open'); b.setAttribute('aria-expanded', String(on)); }
    else if (k === 'tab') { tab = arg as Tab; msg = ''; err = ''; history.replaceState(null, '', `${location.pathname}${location.search}#${tab}`); draw(); root.scrollIntoView({ block: 'start' }); }
    else if (k === 'group') { group = arg; draw(); }
    else if (k === 'upw') { upw = arg; draw(); }
    else if (k === 'sv') {
      const l = draft[slot], id = arg as SurvivorId;
      if (id === 'sam') { delete l.survivor; delete l.grit; } else { l.survivor = id; l.grit = Math.min(l.grit ?? 0, svLevel(v.owned, id) - 1); if (!l.grit) delete l.grit; }
      dirty = true; msg = ''; draw();
    }
    else if (k === 'kit') {
      const l = draft[slot], id = arg as KitId;
      l.kit = l.kit.includes(id) ? l.kit.filter((x) => x !== id) : [...l.kit, id];
      // what is no longer brought cannot be in hand or upgraded
      const brings = weaponsOf(l);
      if (l.hand && !brings.includes(l.hand)) delete l.hand;
      for (const key of Object.keys(l.ups)) if (!brings.includes(key.split('.')[0] as WeaponKind)) delete l.ups[key as UpId];
      dirty = true; msg = ''; draw();
    } else if (k === 'save') void act('loadout', draft, 'Loadouts saved.');
    else if (k === 'topup') void topup(Number(arg));
    else if (k === 'topup-retry') { const tx = pendingTx(); if (tx) { busy = true; draw(); void count(tx).then(() => { busy = false; draw(); }); } }
    else if (k === 'buy') void act('buy', { item: arg }, 'Bought.');
    else if (k === 'term') { term = Number(arg) as LoanDays; draw(); }
    else if (k === 'lrate') { lendRate[arg as KitId] = Number(arg2) as LendRate; draw(); }
    else if (k === 'borrow') void act('borrow', { item: arg, days: term }, `Borrowed for ${term} day${term > 1 ? 's' : ''}.`);
    else if (k === 'borrowp') void act('borrow', { item: arg, days: term, listing: arg2 }, `Borrowed for ${term} day${term > 1 ? 's' : ''}.`);
    else if (k === 'return') void act('return', { loan: arg }, 'Returned. That loan place is free again.');
    else if (k === 'lend') { if (confirm(`Put your ${kitDef(arg as KitId).name} up for loan? It comes off your loadouts until you take it back.`)) void act('lend', { item: arg, rate: lendRate[arg as KitId] ?? 100 }, 'Up for loan. You are paid each time someone borrows it.'); }
    else if (k === 'unlist') void act('unlist', { listing: arg }, 'Taken back. Add it to a loadout to carry it again.');
  });
  root.addEventListener('change', (e) => {
    const s = e.target as HTMLSelectElement, a = s.dataset.a;
    if (!a) return;
    if (a.startsWith('rate:')) { lendRate[a.slice(5) as KitId] = Number(s.value) as LendRate; draw(); return; }
  });

  void armoury().then((x) => {
    if (!x) { root.innerHTML = '<p class="muted">The armoury is not reachable right now. Try again in a moment.</p>'; return; }
    take(x); draw();
  });
}
