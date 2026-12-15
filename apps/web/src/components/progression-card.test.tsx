// @vitest-environment jsdom
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { WorkoutDoc } from '@caltracker/shared';
import { ProgressionCard } from './progression-card';

const doc = { blocks: [{ exercises: [{ id: 'x', exerciseName: 'Barbell Squat' }] }] } as unknown as WorkoutDoc;

describe('ProgressionCard', () => {
  it('shows why a weight is held, even with nothing else to suggest, outside data-ph-safe', () => {
    const html = renderToStaticMarkup(createElement(ProgressionCard, { doc, suggestions: {}, held: { x: 'Weight held. Open Left knee pain' }, units: 'kg' }));
    expect(html).toContain('Barbell Squat');
    expect(html).toContain('Weight held. Open Left knee pain');
    expect(html).not.toContain('data-ph-safe');
  });

  it('renders nothing with no suggestion and no hold', () => {
    expect(renderToStaticMarkup(createElement(ProgressionCard, { doc, suggestions: {}, units: 'kg' }))).toBe('');
  });
});
