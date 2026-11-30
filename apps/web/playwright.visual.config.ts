import { defineConfig, devices } from '@playwright/test';

// Visual (screenshot) regression tests: docs/runbooks/visual-tests.md. Run them with `pnpm test:visual` from the
// repository root, never with a plain `playwright test -c`: the browser must be the Linux one in the Playwright Docker
// image (scripts/visual-tests.sh starts it), so the pictures match on every machine and in CI. A browser on macOS
// would differ in every anti-aliased pixel.
const wsEndpoint = process.env.VISUAL_WS_ENDPOINT;
if (!wsEndpoint) {
  throw new Error('Visual tests need the Linux browser in Docker: run `pnpm test:visual` (scripts/visual-tests.sh). See docs/runbooks/visual-tests.md.');
}

const isCI = Boolean(process.env.CI);
const port = process.env.E2E_WEB_PORT ?? '3000';
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: './e2e/visual',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS ?? 2),
  forbidOnly: isCI,
  // A picture that differs is a real difference: no retry that could hide a flaky one.
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-visual-report' }]],
  outputDir: 'test-results-visual',
  // One baseline per picture for every machine (no -darwin/-linux suffix: they all come from the Docker browser).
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
    // The browser runs in Docker; '<loopback>' sends its localhost/127.0.0.1 requests back through this machine.
    connectOptions: { wsEndpoint, exposeNetwork: '<loopback>' },
  },
  projects: [
    { name: 'visual-setup', testMatch: /visual\.setup\.ts/, use: { ...devices['Desktop Chrome'] } },
    { name: 'visual', testMatch: /\.visual\.ts$/, use: { ...devices['Desktop Chrome'] }, dependencies: ['visual-setup'] },
  ],
  webServer: [
    {
      // Always the production build (scripts/visual-tests.sh builds it first locally): dev mode draws its own overlay.
      command: `pnpm exec next start -p ${port}`,
      url: `${baseURL}/sign-in`,
      // The same fake, test-only values as playwright.config.ts (the public site on 127.0.0.1 with the preview token).
      env: {
        MARKETING_DEV_HOST: '127.0.0.1',
        MARKETING_PREVIEW_TOKEN: 'e2e-preview-token-0123456789abcdef',
        MAIL_CATCHER_URL: process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324',
        SIGNUP_CODE_PEPPER: 'e2e-only-fake-signup-pepper-not-a-secret-0123',
        SITE_FORM_IP_SALT: 'e2e-only-fake-salt-not-a-secret',
      },
      // Never someone else's dev server on that port: always this checkout's build.
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
