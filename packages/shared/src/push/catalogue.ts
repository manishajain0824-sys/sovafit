/**
 * The client push notification types (spec docs/superpowers/specs/2026-11-09-client-push-notifications-design.md).
 * The database checks (notification_prefs.disabled, push_outbox.type) list the same keys.
 */
export const PUSH_TYPES = [
  'workout_assigned',
  'workout_changed',
  'daily_reminder',
  'coach_logged',
  'still_training',
  'message',
  'workout_comment',
  'meal_comment',
  'food_targets',
  'community_coach_post',
  'community_activity',
  'task_due',
  'form_request',
  'checkin_sent',
  'checkin_reminder',
  'nudge',
  'group_message',
] as const;

export type PushType = (typeof PUSH_TYPES)[number];
/** Types the server sends; still_training is scheduled on the phone. */
export type ServerPushType = Exclude<PushType, 'still_training'>;

export type PushGroup = 'workouts' | 'coach' | 'community';

export type CatalogueEntry = {
  group: PushGroup;
  label: string;
  hint: string;
  defaultOn: true;
  /** False while the feature behind it does not exist yet: the phone leaves its switch out. */
  available: boolean;
};

export const PUSH_GROUP_TITLES: Record<PushGroup, string> = {
  workouts: 'Workouts',
  coach: 'Your coach',
  community: 'Community',
};

const entry = (group: PushGroup, label: string, hint = '', available = true): CatalogueEntry => ({
  group,
  label,
  hint,
  defaultOn: true,
  available,
});

/** Labels and hints as on the approved Notifications settings board (no hint that only repeats its label: LT7). */
export const notificationCatalogue: Record<PushType, CatalogueEntry> = {
  workout_assigned: entry('workouts', 'New workout assigned'),
  workout_changed: entry('workouts', 'Today’s workout changed'),
  daily_reminder: entry('workouts', 'Daily reminder', 'Only on days with a workout'),
  coach_logged: entry('workouts', 'Coach logged your session', 'Your sticker is waiting'),
  still_training: entry('workouts', 'Still training?', '20 minutes after your last set'),
  message: entry('coach', 'Messages'),
  workout_comment: entry('coach', 'Comments on your workouts'),
  // Meal comments do not exist (coaches reply about a meal by message): no trigger, switch hidden (PO, 2026-11-09).
  meal_comment: entry('coach', 'Comments on your meals', '', false),
  food_targets: entry('coach', 'Food targets changed'),
  community_coach_post: entry('community', 'New coach posts'),
  community_activity: entry('community', 'Reactions and comments', 'Grouped, e.g. “Sam and 4 others”'),
  // Coach-assigned tasks (board TK4): one push at 9 am on a due day, never the task text.
  task_due: entry('coach', 'Tasks due today', 'At 9 am on the due day'),
  // Questionnaires (board QN6): a form sent, and each Remind. Never the answers.
  form_request: entry('coach', 'Forms from your coach', 'When a form is sent, and reminders'),
  // Automations (A1): the weekly check-in, its one reminder, and the gentle nudges. Never answers or health data.
  checkin_sent: entry('coach', 'Weekly check-in', 'When your coach sends it'),
  checkin_reminder: entry('coach', 'Check-in reminder', 'One reminder if it is still waiting'),
  nudge: entry('coach', 'Gentle nudges', 'A friendly note, never more than a few a week'),
  // Group chats (stage 1): one grouped push per group, never the text or who wrote it.
  group_message: entry('community', 'Group chats', 'Grouped per group'),
};

export function isPushType(value: unknown): value is PushType {
  return typeof value === 'string' && (PUSH_TYPES as readonly string[]).includes(value);
}

/** The oldest iOS build that can open a push type, where an older one can't (tasks first ship in build 10, forms in 11; group chats arrive
 * over the air, which starts with build 19). */
export const PUSH_MIN_BUILD: Partial<Record<ServerPushType, number>> = { task_due: 10, form_request: 11, checkin_sent: 11, checkin_reminder: 11, group_message: 19 };

/**
 * The device tokens a push of `type` goes to: every one, unless the type needs a newer app; then only the devices on
 * that build or later (a device that never sent its build counts as too old). `builds` is in the same order as
 * `tokens`.
 */
export function tokensFor(type: ServerPushType, tokens: readonly string[], builds: readonly (number | null)[] | undefined): string[] {
  const min = PUSH_MIN_BUILD[type];
  if (min === undefined) return [...tokens];
  return tokens.filter((_, i) => (builds?.[i] ?? 0) >= min);
}
