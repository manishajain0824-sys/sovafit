// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { planDayTargets, weekTotalLine } from '@caltracker/shared';
import { DEFAULT_WEEK_INPUTS, toWeekPlan } from '@/lib/meal-plan-week';
import { differsBox } from '@caltracker/shared';
import { ClientCaloriesCard } from './client-calories-card';
import { PlanSettingsCard } from './plan-settings-card';
import { DayTargetCell, WeeklyPlanCard, type WeeklyPlanCardProps } from './weekly-plan-card';

const textOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent;

vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));

const goal = { calories: 1900, protein: 140, carbs: 190, fat: 60 };
const plan = toWeekPlan({ ...DEFAULT_WEEK_INPUTS, highDays: [6, 7] });
const days = planDayTargets({ base: goal, plan }).days!;
const props = (over: Partial<WeeklyPlanCardProps> = {}): WeeklyPlanCardProps => ({
  template: false, dailyText: '', onDaily: () => {}, inputs: DEFAULT_WEEK_INPUTS, onPattern: () => {}, zigzagOff: null, readOnly: false, readOnlyNote: null, trainingRest: false, differs: null, madeHers: false, onGoBack: () => {}, onMakeHers: () => {},
  weekLine: weekTotalLine(days, plan), extraKcal: 390, onExtra: () => {}, errors: [], warnings: [], belowMinimum: null, cycle: 1, week: 1, onWeek: () => {}, children: null, ...over,
});

describe('Weekly plan card (Version 24)', () => {
  it('Zigzag: title, Linear | Zigzag, week line, Extra row', () => {
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props()} />);
    expect(h).toContain('Weekly plan');
    expect(h).toContain('Week 13,300 kcal · 2 higher days');
    expect(h).toContain('Extra on higher days');
    expect(h).toContain('+390 kcal');
    expect(textOf(h)).toContain('25 P · 50 C · 10 F');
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
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props({ zigzagOff: 'Zigzag is off: Daily calories is below the 1,200 kcal minimum, so a lower day could not stay at 1,200 or more. Raise Daily calories' })} />);
    expect(h).toContain('Zigzag is off: Daily calories is below the 1,200 kcal minimum');
    expect(h).toContain('aria-disabled="true"');
  });
  it('the below-minimum box prints the exact words', () => {
    const box = { headline: 'Meals will be saved. The day goals will not be saved until this is fixed.', reason: 'Lower days would be 1,124 kcal, below the 1,200 kcal minimum.', fixes: ['Use 1 higher day'] };
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props({ belowMinimum: box })} />);
    expect(h).toContain('Meals will be saved. The day goals will not be saved until this is fixed.');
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
  const p = { name: '', onName: () => {}, cycle: 1, onCycle: () => {}, note: '', onNote: () => {}, clients: [], pickedIds: [], onPick: () => {}, onUnpick: () => {}, addedNote: null, otherPlansLine: null, startsOn: '2026-12-22' as const, onStarts: () => {}, runWeeks: 4, onRunWeeks: () => {} };
  it('no client: Name, Repeats every, For; no Starts or Runs for', () => {
    const h = renderToStaticMarkup(<PlanSettingsCard {...p} />);
    for (const w of ['Name', 'Repeats every', 'For', 'Search clients', 'Leave empty to save as a template.']) expect(h).toContain(w);
    expect(h).not.toContain('Starts');
    expect(h).not.toContain('Runs for');
  });
  it('a client in For adds Starts and Runs for with the end date', () => {
    const c = { id: 'c1', name: 'Priya Nair', firstName: 'Priya', calories: 1900, protein: 1, carbs: 1, fat: 1, minCalories: null, onPlan: null, hers: { plan: { pattern: 'linear' as const }, hintsOn: false, positiveOn: true, note: '', trainingDays: [], weekOf: '2026-12-21', today: '2026-12-22' as const } };
    const h = renderToStaticMarkup(<PlanSettingsCard {...p} clients={[c]} pickedIds={['c1']} />);
    expect(h).toContain('Starts');
    expect(h).toContain('Runs for');
    expect(h).toContain('to Mon 18 Jan');
    expect(h).toContain('Priya');
  });
});

describe('Differs box and read only states', () => {
  const hers = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 } };
  const mine = { pattern: 'zigzag' as const, highDays: [5, 6, 7], extra: { protein: 25, carbs: 50, fat: 10 } };
  it('prints the drawn words and the note until the tap', () => {
    const box = differsBox(mine, hers, 'Priya')!;
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props({ differs: box })} />);
    expect(h).toContain('Different from Priya’s weekly plan');
    expect(h).toContain('Hers: Sat + Sun higher. This plan: Fri + Sat + Sun higher (+390 kcal on each higher day).');
    expect(h).toContain('Go back to Priya’s weekly plan');
    expect(h).toContain('Make this Priya’s weekly plan');
    expect(h).toContain('Neither changes anything until you Save.');
    const after = renderToStaticMarkup(<WeeklyPlanCard {...props({ differs: box, madeHers: true })} />);
    expect(after).not.toContain('Neither changes anything');
    expect(after).toContain('aria-pressed="true"');
  });
  it('Training / rest: third segment on, no Edit link, no tappable targets', () => {
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props({ trainingRest: true, readOnly: true, readOnlyNote: 'Read only · Priya uses Training / rest. Change it on the Nutrition tab' })} />);
    expect(h).toContain('Training / rest');
    expect(h).toContain('<b class="roLead">Read only</b> · Priya uses Training / rest. Change it on the Nutrition tab');
    expect(h).not.toContain('extra-toggle');
  });
  it('17c: the Training / rest control is not greyed; the note ends with a link to that client\'s Nutrition tab', () => {
    const note = 'Read only · Priya uses Training / rest. Change it on the Nutrition tab';
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props({ trainingRest: true, readOnly: true, readOnlyNote: note, nutritionHref: '/clients/c1/nutrition' })} />);
    expect(h).not.toContain('segDim');
    expect(h).toContain('href="/clients/c1/nutrition"');
    expect(h).toContain('Change it on the Nutrition tab');
    expect(h).toContain('<b class="roLead">Read only</b> · Priya uses Training / rest. <');
  });
  it('17a: no goal greys the control with Zigzag drawn selected; plain day targets have no box class on the number', () => {
    const h = renderToStaticMarkup(<WeeklyPlanCard {...props({ readOnly: true, noGoal: true })} />);
    expect(h).toContain('segDim');
    expect(h).toMatch(/aria-pressed="true"[^>]*>Zigzag|>Zigzag<\/button>/);
    const cell = renderToStaticMarkup(<DayTargetCell day={1} row={days[0]!} tappable={false} onToggle={() => {}} plain />);
    expect(cell).toContain('tgPlain');
    expect(renderToStaticMarkup(<DayTargetCell day={1} row={days[0]!} tappable={false} onToggle={() => {}} />)).not.toContain('tgPlain');
  });
  it('Showing switcher only with 2 or more clients; a no-goal client gets the drawn line', () => {
    const names = [{ id: 'a', firstName: 'Priya' }, { id: 'b', firstName: 'Aanya' }];
    const two = renderToStaticMarkup(<ClientCaloriesCard names={names} showing="a" onShow={() => {}} goal={1900} />);
    expect(two).toContain('Showing');
    expect(two).toContain('Priya’s calories');
    expect(two).toContain('1,900');
    expect(renderToStaticMarkup(<ClientCaloriesCard names={names.slice(0, 1)} showing="a" onShow={() => {}} goal={1900} />)).not.toContain('Showing');
    expect(renderToStaticMarkup(<ClientCaloriesCard names={names} showing="b" onShow={() => {}} goal={null} />)).toContain('Aanya has no goal yet. Set a goal to see day targets.');
  });
  it('shows BMR, Maintenance, At this intake, the Edit pill and the Goal saved line', () => {
    const figures = { bmr: 1480, maintenance: 2150, weightKg: 68, unit: 'lb' as const, source: 'mifflin' as const, sourceDate: null, oldScanWeeks: null, weightMoved: false };
    const h = renderToStaticMarkup(<ClientCaloriesCard names={[{ id: 'a', firstName: 'Priya' }]} showing="a" onShow={() => {}} goal={1900} figures={figures} onEdit={() => {}} savedNote="Goal saved: 2,000 kcal. Every day was recalculated. Higher days stay." />);
    expect(h).toContain('BMR');
    expect(h).toContain('1,480');
    expect(h).toContain('2,150');
    expect(h).toContain('At this intake');
    expect(h).toContain('≈ 0.5 lb lost a week');
    expect(h).toContain('Edit Priya’s calories');
    expect(h).toContain('Goal saved: 2,000 kcal.');
  });
  it('no BMR on file: dashes and no At this intake', () => {
    const h = renderToStaticMarkup(<ClientCaloriesCard names={[{ id: 'a', firstName: 'Priya' }]} showing="a" onShow={() => {}} goal={1900} figures={{ bmr: null, maintenance: null, weightKg: null, unit: 'lb', source: 'none', sourceDate: null, oldScanWeeks: null, weightMoved: false }} />);
    expect(h).toContain('Maintenance');
    expect(h).not.toContain('At this intake');
  });
});
