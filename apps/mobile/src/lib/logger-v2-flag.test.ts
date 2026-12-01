import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production' }));

const { LOGGER_V2_ENABLED, canPreviewLoggerV2, loggerV2On } = await import('./logger-v2-flag');

describe('logger v2 switch', () => {
  it('ships OFF', () => {
    expect(LOGGER_V2_ENABLED).toBe(false);
  });
  it('production never shows the preview switch, and ignores a saved preview', () => {
    const prod = { dev: false, channel: 'production' };
    expect(canPreviewLoggerV2(prod)).toBe(false);
    expect(loggerV2On(false, prod, true)).toBe(false);
    expect(loggerV2On(false, { dev: false, channel: null }, true)).toBe(false);
  });
  it('a dev or staging build can preview it, only with the switch on', () => {
    for (const build of [
      { dev: true, channel: null },
      { dev: false, channel: 'staging' },
    ]) {
      expect(canPreviewLoggerV2(build)).toBe(true);
      expect(loggerV2On(false, build, true)).toBe(true);
      expect(loggerV2On(false, build, false)).toBe(false);
    }
  });
  it('turned on for everyone, it draws whatever the build', () => {
    expect(loggerV2On(true, { dev: false, channel: 'production' }, false)).toBe(true);
  });
});
