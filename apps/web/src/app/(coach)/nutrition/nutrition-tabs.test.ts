import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { NutritionTabs } from './nutrition-tabs';

// "Same bar everywhere" (Luis, 29 Dec): the one segmented Recipes / Meal plans bar on every Nutrition page that has the
// tabs, in place of the two separate pills. The browser spec measures it on each page.
vi.mock('@/app/(coach)/notifications/bell', () => ({ NotificationBell: () => null }));

const { NutritionLoading } = await import('../loading-screens');

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the one-bar Nutrition tabs', () => {
  it.each([
    ['recipes', 'Recipes'],
    ['plans', 'Meal plans'],
  ] as const)('is one bar on every page, with %s raised', (current, label) => {
    const bar = renderToStaticMarkup(createElement(NutritionTabs, { current }));
    expect(bar.match(/<nav aria-label="Nutrition"[^>]*>/)?.[0]).toContain('segTabs');
    const links = bar.match(/<a [^>]*>[^<]*<\/a>/g) ?? [];
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toContain('segTab');
    const raised = links.filter((l) => l.includes('segCurrent'));
    expect(raised).toHaveLength(1);
    expect(raised[0]).toContain(`>${label}</a>`);
    expect(raised[0]).toContain('aria-current="page"');
  });

  it('is the one component on the recipe list, Meal plans, the recipe form, the recipe page and the quick recipe pages', () => {
    for (const file of ['./recipes/(list)/page.tsx', './plans/page.tsx', './recipes/recipe-editor.tsx', './recipes/recipe-view.tsx', '../meals/meals-shell.tsx']) {
      expect(read(file), file).toMatch(/<NutritionTabs current="(recipes|plans)" \/>/);
    }
  });

  it('gives each tab a 44 px box to press around its 40 px pill (the UI audit measures the link itself)', () => {
    const css = read('./nutrition.module.css');
    const tab = css.match(/^\.segTab \{[^}]*\}/m)?.[0] ?? '';
    expect(tab).toContain('min-height: 44px');
    expect(tab).toContain('margin: -2px 0');
    expect(tab).toContain('border-block-width: 2px');
    expect(tab).toContain('background-clip: padding-box');
  });

  it('keeps no separate-pill style behind', () => {
    expect(read('./nutrition.module.css')).not.toMatch(/^\.tabs \{/m);
  });

  it('loads as one bar too, as high as the real one, not as two pills', () => {
    const loading = renderToStaticMarkup(createElement(NutritionLoading));
    const first = loading.slice(loading.indexOf('data-shape-row="first"'));
    const shapes = first.slice(0, first.indexOf('</div>')).match(/<i [^>]*>/g) ?? [];
    // One shape for a phone (the whole width) and one for a wide page (as wide as the words): only one is ever drawn.
    expect(shapes).toHaveLength(2);
    for (const shape of shapes) expect(shape).toContain('height:50px');
    expect(shapes[0]).toContain('width:100%');
    expect(first).toMatch(/phoneOnly[\s\S]*wideOnly/);
  });
});
