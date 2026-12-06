import { afterEach, describe, expect, it, vi } from 'vitest';

// The first test pays for loading client.ts and its imports (see client.test.ts).
vi.setConfig({ testTimeout: 30_000 });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.doUnmock('posthog-js');
});

const fake = () => ({
  init: vi.fn(),
  capture: vi.fn(),
  opt_out_capturing: vi.fn(),
  opt_in_capturing: vi.fn(),
  has_opted_out_capturing: vi.fn(() => false),
  stopSessionRecording: vi.fn(),
});

/** An error whose message and stack carry personal data and a query string. */
const leaky = () => {
  const e = new TypeError('Cannot read name of Luca Patel luca@example.com');
  e.stack =
    'TypeError: Cannot read name of Luca Patel luca@example.com\n    at Row (https://coach.sovafit.app/_next/static/chunks/a.js?dpl=x:1:2)';
  return e;
};

describe('reportClientError (web)', () => {
  it("sends the type, place, build and stack, never the message; PostHog's own exception capture is off", async () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test');
    vi.stubEnv('NEXT_PUBLIC_SOVAFIT_BUILD', 'production:0123456789abcdef');
    const ph = fake();
    vi.doMock('posthog-js', () => ({ default: ph }));
    const { initAnalytics, reportClientError } = await import('./client');
    initAnalytics();
    expect(ph.init.mock.calls[0]![1]).toMatchObject({ capture_exceptions: false });
    reportClientError(leaky(), 'page:global');
    expect(ph.capture).toHaveBeenCalledOnce();
    const [event, props] = ph.capture.mock.calls[0]! as [string, Record<string, unknown>];
    expect(event).toBe('$exception');
    expect(props).toMatchObject({ where: 'page:global', code: 'client_error', app_env: 'production', app_version: '0123456789ab' });
    expect(JSON.stringify(props)).not.toMatch(/Luca|luca|example|dpl=/);
  });

  it('sends nothing before PostHog runs, or when the coach switched usage statistics off', async () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test');
    const ph = fake();
    vi.doMock('posthog-js', () => ({ default: ph }));
    const { initAnalytics, reportClientError, setUsageSharing } = await import('./client');
    reportClientError(leaky(), 'page:global');
    initAnalytics();
    setUsageSharing(false);
    reportClientError(leaky(), 'page:boundary');
    expect(ph.capture).not.toHaveBeenCalled();
  });

  it('rate limits repeats and never throws', async () => {
    vi.stubEnv('NEXT_PUBLIC_POSTHOG_KEY', 'phc_test');
    const ph = fake();
    vi.doMock('posthog-js', () => ({ default: ph }));
    const { initAnalytics, reportClientError } = await import('./client');
    initAnalytics();
    for (let i = 0; i < 20; i++) reportClientError(leaky(), 'page:global');
    expect(ph.capture).toHaveBeenCalledOnce();
    ph.capture.mockImplementation(() => {
      throw new Error('boom');
    });
    expect(() => reportClientError(leaky(), 'page:boundary')).not.toThrow();
  });
});
