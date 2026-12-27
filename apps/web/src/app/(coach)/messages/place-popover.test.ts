import { describe, expect, it } from 'vitest';
import { placePopover } from './place-popover';

const bounds = { top: 0, left: 0, width: 800, height: 600 };
const size = { width: 200, height: 100 };

describe('placePopover', () => {
  it('opens up and to the right from the button when there is room above', () => {
    const p = placePopover({ anchor: { top: 300, left: 100, width: 30, height: 30 }, size, bounds, prefer: 'up', align: 'start' });
    expect(p).toEqual({ side: 'up', top: 194, left: 100 });
  });
  it('goes under the button when there is no room above', () => {
    const p = placePopover({ anchor: { top: 40, left: 100, width: 30, height: 30 }, size, bounds, prefer: 'up', align: 'start' });
    expect(p.side).toBe('down');
    expect(p.top).toBe(76);
  });
  it('opens to the left from the end of the button', () => {
    const p = placePopover({ anchor: { top: 300, left: 500, width: 30, height: 30 }, size, bounds, prefer: 'up', align: 'end' });
    expect(p.left).toBe(330);
  });
  it('stays inside the bounds', () => {
    const p = placePopover({ anchor: { top: 300, left: 760, width: 30, height: 30 }, size, bounds, prefer: 'down', align: 'start' });
    expect(p.left).toBe(600);
    const q = placePopover({ anchor: { top: 590, left: 0, width: 30, height: 10 }, size, bounds, prefer: 'down', align: 'start' });
    expect(q.side).toBe('up');
    expect(q.top).toBeGreaterThanOrEqual(0);
  });
});
