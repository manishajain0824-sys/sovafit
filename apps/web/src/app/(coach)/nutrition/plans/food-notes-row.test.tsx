import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { FoodNotesData } from '@/lib/nutrition';
import { FoodNotesRow } from './food-notes-row';

vi.mock('./plans.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('../../clients/[clientId]/nutrition-tab/food-notes-actions', () => ({ markFoodNotesSeen: vi.fn() }));

const notes = { updatedAt: '2026-12-22T10:00:00Z', seen: false, row: { diet: ['vegetarian'], diet_own: [], cannot_eat: ['peanuts'], cannot_eat_own: ['kiwi'], leave_out: [], leave_out_own: [], like_proteins: [], like_meals: [], weeknight_minutes: null, updated_at: '2026-12-22T10:00:00Z', coach_seen_at: null } } as unknown as FoodNotesData;

describe('Food notes row', () => {
  it('loading shows nothing', () => expect(renderToStaticMarkup(<FoodNotesRow clientId="a" who="Priya" notes={undefined} />)).toBe(''));
  it('none sent', () => expect(renderToStaticMarkup(<FoodNotesRow clientId="a" who="Priya" notes={null} />)).toContain('Priya has not sent food notes yet'));
  it('2 or more clients: one named row each', () => {
    expect(renderToStaticMarkup(<FoodNotesRow clientId="a" who="Priya" notes={notes} named />)).toContain('Food notes · Priya');
    expect(renderToStaticMarkup(<FoodNotesRow clientId="b" who="Aanya" notes={null} named />)).toContain('Food notes · Aanya');
  });
  it('summary and See all', () => {
    const h = renderToStaticMarkup(<FoodNotesRow clientId="a" who="Priya" notes={notes} />);
    expect(h).toContain('Food notes');
    expect(h).toContain('Can’t eat');
    expect(h).toContain('See all');
  });
});
