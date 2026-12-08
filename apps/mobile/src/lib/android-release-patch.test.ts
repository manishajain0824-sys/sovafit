import { describe, expect, it } from 'vitest';
// CommonJS, run by .github/workflows/android-play.yml after prebuild.
import {
  channelFromAndroidManifest,
  manifestProblems,
  patchBuildGradle,
  patchManifestChannel,
  readVersioning,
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
  it('flags cleartext traffic only', () => {
    expect(manifestProblems(MANIFEST)).toEqual([]);
    expect(manifestProblems('<application android:usesCleartextTraffic="true"/>')).toHaveLength(1);
  });
});
