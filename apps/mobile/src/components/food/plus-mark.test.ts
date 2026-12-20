import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Phone check ccc8431b (C3): the Create "+" was drawn in onPrimary (for copper buttons) on a surface bar button, so it was
// invisible in Light. Surface buttons pass the ink colour, like Scan and Photo; filled buttons keep the default.
describe('PlusMark colour', () => {
  const read = (p: string) => readFileSync(join(__dirname, p), 'utf8');
  it('takes a colour, defaulting to onPrimary for copper-filled buttons', () => {
    expect(read('meal-type-icon.tsx')).toMatch(/PlusMark\(\{ size = 18, color = palette\.onPrimary \}/);
  });
  it('the Create bar button (a surface button) draws it in ink', () => {
    expect(read('../../app/(app)/(tabs)/(food)/food/add.tsx')).toMatch(/icon=\{<PlusMark size=\{18\} color=\{palette\.ink\} \/>\} testID="add-meal-create"/);
  });
});
