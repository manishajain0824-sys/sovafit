import { describe, expect, it } from 'vitest';
import { rowProgress } from './overview-progress';

const item = (done: number, total: number, count = `×${total}`) => ({ count, progress: { done, total, started: done > 0, complete: total > 0 && done === total } });

describe('overview row progress', () => {
  it('untouched: keeps the coach’s ×N', () => {
    expect(rowProgress(item(0, 3))).toEqual({ text: '×3', complete: false, spoken: '3 sets' });
    expect(rowProgress(item(0, 1)).spoken).toBe('1 set');
  });
  it('started: done/total, read as "2 of 3 sets done"', () => {
    expect(rowProgress(item(2, 3))).toEqual({ text: '2/3', complete: false, spoken: '2 of 3 sets done' });
  });
  it('all ticked: a ✓', () => {
    expect(rowProgress(item(3, 3))).toEqual({ text: '✓', complete: true, spoken: 'all 3 sets done' });
  });
  it('a drop row counts in the total (the footer’s rule), even where ×N folds it into its set', () => {
    expect(rowProgress(item(1, 4, '×3')).text).toBe('1/4');
  });
});
