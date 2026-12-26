import { describe, expect, it, vi } from 'vitest';
import type { WorkoutDoc } from '@caltracker/shared';
import { addedWorkoutsOrNone, toAddedEntries } from './added-data';

const report = vi.hoisted(() => vi.fn());
vi.mock('@/lib/analytics/client', () => ({ reportClientError: report }));

const set = { id: 's', setType: 'normal' as const, targetRepsMin: null, targetRepsMax: null, targetWeightKg: null, targetDurationS: 45, targetDistanceM: null, toFailure: false, restSeconds: 60, note: null };
const names = ['Plank', 'Dead Bug', 'Side Plank', 'Pallof Press', 'Bird Dog', 'Hollow Hold'];
const core: Pick<WorkoutDoc, 'blocks'> = {
  blocks: names.map((exerciseName) => ({
    id: `b-${exerciseName}`,
    sectionId: null,
    kind: 'straight',
    exercises: [{ id: `e-${exerciseName}`, exerciseId: exerciseName, exerciseName, trackingType: 'time', note: null, sets: [set, set, set], substitutes: [] }],
  })),
};
const row = (id: string, source_kind: string, source_id: string | null) => ({ id, day: '2026-12-27', source_kind, source_id, name: 'Core' });

describe('toAddedEntries', () => {
  it('gives one that can be opened its exercises and its preview', () => {
    const [e] = toAddedEntries([row('a1', 'coach', 'w1')], new Map([['w1', core]]), 'kg');
    expect(e).toMatchObject({ id: 'a1', name: 'Core', date: '2026-12-27', state: 'ready' });
    expect(e!.lines[0]).toEqual({ key: 'e-Plank', name: 'Plank', sets: '3 × 45 sec' });
    expect(e!.preview!.lines).toHaveLength(6);
  });
  it('gives "Build my own" and one whose original was deleted nothing to open', () => {
    const [blank, gone] = toAddedEntries([row('a1', 'blank', null), row('a2', 'past', 'l1')], new Map(), 'kg');
    expect(blank).toMatchObject({ state: 'blank', lines: [], preview: null });
    expect(gone).toMatchObject({ state: 'deleted', name: 'Core', lines: [], preview: null });
  });
});

describe('addedWorkoutsOrNone', () => {
  it('a failed read is reported and shows no added cards, instead of failing the Training tab', async () => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is', 'order']) q[m] = () => q;
    q.then = (done: (r: unknown) => void) => done({ data: null, error: { message: 'down' } });
    expect(await addedWorkoutsOrNone({ from: () => q } as never, 'w', 'c', 'kg')).toEqual([]);
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), 'page:rejection');
  });
});
