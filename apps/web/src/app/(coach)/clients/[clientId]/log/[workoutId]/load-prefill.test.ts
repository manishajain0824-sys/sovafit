import { beforeEach, describe, expect, it, vi } from 'vitest';

// The logger's action for an exercise swapped in: coach first, then the same two database functions the page reads.
const m = vi.hoisted(() => ({ requireCoach: vi.fn(), rpc: vi.fn<(name: string, args: { p_exercise_ids: string[] }) => Promise<{ data: unknown; error: null }>>() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/auth', () => ({ requireCoach: m.requireCoach }));
vi.mock('@/lib/client-flags', () => ({ getOpenClientFlags: () => Promise.resolve([]) }));
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: () => Promise.resolve({ rpc: m.rpc }) }));
vi.mock('@/lib/recompute-award', () => ({ recomputeAward: vi.fn() }));
vi.mock('@/lib/logs', () => ({ loadLog: vi.fn() }));
const { loadPrefill } = await import('./actions');

const CLIENT = '00000000-0000-4000-8000-000000000001';
const WORKOUT = '00000000-0000-4000-8000-000000000002';
const PRESS = '00000000-0000-4000-8000-000000000003';

beforeEach(() => {
  vi.resetAllMocks();
  m.requireCoach.mockResolvedValue({ workspaceId: 'w' });
  m.rpc.mockImplementation((name) => Promise.resolve({
    data: name === 'coach_last_results' ? [{ exercise_id: PRESS, set_type: 'normal', actual_reps: 12, actual_weight_kg: 40, actual_duration_s: null, actual_distance_m: null, target_weight_kg: '45' }] : [],
    error: null,
  }));
});

describe('loadPrefill', () => {
  it('gives the swapped-in exercise its own last time', async () => {
    const out = await loadPrefill({ clientId: CLIENT, workoutId: WORKOUT, exerciseIds: [PRESS, 'nope'] });
    expect(out.lastTimes[PRESS]?.map((s) => s.actualWeightKg)).toEqual([40]);
    expect(out.lastTimes[PRESS]?.[0]?.targetWeightKg).toBe(45);
    expect(m.rpc.mock.calls.map(([name]) => name).sort()).toEqual(['coach_last_results', 'progression_history']);
    for (const [, args] of m.rpc.mock.calls) expect(args).toMatchObject({ p_exercise_ids: [PRESS] });
  });

  it('reads nothing for a bad id, or when the caller is no coach', async () => {
    expect(await loadPrefill({ clientId: 'x', workoutId: WORKOUT, exerciseIds: [PRESS] })).toEqual({ lastTimes: {}, progression: {} });
    m.requireCoach.mockRejectedValue(new Error('NEXT_REDIRECT'));
    await expect(loadPrefill({ clientId: CLIENT, workoutId: WORKOUT, exerciseIds: [PRESS] })).rejects.toThrow();
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
