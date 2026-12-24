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
  it('leaves a past week as it was', () => {
    const h = html([{ ...HOLIDAY, startsOn: '2026-12-14' }], '2026-12-14');
    expect(h).toContain('>Targets<');
    expect(h).not.toContain('food-stretch-tag');
  });
});
