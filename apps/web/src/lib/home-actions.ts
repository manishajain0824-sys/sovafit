import { swapStatusNote, workoutSwap, type TodayRow } from '@caltracker/shared';
import type { ClientLiveLog } from './home-live';

/** Filled for something to start or carry on, outlined to watch, light to look back. */
export type ActionStyle = 'filled' | 'outlined' | 'light';
export type TodayAction = { label: 'Log session' | 'Continue' | 'Watch' | 'Watch live' | 'View'; href: string; style: ActionStyle };
export type TodayPill = { label: string; tone: 'idle' | 'live' | 'done' | 'info' };

/**
 * The one button on a Today row, chosen by the workout's state: log the session when nobody has started, continue the
 * coach's own session, watch the client's live, view the finished log. Message, Assign and Open client sit in "⋯".
 * `live` is a different workout the client has in progress (liveLogByClient): starting this one would be refused
 * (one workout at a time), so the row offers that one instead: Continue when it's the coach's own session in person,
 * else Watch live.
 */
export function todayAction(row: TodayRow, coachId: string, live?: ClientLiveLog): TodayAction {
  const client = row.client.id;
  const session = `/clients/${client}/log/${row.workout.id}`;
  switch (row.status.kind) {
    case 'not_started': {
      if (live) return liveAction(client, live, coachId);
      // Swapped for a workout the client did (Swap today's workout): view that log. A swap not done yet keeps Log
      // session (the coach may still train them in person).
      const swapLog = workoutSwap(row.workout)?.logId;
      if (swapLog) return { label: 'View', href: `/clients/${client}/logs/${swapLog}`, style: 'light' };
      return { label: 'Log session', href: session, style: 'filled' };
    }
    case 'training':
      if (row.status.loggedBy === coachId) return { label: 'Continue', href: session, style: 'filled' };
      return { label: 'Watch', href: `/clients/${client}/logs/${row.status.logId}`, style: 'outlined' };
    case 'done':
      return { label: 'View', href: `/clients/${client}/logs/${row.status.logId}`, style: 'light' };
  }
}

/**
 * A client's workout in progress: Continue (the logger) when it is the coach's own session in person on a planned
 * workout, else Watch live. Home's Today rows and the client Overview's Today card both use this.
 */
export function liveAction(clientId: string, live: ClientLiveLog, coachId: string): TodayAction {
  if (live.loggedBy === coachId && live.workoutId) return { label: 'Continue', href: `/clients/${clientId}/log/${live.workoutId}`, style: 'filled' };
  return { label: 'Watch live', href: `/clients/${clientId}/logs/${live.id}`, style: 'outlined' };
}

/**
 * The status pill next to the button. A swapped workout says so, as on the Training tab: "Swapped · done" (green) or
 * "Swapped · not done yet" (info), never Not started.
 */
export function todayPill(row: TodayRow, coachId: string): TodayPill {
  switch (row.status.kind) {
    case 'not_started': {
      const swap = workoutSwap(row.workout);
      if (swap) return { label: swapStatusNote(swap, row.workout.scheduledOn, row.workout.scheduledOn).chip, tone: swap.logId ? 'done' : 'info' };
      return { label: 'Not started', tone: 'idle' };
    }
    case 'training':
      return row.status.loggedBy === coachId ? { label: '● You’re logging', tone: 'live' } : { label: '● Live', tone: 'live' };
    case 'done':
      return { label: '✓ Done', tone: 'done' };
  }
}

/** What "⋯" holds on every Today row. */
export function todayMenu(clientId: string): { label: string; href: string }[] {
  return [
    { label: 'Message', href: `/messages/${clientId}` },
    { label: 'Assign', href: `/clients/${clientId}/training` },
    { label: 'Open client', href: `/clients/${clientId}` },
  ];
}
