import { describe, expect, it } from 'vitest';
import { substituteLine } from './logger-v2-coach-lines';

const sub = (o: { doingInsteadOf?: string | null; locked?: boolean } = {}) => ({
  otherNames: 'Machine Assisted Pull Up',
  doingInsteadOf: o.doingInsteadOf ?? null,
  locked: o.locked ?? false,
});

describe('substituteLine', () => {
  it('no substitute: no line', () => {
    expect(substituteLine(null, true)).toBeNull();
  });
  it('planned exercise, choice open: "Machine taken? Switch to X"', () => {
    expect(substituteLine(sub(), true)).toEqual({ kind: 'offer', otherNames: 'Machine Assisted Pull Up' });
  });
  it('planned exercise, a set ticked or read only: no line', () => {
    expect(substituteLine(sub({ locked: true }), true)).toBeNull();
    expect(substituteLine(sub(), false)).toBeNull();
  });
  it('doing the substitute: "Instead of <planned>", Switch only while it can change', () => {
    expect(substituteLine(sub({ doingInsteadOf: 'Pull Up' }), true)).toEqual({ kind: 'doing', insteadOf: 'Pull Up', canSwitch: true });
    expect(substituteLine(sub({ doingInsteadOf: 'Pull Up', locked: true }), true)).toEqual({ kind: 'doing', insteadOf: 'Pull Up', canSwitch: false });
    expect(substituteLine(sub({ doingInsteadOf: 'Pull Up' }), false)).toEqual({ kind: 'doing', insteadOf: 'Pull Up', canSwitch: false });
  });
});
