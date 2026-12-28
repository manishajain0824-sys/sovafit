// AMRAP plan, PR 4: the phone saves the AMRAP and its clock, and keeps them through a restart, offline, a refused save
// and a take over. The rules themselves are @caltracker/shared's; these tests prove the phone carries them through.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REMINDER_DELAY_MS,
  amrapClock,
  endAmrap,
  finishLog,
  logRowToDoc,
  pauseAmrap,
  resumeAmrap,
  saveAmrap,
  setRoundReps,
  startAmrap,
  tapRound,
  type LogTreeRow,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import {
  UnstartableWorkoutError,
  amrapAlarmChange,
  amrapTick,
  createAmrapAlarm,
  reminderAfterUndo,
  reminderDelaySeconds,
  staleCheck,
  startOrResume,
} from './active-log-logic';
import { reportError } from './error-reporting';
import { unsentCount } from './device-cache-keys';
import { amrapPlan, amrapSampleLog, memoryStorage, sampleLog } from './log-fixtures';
import { applyLiveEdit, createLogStore, type LogStore } from './log-store';
import { createLogSync, type SaveLogResult } from './log-sync';
import { parseCachedPlan } from './plan-cache';

vi.mock('./error-reporting', () => ({ reportError: vi.fn() }));

const S = 1000;
const MIN = 60 * S;
const T0 = Date.parse('2026-11-05T09:00:00.000Z');
const KEY = 'caltracker.activeLog.user-1';

const block = (l: WorkoutLogDoc) => l.blocks.find((b) => b.amrap)!;

/** Cindy started at T0 with rounds at 1, 2 and 3 min and own reps from round 4 on. */
function midway() {
  const { log, blockId } = amrapSampleLog();
  let l = startAmrap(log, blockId, T0);
  for (const t of [1, 2, 3]) l = tapRound(l, blockId, T0 + t * MIN);
  l = setRoundReps(l, blockId, [3, 10, 15], T0 + 3 * MIN + 10 * S);
  return { log: l, blockId };
}

async function storeWith(log: WorkoutLogDoc, lastSyncedRevision = 0, storage = memoryStorage()): Promise<LogStore> {
  const store = createLogStore(storage, 'user-1');
  await store.save({ log, lastSyncedRevision });
  return store;
}

describe('stored on the phone (log-store)', () => {
  beforeEach(() => vi.mocked(reportError).mockClear());

  it('round trip: the AMRAP, its clock, laps and own reps come back exactly', async () => {
    const storage = memoryStorage();
    const { log } = midway();
    await storeWith(log, 2, storage);
    expect(await createLogStore(storage, 'user-1').load()).toEqual({ log, lastSyncedRevision: 2 });
  });

  it('restart mid-way: the clock reads on from where it was, and every change was written at once', async () => {
    const storage = memoryStorage();
    const { log, blockId } = midway();
    const store = await storeWith(log, 0, storage);
    await applyLiveEdit(store, (l) => tapRound(l, blockId, T0 + 4 * MIN));
    // The app is killed and opened again a minute later.
    const back = (await createLogStore(storage, 'user-1').load())!.log;
    expect(block(back).amrap!.rounds).toBe(4);
    const c = amrapClock(block(back), back.status, T0 + 5 * MIN);
    expect(c.phase).toBe('running');
    expect(c.passedMs).toBe(5 * MIN);
    expect(block(back).exercises.map((e) => e.sets[0].actualReps)).toEqual([18, 40, 60]);
  });

  it('restart with the Edit sheet open: the clock was paused by Edit and stays paused, the reps typed so far kept', async () => {
    const storage = memoryStorage();
    const { log, blockId } = midway();
    const store = await storeWith(log, 0, storage);
    await applyLiveEdit(store, (l) => pauseAmrap(l, blockId, T0 + 4 * MIN));
    await applyLiveEdit(store, (l) => setRoundReps(l, blockId, [4, 10, 15], T0 + 4 * MIN + 5 * S));
    const back = (await createLogStore(storage, 'user-1').load())!.log;
    const c = amrapClock(block(back), back.status, T0 + 30 * MIN);
    expect(c.phase).toBe('paused');
    expect(c.passedMs).toBe(4 * MIN);
    expect(block(back).amrap!.state!.roundReps).toEqual([4, 10, 15]);
  });

  it('restart after the end: ended at the real end, the score kept; locked past full time = ended', async () => {
    const storage = memoryStorage();
    const { log } = midway();
    // Locked from minute 3 to minute 40: the first check after opening (new baseline, so no "clock change") ends it.
    const store = await storeWith(log, 0, storage);
    const r = amrapTick(log, null, T0 + 40 * MIN, 123);
    await applyLiveEdit(store, () => r.log);
    const back = (await createLogStore(storage, 'user-1').load())!.log;
    expect(block(back).amrap!.state!.endedAt).toBe(T0 + 20 * MIN);
    expect(block(back).amrap!.rounds).toBe(3);
    expect(amrapClock(block(back), back.status, T0 + 41 * MIN).phase).toBe('ended');
  });

  it('a stored log whose AMRAP this build cannot read is set aside at the first read, never uploaded', async () => {
    const storage = memoryStorage();
    const { log } = midway();
    const bad = structuredClone(log) as unknown as { blocks: { amrap?: { state: { laps: unknown } } }[] };
    bad.blocks[1].amrap!.state.laps = 'from a newer build';
    const raw = JSON.stringify({ log: bad, lastSyncedRevision: 0 });
    storage.map.set(KEY, raw);
    const store = createLogStore(storage, 'user-1');
    expect(await store.load()).toBeNull();
    expect(JSON.parse(storage.map.get(`${KEY}.corrupt`)!)).toEqual([raw]);
    expect(storage.map.has(KEY)).toBe(false);
    expect(vi.mocked(reportError).mock.calls[0]?.[2]).toEqual({ step: 'store_corrupt' });
    const save = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    await sync.flushNow();
    expect(save).not.toHaveBeenCalled();
  });

  it('a waiting (pending) log with an unreadable AMRAP stays in the list as it is, and is never uploaded', async () => {
    const storage = memoryStorage();
    const { log } = midway();
    const bad = structuredClone(log) as unknown as { blocks: { amrap?: { rounds: number } }[] };
    bad.blocks[1].amrap!.rounds = 99; // not the laps' count
    const entry = { log: { ...bad, status: 'completed' }, lastSyncedRevision: 0 };
    storage.map.set(`${KEY}.pending`, JSON.stringify([entry]));
    const store = createLogStore(storage, 'user-1');
    expect(await store.loadPending()).toEqual([]);
    expect(JSON.parse(storage.map.get(`${KEY}.pending`)!)).toEqual([entry]);
  });
});

describe('plan reps per round over 100 (the log check refuses them: PR 3 fix round 1)', () => {
  /** midway(), its AMRAP's first exercise planned at 101 reps per round: no build's save is ever accepted. */
  function over(status: WorkoutLogDoc['status'] = 'in_progress') {
    const { log } = midway();
    const bad = structuredClone(log);
    const target = bad.blocks[1].exercises[0].sets[0].target;
    target.repsMin = 101;
    target.repsMax = 101;
    return { ...bad, status, ...(status === 'completed' ? { finishedAt: new Date(T0 + 30 * MIN).toISOString() } : {}) };
  }
  beforeEach(() => vi.mocked(reportError).mockClear());
  const applied = (doc: WorkoutLogDoc): SaveLogResult => ({ applied: true, revision: doc.revision, status: doc.status });

  it('the active workout is set aside at the first read and kept, never sent, and nothing retries it', async () => {
    const storage = memoryStorage();
    const raw = JSON.stringify({ log: over(), lastSyncedRevision: 0 });
    storage.map.set(KEY, raw);
    const store = createLogStore(storage, 'user-1');
    const save = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    for (let i = 0; i < 3; i++) expect((await sync.flushNow()).status).toBe('synced');
    expect(save).not.toHaveBeenCalled();
    expect(JSON.parse(storage.map.get(`${KEY}.corrupt`)!)).toEqual([raw]);
    expect(storage.map.has(KEY)).toBe(false);
    expect(vi.mocked(reportError).mock.calls.map((c) => c[2])).toEqual([{ step: 'store_corrupt' }]);
    // Kept aside, never sent, but counted so Sign out warns before it is deleted (PR 5 point 1).
    expect(unsentCount([...storage.map.entries()])).toBe(1);
  });

  it('a finished workout waiting to be sent is moved out of the queue and kept; the others are sent; nothing retries it', async () => {
    const storage = memoryStorage();
    const bad = { log: over('completed'), lastSyncedRevision: 0 };
    const good = { log: { ...sampleLog({ revision: 2 }), status: 'completed' as const, finishedAt: new Date(T0).toISOString() }, lastSyncedRevision: 0 };
    storage.map.set(`${KEY}.pending`, JSON.stringify([bad, good]));
    const store = createLogStore(storage, 'user-1');
    const save = vi.fn((d: WorkoutLogDoc) => Promise.resolve(applied(d)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    for (let i = 0; i < 3; i++) expect((await sync.flushNow()).status).toBe('synced');
    expect(save.mock.calls.map((c) => (c[0]).id)).toEqual([good.log.id]);
    expect(storage.map.has(`${KEY}.pending`)).toBe(false);
    expect((JSON.parse(storage.map.get(`${KEY}.pending.corrupt`)!) as string[]).map((r) => JSON.parse(r) as unknown)).toEqual([bad]);
    expect(unsentCount([...storage.map.entries()])).toBe(1);
  });

  it('a plan whose AMRAP this build could not read back is never started (the store would set it aside at once)', () => {
    const plan = structuredClone(amrapPlan());
    const target = plan.blocks[1].exercises[0].sets[0];
    target.targetRepsMin = 101;
    target.targetRepsMax = 101;
    let n = 0;
    expect(() => startOrResume(null, plan, () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, new Date(T0).toISOString())).toThrow(
      UnstartableWorkoutError,
    );
    // The plan as it should be starts.
    expect(startOrResume(null, amrapPlan(), () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, new Date(T0).toISOString()).blocks[1].amrap).toBeTruthy();
  });

  it('rounds never uploaded are never erased: the raw text set aside at the first read survives the next writes, and is never sent', async () => {
    const storage = memoryStorage();
    const raw = JSON.stringify({ log: over(), lastSyncedRevision: 0 });
    storage.map.set(KEY, raw);
    const store = createLogStore(storage, 'user-1');
    expect(await store.load()).toBeNull();
    // A new workout is started and written over the slot, twice.
    const next = { ...sampleLog({ revision: 1 }), id: '00000000-0000-4000-8000-000000000999' };
    await store.save({ log: next, lastSyncedRevision: 0 });
    await store.save({ log: { ...next, revision: 2 }, lastSyncedRevision: 0 });
    expect(JSON.parse(storage.map.get(`${KEY}.corrupt`)!)).toEqual([raw]);
    const save = vi.fn((d: WorkoutLogDoc) => Promise.resolve(applied(d)));
    await createLogSync({ save, fetchLog: vi.fn(), store }).flushNow();
    expect(save.mock.calls.map((c) => (c[0]).id)).toEqual([next.id]);
  });

  it('an entry unreadable for another reason (a newer build’s AMRAP) still stays in the list for that build', async () => {
    const storage = memoryStorage();
    const { log } = midway();
    const newer = structuredClone(log) as unknown as { blocks: { amrap?: { rounds: number } }[] };
    newer.blocks[1].amrap!.rounds = 99;
    const entry = { log: { ...newer, status: 'completed' }, lastSyncedRevision: 0 };
    storage.map.set(`${KEY}.pending`, JSON.stringify([entry]));
    const store = createLogStore(storage, 'user-1');
    expect(await store.loadPending()).toEqual([]);
    expect(JSON.parse(storage.map.get(`${KEY}.pending`)!)).toEqual([entry]);
    expect(storage.map.has(`${KEY}.pending.corrupt`)).toBe(false);
  });
});

describe('the end notification (amrapAlarmChange)', () => {
  it('is set when the clock runs, cancelled by Edit (pause), and set again when the clock really starts', () => {
    const { log, blockId } = midway();
    const first = amrapAlarmChange(null, log, false, T0 + 4 * MIN);
    expect(first).toEqual({ kind: 'set', at: T0 + 20 * MIN, seconds: 16 * 60 });
    // The same end: nothing to do (one schedule, not one a second).
    expect(amrapAlarmChange(T0 + 20 * MIN, log, false, T0 + 4 * MIN + 30 * S)).toEqual({ kind: 'keep' });
    const editing = pauseAmrap(log, blockId, T0 + 5 * MIN);
    expect(amrapAlarmChange(T0 + 20 * MIN, editing, false, T0 + 5 * MIN)).toEqual({ kind: 'cancel' });
    // The 3-2-1 after Edit is not the clock: still none.
    expect(amrapAlarmChange(null, editing, false, T0 + 6 * MIN - 3 * S)).toEqual({ kind: 'keep' });
    const again = resumeAmrap(editing, blockId, T0 + 6 * MIN);
    expect(amrapAlarmChange(null, again, false, T0 + 6 * MIN)).toEqual({ kind: 'set', at: T0 + 21 * MIN, seconds: 15 * 60 });
  });

  it('is cancelled at the end, at finish, at discard (no log) and while someone else logs the workout', () => {
    const { log, blockId } = midway();
    expect(amrapAlarmChange(T0 + 20 * MIN, endAmrap(log, blockId, T0 + 5 * MIN), false, T0 + 5 * MIN)).toEqual({ kind: 'cancel' });
    expect(amrapAlarmChange(T0 + 20 * MIN, finishLog(log, new Date(T0 + 5 * MIN).toISOString()), false, T0 + 5 * MIN)).toEqual({ kind: 'cancel' });
    expect(amrapAlarmChange(T0 + 20 * MIN, null, false, T0 + 5 * MIN)).toEqual({ kind: 'cancel' });
    expect(amrapAlarmChange(T0 + 20 * MIN, log, true, T0 + 5 * MIN)).toEqual({ kind: 'cancel' });
  });

  it('moves when the clock-change check fixed the clock', () => {
    const { log } = midway();
    // 5 min really passed, the phone clock was put 1 h forward.
    const base = { wall: T0 + 4 * MIN, mono: 1000 };
    const r = amrapTick(log, base, T0 + 65 * MIN, 1000 + MIN);
    expect(r.base).toEqual({ wall: T0 + 65 * MIN, mono: 1000 + MIN });
    expect(amrapClock(block(r.log), r.log.status, T0 + 65 * MIN).phase).toBe('running');
    expect(amrapAlarmChange(T0 + 20 * MIN, r.log, false, T0 + 65 * MIN)).toEqual({ kind: 'set', at: T0 + 80 * MIN, seconds: 15 * 60 });
  });
});

describe('amrapTick (the once-a-second check)', () => {
  it('takes a baseline first, keeps it while the clocks agree, and changes nothing', () => {
    const { log } = midway();
    const first = amrapTick(log, null, T0 + 4 * MIN, 500);
    expect(first).toEqual({ log, base: { wall: T0 + 4 * MIN, mono: 500 } });
    const next = amrapTick(log, first.base, T0 + 4 * MIN + 1500, 500 + S);
    expect(next.log).toBe(log);
    expect(next.base).toBe(first.base);
  });
});

describe('"Still training?" with an AMRAP', () => {
  it('waits until the AMRAP ends; while paused it counts from the pause', () => {
    const { log, blockId } = midway();
    expect(reminderDelaySeconds(log, T0 + 4 * MIN)).toBe((16 * MIN + REMINDER_DELAY_MS) / S);
    expect(reminderDelaySeconds(pauseAmrap(log, blockId, T0 + 4 * MIN), T0 + 4 * MIN)).toBe(REMINDER_DELAY_MS / S);
  });

  it('Undo of Mark all never brings it in before the running AMRAP ends', () => {
    const { log } = midway();
    const r = reminderAfterUndo(log, T0 + 4 * MIN);
    expect(r).toEqual({ kind: 'schedule', seconds: (16 * MIN + REMINDER_DELAY_MS) / S });
  });
});

describe('upload (log-sync)', () => {
  const applied = (doc: WorkoutLogDoc): SaveLogResult => ({ applied: true, revision: doc.revision, status: doc.status });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(T0 + 4 * MIN));
  });
  afterEach(() => vi.useRealTimers());

  it('offline, then upload: the doc sent carries the AMRAP and its clock as stored', async () => {
    const { log } = midway();
    const store = await storeWith(log);
    const save = vi.fn().mockRejectedValueOnce(new TypeError('Network request failed')).mockImplementation((d: WorkoutLogDoc) => Promise.resolve(applied(d)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    expect((await sync.flushNow()).status).toBe('pending');
    expect((await sync.flushNow()).status).toBe('synced');
    expect(save).toHaveBeenCalledTimes(2);
    expect(block(save.mock.calls[1][0] as WorkoutLogDoc).amrap).toEqual(block(log).amrap);
    expect((await store.load())!.lastSyncedRevision).toBe(log.revision);
  });

  it('refused revision: the server’s copy (ended elsewhere) is adopted with its AMRAP, and the phone’s copy kept', async () => {
    const { log, blockId } = midway();
    const store = await storeWith(log, 1);
    const server = { ...endAmrap(log, blockId, T0 + 3 * MIN + 30 * S), revision: log.revision + 5 };
    const onAdopt = vi.fn();
    const sync = createLogSync({
      save: vi.fn(() => Promise.resolve<SaveLogResult>({ applied: false, revision: server.revision, status: 'in_progress' })),
      fetchLog: vi.fn(() => Promise.resolve(server)),
      store,
      onAdopt,
    });
    await sync.flushNow();
    expect(block((await store.load())!.log).amrap).toEqual(block(server).amrap);
    expect(onAdopt).toHaveBeenCalled();
  });

  it('a push over a server copy whose AMRAP was ended elsewhere keeps that AMRAP, keeps the phone’s copy, and says not all saved', async () => {
    const { log, blockId } = midway();
    // The server holds an earlier revision of this log whose AMRAP another tab ended after one round.
    const one = tapRound(startAmrap(amrapSampleLog().log, blockId, T0), blockId, T0 + MIN);
    const server = { ...endAmrap(one, blockId, T0 + 90 * S), revision: 2 };
    const storage = memoryStorage();
    const store = await storeWith(log, 1, storage);
    const sent: WorkoutLogDoc[] = [];
    let calls = 0;
    const onRejected = vi.fn();
    const sync = createLogSync({
      save: vi.fn((d: WorkoutLogDoc) => {
        sent.push(d);
        calls += 1;
        // The first save is refused (a lost answer); the second applies.
        return Promise.resolve<SaveLogResult>(calls === 1 ? { applied: false, revision: 2, status: 'in_progress' } : applied(d));
      }),
      fetchLog: vi.fn(() => Promise.resolve(server)),
      store,
      onRejected,
    });
    await sync.flushNow();
    expect(sent).toHaveLength(2);
    expect(block(sent[1]).amrap).toEqual(block(server).amrap);
    expect(block((await store.load())!.log).amrap).toEqual(block(server).amrap);
    expect(onRejected).toHaveBeenCalledTimes(1);
    // The phone's own copy (3 rounds) is kept for support, as for any refused change.
    const kept = JSON.parse(storage.map.get(`${KEY}.rejected`)!) as { log: WorkoutLogDoc }[];
    expect(block(kept.at(-1)!.log).amrap!.rounds).toBe(3);
  });

  it('a push over an unfinished earlier save of the same clock sends the phone’s AMRAP whole', async () => {
    const { log, blockId } = midway();
    const server = { ...tapRound(startAmrap(amrapSampleLog().log, blockId, T0), blockId, T0 + MIN), revision: 2 };
    const store = await storeWith(log, 1);
    const sent: WorkoutLogDoc[] = [];
    const onRejected = vi.fn();
    const sync = createLogSync({
      save: vi.fn((d: WorkoutLogDoc) => {
        sent.push(d);
        return Promise.resolve<SaveLogResult>(sent.length === 1 ? { applied: false, revision: 2, status: 'in_progress' } : applied(d));
      }),
      fetchLog: vi.fn(() => Promise.resolve(server)),
      store,
      onRejected,
    });
    await sync.flushNow();
    expect(block(sent[1]).amrap).toEqual(block(log).amrap);
    expect(onRejected).not.toHaveBeenCalled();
  });

  /** The client taps Save score on the stored log (one store write, as the provider's `amrap` op does). */
  const tapSave = (store: LogStore, blockId: string) =>
    store.update((s) => (s ? { ...s, log: saveAmrap(s.log, blockId, T0 + 5 * MIN) } : s));

  it('lost answer, sent again: the server holds the phone’s own ended AMRAP, so Save score tapped meanwhile is sent, not replaced (fix round 1)', async () => {
    const { log, blockId } = midway();
    const ended = endAmrap(log, blockId, T0 + 4 * MIN);
    const store = await storeWith(ended, log.revision);
    const sent: WorkoutLogDoc[] = [];
    const onRejected = vi.fn();
    const save = vi.fn(async (d: WorkoutLogDoc): Promise<SaveLogResult> => {
      sent.push(d);
      // 1: the save lands but the answer is lost. 2: the same revision again, refused; the client taps Save score meanwhile.
      if (sent.length === 1) throw new TypeError('Network request failed');
      if (sent.length === 2) {
        await tapSave(store, blockId);
        return { applied: false, revision: ended.revision, status: 'in_progress' };
      }
      return applied(d);
    });
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(ended)), store, onRejected });
    expect((await sync.flushNow()).status).toBe('pending');
    await sync.flushNow();
    expect(sent).toHaveLength(3);
    expect(sent[1].revision).toBe(ended.revision);
    expect(block(sent[2]).amrap!.state!.savedAt).toBe(T0 + 5 * MIN);
    expect(block((await store.load())!.log).amrap!.state!.savedAt).toBe(T0 + 5 * MIN);
    expect(onRejected).not.toHaveBeenCalled();
  });

  it('recheck (coach link changed) sends the saved revision again: Save score tapped meanwhile is sent, not replaced (fix round 1)', async () => {
    const { log, blockId } = midway();
    const ended = endAmrap(log, blockId, T0 + 4 * MIN);
    const store = await storeWith(ended, ended.revision); // already saved
    const sent: WorkoutLogDoc[] = [];
    const onRejected = vi.fn();
    const save = vi.fn(async (d: WorkoutLogDoc): Promise<SaveLogResult> => {
      sent.push(d);
      if (sent.length === 1) {
        await tapSave(store, blockId);
        return { applied: false, revision: ended.revision, status: 'in_progress' };
      }
      return applied(d);
    });
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(ended)), store, onRejected });
    await sync.recheck();
    expect(sent).toHaveLength(2);
    expect(sent[0].revision).toBe(ended.revision);
    expect(block(sent[1]).amrap!.state!.savedAt).toBe(T0 + 5 * MIN);
    expect(onRejected).not.toHaveBeenCalled();
  });

  it('take over: the final save lands, then the server copy (the coach’s, with the AMRAP) is adopted', async () => {
    const { log, blockId } = midway();
    const store = await storeWith(log, 1);
    const coach = { ...pauseAmrap(log, blockId, T0 + 4 * MIN), revision: log.revision + 3 };
    const onHeldByOther = vi.fn();
    const sync = createLogSync({
      save: vi.fn((d: WorkoutLogDoc) => Promise.resolve<SaveLogResult>({ ...applied(d), loggedByOther: true })),
      fetchLog: vi.fn(() => Promise.resolve(coach)),
      store,
      onHeldByOther,
    });
    await sync.flushNow();
    expect(onHeldByOther).toHaveBeenCalled();
    const held = (await store.load())!.log;
    expect(block(held).amrap).toEqual(block(coach).amrap);
    // The phone that took over cancels its end alarm (paused there; and held by the coach here).
    expect(amrapAlarmChange(T0 + 20 * MIN, held, true, T0 + 4 * MIN)).toEqual({ kind: 'cancel' });
  });
});

describe('a take over on the phone reads the server copy with its AMRAP (logRowToDoc)', () => {
  it('the running clock carries on from the server rows', () => {
    const { log } = midway();
    const b = block(log);
    const row: LogTreeRow = {
      id: log.id,
      workout_id: log.workoutId,
      name: log.name,
      status: log.status,
      started_at: log.startedAt,
      finished_at: null,
      last_activity_at: log.lastActivityAt,
      auto_finished: false,
      revision: log.revision,
      notes: null,
      log_blocks: [
        {
          id: b.id,
          position: 0,
          kind: b.kind,
          section_id: null,
          section_name: null,
          picked_exercise_id: null,
          amrap_seconds: b.amrap!.seconds,
          amrap_name: b.amrap!.name,
          amrap_rounds: b.amrap!.rounds,
          amrap_state: JSON.parse(JSON.stringify(b.amrap!.state)) as unknown,
          log_exercises: b.exercises.map((e, i) => ({
            id: e.id,
            position: i,
            exercise_id: e.exerciseId,
            planned_workout_exercise_id: e.plannedWorkoutExerciseId,
            swapped_from_exercise_id: null,
            note: null,
            exercises: { name: e.exerciseName, tracking_type: e.trackingType },
            log_sets: e.sets.map((s, j) => ({
              id: s.id,
              position: j,
              set_type: s.setType,
              target_reps_min: s.target.repsMin,
              target_reps_max: s.target.repsMax,
              target_weight_kg: null,
              target_duration_s: null,
              target_distance_m: null,
              to_failure: false,
              rest_seconds: 0,
              actual_reps: s.actualReps,
              actual_weight_kg: null,
              actual_duration_s: null,
              actual_distance_m: null,
              completed_at: s.completedAt,
            })),
          })),
        },
      ],
    };
    const doc = logRowToDoc(row);
    expect(doc.blocks[0].amrap).toEqual(b.amrap);
    expect(amrapClock(doc.blocks[0], doc.status, T0 + 5 * MIN).passedMs).toBe(5 * MIN);
  });
});

describe('the saved week (plan-cache)', () => {
  it('keeps a planned AMRAP through the phone copy, so a log started offline is an AMRAP', () => {
    const plan = amrapPlan();
    const raw = JSON.stringify({ weekStart: '2026-11-02', week: [{ doc: plan, scheduledOn: '2026-11-05', programName: null, programDay: null }], comingUp: [], logs: [] });
    const back = parseCachedPlan(raw)!;
    expect(back.week[0].doc.blocks[1].amrap).toEqual({ seconds: 1200, name: 'Cindy' });
    expect('amrap' in back.week[0].doc.blocks[0]).toBe(false);
  });
});

describe('on open (staleCheck, what the provider runs on the stored log)', () => {
  it('an AMRAP that ran out while closed or locked ends at its real end, with no clock fix from the gap', () => {
    const { log } = midway();
    const r = staleCheck(log, T0 + 40 * MIN);
    expect(r.finished).toBe(false);
    expect(block(r.log).amrap!.state!.endedAt).toBe(T0 + 20 * MIN);
    expect(block(r.log).amrap!.rounds).toBe(3);
    expect(r.log.lastActivityAt).toBe(new Date(T0 + 20 * MIN).toISOString());
  });

  it('a forgotten AMRAP opened more than 3 h later is finished, with the usual note (fix round 1)', () => {
    const { log } = midway();
    const r = staleCheck(log, T0 + 20 * MIN + 3 * 60 * MIN + MIN);
    expect(r.finished).toBe(true);
    expect(r.log.status).toBe('completed');
    expect(r.log.autoFinished).toBe(true);
    expect(r.banner).toMatch(/^We finished .* for you at /);
    expect(block(r.log).amrap!.state!.endedAt).toBe(T0 + 20 * MIN);
  });
});

describe('the end notification as the provider drives it (createAmrapAlarm)', () => {
  it('follows the stored log: set once, cancelled by Edit, set again on resume and back in the foreground, cancelled at sign-out and at the end', () => {
    const schedule = vi.fn();
    const cancel = vi.fn();
    const alarm = createAmrapAlarm(schedule, cancel);
    const { log, blockId } = midway();
    alarm.follow(log, false, T0 + 4 * MIN);
    alarm.follow(log, false, T0 + 4 * MIN + S);
    expect(schedule.mock.calls).toEqual([[16 * 60]]);
    const editing = pauseAmrap(log, blockId, T0 + 5 * MIN);
    alarm.follow(editing, false, T0 + 5 * MIN);
    expect(cancel).toHaveBeenCalledTimes(1);
    const again = resumeAmrap(editing, blockId, T0 + 6 * MIN);
    alarm.follow(again, false, T0 + 6 * MIN);
    expect(schedule.mock.calls.at(-1)).toEqual([15 * 60]);
    // Back in the foreground: set again from the stored clock.
    alarm.forget();
    alarm.follow(again, false, T0 + 7 * MIN);
    expect(schedule.mock.calls.at(-1)).toEqual([14 * 60]);
    // Signed out.
    alarm.cancel();
    expect(cancel).toHaveBeenCalledTimes(2);
    alarm.follow(again, false, T0 + 7 * MIN);
    expect(schedule).toHaveBeenCalledTimes(4);
    // Opened after the end: staleCheck ends it, and the notification goes.
    alarm.follow(staleCheck(again, T0 + 30 * MIN).log, false, T0 + 30 * MIN);
    expect(cancel).toHaveBeenCalledTimes(3);
    // Someone else logs it.
    alarm.follow(again, false, T0 + 8 * MIN);
    alarm.follow(again, true, T0 + 8 * MIN);
    expect(cancel).toHaveBeenCalledTimes(4);
  });
});

describe('wiring in use-active-log.tsx (the provider is not rendered in unit tests)', () => {
  const hook = readFileSync(new URL('./use-active-log.tsx', import.meta.url), 'utf8');
  it('a finish adds its AMRAP scores to the offline list at once, and nothing reports workout_level', () => {
    expect(hook).toContain('void amrapScores.add(uid, finishedDoc)');
    expect(hook).not.toContain('workout_level');
    expect(readFileSync(new URL('./use-amrap.ts', import.meta.url), 'utf8')).not.toContain('workout_level');
  });
});
