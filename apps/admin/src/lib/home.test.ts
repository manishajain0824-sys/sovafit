import { describe, expect, it } from 'vitest';
import { coachNumbers, dailyCheck, freeAccess, meterText } from './home';
import type { HealthCheck, HealthRun } from './health-checks';

const now = new Date('2026-12-16T12:00:00Z');
const check = (status: HealthCheck['status'], check_key = 'active_users_24h', value: number | null = 1): HealthCheck => ({ check_key, status, value, baseline: null, detail: {} });
const run = (checks: HealthCheck[], run_at = '2026-12-16T06:40:00Z'): HealthRun => ({ run_at, checks });

describe('dailyCheck', () => {
  it('never reads as passed without data', () => {
    for (const r of [null, run([]), { run_at: null, checks: [check('ok')] }, run([check('ok')], '2026-12-14T06:40:00Z')]) {
      expect(dailyCheck(r, now).tone).toBe('problem');
    }
  });
  it('reports the worst result', () => {
    expect(dailyCheck(run([check('ok'), check('warn'), check('fail')]), now)).toMatchObject({ word: 'Check failed', tone: 'problem' });
    expect(dailyCheck(run([check('ok'), check('warn')]), now)).toMatchObject({ word: 'Check warned', tone: 'watch' });
    expect(dailyCheck(run([check('ok')]), now)).toMatchObject({ word: 'Checks passed', tone: 'good' });
  });
});

describe('coachNumbers', () => {
  const row = (user_id: string, workspace_id: string, health: string, clients: number, is_test = false) => ({ user_id, workspace_id, health, clients, is_test });
  it('counts people once, and a workspace with two coaches once for clients; test accounts left out', () => {
    const rows = [row('a', 'w1', 'good', 3), row('b', 'w1', 'inactive', 3), row('c', 'w2', 'quiet', 2), row('t', 'w3', 'good', 9, true)];
    expect(coachNumbers(rows)).toEqual({ coaches: 3, active: 1, inactive: 1, clients: 5 });
  });
});

describe('freeAccess', () => {
  it('counts comped workspaces and the earliest end date', () => {
    const row = (status: string, comp_until: string | null, is_test = false) => ({ status, comp_until, is_test });
    expect(freeAccess([row('comped', null), row('comped', '2027-02-01'), row('comped', '2027-01-01'), row('trialing', null), row('comped', '2026-12-20', true)])).toEqual({
      count: 3,
      earliestEnd: '2027-01-01',
    });
    expect(freeAccess([])).toEqual({ count: 0, earliestEnd: null });
  });
});

describe('meterText', () => {
  it('shows a percentage, or says it is unknown', () => {
    expect(meterText(run([check('ok', 'db_size', 37)]), 'db_size')).toBe('37%');
    expect(meterText(run([]), 'db_size')).toBe('unknown');
    expect(meterText(null, 'storage_size')).toBe('unknown');
  });
});
