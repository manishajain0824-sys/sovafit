import { describe, expect, it } from 'vitest';
import { actionRowHeight, heldBubbleMaxHeight, heldScrollBy } from './hold-layout';

describe('the held message fits between the reactions and the actions', () => {
  it('leaves room for the row of six and three actions', () => {
    // 500 pt of list: 54 + 8 for the reactions, 3 x 51 + 8 for the actions, 8 above and below.
    expect(heldBubbleMaxHeight({ listHeight: 500, actions: 3, tray: true, fontScale: 1 })).toBe(500 - 62 - 161 - 16);
  });

  it('an archived group has no reactions row, so the message may be taller', () => {
    expect(heldBubbleMaxHeight({ listHeight: 500, actions: 2, tray: false, fontScale: 1 })).toBe(500 - 110 - 16);
  });

  it('at the largest text the actions are taller, and the reactions keep their size', () => {
    expect(actionRowHeight(1)).toBe(51);
    expect(actionRowHeight(2.5)).toBe(81);
    const normal = heldBubbleMaxHeight({ listHeight: 600, actions: 3, tray: true, fontScale: 1 });
    expect(heldBubbleMaxHeight({ listHeight: 600, actions: 3, tray: true, fontScale: 2.5 })).toBe(normal - 3 * 30);
  });

  it('never under a few lines, even on a small phone at the largest text', () => {
    expect(heldBubbleMaxHeight({ listHeight: 320, actions: 3, tray: true, fontScale: 3 })).toBe(96);
  });
});

describe('the held row is brought fully on screen', () => {
  const list = { listTop: 100, listHeight: 500 };

  it('stays where it is when it already fits', () => {
    expect(heldScrollBy({ ...list, heldTop: 200, heldHeight: 300 })).toBe(0);
  });

  it('moves down when its top is cut off', () => {
    expect(heldScrollBy({ ...list, heldTop: 60, heldHeight: 300 })).toBe(48);
  });

  it('moves up when its end is under the write box', () => {
    expect(heldScrollBy({ ...list, heldTop: 400, heldHeight: 300 })).toBe(-108);
  });

  it('a row taller than the list shows from its top', () => {
    expect(heldScrollBy({ ...list, heldTop: 150, heldHeight: 600 })).toBe(-42);
  });
});
