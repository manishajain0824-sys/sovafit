import { defineConfig, devices, type ReporterDescription } from '@playwright/test';
import { quarantinePattern } from './e2e/quarantine';

const isCI = Boolean(process.env.CI);
// CI writes a blob report per shard (the e2e-report job merges them); the quarantine run also writes JSON for its summary.
const ciReporters: ReporterDescription[] = [['list'], ['blob']];
if (process.env.E2E_QUARANTINE === 'only') ciReporters.push(['json']);
// Web app port. 3000 locally; the self-hosted CI runner sets E2E_WEB_PORT so it never clashes with a developer's server.
const port = process.env.E2E_WEB_PORT ?? '3000';
const baseURL = `http://localhost:${port}`;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  // Locally: two workers. More than that exhausts the local auth container's outgoing ports on a Mac (each auth request
  // opens a new database connection, which then sits in TIME_WAIT), and sign-ins fail with "Database error". CI runs
  // on GitHub-hosted Linux, shards the suite over 8 jobs (each with its own Supabase) and signs in once per run, so it
  // can use E2E_WORKERS (set in .github/workflows/ci.yml).
  workers: Number(process.env.E2E_WORKERS ?? 2),
  forbidOnly: isCI,
  // Known-flaky tests (e2e/quarantine.ts): E2E_QUARANTINE=skip leaves them out, =only runs just them.
  ...(process.env.E2E_QUARANTINE === 'skip' && { grepInvert: quarantinePattern }),
  ...(process.env.E2E_QUARANTINE === 'only' && { grep: quarantinePattern }),
  retries: isCI ? 1 : 0,
  reporter: isCI ? ciReporters : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    // Signs the demo coach in once and saves the session for signInAsCoach() (e2e/helpers.ts).
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
    // A few race-prone client page tests again, with the browser's database reads ~300 ms late (e2e/slow-db.ts): the
    // coach shell pages read in the browser, so a late read landing under the next tap shows up here every time.
    {
      name: 'slow-db',
      use: { ...devices['Desktop Chrome'] },
      dependencies: ['setup'],
      testMatch: ['phone-client-page.spec.ts', 'phone-quick-b.spec.ts', 'screen-state.spec.ts'],
      grep: /stays clear of the stuck bar and of the toast|a workout deleted since is not "moved back"|without the Navigation API/,
    },
  ],
  webServer: [
    {
      // CI builds the app in its own step first (cached), so here it only starts it.
      command: isCI ? `pnpm exec next start -p ${port}` : `pnpm exec next dev -p ${port}`,
      url: `${baseURL}/sign-in`,
      // The public site's tests (e2e/public-site.spec.ts) use 127.0.0.1 as the root domain, with this preview token.
      // Coach sign-up emails (code, welcome) go to local Supabase's Mailpit (lib/marketing/mailer.ts).
      // CI runs a production build, where sign-up fails closed without a code pepper and a visitor salt: these are fake,
      // public, test-only values (never real secrets). The catcher is accepted in production only on loopback
      // (lib/marketing/mailer.ts).
      env: {
        MARKETING_DEV_HOST: '127.0.0.1',
        MARKETING_PREVIEW_TOKEN: 'e2e-preview-token-0123456789abcdef',
        MAIL_CATCHER_URL: process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324',
        SIGNUP_CODE_PEPPER: 'e2e-only-fake-signup-pepper-not-a-secret-0123',
        SITE_FORM_IP_SALT: 'e2e-only-fake-salt-not-a-secret',
      },
      reuseExistingServer: !isCI,
      timeout: 180_000,
    },
    {
      // send-invite Edge Function (needs local Supabase running and supabase/functions/.env).
      // On CI a crashed server is started again, with a warning (scripts/ci-functions-serve.sh).
      command: isCI ? 'bash ../../scripts/ci-functions-serve.sh pnpm --dir ../.. functions:serve' : 'pnpm --dir ../.. functions:serve',
      // The API gateway answers 401 even before the runtime is up, so wait for the serve banner instead.
      wait: { stdout: /Serving functions on/ },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
