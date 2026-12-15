import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Refuses production (scripts/assert-not-production.sh), except the read-only post-deploy production smoke: _deploy.yml sets
// PRODUCTION_SMOKE_TARGET=production for that step only, and the guard needs this flag too.
execFileSync('bash', [join(__dirname, '..', '..', 'scripts', 'assert-not-production.sh'), '--production-smoke', process.env.STAGING_URL ?? ''], { stdio: 'inherit' });

// Smoke tests against the deployed staging site. Separate from playwright.config.ts so `pnpm test:e2e`
// never touches the network. Run with `pnpm --filter web test:e2e:staging`.
export default defineConfig({
  testDir: './e2e-staging',
  fullyParallel: false,
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.STAGING_URL ?? 'https://coach.sovafit.app',
    // No traces, screenshots or videos: they record what the tests type (the smoke coach's password and two-step
    // code), and the repo is public. The list reporter's output is enough to see what failed.
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
