import { describe, expect, it } from 'vitest';
// CommonJS, run by .github/workflows/android-play.yml after prebuild.
import {
  channelFromAndroidManifest,
  manifestProblems,
  patchAppJson,
  patchBuildGradle,
  patchManifestChannel,
  patchManifestPermissions,
  readVersioning,
  REMOVED_PERMISSIONS,
  CAPPED_PERMISSIONS,
} from '../../scripts/android-release-patch.js';

// The shape Expo SDK 58's template generates (copied from a real `expo prebuild --platform android`).
const GRADLE = `android {
    defaultConfig {
        applicationId 'app.sovafit.client'
        versionCode 18
        versionName "1.0.0"
    }
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug
            minifyEnabled true
        }
    }
}
`;
const MANIFEST = `<application><meta-data android:name="expo.modules.updates.UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY" android:value="{&quot;expo-channel-name&quot;:&quot;staging&quot;}"/></application>`;

describe('patchBuildGradle', () => {
  it('signs release with the upload config read from the environment, never the debug key', () => {
    const out = patchBuildGradle(GRADLE);
    expect(out).toContain("System.getenv('SOVAFIT_UPLOAD_STORE_FILE')");
    expect(out).toMatch(/release \{[\s\S]*signingConfig signingConfigs\.upload/);
    expect(out).toMatch(/debug \{\n\s+signingConfig signingConfigs\.debug/);
    expect(out.match(/signingConfig signingConfigs\.debug/g)).toHaveLength(1);
  });
  it('is idempotent', () => {
    const once = patchBuildGradle(GRADLE);
    expect(patchBuildGradle(once)).toBe(once);
  });
  it('fails loudly when the template changes shape', () => {
    expect(() => patchBuildGradle('android { }')).toThrow(/signingConfigs block/);
    expect(() => patchBuildGradle(GRADLE.replace('release {', 'prod {'))).toThrow(/release buildType/);
  });
});

describe('readVersioning', () => {
  it('reads versionCode and applicationId', () => {
    expect(readVersioning(GRADLE)).toEqual({ versionCode: '18', applicationId: 'app.sovafit.client' });
    expect(readVersioning('')).toEqual({ versionCode: null, applicationId: null });
  });
});

describe('update channel in the manifest', () => {
  it('reads and rewrites the channel', () => {
    expect(channelFromAndroidManifest(MANIFEST)).toBe('staging');
    const out = patchManifestChannel(MANIFEST, 'production');
    expect(channelFromAndroidManifest(out)).toBe('production');
    expect(out).toContain('{&quot;expo-channel-name&quot;:&quot;production&quot;}');
  });
  it('refuses an unknown channel or a manifest without the meta-data', () => {
    expect(() => patchManifestChannel(MANIFEST, 'beta')).toThrow(/production or staging/);
    expect(() => patchManifestChannel('<manifest/>', 'production')).toThrow(/not found/);
  });
});

describe('manifestProblems', () => {
  it('flags cleartext traffic (on a manifest that removes the permissions)', () => {
    const ok = patchManifestPermissions(`<manifest>${MANIFEST}</manifest>`);
    expect(manifestProblems(ok)).toEqual([]);
    expect(manifestProblems(`${ok}<application android:usesCleartextTraffic="true"/>`)).toHaveLength(1);
  });
});

describe('patchAppJson', () => {
  const APP = JSON.stringify({ expo: { ios: { buildNumber: '18' }, android: { adaptiveIcon: { backgroundColor: 'kept' }, package: 'app.caltracker.client' } } });
  it('sets package and versionCode and keeps the rest', () => {
    const out = JSON.parse(patchAppJson(APP, '19', 'app.sovafit.client')) as { expo: { android: Record<string, unknown> } };
    expect(out.expo.android).toEqual({ adaptiveIcon: { backgroundColor: 'kept' }, package: 'app.sovafit.client', versionCode: 19 });
  });
  it('works when app.json has no android versionCode yet, and equal to ios is allowed', () => {
    expect(patchAppJson(APP, '18', 'app.sovafit.client')).toContain('"versionCode": 18');
  });
  it('refuses a versionCode below ios.buildNumber, junk, or a bad package', () => {
    expect(() => patchAppJson(APP, '17', 'app.sovafit.client')).toThrow(/lockstep/);
    expect(() => patchAppJson(APP, '0', 'app.sovafit.client')).toThrow(/positive/);
    expect(() => patchAppJson(APP, '19', 'not a package')).toThrow(/bad application id/);
    expect(() => patchAppJson('{"expo":{}}', '19', 'app.sovafit.client')).toThrow(/buildNumber/);
  });
});

// The permission lines Expo SDK 58's prebuild writes into the main manifest, plus one a library could add.
const FULL_MANIFEST = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.CAMERA"/>
  <uses-permission android:name="android.permission.INTERNET"/>
  <uses-permission android:name="android.permission.POST_NOTIFICATIONS"/>
  <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW"/>
  <uses-permission android:name="android.permission.USE_BIOMETRIC"/>
  <uses-permission android:name="android.permission.USE_FINGERPRINT"/>
  <uses-permission android:name="android.permission.VIBRATE"/>
  <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE"/>
  ${MANIFEST}
</manifest>
`;

describe('release permissions', () => {
  it('removes SYSTEM_ALERT_WINDOW, DUMP and USE_FINGERPRINT with tools:node="remove"', () => {
    const out = patchManifestPermissions(FULL_MANIFEST);
    expect(out).toContain('xmlns:tools="http://schemas.android.com/tools"');
    for (const name of REMOVED_PERMISSIONS) {
      expect(out).toContain(`<uses-permission android:name="android.permission.${name}" tools:node="remove"/>`);
      expect(out.match(new RegExp(`android\\.permission\\.${name}"`, 'g'))).toHaveLength(1);
    }
    expect(manifestProblems(out)).toEqual([]);
  });
  it('keeps WRITE_EXTERNAL_STORAGE only up to Android 9 (Save image on API 24–28), replacing any library declaration', () => {
    expect(CAPPED_PERMISSIONS).toEqual({ WRITE_EXTERNAL_STORAGE: 28 });
    const out = patchManifestPermissions(FULL_MANIFEST);
    expect(out).toContain('<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" tools:node="replace"/>');
    expect(out.match(/android\.permission\.WRITE_EXTERNAL_STORAGE"/g)).toHaveLength(1);
    const uncapped = out.replace(' android:maxSdkVersion="28"', '');
    expect(manifestProblems(uncapped).join(' ')).toMatch(/does not cap WRITE_EXTERNAL_STORAGE at API 28/);
  });
  it('keeps INTERNET, CAMERA, POST_NOTIFICATIONS, VIBRATE and USE_BIOMETRIC, and the channel', () => {
    const out = patchManifestPermissions(FULL_MANIFEST);
    for (const name of ['INTERNET', 'CAMERA', 'POST_NOTIFICATIONS', 'VIBRATE', 'USE_BIOMETRIC']) {
      expect(out).toContain(`<uses-permission android:name="android.permission.${name}"/>`);
    }
    expect(channelFromAndroidManifest(out)).toBe('staging');
  });
  it('is idempotent and keeps an existing tools namespace', () => {
    const once = patchManifestPermissions(FULL_MANIFEST);
    expect(patchManifestPermissions(once)).toBe(once);
    const withTools = FULL_MANIFEST.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
    expect(patchManifestPermissions(withTools).match(/xmlns:tools=/g)).toHaveLength(1);
  });
  it('flags a release manifest that still asks for a removed permission, and one without a <manifest> tag', () => {
    expect(manifestProblems(FULL_MANIFEST).join(' ')).toMatch(/SYSTEM_ALERT_WINDOW.*DUMP.*USE_FINGERPRINT.*WRITE_EXTERNAL_STORAGE/);
    expect(() => patchManifestPermissions('<application/>')).toThrow(/manifest/);
  });
});
