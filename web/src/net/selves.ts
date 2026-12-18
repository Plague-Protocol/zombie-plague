// Your last selves, as the server will have them once it has checked a night: worked out on the device, so a night
// played before the last one was sent (no connection) starts from the ones the server will check it with.
// The same rule as server/src/runs.ts (after a checked night), from what core/replay.ts ChapterEnd records.
// Kept apart from main.ts so a test can hold it against the server (server/test/offline.test.ts).
import type { GameState } from '../../../core/state';
import type { Husk } from '../../../core/types';

/** How a chapter ended, as far as last selves go. */
export interface End { chapter: number; phase: GameState['phase']; lossReason: GameState['lossReason']; pos: { x: number; y: number }; weapon: Husk['weapon']; huskDown: boolean }

export const endOf = (s: GameState): End => ({
  chapter: s.chapter, phase: s.phase, lossReason: s.lossReason, pos: { x: s.player.pos.x, y: s.player.pos.y }, weapon: s.arsenal.weapon, huskDown: s.huskDown,
});

/** Put a checked night's chapter ends into `selves` (by slot): put down, it is gone; caught or out of time, you wait there. */
export function applyEnds(selves: Map<number, Husk | null>, ends: readonly End[], slot: (chapter: number) => number): void {
  for (const e of ends) {
    const k = slot(e.chapter);
    if (e.huskDown) selves.set(k, null);
    if (e.phase === 'lost' && (e.lossReason === 'caught' || e.lossReason === 'time')) selves.set(k, { pos: { ...e.pos }, weapon: e.weapon });
  }
}
