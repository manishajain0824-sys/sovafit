// Today's gentle nudges from the coach's automations (A1): pure rules, unit tested. The server decides what to send
// (public.my_automation_nudges); the phone only hides what was put away, double-checks the wording and picks an action.
import { textProblems } from '@caltracker/shared';
import { COACH_CHAT_HREF } from './coach-nav';

export type NudgeRow = { id: string; key: string; title: string; body: string; workoutId: string | null; createdAt: string };

/** The keys the Today card knows; anything newer from the server is ignored by this build. */
export const NUDGE_KEYS = ['missed_session', 'quiet_week', 'rescan'] as const;

/** Never more than this many cards at once: calm, not a feed. */
export const MAX_NUDGE_CARDS = 2;

/** Which nudges this user put away (x), per user on this phone. */
export const nudgeDismissKey = (userId: string) => `caltracker.nudgesDismissed.${userId}`;

/** Rows from the server, newest first, minus the dismissed, unknown keys and any wording that fails the client rules. */
export function visibleNudges(rows: readonly NudgeRow[], dismissed: ReadonlySet<string>): NudgeRow[] {
  return rows
    .filter((r) => (NUDGE_KEYS as readonly string[]).includes(r.key))
    .filter((r) => !dismissed.has(r.id))
    .filter((r) => textProblems({ audience: 'client', title: r.title, body: r.body }).length === 0)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, MAX_NUDGE_CARDS);
}

/** Keep the dismissed list short: the new id plus only ids the server could still return (last 2 days, 10 rows). */
export function rememberDismissed(dismissed: ReadonlySet<string>, id: string, stillListed: readonly string[]): string[] {
  const listed = new Set(stillListed);
  return [...new Set([...dismissed, id])].filter((x) => listed.has(x) || x === id).slice(-50);
}

export type NudgeAction = { label: string; href: string };

/** The one thing a card offers besides the x. A missed session opens its workout (the existing preview, which has Move); a quiet week opens the chat. */
export function nudgeAction(n: Pick<NudgeRow, 'key' | 'workoutId'>): NudgeAction | null {
  if (n.key === 'missed_session' && n.workoutId) return { label: 'Open workout', href: `/plan/${n.workoutId}` };
  if (n.key === 'quiet_week') return { label: 'Message your coach', href: COACH_CHAT_HREF };
  return null;
}
