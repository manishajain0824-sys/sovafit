import type { ConfigContext, ExpoConfig } from 'expo/config';
import { UNIVERSAL_LINK_HOSTS } from '../../packages/shared/src/invites/universal-links.ts';

// app.json holds the static config; this adds what is computed (security review 2026-11-28):
// - iOS universal links for the invite paths on every host in UNIVERSAL_LINK_HOSTS (staging.sovafit.app, the old
//   coach site kept for builds before 18, sovafit.app and coach.sovafit.app, the coach site; packages/shared/src/invites/universal-links.ts); each serves the matching apple-app-site-association file (apps/web/src/app/.well-known/…).
// - Release-build guards (plugins/with-release-guards.js): the Supabase URL must be https, and the Release Info.plist
//   drops NSAllowsLocalNetworking (Debug keeps it for Metro and the local stack).
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  ios: {
    ...config.ios,
    associatedDomains: UNIVERSAL_LINK_HOSTS.map((host) => `applinks:${host}`),
  },
  plugins: [...(config.plugins ?? []), './plugins/with-release-guards'],
});
