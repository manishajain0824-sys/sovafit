import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { FoodNotesData } from '@/lib/nutrition';
import { FoodNotesCard } from './food-notes-card';

const text = (h: string) => h.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const notes = { row: {}, updatedAt: '2026-12-01T10:00:00Z', seen: false } as unknown as FoodNotesData;
const html = (over: { notes?: FoodNotesData | null; readOnly?: boolean; loadFailed?: boolean }) =>
  renderToStaticMarkup(<FoodNotesCard clientId="c1" firstName="Sam" notes={over.notes ?? null} readOnly={over.readOnly ?? false} loadFailed={over.loadFailed ?? false} />);

describe('FoodNotesCard', () => {
  it('shows a small inline error when the notes could not be loaded', () => {
    const h = html({ loadFailed: true });
    expect(text(h)).toContain('Food notes');
    expect(text(h)).toContain('load the food notes. Reload the page');
    expect(text(h)).not.toContain('has not sent food notes yet');
  });

  it('says "opened by you now" only when the viewer can mark the notes seen', () => {
    expect(text(html({ notes }))).toContain('opened by you now');
    const ro = text(html({ notes, readOnly: true }));
    expect(ro).toContain('Updated');
    expect(ro).not.toContain('opened by you now');
  });
});
