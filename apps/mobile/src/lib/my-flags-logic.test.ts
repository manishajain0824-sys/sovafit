import { describe, expect, it } from 'vitest';
import { rowToMyFlag, youCardChips, holdFlagsFromRows } from './my-flags-logic';

const row = {
  id: 'f1',
  region: 'knee',
  side: 'R',
  type: 'pain',
  since: '2026-11-20',
  client_note: 'Sharp',
  status: 'open',
  resolved_on: null,
  created_at: '2026-11-20T10:00:00Z',
  added_by_me: true,
  added_by_name: null,
};

describe('my flags', () => {
  it('reads a row from my_client_flags; the coach note is never there', () => {
    expect(rowToMyFlag(row)).toEqual({
      id: 'f1',
      region: 'knee',
      side: 'R',
      type: 'pain',
      since: '2026-11-20',
      note: '',
      clientNote: 'Sharp',
      status: 'open',
      resolvedOn: null,
      createdAt: '2026-11-20T10:00:00Z',
      addedByMe: true,
      addedByName: null,
    });
  });

  it('skips rows a newer server may send that this app cannot draw (unknown region, side or type)', () => {
    expect(rowToMyFlag({ ...row, region: 'spleen' })).toBeNull();
    expect(rowToMyFlag({ ...row, type: 'ache' })).toBeNull();
    expect(rowToMyFlag({ ...row, side: 'up' })).toBeNull();
    expect(rowToMyFlag({ ...row, status: 'archived' })).toBeNull();
  });

  it('the card shows up to three open flags as chips, newest first, and how many more', () => {
    const flags = ['a', 'b', 'c', 'd'].map((id, i) => rowToMyFlag({ ...row, id, since: `2026-11-1${i}` })!);
    const healed = rowToMyFlag({ ...row, id: 'h', status: 'resolved', resolved_on: '2026-11-21' })!;
    const chips = youCardChips([...flags, healed]);
    expect(chips.shown.map((f) => f.id)).toEqual(['d', 'c', 'b']);
    expect(chips.more).toBe(1);
    expect(youCardChips([healed])).toEqual({ shown: [], more: 0 });
  });
});

describe('holdFlagsFromRows', () => {
  it('keeps a row with a body part this version does not know, marked so it holds', () => {
    const newer = { ...row, region: 'new_part' };
    expect(holdFlagsFromRows([newer])[0]).toMatchObject({ region: null, unknownRegion: true, type: 'pain', status: 'open' });
    expect(rowToMyFlag(newer)).toBeNull();
  });
});
