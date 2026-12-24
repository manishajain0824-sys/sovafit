import { describe, expect, it } from 'vitest';
import type { createServerSupabase } from '@/lib/supabase/server';
import { loadPicks } from './assessment-findings';

type Row = { muscle_id: string; status: string; exercise_id: string; position: number; by_coach: boolean };

/** A client that answers the two reads of loadPicks. */
function fake(rows: Row[], savedAt: string | null) {
  const answer = (data: unknown) => {
    const q = { select: () => q, eq: () => q, order: () => Promise.resolve({ data, error: null }), maybeSingle: () => Promise.resolve({ data, error: null }) };
    return q;
  };
  return { from: (table: string) => answer(table === 'assessments' ? { picks_saved_at: savedAt } : rows) } as unknown as Awaited<ReturnType<typeof createServerSupabase>>;
}
const row: Row = { muscle_id: 'calves', status: 'over', exercise_id: 'e1', position: 0, by_coach: false };

describe('loadPicks', () => {
  it('a workout counts as saved when it has exercises or a saved time; older drafts have only exercises', async () => {
    expect(await loadPicks(fake([], null), 'w', 'a')).toEqual({ picks: [], saved: false });
    expect(await loadPicks(fake([], '2026-12-24T00:00:00Z'), 'w', 'a')).toEqual({ picks: [], saved: true });
    expect((await loadPicks(fake([row], null), 'w', 'a')).saved).toBe(true);
    expect((await loadPicks(fake([row], '2026-12-24T00:00:00Z'), 'w', 'a')).saved).toBe(true);
  });

  it('says who picked each exercise', async () => {
    const { picks } = await loadPicks(fake([row, { ...row, exercise_id: 'e2', by_coach: true }], null), 'w', 'a');
    expect(picks.map((p) => [p.exerciseId, p.byCoach])).toEqual([['e1', false], ['e2', true]]);
  });
});
