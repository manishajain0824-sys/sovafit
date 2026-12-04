import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FIGURE_MUSCLES, FIGURE_SILHOUETTE } from '@caltracker/shared';
import { AnatomyArt } from './anatomy-art';

// The Run an assessment card's muscle drawing is made only from our own body-map figure (packages/shared anatomy).
describe('AnatomyArt', () => {
  const html = renderToStaticMarkup(<AnatomyArt />);

  it('draws the front body-map figure, both sides, and nothing else', () => {
    const drawn = [...html.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
    const front = Object.values(FIGURE_MUSCLES.front).filter((d): d is string => !!d);
    expect(front.length).toBeGreaterThan(5);
    expect(drawn).toEqual([FIGURE_SILHOUETTE, FIGURE_SILHOUETTE, ...front.flatMap((d) => [d, d])]);
  });

  it('is decoration only: hidden from screen readers, no picture files', () => {
    expect(html).toMatch(/^<svg[^>]*aria-hidden="true"/);
    expect(html).not.toMatch(/<image|href=|url\(/);
  });
});
