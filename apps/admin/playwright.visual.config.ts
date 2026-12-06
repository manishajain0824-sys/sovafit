import { defineConfig, devices } from '@playwright/test';

// Visual (screenshot) regression tests of the admin site: docs/runbooks/visual-tests.md. Run them with
// `pnpm test:visual` from the repository root: the browser must be the Linux one in the Playwright Docker image
// (scripts/visual-tests.sh starts it), so the pictures match on every machine and in CI.
const wsEndpoint = process.env.VISUAL_WS_ENDPOINT;
if (!wsEndpoint) {
  throw new Error('Visual tests need the Linux browser in Docker: run `pnpm test:visual` (scripts/visual-tests.sh). See docs/runbooks/visual-tests.md.');
}

const isCI = Boolean(process.env.CI);
const port = process.env.E2E_ADMIN_PORT ?? '3100';
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: './e2e/visual',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS ?? 2),
  forbidOnly: isCI,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-visual-report' }]],
  outputDir: 'test-results-visual',
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFileName}/{arg}{ext}',
  expect: {
    timeout: 15_000,
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled', caret: 'hide', scale: 'css' },
  },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    timezoneId: 'UTC',
    locale: 'en-US',
    colorScheme: 'light',
    connectOptions: { wsEndpoint, exposeNetwork: '<loopback>' },
  },
  projects: [{ name: 'visual', testMatch: /\.visual\.ts$/, use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Always the production build (scripts/visual-tests.sh builds it first locally): dev mode draws its own overlay.
      command: `pnpm exec next start -p ${port}`,
      url: `${baseURL}/sign-in`,
      // Never someone else's dev server on that port: always this checkout's build.
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
