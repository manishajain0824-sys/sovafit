import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The − and + sit in fixed 44 pt circles: at the largest text size an uncapped sign is cut off (seen on the phone).
describe('the servings steppers keep their signs inside the circle', () => {
  it.each(['cook-servings', 'recipe-amount-sheet'])('%s caps both signs', (name) => {
    const source = readFileSync(new URL(`../components/food/${name}.tsx`, import.meta.url), 'utf8');
    const signs = [...source.matchAll(/<Text([^>]*)>[−+]<\/Text>/g)];
    expect(signs).toHaveLength(2);
    for (const [, props] of signs) expect(props).toContain('maxFontSizeMultiplier={1.4}');
  });
});
