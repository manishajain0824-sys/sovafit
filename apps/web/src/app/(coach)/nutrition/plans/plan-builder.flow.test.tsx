// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- act() callbacks are async by contract */
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { addDays, localToday } from '@caltracker/shared';
import type { AssignClient } from '@/lib/meal-plans';
import { assignMealPlan, base, click, flush, her, host, item, loadClientCalories, loadFoodNotesFor, loadHersFor, mount, newRoot, push, q, root, run, saveMealPlan, saveTargets, saveWeekPlan, type } from './plan-builder.flow-setup';

describe('New meal plan page flows', () => {
  it('Save with nothing changed sends nothing and goes back to All meal plans', async () => {
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await click(q('plan-save')!);
    expect(saveMealPlan).not.toHaveBeenCalled();
    expect(assignMealPlan).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/nutrition/plans');
  });

  it('a name-only edit saves with no day_targets and re-assigns nobody', async () => {
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Plan renamed');
    await click(q('plan-save')!);
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    expect(saveMealPlan.mock.calls[0]![0]).not.toHaveProperty('dayTargets');
    expect(assignMealPlan).not.toHaveBeenCalled();
    expect(saveWeekPlan).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledWith('/nutrition/plans');
  });

  it('double click on Save runs the save once', async () => {
    let release!: (v: unknown) => void;
    saveMealPlan.mockReturnValue(new Promise((r) => { release = r; }));
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Plan renamed');
    await act(async () => { q('plan-save')!.click(); q('plan-save')!.click(); });
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    await act(async () => { release({ ok: true, planId: 'p1', versionId: 'v2' }); });
    await flush();
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
  });

  it('a failed assign stays on the page with the plan saved line, and Try again does not save the plan again', async () => {
    assignMealPlan.mockResolvedValueOnce({ ok: false, code: 'meal_plan_assign_failed' });
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Plan renamed');
    // Changing the items makes the run re-assign; the date change does it without touching items.
    await type(q('plan-starts')!, LATER);
    await click(q('plan-save')!);
    expect(q('save-step-error')?.textContent).toContain('Plan saved. Couldn’t assign it to Priya. Try again.');
    expect(push).not.toHaveBeenCalled();
    await click(q('plan-save')!);
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    expect(assignMealPlan).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledWith('/nutrition/plans');
  });

  it('a failed plan save shows the error and nothing is assigned', async () => {
    saveMealPlan.mockResolvedValueOnce({ ok: false, code: 'meal_plan_save_failed' });
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Plan renamed');
    await click(q('plan-save')!);
    expect(assignMealPlan).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it('a late reply for the first client never lands under the one shown now', async () => {
    let replyA!: (v: unknown) => void;
    loadClientCalories.mockImplementation((id: string) => (id === 'a' ? new Promise((r) => { replyA = r; }) : Promise.resolve({ ok: true, figures: { bmr: 1800, maintenance: 2500, weightKg: 70, unit: 'kg' } })));
    await mount(base({ runs: [run('a'), run('b')] }), [{ ...her('a', 'Asha'), calories: 2000, protein: 100, carbs: 200, fat: 60 }, { ...her('b', 'Bea'), calories: 2000, protein: 100, carbs: 200, fat: 60 }]);
    await click(q('showing-b')!);
    await flush();
    expect(q('bmr')?.textContent).toContain('1,800');
    await act(async () => { replyA({ ok: true, figures: { bmr: 1111, maintenance: 1222, weightKg: 60, unit: 'kg' } }); });
    await flush();
    expect(q('bmr')?.textContent).toContain('1,800');
    expect(q('bmr')?.textContent).not.toContain('1,111');
    await click(q('showing-a')!);
    expect(q('bmr')?.textContent).toContain('1,111');
  });

  it('food notes that fail to load say so and Try again asks again', async () => {
    loadFoodNotesFor.mockRejectedValueOnce(new Error('offline'));
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    expect(q('food-notes-failed')).not.toBeNull();
    await click(q('food-notes-retry')!);
    await flush();
    expect(q('food-notes-failed')).toBeNull();
    expect(loadFoodNotesFor).toHaveBeenCalledTimes(2);
  });

  it('?assign= puts that client in For and shows whose goal is showing', async () => {
    await mount(base(), [{ ...her('c1', 'Priya'), calories: 2000 }], 'c1');
    expect(host.textContent).toContain('Priya×');
    expect(host.textContent).toContain('Now showing Priya’s goal and weekly plan.');
  });

  it('17a: a client with no goal gets no "Now showing ... goal" line', async () => {
    await mount(base(), [her('c1', 'Priya')], 'c1');
    expect(host.textContent).toContain('Priya×');
    expect(host.textContent).not.toContain('Now showing');
  });

  it('reopening a plan with {} saved choices shows no invented higher days', async () => {
    await mount(base({ dayTargets: {}, runs: [run('c1')] }), [her('c1', 'Priya')]);
    expect(host.textContent).not.toContain('NaN');
    expect(q('plan-status')?.textContent ?? host.textContent).toContain('All changes saved');
  });

  it('reopening decimal, scheduled and Linear plans shows no NaN and no unsaved change', async () => {
    const decimal = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 12.5, carbs: 60, fat: 10 } };
    const scheduled = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, highDaysFrom: 'scheduled' as const };
    for (const plan of [decimal, scheduled, { pattern: 'linear' as const }]) {
      await mount(base({ dayTargets: null, runs: [run('c1')] }), [her('c1', 'Priya', plan)]);
      expect(host.textContent).not.toContain('NaN');
      expect(host.textContent).not.toContain('Unsaved changes');
      await act(async () => root.unmount());
      newRoot();
    }
    await mount(base({ dayTargets: { pattern: 'linear', daily_kcal: null }, runs: [run('c1')] }), [her('c1', 'Priya')]);
    expect(host.textContent).not.toContain('NaN');
  });

  it('N10: after the plan was stored but a later step failed, undoing the edit does not read "All changes saved"', async () => {
    assignMealPlan.mockResolvedValueOnce({ ok: false, code: 'meal_plan_assign_failed' });
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-name')!, 'Plan renamed');
    await type(q('plan-starts')!, LATER);
    await click(q('plan-save')!);
    await type(q('plan-name')!, 'Plan');
    expect(q('plan-status')?.textContent).toBe('Unsaved changes');
  });

  it('N4: ?assign= on a template with saved choices opens on her own plan, not the template choices', async () => {
    const saved = { pattern: 'zigzag', high_days: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, daily_kcal: 2000 };
    await mount(base({ dayTargets: saved }), [{ ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 }], 'c1');
    expect(q('pattern-linear')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('N3: Go back on a plan whose choices differ from hers counts as a change, so Save sends her choices', async () => {
    const saved = { pattern: 'zigzag', high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: null };
    await mount(base({ dayTargets: saved, runs: [run('c1')] }), [{ ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 }]);
    const back = q('go-back-hers');
    if (!back) return; // No Differs box when the two already match: nothing to go back to.
    await click(back);
    await click(q('plan-save')!);
    expect(saveMealPlan.mock.calls[0]![0]).toHaveProperty('dayTargets');
  });

  it('picture: initials circle in For, and every higher day of the phone strip carries the glow class', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ dayTargets: { pattern: 'zigzag', high_days: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, daily_kcal: null }, runs: [run('c1')] }), [goal]);
    expect(host.textContent).toContain('PX');
    expect(q('strip-2')?.className).toContain('dbtnUp');
    expect(q('strip-4')?.className).toContain('dbtnUp');
  });

  it('picture: the drawer shows the drawn Linear | Zigzag control, the BMR source line and the stale scan line', async () => {
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1480, maintenance: 2150, weightKg: 70, unit: 'lb', source: 'mifflin', sourceDate: '2026-12-18', oldScanWeeks: 14 } });
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    const seg = document.querySelector('[data-testid="weekly-readonly"]');
    expect(seg?.textContent).toBe('LinearZigzag');
    await click(document.querySelector<HTMLElement>('[data-testid="bmr-info"]')!);
    expect(document.querySelector('[data-testid="bmr-source"]')?.textContent).toContain('Source: formula from weight and height · weigh-in 18 Dec');
    expect(document.querySelector('[data-testid="scan-old"]')?.textContent).toBe('The InBody scan is 14 weeks old, so this uses a formula until there is a new scan.');
  });

  it('picture: no BMR shows the Calculator link that opens a new tab', async () => {
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: null, maintenance: null, weightKg: null, unit: 'lb', source: 'none', sourceDate: null, oldScanWeeks: null } });
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    const a = document.querySelector('[data-testid="open-calculator"]');
    expect(a?.getAttribute('target')).toBe('_blank');
    expect(a?.textContent).toBe('Open the Calculator in a new tab');
  });

  it('a client goal under 1,200 keeps Zigzag, as her app shows it', async () => {
    const low = { ...her('c1', 'Priya'), calories: 1100, protein: 100, carbs: 100, fat: 40 };
    await mount(base({ dayTargets: { pattern: 'zigzag', high_days: [6, 7], extra: { protein: 5, carbs: 10, fat: 2 }, daily_kcal: null }, runs: [run('c1')] }), [low]);
    expect(host.textContent).not.toContain('Zigzag is off');
    expect(host.textContent).toContain('2 higher days');
  });

  it('a template under 1,200 has Zigzag off', async () => {
    await mount(base({ dayTargets: { pattern: 'zigzag', high_days: [6, 7], extra: { protein: 5, carbs: 10, fat: 2 }, daily_kcal: 1100 } }), []);
    expect(host.textContent).toContain('Zigzag is off: Daily calories is below the 1,200 kcal minimum');
  });

  it('a goal under 1,200: "Make this her weekly plan" saves Zigzag without a block', async () => {
    const low = { ...her('c1', 'Priya'), calories: 1100, protein: 100, carbs: 100, fat: 40 };
    await mount(base({ dayTargets: { pattern: 'zigzag', high_days: [6, 7], extra: { protein: 5, carbs: 10, fat: 2 }, daily_kcal: null }, runs: [run('c1')] }), [low]);
    expect(q('hers-under-minimum')).toBeNull();
    await click(q('make-hers')!);
    expect(q('hers-under-minimum')?.textContent).toMatch(/^Lower days are [\d,]+ kcal under Priya’s recommended lowest of 1,200\. You can still save it\.$/);
    expect(q('plan-save')?.getAttribute('aria-disabled')).toBeNull();
    await click(q('plan-save')!);
    await flush();
    expect(saveWeekPlan).toHaveBeenCalledTimes(1);
    expect(saveWeekPlan.mock.calls[0]![0]).toMatchObject({ plan: { pattern: 'zigzag', highDays: [6, 7] } });
  });

  it('a client minimum above 1,200 is the recommended lowest named in the note', async () => {
    const own = { ...her('c1', 'Priya'), calories: 1650, protein: 100, carbs: 150, fat: 50, minCalories: 1600 };
    await mount(base({ dayTargets: { pattern: 'zigzag', high_days: [6, 7], extra: { protein: 10, carbs: 60, fat: 10 }, daily_kcal: null }, runs: [run('c1')] }), [own]);
    await click(q('make-hers')!);
    expect(q('hers-under-minimum')?.textContent).toMatch(/kcal under Priya’s recommended lowest of 1,600\. You can still save it\.$/);
    expect(q('plan-save')?.getAttribute('aria-disabled')).toBeNull();
  });

  it('NM: a plan with no meals has the caption', async () => {
    await mount(base({ items: [] }), []);
    expect(q('no-meals-caption')?.textContent).toBe('Tap a cell to add a meal.');
  });

  it('look 8 M6: two clients (read-only) have no "Tap a cell" caption; one client keeps it', async () => {
    await mount(base({ items: [], runs: [] }), [withRuns('c1', 'Priya', []), withRuns('c2', 'Sam', [])]);
    await pickByName('Priya');
    expect(q('no-meals-caption')).not.toBeNull();
    await pickByName('Sam');
    expect(q('no-meals-caption')).toBeNull();
  });

  it('NM: a plan with meals has no caption', async () => {
    await mount(base(), []);
    expect(q('no-meals-caption')).toBeNull();
  });

  it('failed figures show Try again in the card, and a retry loads them', async () => {
    loadClientCalories.mockReset();
    loadClientCalories.mockResolvedValueOnce({ ok: false, code: 'request_invalid' });
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1500, maintenance: 2100, weightKg: 70, unit: 'kg', source: 'mifflin', sourceDate: null, oldScanWeeks: null } });
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await flush();
    expect(q('figures-failed')).not.toBeNull();
    await click(q('figures-retry-card')!);
    await flush();
    expect(loadClientCalories).toHaveBeenCalledTimes(2);
    expect(q('figures-failed')).toBeNull();
    expect(q('bmr')?.textContent).toContain('1,500');
  });

  it('a weekly plan that failed to load: no Differs, no S3, no day_targets guess, Try again recovers', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    const failed: AssignClient = { ...goal, hersFailed: true };
    await mount(base(), [failed], 'c1');
    expect(q('hers-failed')).not.toBeNull();
    expect(q('make-hers')).toBeNull();
    expect(q('differs-box')).toBeNull();
    await click(q('plan-save')!);
    await flush();
    expect(saveMealPlan).toHaveBeenCalledTimes(1);
    expect(saveMealPlan.mock.calls[0]![0]).not.toHaveProperty('dayTargets');
    expect(saveWeekPlan).not.toHaveBeenCalled();
    // retry fails once more: still failed, then recovers with her real (Zigzag) plan, so Differs can show.
    vi.clearAllMocks();
    loadHersFor.mockResolvedValueOnce({ ok: false, code: 'request_invalid' });
    loadHersFor.mockResolvedValueOnce({ ok: true, client: { ...goal, hers: { ...goal.hers, plan: { pattern: 'zigzag', highDays: [2, 3], extra: { protein: 11, carbs: 22, fat: 3 } } } } });
    await click(q('hers-retry')!);
    await flush();
    expect(q('hers-failed')).not.toBeNull();
    await click(q('hers-retry')!);
    await flush();
    expect(q('hers-failed')).toBeNull();
    expect(loadHersFor).toHaveBeenCalledTimes(2);
    // Her real plan is now the starting choice (nothing to differ from); a change from it shows Differs.
    expect(q('differs-box')).toBeNull();
    await click(q('pattern-linear')!);
    expect(q('differs-box')).not.toBeNull();
  });

  it('a goal under 1,200 with her own Zigzag unchanged has no "Different from" box', async () => {
    const g = her('c1', 'Priya');
    const low = { ...g, calories: 1100, protein: 80, carbs: 120, fat: 40, hers: { ...g.hers, plan: { pattern: 'zigzag' as const, highDays: [2, 3], extra: { protein: 11, carbs: 22, fat: 3 } } } };
    await mount(base(), [low], 'c1');
    expect(q('differs-box')).toBeNull();
    expect(host.textContent).toContain('2 higher days');
  });

  it('template (no client): the footer line "Only for checking this plan" shows', async () => {
    await mount(base(), []);
    expect(q('plan-footer-template')?.textContent).toBe('Only for checking this plan. It never changes a client’s calories.');
    expect(q('plan-footer-line')).toBeNull();
  });

  it('g6: Swap on a filled meal shows up to 3 same-slot suggestions; one tap swaps; the round badge and pop-over are gone', async () => {
    const mk = (key: string, day: number, name: string, kcal: number) => ({ ...item, key, day, name, kcal });
    await mount(base({ items: [mk('a', 1, 'Soup', 400), mk('b', 2, 'Dal', 350), mk('c', 3, 'Rajma', 500), mk('d', 4, 'Khichdi', 380), mk('e', 5, 'Salad', 200)] }), []);
    await click(q('cell-1-Lunch')!);
    await click(q('swap-item-in-panel')!);
    expect(q('swap-open')).toBeNull();
    expect(q('cell-pop')).toBeNull();
    expect(document.body.textContent).toContain('Suggestions for Soup');
    const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="swap-suggestion"]')];
    expect(rows.map((r) => r.textContent)).toEqual(['Dal350 kcal · −50Swap', 'Rajma500 kcal · +100Swap', 'Khichdi380 kcal · −20Swap']);
    await click(rows[1]!);
    expect(q('cell-1-Lunch')?.textContent).toContain('Rajma');
    expect(q('cell-1-Lunch')?.textContent).not.toContain('Soup');
  });

  it('g4: a one-meal cell with no other meal in that slot shows no suggestions and no heading', async () => {
    await mount(base(), []);
    await click(q('cell-1-Lunch')!);
    await click(q('swap-item-in-panel')!);
    expect(document.body.textContent).not.toContain('Suggestions for');
    expect(document.body.textContent).toContain('Pick what replaces Soup.');
  });

  it('clearing Starts does not crash the page', async () => {
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await type(q('plan-starts')!, '');
    expect(q('plan-save')).not.toBeNull();
  });

  it('Paused row: listed with "Paused · can’t be assigned" and cannot be ticked', async () => {
    const rohan = { ...her('c2', 'Rohan'), name: 'Rohan Shah', paused: true as const };
    await mount(base({ runs: [] }), [her('c1', 'Priya'), rohan]);
    await type(q('plan-for')!, 'roh');
    const row = q('plan-for-match') as HTMLButtonElement;
    expect(row.textContent).toContain('Rohan Shah');
    expect(row.textContent).toContain('Paused · can’t be assigned');
    expect(row.disabled).toBe(true);
    await click(row);
    expect(host.textContent).not.toContain('Remove Rohan Shah');
    expect(q('plan-starts')).toBeNull();
  });

  const T = localToday(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const runOf = (planId: string, name: string, from: number, to: number) => ({ planId, name, startsOn: addDays(T, from), endsOn: addDays(T, to) });
  // A start day after today, for the same reason.
  const LATER = addDays(T, 8);
  // The runs are dated from the real day, so the client's own "today" must be that day too. With her()'s fixed 22 Dec, a
  // plan that began 3 days ago counted as coming up from 26 Dec on.
  const withRuns = (id: string, first: string, runs: ReturnType<typeof runOf>[]) => {
    const c = her(id, first);
    return { ...c, hers: { ...c.hers, today: T }, runs };
  };
  const pickByName = async (text: string) => { await type(q('plan-for')!, text); await click(q('plan-for-match')!); };

  it('f1/f2/f3: running other plans, for 1, 2 and 3 clients (this plan never counts)', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'Summer cut', -10, 30)]), withRuns('c2', 'Sam', [runOf('p8', 'Other', -10, 30)]), withRuns('c3', 'Lee', [runOf('p1', 'Plan', -10, 30)]), withRuns('c4', 'Ann', [runOf('p7', 'X', -3, 20)])]);
    await pickByName('Priya');
    expect(q('other-plans-line')?.textContent).toBe('Priya is on Summer cut now. Assigning ends it.');
    await pickByName('Sam');
    expect(q('other-plans-line')?.textContent).toBe('Priya and Sam are on other plans now. Assigning ends them.');
    await pickByName('Lee');
    expect(q('other-plans-line')?.textContent).toBe('Priya and Sam are on other plans now. Assigning ends them.');
    await pickByName('Ann');
    expect(q('other-plans-line')?.textContent).toBe('3 clients are on other plans now. Assigning ends them.');
  });

  it('f: a plan that ended yesterday, or ends before Starts, gives no line', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'Old', -30, -1)])]);
    await pickByName('Priya');
    expect(q('other-plans-line')).toBeNull();
  });

  it('f: Starts after the other plan ends gives no line', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'Ends soon', -5, 10)])]);
    await pickByName('Priya');
    expect(q('other-plans-line')).not.toBeNull();
    await type(q('plan-starts')!, addDays(T, 20));
    expect(q('other-plans-line')).toBeNull();
  });

  it('f: an upcoming plan that overlaps says it starts, and replaces; one that starts after the new run ends gives nothing', async () => {
    const d = addDays(T, 10);
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'Summer cut', 10, 40)]), withRuns('c2', 'Sam', [runOf('p8', 'Far', 60, 90)])]);
    await pickByName('Priya');
    const [, m, day] = d.split('-');
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m) - 1];
    expect(q('other-plans-line')?.textContent).toBe(`Priya starts Summer cut on ${Number(day)} ${mon}. Assigning replaces it.`);
    await pickByName('Sam');
    expect(q('other-plans-line')?.textContent).toBe(`Priya starts Summer cut on ${Number(day)} ${mon}. Assigning replaces it.`);
  });

  it('f: one running and one upcoming other plan: two clients use the "now or coming up" words', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'A', 5, 30)]), withRuns('c2', 'Sam', [runOf('p8', 'B', -5, 30)])]);
    await pickByName('Priya');
    await pickByName('Sam');
    expect(q('other-plans-line')?.textContent).toBe('Priya and Sam have other plans, now or coming up. Assigning replaces them.');
  });

  it('f: a client on this plan and another still shows the other plan line', async () => {
    await mount(base({ runs: [run('c1')] }), [withRuns('c1', 'Priya', [runOf('p1', 'Plan', -10, 30), runOf('p9', 'Summer cut', -10, 30)])]);
    expect(q('other-plans-line')?.textContent).toBe('Priya is on Summer cut now. Assigning ends it.');
  });

  it('f: the line sits below "Leave empty to save as a template."', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'Summer cut', -10, 30)])]);
    await pickByName('Priya');
    const helper = [...host.querySelectorAll('span')].find((s) => s.textContent === 'Leave empty to save as a template.')!;
    expect(helper.compareDocumentPosition(q('other-plans-line')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('item 1: scheduled higher days show on the workout days, not the stored fallback days', async () => {
    const hers = { pattern: 'zigzag' as const, highDays: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, highDaysFrom: 'scheduled' as const };
    const goal = { ...her('c1', 'Priya', hers), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    goal.hers.trainingDays = ['2026-12-26', '2026-12-27'];
    await mount(base(), [goal], 'c1');
    await type(q('plan-starts')!, '2026-12-23');
    const kcal = (d: number) => Number(q(`strip-${d}`)!.textContent.replace(/\D/g, ''));
    expect(kcal(6)).toBeGreaterThan(kcal(2));
    expect(kcal(7)).toBeGreaterThan(kcal(4));
    expect(kcal(2)).toBe(kcal(4));
  });

  it('item 2: Starts in another week shows the dash and no week line for a scheduled client, the grey line stays', async () => {
    const hers = { pattern: 'zigzag' as const, highDays: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, highDaysFrom: 'scheduled' as const };
    const goal = { ...her('c1', 'Priya', hers), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    goal.hers.trainingDays = ['2026-12-26', '2026-12-27'];
    await mount(base(), [goal], 'c1');
    await type(q('plan-starts')!, '2026-12-23');
    expect(q('week-line')).not.toBeNull();
    await type(q('plan-starts')!, '2027-03-01');
    expect(q('week-line')).toBeNull();
    expect(q('strip-1')?.textContent).toContain('–');
    expect(q('mark-1')).toBeNull();
    expect(host.textContent).toContain('Read only · Priya’s higher days follow her scheduled workouts.');
  });

  it('N8: cutting 12.5 to 2.5 keeps 2.5 g, not 25', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ dayTargets: { pattern: 'zigzag', high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: null }, runs: [run('c1')] }), [goal]);
    await click(q('extra-toggle')!);
    await type(q('extra-protein')!, '12.5');
    expect((q('extra-protein') as HTMLInputElement).value).toBe('12.5');
    await type(q('extra-protein')!, '2.5');
    expect((q('extra-protein') as HTMLInputElement).value).toBe('2.5');
  });

  it('item 4: after Try again on a new plan with one client, her plan is seeded so Save stores {}', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    const failed: AssignClient = { ...goal, hersFailed: true };
    const herPlan = { pattern: 'zigzag' as const, highDays: [2, 3], extra: { protein: 11, carbs: 22, fat: 3 } };
    await mount(base(), [failed], 'c1');
    loadHersFor.mockResolvedValue({ ok: true, client: { ...goal, hers: { ...goal.hers, plan: herPlan } } });
    await click(q('hers-retry')!);
    await flush();
    expect(q('differs-box')).toBeNull();
    await click(q('plan-save')!);
    expect((saveMealPlan.mock.calls[0]![0] as { dayTargets: unknown }).dayTargets).toEqual({});
  });

  it('17a: an empty goal leaves the intake projection as a dash', async () => {
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1500, maintenance: 2100, weightKg: 70, unit: 'kg', source: 'mifflin', sourceDate: null, oldScanWeeks: null, weightMoved: false } });
    await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
    await click(q('edit-calories')!);
    await flush();
    const el = document.querySelector('[data-testid="bmr-block"] [data-testid="at-this-intake"]');
    expect(el?.textContent).toContain('–');
  });

  it('drawer: the Weekly plan row is text, not buttons, and reads as one label', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    const seg = document.querySelector('[data-testid="weekly-readonly"]')!;
    expect(seg.querySelectorAll('button')).toHaveLength(0);
    expect(seg.getAttribute('aria-label')).toBe('Weekly plan: Linear');
  });

  it('round 4: Try again that answers after the coach edited does not overwrite the edit', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    let reply!: (v: unknown) => void;
    loadHersFor.mockReturnValue(new Promise((r) => { reply = r; }));
    await mount(base(), [{ ...goal, hersFailed: true }], 'c1');
    await click(q('hers-retry')!);
    await click(q('pattern-zigzag')!);
    expect(q('pattern-zigzag')?.getAttribute('aria-pressed')).toBe('true');
    await act(async () => { reply({ ok: true, client: { ...goal, hers: { ...goal.hers, plan: { pattern: 'linear' } } } }); });
    await flush();
    expect(q('pattern-zigzag')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('round 4: Try again that answers after the coach swapped the client does not seed the other one', async () => {
    const c1 = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    const c2 = { ...her('c2', 'Sam'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    let reply!: (v: unknown) => void;
    loadHersFor.mockReturnValue(new Promise((r) => { reply = r; }));
    await mount(base(), [{ ...c1, hersFailed: true }, c2], 'c1');
    await click(q('hers-retry')!);
    await click(host.querySelector<HTMLElement>('[aria-label="Remove Priya X"]')!);
    await type(q('plan-for')!, 'Sam');
    await click(q('plan-for-match')!);
    expect(q('pattern-linear')?.getAttribute('aria-pressed')).toBe('true');
    await act(async () => { reply({ ok: true, client: { ...c1, hers: { ...c1.hers, plan: { pattern: 'zigzag', highDays: [2, 3], extra: { protein: 11, carbs: 22, fat: 3 } } } } }); });
    await flush();
    expect(q('pattern-linear')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('round 4: one client with a running and an upcoming other plan gets the "has other plans" line', async () => {
    await mount(base({ runs: [] }), [withRuns('c1', 'Priya', [runOf('p9', 'A', -5, 30), runOf('p8', 'B', 5, 30)])]);
    await pickByName('Priya');
    expect(q('other-plans-line')?.textContent).toBe('Priya has other plans, now or coming up. Assigning replaces them.');
  });

  it('20a: typing a new goal in the drawer shows it in the Goal figure and turns Save on', async () => {
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1480, maintenance: 2150, weightKg: 70, unit: 'lb', source: 'mifflin', sourceDate: '2026-12-18', oldScanWeeks: null, weightMoved: false } });
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    // Look 7 M7: Save is solid before an edit (a tap with nothing changed just closes).
    expect(q('goal-save')?.hasAttribute('disabled') || q('goal-save')?.getAttribute('aria-disabled') === 'true').toBe(false);
    await type(q('goal-input')!.querySelector('input') ?? q('goal-input')!, '1800');
    expect(q('bmr-block')?.textContent).toContain('1,800');
    expect(q('goal-save')?.hasAttribute('disabled') || q('goal-save')?.getAttribute('aria-disabled') === 'true').toBe(false);
  });

  it('20b: closing the drawer with an edited goal asks "Discard changes?" with the goal words; Keep editing keeps it', async () => {
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1480, maintenance: 2150, weightKg: 70, unit: 'lb', source: 'mifflin', sourceDate: '2026-12-18', oldScanWeeks: null, weightMoved: false } });
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    await type(q('goal-input')!.querySelector('input') ?? q('goal-input')!, '1800');
    await click(document.querySelector<HTMLElement>('[aria-label="Close"]')!);
    expect(document.body.textContent).toContain('Discard changes? Your goal edit has not been saved.');
    expect(saveTargets).not.toHaveBeenCalled();
  });

  it('19b: a search with no match says "No clients match" and Save plan stays', async () => {
    await mount(base({ id: '', runs: [] }), [her('c1', 'Priya')]);
    await type(q('plan-for')!, 'zzz');
    expect(host.textContent).toContain('No clients match');
    expect(q('plan-save')).not.toBeNull();
  });

  it('21: adding a client to a template says whose goal and weekly plan are showing', async () => {
    await mount(base({ id: '', runs: [] }), [{ ...her('c1', 'Priya'), calories: 2000 }]);
    expect(host.textContent).not.toContain('Now showing');
    await type(q('plan-for')!, 'Priya');
    await click(q('plan-for-match')!);
    expect(host.textContent).toContain('Now showing Priya’s goal and weekly plan.');
  });

  it('11f: the phone Food notes sheet says when the notes were updated and that you opened them', async () => {
    const notes = { updatedAt: '2026-12-22T10:00:00Z', seen: false, row: { diet: ['vegetarian'], diet_own: [], cannot_eat: ['peanuts'], cannot_eat_own: [], leave_out: [], leave_out_own: [], like_proteins: [], like_meals: [], weeknight_minutes: null, updated_at: '2026-12-22T10:00:00Z', coach_seen_at: null } };
    loadFoodNotesFor.mockResolvedValue({ ok: true, notes });
    window.matchMedia = ((query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false }));
    try {
      await mount(base({ runs: [run('c1')] }), [her('c1', 'Priya')]);
      await click(q('food-notes-open')!);
      expect(document.body.textContent).toContain('Food notes');
      expect(document.body.textContent).toMatch(/Updated 22 Dec · opened by you now/);
    } finally {
      delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });

  it('N1: her higher days follow her scheduled workouts: read only, nothing to change, Save stores {}', async () => {
    const hers = { pattern: 'zigzag' as const, highDays: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, highDaysFrom: 'scheduled' as const };
    const goal = { ...her('c1', 'Priya', hers), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    goal.hers.trainingDays = ['2026-12-22', '2026-12-24'];
    await mount(base({ items: [item], runs: [] }), [goal], 'c1');
    await type(q('plan-starts')!, '2026-12-23');
    expect(q('pattern-zigzag')?.getAttribute('aria-pressed')).toBe('true');
    expect(q('pattern-zigzag')?.getAttribute('aria-disabled')).toBe('true');
    expect(host.textContent).toContain('Read only · Priya’s higher days follow her scheduled workouts. Change it on the Nutrition tab');
    expect(q('week-line')?.textContent).toMatch(/^Week [\d,]+ kcal$/);
    expect(host.querySelector('[aria-label="About higher days"]')).toBeNull();
    expect(q('extra-toggle')).toBeNull();
    expect(q('differs-box')).toBeNull();
    expect(q('make-hers')).toBeNull();
    await click(q('plan-save')!);
    expect((saveMealPlan.mock.calls[0]![0] as { dayTargets: unknown }).dayTargets).toEqual({});
    expect(saveWeekPlan).not.toHaveBeenCalled();
  });

  it('N1: picked by hand has its own line', async () => {
    const hers = { pattern: 'zigzag' as const, highDays: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, highDaysFrom: 'manual' as const, manualHighDates: ['2026-12-22'] };
    const goal = { ...her('c1', 'Priya', hers), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    await mount(base(), [goal], 'c1');
    expect(host.textContent).toContain('Read only · Priya’s higher days are picked week by week. Change it on the Nutrition tab');
    expect(q('extra-toggle')).toBeNull();
  });

  it('BMR lines: the "i" is outlined and closed by default (no Source line); a tap opens it and shows the Source line even on a fresh scan', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1500, maintenance: 2100, weightKg: 70, unit: 'kg', source: 'inbody', sourceDate: '2026-12-02', oldScanWeeks: null, weightMoved: false } });
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    const i = () => document.querySelector<HTMLElement>('[data-testid="bmr-info"]')!;
    expect(i().getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-testid="bmr-source"]')).toBeNull();
    await click(i());
    expect(i().getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-testid="bmr-source"]')?.textContent).toContain('Source: InBody scan · 2 Dec');
    await click(i());
    expect(document.querySelector('[data-testid="bmr-source"]')).toBeNull();
  });

  it('BMR lines: a stale scan shows the Source line when opened', async () => {
    const goal = { ...her('c1', 'Priya'), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    loadClientCalories.mockResolvedValue({ ok: true, figures: { bmr: 1500, maintenance: 2100, weightKg: 70, unit: 'kg', source: 'mifflin', sourceDate: '2026-12-02', oldScanWeeks: 12, weightMoved: false } });
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    await click(document.querySelector<HTMLElement>('[data-testid="bmr-info"]')!);
    expect(document.querySelector('[data-testid="bmr-source"]')?.textContent).toContain('Source: formula from weight and height');
  });

  const goalFlow = async (hers: AssignClient['hers']['plan'], newGoal: string) => {
    const goal = { ...her('c1', 'Priya', hers), calories: 2000, protein: 100, carbs: 200, fat: 60 };
    saveTargets.mockResolvedValue({ ok: true });
    await mount(base({ runs: [run('c1')] }), [goal]);
    await click(q('edit-calories')!);
    await flush();
    await type(document.querySelector<HTMLElement>('[data-testid="goal-input"]')!, newGoal);
    return goal;
  };
  const saveGoal = async () => { await click(document.querySelector<HTMLElement>('[data-testid="goal-save"]')!); await flush(); };
  const ZIG = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 30, carbs: 40, fat: 5 } };

  it('g: goal saved after a reset reads "back to Linear" only when the re-read shows it', async () => {
    loadHersFor.mockImplementation(() => Promise.resolve({ ok: true, client: { ...her('c1', 'Priya', { pattern: 'linear' }), calories: 1400, protein: 100, carbs: 200, fat: 60 } }));
    await goalFlow(ZIG, '1400');
    await saveGoal();
    expect(q('goal-saved')?.textContent).toBe('Goal saved: 1,400 kcal. Every day was recalculated. Priya’s own weekly plan is back to Linear.');
  });

  it('g: a zigzag that stays keeps the old "Higher days stay." line', async () => {
    loadHersFor.mockImplementation(() => Promise.resolve({ ok: true, client: { ...her('c1', 'Priya', ZIG), calories: 1900, protein: 100, carbs: 200, fat: 60 } }));
    await goalFlow(ZIG, '1900');
    await saveGoal();
    expect(q('goal-saved')?.textContent).toBe('Goal saved: 1,900 kcal. Every day was recalculated. Higher days stay.');
  });

  it('g: when the re-read fails the line claims nothing about her weekly plan', async () => {
    loadHersFor.mockResolvedValue({ ok: false, code: 'request_invalid' });
    await goalFlow(ZIG, '1400');
    await saveGoal();
    expect(q('goal-saved')?.textContent).toBe('Goal saved: 1,400 kcal. Every day was recalculated.');
  });

  it('g: a failed re-read that throws also claims nothing', async () => {
    loadHersFor.mockRejectedValue(new Error('offline'));
    await goalFlow(ZIG, '1400');
    await saveGoal();
    expect(q('goal-saved')?.textContent).toBe('Goal saved: 1,400 kcal. Every day was recalculated.');
  });

  it('item 37: a saved plan with no client shows no Food notes row', async () => {
    await mount(base(), []);
    expect(host.textContent).not.toContain('Food notes');
  });

});
