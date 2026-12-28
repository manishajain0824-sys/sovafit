import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { SectionType } from '@caltracker/shared';

vi.mock('@/app/(coach)/workouts/section-types-actions', () => ({
  loadSectionTypes: () => Promise.resolve([]),
  saveSectionTypes: () => Promise.resolve({ ok: true, types: [] }),
}));

import { AddSectionMenu } from './add-section-menu';
import { SectionTypesDialog } from './section-types-dialog';

const types: SectionType[] = [
  { name: 'Warm-Up', shown: true },
  { name: 'Mobility', shown: true },
  { name: 'Cool-down', shown: false },
];

describe('"+ Section" menu', () => {
  it('offers the workspace’s shown types, then Custom… and Edit list…', () => {
    const html = renderToStaticMarkup(
      <AddSectionMenu full={false} onAdd={() => {}} types={types} defaultOpen trigger="Section" onEditList={() => {}} />,
    );
    const labels = [...html.matchAll(/<button[^>]*>([^<]+)<\/button>/g)].map((m) => m[1]);
    expect(labels).toEqual(['Section', 'Warm-Up', 'Mobility', 'Custom…', 'Edit list…']);
  });

  it('in the phone’s More sheet: the same list, but no Edit list… (no pop-up from inside the sheet)', () => {
    const html = renderToStaticMarkup(
      <AddSectionMenu full={false} onAdd={() => {}} types={types} defaultOpen trigger={<span>+ Section</span>} />,
    );
    expect(html).toContain('>Mobility<');
    expect(html).not.toContain('Edit list');
  });

  it('inside the computer’s More menu it offers Edit list… too (the menu opens the window after it closes)', () => {
    const html = renderToStaticMarkup(
      <AddSectionMenu full={false} onAdd={() => {}} types={types} defaultOpen trigger={<span>Section</span>} onEditList={() => {}} />,
    );
    expect(html).toContain('Edit list…');
  });
});

describe('Section types window', () => {
  const html = renderToStaticMarkup(<SectionTypesDialog initial={types} onSaved={() => {}} onClose={() => {}} />);

  it('lists every type with its name to rename, shown or hidden, ↑ / ↓ and Remove', () => {
    expect(html).toContain('>Section types</h2>');
    expect(html.match(/aria-label="Section type name"/g)).toHaveLength(3);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*aria-label="Show Warm-Up in the menu"/);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*aria-label="Show Cool-down in the menu"/);
    expect(html).toMatch(/<button[^>]*aria-label="Move Warm-Up up"[^>]*disabled/);
    expect(html).toMatch(/<button[^>]*aria-label="Move Cool-down down"[^>]*disabled/);
    expect(html).toContain('aria-label="Remove Mobility"');
  });

  it('adds a new type and can go back to the built-in five', () => {
    expect(html).toContain('aria-label="New section type"');
    expect(html).toContain('>Add type<');
    expect(html).toContain('Use the built-in five');
  });
});
