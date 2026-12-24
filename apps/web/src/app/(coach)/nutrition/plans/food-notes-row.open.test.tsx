// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- act() takes an async callback */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { FoodNotesData } from '@/lib/nutrition';
import { FoodNotesRow } from './food-notes-row';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('../../clients/[clientId]/nutrition-tab/food-notes-actions', () => ({ markFoodNotesSeen: vi.fn(() => Promise.resolve()) }));

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined })) as unknown as typeof window.matchMedia;
const notes = { updatedAt: '2026-12-22T10:00:00Z', seen: true, row: { diet: ['vegetarian'], diet_own: [], cannot_eat: ['peanuts'], cannot_eat_own: [], leave_out: [], leave_out_own: [], like_proteins: [], like_proteins_own: [], like_meals: [], like_meals_own: [], cook_time: null } } as unknown as FoodNotesData;

describe('Food notes row, open (frame 16)', () => {
  it('Hide carries a drawn chevron that screen readers skip', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const root = createRoot(el);
    await act(async () => { root.render(<FoodNotesRow clientId="a" who="Priya" notes={notes} />); });
    await act(async () => { el.querySelector<HTMLButtonElement>('[data-testid="food-notes-open"]')?.click(); });
    const hide = el.querySelector('[data-testid="food-notes-hide"]');
    expect(hide?.textContent).toBe('Hide ⌃');
    expect(hide?.querySelector('[aria-hidden="true"]')?.textContent).toBe('⌃');
    await act(async () => { root.unmount(); });
    el.remove();
  });
});
