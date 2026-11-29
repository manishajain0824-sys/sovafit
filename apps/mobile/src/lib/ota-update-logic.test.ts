import { describe, expect, it } from 'vitest';
import { FOREGROUND_CHECK_INTERVAL_MS, otaAnalyticsProps, shouldCheckOnForeground } from './ota-update-logic';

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
    expect(
      otaAnalyticsProps({ updateId: 'abc-123', channel: 'production', isEmbeddedLaunch: false, isEmergencyLaunch: false }),
    ).toEqual({ ota_update_id: 'abc-123', ota_channel: 'production', ota_emergency: false });
  });

  it('says embedded for the JS shipped in the build', () => {
    expect(
      otaAnalyticsProps({ updateId: 'abc-123', channel: 'staging', isEmbeddedLaunch: true, isEmergencyLaunch: false }).ota_update_id,
    ).toBe('embedded');
  });

  it('marks an emergency launch (rolled back to the build after a crash) and a missing channel', () => {
    expect(otaAnalyticsProps({ updateId: null, channel: null, isEmbeddedLaunch: true, isEmergencyLaunch: true })).toEqual({
      ota_update_id: 'embedded',
      ota_channel: 'none',
      ota_emergency: true,
    });
  });
});
