// Android App Links for invites (Android plan, Phase E1): the Android twin of the iOS universal links
// (universal-links.ts). Android opens https://<host>/invite/<token> in the Sovafit app, not Chrome, only when the host
// serves /.well-known/assetlinks.json (apps/web) naming the app's package and the SHA-256 of a certificate that signed
// the installed copy. The app's side is `android.intentFilters` with autoVerify (apps/mobile/app.config.ts), on the same
// hosts and paths as iOS (UNIVERSAL_LINK_HOSTS, UNIVERSAL_LINK_PATHS).
//
// Kept out of universal-links.ts on purpose: app.config.ts imports that file, so Expo hashes it into the iOS
// fingerprint. This file only feeds the web route, so changing a fingerprint here never needs a new iPhone build.

/** The Play app's package name (Play Console; scripts/android-release-patch.js sets it for Play bundles). */
export const ANDROID_PACKAGE = 'app.sovafit.client';

/**
 * Play App Signing key: the certificate Google signs every Play install with (Play Console › Test and release › App
 * integrity › App signing key certificate, SHA-256). Without it, links would only verify for sideloaded builds.
 */
export const ANDROID_APP_SIGNING_SHA256 =
  '0C:CB:E3:22:A4:12:60:0E:6B:B2:A7:62:02:27:DE:1E:33:7F:B7:14:A6:A2:7B:3A:3A:69:D2:C2:93:59:BD:03';

/** Upload key: signs the bundles sent to Play and the release builds installed by hand (same page, Upload key). */
export const ANDROID_UPLOAD_SHA256 =
  '5A:D2:29:75:CB:46:FE:66:71:E0:AF:12:F0:B9:6D:B6:DD:86:27:B5:68:8E:D6:75:D7:CB:6D:70:C5:B2:3D:9D';

/** A SHA-256 certificate fingerprint as Android writes it: 32 upper-case hex bytes joined by colons. */
export function isSha256Fingerprint(value: string | undefined | null): value is string {
  return typeof value === 'string' && /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value);
}

/** The fingerprints the file names: the Play signing key first, then the upload key; blanks and bad values left out. */
export function androidCertFingerprints(
  keys: readonly (string | undefined | null)[] = [ANDROID_APP_SIGNING_SHA256, ANDROID_UPLOAD_SHA256],
): string[] {
  return [...new Set(keys.map((k) => k?.trim().toUpperCase()).filter(isSha256Fingerprint))];
}

/** The Digital Asset Links statement list served at /.well-known/assetlinks.json. */
export function androidAssetLinks(fingerprints: readonly string[] = androidCertFingerprints(), packageName: string = ANDROID_PACKAGE) {
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: packageName, sha256_cert_fingerprints: [...fingerprints] },
    },
  ];
}
