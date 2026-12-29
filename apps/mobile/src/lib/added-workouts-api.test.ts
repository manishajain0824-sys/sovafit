import { beforeEach, describe, expect, it, vi } from 'vitest';

const ID = '11111111-1111-4111-8111-111111111111';
const SOURCE = '22222222-2222-4222-8222-222222222222';
interface Fake {
  store: Map<string, string>;
  rpc: Array<[string, unknown]>;
  answer: { data: unknown; error: null | { code: string; message: string; hint?: string } };
  filters: unknown[];
  detail: unknown;
  me: string;
  whileReading: () => void;
}
const h = vi.hoisted((): Fake => ({
  store: new Map(),
  rpc: [],
  answer: { data: null, error: null },
  filters: [],
  detail: null,
  me: 'u1',
  whileReading: () => undefined,
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (k: string) => Promise.resolve(h.store.get(k) ?? null),
    setItem: (k: string, v: string) => Promise.resolve(void h.store.set(k, v)),
  },
}));
vi.mock('./me', () => ({ myUserId: () => Promise.resolve(h.me), requireMyId: () => Promise.resolve(h.me), isSignedInAs: (id: string) => id === h.me }));
vi.mock('./log-api', () => ({ fetchLog: () => Promise.resolve(null) }));
vi.mock('./workouts-api', () => ({ fetchMyCoachName: () => Promise.resolve(null), fetchWorkoutDetail: () => (h.whileReading(), Promise.resolve(h.detail)) }));
vi.mock('./supabase', () => {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'gte', 'order']) q[m] = (...a: unknown[]) => (h.filters.push([m, ...a]), q);
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve(h.answer).then(ok);
  return { supabase: { from: () => q, rpc: (name: string, args: unknown) => (h.rpc.push([name, args]), Promise.resolve(h.answer)) } };
});

import { addWorkoutToRestDay, fetchAddedSource, fetchAddedWorkouts, readAddedSources, readSavedAddedWorkouts, readStartedAdded, rememberAddedStart, removeAddedWorkout, saveAddedWorkouts } from './added-workouts-api';
import { addRefusalText, removeRefusalText } from './added-workouts-logic';

const row = { id: ID, day: '2026-12-27', source_kind: 'coach', source_id: SOURCE, name: 'Core', log_id: null };
const core = { id: ID, day: '2026-12-27', kind: 'coach' as const, sourceId: SOURCE, name: 'Core', logId: null };

const SET = { id: ID, setType: 'normal', targetRepsMin: 8, targetRepsMax: 8, targetWeightKg: null, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 60, note: null };
const BLOCK = { id: ID, sectionId: null, kind: 'straight', exercises: [{ id: ID, exerciseId: ID, exerciseName: 'Plank', trackingType: 'weight_reps', note: null, substitutes: [], sets: [SET] }] };

beforeEach(() => {
  h.store.clear();
  h.rpc.length = 0;
  h.filters.length = 0;
  h.answer = { data: null, error: null };
  h.detail = null;
  h.me = 'u1';
  h.whileReading = () => undefined;
});

describe('added workouts on the server', () => {
  it('reads the client’s own from today on, and the saved copy reads back the same', async () => {
    h.answer.data = [row, { ...row, source_kind: 'later-kind' }];
    const rows = await fetchAddedWorkouts('2026-12-24');
    expect(rows).toEqual([core]);
    expect(h.filters).toContainEqual(['eq', 'client_id', 'u1']);
    expect(h.filters).toContainEqual(['gte', 'day', '2026-12-24']);
    expect(await readSavedAddedWorkouts()).toBeNull();
    await saveAddedWorkouts('u1', rows);
    expect(await readSavedAddedWorkouts()).toEqual([core]);
  });
  it('adds with the phone’s id, and a blank one points at nothing', async () => {
    h.answer.data = { ...row, source_kind: 'blank', source_id: null, name: 'My workout' };
    await addWorkoutToRestDay(ID, { day: '2026-12-27', kind: 'blank', sourceId: null, name: 'My workout' });
    expect(h.rpc).toEqual([['add_workout_to_rest_day', { p_id: ID, p_day: '2026-12-27', p_source_kind: 'blank', p_source_id: null, p_name: 'My workout' }]]);
  });
  it('keeps why it was refused', async () => {
    h.answer.error = { code: '42501', message: 'raw', hint: 'swap_off' };
    const e = await addWorkoutToRestDay(ID, { day: '2026-12-27', kind: 'coach', sourceId: SOURCE, name: 'Core' }).catch((x: unknown) => x);
    expect(addRefusalText(e)).toMatch(/coach has turned this off/);
    h.answer.error = { code: '22023', message: 'raw', hint: 'started' };
    expect(removeRefusalText(await removeAddedWorkout(ID).catch((x: unknown) => x))).toMatch(/already started/);
  });
});

describe('copies on the phone', () => {
  it('keeps what a card points at while its row is there, and drops a deleted one', async () => {
    await saveAddedWorkouts('u1', [core]);
    h.detail = { doc: { id: SOURCE, name: 'Core', notes: null, sections: [], blocks: [BLOCK] } };
    const ref = { workoutId: ID, sourceKind: 'coach' as const, sourceId: SOURCE, name: 'Core' };
    expect((await fetchAddedSource(ref))?.kind).toBe('coach');
    await vi.waitFor(async () => expect(Object.keys(await readAddedSources())).toEqual([`coach:${SOURCE}`]));
    h.detail = null;
    expect(await fetchAddedSource(ref)).toBeNull();
    await vi.waitFor(async () => expect(await readAddedSources()).toEqual({}));
  });
  it('rows read before an account switch are saved for nobody', async () => {
    h.me = 'u2';
    await saveAddedWorkouts('u1', [core]);
    expect(h.store.size).toBe(0);
  });
  it('a workout read while the account switched is saved for nobody', async () => {
    h.detail = { doc: { id: SOURCE, name: 'Core', notes: null, sections: [], blocks: [BLOCK] } };
    h.me = 'u2';
    await saveAddedWorkouts('u2', [core]); // so a wrongly saved one would be kept under the second account
    h.me = 'u1';
    h.whileReading = () => (h.me = 'u2');
    const ref = { workoutId: ID, sourceKind: 'coach' as const, sourceId: SOURCE, name: 'Core' };
    expect((await fetchAddedSource(ref))?.kind).toBe('coach');
    await new Promise((r) => setTimeout(r, 20)); // the save is queued behind the read
    expect([...h.store.keys()]).toHaveLength(1);
    expect(await readAddedSources()).toEqual({});
  });
  it('remembers which log was started from it', async () => {
    await rememberAddedStart(ID, 'log-1');
    expect(await readStartedAdded()).toEqual({ [ID]: 'log-1' });
  });
});
