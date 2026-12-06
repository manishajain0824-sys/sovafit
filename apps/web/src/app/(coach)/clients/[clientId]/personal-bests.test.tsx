import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PersonalBestRow } from '@caltracker/shared';
import { PersonalBests } from './personal-bests';

const row = (i: number, achievedAt: string): PersonalBestRow => ({ exerciseId: `e${i}`, name: `Exercise ${i}`, weightKg: 60, reps: 8, e1rmKg: 76, achievedAt });
const bodyRows = (html: string) => html.split('<tbody>')[1]!.match(/<tr>/g)?.length ?? 0;

describe('PersonalBests', () => {
  it('shows the 3 newest bests first and a collapsed "Show all N" button', () => {
    // Given in name order (as loaded); the newest are e3, e1 and e4.
    const bests = [row(0, '2026-11-01T10:00:00Z'), row(1, '2026-12-02T10:00:00Z'), row(2, '2026-10-05T10:00:00Z'), row(3, '2026-12-03T10:00:00Z'), row(4, '2026-11-20T10:00:00Z')];
    const html = renderToStaticMarkup(<PersonalBests bests={bests} units="kg" />);
    expect(bodyRows(html)).toBe(3);
    const names = [...html.matchAll(/<th scope="row">([^<]+)<\/th>/g)].map((m) => m[1]);
    expect(names).toEqual(['Exercise 3', 'Exercise 1', 'Exercise 4']);
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Show all 5<\/button>/);
    // The button names the table it opens.
    const tableId = html.match(/<table id="([^"]+)"/)?.[1];
    expect(html).toContain(`aria-controls="${tableId}"`);
    expect(html).toContain('Newest first');
  });

  it('has no button when there are 3 or fewer', () => {
    const html = renderToStaticMarkup(<PersonalBests bests={[row(0, '2026-11-01T10:00:00Z'), row(1, '2026-11-02T10:00:00Z'), row(2, '2026-11-03T10:00:00Z')]} units="kg" />);
    expect(bodyRows(html)).toBe(3);
    expect(html).not.toContain('<button');
  });

  it('dates leave out the year when it is this year', () => {
    const year = new Date().getUTCFullYear();
    const html = renderToStaticMarkup(<PersonalBests bests={[row(0, `${year}-06-15T12:00:00Z`)]} units="kg" />);
    expect(html).toMatch(/<time[^>]*>15\u00a0Jun<\/time>/);
  });

  it('keeps the year for a best from an earlier year', () => {
    const year = new Date().getUTCFullYear() - 1;
    const html = renderToStaticMarkup(<PersonalBests bests={[row(0, `${year}-06-15T12:00:00Z`)]} units="kg" />);
    // The day and month stay together; the year may go to a line of its own in a narrow card.
    expect(html).toMatch(new RegExp(`<time[^>]*>15\u00a0Jun ${year}</time>`));
  });

  it('lets a name wrap after a slash', () => {
    const html = renderToStaticMarkup(<PersonalBests bests={[{ ...row(0, '2026-06-15T12:00:00Z'), name: 'Adductor/Groin' }]} units="kg" />);
    expect(html).toContain('<th scope="row">Adductor/<wbr/>Groin</th>');
  });

  it('says so when there are none', () => {
    expect(renderToStaticMarkup(<PersonalBests bests={[]} units="kg" />)).toContain('No personal bests yet.');
  });
});
