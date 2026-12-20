import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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

  it('My meal plan opens the Shopping list from the round button only', () => {
    const screen = read('(tabs)/(food)/meal-plan/index.tsx');
    expect(screen).toContain('<ShoppingListButton');
    expect(screen).not.toContain('title="Shopping list"');
  });
});
