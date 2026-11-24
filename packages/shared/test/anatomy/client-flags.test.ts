import { describe, expect, it } from 'vitest';
import {
  MY_FLAG_SIDE_LABELS,
  flagAddedBy,
  flagTitle,
  flagChangeNotice,
  myFlagSides,
  validateMyFlag,
  type MyFlag,
} from '../../src/index';

const mine = (over: Partial<MyFlag> = {}): MyFlag => ({
  id: 'f1',
  region: 'knee',
  side: 'R',
  type: 'pain',
  since: '2026-11-20',
  note: '',
  clientNote: 'Sharp when I go deep in squats',
  status: 'open',
  resolvedOn: null,
  createdAt: '2026-11-20T10:00:00Z',
  addedByMe: true,
  addedByName: null,
  ...over,
});

describe('client flags (the You tab)', () => {
  it('titles a flag as place · type', () => {
    expect(flagTitle(mine())).toBe('Right knee · Pain');
    expect(flagTitle(mine({ region: 'lower_back', side: 'centre', type: 'limitation' }))).toBe('Lower back · Limitation');
    expect(flagTitle(mine({ side: 'both', type: 'injury' }))).toBe('Both knees · Injury');
  });

  it('says who added it: you, the named coach, or the coach as a fallback', () => {
    expect(flagAddedBy(mine(), 'Luca')).toBe('added by you');
    expect(flagAddedBy(mine({ addedByMe: false, addedByName: 'Luca' }), 'Marco')).toBe('added by Luca');
    expect(flagAddedBy(mine({ addedByMe: false, addedByName: null }), 'Luca')).toBe('added by Luca');
    expect(flagAddedBy(mine({ addedByMe: false, addedByName: null }), null)).toBe('added by your coach');
  });

  it('offers Left / Right / Both, plus Middle on a midline region, only Middle on abs', () => {
    expect(myFlagSides('knee')).toEqual(['L', 'R', 'both']);
    expect(myFlagSides('lower_back')).toEqual(['L', 'R', 'both', 'centre']);
    expect(myFlagSides('abs')).toEqual(['centre']);
    expect(MY_FLAG_SIDE_LABELS).toEqual({ L: 'Left', R: 'Right', both: 'Both', centre: 'Middle' });
  });

  it('checks a client flag: a body part is required, the date is not in the future, the note is trimmed', () => {
    const ok = validateMyFlag({ region: 'knee', side: 'R', type: 'pain', since: '2026-11-20', note: '  Sharp  ' }, '2026-11-24');
    expect(ok).toEqual({ ok: true, value: { region: 'knee', side: 'R', type: 'pain', since: '2026-11-20', note: 'Sharp' } });
    expect(validateMyFlag({ region: null, side: 'centre', type: 'pain', since: '2026-11-20', note: '' }, '2026-11-24')).toMatchObject({ ok: false, field: 'region' });
    expect(validateMyFlag({ region: 'knee', side: 'centre', type: 'pain', since: '2026-11-20', note: '' }, '2026-11-24')).toMatchObject({ ok: false, field: 'side' });
    expect(validateMyFlag({ region: 'knee', side: 'L', type: 'pain', since: '2026-11-25', note: '' }, '2026-11-24')).toMatchObject({ ok: false, field: 'since' });
    expect(validateMyFlag({ region: 'knee', side: 'L', type: 'ache', since: '2026-11-20', note: '' }, '2026-11-24')).toMatchObject({ ok: false, field: 'type' });
  });

  it("writes the coach's notice: who, added or updated, and what", () => {
    expect(flagChangeNotice('Vera', mine(), 'added')).toBe('Vera added: Right knee · Pain');
    expect(flagChangeNotice('Vera', mine({ type: 'injury' }), 'updated')).toBe('Vera updated: Right knee · Injury');
    expect(flagChangeNotice('Vera', mine({ status: 'resolved', resolvedOn: '2026-11-24' }), 'healed')).toBe('Vera marked healed: Right knee · Pain');
  });
});
