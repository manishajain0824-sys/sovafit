import { describe, expect, it } from 'vitest';
import type { PushData, ServerPushType } from '../../src/push/data';
import { parsePushData } from '../../src/push/data';
import { isPushRoute, routeFor } from '../../src/push/routes';

const W = '11111111-1111-4111-8111-111111111111';
const L = '22222222-2222-4222-8222-222222222222';
const P = '33333333-3333-4333-8333-333333333333';
const C = '44444444-4444-4444-8444-444444444444';
const M = '55555555-5555-4555-8555-555555555555';
const N = '66666666-6666-4666-8666-666666666666';

const base: { [T in ServerPushType]: PushData[T] } = {
  workout_assigned: { actorName: 'Luca', name: 'Strength Block' },
  workout_changed: { actorName: 'Luca', workoutId: W, workoutName: 'Upper A' },
  daily_reminder: { workoutId: W, workoutName: 'Upper A', more: 0 },
  coach_logged: { actorName: 'Luca', logId: L },
  message: { actorName: 'Luca', conversationId: C },
  workout_comment: { actorName: 'Luca', logId: L, workoutName: 'Upper A' },
  meal_comment: { actorName: 'Luca', mealId: M, mealName: 'lunch' },
  food_targets: { actorName: 'Luca' },
  community_coach_post: { actorName: 'Luca', postId: P, communityName: 'Luca Banks Coaching' },
  community_activity: { actorId: W, actorName: 'Sam', postId: P, activity: 'reaction', notificationId: N },
  task_due: { actorName: 'Luca', count: 1 },
  form_request: { actorName: 'Luca', formId: P, name: 'Initial client interview', minutes: 10, reminder: false },
  checkin_sent: { actorName: 'Luca', formId: P },
  checkin_reminder: { actorName: 'Luca', formId: P },
  nudge: { key: 'missed_session', title: 'Yesterday', body: 'Want to move it?', workoutId: W },
  group_message: { groupId: P, groupName: 'Morning runners' },
};

describe('routeFor', () => {
  it.each<[ServerPushType, string]>([
    ['workout_assigned', '/workouts'],
    ['workout_changed', `/workout/${W}`],
    ['daily_reminder', `/workout/${W}`],
    ['coach_logged', `/log/${L}/summary`],
    ['message', '/coach'],
    ['workout_comment', `/log/${L}/summary`],
    ['meal_comment', '/food'],
    ['food_targets', '/food'],
    ['community_coach_post', `/community/${P}`],
    ['community_activity', `/community/${P}`],
    ['task_due', '/tasks'],
    ['form_request', `/form/${P}`],
    ['checkin_sent', `/form/${P}`],
    ['checkin_reminder', `/form/${P}`],
    ['nudge', '/today'],
    ['group_message', `/messages/group/${P}`],
  ])('%s opens %s', (type, route) => {
    expect(routeFor(type, base[type])).toBe(route);
    expect(isPushRoute(route)).toBe(true);
  });

  it('an assigned workout opens that workout when the push names it', () =>
    expect(routeFor('workout_assigned', { actorName: 'Luca', name: 'Upper A', workoutId: W })).toBe(`/workout/${W}`));
  it('the daily reminder opens the workout when there is only one today', () =>
    expect(routeFor('daily_reminder', { workoutId: W, workoutName: 'Upper A', more: 0 })).toBe(`/workout/${W}`));
  it('the daily reminder opens Today when there are several', () =>
    expect(routeFor('daily_reminder', { workoutId: W, workoutName: 'Upper A', more: 1 })).toBe('/today'));
});

describe('isPushRoute', () => {
  it('accepts only these shapes', () => {
    expect(isPushRoute(`/workout/${W}`)).toBe(true);
    expect(isPushRoute(`/log/${L}/summary`)).toBe(true);
    expect(isPushRoute('/today')).toBe(true);
    expect(isPushRoute('/workout/../auth')).toBe(false);
    expect(isPushRoute('https://evil.example')).toBe(false);
    expect(isPushRoute(`/workout/${W}/edit`)).toBe(false);
    expect(isPushRoute(`/messages/group/${W}`)).toBe(true);
    expect(isPushRoute('/messages/group/x')).toBe(false);
    expect(isPushRoute(`/messages/${W}`)).toBe(false);
    expect(isPushRoute('/settings')).toBe(false);
    expect(isPushRoute(42)).toBe(false);
    expect(isPushRoute(undefined)).toBe(false);
  });
});

describe('parsePushData', () => {
  it('a group push holds the group id and name only (no text, no sender)', () => {
    expect(parsePushData('group_message', { groupId: P, groupName: 'Runners' })).toEqual({ groupId: P, groupName: 'Runners' });
    expect(parsePushData('group_message', { groupId: 'x', groupName: 'Runners' })).toBeNull();
    expect(parsePushData('group_message', { groupId: P, groupName: 'Runners', body: 'secret' })).not.toHaveProperty('body');
  });
  it('accepts every type’s shape', () => {
    for (const type of Object.keys(base) as ServerPushType[]) expect(parsePushData(type, base[type])).toEqual(base[type]);
  });
  it('accepts an assigned workout with its id, and rejects a bad id', () => {
    const d = { actorName: 'Luca', name: 'Upper A', workoutId: W };
    expect(parsePushData('workout_assigned', d)).toEqual(d);
    expect(parsePushData('workout_assigned', { ...d, workoutId: 'nope' })).toBeNull();
  });
  it('rejects a wrong shape', () => expect(parsePushData('message', { actorName: 'Luca' })).toBeNull());
  it('rejects ids that are not uuids', () =>
    expect(parsePushData('workout_changed', { actorName: 'Luca', workoutId: '../auth', workoutName: 'x' })).toBeNull());
  it('rejects non-objects', () => expect(parsePushData('food_targets', null)).toBeNull());
  it('A1: accepts a 280-character coach body and a 400-character run body, refuses longer', () => {
    for (const type of ['checkin_sent', 'checkin_reminder'] as const) {
      expect(parsePushData(type, { actorName: 'Luca', formId: P, body: 'a'.repeat(280) })).not.toBeNull();
      expect(parsePushData(type, { actorName: 'Luca', formId: P, body: 'a'.repeat(400) })).not.toBeNull();
      expect(parsePushData(type, { actorName: 'Luca', formId: P, body: 'a'.repeat(401) })).toBeNull();
    }
    expect(parsePushData('nudge', { key: 'quiet_week', title: 'T', body: 'a'.repeat(280) })).not.toBeNull();
    expect(parsePushData('nudge', { key: 'quiet_week', title: 'T', body: 'a'.repeat(401) })).toBeNull();
  });
});
