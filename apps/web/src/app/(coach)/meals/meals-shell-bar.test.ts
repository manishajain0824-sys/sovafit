import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

// The Nutrition bar on a quick recipe's pages (Luis chat's look review, 30 Dec). It lives here, not in nutrition/,
// because only files inside meals/ may import from meals/ (scripts/ci/web-feature-map.tsv).
vi.mock('@/app/(coach)/notifications/bell', () => ({ NotificationBell: () => createElement('button', { 'data-bell': true }) }));

const { MealsShell } = await import('./meals-shell');

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('the bar on a quick recipe\'s pages', () => {
  it('shows on a quick recipe\'s pages at every width, under the title, with the bell only where it was (wide)', () => {
    const shell = renderToStaticMarkup(createElement(MealsShell, null, createElement('p', { 'data-panel': true })));
    const order = ['>Nutrition', '<nav aria-label="Nutrition"', 'data-panel'].map((n) => shell.indexOf(n));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
    expect(shell).toMatch(/<span class="[^"]*wideBell[^"]*"><button data-bell="true">/);
    const css = read('./meals.module.css');
    expect(css).not.toMatch(/\.header \{ display: none; \}/);
    expect(css).toMatch(/@container \(max-width: 899\.98px\) \{\s*\.wideBell \{ display: none; \}/);
  });
});
