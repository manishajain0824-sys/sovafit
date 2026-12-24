// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { PlanDetail } from '@/lib/meal-plans';
import { PlanBuilder } from './plan-builder';

const textOf = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent;

vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }), usePathname: () => '/nutrition/plans/x' }));
vi.mock('./actions', () => ({ archiveMealPlan: vi.fn(), assignMealPlan: vi.fn(), saveMealPlan: vi.fn() }));
vi.mock('../../clients/[clientId]/nutrition-tab/week-plan-actions', () => ({ saveWeekPlan: vi.fn() }));

const detail = (cycleWeeks: number): PlanDetail => ({ id: 'p1', name: 'Plan', note: '', cycleWeeks, updatedAt: '', items: [], totals: {}, recipes: [], dayTargets: null, runs: [], clients: [] });

describe('plan builder footer (addendum 2)', () => {
  it('edit mode: status, Archive plan and Copy day', () => {
    const h = renderToStaticMarkup(<PlanBuilder detail={detail(1)} clients={[]} />);
    expect(h).toContain('All changes saved');
    expect(h).toContain('Archive plan');
    expect(h).toContain('Copy day');
    expect(h).not.toContain('Copy week 1 to');
    expect(h).not.toContain('Archive this plan?');
  });
  it('new plan: no status and no Archive plan, still Copy day', () => {
    const h = renderToStaticMarkup(<PlanBuilder detail={null} clients={[]} />);
    expect(h).not.toContain('All changes saved');
    expect(h).not.toContain('Unsaved changes');
    expect(h).not.toContain('Archive plan');
    expect(h).toContain('Copy day');
  });
  it('edit mode loads the saved Weekly plan choices', () => {
    const saved = { pattern: 'zigzag', high_days: [2, 4], extra: { protein: 30, carbs: 40, fat: 5 }, daily_kcal: null };
    const h = renderToStaticMarkup(<PlanBuilder detail={{ ...detail(1), dayTargets: saved }} clients={[]} />);
    expect(textOf(h)).toContain('30 P · 40 C · 5 F');
    expect(h).toContain('All changes saved');
  });
  it('phone parts: day strip with targets, Higher day switch, status footnote', () => {
    const saved = { pattern: 'zigzag', high_days: [6, 7], extra: { protein: 25, carbs: 50, fat: 10 }, daily_kcal: 2000 };
    const h = renderToStaticMarkup(<PlanBuilder detail={{ ...detail(1), dayTargets: saved }} clients={[]} />);
    expect(h).toContain('data-testid="strip-1"');
    expect(h).toContain('Higher day');
    expect(h).toContain('data-testid="plan-status-phone"');
  });
  it('edit mode: clients already on the plan are in For, with Runs to as drawn', () => {
    const c = { id: 'c1', name: 'Priya Nair', firstName: 'Priya', calories: 1900, protein: 1, carbs: 1, fat: 1, minCalories: null, onPlan: 'Plan', hers: { plan: { pattern: 'linear' as const }, hintsOn: false, positiveOn: true, note: '', trainingDays: [], weekOf: '2026-12-21', today: '2026-12-22' as const } };
    const h = renderToStaticMarkup(<PlanBuilder detail={{ ...detail(1), runs: [{ clientId: 'c1', startsOn: '2026-12-01', endsOn: '2099-01-18' }] }} clients={[c]} />);
    expect(h).toContain('Priya Nair');
    expect(h).toContain('Save and assign to Priya');
    expect(h).toContain('Runs to ');
    expect(h).toContain('>26 wk<');
  });
  it('edit mode with no clients on it: Save plan', () => {
    expect(renderToStaticMarkup(<PlanBuilder detail={detail(1)} clients={[]} />)).toContain('>Save plan<');
  });
  it('a 2-week plan has Copy day and Copy week 1 to', () => {
    const h = renderToStaticMarkup(<PlanBuilder detail={detail(2)} clients={[]} />);
    expect(h).toContain('Copy day');
    expect(h).toContain('Copy week 1 to');
  });
});
