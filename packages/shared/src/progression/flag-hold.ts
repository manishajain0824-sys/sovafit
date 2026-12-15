/**
 * Progression respects open flags (workout-logic audit, PR 5): no weight increase on an exercise that a client's open
 * pain or injury flag cautions (the rows of safety/contraindications.ts). An exercise the rules do not know is held
 * too: unknown is not the same as clear. Decreases are never held. The text is a hint for the coach only.
 */

import { flagHeadline, type ClientFlag } from '../anatomy/flags';
import type { PatternInput } from '../exercises/patterns';
import { exerciseCautions } from '../safety/contraindications';

export type HoldFlag = Pick<ClientFlag, 'region' | 'side' | 'type' | 'status' | 'note' | 'unknownRegion'>;

/** The coach's hint when an increase must be held, else null. Limitations and General flags don't hold; an unknown body part does. */
export function flagHoldHint(exercise: PatternInput, flags: readonly HoldFlag[], clientFirstName: string): string | null {
  const hurt = flags.filter((f) => f.status === 'open' && f.type !== 'limitation');
  const open = hurt.filter((f) => f.region !== null);
  // A body part from a newer catalogue: nothing can be checked against it, so every increase is held.
  const unknownHeld = hurt.some((f) => f.unknownRegion)
    ? `Weight held. An open flag names a body part this version does not know: check this exercise with ${clientFirstName}`
    : null;
  const first = open[0];
  if (!first) return unknownHeld;
  const { checked, cautions } = exerciseCautions(exercise, open);
  // Only a signed-off row may be quoted as a caution; a draft-only match reads as "not checked".
  const cautioned = cautions.find((c) => c.signedOff)?.flag;
  if (cautioned) return `Weight held. Open ${flagHeadline(cautioned)}: check this exercise with ${clientFirstName}`;
  const unsure = cautions[0]?.flag ?? (checked ? null : first);
  return unsure ? `Weight held. Open ${flagHeadline(unsure)} and this exercise is not checked: check it with ${clientFirstName}` : unknownHeld;
}
