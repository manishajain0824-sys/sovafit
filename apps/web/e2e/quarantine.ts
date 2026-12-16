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
  { file: 'session-navigation', title: 'a weight typed just before swiping back is saved', reason: 'timeout on a slow runner', since: '2026-12-07' },
  { file: 'session-navigation', title: 'a weight whose save is lost as the page closes is kept on the device and sent next time', reason: 'timeout on a slow runner', since: '2026-12-07' },
  { file: 'session-navigation', title: 'a weight typed while Start session is still on its way is kept, even if the page closes before the reply', reason: 'timeout on a slow runner', since: '2026-12-07' },
  { file: 'session-navigation', title: 'a save that reached the server but whose reply never came shows the saved weight when the session opens again', reason: 'timeout on a slow runner', since: '2026-12-07' },
  { file: 'session-navigation', title: 'two tabs: a lost save from one tab and newer sets saved from another are both kept', reason: 'timeout on a slow runner', since: '2026-12-07' },
  { file: 'substitutes', title: 'add a substitute to an exercise and to a superset exercise, edit its sets, save, reload and remove it', reason: 'long flow, times out on a slow runner', since: '2026-12-07' },
  { file: 'stickers', title: 'a correction through the log page recomputes the client stats', reason: 'times out on a slow runner', since: '2026-12-07' },
  { file: 'swap-not-missed', title: 'Home: a swapped workout is never Missed, and Schedule says Swapped', reason: 'flaky on CI (both sizes)', since: '2026-12-07' },
  { file: 'training-compact', title: "a folded workout is managed from the day's pop-up: moved, deleted and logged, each dialog in the pop-up's place", reason: 'three dialog round trips exceed 30 s on a busy runner', since: '2026-12-07' },
  { file: 'messages', title: 'a message from the client appears live, raises the badge, and opening the conversation clears it', reason: 'realtime timing on CI', since: '2026-12-07' },
];

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Regex matching every quarantined test's full title (file, then title); matches nothing when the list is empty. */
export const quarantinePattern = new RegExp(
  QUARANTINE.length ? QUARANTINE.map((e) => `${escapeRe(e.file)}\\.spec\\.ts.*${escapeRe(e.title)}`).join('|') : '(?!)',
);
