import type { WorkoutDoc, WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { NO_ANY_TIME, anyTimeMeta, anyTimeRows, anyTimeStart, previewCopy, sessionsWithLocal, showsPlanChanges, visibleExtras } from './any-time-logic';
import { extrasForDays, type ExtraLog } from './extra-logs';

type Built = { build: (makeId: () => string, at: string) => WorkoutLogDoc };
const ITEM = '11111111-1111-4111-8111-111111111111';
const ITEM2 = '22222222-2222-4222-8222-222222222222';
const COPY = '33333333-3333-4333-8333-333333333333';
const NY = 'America/New_York';

const set = { id: 's', setType: 'normal', targetRepsMin: 8, targetRepsMax: 8, targetWeightKg: 20, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 60, note: null };
const wk = (id: string, name: string, exercises = 2): WorkoutDoc =>
  ({
    id,
    name,
    notes: null,
    sections: [],
    blocks: Array.from({ length: exercises }, (_, i) => ({
      id: `b${i}`,
      sectionId: null,
      kind: 'straight',
      exercises: [{ id: `e${i}`, exerciseId: `x${i}`, exerciseName: `Ex ${i}`, trackingType: 'weight_reps', note: null, substitutes: [], sets: [set, set] }],
    })),
  }) as unknown as WorkoutDoc;
const logDoc = (over: Partial<WorkoutLogDoc>): WorkoutLogDoc =>
  ({ id: 'l1', workoutId: null, anyTimeWorkoutId: ITEM, name: 'Pull', status: 'in_progress', startedAt: '2026-12-24T15:00:00Z', finishedAt: null, lastActivityAt: '2026-12-24T15:00:00Z', blocks: [], ...over }) as unknown as WorkoutLogDoc;
const sess = (over = {}) => ({ id: 'l1', anyTimeWorkoutId: ITEM, workoutId: null, status: 'completed' as const, startedAt: '2026-12-24T15:00:00Z', finishedAt: '2026-12-24T15:40:00Z', ...over });

describe('anyTimeStart', () => {
  it('links the session to the item and keeps no item id as its planned workout', () => {
    const doc = (anyTimeStart(ITEM, wk(ITEM, 'Pull'), null) as Built).build(() => 'new-id', '2026-12-24T15:00:00Z');
    expect(doc.workoutId).toBeNull();
    expect(doc.anyTimeWorkoutId).toBe(ITEM);
  });
  it('with today’s planned copy: the copy is the planned workout, so the day is ticked', () => {
    const doc = (anyTimeStart(ITEM, wk(COPY, 'Pull'), COPY) as Built).build(() => 'new-id', '2026-12-24T15:00:00Z');
    expect(doc.workoutId).toBe(COPY);
    expect(doc.anyTimeWorkoutId).toBe(ITEM);
  });
});

describe('sessionsWithLocal', () => {
  it('puts this phone’s own going session over the server’s and adds one the server has not seen', () => {
    const out = sessionsWithLocal([sess({ id: 'a' })], { log: logDoc({ id: 'b' }) });
    expect(out.map((s) => [s.id, s.status])).toEqual([['a', 'completed'], ['b', 'in_progress']]);
  });
  it('a session discarded here goes at once; one with no link is ignored', () => {
    expect(sessionsWithLocal([sess({ id: 'a', status: 'in_progress' })], { log: logDoc({ id: 'a', status: 'discarded' }) })).toEqual([]);
    expect(sessionsWithLocal([], { log: logDoc({ anyTimeWorkoutId: null }) })).toEqual([]);
  });
  it('an old saved copy with no link at all is readable', () => {
    const old = { ...logDoc({}) } as Record<string, unknown>;
    delete old.anyTimeWorkoutId;
    expect(sessionsWithLocal([], { log: old as unknown as WorkoutLogDoc })).toEqual([]);
  });
  it('a finished one still waiting on this phone counts as done', () => {
    const out = sessionsWithLocal([], { log: null, pending: [logDoc({ id: 'p', status: 'completed', finishedAt: '2026-12-24T16:00:00Z' })] });
    expect(out[0]?.status).toBe('completed');
  });
});

describe('previewCopy', () => {
  const base = { copyId: COPY, sessions: [], done: false, swapped: false, openedOn: '2026-12-24', today: '2026-12-24' };
  it('uses the planned copy while it is still to do, also while it is going', () => {
    expect(previewCopy(base)).toBe(COPY);
    expect(previewCopy({ ...base, sessions: [sess({ workoutId: COPY, status: 'in_progress', finishedAt: null })] })).toBe(COPY);
    expect(previewCopy({ ...base, sessions: [sess()] })).toBe(COPY);
  });
  it('drops it once it is done, swapped, or its day is over, so a second go never lands on it', () => {
    expect(previewCopy({ ...base, sessions: [sess({ workoutId: COPY })] })).toBeNull();
    expect(previewCopy({ ...base, done: true })).toBeNull();
    expect(previewCopy({ ...base, swapped: true })).toBeNull();
    expect(previewCopy({ ...base, today: '2026-12-25' })).toBeNull();
    expect(previewCopy({ ...base, copyId: null })).toBeNull();
  });
});

describe('anyTimeRows', () => {
  const items = [
    { doc: wk(ITEM, 'Old one', 4), createdAt: '2026-12-01T00:00:00Z' },
    { doc: wk(ITEM2, 'New one', 1), createdAt: '2026-12-20T00:00:00Z' },
  ];
  it('is empty when nothing was shared', () => {
    expect(anyTimeRows(NO_ANY_TIME, () => null, '2026-12-24', NY)).toEqual([]);
  });
  it('lists newest shared first, and a finished session does not move a row', () => {
    const rows = anyTimeRows({ items, sessions: [sess({ anyTimeWorkoutId: ITEM })] }, () => null, '2026-12-24', NY);
    expect(rows.map((r) => r.name)).toEqual(['New one', 'Old one']);
    expect(rows[1]).toMatchObject({ tone: 'done', logId: null });
    expect(rows[1].statusText).toContain('Done 1 time');
    expect(rows[0]).toMatchObject({ statusText: null, tone: null });
    expect(rows[1].meta).toContain('4 exercises');
  });
  it('shows In progress with the log to go back into, and carries today’s planned copy', () => {
    const rows = anyTimeRows({ items, sessions: [sess({ id: 'going', anyTimeWorkoutId: ITEM2, status: 'in_progress', finishedAt: null })] }, (id) => (id === ITEM2 ? { id: COPY } : null), '2026-12-24', NY);
    expect(rows[0]).toMatchObject({ statusText: 'In progress', tone: 'going', logId: 'going', copyId: COPY });
  });
});

describe('a list session the server matched to a planned day shows once', () => {
  const ex = (over: Partial<ExtraLog> = {}): ExtraLog => ({ id: 'l1', name: 'Pull', status: 'completed', startedAt: '2026-12-24T15:00:00Z', finishedAt: '2026-12-24T15:40:00Z', lastActivityAt: '2026-12-24T15:40:00Z', anyTimeWorkoutId: ITEM, ...over });
  it('is dropped from the extras once the planned day has its log', () => {
    const local = { log: logDoc({ id: 'l1', status: 'completed', finishedAt: '2026-12-24T15:40:00Z' }), pending: [] as WorkoutLogDoc[], finishedLog: null };
    expect(extrasForDays([ex()], local, '2026-12-24', '2026-12-24', NY, new Set(['l1']))).toEqual([]);
    expect(extrasForDays([ex()], local, '2026-12-24', '2026-12-24', NY, new Set())).toHaveLength(1);
  });
  it('an in-progress list session is shown by the Resume bar and its row, not as an extra card', () => {
    expect(visibleExtras([ex({ status: 'in_progress', finishedAt: null }), ex({ id: 'l2', anyTimeWorkoutId: undefined, status: 'in_progress' }), ex({ id: 'l3' })]).map((x) => x.id)).toEqual(['l2', 'l3']);
  });
});

describe('preview', () => {
  it('counts line has no date and no "undefined"', () => {
    expect(anyTimeMeta(wk(ITEM, 'Pull', 3))).not.toMatch(/undefined|·\s*$/);
    expect(anyTimeMeta(wk(ITEM, 'Pull', 3))).toContain('3');
  });
  it('the changes line is hidden for a list session a planned day took in', () => {
    expect(showsPlanChanges({ workoutId: COPY, anyTimeWorkoutId: ITEM })).toBe(false);
    expect(showsPlanChanges({ workoutId: null, anyTimeWorkoutId: ITEM })).toBe(true);
    expect(showsPlanChanges({ workoutId: COPY })).toBe(true);
  });
});
