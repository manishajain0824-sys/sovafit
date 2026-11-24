// Pure rules for push notifications on the phone (unit tested): the app-icon badge and where a tapped push opens.
import { isPushRoute } from '@caltracker/shared';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The app-icon badge: unread coach messages plus unread comment notifications (the server's badge counts the same). */
export function badgeTotal(unreadMessages: number, unreadCommentNotifications: number): number {
  return Math.max(0, unreadMessages) + Math.max(0, unreadCommentNotifications);
}

/** Unread community notifications of kind comment (reactions don't count towards the badge). */
export function unreadCommentCount(rows: ReadonlyArray<{ kind: string; readAt: string | null }>): number {
  return rows.filter((r) => r.kind === 'comment' && r.readAt === null).length;
}

/**
 * The data of a tapped notification. A local notification keeps its data in content.data; for an APNs push the
 * payload's custom keys (route, type) may be in content.data, under content.data.body, or only in the trigger's
 * payload, depending on the platform version. The first object with a route wins; else content.data as it is.
 */
export function pushDataOf(contentData: unknown, triggerPayload: unknown): Obj | null {
  const candidates = [contentData, isObj(contentData) ? contentData.body : undefined, triggerPayload];
  const withRoute = candidates.find((c): c is Obj => isObj(c) && typeof c.route === 'string');
  if (withRoute) return withRoute;
  return isObj(contentData) && Object.keys(contentData).length > 0 ? contentData : null;
}

const LOG_SUMMARY = /^\/log\/([0-9a-f-]{36})\/summary$/i;
const WORKOUT = /^\/workout\/([0-9a-f-]{36})$/i;

/**
 * Where a tapped push opens, or null to ignore it (not one of ours, or the local still-training reminder, which
 * log-notifications handles). "Coach logged your session" opens the sticker reveal the first time on this phone.
 * A message opens the chat (/coach/chat): the server's route is the Coach tab, whose first screen is the coach's profile.
 * A workout (assigned, changed, today's reminder) opens its preview on the Workouts tab (/plan/<id>): the server sends
 * /workout/<id>, which older builds open as the old detail screen.
 */
export function tapTarget(data: unknown, revealed: ReadonlySet<string>): string | null {
  if (!isObj(data) || data.kind === 'reminder' || !isPushRoute(data.route)) return null;
  const route = data.route;
  if (data.type === 'message' && route === '/coach') return CHAT;
  const workoutId = WORKOUT.exec(route)?.[1];
  if (workoutId) return `/plan/${workoutId}`;
  if (data.type === 'coach_logged') {
    const logId = LOG_SUMMARY.exec(route)?.[1];
    if (logId && !revealed.has(logId)) return `/log/${logId}/reveal?coach=1`;
  }
  return route;
}

/** The chat a message push opens (the Coach tab's stack keeps the profile underneath it, so Back lands there). */
const CHAT = '/coach/chat';

/**
 * How to open a tapped push's target from the current screen: the chat is moved to (navigate), never stacked a second
 * time, and nothing happens when it is already open; every other target is pushed.
 */
export function openPushTarget(target: string, currentPath: string): 'navigate' | 'push' | null {
  if (target !== CHAT) return 'push';
  return currentPath === CHAT ? null : 'navigate';
}

/** "Not now" (×) on the Today banner hides it this long. */
export const PUSH_CARD_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
/** After this many "Not now"s the banner never comes back (Settings -> Notifications still turns them on). */
export const PUSH_CARD_MAX_DISMISSALS = 2;

/** Where this phone keeps when the Today banner may show again, per user. */
export const pushCardSnoozeKey = (userId: string) => `caltracker.pushCardSnoozedUntil.${userId}`;
/** How many times the client has said "Not now", per user. */
export const pushCardDismissKey = (userId: string) => `caltracker.pushCardDismissals.${userId}`;

/**
 * The Today banner asking for notifications: only while iOS has never asked (after that only iPhone Settings can turn
 * them on, which Settings -> Notifications explains), not while snoozed with "Not now", and never again after the
 * second "Not now". New clients see it too, so they hear when their first workout arrives.
 */
export function showPushCard(s: {
  permission: 'granted' | 'denied' | 'undetermined' | null;
  snoozedUntil: number | null;
  now: number;
  dismissals?: number;
}): boolean {
  if (s.permission !== 'undetermined') return false;
  if ((s.dismissals ?? 0) >= PUSH_CARD_MAX_DISMISSALS) return false;
  return s.snoozedUntil === null || s.now >= s.snoozedUntil;
}

/** What "Not now" stores: one more dismissal, and hidden for a week (for good after the second). */
export function afterPushDismiss(dismissals: number, now: number): { dismissals: number; snoozedUntil: number } {
  return { dismissals: dismissals + 1, snoozedUntil: now + PUSH_CARD_SNOOZE_MS };
}

/** The Today banner's line, naming the coach by first name ("your coach" when unknown); a new client's names the first workout. */
export function pushCardText(coachName: string | null): string {
  const first = coachName?.trim().split(/\s+/)[0] || 'your coach';
  return `Get a ping from ${first}`;
}
