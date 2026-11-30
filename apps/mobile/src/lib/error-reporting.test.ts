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
vi.mock('expo-application', () => ({ nativeBuildVersion: '20', nativeApplicationVersion: '1.0.0' }));
vi.mock('expo-updates', () => ({ isEnabled: true, runtimeVersion: 'a1b2c3d4e5f6' }));
vi.mock('./ota-updates', () => ({
  otaProps: () => ({ ota_update_id: '0b6a8f7e-3c2d-4e1f-9a8b-7c6d5e4f3a2b', ota_channel: 'production' }),
}));

vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
const client = await import('./analytics/client');
const { FATAL_FLUSH_MS, installGlobalErrorHandlers, reportAppError, resetErrorReporting } = await import('./error-reporting');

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
