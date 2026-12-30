import { describe, expect, it, vi } from 'vitest';
import type { AddedWorkout } from './added-workouts-logic';

interface Fake {
  fail: boolean;
  rows: unknown[];
  extras: unknown[];
  started: Record<string, string>;
}
const h = vi.hoisted((): Fake => ({ fail: false, rows: [], extras: [], started: {} }));
vi.mock('./added-workouts-api', () => ({
  fetchAddedWorkouts: () => (h.fail ? Promise.reject(new Error('offline')) : Promise.resolve(h.rows)),
  readStartedAdded: () => Promise.resolve(h.started),
}));
vi.mock('./log-api', () => ({ fetchExtraLogs: () => Promise.resolve(h.extras) }));
import { addedOnDays, fetchAddedDays } from './added-days';
import { createDayTrade, type DayUndo } from './day-trade';

const THU = '2026-12-24';
const SAT = '2026-12-26';
const SUN = '2026-12-27';
const row = (id: string, day: string, logId: string | null = null): AddedWorkout => ({ id, day, kind: 'blank', sourceId: null, name: id, logId });
const none = { log: null };

describe('the added workouts a day trade is checked against', () => {
  it('are the ones on the screen, on those days', async () => {
    h.rows = [row('a', SUN), row('later', '2027-01-03'), row('done', THU), row('linked', THU, 'other')];
    // Its link failed at save, so the server calls it unstarted; the finished session shows instead.
    h.started = { done: 'L' };
    h.extras = [{ id: 'L', name: 'done', status: 'completed', startedAt: `${THU}T09:00:00.000Z`, finishedAt: `${THU}T10:00:00.000Z`, lastActivityAt: `${THU}T10:00:00.000Z` }];
    const got = addedOnDays(await fetchAddedDays(THU), { today: THU, local: none, from: THU, to: SUN });
    expect(got.map((a) => a.id)).toEqual(['a']);
  });
  it('throw when they cannot be read: then the days are unknown, not empty', async () => {
    h.fail = true;
    await expect(fetchAddedDays(THU)).rejects.toThrow('offline');
    h.fail = false;
  });

  // The server: one added workout, and an answer that can be lost after (or before) the trade was made.
  function setup(o: { lose: 'after' | 'before' | null }) {
    let server = [row('a', SUN)];
    const sent: string[] = [];
    let undo: DayUndo | null = null;
    const host = createDayTrade({
      swap: (a, b) => {
        sent.push(`${a} ${b}`);
        if (o.lose !== 'before') server = server.map((r) => ({ ...r, day: r.day === a ? b : r.day === b ? a : r.day }));
        return o.lose ? Promise.reject(new Error('Network request failed')) : Promise.resolve();
      },
      read: (from, to) => {
        h.rows = server;
        h.started = {};
        h.extras = [];
        return fetchAddedDays(THU).then((x) => ({ today: THU, rows: addedOnDays(x, { today: THU, local: none, from, to }).map((a) => ({ id: a.id, scheduledOn: a.day })) }));
      },
      onUndo: (u) => (undo = u),
      screenReader: () => Promise.resolve(false),
      announce: () => undefined,
    });
    return { host, sent, o, undo: () => undo, move: (rows: AddedWorkout[]) => (server = rows) };
  }
  const p = { a: SUN, b: SAT, undoing: false, message: 'Moved Sun to Sat', before: [{ id: 'a', scheduledOn: SUN }], keepUndo: true };

  it('a lost answer after the trade was made: found made, not sent twice', async () => {
    const s = setup({ lose: 'after' });
    expect(await s.host.trade(p)).toEqual({ ok: true });
    expect(s.sent).toHaveLength(1);
  });
  it('a lost answer and no read: the next try reads first, and sends nothing when it was made', async () => {
    const s = setup({ lose: 'after' });
    h.fail = true;
    expect(await s.host.trade(p)).toMatchObject({ ok: false, days: 'unknown' });
    h.fail = false;
    expect(await s.host.trade(p)).toEqual({ ok: true });
    expect(s.sent).toHaveLength(1);
  });
  it('Undo moves it back, and nothing when that day holds another added workout by now', async () => {
    const s = setup({ lose: null });
    await s.host.trade(p);
    const undo = s.undo();
    s.move([row('b', SAT)]);
    expect(await s.host.trade({ ...p, undoing: true, before: [{ id: 'a', scheduledOn: SAT }], undo })).toEqual({ ok: false, message: 'Your plan changed, so nothing was moved.', days: 'before' });
    expect(s.sent).toHaveLength(1);
    const again = setup({ lose: null });
    await again.host.trade(p);
    expect(await again.host.trade({ ...p, undoing: true, before: [{ id: 'a', scheduledOn: SAT }], undo: again.undo() })).toEqual({ ok: true });
    expect(again.sent).toHaveLength(2);
  });
});
