import type { TaskName } from '@caltracker/shared';

export type RouteTaskStep = { action: 'start' | 'complete' | 'abandon'; task: TaskName };

/** Progress's section screens (Strength, Body, …): opening one counts as viewing progress, like the Zoo book. */
const isProgressSection = (path: string) => path === '/zoo' || path.startsWith('/progress-detail/');

/** Anywhere in a workout: its plan, its log, and the log's reveal and summary. */
const isWorkoutScreen = (path: string) => path.startsWith('/workout/') || path.startsWith('/log/');

/** The workout's own plan or log (not the reveal or summary after it): reaching one finds today's workout. */
const opensWorkout = (path: string) => /^\/(workout|log)\/[^/]+$/.test(path);

/**
 * Tasks that begin, end or are given up just by reaching a screen. `path` is already scrubbed
 * (e.g. /invite/[token]). Leaving a task's screens without finishing counts as giving up.
 */
export function routeTaskSteps(path: string): RouteTaskStep[] {
  const steps: RouteTaskStep[] = [];
  if (path.startsWith('/invite/')) steps.push({ action: 'start', task: 'join_from_invite' });
  if (path === '/today') steps.push({ action: 'complete', task: 'join_from_invite' });
  if (opensWorkout(path)) steps.push({ action: 'complete', task: 'find_todays_workout' });
  if (path === '/progress') steps.push({ action: 'start', task: 'view_progress' });
  if (isProgressSection(path)) steps.push({ action: 'complete', task: 'view_progress' });
  if (!isWorkoutScreen(path) && path !== '/today' && path !== '/workouts') steps.push({ action: 'abandon', task: 'find_todays_workout' });
  if (path !== '/progress' && !isProgressSection(path)) steps.push({ action: 'abandon', task: 'view_progress' });
  return steps;
}

/** The home tab: an app open that lands here (with no workout in progress) begins looking for today's workout. */
export const HOME_PATH = '/today';

/** Paths seen before the router settles on a real screen (the bare root redirects). */
const unsettled = (path: string | null) => path === null || path === '' || path === '/';

/**
 * Decides when `find_todays_workout` starts: once per app open (cold start or coming back to the foreground), and
 * only when that open lands on Today with no workout in progress. Never on a resume onto a workout log or any other
 * screen, and never just for navigating to Today later. Before 6 Dec 2026 every open started it, so one 61-minute
 * workout (5 Dec) counted 10 abandoned and 13 completed "find today's workout" tasks.
 * Feed it app opens, screen changes and the workout state (null while not known yet); it calls `start` when due.
 */
export class FindTodayGate {
  private pending = false;
  private path: string | null = null;
  private inProgress: boolean | null = null;

  constructor(private readonly start: () => void) {}

  opened(): void {
    this.pending = true;
    this.check();
  }

  screen(path: string): void {
    this.path = path;
    this.check();
  }

  workout(inProgress: boolean | null): void {
    this.inProgress = inProgress;
    this.check();
  }

  private check(): void {
    if (!this.pending || unsettled(this.path)) return;
    if (this.path === HOME_PATH && this.inProgress === null) return; // wait to learn whether a workout is going
    this.pending = false;
    if (this.path === HOME_PATH && this.inProgress === false) this.start();
  }
}

/** Done sets in a workout log (sets with a completion time). */
export function countDoneSets(log: { blocks: { exercises: { sets: { completedAt: string | null }[] }[] }[] }): number {
  let n = 0;
  for (const b of log.blocks) for (const e of b.exercises) for (const s of e.sets) if (s.completedAt !== null) n++;
  return n;
}
