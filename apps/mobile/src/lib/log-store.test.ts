import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkoutLogDoc } from '@caltracker/shared';
import { reportError } from './error-reporting';
import { memoryStorage, sampleLog } from './log-fixtures';
import { applyEdit, applyLiveEdit, createLogStore, logStoreKey, parkAction } from './log-store';

vi.mock('./error-reporting', () => ({ reportError: vi.fn() }));

describe('a waiting workout that can never be sent (PR 5 point 3)', () => {
  it('is kept once under .pending.corrupt even when the write that removes it from the list fails the first time', async () => {
    const storage = memoryStorage();
    const bad = { log: { id: 'x', blocks: [{ amrap: {}, exercises: [{ sets: [{ target: { repsMin: 101, repsMax: 101 } }] }] }] }, lastSyncedRevision: 0 };
    storage.map.set('caltracker.activeLog.user-1.pending', JSON.stringify([bad]));
    const realRemove = storage.removeItem.bind(storage);
    let failNext = true;
    storage.removeItem = (k) => {
      if (k === 'caltracker.activeLog.user-1.pending' && failNext) {
        failNext = false;
        return Promise.reject(new Error('disk full'));
      }
      return realRemove(k);
    };
    const store = createLogStore(storage, 'user-1');
    await store.loadPending().catch(() => undefined);
    await store.loadPending();
    expect(JSON.parse(storage.map.get('caltracker.activeLog.user-1.pending.corrupt')!)).toHaveLength(1);
  });
});

describe('createLogStore', () => {
  beforeEach(() => vi.mocked(reportError).mockClear());

  it('reports once, with no values, when a stored log with a zero-set exercise is moved aside', async () => {
    const storage = memoryStorage();
    const log = sampleLog({ revision: 2 });
    const bad = structuredClone(log);
    bad.blocks[0].exercises[0].sets = [];
    const raw = JSON.stringify({ log: bad, lastSyncedRevision: 0 });
    storage.map.set('caltracker.activeLog.user-1', raw);
    expect(await createLogStore(storage, 'user-1').load()).toBeNull();
    expect(JSON.parse(storage.map.get('caltracker.activeLog.user-1.corrupt')!)).toEqual([raw]);
    expect(reportError).toHaveBeenCalledTimes(1);
    const call = vi.mocked(reportError).mock.calls[0];
    expect(call?.[0]).toBe('sync');
    expect(JSON.stringify(call?.[2])).not.toContain(bad.name);
    expect(call?.[2]).toEqual({ step: 'store_corrupt' });
  });

  it('returns an equal log after storing it, under the per-user key', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    const stored = { log: sampleLog({ revision: 3 }), lastSyncedRevision: 2 };
    await store.save(stored);
    expect(storage.map.has('caltracker.activeLog.user-1')).toBe(true);
    expect(logStoreKey('user-1')).toBe('caltracker.activeLog.user-1');
    // A fresh store over the same storage, as after an app restart.
    expect(await createLogStore(storage, 'user-1').load()).toEqual(stored);
    expect(await createLogStore(storage, 'user-2').load()).toBeNull();
  });

  it('reads a stored log naming a tracking type this build does not know as reps, keeping the numbers', async () => {
    const storage = memoryStorage();
    const log = sampleLog({ revision: 3 });
    const raw = JSON.parse(JSON.stringify({ log, lastSyncedRevision: 2 })) as { log: { blocks: { exercises: { trackingType: string }[] }[] } };
    raw.log.blocks[0].exercises[0].trackingType = 'sled_meters_per_minute';
    storage.map.set('caltracker.activeLog.user-1', JSON.stringify(raw));
    const loaded = await createLogStore(storage, 'user-1').load();
    expect(loaded?.log.blocks[0]!.exercises[0]!.trackingType).toBe('reps');
    expect(loaded?.log.blocks[0]!.exercises[0]!.sets).toEqual(log.blocks[0].exercises[0].sets);
  });

  it('keeps a log whose exercise measures weight, reps and time each side with a tempo', async () => {
    const storage = memoryStorage();
    const base = sampleLog({ revision: 3 });
    const ex = base.blocks[0].exercises[0];
    const log = {
      ...base,
      blocks: [
        {
          ...base.blocks[0],
          exercises: [{ ...ex, trackingType: 'weight_reps_time' as const, eachSide: true, tempo: '3-1-X-0', sets: [{ ...ex.sets[0], actualDurationS: 40 }] }],
        },
      ],
    };
    await createLogStore(storage, 'user-1').save({ log, lastSyncedRevision: 2 });
    const loaded = await createLogStore(storage, 'user-1').load();
    expect(loaded?.log.blocks[0]!.exercises[0]).toMatchObject({ trackingType: 'weight_reps_time', eachSide: true, tempo: '3-1-X-0' });
    expect(loaded?.log.blocks[0]!.exercises[0]!.sets[0]).toMatchObject({ actualReps: 8, actualWeightKg: 60, actualDurationS: 40 });
  });

  it('returns null when nothing is stored', async () => {
    expect(await createLogStore(memoryStorage(), 'user-1').load()).toBeNull();
  });

  it('returns null for a corrupt value and keeps it aside, never deleting it', async () => {
    const storage = memoryStorage();
    storage.map.set('caltracker.activeLog.user-1', '{not json');
    expect(await createLogStore(storage, 'user-1').load()).toBeNull();
    expect(storage.map.has('caltracker.activeLog.user-1')).toBe(false);
    expect(JSON.parse(storage.map.get('caltracker.activeLog.user-1.corrupt')!)).toEqual(['{not json']);
  });

  it('keeps every unreadable workout under .corrupt, oldest first: a second one never erases the first (fix round 1)', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    storage.map.set('caltracker.activeLog.user-1', '{first');
    expect(await store.load()).toBeNull();
    storage.map.set('caltracker.activeLog.user-1', '{second');
    expect(await store.load()).toBeNull();
    expect(JSON.parse(storage.map.get('caltracker.activeLog.user-1.corrupt')!)).toEqual(['{first', '{second']);
  });

  it('keeps a value set aside by an older build (one raw value, not a list) as the first entry (fix round 1)', async () => {
    const storage = memoryStorage();
    const old = JSON.stringify({ log: { id: 'old' }, lastSyncedRevision: 0 });
    storage.map.set('caltracker.activeLog.user-1.corrupt', old);
    storage.map.set('caltracker.activeLog.user-1', '{new');
    expect(await createLogStore(storage, 'user-1').load()).toBeNull();
    expect(JSON.parse(storage.map.get('caltracker.activeLog.user-1.corrupt')!)).toEqual([old, '{new']);
  });

  it('treats a value that is JSON but not a stored log as corrupt, and keeps it', async () => {
    const storage = memoryStorage();
    const raw = JSON.stringify({ log: { id: 'x' }, lastSyncedRevision: 0 });
    storage.map.set('caltracker.activeLog.user-1', raw);
    expect(await createLogStore(storage, 'user-1').load()).toBeNull();
    expect(storage.map.has('caltracker.activeLog.user-1')).toBe(false);
    expect(JSON.parse(storage.map.get('caltracker.activeLog.user-1.corrupt')!)).toEqual([raw]);
  });

  it('clears the stored log', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    await store.save({ log: sampleLog(), lastSyncedRevision: 0 });
    await store.clear();
    expect(await store.load()).toBeNull();
  });

  it('updates in place, one change at a time, so concurrent updates never overwrite each other', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    await store.save({ log: sampleLog({ revision: 1 }), lastSyncedRevision: 0 });
    await Promise.all([
      store.update((s) => (s ? { ...s, log: { ...s.log, revision: s.log.revision + 1 } } : s)),
      store.update((s) => (s ? { ...s, lastSyncedRevision: 1 } : s)),
    ]);
    expect(await store.load()).toMatchObject({ log: { revision: 2 }, lastSyncedRevision: 1 });
    await store.update(() => null);
    expect(await store.load()).toBeNull();
  });
});

describe('applyEdit', () => {
  it('builds the edit from the stored doc and keeps lastSyncedRevision', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    // The sync adopted the server's doc at revision 7 while the screen still showed revision 5.
    await store.save({ log: sampleLog({ revision: 7, name: 'Server copy' }), lastSyncedRevision: 7 });
    const next = await applyEdit(store, (log) => ({ ...log, notes: 'Ticked', revision: log.revision + 1 }));
    expect(next).toMatchObject({ log: { revision: 8, name: 'Server copy', notes: 'Ticked' }, lastSyncedRevision: 7 });
    expect(await store.load()).toEqual(next);
  });

  it('raises the revision above the stored one even if the op did not', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    await store.save({ log: sampleLog({ revision: 7 }), lastSyncedRevision: 7 });
    expect(await applyEdit(store, (log) => ({ ...log, notes: 'x', revision: 5 }))).toMatchObject({ log: { revision: 8 } });
  });

  it('leaves the store alone when the op changes nothing or nothing is stored', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    expect(await applyEdit(store, (log) => ({ ...log, revision: log.revision + 1 }))).toBeNull();
    await store.save({ log: sampleLog({ revision: 3 }), lastSyncedRevision: 3 });
    expect(await applyEdit(store, (log) => log)).toMatchObject({ log: { revision: 3 } });
  });
});

/** The log with every set's numbers cleared and nothing ticked. */
function untyped(log: WorkoutLogDoc): WorkoutLogDoc {
  const clear = { actualReps: null, actualWeightKg: null, actualDurationS: null, actualDistanceM: null, completedAt: null };
  return {
    ...log,
    blocks: log.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, ...clear })) })),
    })),
  };
}

describe('parkAction', () => {
  it('keeps nothing, a log in progress, or a finished log already uploaded', () => {
    expect(parkAction(null)).toBe('keep');
    expect(parkAction({ log: sampleLog({ revision: 4 }), lastSyncedRevision: 1 })).toBe('keep');
    expect(parkAction({ log: sampleLog({ status: 'completed', revision: 4 }), lastSyncedRevision: 4 })).toBe('keep');
  });

  it('parks a finished or discarded log waiting to upload, and drops a discard the server never saw', () => {
    expect(parkAction({ log: sampleLog({ status: 'completed', revision: 4 }), lastSyncedRevision: 0 })).toBe('park');
    expect(parkAction({ log: sampleLog({ status: 'discarded', revision: 4 }), lastSyncedRevision: 2 })).toBe('park');
    expect(parkAction({ log: untyped(sampleLog({ status: 'discarded', revision: 2 })), lastSyncedRevision: 0 })).toBe('drop');
  });

  it('audit R1: never drops a discard with numbers typed, even one the server never saw', () => {
    expect(parkAction({ log: sampleLog({ status: 'discarded', revision: 2 }), lastSyncedRevision: 0 })).toBe('park');
    const noted = { ...untyped(sampleLog({ status: 'discarded', revision: 2 })), notes: 'felt heavy' };
    expect(parkAction({ log: noted, lastSyncedRevision: 0 })).toBe('park');
  });
});

// Audit R1 review: Today's Reopen offer must outlive the app, and other notes.
describe('the set-aside offer', () => {
  const offer = { logId: 'log-1', workoutId: null, name: 'Upper A', setAsideAt: '2026-11-05T12:00:00.000Z' };

  it('survives a restart (a new store on the same storage) until forgotten', async () => {
    const storage = memoryStorage();
    await createLogStore(storage, 'user-1').saveSetAside(offer);
    const again = createLogStore(storage, 'user-1');
    expect(await again.loadSetAside()).toEqual(offer);
    expect(await createLogStore(storage, 'user-2').loadSetAside()).toBeNull(); // per user
    await again.saveSetAside(null);
    expect(await createLogStore(storage, 'user-1').loadSetAside()).toBeNull();
  });

  it('is untouched by the active log, the pending list and another note (a refused copy kept)', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    await store.saveSetAside(offer);
    await store.save({ log: sampleLog({ status: 'completed', revision: 4 }), lastSyncedRevision: 1 });
    await store.park();
    await store.keepRejected(sampleLog());
    await store.clear();
    expect(await store.loadSetAside()).toEqual(offer);
  });

  it('reads an unreadable value as no offer', async () => {
    const storage = memoryStorage();
    await storage.setItem(`${logStoreKey('user-1')}.setAside`, '{"logId":1}');
    expect(await createLogStore(storage, 'user-1').loadSetAside()).toBeNull();
    await storage.setItem(`${logStoreKey('user-1')}.setAside`, 'not json');
    expect(await createLogStore(storage, 'user-1').loadSetAside()).toBeNull();
  });
});

describe('park and the pending list', () => {
  const finished = (n: number, revision = 3) =>
    sampleLog({ id: `00000000-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`, status: 'completed', revision });

  it('moves a finished log waiting to upload to the pending list and frees the active slot, keeping its sets', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    const log = finished(1);
    await store.save({ log, lastSyncedRevision: 1 });
    expect(await store.park()).toBeNull();
    expect(await store.load()).toBeNull();
    expect(await store.loadPending()).toEqual([{ log, lastSyncedRevision: 1 }]);
    // Survives a restart.
    expect(await createLogStore(storage, 'user-1').loadPending()).toEqual([{ log, lastSyncedRevision: 1 }]);
  });

  it('keeps several, oldest first, replaces a log already pending, and removes one by id', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    await store.save({ log: finished(1), lastSyncedRevision: 0 });
    await store.park();
    await store.save({ log: finished(2), lastSyncedRevision: 0 });
    await store.park();
    // The same log again (the app died between the two writes of an earlier park).
    await store.save({ log: finished(1, 4), lastSyncedRevision: 0 });
    await store.park();
    expect((await store.loadPending()).map((p) => [p.log.id, p.log.revision])).toEqual([
      [finished(2).id, 3],
      [finished(1).id, 4],
    ]);
    await store.removePending(finished(2).id);
    expect((await store.loadPending()).map((p) => p.log.id)).toEqual([finished(1).id]);
    await store.removePending(finished(1).id);
    expect(await store.loadPending()).toEqual([]);
  });

  it('keeps a waiting workout this version cannot read, through every later write', async () => {
    const storage = memoryStorage();
    const key = 'caltracker.activeLog.user-1.pending';
    const newer = { log: { id: 'written-by-a-newer-version', shape: 2 }, lastSyncedRevision: 0 };
    storage.map.set(key, JSON.stringify([newer, { log: finished(1), lastSyncedRevision: 0 }]));
    const store = createLogStore(storage, 'user-1');
    expect((await store.loadPending()).map((p) => p.log.id)).toEqual([finished(1).id]);
    await store.save({ log: finished(2), lastSyncedRevision: 0 });
    await store.park();
    expect(JSON.parse(storage.map.get(key) ?? '[]')).toContainEqual(newer);
    expect((await store.loadPending()).map((p) => p.log.id)).toEqual([finished(1).id, finished(2).id]);
    await store.removePending(finished(1).id);
    await store.removePending(finished(2).id);
    expect(JSON.parse(storage.map.get(key) ?? '[]')).toEqual([newer]);
    expect(await store.loadPending()).toEqual([]);
    // Said once, with no values.
    const calls = vi.mocked(reportError).mock.calls.filter((c) => (c[2] as { step?: string } | undefined)?.step === 'pending_unreadable');
    expect(calls).toHaveLength(1);
    expect(String(calls[0]?.[1])).not.toContain('written-by');
  });

  it('a waiting list that cannot be read at all is kept aside, not overwritten by the next workout', async () => {
    const storage = memoryStorage();
    const key = 'caltracker.activeLog.user-1.pending';
    storage.map.set(key, '{"not":"a list"');
    const store = createLogStore(storage, 'user-1');
    expect(await store.loadPending()).toEqual([]);
    await store.save({ log: finished(1), lastSyncedRevision: 0 });
    await store.park();
    expect((await store.loadPending()).map((p) => p.log.id)).toEqual([finished(1).id]);
    expect(JSON.parse(storage.map.get(`${key}.corrupt`) ?? '[]')).toEqual(['{"not":"a list"']);
    // A second unreadable value later is added, the first is not replaced.
    storage.map.set(key, '"just words"');
    expect(await store.loadPending()).toEqual([]);
    expect(JSON.parse(storage.map.get(`${key}.corrupt`) ?? '[]')).toEqual(['{"not":"a list"', '"just words"']);
  });

  it('drops a discarded log the server never saw, and leaves a log in progress where it is', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    await store.save({ log: untyped(sampleLog({ status: 'discarded', revision: 2 })), lastSyncedRevision: 0 });
    expect(await store.park()).toBeNull();
    expect(await store.loadPending()).toEqual([]);
    const live = { log: sampleLog({ revision: 2 }), lastSyncedRevision: 0 };
    await store.save(live);
    expect(await store.park()).toEqual(live);
    expect(await store.load()).toEqual(live);
  });

  it('keeps the refused copies as a list under their own key, newest last, at most 5', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    for (let i = 1; i <= 7; i++) await store.keepRejected(sampleLog({ name: `Log ${i}` }));
    const kept = JSON.parse(storage.map.get('caltracker.activeLog.user-1.rejected') ?? '[]') as { log: { name: string } }[];
    expect(kept.map((k) => k.log.name)).toEqual(['Log 3', 'Log 4', 'Log 5', 'Log 6', 'Log 7']);
  });

  it('reads the single copy an older app version wrote, and keeps it', async () => {
    const storage = memoryStorage();
    storage.map.set('caltracker.activeLog.user-1.rejected', JSON.stringify({ log: sampleLog({ name: 'Old' }), keptAt: '2026-12-01T00:00:00.000Z' }));
    const store = createLogStore(storage, 'user-1');
    await store.keepRejected(sampleLog({ name: 'New' }));
    const kept = JSON.parse(storage.map.get('caltracker.activeLog.user-1.rejected') ?? '[]') as { log: { name: string } }[];
    expect(kept.map((k) => k.log.name)).toEqual(['Old', 'New']);
  });

  it('an unreadable stored value is replaced, never a crash', async () => {
    const storage = memoryStorage();
    storage.map.set('caltracker.activeLog.user-1.rejected', '{not json');
    const store = createLogStore(storage, 'user-1');
    await store.keepRejected(sampleLog({ name: 'New' }));
    expect(JSON.parse(storage.map.get('caltracker.activeLog.user-1.rejected') ?? '[]')).toHaveLength(1);
  });
});

describe('applyLiveEdit', () => {
  it('edits a log in progress', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    await store.save({ log: sampleLog({ revision: 3 }), lastSyncedRevision: 3 });
    expect(await applyLiveEdit(store, (log) => ({ ...log, notes: 'x', revision: log.revision + 1 }))).toMatchObject({
      log: { notes: 'x', revision: 4 },
    });
  });

  it('refuses an edit once the stored log is finished, e.g. an untick just after an automatic finish', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    const done = { log: sampleLog({ status: 'completed', autoFinished: true, revision: 5 }), lastSyncedRevision: 4 };
    await store.save(done);
    expect(await applyLiveEdit(store, (log) => ({ ...log, notes: 'x', revision: log.revision + 1 }))).toEqual(done);
    expect(await store.load()).toEqual(done);
  });
});
