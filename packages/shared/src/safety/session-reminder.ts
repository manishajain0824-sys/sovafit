// The coach's reminder during an in-person session (audit PR 4): does this exercise work the same area as an open
// pain or injury flag? Coach only. No reminder does not mean an exercise is suitable.
import type { ClientFlag } from '../anatomy/flags';
import type { PatternInput } from '../exercises/patterns';
import { exerciseCautions } from './contraindications';

export type SessionReminder<F> = { kind: 'same_area' | 'not_checked'; flag: F };

/**
 * One reminder per open pain or injury flag with a body region. `known` is false when the exercise's muscles could not
 * be read: then only a signed-off match is a match, everything else is "not checked". A draft rule's match is too.
 */
export function sessionReminders<F extends Pick<ClientFlag, 'region' | 'type' | 'status'>>(
  exercise: PatternInput,
  flags: readonly F[],
  known = true,
): SessionReminder<F>[] {
  return flags
    .filter((f) => f.status === 'open' && f.region !== null && (f.type === 'pain' || f.type === 'injury'))
    .flatMap((flag): SessionReminder<F>[] => {
      const { checked, cautions } = exerciseCautions(exercise, [flag]);
      if (cautions.some((c) => c.signedOff)) return [{ kind: 'same_area', flag }];
      return cautions.length > 0 || !checked || !known ? [{ kind: 'not_checked', flag }] : [];
    });
}
