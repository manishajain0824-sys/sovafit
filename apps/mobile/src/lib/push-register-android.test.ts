import { beforeEach, describe, expect, it, vi } from 'vitest';
// Loaded here, not first inside a test: reading its ~300 files on a busy computer used up the test's 5 seconds.
import '@caltracker/shared';

// Android registration (Android plan, task B4). The iOS calls are covered, unchanged, in push-register.test.ts.
const FCM = 'dQw4w9WgXcQ:APA91bH-Ab_Cd' + 'Xy'.repeat(60);
const h = vi.hoisted(() => ({
  rpc: vi.fn<(name: string, args: Record<string, unknown>) => Promise<{ error: null }>>(() => Promise.resolve({ error: null })),
  token: '',
}));
vi.mock('./error-reporting', () => ({ reportError: vi.fn() }));
vi.mock('./analytics/client', () => ({ track: vi.fn() }));
vi.mock('expo-notifications', () => ({
  getPermissionsAsync: () => Promise.resolve({ granted: true, status: 'granted' }),
  getDevicePushTokenAsync: () => Promise.resolve({ type: 'android', data: h.token }),
  PermissionStatus: { UNDETERMINED: 'undetermined' },
}));
vi.mock('expo-application', () => ({ nativeApplicationVersion: '1.0.0', nativeBuildVersion: '20' }));
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('./supabase', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('./device-secret', () => ({ deviceSecret: () => Promise.resolve('s'.repeat(43)) }));

beforeEach(() => {
  vi.resetModules();
  h.rpc.mockClear();
  h.token = FCM;
});

describe('registerDevice on Android', () => {
  it('registers the FCM token verbatim (case and colon kept) with p_platform android', async () => {
    const { registerDevice } = await import('./push');
    await registerDevice();
    expect(h.rpc).toHaveBeenCalledWith('register_push_device', {
      p_token: FCM,
      p_app_version: '1.0.0',
      p_secret: 's'.repeat(43),
      p_app_build: 20,
      p_platform: 'android',
    });
  });

  it('unregisters the same verbatim token', async () => {
    const { registerDevice, unregisterDevice } = await import('./push');
    await registerDevice();
    await unregisterDevice();
    expect(h.rpc).toHaveBeenLastCalledWith('unregister_push_device', { p_token: FCM });
  });
});
