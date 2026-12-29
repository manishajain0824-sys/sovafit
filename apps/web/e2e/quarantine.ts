// Quarantine list: known-flaky e2e tests.
//
// A quarantined test still runs in CI, but in its own non-blocking step (e2e.yml, shard 1 only, continue-on-error), so
// it cannot fail the required `e2e / e2e` check or force a rerun of 8 shards. The main run skips it.
//
// Add an entry: put the spec file (without .spec.ts), the test's exact title, a reason and today's date below. Only
// quarantine a test that is flaky for a known, non-product reason (slow runner, timing). A real bug is fixed, not listed.
// Remove an entry: delete it here once the test has been fixed (or made stable); it then runs in the main run again.
// Review the list whenever you touch it; an entry older than ~30 days should be fixed or deleted.
//
// Modes (env E2E_QUARANTINE, read by playwright.config.ts): unset = run everything (local default); `skip` = run all but
// the quarantined tests (CI main run); `only` = run just the quarantined tests (CI non-blocking step).

export interface QuarantineEntry {
  file: string;
  title: string;
  reason: string;
  since: string;
}

export const QUARANTINE: QuarantineEntry[] = [
  {
    file: 'assessments',
    title: 'start an Initial, run two tests with a mix of severities, finish, and see the score',
    reason: 'Summary not shown within the 5 s default wait on a loaded CI runner: main 86461d9f and PR 925 (no web change), passed on rerun.',
    since: '2026-12-29',
  },
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Regex matching every quarantined test's full title (file, then title); matches nothing when the list is empty. */
export const quarantinePattern = new RegExp(
  QUARANTINE.length ? QUARANTINE.map((e) => `${escapeRe(e.file)}\\.spec\\.ts.*${escapeRe(e.title)}`).join('|') : '(?!)',
);
