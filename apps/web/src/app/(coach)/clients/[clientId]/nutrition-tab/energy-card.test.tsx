import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { d, fixture, log } from '@/lib/energy-fixture';
import type { EnergyData } from '@/lib/energy';
import { EnergyCard, shortRange } from './energy-card';

const html = (data: EnergyData, over: { readOnly?: boolean; initialWeekStart?: IsoDate } = {}) =>
  renderToStaticMarkup(<EnergyCard clientId="c1" firstName="Sam" data={data} readOnly={over.readOnly ?? false} {...(over.initialWeekStart ? { initialWeekStart: over.initialWeekStart } : {})} />);
const text = (h: string) => h.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const zig = { pattern: 'zigzag' as const, highDays: [6, 7], extra: { protein: 0, carbs: 50, fat: 0 } };
/** The dates of the day rows that carry a "Higher day" chip. */
const higherDates = (h: string) =>
  h
    .split('<li class="')
    .slice(1)
    .filter((li) => li.includes('data-date=') && li.split('</li>')[0]!.includes('Higher day'))
    .map((li) => /data-date="([\d-]+)"/.exec(li)![1]);

describe('EnergyCard', () => {
  it('is labelled as an estimate and links to the Calculator and the Week plan', () => {
    const h = html(fixture());
    expect(text(h)).toContain('Estimated, about ±30%');
    expect(h).toContain('href="/calculators/macros?client=c1"');
    expect(h).toContain('href="#week-plan"');
  });

  it('shows planned vs done, the sessions (minutes, effort, kcal) and the week totals', () => {
    const t = text(html(fixture()));
    expect(t).toContain('2 of 3 planned workout days done · 0 extra · 0 not logged · 4-week average 0.5 days');
    expect(t).toContain('60 min · Good · est. 320 kcal');
    expect(t).toContain('Planned: Full body'); // a future planned day
    expect(t).toContain('Totals so far: Mon 14 Dec to Thu 17 Dec (4 days)');
    expect(t).toContain('Everyday base 8,640 kcal'); // 4 x 2,160, not the whole week
    expect(t).toContain('Body used 9,280 kcal');
    expect(t).toContain('Food target 9,600 kcal');
    expect(t).not.toContain('Body uses');
  });

  it('day rows: two lines, the day total once, the target next to it; a later day has no total yet', () => {
    const h = html(fixture());
    const row = (iso: string) => text(h.split(`data-date="${iso}"`)[1]!.split('data-date=')[0]!);
    expect(row('2026-12-14')).toContain('Used 2,480 kcal');
    expect(row('2026-12-14')).toContain('Target 2,400 kcal');
    expect(row('2026-12-15')).toContain('Used 2,160 kcal');
    expect(row('2026-12-15').match(/2,160/g)).toHaveLength(1); // no "2,160 + 0 burn" repeat
    expect(row('2026-12-19')).not.toContain('Used');
    expect(row('2026-12-19')).toContain('Target 2,400 kcal');
    // today (Thu 17) with a planned workout not logged yet: still "Planned", not "not logged"
    const today = text(html(fixture({ scheduled: [{ date: d('2026-12-17'), name: 'Legs' }] })).split('data-date="2026-12-17"')[1]!.split('data-date=')[0]!);
    expect(today).toContain('Planned: Legs');
    expect(today).not.toContain('not logged');
  });

  it('the balance is the headline, for the same days as the totals', () => {
    const h = html(fixture());
    expect(h).toContain('data-testid="energy-headline"');
    expect(text(h.split('data-testid="energy-headline"')[1]!.split('data-testid="energy-counts"')[0]!)).toContain('+320 kcal');
  });

  it('the resting energy pill wraps instead of running off the edge', () => {
    const h = html(fixture());
    const pill = h.split('data-testid="energy-source"')[1]!.split('</span>')[0]!;
    expect(pill).toMatch(/chipWrap/);
    expect(text(h)).toContain('Resting energy from the InBody scan: 1,800 kcal a day');
  });

  it('flags an extra workout day and a planned day not logged', () => {
    const h = html(fixture({ logs: [log('a', '2026-12-14'), log('x', '2026-12-15')] }));
    const t = text(h);
    expect(t).toContain('Extra workout');
    expect(t).toContain('1 extra · 1 not logged');
    // "Planned, not logged" sits in Wed's own row, with what was planned
    expect(text(h.split('data-date="2026-12-16"')[1]!.split('</li>')[0]!)).toContain('Upper body · Planned, not logged');
  });

  it('no scan: says the resting energy is from a formula; with nothing at all it asks for a weigh-in', () => {
    expect(text(html(fixture({ scans: [] })))).toContain('Resting energy from a formula (weight and height)');
    const none = text(html(fixture({ scans: [], weighIns: [], profile: null })));
    expect(none).toContain('No resting energy yet');
    expect(none).toContain('Add a weigh-in, a scan or a calculation');
    expect(none).not.toContain('Balance');
  });

  it('stale scan: warns and says a formula is used', () => {
    const old = text(html(fixture({ scans: [{ date: d('2026-09-01'), bmrKcal: 1800, weightKg: 80 }] })));
    expect(old).toContain('The scan is more than 8 weeks old');
    expect(old).toContain('Using a formula until there is a new scan');
    const moved = text(html(fixture({ weighIns: [{ date: d('2026-12-10'), weightKg: 83 }] })));
    expect(moved).toContain('Weight has moved more than 2 kg since the scan');
    const lb = text(html(fixture({ units: 'lb', weighIns: [{ date: d('2026-12-10'), weightKg: 83 }] })));
    expect(lb).toContain('Weight has moved more than 4 lb since the scan');
    expect(lb).not.toContain(' kg since');
  });

  it('feel missing and auto-finished: each session says so', () => {
    const t = text(
      html(
        fixture({
          logs: [
            log('n', '2026-12-14', { feel: null }),
            log('auto', '2026-12-16', { autoFinished: true, sets: [{ kind: 'strength', completedAt: '2026-12-16T09:00:00Z' }, { kind: 'strength', completedAt: '2026-12-16T09:40:00Z' }] }),
          ],
        }),
      ),
    );
    expect(t).toContain('Effort not given, counted as Good');
    expect(t).toContain('Time estimated');
  });

  it('shows the weight used in the client’s units (kg or lb)', () => {
    expect(text(html(fixture()))).toContain('Weight used 80 kg');
    expect(text(html(fixture({ units: 'lb' })))).toContain('Weight used 176 lb');
  });

  it('linear plan: no higher days and no "follow the schedule" line', () => {
    const h = html(fixture());
    expect(h).not.toContain('Higher day');
    expect(h).not.toContain('data-testid="energy-plan-note"');
  });

  it('zigzag on weekdays: the higher days are Sat and Sun', () => {
    const h = html(fixture({ plans: [{ effectiveFrom: d('2026-11-01'), plan: { ...zig, highDaysFrom: 'weekdays' } }] }));
    expect(text(h)).toContain('Higher days stay on the weekdays set in the weekly plan.');
    expect(higherDates(h)).toEqual(['2026-12-19', '2026-12-20']);
  });

  it('zigzag following the schedule: the higher days are the scheduled workout days', () => {
    const h = html(fixture({ plans: [{ effectiveFrom: d('2026-11-01'), plan: { ...zig, highDaysFrom: 'scheduled' } }] }));
    expect(text(h)).toContain('Higher days follow the scheduled workouts this week.');
    expect(higherDates(h)).toEqual(['2026-12-14', '2026-12-16', '2026-12-19']);
  });

  it('shows the balance (target minus used) with words, not only a sign', () => {
    const t = text(html(fixture()));
    expect(t).toContain('over what the body used');
  });

  it('a past week is whole (no "so far"); the picker reads the range', () => {
    const t = text(html(fixture(), { initialWeekStart: d('2026-12-07') }));
    expect(t).toContain('7–13 Dec');
    expect(t).toContain('Totals for the whole week (7 days)');
    expect(t).not.toContain('so far');
  });

  it('base factor: the coach can change it; a read-only view has no editor and no links', () => {
    const edit = html(fixture({ baseFactor: 1.35, factorIsDefault: false }));
    expect(edit).toContain('value="1.35"');
    expect(text(edit)).toContain('Use 1.20');
    const ro = html(fixture(), { readOnly: true });
    expect(ro).not.toContain('energy-factor');
    expect(ro).not.toContain('href="/calculators');
  });
});

describe('shortRange', () => {
  it('names the month once inside a month, and both months across a month end', () => {
    expect(shortRange('2026-12-14')).toBe('14–20 Dec');
    expect(shortRange('2026-11-30')).toBe('30 Nov – 6 Dec');
    expect(shortRange('2026-12-28')).toBe('28 Dec – 3 Jan');
  });
});

describe('temporary calorie weeks', () => {
  const t = (id: string, startsOn: string, endsOn: string, label: string | null) => ({ id, startsOn: d(startsOn), endsOn: d(endsOn), label, targets: { calories: 2300, protein: 150, carbs: 250, fat: 70 }, plan: { pattern: 'linear' as const } });
  const card = (temps: EnergyData['temps'], readOnly = false) => renderToStaticMarkup(<EnergyCard clientId="c1" firstName="Sam" data={fixture({ temps })} readOnly={readOnly} onEditStretch={() => {}} />);
  it('one line for the stretch running now, else the next one, with Edit', () => {
    const next = t('b', '2026-12-24', '2027-01-06', 'Holiday');
    expect(text(card([next]))).toContain('Holiday · 24 Dec – 6 Jan · 2,300 kcal Edit');
    const both = text(card([next, t('a', '2026-12-16', '2026-12-18', 'Trip')]));
    expect(both).toContain('Trip · 16 Dec – 18 Dec');
    expect(both).not.toContain('Holiday');
  });
  it('without a daily goal, a stretch over the week still shows its targets and never "No daily goal yet"', () => {
    const temp = { id: 't1', startsOn: d('2026-12-14'), endsOn: d('2026-12-20'), label: null, targets: { calories: 2300, protein: null, carbs: null, fat: null }, plan: { pattern: 'linear' as const } };
    const t = text(html(fixture({ base: null, temps: [temp] })));
    expect(t).toContain('Food target 9,200 kcal');
    expect(t).toContain('Target 2,300 kcal');
    expect(t).not.toContain('No daily goal yet');
    expect(text(html(fixture({ base: null })))).toContain('No daily goal yet');
  });

  it('nothing once it is over; no Edit for a past client', () => {
    expect(card([t('a', '2026-12-10', '2026-12-16', 'Trip')])).not.toContain('energy-stretch');
    const ro = card([t('a', '2026-12-16', '2026-12-18', 'Trip')], true);
    expect(ro).toContain('data-testid="energy-stretch"');
    expect(ro).not.toContain('energy-stretch-edit');
  });
});
