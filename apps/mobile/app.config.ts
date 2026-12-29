import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';
import { UNIVERSAL_LINK_HOSTS, UNIVERSAL_LINK_PATHS } from '../../packages/shared/src/invites/universal-links.ts';

// app.json holds the static config; this adds what is computed (security review 2026-11-28):
// - iOS universal links for the invite paths on every host in UNIVERSAL_LINK_HOSTS (staging.sovafit.app, the old
//   coach site kept for builds before 18, sovafit.app and coach.sovafit.app, the coach site; packages/shared/src/invites/universal-links.ts); each serves the matching apple-app-site-association file (apps/web/src/app/.well-known/…).
// - Android App Links (Android plan, E2): the same hosts and paths, verified (autoVerify) against the assetlinks.json
//   each host serves (packages/shared/src/invites/android-app-links.ts). Android-only: Expo's iOS fingerprint drops the
//   `android` section, so this needs a new Android build but no new iPhone build.
// - Release-build guards (plugins/with-release-guards.js): the Supabase URL must be https, and the Release Info.plist
//   drops NSAllowsLocalNetworking (Debug keeps it for Metro and the local stack).
// - Over-the-air updates (EAS Update, docs/runbooks/ota-updates.md): on only when app.json has extra.eas.projectId
//   (written by `eas init`). The runtime version is the native fingerprint, so a JS update only reaches builds with
//   the same native code. The app starts from what it already has and downloads a new update in the background for
//   the next launch. plugins/with-update-channel.js sets the channel the build asks for (production for TestFlight).
// - Android push (FCM): google-services.json is not committed. The Play build workflow writes it from a secret before
//   prebuild (.github/workflows/android-play.yml), so it is named only when the file is there: local and iOS prebuilds
//   are unchanged, and Expo's fingerprint hashes it for Android only.
const GOOGLE_SERVICES_FILE = './google-services.json';

export default ({ config, projectRoot }: ConfigContext): ExpoConfig => {
  const projectId = (config.extra as { eas?: { projectId?: unknown } } | undefined)?.eas?.projectId;
  const hasProject = typeof projectId === 'string' && projectId.length > 0;
  // stderr, so `expo config --json` output stays parseable.
  if (!hasProject) console.warn('[app.config] extra.eas.projectId is not set: over-the-air updates are off for this build.');
  return {
    ...(config as ExpoConfig),
    ios: {
      ...config.ios,
      associatedDomains: [
        ...UNIVERSAL_LINK_HOSTS.map((host) => `applinks:${host}`),
        // Saved passwords on the website's two hosts (not staging, which only redirects). Written here, not in shared:
        // universal-links.ts is hashed into the fingerprint of builds already out.
        'webcredentials:sovafit.app',
        'webcredentials:coach.sovafit.app',
      ],
    },
    android: {
      ...config.android,
      // FCM credentials for Android push, only when the file is present (it is not in git).
      ...(projectRoot && existsSync(join(projectRoot, GOOGLE_SERVICES_FILE)) ? { googleServicesFile: GOOGLE_SERVICES_FILE } : {}),
      intentFilters: [
        {
          action: 'VIEW',
          autoVerify: true,
          category: ['BROWSABLE', 'DEFAULT'],
          // '/invite/*' (iOS) is the path prefix '/invite/' on Android.
          data: UNIVERSAL_LINK_HOSTS.flatMap((host) =>
            UNIVERSAL_LINK_PATHS.map((path) => ({ scheme: 'https', host, pathPrefix: path.replace(/\*$/, '') })),
          ),
        },
      ],
    },
    // Stated, not detected: Expo adds "web" when it can find react-dom, which pnpm's bin shims (NODE_PATH) make
    // visible to `eas update` but not to the Xcode build, giving them different fingerprints for the same code.
    platforms: ['ios', 'android'],
    runtimeVersion: { policy: 'fingerprint' },
    updates: hasProject
      ? {
          enabled: true,
          url: `https://u.expo.dev/${projectId}`,
          checkAutomatically: 'ON_LOAD',
          fallbackToCacheTimeout: 0,
          // The built app's real channel is written at prebuild by plugins/with-update-channel.js, not here, so
          // staging and production builds of the same code share one fingerprint (an update can be promoted as is).
          requestHeaders: { 'expo-channel-name': 'staging' },
        }
      : { enabled: false },
    // with-health-connect: Android only (Health Connect READ permissions, its privacy-policy screen, minSdk 26).
    plugins: [...(config.plugins ?? []), './plugins/with-release-guards', './plugins/with-update-channel', './plugins/with-health-connect'],
  };
};
