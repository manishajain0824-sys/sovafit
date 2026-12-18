import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import { d, fixture, log } from '@/lib/energy-fixture';
import type { EnergyData } from '@/lib/energy';
import { EnergyCard } from './energy-card';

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
    expect(t).toContain('Planned: Lower body');
    expect(t).toContain('2,160 + 320 burn');
    expect(t).toContain('Body uses so far');
  });

  it('flags an extra workout day and a planned day not logged', () => {
    const t = text(html(fixture({ logs: [log('a', '2026-12-14'), log('x', '2026-12-15')] })));
    expect(t).toContain('Extra workout');
    expect(t).toContain('1 extra · 1 not logged');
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
    expect(t).toContain('Mon 7 Dec to Sun 13 Dec');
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
