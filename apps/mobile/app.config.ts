import type { ConfigContext, ExpoConfig } from 'expo/config';
import { UNIVERSAL_LINK_HOST } from '../../packages/shared/src/invites/universal-links.ts';

// app.json holds the static config; this adds what is computed (security review 2026-11-28):
// - iOS universal links for the invite paths on the one site host (packages/shared/src/invites/universal-links.ts),
//   which serves the matching apple-app-site-association file (apps/web/src/app/.well-known/…).
// - Release-build guards (plugins/with-release-guards.js): the Supabase URL must be https, and the Release Info.plist
//   drops NSAllowsLocalNetworking (Debug keeps it for Metro and the local stack).
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  ios: {
    ...config.ios,
    associatedDomains: [`applinks:${UNIVERSAL_LINK_HOST}`],
  },
  plugins: [...(config.plugins ?? []), './plugins/with-release-guards'],
});
