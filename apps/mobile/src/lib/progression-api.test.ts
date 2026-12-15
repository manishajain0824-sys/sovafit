// fetchProgression carries the client's open flags, so a flagged lift never gets an increase.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ rows: [] as unknown[], flags: [] as unknown[], flagError: false }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('./me', () => ({ requireMyId: () => Promise.resolve('u1') }));
vi.mock('./access', () => ({ isPausedRefusal: () => false, reportPausedRefusal: () => undefined }));
vi.mock('./supabase', () => ({
  supabase: {
    rpc: (name: string) =>
      Promise.resolve(
        name === 'progression_history'
          ? { data: state.rows, error: null }
          : { data: state.flags, error: state.flagError ? { code: '500' } : null },
      ),
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { workspace_id: 'w' }, error: null }) }) }) }),
  },
}));

import { fetchProgression } from './log-api';

const id = '00000000-0000-4000-8000-000000000001';

beforeEach(() => {
  state.rows = [{ exercise_id: id, session: 1, set_type: 'normal', completed: true, actual_reps: 10, actual_weight_kg: 60, primary_muscles: ['quadriceps'] }];
  state.flags = [
    { id: 'f', region: 'knee', side: 'L', type: 'pain', since: '2026-12-01', client_note: '', status: 'open', resolved_on: null, created_at: '2026-12-01', added_by_me: true, added_by_name: null },
  ];
  state.flagError = false;
});

describe('fetchProgression', () => {
  it('returns each history with the open flags', async () => {
    const h = await fetchProgression(id, [id]);
    expect(h[id]?.flags).toMatchObject([{ region: 'knee', status: 'open' }]);
  });

  it('throws when the flags cannot be read, so nothing is suggested', async () => {
    state.flagError = true;
    await expect(fetchProgression(id, [id])).rejects.toThrow('flags read failed');
  });
});
