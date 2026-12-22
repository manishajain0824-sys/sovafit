// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const saveDays = vi.fn<(input: unknown) => Promise<unknown>>();
const savePlan = vi.fn<(input: unknown) => Promise<unknown>>();
vi.mock('../../../automations/actions', () => ({ saveAutomation: vi.fn() }));
vi.mock('./week-plan-actions', () => ({ saveWeekPlan: (i: unknown) => savePlan(i), saveWeekPlanDays: (i: unknown) => saveDays(i) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/page-refresh', () => ({ useAfterAction: () => () => Promise.resolve() }));

import type { WeekPlanRow } from '@/lib/week-plan-editor';
import { WeekPlanEditor } from './week-plan-editor';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const CLIENT = '11111111-1111-4111-8111-111111111111';
const base = { calories: 2060, protein: 185, carbs: 195, fat: 60 };
// Zigzag, Fri-Sun higher: 4 x 1,812/1,813 and 3 x 2,390 = 14,420 (the pictured week).
const plan: WeekPlanRow = {
  id: 'p1', effectiveFrom: '2026-12-07', pattern: 'zigzag', highDays: [5, 6, 7], highDaysFrom: 'weekdays', manualHighDates: [],
  extra: { protein: 0, carbs: 60, fat: 10 }, train: null, rest: null, trainingTarget: null, restTarget: null, dayOverrides: null,
  hintsOn: false, positiveOn: true, note: '', createdAt: '2026-12-07T08:00:00Z', byName: 'Coach',
};
const week = { today: '2026-12-21', monday: '2026-12-21', workouts: [] } as const;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  saveDays.mockReset();
  saveDays.mockResolvedValue({ ok: true, id: 'x' });
  savePlan.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <WeekPlanEditor clientId={CLIENT} firstName="Parv" base={base} minCalories={1750} plans={[plan]} week={{ ...week, workouts: [...week.workouts] }} reminder={{ enabled: false, push: false, wording: null }} />,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const tiles = () => [...host.querySelectorAll<HTMLElement>('[data-week-preview] > *')];
const tileKcal = () => tiles().map((t) => t.querySelector('b:last-of-type')?.textContent);
const type = (el: HTMLInputElement, v: string) => {
  // React tracks the value setter: use the native one so the input event is seen.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set as (this: HTMLInputElement, v: string) => void;
  act(() => {
    set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const sheetInput = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;

describe('Weekly Plan page', () => {
  it('shows the three cards, the macro shares and the week as drawn, with no Same weekdays / Pick days controls', () => {
    const t = host.textContent ?? '';
    expect(t).toContain('Weekly Nutrition Distribution');
    expect(t).toContain('Client Communication');
    expect(t).toContain('Weekly Preview');
    expect(t).toContain('P 185 g(36%)');
    expect(t).toContain('3 higher · 4 lower');
    expect(t).toContain('14,420 kcal');
    expect(t).not.toMatch(/Same weekdays|Follow scheduled workouts|Pick days/);
    expect(tiles()).toHaveLength(7);
    expect(tileKcal()).toEqual(['1,812', '1,812', '1,813', '1,813', '2,390', '2,390', '2,390']);
    expect(host.textContent).toContain('Met on all 7 days');
  });

  it('a typed day takes its extra evenly off the other six, live on the tiles, and Save Plan uses the per-day action', async () => {
    const before = tileKcal();
    act(() => tiles()[4]!.click());
    expect(document.querySelector('[data-day-sheet]')).not.toBeNull();
    type(sheetInput('Calories (kcal)'), '2555');
    const after = tileKcal();
    expect(after[4]).toBe('2,555');
    expect(after).not.toEqual(before);
    const kcal = (s: string | null | undefined) => Number((s ?? '').replace(',', ''));
    expect(after.reduce((a, s) => a + kcal(s), 0)).toBe(14420);
    expect(document.body.textContent).toContain('The extra 165 kcal comes evenly off the other six days');
    // protein / carbs / fat follow the calories
    expect(Number(sheetInput('Carbs (g)').value)).toBeGreaterThan(195);
    act(() => {
      [...document.querySelectorAll('button')].find((b) => b.textContent === 'Done')!.click();
    });
    const save = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save Plan')!;
    await act(async () => {
      save.click();
      await Promise.resolve();
    });
    expect(saveDays).toHaveBeenCalledTimes(1);
    expect(savePlan).not.toHaveBeenCalled();
    const sent = saveDays.mock.calls[0]![0] as { days: { calories: number }[] };
    expect(sent.days).toHaveLength(7);
    expect(sent.days.reduce((a, d) => a + d.calories, 0)).toBe(14420);
  });

  it('is blocked with the real days and floor when a day would push others under it, and Done stays off', () => {
    act(() => tiles()[4]!.click());
    type(sheetInput('Calories (kcal)'), '2800');
    expect(document.body.textContent).toContain('That leaves Mon–Thu under 1,750. Lower Friday or raise the daily target.');
    expect(document.body.textContent).toContain('Done and Save Plan stay off');
    const done = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Done') as HTMLButtonElement;
    expect(done.getAttribute('aria-disabled')).toBe('true');
    expect(tileKcal()[0]).not.toBe('1,812');
  });

  it('Higher / Lower in the sheet moves the day between the higher days', () => {
    act(() => tiles()[4]!.click());
    act(() => [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((b) => b.textContent?.includes('Lower'))!.click());
    expect(tiles()[4]!.getAttribute('data-day-kind')).toBe('lower');
    expect(host.textContent).toContain('2 higher · 5 lower');
    // a fourth higher day is refused with a plain line
    act(() => tiles()[0]!.click());
    act(() => [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((b) => b.textContent?.includes('Higher'))!.click());
    act(() => [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find((b) => b.textContent?.includes('Higher'))!.click());
    expect(tiles()[0]!.getAttribute('data-day-kind')).toBe('higher');
  });
});
