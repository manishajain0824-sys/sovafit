import { describe, expect, it } from 'vitest';
import { sovaBlocked, sovaCoachCount, sovaKey, sovaOnKeys, sovaWords } from './sova';

describe('Sova per coach', () => {
  const rows = [
    { workspace_id: 'w1', user_id: 'a' },
    { workspace_id: 'w2', user_id: 'b' },
    { workspace_id: 'w3', user_id: 'b' },
  ];

  it('is on per coach and workspace', () => {
    const on = sovaOnKeys([{ workspace_id: 'w2', coach_id: 'b' }]);
    expect(on.has(sovaKey('w2', 'b'))).toBe(true);
    expect(on.has(sovaKey('w3', 'b'))).toBe(false);
  });

  it('counts coaches, once each, among the rows shown', () => {
    const on = sovaOnKeys([{ workspace_id: 'w2', coach_id: 'b' }, { workspace_id: 'w3', coach_id: 'b' }, { workspace_id: 'w9', coach_id: 'z' }]);
    expect(sovaCoachCount(rows, on)).toBe(1);
  });

  it('blocks only turning on a real coach while the clients’ off switch is not live', () => {
    expect(sovaBlocked({ on: false, isTest: false, switchLive: false })).toBe(true);
    expect(sovaBlocked({ on: false, isTest: true, switchLive: false })).toBe(false);
    expect(sovaBlocked({ on: true, isTest: false, switchLive: false })).toBe(false);
    expect(sovaBlocked({ on: false, isTest: false, switchLive: true })).toBe(false);
  });

  it('uses the drawn words', () => {
    const w = sovaWords('Maya Ortiz');
    expect(w.onTitle).toBe('Turn Sova on for Maya Ortiz?');
    expect(w.onBody).toEqual([
      'Maya can ask Sova about their clients. To answer, client data is sent to Anthropic (in the United States).',
      'Clients who turned Sova off stay off.',
    ]);
    expect(w.offTitle).toBe('Turn Sova off for Maya Ortiz?');
    expect(w.offBody).toBe('The owl button disappears from Maya’s account and Sova stops reading their clients’ data. Nothing is deleted.');
    expect(w.blockedLine).toBe('Turn it on for Maya Ortiz once the off switch is live in the app.');
    expect(w.doneOn).toBe('Sova is on for Maya Ortiz.');
    expect(w.doneOff).toBe('Sova is off for Maya Ortiz.');
  });

  it('still reads when the coach has no name', () => {
    const w = sovaWords(null);
    expect(w.onTitle).toBe('Turn Sova on for this coach?');
    expect(w.onBody[0]).toMatch(/^This coach can ask Sova/);
    expect(w.offBody).toMatch(/from this coach’s account/);
  });
});
