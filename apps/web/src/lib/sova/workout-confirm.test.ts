import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { describe, expect, it, vi } from 'vitest';
import { JORDAN, TODAY, lowerDraft } from './eval/fixtures';
import { confirmSovaWorkout } from './workout-confirm';
import type { WorkoutConfirm } from './workout-cards';
import { supabaseWorkoutReads } from './workout-reads';

const WS = '2a000000-0000-4000-8000-000000000001';
const ID = '3a000000-0000-4000-8000-000000000001';
const card: WorkoutConfirm = { doc: lowerDraft().doc, date: '2027-01-07', targets: [{ clientId: JORDAN.id, newId: ID }] };
const db = (rpc: unknown) => ({ rpc }) as unknown as SupabaseClient<Database>;
const answers = (r: unknown) => vi.fn(() => Promise.resolve(r));

describe('the workout card’s one write', () => {
  it('sends the workout, the day and the ready-made ids in one call', async () => {
    const rpc = answers({ data: { status: 'assigned', off: [] }, error: null });
    expect(await confirmSovaWorkout(db(rpc), WS, card)).toEqual({ kind: 'assigned' });
    expect(rpc.mock.calls).toEqual([['assistant_create_workout', { p_workspace: WS, p_doc: card.doc, p_date: '2027-01-07', p_targets: [{ client_id: JORDAN.id, new_id: ID }] }]]);
  });

  it('tells a refusal, a switched-off client and no answer apart', async () => {
    const out = (r: unknown) => confirmSovaWorkout(db(answers(r)), WS, card);
    expect(await out({ data: { status: 'off', off: [JORDAN.id] }, error: null })).toEqual({ kind: 'off', clientIds: [JORDAN.id] });
    expect(await out({ data: null, error: { code: '22023', hint: 'past_day' } })).toEqual({ kind: 'failed', why: 'past_day' });
    expect(await out({ data: null, error: { code: '42501' } })).toEqual({ kind: 'failed' });
    expect(await out({ data: null, error: { code: '', message: 'Failed to fetch' } })).toEqual({ kind: 'unknown' });
    expect(await confirmSovaWorkout(db(vi.fn(() => Promise.reject(new Error('x')))), WS, card)).toEqual({ kind: 'unknown' });
  });

  it('a broken workout or no client never leaves the browser', async () => {
    const rpc = answers({});
    expect(await confirmSovaWorkout(db(rpc), WS, { ...card, doc: { ...card.doc, name: '' } })).toEqual({ kind: 'failed' });
    expect(await confirmSovaWorkout(db(rpc), WS, { ...card, targets: [] })).toEqual({ kind: 'failed' });
    expect(rpc).not.toHaveBeenCalled();
  });
});

it('reads last trained and planned days through the functions that leave switched-off clients out', async () => {
  const rpc = vi.fn((name: string) =>
    Promise.resolve({ error: null, data: name === 'assistant_read_finished' ? [{ client_id: JORDAN.id, finished_at: '2027-01-01T08:00:00Z' }, { client_id: JORDAN.id, finished_at: '2027-01-03T08:00:00Z' }] : [{ scheduled_on: '2027-01-06', name: 'Upper body', done: false }] }),
  );
  const reads = supabaseWorkoutReads(db(rpc), WS, TODAY);
  expect([...(await reads.lastTrained())]).toEqual([[JORDAN.id, 2]]);
  expect(await reads.planned(JORDAN.id, '2027-01-05', '2027-01-11')).toEqual([{ date: '2027-01-06', name: 'Upper body' }]);
  expect(rpc.mock.calls.every((c) => (c as unknown[])[2] && ((c as unknown[])[2] as { get?: boolean }).get === true)).toBe(true);
});
