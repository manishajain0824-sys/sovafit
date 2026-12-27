import { parseWorkoutLogDocLenient, type WorkoutDoc, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it, vi } from 'vitest';
import {
  ADDED_UNREAD,
  addPicker,
  addRefusalText,
  addedChanged,
  addedReadFailed,
  addedReadOk,
  addedReadSaved,
  addSheetCopy,
  addedCardView,
  addedFromRow,
  addedPreviewAction,
  addedPreviewRoute,
  addedStart,
  addedToShow,
  addedUndoMessage,
  addedWithTrade,
  canAddTo,
  captionFor,
  discardedHere,
  emptyDayView,
  isAddedWorkout,
  keptDiscards,
  nextStarted,
  parseStarted,
  removeAlert,
  removeRefusalText,
  withAddedLink,
  withoutReopened,
  type AddedWorkout,
} from './added-workouts-logic';
import { extrasForDays, type ExtraLog } from './extra-logs';
import { dayTradeWords, dragBlock, dropBlock, swapDays } from './day-swap-logic';
import { startOrResume } from './active-log-logic';

const ADDED = '11111111-1111-4111-8111-111111111111';
const SOURCE = '22222222-2222-4222-8222-222222222222';
const LOG = '33333333-3333-4333-8333-333333333333';
const SUN = '2026-12-27';
const THU = '2026-12-24';

const added = (over: Partial<AddedWorkout> = {}): AddedWorkout => ({ id: ADDED, day: SUN, kind: 'coach', sourceId: SOURCE, name: 'Core', logId: null, ...over });
const set = { id: SOURCE, setType: 'normal', targetRepsMin: 8, targetRepsMax: 8, targetWeightKg: 20, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 60, note: null };
const plan = (n = 2): WorkoutDoc =>
  ({
    id: SOURCE,
    name: 'Core',
    notes: null,
    sections: [],
    blocks: Array.from({ length: n }, () => ({ id: SOURCE, sectionId: null, kind: 'straight', exercises: [{ id: SOURCE, exerciseId: SOURCE, exerciseName: 'Plank', trackingType: 'weight_reps', note: null, substitutes: [], sets: [set] }] })),
  }) as unknown as WorkoutDoc;
let n = 0;
const makeId = () => `44444444-4444-4444-8444-${String(++n).padStart(12, '0')}`;
const AT = '2026-12-27T09:00:00.000Z';
const startWith = (source: Parameters<typeof startOrResume>[1]) => startOrResume(null, source, makeId, AT);
const logDoc = (over: Partial<WorkoutLogDoc> = {}): WorkoutLogDoc => ({ ...startWith('Core'), id: LOG, addedWorkoutId: ADDED, ...over });
const extra = (over: Partial<ExtraLog> = {}): ExtraLog => ({ id: LOG, name: 'Core', status: 'completed', startedAt: AT, finishedAt: AT, lastActivityAt: AT, ...over });
const none = { log: null };

describe('reading rows', () => {
  it('reads a server row and drops junk', () => {
    expect(addedFromRow({ id: ADDED, day: SUN, source_kind: 'coach', source_id: SOURCE, name: 'Core', log_id: null })).toEqual(added());
    expect(addedFromRow({ id: ADDED, day: SUN, source_kind: 'blank', source_id: null, name: 'My workout', log_id: LOG })).toEqual(added({ kind: 'blank', sourceId: null, name: 'My workout', logId: LOG }));
    expect(addedFromRow({ id: ADDED, day: SUN, source_kind: 'other', source_id: null, name: 'x', log_id: null })).toBeNull();
    expect(addedFromRow({ id: ADDED, day: SUN, source_kind: 'past', source_id: null, name: 'x', log_id: null })).toBeNull();
    expect(addedFromRow(null)).toBeNull();
  });
  it('checks a saved row', () => {
    expect(isAddedWorkout(JSON.parse(JSON.stringify(added())))).toBe(true);
    expect(isAddedWorkout({ ...added(), day: 5 })).toBe(false);
    expect(isAddedWorkout({ ...added(), logId: undefined })).toBe(false);
  });
});

describe('which cards show', () => {
  const show = (rows: AddedWorkout[], over: Partial<Parameters<typeof addedToShow>[1]> = {}) =>
    addedToShow(rows, { today: THU, local: none, started: {}, logIds: new Set<string>(), ...over }).map((a) => a.id);

  it('shows on coming days and on its day, and is gone once its day is over (never "Missed")', () => {
    expect(show([added()])).toEqual([ADDED]);
    expect(show([added()], { today: SUN })).toEqual([ADDED]);
    // The same saved copy after midnight, with no signal.
    expect(show([added()], { today: '2026-12-28' })).toEqual([]);
  });
  it('gives way to its session: linked on the server, or started on this phone and not uploaded yet', () => {
    expect(show([added({ logId: LOG })])).toEqual([]);
    expect(show([added()], { local: { log: logDoc() } })).toEqual([]);
    expect(show([added()], { local: { log: null, pending: [logDoc({ status: 'completed' })] } })).toEqual([]);
    expect(show([added()], { local: { log: null, finishedLog: logDoc({ status: 'completed' }) } })).toEqual([]);
  });
  it('comes back when the session is discarded, before the server heard of it too', () => {
    expect(show([added()], { local: { log: logDoc({ status: 'discarded' }) } })).toEqual([ADDED]);
    expect(show([added({ logId: LOG })], { local: { log: logDoc({ status: 'discarded' }) } })).toEqual([ADDED]);
    expect(show([added()], { started: { [ADDED]: LOG } })).toEqual([ADDED]);
  });
  it('the link failed at save: the finished log shows and the card does not wait beside it', () => {
    // The server's row still says "not started", the log has left the phone, and its server copy names no added workout.
    const server = [extra()];
    const extras = extrasForDays(server, { log: null }, '2026-12-21', SUN, 'UTC');
    expect(extras.map((x) => x.id)).toEqual([LOG]);
    expect(show([added()], { today: SUN, started: { [ADDED]: LOG }, logIds: new Set(extras.map((x) => x.id)) })).toEqual([]);
  });
  it('the server never links it: the card stays away from Start until long after the upload, on every screen', () => {
    const row = added(); // the server's row keeps saying "not started"
    const started = { [ADDED]: LOG };
    const at = (local: Parameters<typeof discardedHere>[0], server: ExtraLog[]) => {
      const extras = extrasForDays(server, local, '2026-12-21', SUN, 'UTC');
      return show([row], { today: SUN, local, started, logIds: new Set(extras.map((x) => x.id)) });
    };
    expect(at({ log: logDoc() }, [])).toEqual([]);
    expect(at({ log: null, pending: [logDoc({ status: 'completed' })] }, [])).toEqual([]);
    expect(at({ log: null, finishedLog: logDoc({ status: 'completed' }) }, [])).toEqual([]);
    expect(at({ log: null }, [extra()])).toEqual([]);
  });
  it('keeps two on one day (a coach can move one there) in a steady order', () => {
    const other = added({ id: SOURCE, name: 'Arms' });
    expect(show([added(), other])).toEqual([ADDED, SOURCE]);
  });
});

describe('what this phone started', () => {
  it('remembers the newest few and reads junk as none', () => {
    expect(parseStarted(null)).toEqual({});
    expect(parseStarted('nope')).toEqual({});
    expect(parseStarted('{"a":"b","c":4}')).toEqual({ a: 'b' });
    expect(nextStarted({ a: 'b' }, 'c', 'd')).toEqual({ a: 'b', c: 'd' });
    let all: Record<string, string> = {};
    for (let i = 0; i < 60; i++) all = nextStarted(all, `k${i}`, 'v');
    expect(Object.keys(all)).toHaveLength(40);
    expect(all.k59).toBe('v');
    expect(all.k0).toBeUndefined();
  });
});

describe('starting it', () => {
  it('sends the id with no planned workout, from each kind of source', () => {
    const past = startWith(plan());
    for (const source of [
      addedStart(ADDED, { kind: 'coach', doc: plan() }).source,
      addedStart(ADDED, { kind: 'past', log: past, usable: () => true }).source,
      addedStart(ADDED, { kind: 'blank', name: 'My workout' }).source,
    ]) {
      const log = startWith(source);
      expect(log.workoutId).toBeNull();
      expect(log.addedWorkoutId).toBe(ADDED);
      expect(log.swap).toBeUndefined();
      expect(parseWorkoutLogDocLenient(JSON.parse(JSON.stringify(log))).success).toBe(true);
    }
    expect(startWith(addedStart(ADDED, { kind: 'blank', name: 'My workout' }).source)).toMatchObject({ name: 'My workout', blocks: [] });
    expect(startWith(addedStart(ADDED, { kind: 'coach', doc: plan() }).source).blocks).toHaveLength(2);
  });
  it('a log saved before the id existed still reads, and has none', () => {
    const old = startWith('Core');
    expect('addedWorkoutId' in old).toBe(false);
    const read = parseWorkoutLogDocLenient(JSON.parse(JSON.stringify(old)));
    expect(read.success && read.data.addedWorkoutId).toBeUndefined();
  });
});

describe('the card', () => {
  it('ready: exercises, View and Remove', () => {
    expect(addedCardView(added(), { kind: 'coach', doc: plan(6) })).toMatchObject({ name: 'Core', line: '6 exercises', canView: true, canStart: true });
  });
  it('blank: its line, and nothing to view', () => {
    expect(addedCardView(added({ kind: 'blank', sourceId: null, name: 'My workout' }), undefined)).toMatchObject({ name: 'My workout', line: 'Add exercises when you start it.', canView: false, canStart: true });
  });
  it('deleted original: only Remove', () => {
    expect(addedCardView(added(), null)).toMatchObject({ line: 'The original workout was deleted.', canView: false, canStart: false });
  });
  it('not read yet: the name, and it can still be opened and started', () => {
    expect(addedCardView(added(), undefined)).toMatchObject({ name: 'Core', line: null, canView: true, canStart: true });
  });
});

describe('the preview', () => {
  const act = (over: Partial<Parameters<typeof addedPreviewAction>[0]>) => addedPreviewAction({ row: added(), visible: true, log: null, today: SUN, ...over });
  it('offers Start on its day only', () => {
    expect(act({ today: THU })).toEqual({ kind: 'later', day: SUN });
    expect(act({})).toEqual({ kind: 'start' });
  });
  it('goes to its session once started, and offers nothing once gone', () => {
    expect(act({ visible: false, log: { id: LOG, status: 'in_progress' } })).toEqual({ kind: 'continue', logId: LOG });
    expect(act({ visible: false, log: { id: LOG, status: 'completed' } })).toEqual({ kind: 'summary', logId: LOG });
    expect(act({ visible: false })).toEqual({ kind: 'none' });
    expect(act({ row: null, visible: false })).toEqual({ kind: 'none' });
  });
  it('opens the source, naming the added workout; a blank one has none', () => {
    expect(addedPreviewRoute(added())).toEqual({ pathname: '/plan/[id]', params: { id: SOURCE, added: ADDED } });
    expect(addedPreviewRoute(added({ kind: 'past' }))).toEqual({ pathname: '/plan/[id]', params: { id: SOURCE, added: ADDED, source: 'past' } });
    expect(addedPreviewRoute(added({ kind: 'blank', sourceId: null }))).toBeNull();
  });
});

describe('words', () => {
  it('the sheet, the undo bar and the alert, as drawn', () => {
    expect(addSheetCopy(SUN)).toEqual({
      title: 'Add a workout to Sunday',
      intro: 'It waits on Sunday until you start it. Your coach can see it.',
      ownHint: 'Add exercises when you start it',
      ownIntro: 'A blank workout for Sunday. You add the exercises when you start it.',
      ownButton: 'Add to Sunday',
      pickFirst: 'Pick a workout',
    });
    expect(captionFor('Core', SUN)).toBe('Add Core to Sunday');
    expect(addedUndoMessage('Core', SUN)).toBe('Added Core to Sun');
    expect(removeAlert('Core', SUN, 0)).toEqual({ title: 'Remove Core from Sunday?', message: 'Sunday becomes a rest day again.' });
    expect(removeAlert('Core', SUN, 1)).toEqual({ title: 'Remove Core from Sunday?', message: undefined });
  });
  it('every refusal of an add has its own plain words, and none leaks the server’s', () => {
    const refusals = [
      { code: '42501', hint: 'swap_off' },
      { code: '42501', hint: 'source' },
      { code: '22023', hint: 'source' },
      { code: '22023', hint: 'day' },
      { code: '22023', hint: 'not_empty' },
      { code: '22023', hint: 'name' },
      { code: '54000', hint: 'limit' },
      { code: 'PT429', hint: 'client_paused', message: 'client_paused' },
      { code: '55000', hint: 'removed' },
      { code: '42501', hint: null },
    ];
    const generic = addRefusalText(new Error('add: Network request failed'));
    expect(generic).toMatch(/connection/);
    const words = refusals.map((r) => addRefusalText(Object.assign(new Error('raw server text'), r)));
    for (const w of words) {
      expect(w).not.toBe(generic);
      expect(w).not.toMatch(/raw|_|undefined/);
    }
    expect(new Set(words).size).toBe(refusals.length - 1); // the two "source" ones are the same
  });
  it('a refused remove says why', () => {
    const generic = removeRefusalText(new Error('x'));
    expect(removeRefusalText({ code: '22023', hint: 'started' })).toMatch(/started/);
    expect(removeRefusalText({ code: 'PT429', hint: 'client_paused' })).toMatch(/paused/);
    expect(removeRefusalText({ code: '42501' })).not.toBe(generic);
  });
});

describe('which days can take one', () => {
  it('tomorrow to 28 days ahead', () => {
    expect(canAddTo(THU, THU)).toBe(false);
    expect(canAddTo('2026-12-23', THU)).toBe(false);
    expect(canAddTo('2026-12-25', THU)).toBe(true);
    expect(canAddTo('2027-01-21', THU)).toBe(true);
    expect(canAddTo('2027-01-22', THU)).toBe(false);
  });
});

describe('adding once', () => {
  const pick = { day: SUN, kind: 'coach' as const, sourceId: SOURCE, name: 'Core' };
  it('a double tap sends one request', async () => {
    let done: (a: AddedWorkout) => void = () => undefined;
    const send = vi.fn(() => new Promise<AddedWorkout>((r) => (done = r)));
    const add = addPicker(send, makeId);
    const first = add(pick);
    const second = add(pick);
    expect(send).toHaveBeenCalledTimes(1);
    done(added());
    expect(await first).toEqual(added());
    expect(await second).toBeNull();
  });
  it('a retry of the same pick keeps its id; another pick, or the same one after it worked, gets a new one', async () => {
    const ids: string[] = [];
    let fail = true;
    const add = addPicker((id) => {
      ids.push(id);
      return fail ? Promise.reject(new Error('offline')) : Promise.resolve(added({ id }));
    }, makeId);
    await expect(add(pick)).rejects.toThrow();
    fail = false;
    await add(pick);
    await add(pick);
    await add({ ...pick, sourceId: ADDED });
    expect(ids[0]).toBe(ids[1]);
    expect(new Set(ids).size).toBe(3);
  });
  it('an id that was added and removed meanwhile is not used again', async () => {
    const ids: string[] = [];
    const add = addPicker((id) => {
      ids.push(id);
      return Promise.reject(Object.assign(new Error('x'), { code: '55000', hint: 'removed' }));
    }, makeId);
    await expect(add(pick)).rejects.toThrow();
    await expect(add(pick)).rejects.toThrow();
    expect(ids[0]).not.toBe(ids[1]);
  });
});

describe('trading days', () => {
  const week = [{ id: ADDED, name: 'Core', scheduledOn: SUN }];
  const ctx = { today: THU, allowSwap: true, week, locked: new Set<string>() };
  it('an added workout is the day’s workout for the drag and its words', () => {
    expect(dragBlock(SUN, ctx)).toBeNull();
    expect(dropBlock(SUN, '2026-12-26', ctx)).toBeNull();
    expect(swapDays(week, SUN, '2026-12-26')[0]?.scheduledOn).toBe('2026-12-26');
    expect(JSON.stringify(dayTradeWords(SUN, THU, week, () => 'Sun'))).toContain('Core');
  });
  it('moves with its day at once, both ways', () => {
    const moved = addedWithTrade([added(), added({ id: SOURCE, day: '2026-12-26' })], SUN, '2026-12-26');
    expect(moved.map((a) => a.day)).toEqual(['2026-12-26', SUN]);
    expect(addedWithTrade(moved, SUN, '2026-12-26').map((a) => a.day)).toEqual([SUN, '2026-12-26']);
    // One already started is a session: it stays on its day, as on the server.
    expect(addedWithTrade([added({ logId: LOG })], SUN, '2026-12-26')[0]?.day).toBe(SUN);
  });
});

describe('what is known of the added workouts', () => {
  it('a first read that fails or is slow, with no saved copy, is "failed", never "none"', () => {
    const r = addedReadFailed(ADDED_UNREAD);
    expect(r.state).toBe('failed');
    expect(emptyDayView({ state: r.state, day: SUN, today: THU })).toBe('failed');
    expect(emptyDayView({ state: r.state, day: THU, today: THU })).toBe('failed');
    // The late answer, or a pull to refresh, puts it right.
    expect(addedReadOk([]).state).toBe('read');
  });
  it('nothing is said while it is being read; a rest day once it is known to be one', () => {
    expect(emptyDayView({ state: 'unread', day: SUN, today: THU })).toBe('waiting');
    expect(emptyDayView({ state: 'read', day: SUN, today: THU })).toBe('rest');
  });
  it('a past day never waits: an unstarted one is gone by then', () => {
    expect(emptyDayView({ state: 'failed', day: '2026-12-23', today: THU })).toBe('rest');
  });
  it('a later failure keeps what was read, and the saved copy counts as known', () => {
    expect(addedReadFailed(addedReadOk([added()]))).toEqual({ state: 'read', rows: [added()] });
    expect(addedReadSaved(ADDED_UNREAD, [added()])).toEqual({ state: 'read', rows: [added()] });
    expect(addedReadSaved(addedReadOk([]), [added()]).rows).toEqual([]);
    expect(addedReadSaved(ADDED_UNREAD, null)).toBe(ADDED_UNREAD);
  });
  it('adding or trading before the first read shows the change but does not make the rest known', () => {
    const r = addedChanged(ADDED_UNREAD, (rows) => [...rows, added()]);
    expect(r).toEqual({ state: 'unread', rows: [added()] });
  });
});

describe('after Discard, once the discarded session has left the phone', () => {
  const linked = added({ logId: LOG });
  const show = (rows: AddedWorkout[], discarded: ReadonlySet<string>) => addedToShow(rows, { today: SUN, local: none, started: { [ADDED]: LOG }, logIds: new Set([LOG]), discarded }).map((a) => a.id);
  it('its card stays, though the rows were read before the server heard', () => {
    expect([...discardedHere({ log: null, pending: [logDoc({ status: 'discarded' })] })]).toEqual([LOG]);
    expect(show([linked], new Set([LOG]))).toEqual([ADDED]);
  });
  it('a read begun after it left settles it: unlinked keeps the card, linked again (it was not dropped after all) does not', () => {
    expect([...keptDiscards(new Set([LOG]), [added()], new Set())]).toEqual([LOG]);
    expect([...keptDiscards(new Set([LOG]), [linked], new Set())]).toEqual([]);
  });
  it('a read begun while it was still uploading settles nothing', () => {
    expect([...keptDiscards(new Set([LOG]), [linked], new Set([LOG]))]).toEqual([LOG]);
  });
});

describe('a set-aside session opened again', () => {
  const started = { [ADDED]: LOG };
  // As the server gives it back: discarded, and without the added workout's id.
  const back = logDoc({ status: 'in_progress' });
  delete back.addedWorkoutId;
  const show = (local: Parameters<typeof discardedHere>[0], discarded: ReadonlySet<string>, logIds: string[]) =>
    addedToShow([added()], { today: SUN, local, started, logIds: new Set(logIds), discarded }).map((a) => a.id);

  it('names its added workout again, so the save links the two', () => {
    expect(withAddedLink(back, started).addedWorkoutId).toBe(ADDED);
  });
  it('another session, or one whose added workout was started again since, is left as it is', () => {
    expect(withAddedLink(back, {})).toBe(back);
    expect(withAddedLink(back, nextStarted(started, ADDED, SOURCE))).toBe(back);
    const own = logDoc();
    expect(withAddedLink(own, { [SOURCE]: LOG })).toBe(own);
  });
  it('its card is gone at once, and stays gone after the finished session has uploaded and left the phone', () => {
    const open = { log: withAddedLink(back, started) };
    expect(show(open, new Set([LOG]), [LOG])).toEqual([]);
    const after = withoutReopened(new Set([LOG]), open);
    expect([...after]).toEqual([]);
    expect(show({ log: null }, after, [LOG])).toEqual([]);
  });
  it('opened again before the server heard of the discard: the row still names it, so the card stays away', () => {
    const rows = [added({ logId: LOG })];
    expect(addedToShow(rows, { today: SUN, local: { log: back }, started: {}, logIds: new Set([LOG]), discarded: new Set([LOG]) })).toEqual([]);
  });
  it('one still discarded stays so', () => {
    const d = new Set([LOG]);
    expect(withoutReopened(d, { log: logDoc({ status: 'discarded' }) })).toBe(d);
    expect(withoutReopened(d, { log: null })).toBe(d);
  });
});
