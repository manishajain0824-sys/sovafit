// Android's lock-screen workout card: an ongoing notification worked out from the same plan as the iPhone's Live
// Activity (lock-card-model.ts). Pure (no React, no native): workout-notification.ts posts it with expo-notifications.
//
// The notification shows what the iPhone card shows for the set to do now (the plan's first step without a queued
// ✓, as LockCardCore.swift picks it): the exercise, "Set 2 of 4 · 45 lb × 10", the progress through the exercise and
// the line about the next set. "✓ Log set" queues a tick exactly like the card's ✓; lock-card-bridge.tsx applies it
// through the in-app ✓'s path. No rest timer (the iPhone card has none either).
import type { SetValues } from '@caltracker/shared';
import { currentLockStep, type LockCardPlan, type LockStep, type LockTick } from './lock-card-model';

/** Fixed, so posting again replaces the notification in place. */
export const WORKOUT_NOTIFICATION_ID = 'caltracker.workout';
/** Its own channel: low importance, silent, shown on the lock screen. */
export const WORKOUT_CHANNEL_ID = 'workout';
export const WORKOUT_CHANNEL_NAME = 'Workout in progress';
/** The category with the "✓ Log set" button (only on a set that can be logged without the app). */
export const WORKOUT_CATEGORY_ID = 'workout-log-set';
export const LOG_SET_ACTION_ID = 'log-set';
export const LOG_SET_LABEL = '✓ Log set';

/** What a tap or "✓ Log set" needs, carried in the notification itself. */
export type WorkoutNotificationData = {
  kind: 'workout';
  logId: string;
  /** The set "✓ Log set" logs (and a tap opens on); null on "All sets done" or a pick. */
  setId: string | null;
  /** What "✓ Log set" saves: the pre-fill shown. Null when the set can't be logged from here. */
  values: SetValues | null;
  /** A tap opens the finish sheet ("All sets done"). */
  finish: boolean;
};

export type WorkoutNotification = {
  title: string;
  /** Android's small header text, next to the app name: "Exercise 3 of 6". */
  subtitle: string;
  body: string;
  /** WORKOUT_CATEGORY_ID when "✓ Log set" shows, else null (tapping opens the app). */
  categoryIdentifier: string | null;
  data: WorkoutNotificationData;
};

/** The exercise's sets (or a superset's rounds) as dots: "●●◉○" for set 3 of 4. */
export function progressDots(step: LockStep): string {
  return step.segments.map((s) => (s === 'done' ? '●' : s === 'current' ? '◉' : '○')).join('');
}

function stepNotification(plan: LockCardPlan, step: LockStep): WorkoutNotification {
  const exercise = step.tag ? `${step.tag} · ${step.exercise}` : step.exercise;
  const numbers = step.amount.join(' ');
  const first = [step.setLine, numbers].filter((p): p is string => !!p).join(' · ');
  const lines: string[] = [];
  if (step.action === 'choose') lines.push('Choose an exercise in the app');
  else {
    if (first) lines.push(first);
    if (step.action === 'open') lines.push('Enter the numbers in the app');
  }
  const dots = progressDots(step);
  if (dots) lines.push(dots);
  if (step.next) lines.push([step.next.prefix, step.next.tag, step.next.text].filter((p): p is string => !!p).join(' '));
  const canLog = step.action === 'tick' && step.setId !== null && step.values !== null;
  return {
    title: exercise,
    subtitle: step.header ? `${plan.workout} · ${step.header}` : plan.workout,
    body: lines.join('\n'),
    categoryIdentifier: canLog ? WORKOUT_CATEGORY_ID : null,
    data: { kind: 'workout', logId: plan.logId, setId: step.setId, values: canLog ? step.values : null, finish: false },
  };
}

/** The notification for now: the plan's first step without a queued ✓, else "All sets done". */
export function workoutNotification(plan: LockCardPlan, ticks: readonly LockTick[]): WorkoutNotification {
  const step = currentLockStep(plan, ticks);
  if (step) return stepNotification(plan, step);
  return {
    title: plan.done.title,
    subtitle: plan.workout,
    body: `${plan.done.line}\nTap to finish`,
    categoryIdentifier: null,
    data: { kind: 'workout', logId: plan.logId, setId: null, values: null, finish: true },
  };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The notification's data as it comes back from Android; null when it isn't ours or is unreadable. */
export function workoutDataOf(raw: unknown): WorkoutNotificationData | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (o.kind !== 'workout' || typeof o.logId !== 'string' || !o.logId) return null;
  const v = typeof o.values === 'object' && o.values !== null ? (o.values as Record<string, unknown>) : null;
  return {
    kind: 'workout',
    logId: o.logId,
    setId: typeof o.setId === 'string' && o.setId ? o.setId : null,
    values: v ? { reps: num(v.reps), weightKg: num(v.weightKg), durationS: num(v.durationS), distanceM: num(v.distanceM) } : null,
    finish: o.finish === true,
  };
}

/** "✓ Log set" pressed: the tick it queues (null when that notification had nothing to log). */
export function tickFromAction(data: WorkoutNotificationData, at: Date, id: string): LockTick | null {
  if (!data.setId || !data.values) return null;
  return { id, logId: data.logId, setId: data.setId, values: data.values, at: at.toISOString() };
}

/** The queue with a tick added; a second press for a set already queued (a double tap) is dropped. */
export function queueTick(queue: readonly LockTick[], tick: LockTick): LockTick[] {
  if (queue.some((t) => t.logId === tick.logId && t.setId === tick.setId)) return [...queue];
  return [...queue, tick];
}

/** Where a tap opens: the logging screen on that set, or its finish sheet (the iPhone card's links). */
export function openTarget(data: WorkoutNotificationData): { pathname: '/log/[id]'; params: Record<string, string> } {
  const params: Record<string, string> = { id: data.logId };
  if (data.finish) params.finish = '1';
  else if (data.setId) params.set = data.setId;
  return { pathname: '/log/[id]', params };
}
