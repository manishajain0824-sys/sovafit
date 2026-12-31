import { WorkoutDoc, startLogFromWorkout } from '@caltracker/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lockCardPlan, parseLockTicks } from './lock-card-model';
import { workoutNotification } from './workout-notification-model';

type Response = { actionIdentifier: string; notification: { request: { identifier: string; content: { data: unknown } } } };

const h = vi.hoisted(() => ({
  scheduled: [] as { identifier: string; content: Record<string, unknown>; trigger: unknown }[],
  dismissed: [] as string[],
  respond: null as ((r: Response) => void) | null,
  stored: new Map<string, string>(),
}));

vi.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove: () => undefined }) } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (k: string) => Promise.resolve(h.stored.get(k) ?? null),
    setItem: (k: string, v: string) => {
      h.stored.set(k, v);
      return Promise.resolve();
    },
  },
}));
vi.mock('expo-notifications', () => ({
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  AndroidImportance: { LOW: 2 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
  AndroidNotificationPriority: { LOW: 'low' },
  getPermissionsAsync: () => Promise.resolve({ granted: true }),
  setNotificationChannelAsync: vi.fn(() => Promise.resolve(null)),
  setNotificationCategoryAsync: vi.fn(() => Promise.resolve(null)),
  scheduleNotificationAsync: (r: { identifier: string; content: Record<string, unknown>; trigger: unknown }) => {
    h.scheduled.push(r);
    return Promise.resolve(r.identifier);
  },
  dismissNotificationAsync: (id: string) => {
    h.dismissed.push(id);
    return Promise.resolve();
  },
  addNotificationResponseReceivedListener: (l: (r: Response) => void) => {
    h.respond = l;
    return { remove: () => undefined };
  },
  getLastNotificationResponseAsync: () => Promise.resolve(null),
  clearLastNotificationResponseAsync: () => Promise.resolve(),
}));

const { workoutNotificationNative: android } = await import('./workout-notification');

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = '2026-12-08T10:00:00.000Z';
const set = () => ({ id: uuid(), setType: 'normal', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 20, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 90, note: null });
const log = startLogFromWorkout(
  WorkoutDoc.parse({
    id: uuid(),
    name: 'Legs',
    notes: null,
    sections: [],
    blocks: [{ id: uuid(), sectionId: null, kind: 'straight', exercises: [{ id: uuid(), exerciseId: uuid(), exerciseName: 'Squat', trackingType: 'weight_reps', note: null, sets: [set(), set()] }] }],
  }),
  uuid,
  NOW,
);
const plan = lockCardPlan(log, 'kg', {}, undefined, Date.parse(NOW))!;
/** A press on the notification as it shows now. */
const tap = (actionIdentifier: string) =>
  h.respond!({ actionIdentifier, notification: { request: { identifier: 'caltracker.workout', content: { data: workoutNotification(plan, []).data } } } });

describe('Android workout notification', () => {
  beforeEach(() => {
    h.scheduled.length = 0;
    h.dismissed.length = 0;
  });

  it('posts an ongoing, silent notification on its own channel, replaced in place', async () => {
    await android.show(JSON.stringify(plan));
    expect(h.scheduled).toHaveLength(1);
    expect(h.scheduled[0]).toMatchObject({
      identifier: 'caltracker.workout',
      content: { title: 'Squat', sticky: true, autoDismiss: false, sound: false, categoryIdentifier: 'workout-log-set' },
      trigger: { channelId: 'workout' },
    });
    // The same plan again (a keystroke that changed nothing shown) is not posted again.
    await android.show(JSON.stringify(plan));
    expect(h.scheduled).toHaveLength(1);
  });

  it('✓ Log set queues a tick, shows the next set at once and tells the bridge', async () => {
    await android.show(JSON.stringify(plan));
    const onTick = vi.fn();
    const sub = android.addListener('onTick', onTick);
    tap('log-set');
    await vi.waitFor(() => expect(h.scheduled.length).toBeGreaterThan(0));
    const ticks = parseLockTicks(android.pendingTicks());
    expect(ticks).toHaveLength(1);
    expect(ticks[0]).toMatchObject({ logId: log.id, setId: log.blocks[0].exercises[0].sets[0].id, values: { reps: 10, weightKg: 20 } });
    expect(onTick).toHaveBeenCalledTimes(1);
    expect(String(h.scheduled.at(-1)!.content.body).startsWith('Set 2 of 2')).toBe(true);
    // Kept on the phone until applied.
    expect(parseLockTicks(h.stored.get('caltracker.lockCard.androidTicks'))).toHaveLength(1);
    android.clearTicks(ticks.map((t) => t.id));
    expect(parseLockTicks(android.pendingTicks())).toEqual([]);
    sub.remove();
  });

  it('a tap opens the logger on the set shown', async () => {
    await android.show(JSON.stringify(plan));
    const open = vi.fn();
    const off = android.onOpen(open);
    tap('expo.modules.notifications.actions.DEFAULT');
    expect(open).toHaveBeenCalledWith({ pathname: '/log/[id]', params: { id: log.id, set: log.blocks[0].exercises[0].sets[0].id } });
    off();
  });

  it('end removes it', async () => {
    await android.end();
    expect(h.dismissed).toEqual(['caltracker.workout']);
  });

  // Android removes the notification on a tap (seen on the emulator, 31 Dec): the same content must be posted again.
  it('posts the notification again after a tap on it opens the app', async () => {
    await android.end();
    await android.show(JSON.stringify(plan));
    expect(h.scheduled).toHaveLength(1);
    tap('expo.modules.notifications.actions.DEFAULT');
    await vi.waitFor(() => expect(h.scheduled).toHaveLength(2));
    expect(h.scheduled[1]!.content).toEqual(h.scheduled[0]!.content);
  });
});
