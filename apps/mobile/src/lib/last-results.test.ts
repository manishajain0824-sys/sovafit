// fetchLastResults passes on the plan weight each set had then, and leaves it out when the server doesn't send it.
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('./me', () => ({ requireMyId: () => Promise.resolve('u1') }));
vi.mock('./access', () => ({ isPausedRefusal: () => false, reportPausedRefusal: () => undefined }));
vi.mock('./supabase', () => ({ supabase: { rpc: () => Promise.resolve({ data: state.rows, error: null }) } }));

import { fetchLastResults } from './log-api';

const id = '00000000-0000-4000-8000-000000000001';
const row = { exercise_id: id, finished_at: '2026-12-01T10:00:00Z', set_type: 'normal', actual_reps: 8, actual_weight_kg: '50', actual_duration_s: null, actual_distance_m: null };
const first = async () => (await fetchLastResults([id]))[id].sets[0];

describe('fetchLastResults and the plan weight', () => {
  it('reads it as a number, or null when the plan had none', async () => {
    state.rows = [{ ...row, target_weight_kg: '60.0' }];
    expect((await first()).targetWeightKg).toBe(60);
    state.rows = [{ ...row, target_weight_kg: null }];
    expect((await first()).targetWeightKg).toBeNull();
  });

  it('has no such key from an older server', async () => {
    state.rows = [row];
    expect('targetWeightKg' in (await first())).toBe(false);
  });
});
