// The logging screen for a workout this phone holds no open copy of: a reminder or lock-screen card tapped after it
// was finished, a link from another phone, or a workout that ended behind the open screen (left for 3 hours and
// finished by the app itself, or finished on another phone). It used to stop at "This workout isn't open on this
// phone any more." (owner, 26 Dec 2026: a dead end right after finishing). Now the screen asks the server what became
// of the workout and goes where the client can carry on. Pure (the screen only carries out what these say), so every
// answer is tested.
import type { LogStatus } from '@caltracker/shared';

/**
 * What the server said about the workout: not asked yet, no answer (no signal), its status (null: no such workout),
 * or `held`: a take-over answered with this workout and it still isn't open here (someone else is logging it).
 */
export type MissingLogLookup = { kind: 'loading' } | { kind: 'failed' } | { kind: 'held' } | { kind: 'found'; status: LogStatus | null };

/** How the workout ended on this phone, when it did: no need to ask the server then. */
export type EndedHere = 'finished' | 'discarded' | null;

type Doc = { id: string; status: LogStatus };

/**
 * What this phone itself knows about the end of workout `id`: its copy is finished or discarded (the screen's own
 * `local`), it is the workout last finished here, or it waits to upload as finished.
 */
export function endedHere(id: string | undefined, known: { local: Doc | null; finishedLog: Doc | null; pending: readonly Doc[] }): EndedHere {
  if (!id) return null;
  if (known.local?.id === id && known.local.status === 'completed') return 'finished';
  if (known.finishedLog?.id === id) return 'finished';
  if (known.pending.some((p) => p.id === id && p.status === 'completed')) return 'finished';
  return known.local?.id === id && known.local.status === 'discarded' ? 'discarded' : null;
}

export type MissingLogStep = 'summary' | 'takeover' | 'elsewhere' | 'leave' | 'offline' | 'wait';

/**
 * Where the logging screen goes without an open copy:
 * - `summary`: finished (on this phone, still waiting to upload, or on the server): its summary;
 * - `takeover`: still going somewhere else, and the client just opened this screen for it (a reminder, a link): the
 *   same take-over as Continue (use-start-workout resumeLog);
 * - `elsewhere`: still going somewhere else, but this screen had it open and lost it (another phone took it over):
 *   it says so and never takes it back by itself, or two phones would pull it from each other;
 * - `leave`: discarded, or no such workout for this client: back where the screen was opened from;
 * - `offline`: the server didn't answer: say so, with Try again and Back to Today;
 * - `wait`: still asking; or the screen lies under another one (a chat opened over it): it does nothing until the
 *   client is back on it, because a navigation from there would move the screen on top.
 * A workout finished on this phone is never asked about: the server may not have it yet (it would still say
 * "in progress"), and its summary works from the phone's copy.
 */
export function missingLogStep(here: { ended: EndedHere; hadCopyHere: boolean; focused: boolean }, lookup: MissingLogLookup): MissingLogStep {
  if (!here.focused) return 'wait';
  if (here.ended === 'finished') return 'summary';
  if (here.ended === 'discarded') return 'leave';
  if (lookup.kind === 'loading') return 'wait';
  if (lookup.kind === 'failed') return 'offline';
  if (lookup.kind === 'held') return 'elsewhere';
  if (lookup.status === 'completed') return 'summary';
  if (lookup.status === 'in_progress') return here.hadCopyHere ? 'elsewhere' : 'takeover';
  return 'leave';
}

/**
 * Whether the screen should look at all once its workout is no longer open here. Only a screen whose own Finish or
 * Discard is leaving right now stays out of the way: its handler navigates (the sticker reveal, back), and a second
 * navigation from here would pop twice or skip the reveal. Everything else is looked at, also a screen that had the
 * workout open the whole time: left for 3 hours the app finishes it by itself, and another phone can finish it.
 */
export function shouldLookUpMissingLog(opts: { leavingHere: boolean }): boolean {
  return !opts.leavingHere;
}

/** How long the server is asked before the screen says "no signal" (a hanging request must never leave only a spinner). */
export const MISSING_LOG_LOOKUP_MS = 10_000;

/** The navigation the screen offers; `toLogger` goes to another workout's one logging screen (never a second one). */
export type MissingLogNav = {
  back: () => void;
  toSummary: () => void;
  toLogger: (id: string) => void;
  /** Continue's take-over; resolves with the workout now open on this phone. */
  takeOver: () => Promise<{ id: string }>;
  /** The id a failed take-over says it has just finished instead (forgotten for too long), else null. */
  finishedBy: (error: unknown) => string | null;
  /** No answer: show the "no signal" card. */
  failed: () => void;
  /**
   * The take-over answered with this very workout, and the screen is still waiting (it cancels as soon as the pages
   * show): the coach still holds it. Show the "not open on this phone" card, never a spinner with no Back.
   */
  notOpened: () => void;
};

/**
 * Carries out a step for workout `id`. Returns a cancel function: after it, a take-over still on its way navigates
 * nowhere (the screen went away or the answer changed).
 */
export function actOnMissingLog(step: MissingLogStep, id: string | undefined, nav: MissingLogNav): () => void {
  if (step === 'wait' || step === 'offline' || step === 'elsewhere') return () => undefined;
  if (step === 'leave' || !id) {
    nav.back();
    return () => undefined;
  }
  if (step === 'summary') {
    nav.toSummary();
    return () => undefined;
  }
  let alive = true;
  nav.takeOver().then(
    (open) => {
      if (!alive) return;
      // Another workout was open instead: its own screen. This one: its pages show by themselves when this phone
      // holds it now (the screen has cancelled by then); still waiting means someone else holds it.
      if (open.id !== id) nav.toLogger(open.id);
      else nav.notOpened();
    },
    (e: unknown) => {
      if (!alive) return;
      // The take-over itself just finished it: its summary. Else no signal, or it ended elsewhere meanwhile.
      if (nav.finishedBy(e) === id) nav.toSummary();
      else nav.failed();
    },
  );
  return () => {
    alive = false;
  };
}
