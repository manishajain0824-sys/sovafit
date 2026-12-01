import { defineCloudflareConfig } from '@opennextjs/cloudflare';
import staticAssetsIncrementalCache from '@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache';

// Read-only cache in the Worker's static files ($0, no KV/R2): the only build-time pages are the public legal pages
// (app/(legal), force-static), and none revalidates. Without it Next.js re-renders them on every request it serves
// (in-app navigation; worker.ts serves plain page loads itself).
const config = defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache });

// Skew protection (docs/runbooks/environments.md, "Keep open tabs working across deploys"): a tab opened before a deploy
// keeps talking to the version it was loaded from (its saves, page changes and script files), instead of failing with
// "the site was updated, reload". Off unless the deploy workflow turns it on (repository variable
// WEB_SKEW_PROTECTION), because it needs Cloudflare preview URLs and a unique deployment id per build. Read at build
// time; `cf:deploy` uses the compiled copy.
if (process.env.CF_SKEW_PROTECTION === 'true') {
  config.cloudflare = {
    ...config.cloudflare,
    // Old versions stay reachable for a week (at most 20 of them); older tabs fall back to the current version.
    skewProtection: { enabled: true, maxNumberOfVersions: 20, maxVersionAgeDays: 7 },
  };
}

export default config;
