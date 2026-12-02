import { describe, expect, it, vi } from 'vitest';

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() } }));
vi.mock('expo-updates', () => ({ channel: 'production' }));
vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn() } }));
vi.mock('./session', () => ({ useSession: vi.fn() }));

const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default as unknown as {
  getItem: ReturnType<typeof vi.fn>;
  setItem: ReturnType<typeof vi.fn>;
};
const flag = await import('./logger-v2-flag');
const { LOGGER_V2_ENABLED, LOGGER_V2_EVERYONE, LOGGER_V2_INTERNAL_KEY_PREFIX, STAGING_SUPABASE_URL_FNV1A, canPreviewLoggerV2, fnv1a32, isStagingSupabaseUrl, refreshInternal, resetInternalCache, savedInternal } = flag;
/** The old positional form, for the preview rules (nobody internal, not for everyone). */
const loggerV2On = (enabled: boolean, build: { dev: boolean; channel: string | null; stagingBackend: boolean }, preview: boolean | null, internal = false, everyone = false) =>
  flag.loggerV2On({ everyone, enabled, build, preview, internal });
const PROD = { dev: false, channel: 'production', stagingBackend: false };
// eslint-disable-next-line @typescript-eslint/no-require-imports -- the CommonJS config plugin holds the source value
const releaseEnv = require('../../plugins/release-env.js') as { STAGING_SUPABASE_URL: string; PRODUCTION_SUPABASE_URL: string };

describe('logger v2 switch', () => {
  it('ships OFF (the preview switch starts off on development and staging builds)', () => {
    expect(LOGGER_V2_ENABLED).toBe(false);
  });
  it('ships to every client (LOGGER_V2_EVERYONE is on; owner OK 2 Dec 2026)', () => {
    expect(LOGGER_V2_EVERYONE).toBe(true);
  });
  it('production: internal accounts get logger v2, every client keeps the classic logger', () => {
    expect(loggerV2On(LOGGER_V2_ENABLED, PROD, null, true)).toBe(true);
    expect(loggerV2On(LOGGER_V2_ENABLED, PROD, null, false)).toBe(false);
    // A saved preview means nothing on a production build, either way.
    expect(loggerV2On(LOGGER_V2_ENABLED, PROD, true, false)).toBe(false);
    expect(loggerV2On(LOGGER_V2_ENABLED, PROD, false, true)).toBe(true);
  });
  it('LOGGER_V2_EVERYONE = true gives every client logger v2 in production', () => {
    expect(loggerV2On(LOGGER_V2_ENABLED, PROD, null, false, true)).toBe(true);
  });
  it('staging/dev: the preview switch wins; unsaved, an internal account sees logger v2', () => {
    const staging = { dev: false, channel: 'staging', stagingBackend: true };
    expect(loggerV2On(false, staging, null, true)).toBe(true);
    expect(loggerV2On(false, staging, false, true)).toBe(false);
    expect(loggerV2On(false, staging, true, false)).toBe(true);
  });
  it('refreshInternal: asks once per user per launch, keeps the answer in memory and on the phone', async () => {
    resetInternalCache();
    AsyncStorage.getItem.mockResolvedValue(null);
    AsyncStorage.setItem.mockResolvedValue(undefined);
    const ask = vi.fn().mockResolvedValue(true);
    const as = (id: string) => () => Promise.resolve(id);
    const [a, b] = await Promise.all([refreshInternal('u1', ask, as('u1')), refreshInternal('u1', ask, as('u1'))]);
    expect([a, b]).toEqual([true, true]);
    expect(await refreshInternal('u1', ask, as('u1'))).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(`${LOGGER_V2_INTERNAL_KEY_PREFIX}u1`, '1');
    expect(await savedInternal('u1')).toBe(true);
    // Another user is asked separately.
    const no = vi.fn().mockResolvedValue(false);
    expect(await refreshInternal('u2', no, as('u2'))).toBe(false);
    expect(no).toHaveBeenCalledTimes(1);
  });
  it('savedInternal: the answer saved on the phone is there at once on launch, before any call', async () => {
    resetInternalCache();
    AsyncStorage.getItem.mockResolvedValue('1');
    expect(await savedInternal('u6')).toBe(true);
    AsyncStorage.getItem.mockResolvedValue(null);
    expect(await savedInternal('u7')).toBeNull();
  });
  it('refreshInternal: a failed call keeps what is saved (else none: false) and is asked again', async () => {
    resetInternalCache();
    AsyncStorage.getItem.mockResolvedValue(null);
    const ask = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(true);
    expect(await refreshInternal('u3', ask, () => Promise.resolve('u3'))).toBeNull();
    expect(await refreshInternal('u3', ask, () => Promise.resolve('u3'))).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
    resetInternalCache();
    AsyncStorage.getItem.mockResolvedValue('1');
    expect(await refreshInternal('u5', vi.fn().mockRejectedValue(new Error('offline')), () => Promise.resolve('u5'))).toBe(true);
  });
  it('refreshInternal: a non-true answer (null, error payload) is false', async () => {
    resetInternalCache();
    AsyncStorage.getItem.mockResolvedValue(null);
    expect(await refreshInternal('u4', vi.fn().mockResolvedValue(null), () => Promise.resolve('u4'))).toBe(false);
  });
  it('refreshInternal: an answer that arrives after Sign out (or for another user) is dropped, never saved', async () => {
    resetInternalCache();
    AsyncStorage.getItem.mockResolvedValue(null);
    AsyncStorage.setItem.mockClear();
    expect(await refreshInternal('u8', vi.fn().mockResolvedValue(true), () => Promise.resolve(null))).toBeNull();
    expect(await refreshInternal('u9', vi.fn().mockResolvedValue(true), () => Promise.resolve('someone-else'))).toBeNull();
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(await savedInternal('u8')).toBeNull();
  });
  it('the preview rules: a build that may not preview ignores the saved choice', () => {
    const prod = { dev: false, channel: 'production', stagingBackend: false };
    expect(canPreviewLoggerV2(prod)).toBe(false);
    for (const enabled of [false, true])
      for (const saved of [null, true, false]) expect(loggerV2On(enabled, prod, saved)).toBe(false);
  });
  it('every build that may not preview draws the classic logger, even with the default flipped on', () => {
    for (const build of [
      { dev: false, channel: null, stagingBackend: false },
      { dev: false, channel: null, stagingBackend: true },
      { dev: false, channel: 'staging', stagingBackend: false },
      { dev: false, channel: 'beta', stagingBackend: true },
    ])
      for (const saved of [null, true, false]) expect(loggerV2On(true, build, saved)).toBe(false);
  });
  it('a staging or development build follows the default (off) until the switch is used, then the switch', () => {
    for (const build of [
      { dev: false, channel: 'staging', stagingBackend: true },
      { dev: true, channel: null, stagingBackend: false },
    ]) {
      expect(loggerV2On(LOGGER_V2_ENABLED, build, null)).toBe(false);
      expect(loggerV2On(LOGGER_V2_ENABLED, build, true)).toBe(true);
      expect(loggerV2On(LOGGER_V2_ENABLED, build, false)).toBe(false);
      expect(loggerV2On(true, build, false)).toBe(false);
    }
  });
  it('the staging URL hash matches the release guard’s staging URL, and not the production one', () => {
    expect(fnv1a32(releaseEnv.STAGING_SUPABASE_URL)).toBe(STAGING_SUPABASE_URL_FNV1A);
    expect(fnv1a32(releaseEnv.PRODUCTION_SUPABASE_URL)).not.toBe(STAGING_SUPABASE_URL_FNV1A);
    expect(isStagingSupabaseUrl(releaseEnv.STAGING_SUPABASE_URL)).toBe(true);
    expect(isStagingSupabaseUrl(releaseEnv.PRODUCTION_SUPABASE_URL)).toBe(false);
    expect(isStagingSupabaseUrl(undefined)).toBe(false);
    expect(isStagingSupabaseUrl('')).toBe(false);
  });
  it('FNV-1a matches its published test vectors', () => {
    expect(fnv1a32('')).toBe('811c9dc5');
    expect(fnv1a32('a')).toBe('e40c292c');
    expect(fnv1a32('foobar')).toBe('bf9cf968');
  });
  it('the flag file never carries the staging URL or project ref (every bundle includes it)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('./logger-v2-flag.ts', import.meta.url), 'utf8');
    const ref = new URL(releaseEnv.STAGING_SUPABASE_URL).hostname.split('.')[0];
    expect(src).not.toContain(ref);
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
});
