import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./error-reporting', () => ({ reportError: vi.fn() }));
vi.mock('./analytics/client', () => ({ track: vi.fn() }));

// The permission answers per platform (the Android emulator check, 1 Dec 2026). iOS keeps its old mapping.
const { platform, getPermissionsAsync, requestPermissionsAsync, setNotificationChannelAsync } = vi.hoisted(() => ({
  platform: { OS: String('ios') },
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(() => Promise.resolve({ granted: true })),
  setNotificationChannelAsync: vi.fn(() => Promise.resolve(null)),
}));
vi.mock('expo-notifications', () => ({
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  AndroidImportance: { DEFAULT: 3, HIGH: 4 },
}));
vi.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0' }));
vi.mock('react-native', () => ({ Platform: platform }));
vi.mock('./supabase', () => ({ supabase: {} }));
vi.mock('./device-secret', () => ({ deviceSecret: () => Promise.resolve(null) }));

import { osPermission, requestPushPermission } from './push';

beforeEach(() => {
  getPermissionsAsync.mockReset();
  requestPermissionsAsync.mockClear();
  setNotificationChannelAsync.mockClear();
});

describe('osPermission', () => {
  it('iOS: denied stays denied even when it could ask again', async () => {
    platform.OS = 'ios';
    getPermissionsAsync.mockResolvedValue({ granted: false, status: 'denied', canAskAgain: true });
    expect(await osPermission()).toBe('denied');
  });

  it('Android: not yet asked (denied, can ask again) is undetermined, so Turn on shows the prompt', async () => {
    platform.OS = 'android';
    getPermissionsAsync.mockResolvedValue({ granted: false, status: 'denied', canAskAgain: true });
    expect(await osPermission()).toBe('undetermined');
  });

  it('Android: refused for good is denied (Turn on in Settings)', async () => {
    platform.OS = 'android';
    getPermissionsAsync.mockResolvedValue({ granted: false, status: 'denied', canAskAgain: false });
    expect(await osPermission()).toBe('denied');
  });
});

describe('requestPushPermission', () => {
  it('Android: makes a channel first, or the system prompt never shows', async () => {
    platform.OS = 'android';
    expect(await requestPushPermission()).toBe(true);
    // Every channel (push-channels.ts), all made before the prompt.
    expect(setNotificationChannelAsync).toHaveBeenCalledTimes(4);
    expect(Math.max(...setNotificationChannelAsync.mock.invocationCallOrder)).toBeLessThan(requestPermissionsAsync.mock.invocationCallOrder[0]);
  });

  it('iOS: no channel', async () => {
    platform.OS = 'ios';
    expect(await requestPushPermission()).toBe(true);
    expect(setNotificationChannelAsync).not.toHaveBeenCalled();
  });
});
