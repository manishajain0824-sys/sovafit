import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { loadInbodyRoster } from './inbody-roster';

/** A fake Supabase that records every filter each table was asked with. */
function fakeDb(rows: Record<string, unknown[]>) {
  const asked: Record<string, Array<[string, string, unknown]>> = {};
  const from = (table: string) => {
    let range: [number, number] | null = null;
    let counted = false;
    const q: Record<string, unknown> = {};
    for (const m of ['eq', 'in', 'order']) q[m] = (col: string, v: unknown) => ((asked[table] ??= []).push([m, col, v]), q);
    q.select = (_c: string, o?: { count?: string }) => ((counted = o?.count === 'exact'), q);
    q.range = (a: number, b: number) => ((range = [a, b]), q);
    q.then = (ok: (v: unknown) => unknown) => {
      const data = range && range[0] > 0 ? [] : (rows[table] ?? []);
      return Promise.resolve({ data, error: null, count: counted ? data.length : null }).then(ok);
    };
    return q;
  };
  return { db: { from } as unknown as SupabaseClient<Database>, asked };
}

describe('loadInbodyRoster', () => {
  const rows = {
    workspace_members: [{ user_id: 'c1' }, { user_id: 'c2' }],
    profiles: [{ id: 'c1', first_name: 'Client', last_name: 'A' }, { id: 'c2', first_name: 'Client', last_name: 'B' }],
    body_measurements: [
      { id: 's2', client_id: 'c1', measured_on: '2026-12-03', created_at: '2026-12-03T09:00:00Z', body_measurement_values: [{ metric_key: 'body_fat_pct', value: '18.9' }] },
      { id: 's1', client_id: 'c1', measured_on: '2026-11-05', created_at: '2026-11-05T09:00:00Z', body_measurement_values: [{ metric_key: 'body_fat_pct', value: 20 }] },
    ],
  };

  it('reads only the coach’s workspace and only coach-entered scans', async () => {
    const { db, asked } = fakeDb(rows);
    await loadInbodyRoster(db, 'ws1', '2026-12-08');
    expect(asked.workspace_members).toContainEqual(['eq', 'workspace_id', 'ws1']);
    expect(asked.workspace_members).toContainEqual(['eq', 'role', 'client']);
    expect(asked.body_measurements).toContainEqual(['eq', 'workspace_id', 'ws1']);
    expect(asked.body_measurements).toContainEqual(['eq', 'source', 'coach']);
  });

  it('gives every current client a row with the latest scan and the one before', async () => {
    const { db } = fakeDb(rows);
    const roster = await loadInbodyRoster(db, 'ws1', '2026-12-08');
    expect(roster.find((r) => r.clientId === 'c1')).toMatchObject({ name: 'Client A', scanCount: 2, latest: { body_fat_pct: 18.9 }, previous: { body_fat_pct: 20 } });
    expect(roster.find((r) => r.clientId === 'c2')).toMatchObject({ name: 'Client B', scanCount: 0, latestOn: null });
  });
});
