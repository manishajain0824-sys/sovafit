// The logging screen opened for a workout this phone holds no open copy of (a reminder or lock-screen card tapped
// after it was finished, a link from another phone). It used to stop at "This workout isn't open on this phone any
// more." (owner, 26 Dec 2026: a dead end right after finishing). Now the screen asks the server what became of the
// workout and goes where the client can carry on. Pure, so every answer is tested.
import type { LogStatus } from '@caltracker/shared';

/** What the server said about the workout: not asked yet, no answer (no signal), or its status (null: no such workout). */
export type MissingLogLookup = { kind: 'loading' } | { kind: 'failed' } | { kind: 'found'; status: LogStatus | null };

/**
 * Where the logging screen goes without an open copy:
 * - `summary`: finished (on this phone, still waiting to upload, or on the server): its summary;
 * - `takeover`: still going somewhere else: the same take-over as Continue (use-start-workout resumeLog);
 * - `leave`: discarded, or no such workout for this client: back where the screen was opened from;
 * - `offline`: the server didn't answer: say so, with Try again and Back to Today;
 * - `wait`: still asking.
 * A workout finished on this phone is never asked about: the server may not have it yet (it would still say
 * "in progress"), and its summary works from the phone's copy.
 */
export function missingLogStep(finishedHere: boolean, lookup: MissingLogLookup): 'summary' | 'takeover' | 'leave' | 'offline' | 'wait' {
  if (finishedHere) return 'summary';
  if (lookup.kind === 'loading') return 'wait';
  if (lookup.kind === 'failed') return 'offline';
  if (lookup.status === 'completed') return 'summary';
  return lookup.status === 'in_progress' ? 'takeover' : 'leave';
}

/**
 * Whether the screen should ask at all. A logging screen that had the workout open and ended it itself (Finish,
 * Discard) is on its way out: its own handler navigates, and a second navigation from here would pop twice or skip
 * the sticker reveal. So it asks only when it opened without a copy, or when the client came back to it later.
 */
export function shouldLookUpMissingLog(opts: { hadCopyHere: boolean; cameBack: boolean }): boolean {
  return !opts.hadCopyHere || opts.cameBack;
}
