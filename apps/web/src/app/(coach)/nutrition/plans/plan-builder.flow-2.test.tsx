// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- act() callbacks are async by contract */
import { act } from 'react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { addDays, localToday } from '@caltracker/shared';
import { archiveMealPlan, assignMealPlan, base, click, flush, her, host, item, mount, newPage, newRoot, push, q, root, run, saveMealPlan, type } from './plan-builder.flow-setup';

// A start day after the real today: a written date becomes today, then the past, and these tests stop meaning that.
const LATER = addDays(localToday(Intl.DateTimeFormat().resolvedOptions().timeZone), 8);

describe('New meal plan page flows, part 2', () => {
  it('review 1: Swap on Tea with Offer a choice pairs the pick with Tea, not with the first item', async () => {
    const tea = { ...item, key: 'i2', name: 'Tea', position: 1, kcal: 50 };
    await mount(base({ items: [{ ...item, name: 'Oats' }, tea] }), []);
    await click(q('cell-1-Lunch')!);
    const swaps = host.querySelectorAll<HTMLElement>('[data-testid="swap-item-in-panel"]');
    expect(swaps.length).toBe(2);
    await click(swaps[1]!);
    await click(q('let-choose')!);
    await click(q('offer-choice')!);
    await click([...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Quick line')!);
    await type(q('line-name')!, 'Coffee');
    await type(q('line-kcal')!, '60');
    await click(q('line-add')!);
    const text = q('cell-1-Lunch')!.textContent ?? '';
    expect(text).toContain('Oats');
    expect(text).toContain('Tea');
    expect(text).toContain('Coffee');
    // Oats stays on its own; Tea and Coffee are the one "Choose 1" group.
    expect(text.match(/Choose 1/g)?.length).toBe(1);
    expect(text.indexOf('Choose 1')).toBeGreaterThan(text.indexOf('Oats'));
  });

  const pickWeek = (to: string) => act(async () => {
    const sel = q('copy-week') as HTMLSelectElement;
    sel.value = to;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });

  it('e2: inline Copy week 1 to select rests on Pick a week, its spoken name is Copy week 1 to, and nothing copies until a week is picked', async () => {
    await mount(base({ cycleWeeks: 2 }), []);
    const sel = q('copy-week') as HTMLSelectElement;
    expect(sel.tagName).toBe('SELECT');
    expect(sel.getAttribute('aria-label')).toBe('Copy week 1 to');
    expect(sel.textContent).toContain('Pick a week');
    expect([...sel.options].filter((o) => !o.hidden).map((o) => o.value)).toEqual(['2']);
    await click(q('week-2')!);
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  });

  it('look 6 M10: the Copy day dialog copies a day only (no Copy week tab, no week select); the inline select copies weeks', async () => {
    await mount(base({ cycleWeeks: 2 }), []);
    await click(q('copy-day')!);
    const dlg = host.ownerDocument.querySelector('dialog[open]')!;
    expect(dlg.querySelector('[aria-label="What to copy"]')).toBeNull();
    expect(dlg.querySelector('[aria-label="To week"]')).toBeNull();
    expect(dlg.textContent).not.toContain('Copy week');
    expect(dlg.querySelector('[aria-label="From day"]')).not.toBeNull();
    expect(dlg.querySelector('[aria-label="To day"]')).not.toBeNull();
  });

  it('e2: an empty target week copies at once, no dialog', async () => {
    await mount(base({ cycleWeeks: 2 }), []);
    await pickWeek('2');
    expect(host.ownerDocument.querySelector('dialog[open]')).toBeNull();
    await click(q('week-2')!);
    expect(q('cell-1-Lunch')?.textContent).toContain('Soup');
  });

  const wait = () => act(async () => { await new Promise((r) => setTimeout(r, 120)); });
  const ask = () => [...host.ownerDocument.querySelectorAll('[role="group"][aria-labelledby]')].find((g) => g.textContent?.includes('Copy week 1 to week 2?')) as HTMLElement | undefined;
  const twoWeeks = async () => {
    const w2 = { ...item, key: 'i2', week: 2, name: 'Stew' };
    await mount(base({ cycleWeeks: 2, items: [item, w2] }), []);
    (q('copy-week') as HTMLSelectElement).focus();
    await pickWeek('2');
  };
  const stillStew = async () => {
    await click(q('week-2')!);
    expect(q('cell-1-Lunch')?.textContent).toContain('Stew');
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  };

  it('e3: a target week with meals asks first, resting state is "Pick a week"; Copy replaces the target week', async () => {
    await twoWeeks();
    expect(ask()?.textContent).toContain('This replaces the meals already in week 2.');
    expect(ask()?.closest('dialog')).not.toBeNull();
    // Look 8 M8: the select shows the chosen week while the question is open.
    expect((q('copy-week') as HTMLSelectElement).value).toBe('2');
    await click(host.ownerDocument.querySelector<HTMLElement>('[data-testid="copy-confirm"]')!);
    await click(q('week-2')!);
    const t = q('cell-1-Lunch')?.textContent ?? '';
    expect(t).toContain('Soup');
    expect(t).not.toContain('Stew');
  });

  it('e3: picking the same week again after Cancel asks again', async () => {
    await twoWeeks();
    await click([...ask()!.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Cancel')!);
    await wait();
    expect(ask()).toBeUndefined();
    await pickWeek('2');
    expect(ask()).toBeDefined();
  });

  it('e3: a re-render while the question is open keeps focus where the coach put it (the confirmBox object is stable)', async () => {
    await twoWeeks();
    const copy = host.ownerDocument.querySelector<HTMLElement>('[data-testid="copy-confirm"]')!;
    copy.focus();
    expect(document.activeElement).toBe(copy);
    await type(q('plan-name')!, 'Renamed');
    await flush();
    expect(document.activeElement).toBe(copy);
  });

  it('e3: Cancel, Esc and a tap outside each close the question without copying, and focus returns to the select', async () => {
    for (const how of ['cancel', 'esc', 'outside'] as const) {
      await twoWeeks();
      expect(ask()).toBeDefined();
      if (how === 'cancel') await click([...ask()!.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Cancel')!);
      else if (how === 'esc') await act(async () => { ask()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
      else await click(ask()!.parentElement!);
      await wait();
      expect(ask() ? how : 'closed').toBe('closed');
      expect(document.activeElement).toBe(q('copy-week'));
      expect((q('copy-week') as HTMLSelectElement).value).toBe('');
      await stillStew();
      await act(async () => root.unmount());
      newRoot();
    }
  });

  it('e3: Back closes the question without copying', async () => {
    await twoWeeks();
    expect(ask()).toBeDefined();
    await act(async () => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); });
    await wait();
    expect(ask()).toBeUndefined();
    await stillStew();
  });

  it('M1: the 3-higher-days error also clears on Go back to her plan and on changing client', async () => {
    const zig = { pattern: 'zigzag', highDays: [5, 6, 7], extra: { protein: 25, carbs: 50, fat: 10 } } as never;
    const a = { ...her('c1', 'Priya', zig), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    const b = { ...her('c2', 'Sam', zig), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ id: '', runs: [] }), [a, b], 'c1');
    await flush();
    await click(q('higher-day-switch')!);
    expect(host.textContent).toContain('3 higher days is the most');
    await type(q('plan-for')!, 'Sam');
    await click(q('plan-for-match')!);
    await flush();
    await click([...host.querySelectorAll<HTMLElement>('[role="radio"],button')].find((x) => x.textContent === 'Sam' && x.getAttribute('aria-pressed') !== null)!);
    expect(host.textContent).not.toContain('3 higher days is the most');
  });

  it('M1: Go back to her plan clears the error', async () => {
    const zig = { pattern: 'zigzag', highDays: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 } } as never;
    const a = { ...her('c1', 'Priya', zig), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ id: '', runs: [] }), [a], 'c1');
    await flush();
    await click(q('higher-day-switch')!); // Mon: 3 higher days, now different from hers
    await click(q('strip-2')!);
    await click(q('higher-day-switch')!); // Tue: a 4th, refused
    expect(host.textContent).toContain('3 higher days is the most');
    const back = q('go-back-hers');
    expect(back).not.toBeNull();
    await click(back!);
    expect(host.textContent).not.toContain('3 higher days is the most');
  });

  /** Stops the page's timers: a key's own change is told from a pick by a 100 ms timer, which a busy test computer would outlast. */
  const stopTimers = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => void vi.useRealTimers());
  };

  it('MUST2: arrow keys on the closed Copy week select only move the choice; Enter copies; week 3 is reachable', async () => {
    await mount(base({ cycleWeeks: 3 }), []);
    stopTimers();
    const sel = q('copy-week') as HTMLSelectElement;
    expect([...sel.options].filter((o) => !o.hidden).map((o) => o.value)).toEqual(['2', '3']);
    await act(async () => { sel.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    await pickWeek('3');
    await click(q('week-3')!);
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
    await click(q('week-1')!);
    await act(async () => { (q('copy-week') as HTMLSelectElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    await click(q('week-3')!);
    expect(q('cell-1-Lunch')?.textContent).toContain('Soup');
  });

  const keyDown = (key: string) => act(async () => { (q('copy-week') as HTMLSelectElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });

  it.each(['w', 'Home', 'End', 'PageDown'])('MUST (a): key %s on the closed Copy week select only moves the choice', async (key) => {
    await mount(base({ cycleWeeks: 3 }), []);
    stopTimers();
    await keyDown(key);
    await pickWeek('3');
    await click(q('week-3')!);
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  });

  it('MUST (b): a change that comes later than the key (the Mac list opened by the arrow) copies, even if keyup never came', async () => {
    await mount(base({ cycleWeeks: 3 }), []);
    stopTimers();
    await keyDown('ArrowDown');
    vi.advanceTimersByTime(600); // picked from the open list half a second later
    await pickWeek('3');
    await click(q('week-3')!);
    expect(q('cell-1-Lunch')?.textContent).toContain('Soup');
  });

  it('MUST (c): a key on a page too busy to react for half a second still only moves the choice', async () => {
    await mount(base({ cycleWeeks: 3 }), []);
    stopTimers();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    onTestFinished(() => now.mockRestore());
    await keyDown('ArrowDown');
    now.mockReturnValue(1_500); // time passes, but a busy page runs no timer before the key's own change
    await pickWeek('3');
    await click(q('week-3')!);
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  });

  it('MUST: blur after arrow keys drops the pending choice and copies nothing', async () => {
    await mount(base({ cycleWeeks: 3 }), []);
    stopTimers();
    await keyDown('ArrowDown');
    await pickWeek('2');
    expect((q('copy-week') as HTMLSelectElement).value).toBe('2');
    await act(async () => { (q('copy-week') as HTMLSelectElement).dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    expect((q('copy-week') as HTMLSelectElement).value).toBe('');
    await click(q('week-2')!);
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  });

  it('M1: the "3 higher days is the most" error clears when the pattern or plan changes', async () => {
    const goal = { ...her('c1', 'Priya', { pattern: 'zigzag', highDays: [5, 6, 7], extra: { protein: 25, carbs: 50, fat: 10 } } as never), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ id: '', runs: [] }), [goal], 'c1');
    await flush();
    await click(q('higher-day-switch')!);
    expect(host.textContent).toContain('3 higher days is the most');
    await click(q('pattern-linear')!);
    expect(host.textContent).not.toContain('3 higher days is the most');
    await click(q('pattern-zigzag')!);
    expect(host.textContent).not.toContain('3 higher days is the most');
  });

  it('a Zigzag template with Daily calories saves with its day targets', async () => {
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await flush();
    expect(q('plan-save')?.getAttribute('aria-disabled')).toBeNull();
    await click(q('plan-save')!);
    await flush();
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(saveMealPlan.mock.calls[0])).toContain('"daily_kcal":2000');
  });

  it('M2: a template never prints a negative day target', async () => {
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await click(q('extra-toggle')!);
    await type(q('extra-protein')!, '300');
    await type(q('extra-carbs')!, '300');
    await type(q('extra-fat')!, '100');
    await flush();
    await click(q('higher-day-switch')!);
    await flush();
    for (const d of [1, 2, 3, 4, 5, 6, 7]) expect(q(`strip-${d}`)?.textContent ?? '').not.toMatch(/-\d|−/);
    // The phone strip and the week line show a dash like the iPad grid, not the last valid numbers; no Fits mark.
    for (const d of [1, 2, 3, 4, 5, 6, 7]) expect(q(`strip-${d}`)?.textContent ?? '').toMatch(/\u2013$/);
    expect(q('week-line')?.textContent).toBe('Week \u2013 kcal');
    for (const d of [1, 2, 3, 4, 5, 6, 7]) expect(q(`mark-${d}`)).toBeNull();
    expect(host.textContent).toContain('Lower days would go below 0 kcal. Lower the extra.');
    expect(host.textContent).not.toContain('Lower days would be');
    expect(host.textContent).not.toContain('You can still save');
    expect(host.textContent).not.toMatch(/−\d|-\d/);
    expect((q('plan-save') as HTMLButtonElement | null)?.disabled || q('plan-save')?.getAttribute('aria-disabled') === 'true').toBe(true);
    expect(host.querySelector('[role="grid"]')?.textContent ?? '').not.toMatch(/-\d|−/);
  });

  it('Daily calories keeps what was typed while focused (no regrouping that moves the cursor), commas after blur', async () => {
    await mount(base({ id: '', runs: [] }), []);
    const el = q('plan-daily') as HTMLInputElement;
    await act(async () => { el.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); });
    await type(el, '1,8700');
    expect(el.value).toBe('1,8700');
    await act(async () => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
    expect(el.value).toBe('18,700');
    // Tab in: the text must not change on focus (a changed value drops the select-all, so typing would append instead of replace).
    await act(async () => { el.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); });
    expect(el.value).toBe('18,700');
    await type(el, '2000'); // what typing over a selected number sends
    expect(el.value).toBe('2000');
    await type(el, '1800.5'); // a dot is dropped from what is shown and from what is counted
    expect(el.value).toBe('18005');
  });

  it('look 6 M6: the below-0 line sits INSIDE the opened Extra box, before "0 to 300 g each", and the field at fault is red', async () => {
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await click(q('extra-toggle')!);
    await type(q('extra-protein')!, '300');
    await type(q('extra-carbs')!, '300');
    await type(q('extra-fat')!, '100');
    await flush();
    await click(q('higher-day-switch')!);
    await flush();
    const box = q('extra-box')!;
    expect(box.textContent).toContain('Lower days would go below 0 kcal. Lower the extra.');
    expect(box.textContent).toContain('0 to 300 g each');
    expect(box.textContent.indexOf('Lower days would go')).toBeLessThan(box.textContent.indexOf('0 to 300 g each'));
    // 300 / 300 / 100 g: protein and carbs tie at 1,200 kcal, the first (protein) is the one marked; carbs and fat are not.
    expect(q('extra-protein')?.getAttribute('aria-invalid')).toBe('true');
    expect(q('extra-carbs')?.getAttribute('aria-invalid')).toBeNull();
    expect(q('extra-fat')?.getAttribute('aria-invalid')).toBeNull();
    const msgId = q('extra-protein')!.getAttribute('aria-describedby')!;
    expect(document.getElementById(msgId)?.textContent).toContain('Lower days would go below 0 kcal');
  });

  it('17c: "Change it on the Nutrition tab" is a plain page link to that client, so the unsaved-changes guard (a[href], see history-layers tests) asks first', async () => {
    const tr = { ...her('c1', 'Priya', { pattern: 'training_rest', train: { protein: 0, carbs: 0, fat: 0 }, rest: { protein: -25, carbs: -50, fat: -5 } } as never), calories: 2100, protein: 140, carbs: 200, fat: 60 };
    await mount(null, [tr], 'c1');
    await flush();
    await type(q('plan-name')!, 'Changed');
    const a = q('nutrition-tab-link');
    expect(a?.tagName).toBe('A');
    expect(a?.getAttribute('href')).toBe('/clients/c1/nutrition');
  });

  it('19: a paused client is listed with "Paused" and cannot be picked', async () => {
    const paused = { ...her('c9', 'Rohan'), paused: true as const, calories: 2000 };
    await mount(null, [paused, her('c1', 'Priya')]);
    await type(host.querySelector<HTMLElement>('#plan-for')!, 'o');
    const rows = [...host.querySelectorAll<HTMLButtonElement>('[data-testid="plan-for-match"]')];
    const row = rows.find((r) => r.textContent?.includes('Rohan'));
    expect(row?.disabled).toBe(true);
    expect(row?.textContent).toContain('Paused');
    await click(row!);
    expect(host.querySelector('[aria-label="Remove Rohan X"]')).toBeNull();
  });
  it('look 7 M6: when the red line is already "0 to 300 g" there is no second grey "0 to 300 g each"; other errors keep it', async () => {
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await click(q('extra-toggle')!);
    await type(q('extra-protein')!, '350');
    await flush();
    await click(q('higher-day-switch')!);
    await flush();
    const box = q('extra-box')!;
    expect(box.textContent).toContain('0 to 300 g');
    expect(box.textContent).not.toContain('0 to 300 g each');
  });

  it('look 7 M5: a client really on Linear who picks Linear sees no "Different from" box; a Zigzag client who picks Linear does', async () => {
    const linearClient = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ id: '', runs: [] }), [linearClient], 'c1');
    await flush();
    await click(q('pattern-linear')!);
    await flush();
    expect(q('differs-box')).toBeNull();
    await act(async () => root.unmount());
    host.remove(); newPage();
    const zig = { ...her('c2', 'Sam', { pattern: 'zigzag', highDays: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 } } as never), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ id: '', runs: [] }), [zig], 'c2');
    await flush();
    await click(q('pattern-linear')!);
    await flush();
    expect(q('differs-box')).not.toBeNull();
  });

  it('look 7 M4/M12: the first Breakfast cell is quiet before a tap on a plan that already has meals, and on a brand-new empty plan (look 8 M2), and the open cell is selected', async () => {
    await mount(base({ runs: [] }), []);
    expect(q('cell-1-Breakfast')?.className).toContain('cellQuiet');
    await click(q('cell-1-Breakfast')!);
    await flush();
    expect(q('cell-1-Breakfast')?.className).toContain('cellSelected');
    expect(q('cell-1-Breakfast')?.className).not.toContain('cellQuiet');
    await act(async () => root.unmount());
    host.remove(); newPage();
    await mount(null, []);
    expect(q('cell-1-Breakfast')?.className).toContain('cellQuiet');
  });
  describe('MUST 10: no higher days shows the goal on all 7 days', () => {
    const dayBtn = (n: string) => [...host.querySelectorAll<HTMLElement>('button[aria-pressed]')].find((e) => new RegExp(`^${n}[a-z]* target`).test(e.getAttribute('aria-label') ?? ''))!;
    const labels = () => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => dayBtn(n).getAttribute('aria-label') ?? '');
    const none = async () => { await mount(base({ id: '', runs: [] }), []); await type(q('plan-daily')!, '2000'); await flush(); await click(dayBtn('Sat')); await click(dayBtn('Sun')); await flush(); };
    it('iPad row: all seven targets show the goal and none is marked higher; the error and the blocked save stay', async () => {
      await none();
      for (const l of labels()) { expect(l).toContain('2,000 kcal'); expect(l).not.toMatch(/higher/i); }
      expect(host.textContent).toContain('Pick at least 1 higher day');
      expect(host.textContent).not.toMatch(/\u00b7 \d higher day/);
      await type(q('plan-name')!, 'Plan');
      await flush();
      const save = q('plan-save') as HTMLButtonElement;
      expect(save.disabled || save.getAttribute('aria-disabled') === 'true').toBe(true);
      await click(save);
      expect(saveMealPlan).not.toHaveBeenCalled();
    });
    it('phone: every strip day shows the goal and the Higher day switch is off for each day', async () => {
      await none();
      for (let d = 1; d <= 7; d++) {
        await click(q(`strip-${d}`)!);
        expect(q(`strip-${d}`)?.textContent ?? '').toContain('2,000');
        expect(q(`strip-${d}`)?.className ?? '').not.toContain('dbtnUp');
        expect((q('higher-day-switch') as HTMLInputElement).checked).toBe(false);
      }
    });
    it('look 9: "Check the highlighted numbers." shows only when a number is marked red', async () => {
      await none();
      expect(host.textContent).toContain('Pick at least 1 higher day');
      expect(host.textContent).not.toContain('Check the highlighted numbers.');
      await click(q('extra-toggle')!);
      await type(q('extra-protein')!, '350');
      await flush();
      expect(host.textContent).toContain('Check the highlighted numbers.');
    });
    it('recovery: tapping any day afterwards makes it the only higher day and clears the error', async () => {
      await none();
      await click(dayBtn('Wed'));
      await flush();
      const l = labels();
      expect(l[2]).toMatch(/higher/i);
      expect(l.filter((x) => /higher/i.test(x))).toHaveLength(1);
      expect(host.textContent).not.toContain('Pick at least 1 higher day');
    });
    it('no higher days together with an invalid extra: nothing marked higher, all at the goal, both errors shown', async () => {
      await none();
      await click(q('extra-toggle')!);
      await type(q('extra-protein')!, '350');
      await flush();
      for (const l of labels()) { expect(l).toContain('2,000 kcal'); expect(l).not.toMatch(/higher/i); }
      expect(host.textContent).toContain('Pick at least 1 higher day');
      expect(host.textContent).toContain('0 to 300 g');
    });
    it('the 18b hold still works for an invalid extra: the grid keeps the last valid numbers', async () => {
      await mount(base({ id: '', runs: [] }), []);
      await type(q('plan-daily')!, '2000');
      await flush();
      const before = labels();
      expect(before.filter((x) => /higher/i.test(x))).toHaveLength(2);
      await click(q('extra-toggle')!);
      await type(q('extra-protein')!, '350');
      await flush();
      expect(host.textContent).toContain('0 to 300 g');
      expect(labels()).toEqual(before);
    });
  });
  it('look 7 M10: with no higher day the error line is also rendered as a row right under the Day target row (iPad), and the card copy is tagged to hide there', async () => {
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await flush();
    for (const n of ['Sat', 'Sun']) {
      const b = [...host.querySelectorAll<HTMLElement>('button[aria-pressed]')].find((e) => new RegExp(`^${n}[a-z]* target`).test(e.getAttribute('aria-label') ?? ''));
      await click(b!);
    }
    await flush();
    const row = q('under-row-lines');
    expect(row?.textContent).toContain('Pick at least 1 higher day');
    expect(row?.previousElementSibling?.className).toContain('tgRowIpad');
    expect([...host.querySelectorAll('p')].some((e) => e.className.includes('movedIpad') && e.textContent?.includes('Pick at least 1 higher day'))).toBe(true);
  });
  it('look 7 M10: at each width exactly one copy of the error line is visible and the visible one is inside a polite live region; empty the live row is still in the page', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const css = readFileSync(path.join(__dirname, 'plans.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    const wide = [...css.matchAll(/@container \(min-width: 600px\) \{((?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => m[1]).join('\n');
    const outsideWide = css.replace(/@container \(min-width: 600px\) \{((?:[^{}]|\{[^{}]*\})*)\}/g, '');
    // Below 600: the row is hidden by its base rule and the card copy has no hiding rule, so the card copy is the visible one.
    expect(outsideWide).toMatch(/\.ipadErr \{ display: none; \}/);
    expect(outsideWide).not.toMatch(/\.movedIpad[^{]*\{[^}]*display: none/);
    // 600 and up: the row is shown and the card copy is hidden, so the row is the visible one.
    expect(wide).toMatch(/\.page \.ipadErr \{ display: block/);
    expect(wide).toMatch(/\.movedIpad \{ display: none/);
    // Empty row stays rendered (never display:none, which would drop the live region) but is out of the flow, so the grid's row-gap adds no distance.
    expect(wide).toMatch(/\.ipadErr\[data-empty='true'\] \{[^}]*position: absolute[^}]*height: 0/);
    expect(wide).not.toMatch(/\.ipadErr\[data-empty='true'\] \{[^}]*margin: -\d/);
    expect(wide).not.toMatch(/\.ipadErr\[data-empty='true'\] \{[^}]*display: none/);
    expect(wide).toMatch(/\.page \.weekly \.grid \{ position: relative; \}/);
    await mount(base({ id: '', runs: [] }), []);
    await type(q('plan-daily')!, '2000');
    await flush();
    const row = q('under-row-lines')!;
    expect(row.getAttribute('role')).toBe('row');
    expect(row.getAttribute('data-empty')).toBe('true');
    const live = row.querySelector('[role="gridcell"][aria-live="polite"]');
    expect(live).not.toBeNull();
    for (const n of ['Sat', 'Sun']) {
      const b = [...host.querySelectorAll<HTMLElement>('button[aria-pressed]')].find((e) => new RegExp(`^${n}[a-z]* target`).test(e.getAttribute('aria-label') ?? ''));
      await click(b!);
    }
    await flush();
    expect(q('under-row-lines')!.getAttribute('data-empty')).toBe('false');
    const copies = [...host.querySelectorAll('*')].filter((e) => e.children.length === 0 || e.tagName === 'SPAN').filter((e) => e.textContent?.includes('Pick at least 1 higher day') && e.children.length === 0);
    const inRow = copies.filter((e) => row.contains(e));
    const inCard = copies.filter((e) => !row.contains(e) && e.closest('.weekly') !== null); // the Save hint under the plan repeats the sentence; it is not one of the two line copies
    expect(inRow.length).toBe(1);
    expect(inRow[0]!.closest('[aria-live="polite"]')).not.toBeNull();
    const cardLines = new Set(inCard.map((e) => e.closest('p')));
    expect(cardLines.size).toBe(1);
    expect([...cardLines][0]!.getAttribute('aria-live')).toBe('polite');
  });
});

describe('Code review of 371db06d3', () => {
  const later = () => { let done!: (v: unknown) => void; let fail!: (e: Error) => void; const p = new Promise((r, j) => { done = r; fail = j; }); return { p, done, fail }; };

  it('the form is inert while saving, and usable again when the save fails', async () => {
    const wait = later();
    saveMealPlan.mockReturnValueOnce(wait.p);
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Renamed');
    const form = q('plan-name')!.closest('[data-testid="plan-form"]')!;
    expect(form.hasAttribute('inert')).toBe(false);
    await click(q('plan-save')!);
    expect(form.hasAttribute('inert')).toBe(true);
    // Save stays outside it, so keyboard focus is not lost.
    expect(form.contains(q('plan-save'))).toBe(false);
    await act(async () => { wait.fail(new Error('offline')); });
    await flush();
    expect(form.hasAttribute('inert')).toBe(false);
    expect(push).not.toHaveBeenCalled();
  });

  it('a paused client already on the plan is left out, the others are assigned, and the page says so', async () => {
    await mount(base({ runs: [run('c1'), run('c2')] }), [her('c1', 'Priya'), { ...her('c2', 'Rohan'), paused: true as const }]);
    expect(q('paused-line')?.textContent).toBe('Rohan: Paused · can’t be assigned');
    expect(q('plan-save')?.textContent).toBe('Save and assign to Priya');
    await type(q('plan-starts')!, LATER);
    await click(q('plan-save')!);
    expect(assignMealPlan.mock.calls[0]![1]).toEqual(['c1']);
    expect(push).toHaveBeenCalledWith('/nutrition/plans');
  });

  it('only a paused client on the plan: the plan is saved and nobody is assigned', async () => {
    await mount(base({ runs: [run('c2')] }), [{ ...her('c2', 'Rohan'), calories: 2000, paused: true as const }]);
    expect(q('plan-save')?.textContent).toBe('Save plan');
    await type(q('plan-starts')!, LATER);
    await click(q('plan-save')!);
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    expect(assignMealPlan).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/nutrition/plans');
  });

  it('Archive sends the saved name once, and a rejected call shows an error and can be tried again', async () => {
    const wait = later();
    archiveMealPlan.mockReturnValueOnce(wait.p);
    await mount(base(), []);
    await type(q('plan-name')!, 'Half typed');
    await click(q('archive-open')!);
    await act(async () => { q('archive-confirm')!.click(); q('archive-confirm')!.click(); });
    await click(q('archive-confirm')!);
    expect(archiveMealPlan).toHaveBeenCalledTimes(1);
    expect(archiveMealPlan).toHaveBeenCalledWith('p1', 'Plan');
    expect(q('plan-form')?.hasAttribute('inert')).toBe(true);
    await act(async () => { wait.fail(new Error('offline')); });
    await flush();
    expect(host.textContent).toContain("Couldn't save the meal plan. Please try again.");
    expect(q('plan-form')?.hasAttribute('inert')).toBe(false);
    archiveMealPlan.mockResolvedValueOnce({ ok: true });
    await click(q('archive-confirm')!);
    expect(archiveMealPlan).toHaveBeenCalledTimes(2);
  });

  it('one Add fills the picked days, says so, and Undo takes all of them back', async () => {
    await mount(base({ items: [{ ...item, name: 'Oats' }] }), []);
    await click(q('cell-2-Dinner')!);
    await click(q('day-chip-3')!);
    await click([...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Quick line')!);
    await type(q('line-name')!, 'Coffee');
    await type(q('line-kcal')!, '60');
    await click(q('line-add')!);
    expect(q('cell-2-Dinner')!.textContent).toContain('Coffee');
    expect(q('cell-3-Dinner')!.textContent).toContain('Coffee');
    const toast = () => document.querySelector<HTMLElement>('[data-testid="undo-toast"]');
    expect(toast()!.textContent).toContain('Coffee added to dinner, Tue, Wed');
    await click(toast()!.querySelector('button')!);
    expect(q('cell-2-Dinner')!.textContent).not.toContain('Coffee');
    expect(q('cell-3-Dinner')!.textContent).not.toContain('Coffee');
    expect(q('cell-1-Lunch')!.textContent).toContain('Oats');
  });

  it('a swap clears the earlier Undo, so it cannot delete the replacement', async () => {
    await mount(base({ items: [] }), []);
    const quick = async (name: string) => {
      await click([...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === 'Quick line')!);
      await type(q('line-name')!, name);
      await type(q('line-kcal')!, '60');
      await click(q('line-add')!);
    };
    await click(q('cell-2-Dinner')!);
    await quick('Coffee');
    await click(q('swap-item-in-panel') ?? [...q('add-panel')!.querySelectorAll('button')].find((b) => b.textContent === 'Swap')!);
    await quick('Tea');
    expect(q('cell-2-Dinner')!.textContent).toContain('Tea');
    expect(document.querySelector('[data-testid="undo-toast"]')).toBeNull();
  });
});
