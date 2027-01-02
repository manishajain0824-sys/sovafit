import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StableImg } from '@/components/stable-img';

// Pictures in long lists wait until they are near the screen. Hero pictures at the top of a page do not.
const src = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const imgs = (path: string) => src(path).match(/<img\b.*\/>/g) ?? [];

describe('list pictures', () => {
  it.each([
    './meals/meal-tile.tsx',
    './nutrition/recipes/recipe-list.tsx',
    './clients/[clientId]/photos/progress-photos-section.tsx',
    './clients/[clientId]/food-tab/food-view.tsx',
    './clients/[clientId]/assessments/exercises-view.tsx',
    './assessments/corrective/exercises/parts.tsx',
    './messages/thread.tsx',
    '../../components/sticker-img.tsx',
    '../../components/exercise-search/photo.tsx',
  ])('%s loads lazily and decodes off the main thread', (path) => {
    const found = imgs(path);
    expect(found.length).toBeGreaterThan(0);
    for (const tag of found) {
      expect(tag).toContain('loading="lazy"');
      expect(tag).toContain('decoding="async"');
    }
  });

  it('a signed-link picture is lazy only where asked (a list, not a page header)', () => {
    expect(renderToStaticMarkup(createElement(StableImg, { src: 'x.jpg', lazy: true }))).toContain('loading="lazy" decoding="async"');
    expect(renderToStaticMarkup(createElement(StableImg, { src: 'x.jpg' }))).not.toContain('loading=');
    expect(src('./clients/client-directory.tsx')).toMatch(/<StableImg lazy/);
  });
});
