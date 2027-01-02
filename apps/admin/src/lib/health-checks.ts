/** The daily health check: shape of admin_health_latest (20261204400000_daily_health_check.sql) and its wording. */

export type HealthStatus = 'ok' | 'warn' | 'fail';

export type HealthCheck = {
  check_key: string;
  value: number | null;
  baseline: number | null;
  status: HealthStatus;
  detail: Record<string, unknown>;
};

export type HealthRun = { run_at: string | null; checks: HealthCheck[] };

const LABELS: Record<string, string> = {
  push_devices_fresh: 'Phones registered for notifications (48 h)',
  push_bad_outcomes: 'Notifications that did not reach a phone (24 h)',
  app_build: 'Newest app build in use',
  active_users_24h: 'People active (24 h)',
  workouts_24h: 'Workouts finished (24 h)',
  workout_revisions: 'Workouts saved over 500 times (7 days)',
  uploads_24h: 'Photos and files uploaded (24 h)',
  messages_24h: 'Messages sent (24 h)',
  posts_24h: 'Community posts (24 h)',
  apple_health_24h: 'Apple Health readings (24 h)',
  db_size: 'Database size, of the 500 MB free limit',
  storage_size: 'File storage, of the 1 GB free limit',
  assistant_chats_mb: 'Saved Sova chats, in MB',
  cron_jobs: 'Scheduled jobs running on time',
};

const SIZE_KEYS = new Set(['db_size', 'storage_size']);

export const healthLabel = (key: string) => LABELS[key] ?? key.replace(/_/g, ' ');

export const healthStatusLabel = (s: HealthStatus) => (s === 'fail' ? 'Fail' : s === 'warn' ? 'Warn' : 'OK');

/** "12", "37%", "41% bad" for the value column. */
export function healthValueText(c: HealthCheck): string {
  if (c.value === null) return 'not measured yet';
  if (SIZE_KEYS.has(c.check_key)) return `${c.value}%`;
  if (c.check_key === 'push_bad_outcomes') return `${Math.round(c.value * 100)}% bad`;
  if (c.check_key === 'cron_jobs') return c.value === 0 ? 'all on time' : `${c.value} late`;
  return String(c.value);
}

/** Plain words for the scheduled jobs (pg_cron job names) shown when one is late. */
const JOB_WORDS: Record<string, string> = {
  'push-send': 'sending notifications',
  'push-reminders': 'daily reminders',
  'push-cleanup': 'notification clean-up',
  'push-task-reminders': 'task reminders',
  'award-catchup': 'badge catch-up',
  'auto-finish-stale-logs': 'finishing forgotten workouts',
  'privacy-retention': 'old-data clean-up',
  'billing-expire-trials': 'ending trials',
  'billing-trial-emails': 'trial emails',
  'billing-rebalance': 'seat rebalancing',
  'assistant-chats-cleanup': 'deleting old Sova chats',
  'health-check': 'the daily health check',
};

export const jobWords = (name: string) => JOB_WORDS[name] ?? 'a background job';

const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** Whole-number or one-decimal text for a count; no internal names. */
const num = (n: number | null) => (n === null ? '0' : String(Math.round(n * 10) / 10));

/**
 * A line under a warning or failure: what it means and what to do next, in plain words. Never personal content or
 * internal keys. Nothing for a healthy check.
 */
export function healthNote(c: HealthCheck): string | null {
  if (c.status === 'ok') return null;
  const d = c.detail;
  const fail = c.status === 'fail';
  switch (c.check_key) {
    case 'cron_jobs': {
      const names = [...new Set([...list(d.stale), ...list(d.never_succeeded)].map(jobWords))];
      const what = names.length ? names.join(', ') : 'a background job';
      return `Not running on time: ${what}. Check the Supabase dashboard (Database, Cron) for errors, then press Run now.`;
    }
    case 'workout_revisions':
      return `Highest save count ${String(d.max_revision)}. A phone may be stuck saving the same workout: ask that person to update the app and reopen it.`;
    case 'push_devices_fresh':
      return 'People are signing in but no phone has registered for notifications in 2 days. Check the notification sender and try a test notification.';
    case 'push_bad_outcomes':
      return `Usually ${Math.round((c.baseline ?? 0) * 100)}% fail. ${fail ? 'Almost every notification is failing: check the Apple push key in Supabase.' : 'Watch it for a day; if it stays high, check the Apple push key.'}`;
    case 'app_build':
      return 'Everyone recent is below the minimum build. Check the latest TestFlight build went out.';
    case 'db_size':
      return fail ? 'The database is nearly full. Delete old data or move to a paid plan before it stops accepting writes.' : 'The database is filling up. Plan to clear old data or upgrade.';
    case 'assistant_chats_mb':
      return 'The database is over 300 MB. Keep Sova chats 30 days instead of 90.';
    case 'storage_size':
      return fail ? 'File storage is nearly full. Remove old files or upgrade before uploads stop.' : 'File storage is filling up. Plan to clear old files or upgrade.';
    default:
      return c.baseline !== null ? `Usually about ${num(c.baseline)} a day. Check whether the app or a feature is broken.` : null;
  }
}

/** The pill: label and tone. An unknown build is neutral, not OK. */
export function healthPill(c: HealthCheck): { label: string; tone: 'lime' | 'tape' | 'red' | 'grey' } {
  if (c.check_key === 'app_build' && c.value === null && c.status === 'ok') return { label: 'Not measured', tone: 'grey' };
  return { label: healthStatusLabel(c.status), tone: c.status === 'fail' ? 'red' : c.status === 'warn' ? 'tape' : 'lime' };
}

/** True when no notification-related check is failing or warning (feeds the Product health "all good" line). */
export function notificationChecksOk(run: HealthRun | null): boolean {
  return !(run?.checks ?? []).some((c) => (c.check_key.startsWith('push_') || c.check_key === 'cron_jobs') && c.status !== 'ok');
}

export type HealthSummary = { fail: number; warn: number; ok: number; banner: string | null };

/** Counts, and the red banner text when anything failed. */
export function summarizeHealth(run: HealthRun | null): HealthSummary {
  const checks = run?.checks ?? [];
  const fail = checks.filter((c) => c.status === 'fail');
  const s = {
    fail: fail.length,
    warn: checks.filter((c) => c.status === 'warn').length,
    ok: checks.filter((c) => c.status === 'ok').length,
  };
  const banner = fail.length
    ? `Daily check failed: ${fail.map((c) => healthLabel(c.check_key).replace(/ \(.*\)$/, '').toLowerCase()).join('; ')}`
    : null;
  return { ...s, banner };
}

/** The failures first, then warnings, then the rest (stable within each). */
export function sortChecks(checks: HealthCheck[]): HealthCheck[] {
  const rank = { fail: 0, warn: 1, ok: 2 } as const;
  return checks.map((c, i) => [c, i] as const).sort((a, b) => rank[a[0].status] - rank[b[0].status] || a[1] - b[1]).map(([c]) => c);
}

/** Older than 36 hours (or never run): the daily job itself is not running. */
export function healthIsStale(run: HealthRun | null, now: Date): boolean {
  if (!run?.run_at) return true;
  return now.getTime() - Date.parse(run.run_at) > 36 * 3_600_000;
}
