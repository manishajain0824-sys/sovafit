import { describe, expect, it } from 'vitest';
import {
  FOREGROUND_CHECK_INTERVAL_MS,
  UPDATE_RECOVERY_WINDOW_MS,
  otaAnalyticsProps,
  otaFailureKinds,
  shouldCheckOnForeground,
  shouldLetUpdateRecover,
} from './ota-update-logic';

describe('shouldLetUpdateRecover (crash during a downloaded update launch goes fatal so expo-updates rolls back)', () => {
  const downloaded = { updatesEnabled: true, isEmbeddedLaunch: false };
  it('lets a crash in the first seconds of a downloaded update through', () => {
    expect(shouldLetUpdateRecover(downloaded, 1000, 1000)).toBe(true);
    expect(shouldLetUpdateRecover(downloaded, 1000, 1000 + UPDATE_RECOVERY_WINDOW_MS - 1)).toBe(true);
  });
  it('shows the crash screen after the window', () => {
    expect(shouldLetUpdateRecover(downloaded, 1000, 1000 + UPDATE_RECOVERY_WINDOW_MS)).toBe(false);
  });
  it("shows the crash screen on the build's own JS, or with updates off (nothing to roll back to)", () => {
    expect(shouldLetUpdateRecover({ updatesEnabled: true, isEmbeddedLaunch: true }, 1000, 1000)).toBe(false);
    expect(shouldLetUpdateRecover({ updatesEnabled: false, isEmbeddedLaunch: false }, 1000, 1000)).toBe(false);
  });
  it('treats a clock that moved backwards as outside the window', () => {
    expect(shouldLetUpdateRecover(downloaded, 5000, 1000)).toBe(false);
  });
});

describe('shouldCheckOnForeground', () => {
  const now = 1_000_000_000_000;

  it('checks when it has never checked', () => {
    expect(shouldCheckOnForeground(null, now)).toBe(true);
  });

  it('waits 6 hours between checks', () => {
    expect(FOREGROUND_CHECK_INTERVAL_MS).toBe(6 * 60 * 60 * 1000);
    expect(shouldCheckOnForeground(now - FOREGROUND_CHECK_INTERVAL_MS + 1, now)).toBe(false);
    expect(shouldCheckOnForeground(now - FOREGROUND_CHECK_INTERVAL_MS, now)).toBe(true);
  });

  it('checks again when the clock went backwards', () => {
    expect(shouldCheckOnForeground(now + 60_000, now)).toBe(true);
  });
});

describe('otaAnalyticsProps', () => {
  it('names a downloaded update and its channel', () => {
    expect(otaAnalyticsProps({ updateId: 'abc-123', channel: 'production', isEmbeddedLaunch: false })).toEqual({
      ota_update_id: 'abc-123',
      ota_channel: 'production',
    });
  });

  it('says embedded for the JS shipped in the build, and none for a missing channel', () => {
    expect(otaAnalyticsProps({ updateId: 'abc-123', channel: null, isEmbeddedLaunch: true })).toEqual({
      ota_update_id: 'embedded',
      ota_channel: 'none',
    });
    expect(otaAnalyticsProps({ updateId: null, channel: 'staging', isEmbeddedLaunch: false }).ota_update_id).toBe('embedded');
  });
});

describe('otaFailureKinds', () => {
  it('lists the steps that failed', () => {
    expect(otaFailureKinds({})).toEqual([]);
    expect(otaFailureKinds({ checkError: new Error('offline') })).toEqual(['check']);
    expect(otaFailureKinds({ checkError: new Error('a'), downloadError: new Error('b') })).toEqual(['check', 'download']);
  });
});
