import { UNIVERSAL_LINK_HOSTS } from '@caltracker/shared';
import type { ConfigContext, ExpoConfig } from 'expo/config';
import { describe, expect, it, vi } from 'vitest';
import appConfig from '../../app.config';

// eslint-disable-next-line @typescript-eslint/no-require-imports -- the CommonJS fingerprint config holds the hook
const { skipAndroidIntentFilters } = require('../../fingerprint.config.js') as {
  skipAndroidIntentFilters: (source: { type: string; id?: string }, chunk: string | null) => string | null;
};

vi.spyOn(console, 'warn').mockImplementation(() => undefined);
const base = { name: 'Sovafit', slug: 'sovafit', ios: { bundleIdentifier: 'app.caltracker.client' }, android: { package: 'app.caltracker.client' } };
const built = appConfig({ config: base } as unknown as ConfigContext);

describe('Android App Links (app.config.ts)', () => {
  it('claims /invite/ and /app/reset on every universal-link host, verified (autoVerify), https only', () => {
    const filters = built.android?.intentFilters ?? [];
    expect(filters).toHaveLength(1);
    const [f] = filters;
    expect(f?.action).toBe('VIEW');
    expect(f?.autoVerify).toBe(true);
    expect(f?.category).toEqual(['BROWSABLE', 'DEFAULT']);
    expect(f?.data).toEqual(UNIVERSAL_LINK_HOSTS.flatMap((host) => ['/invite/', '/app/reset'].map((pathPrefix) => ({ scheme: 'https', host, pathPrefix }))));
  });

  it('keeps the rest of the Android config and the iOS associated domains (same hosts)', () => {
    expect(built.android?.package).toBe('app.caltracker.client');
    expect(built.ios?.associatedDomains).toEqual(UNIVERSAL_LINK_HOSTS.map((h) => `applinks:${h}`));
  });
});

describe('fingerprint: the intent filters never change the iPhone fingerprint', () => {
  const json = (c: ExpoConfig) => JSON.stringify(c);
  it('hashes the app config exactly as it would be without android.intentFilters', () => {
    const without = { ...built, android: { ...built.android } };
    delete without.android.intentFilters;
    expect(skipAndroidIntentFilters({ type: 'contents', id: 'expoConfig' }, json(built))).toBe(json(without as ExpoConfig));
  });
  it('leaves every other source, and a config without filters, untouched', () => {
    const text = JSON.stringify({ android: { package: 'x' } });
    expect(skipAndroidIntentFilters({ type: 'contents', id: 'expoConfig' }, text)).toBe(text);
    expect(skipAndroidIntentFilters({ type: 'contents', id: 'other' }, json(built))).toBe(json(built));
    expect(skipAndroidIntentFilters({ type: 'file', id: 'app.json' }, '{"android":{"intentFilters":[]}}')).toBe('{"android":{"intentFilters":[]}}');
    expect(skipAndroidIntentFilters({ type: 'file', id: 'a' }, null)).toBeNull();
  });
});
