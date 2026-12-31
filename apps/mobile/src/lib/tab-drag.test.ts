import { describe, expect, it } from 'vitest';
import {
  BUBBLE_PRESS,
  bubbleKind,
  bubblePose,
  claimsTabDrag,
  lensFill,
  releaseTab,
  tabCentre,
  tabIndexAt,
  type TabStrip,
} from './tab-drag';

// The drawing's phone: five 78 pt tabs from x = 0 (pic/2-ios-frames, build.mjs).
const strip: TabStrip = { left: 0, itemWidth: 78, count: 5 };

describe('claimsTabDrag', () => {
  it('leaves taps and up/down scrolls to the tab buttons', () => {
    expect(claimsTabDrag(0, 0)).toBe(false);
    expect(claimsTabDrag(6, 1)).toBe(false);
    expect(claimsTabDrag(8, 30)).toBe(false);
  });
  it('takes a sideways drag either way', () => {
    expect(claimsTabDrag(14, 3)).toBe(true);
    expect(claimsTabDrag(-14, 3)).toBe(true);
  });
});

describe('tab geometry', () => {
  it('finds the tab under the finger and clamps to the ends', () => {
    expect(tabIndexAt(10, strip)).toBe(0);
    expect(tabIndexAt(80, strip)).toBe(1);
    expect(tabIndexAt(389, strip)).toBe(4);
    expect(tabIndexAt(-20, strip)).toBe(0);
    expect(tabIndexAt(500, strip)).toBe(4);
  });
  it('honours the bar side padding', () => {
    expect(tabIndexAt(30, { left: 20, itemWidth: 70, count: 5 })).toBe(0);
    expect(tabIndexAt(95, { left: 20, itemWidth: 70, count: 5 })).toBe(1);
  });
  it('puts tab centres in the middle of each tab', () => {
    expect(tabCentre(0, strip)).toBe(39);
    expect(tabCentre(2, strip)).toBe(195);
  });
});

describe('bubbleKind', () => {
  it('is Apple glass only where the system has it and Reduce Transparency is off', () => {
    expect(bubbleKind({ liquidGlass: true, reduceTransparency: false })).toBe('glass');
    expect(bubbleKind({ liquidGlass: true, reduceTransparency: true })).toBe('solid');
    expect(bubbleKind({ liquidGlass: false, reduceTransparency: false })).toBe('soft');
    expect(bubbleKind({ liquidGlass: false, reduceTransparency: true })).toBe('soft');
  });
});

describe('bubblePose: glass (iOS 26)', () => {
  it('sits over a tab at the drawn size, lighting nothing outside the lens', () => {
    expect(bubblePose(195, strip, 'glass', false)).toEqual({ centreX: 195, width: 96, height: 62, litIndex: null });
  });
  it('stretches wide and a little flatter halfway between two tabs', () => {
    expect(bubblePose(156, strip, 'glass', false)).toEqual({ centreX: 156, width: 128, height: 56, litIndex: null });
  });
  it('follows the finger smoothly in between', () => {
    const p = bubblePose(39 + 78 * 0.55, strip, 'glass', false);
    expect(p.centreX).toBeCloseTo(39 + 78 * 0.55);
    expect(p.width).toBeGreaterThan(96);
    expect(p.width).toBeLessThan(128);
  });
  it('stops at the first and last tab centres', () => {
    expect(bubblePose(2, strip, 'glass', false).centreX).toBe(39);
    expect(bubblePose(388, strip, 'glass', false).centreX).toBe(351);
  });
  it('with Reduce Motion steps to the tab under the finger and never grows or stretches', () => {
    expect(bubblePose(39 + 78 * 1.15, strip, 'glass', true)).toEqual({ centreX: 117, width: 88, height: 52, litIndex: null });
    expect(bubblePose(156, strip, 'glass', true).width).toBe(88);
  });
  it('scales with the tab width', () => {
    expect(bubblePose(390, { left: 0, itemWidth: 156, count: 5 }, 'glass', false).width).toBe(192);
  });
});

describe('bubblePose: soft highlight (Android, older iPhones)', () => {
  it('lights the tab it sits on', () => {
    expect(bubblePose(195, strip, 'soft', false)).toEqual({ centreX: 195, width: 72, height: 48, litIndex: 2 });
  });
  it('lights nothing while it is between two tabs', () => {
    expect(bubblePose(156, strip, 'soft', false)).toEqual({ centreX: 156, width: 84, height: 48, litIndex: null });
    expect(bubblePose(39 + 78 * 0.55, strip, 'soft', false).litIndex).toBeNull();
  });
  it('with Reduce Motion steps from tab to tab and keeps the tab under the finger lit', () => {
    expect(bubblePose(150, strip, 'soft', true)).toEqual({ centreX: 117, width: 72, height: 48, litIndex: 1 });
  });
});

describe('bubblePose: solid (Reduce Transparency)', () => {
  it('keeps one size and lights the tab under the finger', () => {
    expect(bubblePose(195, strip, 'solid', false)).toEqual({ centreX: 195, width: 92, height: 52, litIndex: 2 });
    expect(bubblePose(160, strip, 'solid', false)).toMatchObject({ width: 92, height: 52, litIndex: 2 });
  });
  it('with Reduce Motion as well, steps to the tab', () => {
    expect(bubblePose(160, strip, 'solid', true).centreX).toBe(195);
  });
});

describe('BUBBLE_PRESS', () => {
  it('is the drawn finger-down and finger-lifted size, smaller than the drag', () => {
    expect(BUBBLE_PRESS).toEqual({ width: 84, height: 52 });
  });
});

describe('releaseTab', () => {
  const barTop = 700;
  it('opens the tab under the finger when lifted on the bar', () => {
    expect(releaseTab(195, 740, strip, barTop, 0)).toBe(2);
  });
  it('cancels when the finger leaves the bar upwards', () => {
    expect(releaseTab(195, 690, strip, barTop, 0)).toBeNull();
  });
  it('does nothing when lifted on the tab already open', () => {
    expect(releaseTab(20, 740, strip, barTop, 0)).toBeNull();
  });
});

describe('lensFill', () => {
  it('is the bar colour with 7 % of the accent mark, as drawn', () => {
    expect(lensFill('#FFFFFF', '#687D91')).toBe('#F4F6F7');
    expect(lensFill('#1D1F21', '#E27D3D')).toBe('#2B2623');
  });
});
