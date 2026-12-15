import { describe, expect, it } from 'vitest';
import { defaultPair, groupCheckIns, idsForPair } from './check-ins';

const rows = [
  { id: 'c', angle: 'front', takenOn: '2026-12-10' },
  { id: 'a', angle: 'front', takenOn: '2026-11-01' },
  { id: 'b', angle: 'side', takenOn: '2026-11-01' },
  { id: 'x', angle: 'top', takenOn: '2026-11-01' },
];

describe('groupCheckIns', () => {
  it('groups by day, oldest first, one id per angle, and ignores unknown angles', () => {
    expect(groupCheckIns(rows)).toEqual([
      { date: '2026-11-01', photos: { front: 'a', side: 'b' } },
      { date: '2026-12-10', photos: { front: 'c' } },
    ]);
  });
  it('is empty for no rows', () => expect(groupCheckIns([])).toEqual([]));
});

describe('defaultPair', () => {
  it('is the oldest and the newest day', () => expect(defaultPair(groupCheckIns(rows))).toEqual({ before: '2026-11-01', after: '2026-12-10' }));
  it('is the same day twice for one check-in, and null for none', () => {
    expect(defaultPair(groupCheckIns(rows.slice(0, 1)))).toEqual({ before: '2026-12-10', after: '2026-12-10' });
    expect(defaultPair([])).toBeNull();
  });
});

describe('idsForPair', () => {
  it('lists the ids of both days once each', () => {
    const c = groupCheckIns(rows);
    expect(idsForPair(c, '2026-11-01', '2026-12-10').sort()).toEqual(['a', 'b', 'c']);
    expect(idsForPair(c, '2026-11-01', '2026-11-01').sort()).toEqual(['a', 'b']);
    expect(idsForPair(c, '2000-01-01', '2026-12-10')).toEqual(['c']);
  });
});
