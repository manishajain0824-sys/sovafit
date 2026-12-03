import { describe, expect, it } from 'vitest';
import { MENU_POPOVER_WIDTH, menuPopoverPlace } from './menu-popover-logic';

const ipad = { width: 834, height: 1194 };
const dots = { x: 600, y: 500, width: 44, height: 44 };

describe('menuPopoverPlace', () => {
  it('keeps the bottom sheet on a phone-sized window', () => {
    expect(menuPopoverPlace(dots, { width: 402, height: 874 }, 200, 8)).toBeNull();
    // iPad Split View / Slide Over narrower than 600 behaves like a phone.
    expect(menuPopoverPlace(dots, { width: 375, height: 1194 }, 200, 8)).toBeNull();
  });

  it('puts the card under the ⋯ on an iPad, right edges lined up', () => {
    expect(menuPopoverPlace(dots, ipad, 200, 8)).toEqual({ right: 834 - 644, top: 552 });
  });

  it('goes above the ⋯ when there is no room below', () => {
    expect(menuPopoverPlace({ ...dots, y: 1100 }, ipad, 200, 8)).toEqual({ right: 190, bottom: 1194 - 1100 + 8 });
  });

  it('never leaves the screen on the left or the right', () => {
    const nearLeft = menuPopoverPlace({ ...dots, x: 20 }, ipad, 200, 8);
    expect(nearLeft && 'top' in nearLeft ? nearLeft.right : null).toBe(834 - MENU_POPOVER_WIDTH - 8);
    const pastRight = menuPopoverPlace({ ...dots, x: 830 }, ipad, 200, 8);
    expect(pastRight?.right).toBe(8);
  });
});
