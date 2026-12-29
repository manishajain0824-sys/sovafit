import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The week grid broke meal names mid-word at iPad widths ("Breakf / ast"). From 600 px up: whole words only, at most
// three lines, day columns as wide as their longest word (the grid scrolls sideways if seven do not fit). jsdom has no
// layout, so these read the CSS.
const css = readFileSync(join(__dirname, 'plans.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const block = /@container \(min-width: 600px\) \{\s*(\.grid \{ grid-template-columns[\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
const rule = (selector: string) => new RegExp(`(?<![\\w-])${selector.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')} \\{([^}]*)\\}`).exec(block)?.[1] ?? '';

describe('meal names in the week grid (600 px and up)', () => {
  it('a day column is never narrower than its longest word, and the grid scrolls sideways if need be', () => {
    expect(rule('.grid')).toContain('repeat(7, minmax(min-content, 1fr))');
    expect(rule('.grid')).toContain('overflow-x: auto');
  });
  it('breaks between words only and stops after three lines', () => {
    expect(rule('.grid .itemName')).toContain('overflow-wrap: break-word');
    expect(rule('.grid .itemName')).toContain('-webkit-line-clamp: 3');
    expect(rule('.grid .itemName')).toContain('overflow: hidden');
  });
  it('gives the choice boxes less padding', () => {
    expect(rule('.grid .opt')).toContain('padding: 4px 2px');
  });
});
