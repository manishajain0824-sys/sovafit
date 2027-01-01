import { describe, expect, it } from 'vitest';
import { HOLD_MS, holdShift, olderCell } from './hold-motion-logic';

const base = { oldHeight: 60, newHeight: 300, bubbleTop: 60, topGap: 13, inset: 0, reduceMotion: false };

describe('where the held message starts from', () => {
  it('the bubble starts at its own old place (the cell keeps its bottom edge), the older messages too', () => {
    // Old top: 60 - 13 = 47 above the bottom. New top: 300 - 60 = 240 above it.
    expect(holdShift(base)).toEqual({ dx: 0, dy: 193, older: 240 });
  });

  it('a group message from someone else also comes over from beside its initials', () => {
    expect(holdShift({ ...base, inset: 38 }).dx).toBe(38);
  });

  it('a row never laid out before does not move', () => {
    expect(holdShift({ ...base, oldHeight: undefined })).toEqual({ dx: 0, dy: 0, older: 0 });
  });

  it('Reduce Motion: nothing moves (only the fade)', () => {
    expect(holdShift({ ...base, inset: 38, reduceMotion: true })).toEqual({ dx: 0, dy: 0, older: 0 });
  });

  it('only the messages older than the held one move (a larger index in the upside-down list)', () => {
    expect([olderCell(3, 2), olderCell(2, 2), olderCell(1, 2)]).toEqual([true, false, false]);
  });

  it('takes about 200 ms', () => expect(HOLD_MS).toBe(200));
});
