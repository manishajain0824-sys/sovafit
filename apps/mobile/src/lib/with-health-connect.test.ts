import { describe, expect, it } from 'vitest';
// CommonJS config plugin, run at prebuild (Android only).
import { ACTIVITY_SOURCE, READ_PERMISSIONS, addHealthConnectManifest, withMinSdk } from '../../plugins/with-health-connect.js';

type Node = { $: Record<string, string>; 'intent-filter'?: { action?: Node[]; category?: Node[] }[] };
type Manifest = { manifest: { 'uses-permission'?: Node[]; application: { activity?: Node[]; 'activity-alias'?: Node[] }[] } };

const base = (): Manifest => ({
  manifest: {
    'uses-permission': [{ $: { 'android:name': 'android.permission.INTERNET' } }],
    application: [{ activity: [{ $: { 'android:name': '.MainActivity' } }] }],
  },
});

describe('with-health-connect (Android manifest)', () => {
  it('declares only Health Connect READ permissions, one per reading plus history', () => {
    const m = addHealthConnectManifest(base()) as Manifest;
    const names = (m.manifest['uses-permission'] ?? []).map((p) => p.$['android:name']);
    expect(names).toContain('android.permission.INTERNET');
    for (const p of READ_PERMISSIONS) expect(names).toContain(p);
    expect(READ_PERMISSIONS).toHaveLength(10);
    expect(names.filter((n: string) => n.startsWith('android.permission.health.WRITE'))).toEqual([]);
    expect(names).not.toContain('android.permission.health.READ_HEALTH_DATA_IN_BACKGROUND');
  });

  it('adds the privacy-policy rationale activity and the Android 14+ alias, leaving MainActivity alone', () => {
    const m = addHealthConnectManifest(base()) as Manifest;
    const app = m.manifest.application[0];
    const main = app.activity?.find((a) => a.$['android:name'] === '.MainActivity');
    expect(main?.['intent-filter']).toBeUndefined();
    const rationale = app.activity?.find((a) => a.$['android:name'] === 'app.sovafit.health.HealthPermissionsRationaleActivity');
    expect(rationale?.$['android:exported']).toBe('true');
    expect(rationale?.['intent-filter']?.[0].action?.[0].$['android:name']).toBe('androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE');
    const alias = app['activity-alias']?.[0];
    expect(alias?.$['android:targetActivity']).toBe('app.sovafit.health.HealthPermissionsRationaleActivity');
    expect(alias?.$['android:permission']).toBe('android.permission.START_VIEW_PERMISSION_USAGE');
    expect(alias?.['intent-filter']?.[0].action?.[0].$['android:name']).toBe('android.intent.action.VIEW_PERMISSION_USAGE');
    expect(alias?.['intent-filter']?.[0].category?.[0].$['android:name']).toBe('android.intent.category.HEALTH_PERMISSIONS');
  });

  it('opens the same privacy policy as the store listing', () => {
    expect(ACTIVITY_SOURCE).toContain('package app.sovafit.health');
    expect(ACTIVITY_SOURCE).toContain('"https://sovafit.app/privacy"');
  });

  it('running twice changes nothing', () => {
    const once = JSON.stringify(addHealthConnectManifest(base()));
    expect(JSON.stringify(addHealthConnectManifest(JSON.parse(once)))).toBe(once);
  });
});

describe('withMinSdk (gradle.properties)', () => {
  it('adds or raises android.minSdkVersion to 26, keeping a higher one', () => {
    expect(withMinSdk([])).toEqual([{ type: 'property', key: 'android.minSdkVersion', value: '26' }]);
    expect(withMinSdk([{ type: 'property', key: 'android.minSdkVersion', value: '24' }])[0].value).toBe('26');
    expect(withMinSdk([{ type: 'property', key: 'android.minSdkVersion', value: '28' }])[0].value).toBe('28');
  });
});

describe('fingerprint.config.js: the Android-only plugin is left out of the iPhone fingerprint', () => {
  it('drops only ./plugins/with-health-connect from the hashed app config', async () => {
    const { skipAndroidOnlyPlugins } = (await import('../../fingerprint.config.js')) as {
      skipAndroidOnlyPlugins: (s: { type: string; id?: string }, c: string | null) => string | null;
    };
    const cfg = JSON.stringify({ name: 'Sovafit', plugins: ['expo-router', './plugins/with-health-connect', './plugins/with-update-channel'] });
    const out = JSON.parse(skipAndroidOnlyPlugins({ type: 'contents', id: 'expoConfig' }, cfg) ?? '') as { plugins: string[] };
    expect(out.plugins).toEqual(['expo-router', './plugins/with-update-channel']);
    const without = JSON.stringify({ name: 'Sovafit', plugins: ['expo-router'] });
    expect(skipAndroidOnlyPlugins({ type: 'contents', id: 'expoConfig' }, without)).toBe(without);
    expect(skipAndroidOnlyPlugins({ type: 'file' }, cfg)).toBe(cfg);
    expect(skipAndroidOnlyPlugins({ type: 'contents', id: 'expoConfig' }, null)).toBeNull();
  });
});
