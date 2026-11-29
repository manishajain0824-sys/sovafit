import { defineConfig, devices } from '@playwright/test';
import { SITE_URL } from '@caltracker/shared';

// Smoke tests against the deployed staging site. Separate from playwright.config.ts so `pnpm test:e2e`
// never touches the network. Run with `pnpm --filter web test:e2e:staging`.
export default defineConfig({
  testDir: './e2e-staging',
  fullyParallel: false,
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL: process.env.STAGING_URL ?? SITE_URL,
    // No traces, screenshots or videos: they record what the tests type (the smoke coach's password and two-step
    // code), and the repo is public. The list reporter's output is enough to see what failed.
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
