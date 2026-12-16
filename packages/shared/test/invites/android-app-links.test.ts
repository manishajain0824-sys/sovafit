import { describe, expect, it } from 'vitest';
import {
  ANDROID_APP_SIGNING_SHA256,
  ANDROID_PACKAGE,
  ANDROID_UPLOAD_SHA256,
  androidAssetLinks,
  androidCertFingerprints,
  isSha256Fingerprint,
} from '../../src/invites/android-app-links';

describe('Android App Links (assetlinks.json)', () => {
  it('names the Play app with both keys: the Play signing key and the upload key', () => {
    expect(ANDROID_PACKAGE).toBe('app.sovafit.client');
    expect(isSha256Fingerprint(ANDROID_APP_SIGNING_SHA256)).toBe(true);
    expect(isSha256Fingerprint(ANDROID_UPLOAD_SHA256)).toBe(true);
    expect(androidAssetLinks()).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'app.sovafit.client',
          sha256_cert_fingerprints: [ANDROID_APP_SIGNING_SHA256, ANDROID_UPLOAD_SHA256],
        },
      },
    ]);
  });

  it('leaves out a blank or malformed key (never a fingerprint Android would reject) and repeats none', () => {
    expect(androidCertFingerprints(['', null, undefined, 'not-a-key', ANDROID_UPLOAD_SHA256])).toEqual([ANDROID_UPLOAD_SHA256]);
    expect(androidCertFingerprints([ANDROID_UPLOAD_SHA256.toLowerCase(), ANDROID_UPLOAD_SHA256])).toEqual([ANDROID_UPLOAD_SHA256]);
  });

  it('reads fingerprints as Android writes them: 32 colon-separated hex bytes', () => {
    expect(isSha256Fingerprint('AB:'.repeat(31) + 'CD')).toBe(true);
    expect(isSha256Fingerprint('AB:'.repeat(30) + 'CD')).toBe(false);
    expect(isSha256Fingerprint('ab:'.repeat(31) + 'cd')).toBe(false);
  });
});
