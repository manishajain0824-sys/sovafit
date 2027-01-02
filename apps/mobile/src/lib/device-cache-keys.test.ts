import { describe, expect, it } from 'vitest';
import { albumCacheKey } from './album-logic';
import { ladderCacheKey, pendingKey } from './awards-logic';
import {
  APP_KEY_PREFIX,
  DEVICE_SETTING_KEYS,
  NEW_YEAR_KEY,
  keysToForget,
  notificationPrefsKey,
  progressCachePrefix,
  reportedPostsKey,
  todayCacheKey,
  unsentCount,
} from './device-cache-keys';
import { detailIndexKey, detailKey } from './exercise-detail';
import { EXERCISE_INDEX_KEY, LAST_USER_KEY } from './exercise-index';
import { foodQueueKey } from './food-queue';
import { formQueueKey } from './form-queue';
import { logStoreKey } from './log-store';
import { COMMUNITY_RECIPES_KEY, NEW_STICKERS_KEY, STICKER_SET2_KEY } from './new-stickers';
import { outboxKey } from './outbox';
import { foodRangeCacheKey, hubCacheKey, lastExerciseKey } from './progress-hub-logic';
import { recipeFavsKey, recipesSeenKey } from './recipe-local';
import { pushCardDismissKey, pushCardSnoozeKey } from './push-logic';
import { strengthCacheKey } from './strength-logic';
import { APPEARANCE_KEY } from '../theme/appearance';

/**
 * One example of every kind of key the app saves for a person (storage-keys.test.ts checks this list is complete
 * against the source). Sign out and Delete account must forget all of them.
 */
const USER_KEYS = [
  todayCacheKey('name', 'u1'),
  todayCacheKey('posts.c1', 'u1'),
  todayCacheKey('history.w1', 'u1'),
  todayCacheKey('workoutsPlan', 'u1'),
  todayCacheKey('addedWorkouts', 'u1'),
  todayCacheKey('addedSources', 'u1'),
  todayCacheKey('addedStarted', 'u1'),
  albumCacheKey('u1', 'w1'),
  'caltracker.album.u1',
  ladderCacheKey('u1', 'w1'),
  pendingKey('u1'),
  'caltracker.progress.u1',
  strengthCacheKey('u1'),
  'caltracker.coach.u1',
  'caltracker.coachRevealed.u1',
  detailKey('u1', 'e1'),
  detailIndexKey('u1'),
  `${EXERCISE_INDEX_KEY}.u1`,
  LAST_USER_KEY,
  'caltracker.food.u1.w1',
  foodRangeCacheKey('u1', 'w1'),
  foodQueueKey('u1', 'w1'),
  formQueueKey('u1'),
  'caltracker.forms.u1.w1',
  'caltracker.form.u1.f1',
  'caltracker.lockCard.u1',
  'caltracker.todayLogs.u1',
  'caltracker.todayDetail.u1',
  logStoreKey('u1'),
  `${logStoreKey('u1')}.pending`,
  `${logStoreKey('u1')}.rejected`,
  `${logStoreKey('u1')}.corrupt`,
  outboxKey('u1'),
  pushCardSnoozeKey('u1'),
  pushCardDismissKey('u1'),
  'caltracker.conversation.u1',
  'caltracker.units.u1',
  'caltracker.distanceUnit.u1',
  notificationPrefsKey('u1'),
  reportedPostsKey('u1'),
  hubCacheKey('u1', 'w1'),
  lastExerciseKey('u1'),
  recipeFavsKey('u1'),
  recipesSeenKey('u1'),
  `${progressCachePrefix('u1')}metrics.w1`,
  `${progressCachePrefix('u1')}appleHealth.w1`,
];

describe('keysToForget', () => {
  it('forgets every kind of key the app saves for a person, sent or not', () => {
    expect(keysToForget(USER_KEYS)).toEqual(USER_KEYS);
  });

  it('also forgets what another account left on this phone', () => {
    const other = [todayCacheKey('name', 'u2'), outboxKey('u2'), 'caltracker.form.u2.f1'];
    expect(keysToForget(other)).toEqual(other);
  });

  it('keeps the phone-wide settings, which belong to no account', () => {
    expect([...DEVICE_SETTING_KEYS].sort()).toEqual([APPEARANCE_KEY, NEW_STICKERS_KEY, STICKER_SET2_KEY, NEW_YEAR_KEY, COMMUNITY_RECIPES_KEY].sort());
    expect(keysToForget([...DEVICE_SETTING_KEYS])).toEqual([]);
  });

  it('leaves keys that are not the app’s own (the session is removed by supabase signOut)', () => {
    expect(keysToForget(['sb-abc-auth-token', 'other.lib.key', 'caltrackerX'])).toEqual([]);
    expect(APP_KEY_PREFIX).toBe('caltracker.');
  });

  it('a new key under the app prefix is forgotten by default', () => {
    expect(keysToForget(['caltracker.somethingNew.u1'])).toEqual(['caltracker.somethingNew.u1']);
  });
});

describe('unsentCount', () => {
  it('counts what is still waiting to be sent: messages, meals, form answers, finished workouts and the active workout', () => {
    const entries: [string, string | null][] = [
      [outboxKey('u1'), JSON.stringify([{}, {}])],
      [foodQueueKey('u1', 'w1'), JSON.stringify([{}])],
      [formQueueKey('u1'), JSON.stringify([{}])],
      [`${logStoreKey('u1')}.pending`, JSON.stringify([{}, {}, {}])],
      [todayCacheKey('name', 'u1'), JSON.stringify(['not', 'a', 'queue'])],
      [logStoreKey('u1'), JSON.stringify({ log: {}, lastSyncedRevision: 0 })],
      [`${logStoreKey('u1')}.rejected`, JSON.stringify({ log: {} })],
    ];
    // 2 + 1 + 1 + 3 queued, plus the workout in the active slot (in progress or finished, not yet confirmed).
    expect(unsentCount(entries)).toBe(8);
  });

  it('counts the workouts kept aside as unreadable (.corrupt and .pending.corrupt), so Sign out warns', () => {
    expect(unsentCount([[`${logStoreKey('u1')}.corrupt`, JSON.stringify(['{a', '{b'])]])).toBe(2);
    expect(unsentCount([[`${logStoreKey('u1')}.pending.corrupt`, JSON.stringify(['{c'])]])).toBe(1);
    // An older single raw value (not a list) is one workout.
    expect(unsentCount([[`${logStoreKey('u1')}.corrupt`, '{old']])).toBe(1);
  });

  it('ignores empty, missing and unreadable values', () => {
    expect(
      unsentCount([
        [outboxKey('u1'), null],
        [formQueueKey('u1'), 'not json'],
        [foodQueueKey('u1', 'w'), '[]'],
        [outboxKey('u2'), '{}'],
        [logStoreKey('u1'), 'not json'],
        [logStoreKey('u2'), '"x"'],
      ]),
    ).toBe(0);
  });
});
