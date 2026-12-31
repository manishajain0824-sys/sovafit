import { describe, expect, it } from 'vitest';
import { PUSH_CARD_SNOOZE_MS, afterPushDismiss, badgeTotal, openPushTarget, pushCardText, pushCardSnoozeKey, pushDataOf, showPushCard, tapTarget, unreadCommentCount } from './push-logic';

const L = '0b6f1c2e-6d0a-4a51-9f3e-2a7c1d9e8b40';

describe('badgeTotal', () => {
  it('adds unread messages and comment notifications', () => {
    expect(badgeTotal(2, 1)).toBe(3);
    expect(badgeTotal(0, 0)).toBe(0);
  });
  it('never goes negative', () => expect(badgeTotal(-1, 0)).toBe(0));
});

describe('unreadCommentCount', () => {
  it('counts unread comment notifications only (as the server badge does)', () => {
    const row = (kind: 'comment' | 'reaction', readAt: string | null) => ({ kind, readAt });
    expect(unreadCommentCount([row('comment', null), row('comment', '2026-11-09T10:00:00Z'), row('reaction', null)])).toBe(1);
  });
});

describe('tapTarget', () => {
  it('opens a valid route', () => expect(tapTarget({ route: '/food', type: 'meal_comment' }, new Set())).toBe('/food'));
  it('opens the group from a group message push', () => {
    const route = '/messages/group/00000000-0000-4000-8000-000000000001';
    expect(tapTarget({ route, type: 'group_message' }, new Set())).toBe(route);
  });
  it('a message opens the chat itself, not the coach profile', () =>
    expect(tapTarget({ route: '/coach', type: 'message' }, new Set())).toBe('/coach/chat'));
  it('ignores foreign routes', () => expect(tapTarget({ route: 'https://x.y' }, new Set())).toBeNull());
  it('ignores the local still-training reminder', () => expect(tapTarget({ kind: 'reminder', logId: L }, new Set())).toBeNull());
  it('ignores anything that is not an object', () => {
    expect(tapTarget(null, new Set())).toBeNull();
    expect(tapTarget('/coach', new Set())).toBeNull();
  });
  it('coach_logged opens the reveal once', () => {
    expect(tapTarget({ route: `/log/${L}/summary`, type: 'coach_logged' }, new Set())).toBe(`/log/${L}/reveal?coach=1`);
    expect(tapTarget({ route: `/log/${L}/summary`, type: 'coach_logged' }, new Set([L]))).toBe(`/log/${L}/summary`);
  });
  it('a workout push opens its preview (the Workouts tab screen), old and new payloads alike', () => {
    expect(tapTarget({ route: `/workout/${L}`, type: 'workout_changed' }, new Set())).toBe(`/plan/${L}`);
    expect(tapTarget({ route: `/workout/${L}`, type: 'workout_assigned' }, new Set())).toBe(`/plan/${L}`);
    expect(tapTarget({ route: `/workout/${L}`, type: 'daily_reminder' }, new Set())).toBe(`/plan/${L}`);
  });
  it('older payloads without an id still open their tab', () => {
    expect(tapTarget({ route: '/workouts', type: 'workout_assigned' }, new Set())).toBe('/workouts');
    expect(tapTarget({ route: '/today', type: 'daily_reminder' }, new Set())).toBe('/today');
  });
  it('every server target opens its exact screen', () => {
    expect(tapTarget({ route: `/community/${L}`, type: 'community_activity' }, new Set())).toBe(`/community/${L}`);
    expect(tapTarget({ route: `/community/${L}`, type: 'community_coach_post' }, new Set())).toBe(`/community/${L}`);
    expect(tapTarget({ route: `/form/${L}`, type: 'form_request' }, new Set())).toBe(`/form/${L}`);
    expect(tapTarget({ route: '/tasks', type: 'task_due' }, new Set())).toBe('/tasks');
    // A1 automations: the check-in opens its form, a nudge opens Today.
    expect(tapTarget({ route: `/form/${L}`, type: 'checkin_sent' }, new Set())).toBe(`/form/${L}`);
    expect(tapTarget({ route: `/form/${L}`, type: 'checkin_reminder' }, new Set())).toBe(`/form/${L}`);
    expect(tapTarget({ route: '/today', type: 'nudge' }, new Set())).toBe('/today');
  });
  it('a route this build does not know is ignored, never opened', () =>
    expect(tapTarget({ route: `/plan/${L}/edit`, type: 'workout_assigned' }, new Set())).toBeNull());
  it('a workout comment opens the summary, never the reveal', () =>
    expect(tapTarget({ route: `/log/${L}/summary`, type: 'workout_comment' }, new Set())).toBe(`/log/${L}/summary`));
});

describe('pushDataOf', () => {
  it('reads the custom keys of an APNs payload wherever the platform put them', () => {
    expect(pushDataOf({ route: '/coach', type: 'message' }, null)).toEqual({ route: '/coach', type: 'message' });
    expect(pushDataOf({}, { aps: {}, route: '/food', type: 'food_targets' })).toEqual({ aps: {}, route: '/food', type: 'food_targets' });
    expect(pushDataOf({ body: { route: '/today' } }, null)).toEqual({ route: '/today' });
  });
  it('keeps local notification data as it is', () =>
    expect(pushDataOf({ kind: 'reminder', logId: L }, null)).toEqual({ kind: 'reminder', logId: L }));
  it('null when there is nothing', () => expect(pushDataOf(undefined, undefined)).toBeNull());
});

describe('showPushCard', () => {
  it('shows only while undetermined', () => {
    expect(showPushCard({ permission: 'undetermined', snoozedUntil: null, now: 0 })).toBe(true);
    expect(showPushCard({ permission: 'granted', snoozedUntil: null, now: 0 })).toBe(false);
    expect(showPushCard({ permission: 'denied', snoozedUntil: null, now: 0 })).toBe(false);
    expect(showPushCard({ permission: null, snoozedUntil: null, now: 0 })).toBe(false);
  });
  it('Later hides it for 7 days', () => {
    expect(PUSH_CARD_SNOOZE_MS).toBe(7 * 24 * 60 * 60 * 1000);
    expect(showPushCard({ permission: 'undetermined', snoozedUntil: PUSH_CARD_SNOOZE_MS, now: PUSH_CARD_SNOOZE_MS - 1 })).toBe(false);
    expect(showPushCard({ permission: 'undetermined', snoozedUntil: PUSH_CARD_SNOOZE_MS, now: PUSH_CARD_SNOOZE_MS })).toBe(true);
  });
  it('shows for a new client too (approved new-client board)', () =>
    expect(showPushCard({ permission: 'undetermined', snoozedUntil: null, now: 0 })).toBe(true));
  it('never again after the second "Not now"', () => {
    const first = afterPushDismiss(0, 0);
    expect(first).toEqual({ dismissals: 1, snoozedUntil: PUSH_CARD_SNOOZE_MS });
    expect(showPushCard({ permission: 'undetermined', ...first, now: PUSH_CARD_SNOOZE_MS })).toBe(true);
    const second = afterPushDismiss(first.dismissals, PUSH_CARD_SNOOZE_MS);
    expect(showPushCard({ permission: 'undetermined', ...second, now: PUSH_CARD_SNOOZE_MS * 10 })).toBe(false);
  });
  it('snooze key per user', () => expect(pushCardSnoozeKey('u1')).toBe('caltracker.pushCardSnoozedUntil.u1'));
});

describe('pushCardText', () => {
  it('names the coach by first name', () => expect(pushCardText('Luca Banks')).toBe('Get a ping from Luca'));
  it('"your coach" when the name is unknown', () => {
    expect(pushCardText(null)).toBe('Get a ping from your coach');
    expect(pushCardText('  ')).toBe('Get a ping from your coach');
  });
});

describe('openPushTarget', () => {
  it('opens the chat from Today as the root of the coach stack (Back returns to Today)', () =>
    expect(openPushTarget('/coach/chat', '/today')).toBe('navigate'));
  it('goes back down to the existing chat from the Coach screen instead of stacking another', () => {
    expect(openPushTarget('/coach/chat', '/coach')).toBe('dismissTo');
    expect(openPushTarget('/coach/chat', '/coach-meals')).toBe('dismissTo');
  });
  it('pushes the chat from Recipes opened on the Food tab (no chat under it)', () =>
    expect(openPushTarget('/coach/chat', '/coach-meals', false)).toBe('push'));
  it('goes back to the chat under Recipes, and pushes one on Recipes opened from the Food tab', () => {
    expect(openPushTarget('/coach/chat', '/recipes')).toBe('dismissTo');
    expect(openPushTarget('/coach/chat', '/recipes', false)).toBe('push');
  });
  it('does nothing when the chat is already open', () => expect(openPushTarget('/coach/chat', '/coach/chat')).toBeNull());
  it('pushes every other screen as before', () => {
    expect(openPushTarget(`/log/${L}/summary`, '/coach/chat')).toBe('push');
    expect(openPushTarget('/food', '/today')).toBe('push');
  });
});

// FCM-shaped NotificationResponse data (Android plan, task B5): what expo-notifications hands over on Android.
describe('pushDataOf: Android (FCM)', () => {
  const WORKOUT = '33333333-3333-4333-8333-333333333333';
  it('reads route and type from content.data (foreground or background tap)', () => {
    expect(pushDataOf({ route: '/coach', type: 'message' }, undefined)).toEqual({ route: '/coach', type: 'message' });
  });

  it('reads remoteMessage.data when content.data is empty (tap that launched the app from killed)', () => {
    const remoteData = { route: `/workout/${WORKOUT}`, type: 'workout_assigned' };
    expect(pushDataOf({}, remoteData)).toEqual(remoteData);
    expect(pushDataOf(null, remoteData)).toEqual(remoteData);
  });

  it('reads Expo\'s data-only shape (body as a JSON string)', () => {
    expect(pushDataOf({ title: 'x', message: 'y', body: '{"route":"/today","type":"daily_reminder"}' }, undefined)).toEqual({
      route: '/today',
      type: 'daily_reminder',
    });
    expect(pushDataOf({ body: '{not json' }, undefined)).toEqual({ body: '{not json' });
  });

  it('routes an FCM tap the same as on iOS', () => {
    const d = pushDataOf({}, { route: `/workout/${WORKOUT}`, type: 'workout_assigned' });
    expect(tapTarget(d, new Set())).toBe(`/plan/${WORKOUT}`);
    expect(tapTarget(pushDataOf({ route: '/coach', type: 'message' }, undefined), new Set())).toBe('/coach/chat');
  });
});
