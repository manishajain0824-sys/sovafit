import { beforeEach, describe, expect, it, vi } from 'vitest';
// Loaded here, not first inside a test: reading its ~300 files on a busy computer used up the test's 5 seconds.
import '@caltracker/shared';

const h = vi.hoisted(() => ({
  platform: { OS: String('android') },
  setNotificationChannelAsync: vi.fn((...args: unknown[]) => Promise.resolve(args.length > 0 ? null : null)),
}));
vi.mock('expo-notifications', () => ({
  setNotificationChannelAsync: h.setNotificationChannelAsync,
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
}));
vi.mock('react-native', () => ({ Platform: h.platform }));

beforeEach(() => {
  vi.resetModules();
  h.setNotificationChannelAsync.mockClear();
});

describe('ensurePushChannels', () => {
  it('Android: makes the fixed channels once per session', async () => {
    h.platform.OS = 'android';
    const { ensurePushChannels, ANDROID_CHANNELS } = await import('./push-channels');
    await ensurePushChannels();
    await ensurePushChannels();
    expect(ANDROID_CHANNELS).toMatchInlineSnapshot(`
      [
        {
          "id": "default",
          "name": "Sovafit",
        },
        {
          "id": "workouts",
          "name": "Workouts",
        },
        {
          "id": "coach",
          "name": "Your coach",
        },
        {
          "id": "community",
          "name": "Community",
        },
      ]
    `);
    expect(h.setNotificationChannelAsync.mock.calls.map((c) => c[0])).toEqual(['default', 'workouts', 'coach', 'community']);
  });

  it('Android: a failure is retried on the next call, never thrown', async () => {
    h.platform.OS = 'android';
    h.setNotificationChannelAsync.mockRejectedValueOnce(new Error('boom'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { ensurePushChannels } = await import('./push-channels');
    await ensurePushChannels();
    await ensurePushChannels();
    expect(h.setNotificationChannelAsync).toHaveBeenCalledTimes(8);
    warn.mockRestore();
  });

  it('iOS: nothing', async () => {
    h.platform.OS = 'ios';
    const { ensurePushChannels } = await import('./push-channels');
    await ensurePushChannels();
    expect(h.setNotificationChannelAsync).not.toHaveBeenCalled();
  });
});
