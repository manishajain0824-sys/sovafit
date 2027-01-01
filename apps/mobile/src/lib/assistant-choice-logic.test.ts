import { describe, expect, it } from 'vitest';
import { REACH_FRESH_MS, choiceIn, noticeDue, parseReach, reachFresh, switchShown } from './assistant-choice-logic';

const choice = (decided: boolean, allowed = true) => ({ workspaceId: 'w', allowed, decided });

describe('the client’s choice about Sova', () => {
  it('reads the row of the client’s own workspace only', () => {
    const rows = [{ workspace_id: 'x', allowed: false, decided: true }, { workspace_id: 'w', allowed: true, decided: false }];
    expect(choiceIn(rows, 'w')).toEqual(choice(false));
    expect(choiceIn(rows, 'other')).toBeNull();
    expect(choiceIn([{ workspace_id: 'w' }], 'w')).toBeNull();
    expect(choiceIn(null, 'w')).toBeNull();
  });
  it('the switch shows while the coach has Sova, and always once answered', () => {
    expect(switchShown(choice(false), true)).toBe(true);
    expect(switchShown(choice(false), false)).toBe(false);
    expect(switchShown(choice(false), null)).toBe(false);
    expect(switchShown(choice(true, false), false)).toBe(true);
    expect(switchShown(null, true)).toBe(false);
  });
  it('the notice is due once: Sova on, not answered, not seen', () => {
    expect(noticeDue(choice(false), true, false)).toBe(true);
    expect(noticeDue(choice(false), true, true)).toBe(false);
    expect(noticeDue(choice(true), true, false)).toBe(false);
    expect(noticeDue(choice(false), false, false)).toBe(false);
    expect(noticeDue(choice(false), null, false)).toBe(false);
  });
  it('the last answer about the coach is kept an hour, for that workspace only', () => {
    const raw = JSON.stringify({ workspaceId: 'w', on: true, at: 1000 });
    expect(parseReach(raw, 'w')).toEqual({ workspaceId: 'w', on: true, at: 1000 });
    expect(parseReach(raw, 'x')).toBeNull();
    expect(parseReach('{', 'w')).toBeNull();
    expect(parseReach(null, 'w')).toBeNull();
    const reach = parseReach(raw, 'w');
    expect(reachFresh(reach, 1000 + REACH_FRESH_MS - 1)).toBe(true);
    expect(reachFresh(reach, 1000 + REACH_FRESH_MS)).toBe(false);
    expect(reachFresh(reach, 999)).toBe(false); // the phone's clock went back
    expect(reachFresh(null, 1000)).toBe(false);
  });
});
