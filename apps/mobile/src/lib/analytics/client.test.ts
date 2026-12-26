import { afterEach, describe, expect, it, vi } from 'vitest';
// Loaded here, not first inside a test: reading its ~300 files on a busy computer used up the test's 5 seconds.
import '@caltracker/shared';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.doUnmock('posthog-react-native');
});

function mockPostHog(capture: (...a: unknown[]) => void) {
  const ctor = vi.fn();
  vi.doMock('posthog-react-native', () => ({
    default: class {
      constructor(...a: unknown[]) {
        ctor(...a);
      }
      capture = capture;
      reset = vi.fn();
    },
  }));
  return ctor;
}

describe('track (phone)', () => {
  it('does nothing without a key', async () => {
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', '');
    const capture = vi.fn();
    const ctor = mockPostHog(capture);
    const { track, setUsageSharing } = await import('./client');
    setUsageSharing(true);
    track('app_opened');
    expect(ctor).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
  });

  it('never throws when PostHog throws', async () => {
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
    mockPostHog(() => {
      throw new Error('boom');
    });
    const { track, setUsageSharing } = await import('./client');
    setUsageSharing(true);
    expect(() => track('app_opened')).not.toThrow();
  });

  it('sends sanitized properties and turns off session replay and touch text', async () => {
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
    const capture = vi.fn();
    const ctor = mockPostHog(capture);
    const { track, setUsageSharing } = await import('./client');
    setUsageSharing(true);
    track('task_completed', { task: 'log_meal', calories: 500 });
    expect(capture).toHaveBeenCalledWith('task_completed', { task: 'log_meal' });
    expect(ctor.mock.calls[0]?.[1]).toMatchObject({ enableSessionReplay: false });
  });

  it('reset drops open tasks', async () => {
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
    const capture = vi.fn();
    mockPostHog(capture);
    const { getTaskTracker, resetAnalytics, setUsageSharing } = await import('./client');
    setUsageSharing(true);
    getTaskTracker().start('log_workout');
    resetAnalytics();
    getTaskTracker().complete('log_workout');
    expect(capture.mock.calls.map((c: unknown[]) => c[0])).toEqual(['task_started']);
  });
});

describe('identifyPerson (phone)', () => {
  it('identifies again once the coach workspace is known', async () => {
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
    const identify = vi.fn();
    vi.doMock('posthog-react-native', () => ({ default: class { capture = vi.fn(); identify = identify; reset = vi.fn(); } }));
    const { identifyPerson, setUsageSharing } = await import('./client');
    setUsageSharing(true);
    const base = { id: 'u1', email: 'a@example.com' };
    identifyPerson({ ...base, workspaceId: null });
    identifyPerson({ ...base, workspaceId: null });
    identifyPerson({ ...base, workspaceId: 'w1' });
    expect(identify).toHaveBeenCalledTimes(2);
    expect(identify.mock.calls[1]?.[1]).toMatchObject({ workspace_id: 'w1' });
  });

  it('sends the id only: no name or email, and unsets the ones older builds sent', async () => {
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
    // SHA-256 of owner@example.com: the app gets hashes only, never the addresses.
    vi.stubEnv('EXPO_PUBLIC_ANALYTICS_INTERNAL_EMAIL_HASHES', 'c8cd3c6427301eaf6665bccacd65ddb614527acc843a15463e3faba57124c351');
    const identify = vi.fn();
    const capture = vi.fn();
    vi.doMock('posthog-react-native', () => ({ default: class { capture = capture; identify = identify; reset = vi.fn(); } }));
    const { identifyPerson, setUsageSharing } = await import('./client');
    setUsageSharing(true);
    identifyPerson({ id: 'u1', email: 'owner+smoke@example.com', workspaceId: 'w1' });
    expect(identify).toHaveBeenCalledWith('u1', { role: 'client', workspace_id: 'w1', internal: true });
    expect(JSON.stringify(identify.mock.calls)).not.toContain('example.com');
    const unset = capture.mock.calls.find((c: unknown[]) => c[0] === '$set')?.[1] as { $unset: string[] } | undefined;
    expect(unset?.$unset).toEqual(expect.arrayContaining(['name', 'email', 'workspace_name']));
  });
});

describe('usage statistics switch (phone)', () => {
  function mockOptable() {
    const capture = vi.fn();
    const identify = vi.fn();
    const screen = vi.fn(() => Promise.resolve());
    const state = { optedOut: false };
    const optOut = vi.fn(() => {
      state.optedOut = true;
      return Promise.resolve();
    });
    const optIn = vi.fn(() => {
      state.optedOut = false;
      return Promise.resolve();
    });
    vi.doMock('posthog-react-native', () => ({
      default: class {
        capture = capture;
        identify = identify;
        screen = screen;
        reset = vi.fn();
        optOut = optOut;
        optIn = optIn;
        get optedOut() {
          return state.optedOut;
        }
      },
    }));
    return { capture, identify, screen, optOut, optIn };
  }

  it('off: opts the SDK out (kept across launches) and sends nothing', async () => {
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
    const ph = mockOptable();
    const { identifyPerson, screen, setUsageSharing, track } = await import('./client');
    setUsageSharing(false);
    expect(ph.optOut).toHaveBeenCalledOnce();
    track('app_opened');
    screen('today');
    identifyPerson({ id: 'u1', email: 'a@example.com', workspaceId: 'w1' });
    expect(ph.capture).not.toHaveBeenCalled();
    expect(ph.screen).not.toHaveBeenCalled();
    expect(ph.identify).not.toHaveBeenCalled();
  });

  it('back on: opts in and names the person again', async () => {
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
    const ph = mockOptable();
    const { identifyPerson, setUsageSharing, track } = await import('./client');
    setUsageSharing(false);
    identifyPerson({ id: 'u1', email: 'a@example.com', workspaceId: 'w1' });
    setUsageSharing(true);
    expect(ph.optIn).toHaveBeenCalledOnce();
    expect(ph.identify).toHaveBeenCalledOnce();
    track('app_opened');
    expect(ph.capture.mock.calls.map((c: unknown[]) => c[0])).toContain('app_opened');
  });

  it('before the answer: our events wait, the SDK\'s own are dropped; on sends what waited', async () => {
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
    const ctor = vi.fn();
    const capture = vi.fn();
    vi.doMock('posthog-react-native', () => ({
      default: class {
        constructor(...a: unknown[]) {
          ctor(...a);
        }
        capture = capture;
        screen = vi.fn(() => Promise.resolve());
        identify = vi.fn();
        reset = vi.fn();
        optedOut = false;
      },
    }));
    const { getAnalyticsClient, holdUsageSharing, setUsageSharing, track } = await import('./client');
    getAnalyticsClient();
    const beforeSendFn = (ctor.mock.calls[0]?.[1] as { before_send: (e: unknown) => unknown }).before_send;
    const sdkEvent = { event: '$autocapture', properties: {} };
    expect(beforeSendFn(sdkEvent)).toBeNull();
    track('app_opened');
    expect(capture).not.toHaveBeenCalled();
    setUsageSharing(true);
    expect(capture.mock.calls.map((c: unknown[]) => c[0])).toEqual(['app_opened']);
    expect(beforeSendFn(sdkEvent)).not.toBeNull();

    // Someone else signs in: held again, and their "off" drops what waited.
    holdUsageSharing();
    track('app_opened');
    expect(beforeSendFn(sdkEvent)).toBeNull();
    setUsageSharing(false);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(beforeSendFn(sdkEvent)).toBeNull();
  });

  it('on when already on does not touch the SDK', async () => {
    vi.stubEnv('EXPO_PUBLIC_POSTHOG_KEY', 'phc_test');
    const ph = mockOptable();
    const { setUsageSharing } = await import('./client');
    setUsageSharing(true);
    expect(ph.optIn).not.toHaveBeenCalled();
    expect(ph.optOut).not.toHaveBeenCalled();
  });
});
