// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { base, click, her, host, item, mount, q } from './plan-builder.flow-setup';

// Drawing v7 (Luis, 28 Dec): one column per day with the goal, each meal's kcal, the Day total, then Calories, Protein,
// Carbs and Fat rows showing only the difference from the goal (blue under, red over, green tick within 3 %).
const ann = { ...her('c1', 'Ann'), calories: 1500, protein: 100, carbs: 150, fat: 50 };
const breakfast = { ...item, key: 'i0', slot: 'Breakfast' as const, name: 'Oats', kcal: 1060, protein: 78, carbs: 105, fat: 45 };
const lunch = { ...item, kcal: 400, protein: 20, carbs: 40, fat: 10 };
const diff = (k: string, d: number) => {
  const el = q(`diff-${k}-${d}`);
  return el ? { kind: el.dataset.kind, text: (el.textContent ?? '').replace(/\s+/g, '') } : null;
};

describe('Week grid: calories and macros left (drawing v7)', () => {
  it('rows read Day goal and Day total; each meal shows its kcal; names stay for screen readers', async () => {
    await mount(base({ items: [breakfast, lunch] }), [ann], 'c1');
    const labels = [...host.querySelectorAll('[role="rowheader"]')].map((h) => h.textContent);
    expect(labels).toContain('Day goal');
    expect(labels).toContain('Day total');
    expect(labels).toEqual(expect.arrayContaining(['Calories', 'Protein', 'Carbs', 'Fat']));
    expect(q('cellkcal-1-Lunch')?.textContent).toBe('400');
    expect(q('cell-1-Lunch')?.getAttribute('aria-label')).toContain('Soup');
    expect(q('total-num-1')?.textContent).toBe('1,460');
    expect(q('total-num-2')?.textContent).toBe('0');
  });

  it('shows only the difference: meets within 3 %, under, over; an empty day is under by the whole goal', async () => {
    await mount(base({ items: [breakfast, lunch] }), [ann], 'c1');
    expect(diff('kcal', 1)).toEqual({ kind: 'meets', text: '✓40' });
    expect(diff('protein', 1)).toEqual({ kind: 'meets', text: '✓2g' });
    expect(diff('carbs', 1)).toEqual({ kind: 'under', text: '▼5g' });
    expect(diff('fat', 1)).toEqual({ kind: 'over', text: '▲5g' });
    expect(diff('kcal', 2)).toEqual({ kind: 'under', text: '▼1,500' });
    expect(diff('fat', 7)).toEqual({ kind: 'under', text: '▼50g' });
    // No words "left" or "over" in the rows.
    expect(q('diff-kcal-1')?.textContent).not.toMatch(/left|over|under/i);
  });

  it('screen readers hear what the arrow means', async () => {
    await mount(base({ items: [breakfast, lunch] }), [ann], 'c1');
    expect(q('diff-carbs-1')?.getAttribute('aria-label')).toBe('Monday carbs: 5 g under the goal');
    expect(q('diff-fat-1')?.getAttribute('aria-label')).toBe('Monday fat: 5 g over the goal');
    expect(q('diff-kcal-1')?.getAttribute('aria-label')).toBe('Monday calories: meets the goal (40 kcal off)');
  });

  it('no protein, carbs or fat goal: calories only', async () => {
    await mount(base({ items: [lunch] }), [{ ...ann, protein: null, carbs: null, fat: null }], 'c1');
    expect(diff('kcal', 1)).toEqual({ kind: 'under', text: '▼1,100' });
    expect(q('diff-protein-1')).toBeNull();
    expect(host.textContent).not.toContain('Protein');
  });

  it('a template with Daily calories: calories only', async () => {
    await mount(null, []);
    // Nothing planned: under by the whole day goal (the template's days follow its own pattern).
    expect(diff('kcal', 3)?.kind).toBe('under');
    expect(diff('kcal', 3)?.text).toMatch(/^▼[\d,]+$/);
    expect(q('diff-protein-3')).toBeNull();
  });

  it('a saved template with no Daily calories: no rows', async () => {
    await mount(base({ items: [lunch] }), []);
    expect(q('diff-kcal-1')).toBeNull();
  });

  it('the add drawer opens with what is left of that day', async () => {
    await mount(base({ items: [breakfast, lunch] }), [ann], 'c1');
    await click(q('cell-1-Dinner')!);
    expect(q('left-line')?.textContent).toBe('Monday · goal 1,500 · breakfast 1,060 · lunch 400');
    expect((q('left-kcal')?.textContent ?? '').replace(/\s+/g, ' ')).toBe('40 kcal left');
  });

  it('a client-picks cell says "Client picks", adds 0 to the day and still counts as empty', async () => {
    const pick = { ...lunch, key: 'pk', slot: 'Dinner' as const, kind: 'pick' as const, refId: null, name: 'Pick from recipe book', kcal: 650, protein: 45, carbs: 60, fat: 20 };
    await mount(base({ items: [breakfast, pick] }), [ann], 'c1');
    const cell = q('cell-1-Dinner')!;
    expect(cell.textContent).toBe('Client picks');
    expect(cell.querySelector('svg')).not.toBeNull();
    expect(q('cellkcal-1-Dinner')).toBeNull();
    expect(q('total-num-1')?.textContent).toBe('1,060');
    await click(q('cell-1-Lunch')!);
    expect(q('left-line')?.textContent).toBe('Monday · goal 1,500 · breakfast 1,060');
    expect(q('left-empty')?.textContent).toBe('3 meals empty · about 145 each');
  });

  it('each day column is its own box: it ends on the next line, not at the edge of the grid', async () => {
    await mount(base({ items: [breakfast] }), [ann], 'c1');
    const cols = [...host.querySelectorAll<HTMLElement>('[data-day-col]')];
    expect(cols.map((c) => c.style.gridColumn)).toEqual([2, 3, 4, 5, 6, 7, 8].map((n) => `${n} / ${n + 1}`));
  });
});
