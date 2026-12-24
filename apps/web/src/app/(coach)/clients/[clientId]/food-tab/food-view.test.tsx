import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TempGoal } from '@caltracker/shared';
import { FoodView } from './food-view';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), usePathname: () => '/clients/c1/food', useSearchParams: () => new URLSearchParams() }));
vi.mock('./actions', () => ({ saveTargets: vi.fn() }));

const NORMAL = { calories: 1900, protein: 120, carbs: 220, fat: 60 };
const HOLIDAY: TempGoal = { startsOn: '2026-12-21', endsOn: '2026-12-28', label: 'Holiday', targets: { ...NORMAL, calories: 2300 }, plan: { pattern: 'linear' } };
const html = (stretches: TempGoal[], monday = '2026-12-21') =>
  renderToStaticMarkup(
    <FoodView clientId="c1" firstName="Priya" monday={monday} targets={NORMAL} stretches={stretches} meals={[]} everLogged readOnly={false} serverZone={null} pickedWeek />,
  );

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-24T12:00:00Z')); });
afterEach(() => vi.useRealTimers());

describe('Food tab in a temporary calorie stretch', () => {
  it('tags today in place of "so far" and calls the usual numbers normal', () => {
    const h = html([HOLIDAY]);
    expect(h).toContain('Holiday · until 28 Dec');
    expect(h).not.toContain('so far');
    expect(h).toContain('>Normal targets<');
    expect(h).toContain('1,900 kcal');
    expect(html([{ ...HOLIDAY, label: null }])).toContain('>Until 28 Dec<');
  });
  it('changes nothing without a stretch today', () => {
    for (const none of [[], [{ ...HOLIDAY, startsOn: '2026-12-25' }], [{ ...HOLIDAY, endsOn: '2026-12-23' }]]) {
      const h = html(none);
      expect(h).toContain('so far');
      expect(h).toContain('>Targets<');
      expect(h).not.toContain('food-stretch-tag');
    }
  });
  it('calls the usual numbers normal for a client who never logged food too', () => {
    const never = (stretches: TempGoal[]) => renderToStaticMarkup(<FoodView clientId="c1" firstName="Priya" monday="2026-12-21" targets={NORMAL} stretches={stretches} meals={[]} everLogged={false} readOnly={false} serverZone={null} pickedWeek />);
    expect(never([HOLIDAY])).toContain('>Normal targets<');
    expect(never([])).toContain('>Targets<');
  });
  it('leaves a past week as it was', () => {
    const h = html([{ ...HOLIDAY, startsOn: '2026-12-14' }], '2026-12-14');
    expect(h).toContain('>Targets<');
    expect(h).not.toContain('food-stretch-tag');
  });
});

describe('Food tab top cards (painter look)', () => {
  const meal = { id: 'm1', eatenAt: '2026-12-24T06:38:00Z', eatenOn: '2026-12-24', name: 'Paneer bowl', note: '', macros: { calories: 2100, protein: 100, carbs: 230, fat: 70 }, photo: null };
  const page = (photo: { full: string; thumb: undefined; width: undefined; height: undefined } | null = null) =>
    renderToStaticMarkup(<FoodView clientId="c1" firstName="Priya" monday="2026-12-21" targets={NORMAL} meals={[{ ...meal, photo }]} everLogged readOnly={false} serverZone={null} pickedWeek />);
  it('draws the day as the hero card, the meal as a card with a tile and the targets as an accent row', () => {
    const h = page();
    expect(h).toMatch(/data-testid="food-today-totals"[^>]*class="card-hero/);
    expect(h).toMatch(/<li class="card-l1[^"]*"[^>]*data-testid="coach-meal"><span aria-hidden="true" class="icon-tile/);
    expect(h).toMatch(/data-testid="food-targets"[^>]*class="card-row[^"]*"><span aria-hidden="true" class="icon-tile/);
    expect(h.match(/card-hero/g)).toHaveLength(1);
  });
  it('breaks the meal line only after a dot, never inside a part', () => {
    const line = /<p class="[^"]*">([^<]*2,100\u00a0kcal[^<]*)</.exec(page())?.[1] ?? '';
    expect(line).toContain('P\u00a0100\u00a0g\u00a0· C\u00a0230\u00a0g');
    expect(line.replaceAll('· ', '')).not.toContain(' ');
  });
  it('keeps a meal photo in place of the tile, still tappable', () => {
    expect(page({ full: 'https://x.test/a.jpg', thumb: undefined, width: undefined, height: undefined })).toContain('aria-label="See Paneer bowl photo larger"');
  });
});
