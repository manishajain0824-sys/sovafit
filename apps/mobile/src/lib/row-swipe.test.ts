import { describe, expect, it } from 'vitest';
import { SWIPE_PANEL, SWIPE_RESTS, restsClosed, restsOpen, setSwipeOpens, settlesTo } from './row-swipe';

describe('a food row swiped to Remove', () => {
  it('rests closed or with the whole panel showing, nowhere between', () => {
    expect(SWIPE_RESTS).toEqual([0, SWIPE_PANEL]);
  });
  it('opens past half the panel, wherever the finger or the system let go of it', () => {
    expect(restsOpen(SWIPE_PANEL)).toBe(true);
    expect(restsOpen(SWIPE_PANEL / 2 + 1)).toBe(true);
    expect(restsOpen(SWIPE_PANEL / 2)).toBe(false);
    expect(restsOpen(0)).toBe(false);
  });
  it('takes the panel away only once the row is fully closed', () => {
    expect(restsClosed(0)).toBe(true);
    expect(restsClosed(-3)).toBe(true);
    expect(restsClosed(1)).toBe(false);
    expect(restsClosed(40)).toBe(false);
  });
  it('stopped half way, still goes on to the nearer rest', () => {
    expect(settlesTo(20)).toBe(0);
    expect(settlesTo(SWIPE_PANEL / 2)).toBe(0);
    expect(settlesTo(SWIPE_PANEL / 2 + 1)).toBe(SWIPE_PANEL);
    expect(settlesTo(SWIPE_PANEL - 5)).toBe(SWIPE_PANEL);
  });
  it('already at a rest, stays there', () => {
    expect(settlesTo(0)).toBeNull();
    expect(settlesTo(0.4)).toBeNull();
    expect(settlesTo(SWIPE_PANEL)).toBeNull();
    expect(settlesTo(SWIPE_PANEL - 0.4)).toBeNull();
  });
});

describe("the logger's set row", () => {
  it('ends open past half way or on a quick flick left, else closed', () => {
    expect(setSwipeOpens(-57, 0, 112)).toBe(true);
    expect(setSwipeOpens(-56, 0, 112)).toBe(false);
    expect(setSwipeOpens(-10, -0.6, 112)).toBe(true);
    expect(setSwipeOpens(-10, -0.5, 112)).toBe(false);
  });
  it('taken by the system (no speed counted), it settles by where it is', () => {
    expect(setSwipeOpens(-90, 0, 112)).toBe(true);
    expect(setSwipeOpens(-30, 0, 112)).toBe(false);
  });
});
