import { describe, expect, it } from 'vitest';
import type { ClientFlag } from '@caltracker/shared';
import { loadProgression } from './progression';

const id = '00000000-0000-4000-8000-000000000001';
const rows = [{ exercise_id: id, session: 1, set_type: 'normal', completed: true, actual_reps: 10, actual_weight_kg: 60, primary_muscles: ['chest'] }];
const supabase = { rpc: () => Promise.resolve({ data: rows, error: null }) } as unknown as Parameters<typeof loadProgression>[0];

describe('loadProgression', () => {
  it('carries the client flags that hold increases', async () => {
    const flags = [{ region: 'shoulder', type: 'pain', status: 'open' }] as unknown as ClientFlag[];
    expect((await loadProgression(supabase, id, [id], flags))[id]?.flags).toBe(flags);
  });
});
