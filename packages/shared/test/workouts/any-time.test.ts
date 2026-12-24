import { describe, expect, it } from 'vitest';
import {
  anyTimeEyebrow,
  anyTimeStatus,
  anyTimeStatusText,
  canShare,
  canTakeBack,
  nextPlannedDay,
  plannedCopyForStart,
  sortAnyTime,
  type AnyTimeItem,
  type AnyTimePlannedCopy,
  type AnyTimeSession,
} from '../../src/workouts/any-time';
import { WorkoutLogDoc } from '../../src/logs/schema';
import { LOG_TREE_SELECT, logRowToDoc, type LogTreeRow } from '../../src/logs/tree';
import { previousComparableLog } from '../../src/progress/recap';

const item = (id: string, createdAt: string, takenBackAt: string | null = null): AnyTimeItem => ({ id, name: `W ${id}`, createdAt, takenBackAt });
const session = (over: Partial<AnyTimeSession> & { id: string }): AnyTimeSession => ({
  anyTimeWorkoutId: 'a',
  workoutId: null,
  status: 'completed',
  startedAt: '2026-12-24T09:00:00Z',
  finishedAt: '2026-12-24T09:30:00Z',
  ...over,
});

describe('sortAnyTime', () => {
  it('lists the newest shared first and leaves taken-back items out', () => {
    const out = sortAnyTime([item('a', '2026-12-20T10:00:00Z'), item('b', '2026-12-22T10:00:00Z'), item('c', '2026-12-23T10:00:00Z', '2026-12-24T01:00:00Z')]);
    expect(out.map((i) => i.id)).toEqual(['b', 'a']);
  });
  it('is stable for items shared at the same instant', () => {
    const out = sortAnyTime([item('b', '2026-12-22T10:00:00Z'), item('a', '2026-12-22T10:00:00Z')]);
    expect(out.map((i) => i.id)).toEqual(['a', 'b']);
  });
  it('does not change its order when a session is done (it never reads the sessions)', () => {
    const items = [item('a', '2026-12-20T10:00:00Z'), item('b', '2026-12-22T10:00:00Z')];
    expect(sortAnyTime(items).map((i) => i.id)).toEqual(['b', 'a']);
  });
});

describe('anyTimeStatus', () => {
  it('is not started with no sessions', () => {
    expect(anyTimeStatus('a', [])).toEqual({ kind: 'not_started' });
  });
  it('counts finished sessions of this item only, and gives the last finish', () => {
    const s = anyTimeStatus('a', [
      session({ id: '1', finishedAt: '2026-12-22T09:30:00Z' }),
      session({ id: '2', finishedAt: '2026-12-24T09:30:00Z' }),
      session({ id: '3', anyTimeWorkoutId: 'other' }),
      session({ id: '4', status: 'discarded', finishedAt: null }),
      session({ id: '5', anyTimeWorkoutId: null }),
    ]);
    expect(s).toEqual({ kind: 'done', times: 2, lastAt: '2026-12-24T09:30:00Z' });
  });
  it('is in progress while a session of the item is going, with the earlier count', () => {
    const s = anyTimeStatus('a', [session({ id: '1' }), session({ id: '2', status: 'in_progress', finishedAt: null })]);
    expect(s).toEqual({ kind: 'in_progress', logId: '2', times: 1, lastAt: '2026-12-24T09:30:00Z' });
  });
  it('counts a session that the server matched to a planned day once', () => {
    expect(anyTimeStatus('a', [session({ id: '1', workoutId: 'copy' })])).toMatchObject({ kind: 'done', times: 1 });
  });
});

describe('anyTimeStatusText', () => {
  const today = '2026-12-24';
  it('says nothing for not started', () => {
    expect(anyTimeStatusText({ kind: 'not_started' }, today, 'UTC')).toBeNull();
  });
  it('reads In progress', () => {
    expect(anyTimeStatusText({ kind: 'in_progress', logId: 'x', times: 0, lastAt: null }, today, 'UTC')).toBe('In progress');
  });
  it('reads Done 2 times · Last: today / yesterday', () => {
    expect(anyTimeStatusText({ kind: 'done', times: 2, lastAt: '2026-12-24T09:30:00Z' }, today, 'UTC')).toBe('✓ Done 2 times · Last: today');
    expect(anyTimeStatusText({ kind: 'done', times: 2, lastAt: '2026-12-23T09:30:00Z' }, today, 'UTC')).toBe('✓ Done 2 times · Last: yesterday');
  });
  it('reads Done 1 time, and an older day by its date', () => {
    expect(anyTimeStatusText({ kind: 'done', times: 1, lastAt: '2026-12-21T09:30:00Z' }, today, 'UTC')).toBe('✓ Done 1 time · Last: Mon 21 Dec');
  });
});

describe('anyTimeEyebrow', () => {
  it('is ANY TIME, plus LAST DONE TODAY once done today, and never undefined', () => {
    expect(anyTimeEyebrow(null, '2026-12-24', 'UTC')).toBe('ANY TIME');
    expect(anyTimeEyebrow('2026-12-24T09:30:00Z', '2026-12-24', 'UTC')).toBe('ANY TIME · LAST DONE TODAY');
    expect(anyTimeEyebrow('2026-12-23T09:30:00Z', '2026-12-24', 'UTC')).toBe('ANY TIME');
  });
});

describe('plannedCopyForStart', () => {
  const copy = (id: string, scheduledOn: string, fromAnyTimeId: string | null = 'a'): AnyTimePlannedCopy => ({ id, scheduledOn, fromAnyTimeId });
  const day = '2026-12-25';
  it('finds today’s copy of the item', () => {
    expect(plannedCopyForStart('a', [copy('c1', day)], [], {}, day)?.id).toBe('c1');
  });
  it('ignores copies of other items, other days, and plain planned workouts', () => {
    expect(plannedCopyForStart('a', [copy('c1', '2026-12-26'), copy('c2', day, 'b'), copy('c3', day, null)], [], {}, day)).toBeNull();
  });
  it('ignores a copy that is done or going', () => {
    const logs = [{ workoutId: 'c1', status: 'completed' as const }];
    expect(plannedCopyForStart('a', [copy('c1', day)], logs, {}, day)).toBeNull();
    expect(plannedCopyForStart('a', [copy('c1', day)], [{ workoutId: 'c1', status: 'in_progress' }], {}, day)).toBeNull();
  });
  it('still offers a copy whose only log was discarded', () => {
    expect(plannedCopyForStart('a', [copy('c1', day)], [{ workoutId: 'c1', status: 'discarded' }], {}, day)?.id).toBe('c1');
  });
  it('ignores a copy that was swapped for another workout', () => {
    expect(plannedCopyForStart('a', [copy('c1', day)], [], { c1: { logId: 'x' } }, day)).toBeNull();
  });
  it('takes the first by id when there are several', () => {
    expect(plannedCopyForStart('a', [copy('c2', day), copy('c1', day)], [], {}, day)?.id).toBe('c1');
  });
});

describe('nextPlannedDay', () => {
  const copy = (id: string, scheduledOn: string, from: string | null = 'a'): AnyTimePlannedCopy => ({ id, scheduledOn, fromAnyTimeId: from });
  it('is the earliest copy from today on that is not done', () => {
    const planned = [copy('c1', '2026-12-23'), copy('c2', '2026-12-27'), copy('c3', '2026-12-25'), copy('c4', '2026-12-24', 'b')];
    expect(nextPlannedDay('a', planned, [], '2026-12-24')).toBe('2026-12-25');
  });
  it('skips done copies and is null when none', () => {
    const planned = [copy('c3', '2026-12-25')];
    expect(nextPlannedDay('a', planned, [{ workoutId: 'c3', status: 'completed' }], '2026-12-24')).toBeNull();
    expect(nextPlannedDay('a', [], [], '2026-12-24')).toBeNull();
  });
});

describe('canTakeBack / canShare', () => {
  it('refuses take back while a session of the item is going', () => {
    expect(canTakeBack('a', [session({ id: '1', status: 'in_progress', finishedAt: null })])).toBe(false);
    expect(canTakeBack('a', [session({ id: '1', status: 'in_progress', finishedAt: null, anyTimeWorkoutId: 'b' })])).toBe(true);
    expect(canTakeBack('a', [session({ id: '1' })])).toBe(true);
  });
  it('shares a library workout once per client until it is taken back', () => {
    const items = [{ sourceWorkoutId: 'lib', takenBackAt: null }];
    expect(canShare(items, 'lib')).toBe(false);
    expect(canShare(items, 'other')).toBe(true);
    expect(canShare([{ sourceWorkoutId: 'lib', takenBackAt: '2026-12-24T00:00:00Z' }], 'lib')).toBe(true);
  });
});

describe('the log document and its tree', () => {
  const base = {
    id: '11111111-1111-4111-8111-111111111111',
    workoutId: null,
    name: 'Hip and core',
    status: 'in_progress' as const,
    startedAt: '2026-12-24T09:00:00Z',
    finishedAt: null as string | null,
    lastActivityAt: '2026-12-24T09:30:00Z',
    autoFinished: false,
    revision: 1,
    notes: null,
    sections: [],
    blocks: [],
  };
  it('reads a saved copy with no link (old copies) and one with', () => {
    expect(WorkoutLogDoc.safeParse(base).success).toBe(true);
    const linked = WorkoutLogDoc.safeParse({ ...base, anyTimeWorkoutId: '22222222-2222-4222-8222-222222222222' });
    expect(linked.success && linked.data.anyTimeWorkoutId).toBe('22222222-2222-4222-8222-222222222222');
    expect(WorkoutLogDoc.safeParse({ ...base, anyTimeWorkoutId: null }).success).toBe(true);
  });
  it('selects the link and maps it, leaving the key out when there is none', () => {
    expect(LOG_TREE_SELECT).toContain('any_time_workout_id');
    const row: LogTreeRow = {
      id: base.id, workout_id: null, any_time_workout_id: '22222222-2222-4222-8222-222222222222', name: 'x', status: 'completed',
      started_at: base.startedAt, finished_at: base.finishedAt, last_activity_at: base.lastActivityAt, auto_finished: false, revision: 1, notes: null, log_blocks: [],
    };
    expect(logRowToDoc(row).anyTimeWorkoutId).toBe('22222222-2222-4222-8222-222222222222');
    const old: LogTreeRow = { ...row };
    delete old.any_time_workout_id;
    expect('anyTimeWorkoutId' in logRowToDoc(old)).toBe(false);
    expect('anyTimeWorkoutId' in logRowToDoc({ ...row, any_time_workout_id: null })).toBe(false);
  });
  it('recap’s last time falls back to the link, even after the item was renamed', () => {
    const item = '22222222-2222-4222-8222-222222222222';
    const done = { status: 'completed' as const };
    const earlier = { ...base, ...done, id: '33333333-3333-4333-8333-333333333333', name: 'Old name', anyTimeWorkoutId: item, finishedAt: '2026-12-23T09:30:00Z' };
    const now = { ...base, ...done, finishedAt: '2026-12-24T09:30:00Z', name: 'New name', anyTimeWorkoutId: item };
    const other = { ...base, ...done, id: '44444444-4444-4444-8444-444444444444', name: 'Else', finishedAt: '2026-12-23T10:30:00Z' };
    expect(previousComparableLog(now, [other, earlier])?.id).toBe(earlier.id);
    // no link on either side: the same name still works as before
    expect(previousComparableLog({ ...base, ...done, finishedAt: '2026-12-24T09:30:00Z', name: 'Else' }, [other])?.id).toBe(other.id);
  });
});
