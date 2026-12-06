import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  report: vi.fn(),
  track: vi.fn(),
  permission: 'granted',
  rpc: vi.fn<(name: string, args: Record<string, unknown>) => Promise<{ error: null }>>(() => Promise.resolve({ error: null })),
  secret: null as string | null,
}));
vi.mock('./error-reporting', () => ({ reportError: h.report }));
vi.mock('./analytics/client', () => ({ track: h.track }));
vi.mock('expo-notifications', () => ({
  getPermissionsAsync: () => Promise.resolve(h.permission === 'granted' ? { granted: true, status: 'granted' } : { granted: false, status: 'denied' }),
  getDevicePushTokenAsync: () => Promise.resolve({ data: 'AB'.repeat(32) }),
  PermissionStatus: { UNDETERMINED: 'undetermined' },
}));
const app = vi.hoisted(() => ({ nativeApplicationVersion: '2.1.0', nativeBuildVersion: null as string | null }));
vi.mock('expo-application', () => app);
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('./supabase', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('./device-secret', () => ({ deviceSecret: () => Promise.resolve(h.secret) }));

type Push = typeof import('./push');
let registerDevice: Push['registerDevice'];
let registerErrorMessage: Push['registerErrorMessage'];

beforeEach(async () => {
  // A fresh module each time: push_status is once per app session.
  vi.resetModules();
  ({ registerDevice, registerErrorMessage } = await import('./push'));
  h.report.mockClear();
  h.track.mockClear();
  h.permission = 'granted';
  h.rpc.mockReset();
  h.rpc.mockResolvedValue({ error: null });
  app.nativeBuildVersion = null;
});

describe('registerDevice', () => {
  it('sends the install secret with the token', async () => {
    h.secret = 'c'.repeat(64);
    await registerDevice();
    expect(h.rpc).toHaveBeenCalledWith('register_push_device', { p_token: 'ab'.repeat(32), p_app_version: '2.1.0', p_secret: 'c'.repeat(64) });
  });

  it('without a secret (Keychain unavailable) sends what an older build sends', async () => {
    h.secret = null;
    await registerDevice();
    expect(h.rpc).toHaveBeenCalledWith('register_push_device', { p_token: 'ab'.repeat(32), p_app_version: '2.1.0' });
  });
});

describe('registerDevice: build number', () => {
  it('sends the build number when the app has one', async () => {
    h.secret = null;
    app.nativeBuildVersion = '7';
    await registerDevice();
    expect(h.rpc).toHaveBeenCalledWith('register_push_device', { p_token: 'ab'.repeat(32), p_app_version: '2.1.0', p_app_build: 7 });
  });

  it('leaves it out when it is not a whole number', async () => {
    h.secret = null;
    app.nativeBuildVersion = '7.1';
    await registerDevice();
    expect(h.rpc).toHaveBeenCalledWith('register_push_device', { p_token: 'ab'.repeat(32), p_app_version: '2.1.0' });
  });
});

describe('registerErrorMessage', () => {
  it('names the likely cause when the token is tied to another install', () => {
    const e = { code: '42501', message: 'this push token belongs to another device' };
    expect(registerErrorMessage(e, true)).toMatch(/tied to another install's secret \(this install sent a different one\)/);
    expect(registerErrorMessage(e, false)).toMatch(/sent none/);
  });

  it('passes other errors through', () => {
    expect(registerErrorMessage({ code: '42501', message: 'not signed in' }, true)).toBe('not signed in');
  });
});

describe('registerDevice: error tracking and push_status', () => {
  it('reports a refused register to error tracking (area push) and records push_status registered:false', async () => {
    h.secret = null;
    h.rpc.mockResolvedValue({ error: { message: 'permission denied for device', code: '42501' } } as never);
    await registerDevice();
    expect(h.report).toHaveBeenCalledTimes(1);
    expect(h.report.mock.calls[0]?.[0]).toBe('push');
    expect(h.track).toHaveBeenCalledWith('push_status', { permission: 'granted', registered: false, build: 0 });
  });

  it('records push_status registered:true once per session', async () => {
    h.secret = null;
    app.nativeBuildVersion = '21';
    await registerDevice();
    await registerDevice();
    expect(h.report).not.toHaveBeenCalled();
    expect(h.track).toHaveBeenCalledTimes(1);
    expect(h.track).toHaveBeenCalledWith('push_status', { permission: 'granted', registered: true, build: 21 });
  });

  it('records the permission when it is not granted', async () => {
    h.permission = 'denied';
    await registerDevice();
    expect(h.track).toHaveBeenCalledWith('push_status', { permission: 'denied', registered: false, build: 0 });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it('does not report a lost connection (offline is not a bug) but still records push_status', async () => {
    h.secret = null;
    h.rpc.mockResolvedValue({ error: { message: 'TypeError: Network request failed', code: '' } } as never);
    await registerDevice();
    expect(h.report).not.toHaveBeenCalled();
    expect(h.track).toHaveBeenCalledWith('push_status', { permission: 'granted', registered: false, build: 0 });
  });
});
