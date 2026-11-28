import { describe, expect, it } from 'vitest';
import { WHO_SOMEONE, WHO_TYPED, fillInTarget } from './fill-in-target';

const base = { personName: '', typed: '' };

describe('fillInTarget', () => {
  it('a fixed client wins', () => {
    expect(fillInTarget({ ...base, fixedClientId: 'c1', who: null })).toEqual({ ok: true, target: { clientId: 'c1' } });
  });
  it('a picked client', () => {
    expect(fillInTarget({ ...base, who: 'c2' })).toEqual({ ok: true, target: { clientId: 'c2' } });
  });
  it('nobody picked asks to pick', () => {
    expect(fillInTarget({ ...base, who: null })).toEqual({ ok: false, code: 'form_pick_person' });
  });
  it('Someone else uses the Name field, even when it matches the search text', () => {
    expect(fillInTarget({ who: WHO_SOMEONE, personName: '  Bo  Lund ', typed: 'Bo Lund' })).toEqual({ ok: true, target: { personName: 'Bo Lund' } });
    expect(fillInTarget({ who: WHO_SOMEONE, personName: ' ', typed: 'Ana' })).toEqual({ ok: false, code: 'form_person_name' });
  });
  it('New person uses the search text as it is now (typing more after picking it keeps the choice)', () => {
    expect(fillInTarget({ who: WHO_TYPED, personName: 'old', typed: 'Ana Ruiz' })).toEqual({ ok: true, target: { personName: 'Ana Ruiz' } });
    expect(fillInTarget({ who: WHO_TYPED, personName: '', typed: '  ' })).toEqual({ ok: false, code: 'form_pick_person' });
  });
});
