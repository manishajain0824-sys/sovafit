import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Drawing v7 (calories and macros left, Luis 28 Dec). jsdom has no layout, so these read the CSS.
const css = readFileSync(join(__dirname, 'plans.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const start = css.indexOf('.cellKcal, .totalRoom, .dayCol {');
const part = start < 0 ? '' : css.slice(start);
const rule = (selector: string, from = part) => new RegExp(`(?<![\\w-])${selector.replace(/[\\^$.*+?()[\]{}|]/g, (c) => `\\${c}`)} \\{([^}]*)\\}`).exec(from)?.[1] ?? '';
const block = (head: string) => {
  const i = part.indexOf(head);
  if (i < 0) return '';
  let depth = 0;
  for (let j = part.indexOf('{', i); j < part.length; j++) {
    if (part[j] === '{') depth++;
    if (part[j] === '}' && --depth === 0) return part.slice(i, j + 1);
  }
  return '';
};
const wide = block('@container (min-width: 600px)');
const phone = block('@container (max-width: 599.98px)');

describe('week grid, 600 px and up', () => {
  it('outlines one column per day behind its cells', () => {
    expect(rule('.page .grid', wide)).toContain('isolation: isolate');
    const col = rule('.page .grid .dayCol', wide);
    expect(col).toContain('position: absolute');
    expect(col).toContain('z-index: -1');
    expect(col).toContain('border: 1px solid var(--ct-control-edge)');
    expect(col).toContain('border-radius: 16px');
  });
  it('a meal shows its kcal, not its names; the Day total shows its number only', () => {
    expect(rule('.page .grid .cell:has(> .cellKcal) > :not(.cellKcal)', wide)).toContain('display: none');
    expect(rule('.page .grid .totals > :not(.totalRoom)', wide)).toContain('display: none');
  });
  it('blue under, red over, green tick', () => {
    expect(rule('.page .grid .diff[data-kind=\'under\']', wide)).toContain('color: var(--ct-under)');
    expect(rule('.page .grid .diff[data-kind=\'over\']', wide)).toContain('color: var(--ct-error)');
    expect(rule('.page .grid .diff[data-kind=\'meets\']', wide)).toContain('color: var(--ct-success-text)');
    // Colours are tokens only (styles.test.ts): --ct-under is the drawing's blue in both themes.
    expect(part).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});

describe('phone (not drawn): stays as it was', () => {
  it('hides the new rows, numbers and outlines', () => {
    // The whole row: hiding only its cells left four empty boxes under Day total.
    expect(rule('.page .grid .diffRow', phone)).toContain('display: none');
    expect(rule('.cellKcal, .totalRoom, .dayCol')).toContain('display: none');
  });
});

describe('narrow columns (600 to 719 px)', () => {
  it('the difference values are smaller, so they clear the column lines', () => {
    const narrow = block('@container (min-width: 600px) and (max-width: 719.98px)');
    expect(rule('.page .grid .diff', narrow)).toContain('font-size: 13px');
    expect(rule('.page .grid .diffMark', narrow)).toContain('margin-right: 2px');
  });
});

describe('add-a-meal drawer box', () => {
  it('has the accent line, the bar and the Use chip as drawn', () => {
    expect(rule('.leftBox')).toContain('border-left: 4px solid var(--ct-primary)');
    expect(rule('.leftBar')).toContain('height: 10px');
    expect(rule('.leftTyped')).toContain('opacity: 0.45');
    expect(rule('.useChip')).toContain('min-height: 44px');
  });

  it('the empty-meals line is regular weight and small enough for one line', () => {
    const line = rule('.leftSub.leftEmpty');
    expect(line).toContain('font-weight: 400');
    expect(line).toContain('font-size: 12px');
  });

  it('the arrow and tick are no smaller than 12px', () => {
    expect(css).toMatch(/\.diffMark \{[^}]*font-size: 12px/);
  });

  it('nothing inside a column paints over its outline: no band behind Day goal or Day total', () => {
    expect(rule('.page .grid .tgRowIpad, .page .grid .totalRow', wide)).toContain('background: none');
    expect(rule('.page .grid .totals', wide)).toContain('margin: 5px 1px 0');
  });

  it('the Day goal and Day total names are plain, level with the Calories name (no pill, as drawn)', () => {
    const label = rule('.page .grid .tgRowIpad .totalsLabel, .page .grid .totalRow .totalsLabel', wide);
    expect(label).toContain('background: none');
    expect(label).toContain('padding-left: 0');
  });
});
