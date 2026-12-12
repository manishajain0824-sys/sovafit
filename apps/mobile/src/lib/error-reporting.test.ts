import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const capture = vi.fn();
const flush = vi.fn(() => Promise.resolve());

vi.mock('posthog-react-native', () => ({
  default: class {
    capture = capture;
    flush = flush;
    optedOut = false;
    optOut = () => Promise.resolve();
    optIn = () => Promise.resolve();
    identify = vi.fn();
    reset = vi.fn();
  },
}));
const platform = vi.hoisted((): { OS: string; Version: string | number } => ({ OS: 'ios', Version: '18.2' }));
vi.mock('react-native', () => ({ Platform: platform }));
const storage = vi.hoisted(() => ({ get: vi.fn((): Promise<string | null> => Promise.resolve(null)), set: vi.fn<(key: string, value: string) => Promise<void>>(() => Promise.resolve()) }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: storage.get, setItem: storage.set } }));
vi.mock('expo-application', () => ({ nativeBuildVersion: '20', nativeApplicationVersion: '1.0.0' }));
vi.mock('expo-updates', () => ({ isEnabled: true, runtimeVersion: 'a1b2c3d4e5f6' }));
vi.mock('./ota-updates', () => ({
  otaProps: () => ({ ota_update_id: '0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b', ota_channel: 'production' }),
}));

vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
const client = await import('./analytics/client');
const { DAILY_CAP, FATAL_FLUSH_MS, errorTags, installGlobalErrorHandlers, reportAppError, reportError, resetErrorReporting } = await import('./error-reporting');

/** An error whose message and stack carry personal data and Metro's query string. */
const leaky = (msg = 'Cannot read weight of Luca Patel luca@example.com') => {
  const e = new TypeError(msg);
  e.stack = `TypeError: ${msg}\n    at LogSet (http://localhost:8081/index.bundle//&platform=ios&dev=false:10:20)`;
  return e;
};

beforeEach(() => {
  resetErrorReporting();
  capture.mockClear();
  flush.mockClear();
  client.setUsageSharing(true);
});
afterEach(() => vi.useRealTimers());

describe('reportAppError', () => {
  it('sends type, place, build and over-the-air update tags, never the message', () => {
    client.screen('log/[id]');
    reportAppError(leaky(), 'app:boundary');
    expect(capture).toHaveBeenCalledOnce();
    const [event, props] = capture.mock.calls[0] as [string, Record<string, unknown>];
    expect(event).toBe('$exception');
    expect(props).toMatchObject({
      where: 'app:boundary',
      code: 'client_error',
      screen: 'log/[id]',
      app_build: '20',
      app_version: '1.0.0',
      ota_update_id: '0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b',
      ota_channel: 'production',
      ota_runtime_version: 'a1b2c3d4e5f6',
    });
    expect(JSON.stringify(props)).not.toMatch(/Luca|luca|example|platform=/);
  });

  it('sends nothing when the person switched usage statistics off, and does not count it against the limit', () => {
    client.setUsageSharing(false);
    reportAppError(leaky(), 'app:global');
    expect(capture).not.toHaveBeenCalled();
    client.setUsageSharing(true);
    reportAppError(leaky(), 'app:global');
    expect(capture).toHaveBeenCalledOnce();
  });

  it('waits for the usage-statistics answer, and drops the report when it is off', () => {
    client.holdUsageSharing();
    reportAppError(leaky(), 'app:global');
    expect(capture).not.toHaveBeenCalled();
    client.setUsageSharing(false);
    expect(capture).not.toHaveBeenCalled();
  });

  it('rate limits the same error', () => {
    for (let i = 0; i < 10; i++) reportAppError(leaky(), 'app:global');
    expect(capture).toHaveBeenCalledOnce();
  });
});

describe('installGlobalErrorHandlers', () => {
  function fakeErrorUtils() {
    const previous = vi.fn();
    let handler: ((e: unknown, fatal?: boolean) => void) | undefined;
    return {
      previous,
      call: (e: unknown, fatal?: boolean) => handler!(e, fatal),
      utils: { getGlobalHandler: () => previous, setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => (handler = h) },
    };
  }

  it('reports, then hands a non-fatal error straight to the previous handler', () => {
    const f = fakeErrorUtils();
    installGlobalErrorHandlers({ ErrorUtils: f.utils }, true);
    const err = leaky();
    f.call(err, false);
    expect(capture.mock.calls[0][1]).toMatchObject({ where: 'app:global' });
    expect(f.previous).toHaveBeenCalledWith(err, false);
  });

  it('a fatal error is reported and flushed before the previous handler closes the app', async () => {
    const f = fakeErrorUtils();
    installGlobalErrorHandlers({ ErrorUtils: f.utils }, true);
    const err = leaky();
    f.call(err, true);
    expect(capture.mock.calls[0][1]).toMatchObject({ where: 'app:fatal' });
    expect(flush).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(f.previous).toHaveBeenCalledWith(err, true));
  });

  it('a stuck flush still lets the app close within the limit', async () => {
    vi.useFakeTimers();
    flush.mockImplementationOnce(() => new Promise(() => undefined));
    const f = fakeErrorUtils();
    installGlobalErrorHandlers({ ErrorUtils: f.utils }, true);
    f.call(leaky(), true);
    await vi.advanceTimersByTimeAsync(FATAL_FLUSH_MS);
    expect(f.previous).toHaveBeenCalledOnce();
  });

  it('tracks unhandled promise rejections in release builds only', () => {
    const enable = vi.fn();
    installGlobalErrorHandlers({ HermesInternal: { enablePromiseRejectionTracker: enable } }, true);
    expect(enable).not.toHaveBeenCalled();
    resetErrorReporting();
    installGlobalErrorHandlers({ HermesInternal: { enablePromiseRejectionTracker: enable } }, false);
    const opts = enable.mock.calls[0][0] as { onUnhandled: (id: number, e: unknown) => void };
    opts.onUnhandled(1, 'Luca Patel');
    expect(capture.mock.calls[0][1]).toMatchObject({ where: 'app:rejection' });
    expect(JSON.stringify(capture.mock.calls[0])).not.toMatch(/Luca/);
  });
});

describe('reportError (areas)', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  beforeEach(() => {
    storage.get.mockClear();
    storage.set.mockClear();
    storage.get.mockResolvedValue(null);
  });

  it('sends area, kind, fingerprint, extra and build tags, never message text', async () => {
    reportError('push', new Error('rpc failed for luca@example.com token ' + 'ab'.repeat(32) + ' id 0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b'), { step: 'register' });
    await settle();
    expect(capture).toHaveBeenCalledTimes(1);
    const [name, props] = capture.mock.calls[0] as [string, Record<string, unknown>];
    expect(name).toBe('$exception');
    expect(props.where).toBe('app:push');
    expect(props.error_kind).toBe('unknown');
    expect(props.fingerprint).toMatch(/^[0-9a-f]{12}$/);
    expect(props.detail).toBeUndefined();
    expect(props.extra).toEqual({ step: 'register' });
    expect(props.app_build).toBe('20');
    expect(props.ios_version).toBe('18.2');
    expect(props.ota_update_id).toBeDefined();
    expect(JSON.stringify(props)).not.toMatch(/luca|example\.com/);
  });

  it('sends a service error as code, status and kind only, never its message', async () => {
    reportError('push', Object.assign(new Error('invalid input syntax for type uuid: "Luca Rossi"'), { code: '22P02', status: 400 }));
    await settle();
    const props = capture.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(props.error_code).toBe('22P02');
    expect(props.http_status).toBe(400);
    expect(JSON.stringify(props)).not.toMatch(/Luca|Rossi|invalid input/);
  });

  it('reports racing on first load all see the saved count', async () => {
    storage.get.mockResolvedValue(JSON.stringify({ day: new Date().toISOString().slice(0, 10), count: DAILY_CAP - 1 }));
    for (let i = 0; i < 4; i++) reportError('other', new Error(`race ${'y'.repeat(i)}`));
    await settle();
    expect(capture).toHaveBeenCalledTimes(1);
    expect(storage.get).toHaveBeenCalledTimes(1);
  });

  it('sends the same failure once per session', async () => {
    for (let i = 0; i < 4; i++) reportError('sync', new Error('boom'));
    await settle();
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it('stops at the daily cap, kept across launches', async () => {
    for (let i = 0; i < DAILY_CAP + 5; i++) {
      resetErrorReporting_keepDaily();
      reportError('other', new Error(`distinct failure number ${String.fromCharCode(97 + (i % 26))}${'x'.repeat(i)}`));
      await settle();
    }
    expect(capture.mock.calls.length).toBe(DAILY_CAP);
    const saved = JSON.parse(storage.set.mock.calls.at(-1)?.[1] ?? '{}') as { count: number };
    expect(saved.count).toBe(DAILY_CAP);
  });

  it('starts the day count from what was saved', async () => {
    storage.get.mockResolvedValue(JSON.stringify({ day: new Date().toISOString().slice(0, 10), count: DAILY_CAP }));
    reportError('photo', new Error('x'));
    await settle();
    expect(capture).not.toHaveBeenCalled();
  });

  it('sends nothing, and counts nothing, when usage statistics are off', async () => {
    client.setUsageSharing(false);
    reportError('push', new Error('boom'));
    await settle();
    expect(capture).not.toHaveBeenCalled();
    expect(storage.set).not.toHaveBeenCalled();
    client.setUsageSharing(true);
    reportError('push', new Error('boom'));
    await settle();
    expect(capture).toHaveBeenCalledTimes(1);
  });

  it('holds the report until the answer is known, then drops it if off', async () => {
    client.holdUsageSharing();
    reportError('push', new Error('boom'));
    await settle();
    expect(capture).not.toHaveBeenCalled();
    client.setUsageSharing(false);
    expect(capture).not.toHaveBeenCalled();
  });

  it('never throws', () => {
    expect(() => reportError('other', undefined)).not.toThrow();
    expect(() => reportError('other', { get message(): string { throw new Error('x'); } })).not.toThrow();
  });
});

/** A new app launch for the session-only memory, but the same install (the saved day count stays). */
function resetErrorReporting_keepDaily() {
  const saved = storage.set.mock.calls.at(-1)?.[1];
  resetErrorReporting();
  storage.get.mockResolvedValue(saved ?? null);
}

describe('errorTags (OS)', () => {
  afterEach(() => {
    platform.OS = 'ios';
    platform.Version = '18.2';
  });
  it('iOS keeps ios_version and adds nothing new', () => {
    const tags = errorTags();
    expect(tags.ios_version).toBe('18.2');
    expect(tags.os).toBeUndefined();
    expect(tags.os_version).toBeUndefined();
  });
  it('Android tags os and its API level, never an ios_version', () => {
    platform.OS = 'android';
    platform.Version = 35;
    const tags = errorTags();
    expect(tags).toMatchObject({ os: 'android', os_version: '35', ios_version: null });
  });
});
