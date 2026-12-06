import type { TaskName } from '@caltracker/shared';

const TASK: TaskName = 'log_workout';

/** The tracker calls the watch uses (TaskTracker from @caltracker/shared). */
interface Tracker {
  start(task: TaskName, variant?: string): void;
  complete(task: TaskName, extra?: { sets_logged?: number }): void;
  abandon(task: TaskName): void;
  isOpen(task: TaskName): boolean;
}

/**
 * `log_workout` from start to every kind of end. The task is tied to the workout log it became (`attached`), so only
 * that workout's end closes it: finished (completed), discarded, or ended any other way (abandoned: a forgotten one
 * finished on open or by the sync, the log dropped or replaced by the sync, the coach taking it over). A long
 * background no longer ends it (TaskTracker keepThroughBackground), so every one of those ends must be reported here,
 * or the task stays open and swallows the next workout's start.
 */
export class WorkoutTaskWatch {
  /** The log the open task belongs to; null before the start has produced one. */
  private logId: string | null = null;
  /** A start asked for and not yet attached to a log (its variant, for a restart in `attached`). */
  private pending: { variant: string | undefined } | null = null;
  /** The log being finished by the client: its end is a completion, not a give-up. */
  private finishingId: string | null = null;

  constructor(private readonly tracker: Tracker) {}

  /** The client asked to start a workout (before its log exists). A workout already being logged keeps its task. */
  started(variant?: string): void {
    this.pending = { variant };
    if (!this.tracker.isOpen(TASK)) this.logId = null;
    this.tracker.start(TASK, variant);
  }

  /** The start produced (or resumed) log `id`. A task still open for a different workout is stale: given up first. */
  attached(id: string): void {
    const p = this.pending;
    this.pending = null;
    if (!p) return;
    if (this.tracker.isOpen(TASK) && this.logId !== null && this.logId !== id) this.tracker.abandon(TASK);
    if (!this.tracker.isOpen(TASK)) this.tracker.start(TASK, p.variant);
    this.logId = id;
  }

  /** The start failed: the task it opened (not yet tied to a log) is given up; a workout already going keeps its own. */
  failed(): void {
    this.pending = null;
    if (this.tracker.isOpen(TASK) && this.logId === null) this.tracker.abandon(TASK);
  }

  /** The client is finishing `id` (null when done): ends reported meanwhile are the finish, not a give-up. */
  finishing(id: string | null): void {
    this.finishingId = id;
  }

  /** Workout `id` stopped being in progress. Ends of any other workout are ignored. */
  ended(id: string, how: 'finished' | 'discarded' | 'other', sets?: number): void {
    if (this.logId !== id) return;
    if (how === 'other' && this.finishingId === id) return;
    if (this.tracker.isOpen(TASK)) {
      if (how === 'finished') this.tracker.complete(TASK, sets === undefined ? undefined : { sets_logged: sets });
      else this.tracker.abandon(TASK);
    }
    this.logId = null;
  }
}

type LogLike = { id: string; status: string };

/** The workout that stopped being in progress when the log changed behind the screen (dropped, replaced, finished). */
export function endedBehindScreen(prev: LogLike | null, next: LogLike | null): string | null {
  if (prev?.status !== 'in_progress') return null;
  return next === null || next.id !== prev.id || next.status !== 'in_progress' ? prev.id : null;
}

/** What the active log tells FindTodayGate: null until the saved workout is read, then whether one is in progress. */
export function gateWorkoutState(ready: boolean, log: { status: string } | null): boolean | null {
  return ready ? log?.status === 'in_progress' : null;
}
