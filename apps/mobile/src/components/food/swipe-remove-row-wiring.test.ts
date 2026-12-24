import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const row = readFileSync(join(__dirname, 'swipe-remove-row.tsx'), 'utf8');
const setTable = readFileSync(join(__dirname, '../log/set-table.tsx'), 'utf8');

// What keeps the page still under a swiped row can't run here (it is iOS choosing between two of its own gestures), so
// this holds the wiring in place. Measured on the simulator, 24 Dec: the page moved up to 67.5 pt before, 0 pt after.
describe('a food row swiped to Remove', () => {
  it('is a native sideways scroll view: a JavaScript gesture lets the sheet drag along', () => {
    expect(row).toContain('<Animated.ScrollView');
    expect(row).toContain('horizontal');
    expect(row).not.toMatch(/PanResponder\.create|useRowSwipe/);
  });
  it('leaves the tap on the clock to the page itself', () => {
    expect(row).toContain('scrollsToTop={false}');
  });
  it('keeps the VoiceOver Remove action and gives up the hidden Remove once closed', () => {
    expect(row).toContain("accessibilityActions: [{ name: 'remove', label: 'Remove' }]");
    expect(row).toContain('{revealed ? (');
    expect(row).toMatch(/!dragging\.current && restsClosed\(/);
  });
  it('closes without sliding under Reduce Motion', () => {
    expect(row).toContain('closeRow(!reduceMotion)');
  });
});

describe("the logger's set row", () => {
  it('taken by the system, settles by where it is instead of snapping shut', () => {
    expect(setTable).toContain('onPanResponderTerminate: (_e, g) => letGoRef.current(g.dx, 0)');
  });
});
