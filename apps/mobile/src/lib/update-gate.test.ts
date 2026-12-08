import { describe, expect, it, vi } from 'vitest';
import {
  UPDATE_GATE_COPY,
  updateButtonLabel,
  updateStore,
  checkForUpdate,
  fetchUpdateConfig,
  parseBuild,
  configFromRow,
  gatePlatform,
  gateSelect,
  PLAY_STORE_URL,
  type UpdateConfigSource,
} from './update-gate';

const row = { ios_min_build: 4, ios_latest_build: 5, ios_update_url: 'https://testflight.apple.com/join/abc' };
const source = (result: { data: unknown; error: unknown } | Error): UpdateConfigSource => ({
  read: vi.fn(() => (result instanceof Error ? Promise.reject(result) : Promise.resolve(result))),
});

describe('parseBuild', () => {
  it('reads the native build number', () => {
    expect(parseBuild('3')).toBe(3);
    expect(parseBuild(' 12 ')).toBe(12);
  });
  it('is null when the build is missing or not a whole number', () => {
    expect(parseBuild(null)).toBeNull();
    expect(parseBuild(undefined)).toBeNull();
    expect(parseBuild('')).toBeNull();
    expect(parseBuild('1.2')).toBeNull();
    expect(parseBuild('abc')).toBeNull();
  });
});

describe('fetchUpdateConfig', () => {
  it('maps the app_config row', async () => {
    await expect(fetchUpdateConfig(source({ data: row, error: null }))).resolves.toEqual({
      minBuild: 4,
      latestBuild: 5,
      updateUrl: 'https://testflight.apple.com/join/abc',
    });
  });
  it('is null on an error, no row, a bad row or a network failure (never block)', async () => {
    await expect(fetchUpdateConfig(source({ data: null, error: { message: 'x' } }))).resolves.toBeNull();
    await expect(fetchUpdateConfig(source({ data: null, error: null }))).resolves.toBeNull();
    await expect(fetchUpdateConfig(source({ data: { ios_min_build: 'x' }, error: null }))).resolves.toBeNull();
    await expect(fetchUpdateConfig(source(new TypeError('Network request failed')))).resolves.toBeNull();
  });
  it('is null when the read never answers in time', async () => {
    vi.useFakeTimers();
    const pending = fetchUpdateConfig({ read: () => new Promise(() => undefined) }, 1000);
    vi.advanceTimersByTime(1000);
    await expect(pending).resolves.toBeNull();
    vi.useRealTimers();
  });
});

describe('checkForUpdate', () => {
  it('is required when this build is below the minimum', async () => {
    await expect(checkForUpdate(source({ data: row, error: null }), '3')).resolves.toEqual({
      status: 'required',
      config: { minBuild: 4, latestBuild: 5, updateUrl: 'https://testflight.apple.com/join/abc' },
    });
  });
  it('is ok at the minimum', async () => {
    await expect(checkForUpdate(source({ data: row, error: null }), '4')).resolves.toMatchObject({ status: 'ok' });
  });
  it('is ok when offline or the build is unknown', async () => {
    await expect(checkForUpdate(source(new Error('offline')), '1')).resolves.toEqual({ status: 'ok', config: null });
    await expect(checkForUpdate(source({ data: row, error: null }), null)).resolves.toMatchObject({ status: 'ok' });
  });
});

describe('screen copy', () => {
  it('is the minimal screen: a headline, one line and one button (no steps, no tip)', () => {
    expect(UPDATE_GATE_COPY).toEqual({
      headline: 'Update Sovafit',
      body: 'A new version is ready.',
    });
  });
  it('names TestFlight only for a TestFlight link', () => {
    expect(updateButtonLabel('https://testflight.apple.com/join/abc')).toBe('Update in TestFlight');
    expect(updateButtonLabel('https://TestFlight.apple.com/join/abc')).toBe('Update in TestFlight');
    expect(updateButtonLabel('https://apps.apple.com/app/sovafit/id123')).toBe('Update in the App Store');
    expect(updateButtonLabel('itms-apps://apps.apple.com/app/id123')).toBe('Update in the App Store');
    expect(updateButtonLabel('https://testflight.apple.com.evil.test/join/abc')).toBe('Update in the App Store');
    expect(updateButtonLabel('not a url')).toBe('Update in the App Store');
  });
  it('names the place in the fallback alert too', () => {
    expect(updateStore('https://testflight.apple.com/join/abc')).toBe('TestFlight');
    expect(updateStore('https://apps.apple.com/app/id123')).toBe('the App Store');
  });
});

describe('Android has its own gate', () => {
  const android = { android_min_build: 30, android_latest_build: 31, android_update_url: 'https://play.google.com/store/apps/details?id=app.sovafit.client' };
  it('picks the platform from Platform.OS; iOS keeps its exact select', () => {
    expect(gatePlatform('android')).toBe('android');
    expect(gatePlatform('ios')).toBe('ios');
    expect(gateSelect('ios')).toBe('ios_min_build, ios_latest_build, ios_update_url');
    expect(gateSelect('android')).toBe('android_min_build, android_latest_build, android_update_url');
  });
  it('reads the android_* columns on Android, never the iOS numbers or TestFlight link', async () => {
    const both = { ...row, ...android };
    await expect(checkForUpdate(source({ data: both, error: null }), '29', 'android')).resolves.toEqual({
      status: 'required',
      config: { minBuild: 30, latestBuild: 31, updateUrl: android.android_update_url },
    });
    await expect(checkForUpdate(source({ data: both, error: null }), '30', 'android')).resolves.toMatchObject({ status: 'ok' });
    expect(configFromRow(both, 'ios')).toEqual({ minBuild: 4, latestBuild: 5, updateUrl: row.ios_update_url });
  });
  it('no gate on Android while its numbers are null, or the columns are missing (error)', async () => {
    await expect(checkForUpdate(source({ data: { android_min_build: null, android_latest_build: null, android_update_url: null }, error: null }), '1', 'android')).resolves.toEqual({ status: 'ok', config: null });
    await expect(checkForUpdate(source({ data: null, error: { code: '42703' } }), '1', 'android')).resolves.toEqual({ status: 'ok', config: null });
  });
  it('falls back to the Play Store listing when the Android link is empty', () => {
    expect(configFromRow({ android_min_build: 2, android_latest_build: 3, android_update_url: null }, 'android')?.updateUrl).toBe(PLAY_STORE_URL);
  });
  it('names Google Play for a Play link', () => {
    expect(updateButtonLabel(PLAY_STORE_URL)).toBe('Update in Google Play');
    expect(updateStore('market://details?id=app.sovafit.client')).toBe('Google Play');
    expect(updateStore('https://play.google.com.evil.test/x')).toBe('the App Store');
  });
});
