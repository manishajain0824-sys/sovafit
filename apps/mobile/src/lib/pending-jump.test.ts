import { describe, expect, it } from 'vitest';
import { coachJumpKey, groupJumpKey, requestJump, takeJump } from './pending-jump';

describe('a message to open when the chat shows again', () => {
  it('is taken once, by its own chat only', () => {
    requestJump(groupJumpKey('g1'), 'm1');
    expect(takeJump(coachJumpKey)).toBeNull();
    expect(takeJump(groupJumpKey('g2'))).toBeNull();
    expect(takeJump(groupJumpKey('g1'))).toBe('m1');
    expect(takeJump(groupJumpKey('g1'))).toBeNull();
  });

  it('the latest ask wins', () => {
    requestJump(coachJumpKey, 'a');
    requestJump(coachJumpKey, 'b');
    expect(takeJump(coachJumpKey)).toBe('b');
  });
});
