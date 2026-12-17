import { describe, expect, it } from 'vitest';
import { reminderOf, sayssMissed } from './reminder-setting';
import { builtInText } from './automations';

const row = (clientId: string | null, enabled: boolean, push: boolean) => ({ clientId, key: 'missed_session' as const, enabled, params: { push }, wording: null });

describe('reminderOf (the next-morning reminder switch)', () => {
  it('is off, no push, when nothing is saved', () => {
    expect(reminderOf([], 'c1')).toEqual({ enabled: false, push: false, wording: null });
  });
  it("uses the client's own row before the all-clients row", () => {
    expect(reminderOf([row(null, true, true), row('c1', false, false)], 'c1')).toEqual({ enabled: false, push: false, wording: null });
    expect(reminderOf([row(null, true, true), row('c2', false, false)], 'c1')).toEqual({ enabled: true, push: true, wording: null });
  });
  it('ignores other automations', () => {
    expect(reminderOf([{ ...row('c1', true, true), key: 'quiet_week' as const }], 'c1')).toEqual({ enabled: false, push: false, wording: null });
  });
});

describe('client text for the reminder', () => {
  it('already exists and never says "missed"', () => {
    const t = builtInText('missed_session');
    expect(sayssMissed(`${t.title} ${t.body}`)).toBe(false);
    expect(sayssMissed('You missed it')).toBe(true);
  });
});
