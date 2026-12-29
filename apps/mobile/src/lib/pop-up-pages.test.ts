import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { POP_UP_PAGES, popUpsToClose, type NavState } from './pop-up-pages';

const stack = (...routes: Array<string | { name: string; state: NavState }>): NavState => ({
  type: 'stack',
  index: routes.length - 1,
  routes: routes.map((r) => (typeof r === 'string' ? { name: r } : r)),
});

describe('popUpsToClose', () => {
  it('leaves ordinary pages alone', () => {
    expect(popUpsToClose(stack({ name: '(app)', state: stack('(tabs)', 'progress-detail/body') }))).toEqual([]);
    expect(popUpsToClose(undefined)).toEqual([]);
  });

  it('closes the pop-ups and what was opened from them, down to the ordinary page', () => {
    expect(popUpsToClose(stack({ name: '(app)', state: stack('(tabs)', 'progress-detail/body', 'food/add', 'food/search', 'settings') }))).toEqual([3]);
  });

  it('then the ones inside the tab under them', () => {
    const food = stack('index', 'meal-plan/index', 'meal-plan/from-plan');
    const tabs = { name: '(tabs)', state: { type: 'tab', index: 1, routes: [{ name: '(today)', state: stack('index', 'food/add') }, { name: '(food)', state: food }] } };
    expect(popUpsToClose(stack({ name: '(app)', state: stack(tabs, 'food/add') }))).toEqual([1, 1]);
  });

  it('never tries to close a stack’s first page', () => {
    expect(popUpsToClose(stack({ name: '(app)', state: stack('food/add') }))).toEqual([]);
  });
});

it('the list is every page a layout shows as a pop-up', () => {
  const app = join(__dirname, '../app');
  const found = (readdirSync(app, { recursive: true }) as string[])
    .filter((f) => f.endsWith('_layout.tsx'))
    .flatMap((f) => readFileSync(join(app, f), 'utf8').split('<Stack.Screen').slice(1))
    .filter((s) => /presentation:/.test(s.split('/>')[0] ?? ''))
    .map((s) => /name="([^"]+)"/.exec(s)?.[1]);
  expect(found.sort()).toEqual([...POP_UP_PAGES].sort());
});
