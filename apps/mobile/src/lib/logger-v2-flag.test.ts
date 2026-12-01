import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production' }));

const { LOGGER_V2_ENABLED, STAGING_SUPABASE_URL, canPreviewLoggerV2, loggerV2On } = await import('./logger-v2-flag');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- the CommonJS config plugin holds the source value
const releaseEnv = require('../../plugins/release-env.js') as { STAGING_SUPABASE_URL: string };

describe('logger v2 switch', () => {
  it('ships OFF', () => {
    expect(LOGGER_V2_ENABLED).toBe(false);
  });
  it('the staging URL matches the release guard’s', () => {
    expect(STAGING_SUPABASE_URL).toBe(releaseEnv.STAGING_SUPABASE_URL);
  });
  it('hidden when the channel is unset or unknown, and a saved preview is ignored', () => {
    for (const build of [
      { dev: false, channel: null, stagingBackend: false },
      { dev: false, channel: null, stagingBackend: true },
      { dev: false, channel: 'beta', stagingBackend: true },
    ]) {
      expect(canPreviewLoggerV2(build)).toBe(false);
      expect(loggerV2On(false, build, true)).toBe(false);
    }
  });
  it('hidden in production', () => {
    const prod = { dev: false, channel: 'production', stagingBackend: false };
    expect(canPreviewLoggerV2(prod)).toBe(false);
    expect(loggerV2On(false, prod, true)).toBe(false);
  });
  it('hidden on a build that defaulted to "staging" but bundles the production database', () => {
    expect(canPreviewLoggerV2({ dev: false, channel: 'staging', stagingBackend: false })).toBe(false);
  });
  it('shown on an explicit staging build (staging channel and staging database), only with the switch on', () => {
    const staging = { dev: false, channel: 'staging', stagingBackend: true };
    expect(canPreviewLoggerV2(staging)).toBe(true);
    expect(loggerV2On(false, staging, true)).toBe(true);
    expect(loggerV2On(false, staging, false)).toBe(false);
  });
  it('shown in a development build, whatever its channel', () => {
    const dev = { dev: true, channel: null, stagingBackend: false };
    expect(canPreviewLoggerV2(dev)).toBe(true);
    expect(loggerV2On(false, dev, true)).toBe(true);
  });
  it('turned on for everyone, it draws whatever the build', () => {
    expect(loggerV2On(true, { dev: false, channel: 'production', stagingBackend: false }, false)).toBe(true);
  });
});
