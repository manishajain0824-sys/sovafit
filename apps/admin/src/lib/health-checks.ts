/** The daily health check: shape of admin_health_latest (20261204200000_daily_health_check.sql) and its wording. */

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
  cron_jobs: 'Scheduled jobs running on time',
};

const SIZE_KEYS = new Set(['db_size', 'storage_size']);

export const healthLabel = (key: string) => LABELS[key] ?? key.replace(/_/g, ' ');

export const healthStatusLabel = (s: HealthStatus) => (s === 'fail' ? 'Fail' : s === 'warn' ? 'Warn' : 'OK');

/** "12", "37%", "41% bad" for the value column. */
export function healthValueText(c: HealthCheck): string {
  if (c.value === null) return 'none';
  if (SIZE_KEYS.has(c.check_key)) return `${c.value}%`;
  if (c.check_key === 'push_bad_outcomes') return `${Math.round(c.value * 100)}% bad`;
  if (c.check_key === 'cron_jobs') return c.value === 0 ? 'all on time' : `${c.value} late`;
  return String(c.value);
}

/** Short extra line, only when something needs saying; never personal content. */
export function healthNote(c: HealthCheck): string | null {
  if (c.status === 'ok') return null;
  const d = c.detail;
  if (c.check_key === 'cron_jobs') {
    const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
    const names = [...list(d.stale), ...list(d.never_succeeded)];
    return names.length ? names.join(', ') : null;
  }
  if (c.check_key === 'workout_revisions') return `Highest revision ${String(d.max_revision)}`;
  if (c.check_key === 'push_devices_fresh') return 'People signed in but no phone has checked in';
  if (c.baseline !== null && !SIZE_KEYS.has(c.check_key)) {
    return c.check_key === 'push_bad_outcomes' ? `Usually ${Math.round(c.baseline * 100)}%` : `Usually about ${c.baseline}`;
  }
  return null;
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
    ? `Health check failed: ${fail.map((c) => healthLabel(c.check_key).replace(/ \(.*\)$/, '').toLowerCase()).join('; ')}`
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
