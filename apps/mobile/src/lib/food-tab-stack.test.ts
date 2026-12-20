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
    for (const f of ['index', 'shopping', 'swap', 'from-plan', 'pick', 'review']) {
      expect(existsSync(app(`(tabs)/(food)/meal-plan/${f}.tsx`))).toBe(true);
      expect(existsSync(app(`meal-plan/${f}.tsx`))).toBe(false);
    }
    expect(read('_layout.tsx')).not.toContain('meal-plan/');
  });

  it('every Food screen lives in the Food stack; the logging sheets stay sheets', () => {
    const layout = read('(tabs)/(food)/_layout.tsx');
    for (const dir of ['food', 'recipes', 'coach-meals']) {
      expect(existsSync(app(dir))).toBe(false);
      expect(read('_layout.tsx')).not.toContain(`name="${dir}/`);
    }
    for (const f of ['add', 'meal', 'search', 'detail', 'logged-meal', 'custom', 'scan', 'goals']) {
      expect(existsSync(app(`(tabs)/(food)/food/${f}.tsx`))).toBe(true);
      expect(layout).toContain(`<Stack.Screen name="food/${f}" options={{ presentation: 'modal' }} />`);
    }
    for (const f of ['recipes/index', 'recipes/[id]', 'recipes/edit', 'coach-meals/index', 'coach-meals/[id]']) expect(existsSync(app(`(tabs)/(food)/${f}.tsx`))).toBe(true);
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
      ['/food', '/food/add', '/food/custom', '/food/detail', '/food/goals', '/food/logged-meal', '/food/meal', '/food/scan', '/food/search', '/meal-plan', '/meal-plan/from-plan', '/meal-plan/pick', '/meal-plan/review', '/meal-plan/shopping', '/meal-plan/swap', '/recipes', '/recipes/[id]', '/recipes/edit', '/coach-meals', '/coach-meals/[id]'].sort(),
    );
  });

  it('My meal plan opens the Shopping list from the round button only', () => {
    const screen = read('(tabs)/(food)/meal-plan/index.tsx');
    expect(screen).toContain('<ShoppingListButton');
    expect(screen).not.toContain('title="Shopping list"');
  });
});
