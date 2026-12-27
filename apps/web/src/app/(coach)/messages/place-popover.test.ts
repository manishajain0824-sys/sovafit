import { describe, expect, it } from 'vitest';
import { placeBeside, placePopover, roomBeside } from './place-popover';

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

describe('placeBeside', () => {
  const pane = { top: 60, left: 200, width: 600, height: 440 };
  const list = { width: 300, height: 150 };
  const covers = (p: { top: number }, height: number, a: { top: number; height: number }) => p.top < a.top + a.height && p.top + height > a.top;
  it('sits above the message when there is room in the pane', () => {
    const p = placeBeside({ anchor: { top: 300, left: 216, width: 200, height: 80 }, size: list, bounds: pane, align: 'start' });
    expect(p).toEqual({ side: 'up', top: 144, left: 216, maxHeight: null });
  });
  it('goes under the first message instead of over the header', () => {
    const anchor = { top: 100, left: 216, width: 200, height: 80 };
    const p = placeBeside({ anchor, size: list, bounds: pane, align: 'start' });
    expect(p.side).toBe('down');
    expect(covers(p, list.height, anchor)).toBe(false);
  });
  it('no room on either side: takes the roomier one, made lower, never over the message', () => {
    const anchor = { top: 250, left: 216, width: 200, height: 60 };
    const p = placeBeside({ anchor, size: { width: 300, height: 400 }, bounds: pane, align: 'start' });
    expect(p).toMatchObject({ side: 'up', top: 60, maxHeight: 184 });
    expect(covers(p, p.maxHeight!, anchor)).toBe(false);
  });
  it('for your own message it lines up with the end of the bubble', () => {
    expect(placeBeside({ anchor: { top: 300, left: 500, width: 280, height: 80 }, size: list, bounds: pane, align: 'end' }).left).toBe(480);
  });
  it('a tall message with little room above and under: the list gets only the room there is, never over the message', () => {
    const anchor = { top: 150, left: 216, width: 200, height: 260 }; // 84 px above, 84 px under
    const p = placeBeside({ anchor, size: list, bounds: pane, align: 'start' });
    expect(p.maxHeight).toBe(84);
    expect(covers(p, p.maxHeight!, anchor)).toBe(false);
  });
  it('says how much room the better side has', () => {
    expect(roomBeside({ top: 150, left: 0, width: 10, height: 260 }, pane)).toBe(84);
    expect(roomBeside({ top: 300, left: 0, width: 10, height: 80 }, pane)).toBe(234);
  });
});
