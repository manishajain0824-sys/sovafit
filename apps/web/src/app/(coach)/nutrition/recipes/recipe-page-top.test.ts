import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { RecipeDetail } from '@/lib/recipes';

// The approved top of the coach's recipe page (Luis, 29 Dec, option B): one segmented tab bar, then a 44 px action row
// (round back, filled Edit, outlined Share / Unshare, round ⋯), and the shared tag under the name. The browser spec
// measures the sizes and colours on the screen.
// The ⋯ menu only draws its items once opened, so the test keeps what the page hands it.
const menu = vi.hoisted(() => ({ props: null as null | { items: { label: string; hint?: string; danger?: boolean; icon?: unknown }[]; sheetRows?: boolean } }));
vi.mock('@/components/more-menu', async () => {
  const { createElement: h } = await import('react');
  return {
    MoreMenu: (props: { label: string; items: never[]; sheetRows?: boolean }) => {
      menu.props = props;
      return h('button', { 'aria-label': props.label });
    },
  };
});
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }));
vi.mock('./actions', () => ({ deleteRecipe: vi.fn(), unshareEveryone: vi.fn(), unshareRecipe: vi.fn() }));
vi.mock('./recipe-editor', () => ({ RemoveDialog: () => null }));
vi.mock('./share-dialog', () => ({ ShareDialog: () => null }));

const { RecipeView } = await import('./recipe-view');

const recipe = (shared: boolean): RecipeDetail =>
  ({
    id: 'r1',
    name: 'Breakfast Sandwich',
    description: null,
    howTo: '',
    categories: ['breakfast'],
    photo: null,
    prepMinutes: null,
    cookMinutes: null,
    yieldServings: 1,
    cookedWeightG: null,
    ingredients: [],
    audience: 'picked',
    sharedAt: null,
    clients: [{ id: 'c1', name: 'Ana', hasIt: shared }],
  }) as unknown as RecipeDetail;

const html = (shared: boolean) => renderToStaticMarkup(createElement(RecipeView, { recipe: recipe(shared) }));
const tag = (markup: string, testId: string) => markup.match(new RegExp(`<[a-z]+[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';
const at = (markup: string, needle: string) => {
  const i = markup.indexOf(needle);
  expect(i, needle).toBeGreaterThan(-1);
  return i;
};
const css = readFileSync(new URL('../nutrition.module.css', import.meta.url), 'utf8');

describe('the top of the coach recipe page as drawn', () => {
  it('keeps the title and shows the tabs as one segmented bar', () => {
    const page = html(true);
    expect(page).toContain('Nutrition');
    const nav = page.match(/<nav aria-label="Nutrition"[^>]*>/)?.[0] ?? '';
    expect(nav).toContain('segTabs');
    expect(page).toContain('Recipes');
    expect(page).toContain('Meal plans');
    expect(css).toMatch(/\.segTabs \{[^}]*grid-auto-columns: minmax\(0, 1fr\)/);
    expect(css).toMatch(/\.segTabs \{[^}]*background: var\(--ct-fill\)[^}]*\}/);
  });

  it('makes the back button a round chevron that still says where it goes', () => {
    const back = tag(html(true), 'recipe-back');
    expect(back).toContain('aria-label="Recipes"');
    expect(back).toContain('href="/nutrition/recipes"');
    expect(back).toContain('roundButton');
    expect(html(true)).not.toContain('‹ Recipes');
  });

  // Drawing v3 (Luis, 31 Dec): Share is always a button; ⋯ holds only what is not one.
  it('orders the row: back, Edit with a pencil, Share with its icon, ⋯, shared or not', () => {
    for (const shared of [true, false]) {
      const page = html(shared);
      const order = ['data-testid="recipe-back"', 'data-testid="recipe-edit"', 'data-testid="recipe-share"', 'aria-label="More for this recipe"'];
      const found = order.map((needle) => at(page, needle));
      expect(found).toEqual([...found].sort((a, b) => a - b));
      expect(page.slice(found[1], found[2])).toContain('<svg');
      expect(page.slice(found[2], found[3])).toContain('<svg');
      expect(tag(page, 'recipe-edit')).toContain('href="/nutrition/recipes/r1/edit"');
      expect(tag(page, 'recipe-share')).toContain('aria-label="Share with clients"');
      expect(page).not.toContain('data-testid="recipe-unshare"');
    }
  });

  it('puts only Unshare (when shared) and Remove recipe in the ⋯ menu, each with an icon', () => {
    html(true);
    expect(menu.props!.items.map((i) => [i.label, i.hint ?? null, i.danger ?? false])).toEqual([
      ['Unshare…', 'Shared with 1 client now', false],
      ['Remove recipe…', null, true],
    ]);
    expect(menu.props!.items.every((i) => i.icon)).toBe(true);
    expect(menu.props!.sheetRows).toBe(true);
    html(false);
    expect(menu.props!.items.map((i) => i.label)).toEqual(['Remove recipe…']);
  });

  it('gives each tab a small icon', () => {
    const nav = html(true).match(/<nav aria-label="Nutrition"[\s\S]*?<\/nav>/)?.[0] ?? '';
    const links = nav.match(/<a [\s\S]*?<\/a>/g) ?? [];
    expect(links).toHaveLength(2);
    for (const link of links) expect(link).toContain('<svg');
    expect(css).toMatch(/\.segCurrent svg \{[^}]*color: var\(--ct-primary\)/);
  });

  // Luis, 31 Dec: at the largest text the icons go, so ⋯ stays on the row. In em, so it follows the text size.
  it('drops the Edit and Share icons when the text is large for the width', () => {
    expect(css).toMatch(/@container \(max-width: 17em\) \{\s*\.topButton svg \{ display: none; \}/);
  });

  it('puts the shared tag under the name, above the category chips', () => {
    for (const shared of [true, false]) {
      const page = html(shared);
      const label = at(page, 'data-testid="recipe-shared-label"');
      expect(label).toBeGreaterThan(at(page, 'data-testid="recipe-title"'));
      expect(label).toBeLessThan(at(page, 'Breakfast</'));
      expect(tag(page, 'recipe-shared-label').includes('whoNone')).toBe(!shared);
      expect(page.match(/data-testid="recipe-shared-label"/g)).toHaveLength(1);
    }
    expect(html(true)).toContain('Shared with 1');
    expect(html(false)).toContain('Not shared');
  });
});
