// The survivors a player can be (names kept generic: Port Halden is nowhere in particular; ids are stable, names may change): one body, eight faces, each with one perk that grows with its level (0..3). A ranked
// loadout pays a point per level, so the budget everyone shares still holds. The game takes only this; names to show,
// prices and stories are in core/armoury.ts.
import type { Arsenal } from './types';

export type SurvivorId = 'sam' | 'ama' | 'kola' | 'zara' | 'rook' | 'vex' | 'tayo' | 'mimi';
/** What a perk changes (fractions, except funds and bottles, which are counts). */
export type PerkKind = 'reload' | 'search' | 'bite' | 'speed' | 'quiet' | 'melee' | 'funds' | 'bottles';
export interface Perks { reload?: number; search?: number; bite?: number; speed?: number; quiet?: number; melee?: number; sight?: number }

/** The four things a survivor is good at. Everyone has some of each (TRAIT_TOTAL points, at most TRAIT_MAX in one),
 *  so they differ in shape, not in strength; the perk then grows one of them with its level. */
export type Trait = 'fight' | 'stealth' | 'survive' | 'supply';
export const TRAITS: readonly Trait[] = ['fight', 'stealth', 'survive', 'supply'];
export const TRAIT_TOTAL = 8;
export const TRAIT_MAX = 3;
/** Which trait a perk belongs to. */
export const TRAIT_OF: Record<PerkKind, Trait> = { reload: 'fight', melee: 'fight', quiet: 'stealth', bite: 'survive', speed: 'survive', search: 'supply', funds: 'supply', bottles: 'supply' };
/** What one point of a trait does in a night. Fight: reloads quicker and blows land harder. Stealth: gunfire carries
 *  less, and they have to be nearer to see you. Survive: a bite takes less of the clock, and you are a touch quicker.
 *  Supply: houses searched quicker, and a few more diamonds to start. */
export const TRAIT_STEP = {
  fight: { reload: 0.03, melee: 0.03 },
  stealth: { quiet: 0.04, sight: 0.025 },
  survive: { bite: 0.03, speed: 0.01 },
  supply: { search: 0.04, funds: 5 },
} as const;

type Points = readonly [fight: number, stealth: number, survive: number, supply: number];
export const SURVIVORS: Record<SurvivorId, { name: string; skin: string; perk: PerkKind; at: readonly [number, number, number, number]; traits: Points }> = {
  sam: { name: 'Sam', skin: 'humanMaleA', perk: 'reload', at: [0, 0.08, 0.16, 0.24], traits: [3, 1, 2, 2] }, // the classic hero: no perk yet at level 0
  ama: { name: 'Abigail', skin: 'humanFemaleA', perk: 'search', at: [0.1, 0.2, 0.3, 0.4], traits: [1, 2, 2, 3] },
  kola: { name: 'Cole', skin: 'survivorMaleB', perk: 'bite', at: [0.08, 0.16, 0.24, 0.32], traits: [2, 1, 3, 2] },
  zara: { name: 'Zara', skin: 'survivorFemaleA', perk: 'speed', at: [0.03, 0.06, 0.09, 0.12], traits: [1, 2, 3, 2] },
  rook: { name: 'Rook', skin: 'criminalMaleA', perk: 'quiet', at: [0.1, 0.2, 0.3, 0.4], traits: [2, 3, 1, 2] },
  vex: { name: 'Vex', skin: 'cyborgFemaleA', perk: 'melee', at: [0.08, 0.16, 0.24, 0.32], traits: [3, 2, 2, 1] },
  tayo: { name: 'Mikey', skin: 'skaterMaleA', perk: 'funds', at: [15, 30, 45, 60], traits: [2, 1, 2, 3] },
  mimi: { name: 'Mimi', skin: 'skaterFemaleA', perk: 'bottles', at: [1, 2, 3, 4], traits: [2, 2, 1, 3] },
};
/** A survivor's points in a trait. */
export const traitOf = (id: SurvivorId, t: Trait): number => SURVIVORS[id].traits[TRAITS.indexOf(t)]!;
export const MAX_GRIT = 3;
export const isSurvivor = (id: unknown): id is SurvivorId => typeof id === 'string' && id in SURVIVORS;

/** What a survivor brings to a night at a perk level: their traits, with the perk on top. Funds and bottles are counts. */
export function survivorPerks(id: SurvivorId, grit: number): { perks: Perks; funds: number; bottles: number } {
  const sv = SURVIVORS[id], v = sv.at[Math.max(0, Math.min(MAX_GRIT, grit))]!;
  const perks: Perks = {};
  let funds = 0, bottles = 0;
  TRAITS.forEach((t, i) => {
    const n = sv.traits[i]!;
    for (const [k, step] of Object.entries(TRAIT_STEP[t])) {
      if (k === 'funds') funds += step * n;
      else perks[k as keyof Perks] = (perks[k as keyof Perks] ?? 0) + step * n;
    }
  });
  if (sv.perk === 'funds') funds += v;
  else if (sv.perk === 'bottles') bottles += v;
  else perks[sv.perk] = (perks[sv.perk] ?? 0) + v;
  return { perks, funds, bottles };
}

/** Give a night's arsenal the survivor at a perk level; returns the funds (a survivor may add to them). */
export function applySurvivor(a: Arsenal, funds: number, id: SurvivorId, grit: number): number {
  const got = survivorPerks(id, grit);
  a.perks = got.perks;
  a.bottles += got.bottles;
  return funds + got.funds;
}
