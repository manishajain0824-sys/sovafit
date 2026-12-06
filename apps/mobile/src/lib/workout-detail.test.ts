import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown; error: unknown };
const { calls, answers } = vi.hoisted(() => ({ calls: [] as string[], answers: [] as Answer[] }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('./me', () => ({ requireMyId: () => Promise.resolve('u1') }));
vi.mock('./supabase', () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ['eq', 'in']) q[m] = () => q;
    q.select = (sel: string) => {
      calls.push(`${table}: ${sel.includes('exercise_overrides(') ? 'embedded' : 'plain'}`);
      return q;
    };
    const next = () => Promise.resolve(answers.shift() ?? { data: [], error: null });
    q.maybeSingle = next;
    q.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => next().then(ok, bad);
    return q;
  };
  return { supabase: { from: chain } };
});

import { fetchWorkoutDetail } from './workouts-api';

const ID = '11111111-1111-4111-8111-111111111111';
const row = { id: ID, name: 'Legs', notes: null, client_id: 'u1', scheduled_on: '2026-11-29', workspace_id: 'ws1', workout_blocks: [] };

beforeEach(() => {
  calls.length = 0;
  answers.length = 0;
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('fetchWorkoutDetail: one request, the old read only for an embed PostgREST refuses (review M6)', () => {
  it('one request when the embed works', async () => {
    answers.push({ data: row, error: null });
    await expect(fetchWorkoutDetail(ID)).resolves.toMatchObject({ doc: { id: ID, name: 'Legs' }, scheduledOn: '2026-11-29' });
    expect(calls).toEqual(['workouts: embedded']);
  });

  it('a PGRST2xx shape error falls back to the three-step read', async () => {
    answers.push({ data: null, error: { code: 'PGRST200', message: 'Could not find a relationship' } }, { data: row, error: null });
    await expect(fetchWorkoutDetail(ID)).resolves.toMatchObject({ doc: { id: ID } });
    expect(calls).toEqual(['workouts: embedded', 'workouts: plain']);
  });

  it('no signal fails at once (no second try that would fail the same way), keeping the cause', async () => {
    answers.push({ data: null, error: { code: '', message: 'TypeError: Network request failed' } });
    const e = await fetchWorkoutDetail(ID).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(Error);
    expect((e as { cause?: unknown }).cause).toEqual({ code: '', message: 'TypeError: Network request failed' });
    expect(calls).toEqual(['workouts: embedded']);
  });

  it('a refusal fails too, without the fallback', async () => {
    answers.push({ data: null, error: { code: '42501', message: 'permission denied' } });
    await expect(fetchWorkoutDetail(ID)).rejects.toThrow();
    expect(calls).toEqual(['workouts: embedded']);
  });
});
