import { describe, expect, it } from 'vitest';
import { restoreTop, scrollParent } from './keep-in-place';

type Fake = { top: number; scrollTop: number; scrollHeight: number; clientHeight: number; overflow: string; parentElement: Fake | null; getBoundingClientRect: () => { top: number } };
const node = (over: Partial<Fake> = {}): Fake => {
  const n: Fake = { top: 0, scrollTop: 0, scrollHeight: 100, clientHeight: 100, overflow: 'visible', parentElement: null, getBoundingClientRect: () => ({ top: n.top }), ...over };
  n.getBoundingClientRect = () => ({ top: n.top });
  return n;
};
const overflowY = (n: Fake) => n.overflow;

describe('keeping the pressed Superset chip in place (coach report 2026-12-08)', () => {
  it('finds the sheet that scrolls, skipping boxes that clip but have nothing more to show', () => {
    const sheet = node({ overflow: 'auto', scrollHeight: 3000, clientHeight: 800 });
    const box = node({ overflow: 'auto', parentElement: sheet });
    const chip = node({ parentElement: box });
    expect(scrollParent(chip, overflowY)).toBe(sheet);
  });

  it('scrolls the sheet by how far the chip moved, so it stays where it was pressed', () => {
    const sheet = node({ overflow: 'auto', scrollHeight: 3000, clientHeight: 800, scrollTop: 900 });
    const chip = node({ parentElement: sheet, top: 120 });
    expect(restoreTop(chip, 400, overflowY, null)).toBe(-280);
    expect(sheet.scrollTop).toBe(620);
  });

  it('scrolls the page when nothing inside scrolls, and does nothing when the chip did not move', () => {
    const page = { scrollTop: 50, scrollHeight: 3000, clientHeight: 800 };
    const chip = node({ parentElement: node(), top: 300 });
    expect(restoreTop(chip, 300, overflowY, page)).toBe(0);
    expect(restoreTop(chip, 200, overflowY, page)).toBe(100);
    expect(page.scrollTop).toBe(150);
  });
});
