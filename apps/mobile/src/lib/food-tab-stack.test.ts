import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// MJ, 20 Dec (Q3): My meal plan, Shopping list and the other plan screens keep the bottom tab bar, so the Food tab is a
// stack of its own. The group "(food)" keeps every link the same: /food, /meal-plan, /meal-plan/shopping …
const app = (p: string) => join(__dirname, '../app/(app)', p);
const read = (p: string) => readFileSync(app(p), 'utf8');

describe('Food tab stack', () => {
  it('the Food tab is the (food) group, a stack that starts on the Food screen', () => {
    expect(read('(tabs)/_layout.tsx')).toContain('name="(food)"');
    const layout = read('(tabs)/(food)/_layout.tsx');
    expect(layout).toContain("initialRouteName: 'food'");
    expect(layout).toContain('<Stack');
    expect(existsSync(app('(tabs)/food.tsx'))).toBe(false);
    expect(existsSync(app('(tabs)/(food)/food.tsx'))).toBe(true);
  });

  it('the meal plan screens live in the Food stack (tab bar shown), not over the tabs', () => {
    for (const f of ['index', 'swap', 'from-plan', 'pick', 'review']) {
      expect(existsSync(app(`(tabs)/(food)/meal-plan/${f}.tsx`))).toBe(true);
      expect(existsSync(app(`meal-plan/${f}.tsx`))).toBe(false);
    }
    expect(read('_layout.tsx')).not.toContain('meal-plan/index');
  });

  // Look-check v21: mockup screen 6 draws no tab bar, so the Shopping list stays in the outer stack, over the tabs.
  it('the Shopping list shows over the tabs (no tab bar), as in the mockup', () => {
    expect(existsSync(app('meal-plan/shopping.tsx'))).toBe(true);
    expect(existsSync(app('(tabs)/(food)/meal-plan/shopping.tsx'))).toBe(false);
    expect(read('_layout.tsx')).toContain('name="meal-plan/shopping"');
  });

  // PR 734 review: a screen opened from another tab must close / go Back to that tab. A route inside the Food tab's stack
  // makes the router switch to the Food tab first (so Back landed on Food). A screen in the outer (app) stack is shown
  // over the whole tab navigator instead: closing it reveals whatever was under it (Today, Community, Food, My meal plan).
  /** Which navigator a URL's screen belongs to: 'tab' (the Food tab's own stack: opening it switches tab) or 'over-tabs'. */
  const owner = (url: string): 'tab' | 'over-tabs' => {
    for (const f of [`${url}.tsx`, `${url}/index.tsx`]) {
      if (existsSync(app(`(tabs)/(food)${f}`))) return 'tab';
      if (existsSync(app(`.${f}`))) return 'over-tabs';
    }
    throw new Error(`no screen for ${url}`);
  };

  it.each([
    ['Today', '../components/today/today-cards.tsx'],
    ['Community notifications', '../app/(app)/community/notifications.tsx'],
    ['the coach meals button', '../components/coach/coach-meals-button.tsx'],
    ['the add-food sheet', '../app/(app)/food/add.tsx'],
  ])('everything %s opens in Food sits over the tabs, so Back returns there', (_where, file) => {
    const src = readFileSync(join(__dirname, file), 'utf8');
    const urls = [...src.matchAll(/'(\/(?:food|recipes|coach-meals|meal-plan)[a-z/[\]-]*)'/g)].map((m) => m[1] ?? '');
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect([u, owner(u)]).toEqual([u, 'over-tabs']);
  });

  it('recipes and coach meals stay over the tabs (opened from Today, Community and the coach)', () => {
    for (const u of ['/recipes', '/recipes/[id]', '/recipes/edit', '/coach-meals', '/coach-meals/[id]']) expect(owner(u)).toBe('over-tabs');
    expect(read('(tabs)/(food)/_layout.tsx')).not.toMatch(/name="(recipes|coach-meals)\//);
    expect(read('_layout.tsx')).toContain('<Stack.Screen name="recipes/[id]" />');
  });

  describe('logging sheets close back to where they were opened', () => {
    const SHEETS = ['add', 'meal', 'search', 'detail', 'logged-meal', 'custom', 'scan', 'goals'];

    it.each(SHEETS)('/food/%s is a sheet over the tabs, not a screen of the Food tab', (f) => {
      expect(owner(`/food/${f}`)).toBe('over-tabs');
      expect(read('_layout.tsx')).toContain(`<Stack.Screen name="food/${f}" options={{ presentation: 'modal' }} />`);
      expect(read('(tabs)/(food)/_layout.tsx')).not.toContain(`name="food/${f}"`);
    });

    it.each([
      ['Today', '../components/today/today-cards.tsx'],
      ['the Food tab', '../app/(app)/(tabs)/(food)/food.tsx'],
      ['My meal plan', '../app/(app)/(tabs)/(food)/meal-plan/index.tsx'],
    ])('%s opens the sheets by their plain URL, so closing returns there', (_where, file) => {
      const src = readFileSync(join(__dirname, file), 'utf8');
      const opened = [...src.matchAll(/'\/food\/([a-z-]+)'/g)].map((m) => m[1] ?? '');
      expect(opened.length).toBeGreaterThan(0);
      for (const f of opened) expect(owner(`/food/${f}`)).toBe('over-tabs');
      expect(src).not.toContain('(food)/food/');
    });
  });

  // Deep links and every router.push keep working: the moves change no URL, and no two screens share one.
  it('keeps every Food URL as it was and unique across the app', () => {
    const root = join(__dirname, '../app');
    const files: string[] = [];
    const walk = (d: string) => readdirSync(d).forEach((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : /\.tsx$/.test(n) && !n.startsWith('_') && !n.startsWith('+') && files.push(relative(root, join(d, n)))));
    walk(root);
    const url = (f: string) => '/' + f.replace(/\.tsx$/, '').split('/').filter((s) => !/^\(.*\)$/.test(s) && s !== 'index').join('/');
    const urls = files.map(url);
    expect(new Set(urls).size).toBe(urls.length);
    const food = files.filter((f) => f.startsWith('(app)/(tabs)/(food)/')).map(url).sort();
    expect(food).toEqual(
      ['/food', '/meal-plan', '/meal-plan/from-plan', '/meal-plan/pick', '/meal-plan/review', '/meal-plan/swap'].sort(),
    );
  });

  it('My meal plan opens the Shopping list from the round button only', () => {
    const screen = read('(tabs)/(food)/meal-plan/index.tsx');
    expect(screen).toContain('<ShoppingListButton');
    expect(screen).not.toContain('title="Shopping list"');
  });
});
