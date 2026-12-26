// One id per metric entry being logged: a Save tapped again after a lost reply sends the same id, so it stays one row.
import { describe, expect, it, vi } from 'vitest';
vi.mock('expo-crypto', () => ({ randomUUID: () => 'x' }));
const { makePendingEntryIds } = await import('./pending-entry-ids');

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
  it('gives new ids after a fresh open', () => {
    const ids = makePendingEntryIds(counter());
    const a = ids.idFor('weight_kg');
    ids.reset();
    expect(ids.idFor('weight_kg')).not.toBe(a);
  });
});
