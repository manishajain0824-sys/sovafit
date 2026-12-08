import { describe, expect, it } from 'vitest';
import { seeProgramTarget } from './see-program';

const a = (id: string, programId: string | null) => ({ id, programId });

describe('seeProgramTarget', () => {
  it('no program on the calendar: no button', () => {
    expect(seeProgramTarget([])).toEqual({ kind: 'none' });
  });

  it("one program: straight to it", () => {
    expect(seeProgramTarget([a('as1', 'p1')])).toEqual({ kind: 'link', href: '/programs/p1' });
  });

  it('more than one: a short picker', () => {
    expect(seeProgramTarget([a('as1', 'p1'), a('as2', 'p2')])).toEqual({ kind: 'pick' });
  });

  it('one whose program was deleted since: the picker (it shows the name, nothing to open)', () => {
    expect(seeProgramTarget([a('as1', null)])).toEqual({ kind: 'pick' });
  });
});
