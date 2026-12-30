import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { NutritionTabs } from './nutrition-tabs';

// "Same bar everywhere" (Luis, 29 Dec): the one segmented Recipes / Meal plans bar on every Nutrition page that has the
// tabs, in place of the two separate pills. The browser spec measures it on each page.
vi.mock('@/app/(coach)/notifications/bell', () => ({ NotificationBell: () => createElement('button', { 'data-bell': true }) }));
vi.mock('@/lib/auth', () => ({ requireCoach: () => Promise.resolve({ workspaceId: 'w1' }) }));
vi.mock('@/lib/meal-plans', () => ({ listMealPlans: () => Promise.resolve([]) }));

const { NutritionLoading } = await import('../loading-screens');
const { MealsShell } = await import('../meals/meals-shell');
const { default: MealPlansPage } = await import('./plans/page');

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

// Luis chat's look review of the bar (30 Dec). The browser spec measures all three on the screen.
describe('the bar after the look review', () => {
  it('shows on a quick recipe\'s pages at every width, under the title, with the bell only where it was (wide)', () => {
    const shell = renderToStaticMarkup(createElement(MealsShell, null, createElement('p', { 'data-panel': true })));
    const order = ['>Nutrition', '<nav aria-label="Nutrition"', 'data-panel'].map((n) => shell.indexOf(n));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
    expect(shell).toMatch(/<span class="[^"]*wideBell[^"]*"><button data-bell="true">/);
    const css = read('../meals/meals.module.css');
    expect(css).not.toMatch(/\.header \{ display: none; \}/);
    expect(css).toMatch(/@container \(max-width: 899\.98px\) \{\s*\.wideBell \{ display: none; \}/);
  });

  it('puts the Meal plans line under the bar, so the bar does not move between the two tabs', async () => {
    const page = renderToStaticMarkup(await MealPlansPage({ searchParams: Promise.resolve({}) }));
    const line = page.indexOf('Build a plan once. Assign it to the clients you pick.');
    expect(line).toBeGreaterThan(page.indexOf('</nav>'));
    expect(read('./nutrition.module.css')).toContain('.plansPage header > div { min-height: var(--ct-button-min-height); }');
    expect(page).toContain('plansPage');
  });
});
