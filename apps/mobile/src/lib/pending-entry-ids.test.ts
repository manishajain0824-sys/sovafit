// One id per metric entry being logged: a Save tapped again after a lost reply sends the same id, so it stays one row.
import { describe, expect, it, vi } from 'vitest';
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
const { makePendingEntryIds, pendingEntryIdsFor } = await import('./pending-entry-ids');

const counter = () => {
  let n = 0;
  return () => `id${++n}`;
};

describe('makePendingEntryIds', () => {
  it('gives the same id for the same metric until it is saved', () => {
    const ids = makePendingEntryIds(counter());
    expect(ids.idFor('weight_kg')).toBe('id1');
    expect(ids.idFor('weight_kg')).toBe('id1');
  });
  it('gives each metric its own id', () => {
    const ids = makePendingEntryIds(counter());
    expect(ids.idFor('weight_kg')).not.toBe(ids.idFor('body_fat_pct'));
  });
  it('gives a new id after a confirmed save of that metric only', () => {
    const ids = makePendingEntryIds(counter());
    const a = ids.idFor('weight_kg');
    const b = ids.idFor('body_fat_pct');
    ids.saved('weight_kg');
    expect(ids.idFor('weight_kg')).not.toBe(a);
    expect(ids.idFor('body_fat_pct')).toBe(b);
  });
  // Was "gives new ids after a fresh open": that was the bug. A save whose reply was lost, then the sheet closed and
  // opened again, got a new id and made a second entry.
  it('keeps the id over a fresh open while the entry is not in the list (lost reply, sheet closed, opened again)', () => {
    const ids = makePendingEntryIds(counter());
    const a = ids.idFor('weight_kg');
    ids.opened(['other-entry']);
    expect(ids.idFor('weight_kg')).toBe(a);
  });
  it('on a fresh open drops an id whose entry the list now shows: it did save, the next one is a new entry', () => {
    const ids = makePendingEntryIds(counter());
    const a = ids.idFor('weight_kg');
    const b = ids.idFor('body_fat_pct');
    ids.opened([a]);
    expect(ids.idFor('weight_kg')).not.toBe(a);
    expect(ids.idFor('body_fat_pct')).toBe(b);
  });
});

describe('pendingEntryIdsFor (kept while the app runs, one set per person and workspace)', () => {
  it('gives the same ids to a sheet that is closed and made again', () => {
    const a = pendingEntryIdsFor('u1:w1', counter()).idFor('weight_kg');
    expect(pendingEntryIdsFor('u1:w1').idFor('weight_kg')).toBe(a);
  });
  it('never hands one person the id of another on the same phone, or of another workspace', () => {
    const a = pendingEntryIdsFor('u2:w1', counter()).idFor('weight_kg');
    expect(pendingEntryIdsFor('u3:w1', () => 'other').idFor('weight_kg')).not.toBe(a);
    expect(pendingEntryIdsFor('u2:w2', () => 'third').idFor('weight_kg')).not.toBe(a);
  });
  it('a confirmed save ends it for the next sheet too', () => {
    const first = pendingEntryIdsFor('u4:w1', counter());
    const a = first.idFor('weight_kg');
    first.saved('weight_kg');
    expect(pendingEntryIdsFor('u4:w1').idFor('weight_kg')).not.toBe(a);
  });
  it('with nobody signed in nothing is kept', () => {
    const a = pendingEntryIdsFor(null, counter()).idFor('weight_kg');
    expect(pendingEntryIdsFor(null, () => 'fresh').idFor('weight_kg')).not.toBe(a);
  });
});
