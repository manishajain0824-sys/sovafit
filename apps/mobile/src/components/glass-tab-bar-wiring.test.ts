import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Glass tab bar (drawing of 31 Dec, approved "exactly as drawn"): a drag across the bar moves a bubble that follows the
// finger; taps, badges, screen-reader buttons and the tab events stay the stock tab bar's. The rules themselves are in
// lib/tab-drag.ts (tested there); this checks they are wired in.
const SRC = join(__dirname, '..');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');
const bar = read('components/glass-tab-bar.tsx');
const layout = read('app/(app)/(tabs)/_layout.tsx');
const icons = read('components/tab-icons.tsx');

describe('the tab layout', () => {
  it('draws the stock tab bar inside the glass bar, with the soft highlight behind the tabs', () => {
    expect(layout).toMatch(/tabBar=\{\(props\) => <GlassTabBar \{\.\.\.props\}/);
    expect(layout).toMatch(/tabBarBackground: \(\) => <TabBubbleBackdrop \/>/);
  });
  it('lights tabs and hides the mark from the drag state, never from a hook inside a render function', () => {
    expect(layout).toContain('useTabDrag()');
    expect(layout).toMatch(/function BarIcon\(/);
    expect(layout).toMatch(/function BarLabel\(/);
  });
});

describe('the glass bar', () => {
  it('keeps the stock bar, so taps, badges, accessibility and test ids are unchanged', () => {
    expect(bar).toContain('<BottomTabBar {...props} />');
  });
  it('takes the touch only for a sideways drag, so a tap still reaches the tab button', () => {
    expect(bar).toMatch(/onMoveShouldSetPanResponderCapture: \(_e, g\) => claimsTabDrag\(g\.dx, g\.dy\)/);
    expect(bar).not.toMatch(/onStartShouldSetPanResponder(Capture)?:/);
  });
  it('opens a tab only on release over the bar, through the same tabPress event a tap sends', () => {
    expect(bar).toContain('releaseTab(');
    expect(bar).toMatch(/em\.emit\(\{ type: 'tabPress', target: route\.key, canPreventDefault: true \}\)/);
    expect(bar).toMatch(/if \(!event\.defaultPrevented\) go\(route\.key\)/);
    expect(bar).toContain('onPanResponderTerminate');
  });
  it("uses Apple's glass only where the system has it, and follows Reduce Motion and Reduce Transparency", () => {
    expect(bar).toContain('isLiquidGlassAvailable()');
    expect(bar).toContain('useReduceTransparencySetting()');
    expect(bar).toContain('useReduceMotion()');
    expect(bar).toMatch(/kind === 'glass'/);
  });
  it('never lets the bubble catch a touch', () => {
    expect(bar.match(/pointerEvents="none"/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });
});

describe('the tab icon', () => {
  it('can hide the active mark while a drag is going on', () => {
    expect(icons).toMatch(/mark = true/);
    expect(icons).toMatch(/focused && mark \?/);
  });
});
