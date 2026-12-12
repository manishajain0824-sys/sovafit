import { regionKey, regionSideName, type RegionSide } from '@caltracker/shared';

// The tap targets and flag pins live in packages/shared (anatomy/map.ts) so the client app uses the same ones.
export { flagNumbersOn, flagPins, mapTargets, regionKey } from '@caltracker/shared';
export type { MapPin, MapTarget, RegionSide } from '@caltracker/shared';

/**
 * What the body map shows per region: possibly over-active, possibly under-active, normal, or not marked. Every state
 * has a second cue besides colour (UI rules §2.7): solid red, blue hatching, green with an outline and a tick, grey.
 * The Planner's Muscle Coverage adds covered (green, outline and tick) and missing (red); the Planner's lists are the second cue.
 */
export type MuscleState = 'over' | 'under' | 'normal' | 'unmarked' | 'covered' | 'missing';

/** Keyed `${id}.L` / `${id}.R` (the client's own sides), or `${id}` for a one-piece region (abs) or both sides. */
export type RegionStates = Partial<Record<string, MuscleState>>;

/** A region's state on one side: its sided key first, then the whole region, else unmarked. */
export function stateOf(states: RegionStates | undefined, id: string, side: RegionSide): MuscleState {
  if (!states) return 'unmarked';
  return states[regionKey(id, side)] ?? states[id] ?? 'unmarked';
}

export type Paint = {
  /** Which fill: a token colour, or the hatching pattern for under. */
  fill: 'over' | 'under' | 'normal' | 'unmarked' | 'covered' | 'missing';
  /** Normal: a dark green outline and a tick on top. */
  outline: boolean;
  tick: boolean;
  /** Words for screen readers and the legend ('' for unmarked). */
  words: string;
};

export function paintFor(state: MuscleState): Paint {
  switch (state) {
    case 'over':
      return { fill: 'over', outline: false, tick: false, words: 'possibly overactive' };
    case 'under':
      return { fill: 'under', outline: false, tick: false, words: 'possibly underactive' };
    case 'normal':
      return { fill: 'normal', outline: true, tick: true, words: 'normal' };
    case 'covered':
      return { fill: 'covered', outline: true, tick: true, words: 'covered' };
    case 'missing':
      return { fill: 'missing', outline: false, tick: false, words: 'missing' };
    default:
      return { fill: 'unmarked', outline: false, tick: false, words: '' };
  }
}

/** "Left glute medius, possibly underactive, flag 2". */
export function regionLabel(id: string, side: RegionSide, state: MuscleState, flagNumbers: readonly number[] = []): string {
  const parts = [regionSideName(id, side)];
  const words = paintFor(state).words;
  if (words) parts.push(words);
  if (flagNumbers.length) parts.push(flagNumbers.length === 1 ? `flag ${flagNumbers[0]}` : `flags ${flagNumbers.join(', ')}`);
  return parts.join(', ');
}
