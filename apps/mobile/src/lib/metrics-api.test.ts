// The name clash words read the client's own metrics again (review of #174): the list on screen can be out of date.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CustomMetricRecord } from '@caltracker/shared';

type Answer = { data: unknown[] | null; error: { message: string } | null };
const { calls, answer } = vi.hoisted(() => {
  const first: Answer = { data: [], error: null };
  return { calls: [] as Array<[string, ...unknown[]]>, answer: first };
});
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'uuid' }));
vi.mock('./me', () => ({ requireMyId: () => Promise.resolve('me') }));
vi.mock('./supabase', () => {
  const chain = (table: string) => {
    calls.push(['from', table]);
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is']) {
      q[m] = (...args: unknown[]) => {
        calls.push([m, ...args]);
        return q;
      };
    }
    q.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => Promise.resolve(answer).then(ok, bad);
    return q;
  };
  return { supabase: { from: chain } };
});

const { nameTakenMessage } = await import('./metrics-api');
const { METRIC_NAME_TAKEN, METRIC_NAME_TAKEN_BY_COACH } = await import('./metrics-view');

const coachWaist: CustomMetricRecord = { id: 'c1', name: 'Waist', kind: 'length', unit_label: 'cm', min: 0, max: 300, decimals: 1, archived_at: null, client_id: null, created_by_role: 'coach' };

beforeEach(() => {
  calls.length = 0;
  answer.data = [];
  answer.error = null;
});

describe('nameTakenMessage', () => {
  it("reads the client's own live metrics again and finds one added elsewhere (another device, a lost answer retried)", async () => {
    answer.data = [{ id: 'm1', name: 'Grip', archived_at: null, created_by_role: 'client' }];
    expect(await nameTakenMessage('grip', [])).toBe(METRIC_NAME_TAKEN);
    expect(calls).toEqual([
      ['from', 'custom_metrics'],
      ['select', 'id, name, archived_at, created_by_role'],
      ['eq', 'client_id', 'me'],
      ['eq', 'created_by_role', 'client'],
      ['is', 'archived_at', null],
    ]);
  });
  it("blames the coach's metric when none of the client's own has that name", async () => {
    answer.data = [{ id: 'm1', name: 'Grip', archived_at: null, created_by_role: 'client' }];
    expect(await nameTakenMessage('Waist', [coachWaist])).toBe(METRIC_NAME_TAKEN_BY_COACH);
  });
  it('leaves out the metric being renamed', async () => {
    answer.data = [{ id: 'm1', name: 'Grip', archived_at: null, created_by_role: 'client' }];
    expect(await nameTakenMessage('Grip', [], 'm1')).toBe(METRIC_NAME_TAKEN_BY_COACH);
  });
  it('without signal, uses the list on screen', async () => {
    answer.data = null;
    answer.error = { message: 'offline' };
    expect(await nameTakenMessage('Grip', [{ ...coachWaist, id: 'm2', name: 'Grip', created_by_role: 'client', client_id: 'me' }])).toBe(METRIC_NAME_TAKEN);
    expect(await nameTakenMessage('Hip', [])).toBe(METRIC_NAME_TAKEN_BY_COACH);
  });
});
