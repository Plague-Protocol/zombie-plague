// The Ready screen: between choosing a run and the run itself, what you are taking in, big enough to see. Your survivor,
// every weapon you bring (the one in hand marked: tap another to start with it), its upgrades, your gear; and what you
// own but left behind, a tap away from packing. Then START RUN. Changes are saved to the account (and this device, where
// the game reads them as the run starts). Signed-in players only: a guest has the standard kit and nothing to choose.
import { ALL_WEAPONS, kitDef, loadoutPoints, RANKED_POINTS, ROSTER, UPGRADE_NAMES, upgradable, weaponsOf, type KitId, type Loadout, type Owned, type UpId } from '../../../core/armoury';
import { SURVIVORS, type SurvivorId } from '../../../core/survivors';
import { UPGRADE_MAX } from '../../../core/config';
import type { UpgradeKind, WeaponKind } from '../../../core/types';
import { account, armouryPost, esc, ITEM_NAMES, itemArt, keepImages } from './kit';

type Slot = 'ranked' | 'open';
interface Cached { address: string; loadouts: Record<Slot, Loadout>; carry?: Record<Slot, string[]>; loans?: Array<{ item: string }>; owned?: Owned }

const isWeapon = (id: string): id is WeaponKind => (ALL_WEAPONS as readonly string[]).includes(id);
const clone = (l: Loadout): Loadout => ({ ...l, kit: [...l.kit], ups: { ...l.ups } });

function cached(): Cached | null {
  const me = account();
  try {
    const a = JSON.parse(localStorage.getItem('zp.armoury') ?? 'null') as Cached | null;
    return me && a && a.address === me.address ? a : null;
  } catch { return null; }
}

/** Whether a run should pass through the Ready screen first: signed in, past the guided first run, with a loadout here. */
export function wantsReady(): boolean {
  try { if (localStorage.getItem('zp.trained') !== '1') return false; } catch { return false; }
  return cached() !== null;
}

/** Show the Ready screen; `start` is called (from the START RUN tap) to begin the run. */
export function openReady(slot: Slot, title: string, sub: string, start: () => void): void {
  const a = cached();
  if (!a) { start(); return; }
  const loadouts = { ranked: clone(a.loadouts.ranked), open: clone(a.loadouts.open) };
  const owned: Owned = a.owned ?? { kit: [], ups: {} };
  const borrowed = (a.loans ?? []).map((x) => x.item);
  const mine = (id: string) => owned.kit.includes(id as KitId) || borrowed.includes(id);
  let note = '', saving = false;

  const el = document.createElement('div');
  el.className = 'ready';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Ready');
  document.body.appendChild(el);
  document.documentElement.classList.add('ready-open');

  const close = () => { el.remove(); document.documentElement.classList.remove('ready-open'); };

  /** The upgrade levels owned for a weapon, and those switched on in this loadout. */
  const ups = (l: Loadout, w: WeaponKind) => upgradable(w).map((u) => ({ u, own: owned.ups[`${w}.${u}` as UpId] ?? 0, on: l.ups[`${w}.${u}` as UpId] ?? 0 }));

  // the circled plus and minus on a weapon's corner: take it in, leave it out
  const MINUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><path d="M7 12h10"/></svg>';
  const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5"/><path d="M7 12h10M12 7v10"/></svg>';

  function draw(): void {
    const l = loadouts[slot], hand = l.hand ?? 'pistol', brings = weaponsOf(l);
    const left = owned.kit.concat(borrowed as KitId[]).filter((id, i, all) => all.indexOf(id) === i && isWeapon(id) && !l.kit.includes(id));
    const gear = l.kit.filter((id) => !isWeapon(id));
    const pts = loadoutPoints(l);
    const sv = (l.survivor ?? 'sam') as SurvivorId;
    const card = (w: WeaponKind) => {
      const u = ups(l, w), on = w === hand;
      const offUps = u.some((x) => x.own > x.on);
      const pips = u.map((x) => `<span class="rpu" title="${esc(UPGRADE_NAMES[x.u as UpgradeKind])}">${Array.from({ length: UPGRADE_MAX[x.u as UpgradeKind] }, (_, k) => `<i class="${k < x.on ? 'on' : k < x.own ? 'off' : ''}"></i>`).join('')}</span>`).join('');
      return `<div class="rw${on ? ' hand' : ''}"><button type="button" class="rwb" data-r="hand:${w}" aria-pressed="${on}">
          ${on ? '<span class="rhand">In hand</span>' : '<span class="rtap">Tap to hold</span>'}
          <img src="${itemArt(w)}" alt="" /><b>${esc(ITEM_NAMES[w] ?? w)}</b>${u.length ? `<span class="rpus">${pips}</span>` : ''}</button>
        ${offUps ? `<button type="button" class="rups" data-r="ups:${w}">Switch on your upgrades</button>` : ''}
        ${l.kit.includes(w as KitId) ? `<button type="button" class="rcirc rdrop" data-r="drop:${w}" aria-label="Remove the ${esc(ITEM_NAMES[w] ?? w)} from your pack" title="Remove from pack">${MINUS}</button>` : '<span class="ralways">Always carried</span>'}</div>`;
    };
    keepImages(el, `<div class="rpanel">
      <header><span class="rtitle">${esc(title)}</span><small>${esc(sub)}</small><button type="button" class="rx" data-r="back" aria-label="Back">&#10005;</button></header>
      <h2>What you are taking in</h2>
      <div class="rsv"><img src="/survivors/${sv}.webp" alt="" width="60" height="72" /><span><b>${esc(SURVIVORS[sv].name)}</b><small>${esc(ROSTER[sv].perk)}${l.grit ? ` &middot; perk Lv ${l.grit}` : ''}</small></span>
        ${slot === 'ranked' ? `<span class="rpts${pts > RANKED_POINTS ? ' over' : ''}"><b>${pts}</b>/${RANKED_POINTS}<small>points</small></span>` : ''}</div>
      <div class="rh">Weapons <small>SWAP (or Q) changes weapons in a game</small></div>
      <div class="rws">${brings.map(card).join('')}</div>
      ${left.length ? `<div class="rh warn">Yours, but not packed <small>tap to take it in</small></div>
        <div class="rws rleft">${left.map((w) => `<div class="rw"><button type="button" class="rwb" data-r="pack:${w}" aria-label="Pack the ${esc(ITEM_NAMES[w] ?? w)}" title="Pack it"><img src="${itemArt(w)}" alt="" /><b>${esc(ITEM_NAMES[w] ?? w)}</b></button><span class="rcirc radd" aria-hidden="true">${PLUS}</span></div>`).join('')}</div>` : ''}
      ${gear.length ? `<div class="rh">Gear and supplies</div><div class="rgear">${gear.map((id) => `<span><img src="${itemArt(id)}" alt="" />${esc(ITEM_NAMES[id] ?? id)}</span>`).join('')}</div>` : ''}
      ${slot === 'ranked' && pts > RANKED_POINTS ? `<p class="rnote">Over the ${RANKED_POINTS} ranked points: this game would not count. Change your loadout first.</p>` : ''}
      ${note ? `<p class="rnote">${esc(note)}</p>` : ''}
      <div class="rgo"><a class="linkish" href="/armoury#loadout" data-r="loadout">Change loadout</a><button type="button" class="btn red rstart" data-r="start"${saving ? ' disabled' : ''}>Start game</button></div>
    </div>`);
  }

  function save(): void {
    // this device first (the game reads it as the run starts), then the account
    try {
      const a2 = cached();
      if (a2) {
        const names = (l: Loadout) => ['pistol', 'baton', ...l.kit].map((k) => ITEM_NAMES[k] ?? k);
        localStorage.setItem('zp.armoury', JSON.stringify({ ...a2, loadouts, carry: { ranked: names(loadouts.ranked), open: names(loadouts.open) } }));
      }
    } catch { /* the account still has it */ }
    saving = true; draw();
    void armouryPost('loadout', loadouts).then((r) => { saving = false; if (r.error) note = `Not saved to your account: ${r.error}`; draw(); });
  }

  el.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-r]');
    if (!b) return;
    const [k, arg] = b.dataset.r!.split(':') as [string, string];
    const l = loadouts[slot];
    note = '';
    if (k === 'back') close();
    else if (k === 'loadout') close(); // the link itself goes to the armoury
    else if (k === 'start') { close(); start(); }
    else if (k === 'hand') {
      if (arg === 'pistol') delete l.hand; else l.hand = arg as WeaponKind;
      save();
    } else if (k === 'drop') {
      // out of the pack: its upgrades go with it, and the pistol is in hand if it was
      const w = arg as KitId & WeaponKind, next = clone(l);
      next.kit = next.kit.filter((x) => x !== w);
      for (const key of Object.keys(next.ups)) if (key.startsWith(`${w}.`)) delete next.ups[key as UpId];
      if (next.hand === w) delete next.hand;
      loadouts[slot] = next;
      save();
    } else if (k === 'pack') {
      const w = arg as KitId & WeaponKind;
      if (!mine(w)) return;
      const next = clone(l);
      next.kit.push(w);
      next.hand = w;
      if (slot === 'ranked' && loadoutPoints(next) > RANKED_POINTS) { note = `No room in the ${RANKED_POINTS} ranked points for the ${kitDef(w).name}. Change your loadout to make room.`; draw(); return; }
      // the campaign has no budget: bring its upgrades too
      if (slot === 'open') for (const x of ups(next, w)) if (x.own) next.ups[`${w}.${x.u}` as UpId] = x.own;
      loadouts[slot] = next;
      save();
    } else if (k === 'ups') {
      const w = arg as WeaponKind, next = clone(l);
      // level by level, as far as the ranked budget allows (the campaign takes them all)
      let added = 0;
      for (const x of ups(next, w)) {
        for (let n = x.on + 1; n <= x.own; n++) {
          const key = `${w}.${x.u}` as UpId, was = next.ups[key];
          next.ups[key] = n;
          if (slot === 'ranked' && loadoutPoints(next) > RANKED_POINTS) { if (was) next.ups[key] = was; else delete next.ups[key]; break; }
          added++;
        }
      }
      if (!added) { note = `No room in the ${RANKED_POINTS} ranked points for more upgrades. Change your loadout to make room.`; draw(); return; }
      loadouts[slot] = next;
      save();
    }
  });
  draw();
  el.querySelector<HTMLButtonElement>('.rstart')?.focus();
}

