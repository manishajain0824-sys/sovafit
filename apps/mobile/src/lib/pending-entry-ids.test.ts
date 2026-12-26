// The id of a metric entry being logged: a Save tapped again after a lost reply sends the same id, so it stays one row.
// Kept until the save is confirmed, also when the sheet is closed and opened again, but then only for the same metric
// AND the same date: an id reused for another date would move the earlier entry there (the day before would be gone).
import { describe, expect, it, vi } from 'vitest';
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
const { makePendingEntryIds, pendingEntryIdsFor } = await import('./pending-entry-ids');

const counter = () => {
  let n = 0;
  return () => `id${++n}`;
};
const MON = '2026-12-21';
const TUE = '2026-12-22';
const W = 'weight_kg';

describe('makePendingEntryIds: inside one open sheet', () => {
  it('gives the same id for the same metric until it is saved', () => {
    const ids = makePendingEntryIds(counter());
    expect(ids.idFor(W, MON)).toBe('id1');
    expect(ids.idFor(W, MON)).toBe('id1');
  });
  it('gives each metric its own id', () => {
    const ids = makePendingEntryIds(counter());
    expect(ids.idFor(W, MON)).not.toBe(ids.idFor('body_fat_pct', MON));
  });
  it('gives a new id after a confirmed save, for that entry only', () => {
    const ids = makePendingEntryIds(counter());
    const a = ids.idFor(W, MON);
    const b = ids.idFor('body_fat_pct', MON);
    ids.saved(a);
    expect(ids.idFor(W, MON)).not.toBe(a);
    expect(ids.idFor('body_fat_pct', MON)).toBe(b);
  });
  it('a date changed in the open sheet keeps the id: the entry is moved, as before', () => {
    const ids = makePendingEntryIds(counter());
    const a = ids.idFor(W, MON);
    expect(ids.idFor(W, TUE)).toBe(a);
    expect(ids.idFor(W, MON)).toBe(a);
  });
});

describe('makePendingEntryIds: the sheet closed and opened again', () => {
  it('Monday lost, reopened, the same metric for Monday: Monday\'s id (one entry, not two)', () => {
    const ids = makePendingEntryIds(counter());
    const monday = ids.idFor(W, MON);
    ids.opened([]);
    expect(ids.idFor(W, MON)).toBe(monday);
  });
  it('Monday lost, reopened, Tuesday: a new id (Monday\'s entry is never moved to Tuesday); then Monday again: Monday\'s id', () => {
    const ids = makePendingEntryIds(counter());
    const monday = ids.idFor(W, MON);
    ids.opened([]);
    const tuesday = ids.idFor(W, TUE);
    expect(tuesday).not.toBe(monday);
    // In the same open sheet the date goes back to Monday: the id kept for Monday wins over the one in use.
    expect(ids.idFor(W, MON)).toBe(monday);
    // And Tuesday's id was not forgotten by that, in this sheet or the next.
    expect(ids.idFor(W, TUE)).toBe(tuesday);
    ids.opened([]);
    expect(ids.idFor(W, TUE)).toBe(tuesday);
    expect(ids.idFor(W, MON)).toBe(monday);
  });
  it('an id is remembered for the date of its last Save attempt only', () => {
    const ids = makePendingEntryIds(counter());
    const a = ids.idFor(W, MON);
    // Still the first sheet: the date is changed to Tuesday and Save is tapped again (reply lost again).
    expect(ids.idFor(W, TUE)).toBe(a);
    ids.opened([]);
    // The entry, if it landed, is Tuesday's now: Tuesday reuses it, Monday gets a new one.
    expect(ids.idFor(W, TUE)).toBe(a);
    ids.opened([]);
    expect(ids.idFor(W, MON)).not.toBe(a);
  });
  it('drops an id whose entry the list now shows: it did save, the next one is a new entry', () => {
    const ids = makePendingEntryIds(counter());
    const a = ids.idFor(W, MON);
    const b = ids.idFor('body_fat_pct', MON);
    ids.opened([a, 'some-other-entry']);
    expect(ids.idFor(W, MON)).not.toBe(a);
    expect(ids.idFor('body_fat_pct', MON)).toBe(b);
  });
});

describe('makePendingEntryIds: cleared by the id that was sent', () => {
  it('changing an older entry does not clear the id of the entry still being logged', () => {
    const ids = makePendingEntryIds(counter());
    const pending = ids.idFor(W, MON);
    ids.opened([]);
    // The same metric, an entry from last week opened and changed: its own id was sent and confirmed.
    ids.saved('entry-from-last-week');
    expect(ids.idFor(W, MON)).toBe(pending);
  });
  it('a late reply for one date leaves the other date\'s id', () => {
    const ids = makePendingEntryIds(counter());
    const monday = ids.idFor(W, MON);
    ids.opened([]);
    const tuesday = ids.idFor(W, TUE);
    ids.saved(monday);
    expect(ids.idFor(W, TUE)).toBe(tuesday);
    ids.opened([]);
    expect(ids.idFor(W, MON)).not.toBe(monday);
  });
  it('a confirmed save ends the id everywhere it was remembered', () => {
    const ids = makePendingEntryIds(counter());
    const a = ids.idFor(W, MON);
    ids.saved(a);
    ids.opened([]);
    expect(ids.idFor(W, MON)).not.toBe(a);
  });
});

describe('pendingEntryIdsFor (kept while the app runs, one set per person and workspace)', () => {
  it('gives the same ids to a sheet that is closed and made again', () => {
    const a = pendingEntryIdsFor('u1:w1', counter()).idFor(W, MON);
    const again = pendingEntryIdsFor('u1:w1');
    again.opened([]);
    expect(again.idFor(W, MON)).toBe(a);
  });
  it('never hands one person the id of another on the same phone, or of another workspace', () => {
    const a = pendingEntryIdsFor('u2:w1', counter()).idFor(W, MON);
    expect(pendingEntryIdsFor('u3:w1', () => 'other').idFor(W, MON)).not.toBe(a);
    expect(pendingEntryIdsFor('u2:w2', () => 'third').idFor(W, MON)).not.toBe(a);
  });
  it('a confirmed save ends it for the next sheet too', () => {
    const first = pendingEntryIdsFor('u4:w1', counter());
    const a = first.idFor(W, MON);
    first.saved(a);
    expect(pendingEntryIdsFor('u4:w1').idFor(W, MON)).not.toBe(a);
  });
  it('with nobody signed in nothing is kept', () => {
    const a = pendingEntryIdsFor(null, counter()).idFor(W, MON);
    expect(pendingEntryIdsFor(null, () => 'fresh').idFor(W, MON)).not.toBe(a);
  });
});
