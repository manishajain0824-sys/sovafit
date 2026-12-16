import { describe, expect, it } from 'vitest';
import { swipeBlockedBy, swipeDirection } from './swipe';

const at = (x: number, y: number, t = 0) => ({ x, y, t });

describe('swipeDirection', () => {
  it('a swipe left goes to the next exercise, a swipe right to the previous one', () => {
    expect(swipeDirection(at(300, 400), at(150, 410, 250))).toBe('next');
    expect(swipeDirection(at(150, 400), at(320, 390, 250))).toBe('prev');
  });

  it('ignores short moves (a tap, a wobble)', () => {
    expect(swipeDirection(at(300, 400), at(250, 400, 100))).toBeNull();
  });

  it('never fights vertical scroll: a mostly vertical or diagonal move is a scroll', () => {
    expect(swipeDirection(at(300, 400), at(220, 100, 300))).toBeNull();
    expect(swipeDirection(at(300, 400), at(180, 330, 300))).toBeNull();
  });

  it('ignores a slow drag (reading, selecting text)', () => {
    expect(swipeDirection(at(300, 400), at(100, 400, 1500))).toBeNull();
  });
});

describe('swipeBlockedBy', () => {
  const el = (over: Partial<Parameters<typeof swipeBlockedBy>[0][number]> = {}) => ({ tag: 'DIV', editable: false, scrollsX: false, noSwipe: false, ...over });

  it('lets a swipe on the card, a label or a button through', () => {
    expect(swipeBlockedBy([el(), el({ tag: 'BUTTON' }), el({ tag: 'SPAN' })])).toBe(false);
  });

  it('leaves text boxes alone (moving the caret, selecting a number)', () => {
    expect(swipeBlockedBy([el({ tag: 'INPUT' }), el()])).toBe(true);
    expect(swipeBlockedBy([el({ tag: 'TEXTAREA' })])).toBe(true);
    expect(swipeBlockedBy([el({ tag: 'SELECT' })])).toBe(true);
    expect(swipeBlockedBy([el({ editable: true })])).toBe(true);
  });

  it('leaves sideways-scrolling areas (a wide superset grid) and opted-out parts alone', () => {
    expect(swipeBlockedBy([el(), el({ scrollsX: true }), el()])).toBe(true);
    expect(swipeBlockedBy([el({ noSwipe: true })])).toBe(true);
  });
});
