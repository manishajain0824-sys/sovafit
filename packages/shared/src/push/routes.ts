import type { PushData, ServerPushType } from './data';

/**
 * The in-app route a tapped notification opens (expo-router paths). A workout opens as /workout/<id>, which every app
 * build accepts; current builds show it as the Workouts tab's preview (/plan/<id>, apps/mobile push-logic tapTarget).
 */
export function routeFor<T extends ServerPushType>(type: T, data: PushData[T]): string {
  // The switch narrows `type`, not `data`; each branch reads only its own type's fields.
  const d = data as Record<string, unknown>;
  switch (type) {
    case 'workout_assigned':
      return typeof d.workoutId === 'string' ? `/workout/${d.workoutId}` : '/workouts';
    case 'workout_changed':
      return `/workout/${String(d.workoutId)}`;
    case 'daily_reminder':
      // One workout today: that workout. Several: Today, which lists them.
      return d.more === 0 ? `/workout/${String(d.workoutId)}` : '/today';
    case 'coach_logged':
    case 'workout_comment':
      return `/log/${String(d.logId)}/summary`;
    case 'message':
      return '/coach';
    case 'meal_comment':
    case 'food_targets':
      return '/food';
    case 'community_coach_post':
    case 'community_activity':
      return `/community/${String(d.postId)}`;
    case 'task_due':
      return '/tasks';
    case 'form_request':
      return `/form/${String(d.formId)}`;
    case 'checkin_sent':
    case 'checkin_reminder':
      return `/form/${String(d.formId)}`;
    case 'nudge':
      return '/today';
    case 'group_message':
      return `/messages/group/${String(d.groupId)}`;
  }
  return '/today';
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ROUTE = new RegExp(`^(?:/(?:today|workouts|coach|food|tasks)|/(?:workout|community|form|messages/group)/${UUID}|/log/${UUID}/summary)$`, 'i');

/** Only routes routeFor can produce: a tapped notification never opens anything else. */
export function isPushRoute(route: unknown): route is string {
  return typeof route === 'string' && ROUTE.test(route);
}
