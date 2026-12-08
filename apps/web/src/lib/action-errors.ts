import { errorMessage, type ErrorCode } from '@caltracker/shared';

/**
 * A page loaded before a deploy still holds the old server action ids. After the deploy the server doesn't know
 * them, so nothing reaches the database and only a reload (which fetches the new ids) helps.
 *
 * Next 16 answers such a call with status 409, `x-nextjs-action-not-found: 1` and the text "Server Action
 * unavailable.", and the browser throws an UnrecognizedActionError: `Server Action "<id>" was not found on the
 * server.` If a proxy drops that header, the browser throws a plain Error with the response text instead. Older Next
 * versions said "Failed to find Server Action". The name check covers Next's own error class without importing
 * Next internals.
 */
const STALE_TEXT = /Server Action "[^"]*" was not found on the server|Server Action unavailable|Failed to find Server Action/i;

export const STALE_DEPLOY_MESSAGE = errorMessage('stale_deploy');

export function isStaleDeployError(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  return e.name === 'UnrecognizedActionError' || STALE_TEXT.test(e.message);
}

/** The message for a failed save: the reload prompt after a deploy, otherwise `fallback`. */
export const failureMessage = (e: unknown, fallback: string): string =>
  isStaleDeployError(e) ? STALE_DEPLOY_MESSAGE : fallback;

/** The code for a failed save: `stale_deploy` after a deploy, otherwise `fallback`. */
export const failureCode = (e: unknown, fallback: ErrorCode): ErrorCode => (isStaleDeployError(e) ? 'stale_deploy' : fallback);

/** Thrown by optimistic saves when the server refused with a code, so the catch can show that code's message. */
export class ActionRefusedError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode) {
    super(code);
    this.name = 'ActionRefusedError';
    this.code = code;
  }
}

/**
 * The code for a save_workout check violation (23514). Its text can name rows, so only a code goes back; a refused
 * substitute set (workout_substitutes_sets_check) points the coach at the substitutes instead of the whole workout.
 */
export const workoutCheckCode = (message: string | undefined): ErrorCode =>
  /workout_substitutes_sets_check/.test(message ?? '') ? 'workout_substitute_invalid' : 'workout_invalid';

/**
 * The coach-facing reason for a save_workout check violation (23514), picked from the database's own rule (its
 * constraint name or raised text) and worded here, so nothing from the database or the workout reaches the screen.
 * Null when the rule is not known: the screen then keeps the general message.
 */
const WORKOUT_REASONS: readonly [RegExp, string][] = [
  [/workout_substitutes_sets_check/i, "A substitute has a set that can't be saved. Check each substitute's sets: a warm-up can't be to failure."],
  [/workout_sets_failure_not_warmup|Only drop sets can be "to failure"/i, "A warm-up set can't be marked to failure. Change its type or clear the failure mark."],
  [/workout_blocks_section_name_length/i, 'A section name must be 1 to 40 characters.'],
  [/workout_blocks_section_pair/i, 'A section needs a name. Name it or take it out of the section.'],
  [/workout_sets_target_level_range/i, 'A level target must be between 0 and 100.'],
  [/Add at least one exercise/i, 'Add at least one exercise before saving.'],
  [/straight-sets block has exactly one exercise/i, 'A straight-sets section holds exactly one exercise.'],
  [/superset needs at least two/i, 'A superset needs at least two exercises.'],
  [/pick-one group needs 2 to 5/i, 'A pick-one group needs 2 to 5 exercises.'],
  [/pick-one group's exercises can't have substitutes/i, "Exercises in a pick-one group can't have substitutes."],
  [/Unknown section/i, "One section isn't a type that can be saved. Remove it and add it again."],
  [/Every exercise needs at least one set/i, 'Every exercise needs at least one set.'],
  [/drop set must follow a normal or warm-up set/i, 'A drop set must come right after a normal or warm-up set.'],
  [/at most 3 substitutes/i, 'An exercise can have at most 3 substitutes.'],
  [/substitute needs 1 to 20 sets/i, 'Every substitute needs 1 to 20 sets.'],
  [/substitute must be a different exercise/i, 'A substitute must be a different exercise from the one it replaces.'],
  [/appears twice|belongs to another workout/i, 'This page is out of date with the saved workout. Copy anything you need, reload, then try again.'],
];

export function workoutCheckReason(message: string | undefined): string | null {
  const text = message ?? '';
  for (const [rule, reason] of WORKOUT_REASONS) if (rule.test(text)) return reason;
  return null;
}

/** What a refused save returns: the code plus, when the rule is known, its reason. */
export function workoutCheckFailure(message: string | undefined): { code: ErrorCode; reason?: string } {
  const reason = workoutCheckReason(message);
  return { code: workoutCheckCode(message), ...(reason ? { reason } : {}) };
}
