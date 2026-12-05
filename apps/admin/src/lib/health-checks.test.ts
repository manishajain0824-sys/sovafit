import { describe, expect, it } from 'vitest';
import { healthIsStale, healthNote, healthValueText, sortChecks, summarizeHealth, type HealthCheck, type HealthRun } from './health-checks';

const c = (check_key: string, status: HealthCheck['status'], extra: Partial<HealthCheck> = {}): HealthCheck => ({
  check_key, value: 1, baseline: null, status, detail: {}, ...extra,
});

describe('summarizeHealth', () => {
  it('counts and has no banner when nothing failed', () => {
    const run: HealthRun = { run_at: 'x', checks: [c('a', 'ok'), c('b', 'warn')] };
    expect(summarizeHealth(run)).toEqual({ fail: 0, warn: 1, ok: 1, banner: null });
  });
  it('names the failing checks in the banner', () => {
    const run: HealthRun = { run_at: 'x', checks: [c('cron_jobs', 'fail'), c('db_size', 'ok')] };
    const s = summarizeHealth(run);
    expect(s.fail).toBe(1);
    expect(s.banner).toBe('Health check failed: scheduled jobs running on time');
  });
  it('handles no run yet', () => {
    expect(summarizeHealth(null)).toEqual({ fail: 0, warn: 0, ok: 0, banner: null });
  });
});

describe('sortChecks', () => {
  it('puts fail, then warn, then ok, keeping order inside a group', () => {
    const out = sortChecks([c('a', 'ok'), c('b', 'warn'), c('c', 'fail'), c('d', 'ok'), c('e', 'fail')]);
    expect(out.map((x) => x.check_key)).toEqual(['c', 'e', 'b', 'a', 'd']);
  });
});

describe('wording', () => {
  it('formats values', () => {
    expect(healthValueText(c('db_size', 'ok', { value: 37.5 }))).toBe('37.5%');
    expect(healthValueText(c('push_bad_outcomes', 'ok', { value: 0.583 }))).toBe('58% bad');
    expect(healthValueText(c('cron_jobs', 'ok', { value: 0 }))).toBe('all on time');
    expect(healthValueText(c('app_build', 'ok', { value: null }))).toBe('none');
  });
  it('adds a note only when something is wrong, with no personal content', () => {
    expect(healthNote(c('workouts_24h', 'ok', { baseline: 5 }))).toBeNull();
    expect(healthNote(c('workouts_24h', 'warn', { value: 0, baseline: 5 }))).toBe('Usually about 5');
    expect(healthNote(c('workout_revisions', 'warn', { detail: { max_revision: 3046 } }))).toBe('Highest revision 3046');
    expect(healthNote(c('cron_jobs', 'fail', { detail: { stale: ['push-send'], never_succeeded: ['x'] } }))).toBe('push-send, x');
  });
});

describe('healthIsStale', () => {
  const now = new Date('2026-12-05T12:00:00Z');
  it('is stale with no run or one over 36 h old', () => {
    expect(healthIsStale(null, now)).toBe(true);
    expect(healthIsStale({ run_at: null, checks: [] }, now)).toBe(true);
    expect(healthIsStale({ run_at: '2026-12-03T23:00:00Z', checks: [] }, now)).toBe(true);
    expect(healthIsStale({ run_at: '2026-12-05T06:40:00Z', checks: [] }, now)).toBe(false);
  });
});
