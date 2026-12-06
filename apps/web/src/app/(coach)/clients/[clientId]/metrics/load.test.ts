import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { loadCustomMetrics, loadMetricDefinition } from './load';

// A one-client metric never shows on another client: every custom metric read asks for this client's + all-client ones.
const CLIENT = '00000000-0000-4000-8000-000000000002';
const ROW = { id: '00000000-0000-4000-8000-0000000000aa', name: 'Hips', kind: 'length', unit_label: '', min: '40', max: '200', decimals: 1, archived_at: null, client_id: CLIENT, created_by_role: 'client' };

function fake(data: unknown) {
  const filters: [string, unknown][] = [];
  const builder = {
    select: (cols: string) => (filters.push(['select', cols]), builder),
    eq: (col: string, v: unknown) => (filters.push([`eq:${col}`, v]), builder),
    or: (f: string) => (filters.push(['or', f]), builder),
    order: () => builder,
    maybeSingle: () => Promise.resolve({ data, error: null }),
    then: (ok: (r: unknown) => unknown) => Promise.resolve({ data, error: null }).then(ok),
  };
  const supabase = { from: () => builder } as unknown as SupabaseClient<Database>;
  return { supabase, filters };
}

describe('loadCustomMetrics', () => {
  it("reads only this client's and the all-client metrics, with their scope", async () => {
    const { supabase, filters } = fake([ROW]);
    const out = await loadCustomMetrics(supabase, 'ws', CLIENT);
    expect(filters).toContainEqual(['eq:workspace_id', 'ws']);
    expect(filters).toContainEqual(['or', `client_id.is.null,client_id.eq.${CLIENT}`]);
    expect(filters.find(([k]) => k === 'select')?.[1]).toContain('client_id, created_by_role');
    expect(out).toEqual([{ ...ROW, min: 40, max: 200 }]);
  });

  it('refuses a bad client id before any query', async () => {
    const { supabase, filters } = fake([]);
    await expect(loadCustomMetrics(supabase, 'ws', 'x),client_id.not.is.null')).rejects.toThrow();
    expect(filters).toHaveLength(0);
  });
});

describe('loadMetricDefinition', () => {
  it("looks a custom metric up for this client only (another client's is not found)", async () => {
    const { supabase, filters } = fake(null);
    expect(await loadMetricDefinition(supabase, 'ws', `custom:${ROW.id}`, CLIENT)).toBeNull();
    expect(filters).toContainEqual(['or', `client_id.is.null,client_id.eq.${CLIENT}`]);
  });

  it('builds a one-client definition', async () => {
    const { supabase } = fake(ROW);
    expect(await loadMetricDefinition(supabase, 'ws', `custom:${ROW.id}`, CLIENT)).toMatchObject({ label: 'Hips', clientId: CLIENT, createdBy: 'client' });
  });
});
