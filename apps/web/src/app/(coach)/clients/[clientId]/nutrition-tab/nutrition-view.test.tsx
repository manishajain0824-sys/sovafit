// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const review = vi.fn<(id: string, action: string) => Promise<unknown>>();
vi.mock('@/app/(coach)/calculators/macro-actions', () => ({ reviewGoalChange: (id: string, a: string) => review(id, a) }));
vi.mock('@/lib/page-refresh', () => ({ useAfterAction: () => () => Promise.resolve() }));
vi.mock('./week-plan-editor', () => ({ WeekPlanEditor: () => null }));
vi.mock('./energy-card', () => ({ EnergyCard: () => null }));
vi.mock('./meal-plan-section', () => ({ MealPlanSection: () => null }));
vi.mock('./wording-editor', () => ({ WordingEditor: () => null }));

import type { NutritionTabData } from '@/lib/nutrition';
import { NutritionView } from './nutrition-view';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const mine = { calories: 2060, protein: 185, carbs: 195, fat: 60 };
const theirs = { calories: 2300, protein: 185, carbs: 195, fat: 60 };
const data = {
  active: { ...theirs, minCalories: 1750 },
  coach: { ...mine, at: '2026-12-01T08:00:00Z', kind: 'coach_edit' },
  history: [{ id: 'c1', createdAt: '2026-12-10T08:00:00Z', kind: 'client_edit', byRole: 'client', byName: 'Parv', before: mine, after: theirs, note: '', review: null, calculation: null }],
  pendingChangeId: 'c1',
  plans: [],
  wording: {},
  reminder: { enabled: false, push: false, wording: null },
  week: { today: '2026-12-21', monday: '2026-12-21', workouts: [] },
  energy: null,
  mealPlan: null,
} as unknown as NutritionTabData;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  review.mockReset();
  review.mockResolvedValue({ ok: true });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<NutritionView clientId="client-1" firstName="Parv" data={data} readOnly={false} />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const press = async (label: string) => {
  const b = [...host.querySelectorAll('button')].find((x) => x.textContent === label);
  expect(b, label).toBeDefined();
  await act(async () => {
    b!.click();
    await Promise.resolve();
  });
};

describe('Goal changed notice', () => {
  it('"Keep mine" restores the coach numbers', async () => {
    await press('Keep mine');
    expect(review).toHaveBeenCalledWith('c1', 'restore');
  });
  it('"Restore Parv’s" keeps the client’s change', async () => {
    await press('Restore Parv’s');
    expect(review).toHaveBeenCalledWith('c1', 'keep');
  });
});
