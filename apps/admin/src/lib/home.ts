import { healthIsStale, summarizeHealth, type HealthRun } from './health-checks';

/** Numbers for the role Homes, from what today's admin_* functions already return. */

export type CheckWord = { word: string; tone: 'good' | 'watch' | 'problem'; reason: string };

/** The daily check in one word. Not the planned "Healthy" rule (spec section 3). No data is never a pass. */
export function dailyCheck(run: HealthRun | null, now: Date): CheckWord {
  if (!run?.run_at || run.checks.length === 0 || healthIsStale(run, now)) {
    return { word: 'Not checked', tone: 'problem', reason: 'No daily check in the last 36 hours.' };
  }
  const s = summarizeHealth(run);
  if (s.fail > 0) return { word: 'Check failed', tone: 'problem', reason: `${s.fail} failed, ${s.warn} warned, ${s.ok} fine.` };
  if (s.warn > 0) return { word: 'Check warned', tone: 'watch', reason: `${s.warn} warned, ${s.ok} fine.` };
  return { word: 'Checks passed', tone: 'good', reason: `All ${s.ok} checks passed.` };
}

export function coachNumbers(rows: ReadonlyArray<{ user_id: string; workspace_id: string; health: string; clients: number; is_test: boolean }>) {
  const real = rows.filter((r) => !r.is_test);
  const people = (health?: string) => new Set(real.filter((r) => !health || r.health === health).map((r) => r.user_id)).size;
  const clients = new Map(real.map((r) => [r.workspace_id, r.clients]));
  return { coaches: people(), active: people('good'), inactive: people('inactive'), clients: [...clients.values()].reduce((n, c) => n + c, 0) };
}

export function freeAccess(rows: ReadonlyArray<{ status: string | null; comp_until: string | null; is_test: boolean }>) {
  const comped = rows.filter((r) => !r.is_test && r.status === 'comped');
  const ends = comped.flatMap((r) => (r.comp_until ? [r.comp_until] : [])).sort();
  return { count: comped.length, earliestEnd: ends[0] ?? null };
}

/** "37%" for the database or storage meter. */
export function meterText(run: HealthRun | null, key: 'db_size' | 'storage_size'): string {
  const value = run?.checks.find((c) => c.check_key === key)?.value;
  return value === null || value === undefined ? 'Not measured yet' : `${value}%`;
}

export function versus(pair: { this_week: number; last_week: number }): string {
  const d = pair.this_week - pair.last_week;
  return d === 0 ? 'Same as last week' : `${d > 0 ? '+' : ''}${d} vs last week`;
}

export function trend(pair: { this_week: number; last_week: number }): { word: string; tone: 'good' | 'watch' | 'neutral' } {
  if (pair.this_week > pair.last_week) return { word: 'Growing', tone: 'good' };
  if (pair.this_week < pair.last_week) return { word: 'Slipping', tone: 'watch' };
  return { word: 'Steady', tone: 'neutral' };
}
