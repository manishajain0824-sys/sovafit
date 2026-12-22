import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { planDayTargets, weekTotalLine } from '@caltracker/shared';
import { DEFAULT_WEEK_INPUTS, toWeekPlan } from '@/lib/meal-plan-week';
import { PlanSettingsCard } from './plan-settings-card';
import { DayTargetCell, WeeklyPlanCard, type WeeklyPlanCardProps } from './weekly-plan-card';

vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const goal = { calories: 1900, protein: 140, carbs: 190, fat: 60 };
const plan = toWeekPlan({ ...DEFAULT_WEEK_INPUTS, highDays: [6, 7] });
const days = planDayTargets({ base: goal, plan }).days!;
const props = (over: Partial<WeeklyPlanCardProps> = {}): WeeklyPlanCardProps => ({
  template: false, dailyText: '', onDaily: () => {}, inputs: DEFAULT_WEEK_INPUTS, onPattern: () => {}, zigzagOff: null, readOnly: false, readOnlyNote: null,
  weekLine: weekTotalLine(days, plan), extraKcal: 390, onExtra: () => {}, errors: [], warnings: [], belowMinimum: null, cycle: 1, week: 1, onWeek: () => {}, children: null, ...over,
});

describe('Weekly plan card (Version 24)', () => {
  it('Zigzag: title, Linear | Zigzag, week line, Extra row', () => {
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props()} />);
    expect(h).toContain('Weekly plan');
    expect(h).toContain('Week 13,300 kcal · 2 higher days');
    expect(h).toContain('Extra on higher days');
    expect(h).toContain('+390 kcal');
    expect(h).toContain('25 P · 50 C · 10 F');
    expect(h).not.toContain('Daily calories');
  });
  it('a template shows Daily calories in the header', () => {
    expect(renderToStaticMarkup(<WeeklyPlanCard {...props({ template: true, dailyText: '2,000' })} />)).toContain('Daily calories');
  });
  it('Linear: the fixed line, no Extra row, no info button', () => {
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props({ inputs: { ...DEFAULT_WEEK_INPUTS, pattern: 'linear' }, weekLine: 'Week 13,300 kcal' })} />);
    expect(h).toContain('Linear: every day is the goal. Switch to Zigzag for higher days.');
    expect(h).not.toContain('Extra on higher days');
    expect(h).not.toContain('About higher days');
  });
  it('Zigzag off keeps its reason and marks the segment aria-disabled', () => {
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props({ zigzagOff: 'Zigzag is off: the goal is below the 1,200 kcal minimum, so a lower day could not stay at 1,200 or more. Raise the goal' })} />);
    expect(h).toContain('Zigzag is off: the goal is below the 1,200 kcal minimum');
    expect(h).toContain('aria-disabled="true"');
  });
  it('the below-minimum box prints the exact words', () => {
    const box = { headline: 'Meals will be saved. The day targets will not be saved until this is fixed.', reason: 'Lower days would be 1,124 kcal, below the 1,200 kcal minimum.', fixes: ['Use 1 higher day'] };
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props({ belowMinimum: box })} />);
    expect(h).toContain('Meals will be saved. The day targets will not be saved until this is fixed.');
  });
  it('week pills only for plans of 2 weeks or more', () => {
    expect(renderToStaticMarkup(<WeeklyPlanCard {...props()} />)).not.toContain('Week 2');
    expect(renderToStaticMarkup(<WeeklyPlanCard {...props({ cycle: 2 })} />)).toContain('Week 2');
  });
});

describe('Day target cell', () => {
  it('Zigzag: a 44 px button with aria-pressed for a higher day', () => {
    const h = renderToStaticMarkup(<DayTargetCell day={6} row={days[5]!} tappable onToggle={() => {}} />);
    expect(h).toContain('aria-pressed="true"');
    expect(h).toContain('2,290');
    expect(renderToStaticMarkup(<DayTargetCell day={1} row={days[0]!} tappable onToggle={() => {}} />)).toContain('aria-pressed="false"');
  });
  it('Linear or read only: plain text, not tappable; no row: a dash', () => {
    expect(renderToStaticMarkup(<DayTargetCell day={1} row={days[0]!} tappable={false} onToggle={() => {}} />)).not.toContain('<button');
    expect(renderToStaticMarkup(<DayTargetCell day={1} row={null} tappable={false} onToggle={() => {}} />)).toContain('–');
  });
});

describe('Plan settings card', () => {
  const p = { name: '', onName: () => {}, cycle: 1, onCycle: () => {}, note: '', onNote: () => {}, clients: [], pickedIds: [], onPick: () => {}, onUnpick: () => {}, startsOn: '2026-12-22' as const, onStarts: () => {}, runWeeks: 4, onRunWeeks: () => {} };
  it('no client: Name, Repeats every, For; no Starts or Runs for', () => {
    const h = renderToStaticMarkup(<PlanSettingsCard {...p} />);
    for (const w of ['Name', 'Repeats every', 'For', 'Search clients', 'Leave empty to save as a template.']) expect(h).toContain(w);
    expect(h).not.toContain('Starts');
    expect(h).not.toContain('Runs for');
  });
  it('a client in For adds Starts and Runs for with the end date', () => {
    const c = { id: 'c1', name: 'Priya Nair', firstName: 'Priya', calories: 1900, protein: 1, carbs: 1, fat: 1, minCalories: null, onPlan: null };
    const h = renderToStaticMarkup(<PlanSettingsCard {...p} clients={[c]} pickedIds={['c1']} />);
    expect(h).toContain('Starts');
    expect(h).toContain('Runs for');
    expect(h).toContain('to Mon 18 Jan');
    expect(h).toContain('Priya');
  });
});
