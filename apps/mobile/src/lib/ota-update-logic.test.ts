import { describe, expect, it } from 'vitest';
import {
  FOREGROUND_CHECK_INTERVAL_MS,
  otaAnalyticsProps,
  otaFailureKinds,
  shouldCheckOnForeground,
} from './ota-update-logic';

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
