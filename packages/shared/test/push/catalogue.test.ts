import { describe, expect, it } from 'vitest';
import { PUSH_GROUP_TITLES, PUSH_MIN_BUILD, PUSH_TYPES, notificationCatalogue, tokensFor } from '../../src/push/catalogue';

describe('notificationCatalogue', () => {
  it('has the 17 keys, all on by default', () => {
    expect(PUSH_TYPES).toHaveLength(17);
    expect(PUSH_TYPES.every((t) => notificationCatalogue[t].defaultOn)).toBe(true);
    expect(Object.keys(notificationCatalogue).sort()).toEqual([...PUSH_TYPES].sort());
  });

  it('keeps the agreed order', () => {
    expect(PUSH_TYPES).toEqual([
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
    ]);
  });

  it('hides meal comments until they exist, and shows group chats', () => {
    expect(notificationCatalogue.meal_comment.available).toBe(false);
    expect(PUSH_TYPES.filter((t) => !notificationCatalogue[t].available)).toEqual(['meal_comment']);
    expect(notificationCatalogue.group_message).toMatchObject({ group: 'community', label: 'Group chats', defaultOn: true });
  });

  it('uses the approved labels and groups', () => {
    expect(notificationCatalogue.workout_changed).toMatchObject({
      group: 'workouts',
      label: 'Today’s workout changed',
      hint: '',
    });
    expect(notificationCatalogue.message).toMatchObject({ group: 'coach', label: 'Messages', hint: '' });
    expect(notificationCatalogue.community_activity).toMatchObject({
      group: 'community',
      label: 'Reactions and comments',
      hint: 'Grouped, e.g. “Sam and 4 others”',
    });
    expect(PUSH_GROUP_TITLES).toEqual({ workouts: 'Workouts', coach: 'Your coach', community: 'Community' });
  });
});

describe('tokensFor', () => {
  it('sends most types to every device', () => {
    expect(tokensFor('message', ['a', 'b'], [9, null])).toEqual(['a', 'b']);
  });

  it('sends a group push only to builds that have the group screens', () => {
    expect(PUSH_MIN_BUILD.group_message).toBe(19);
    expect(tokensFor('group_message', ['b18', 'b19'], [18, 19])).toEqual(['b19']);
  });

  it('sends a task push only to devices on build 10 or later', () => {
    expect(PUSH_MIN_BUILD.task_due).toBe(10);
    expect(PUSH_MIN_BUILD.form_request).toBe(11);
    expect(tokensFor('form_request', ['b10', 'b11'], [10, 11])).toEqual(['b11']);
    expect(tokensFor('task_due', ['old', 'new', 'unknown', 'newer'], [9, 10, null, 12])).toEqual(['new', 'newer']);
    expect(tokensFor('task_due', ['a'], undefined)).toEqual([]);
  });
});
