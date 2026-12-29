import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(join(__dirname, '..', 'app', '(app)', 'coach-meals', '[id].tsx'), 'utf8');

/** The coach's shared recipe draws its own steps; they follow the recipe page at large text (Manager, 27 Dec 2026). */
describe("the coach recipe's steps at large text", () => {
  it('puts the number above its step from text scale 1.5: list, row and text together', () => {
    expect(page).toMatch(/const \{ fontScale \} = useWindowDimensions\(\);/);
    expect(page).toMatch(/const stacked = stepLayout\(fontScale\);/);
    expect(page).toMatch(/style=\{\[painterCardStyle\('l1', scheme\), \{ gap: space\[3\] \}, stacked\?\.list\]\}/);
    expect(page).toMatch(/style=\{\[styles\.step, \{ gap: space\[3\] \}, stacked\?\.row\]\}/);
    expect(page).toMatch(/style=\{\[text\('body'\), styles\.flex, stacked\?\.text\]\}/);
  });
  it('grows the number circle with the number, which stops growing at twice its size (it was cut in a fixed 24 pt dot)', () => {
    expect(page).toMatch(/style=\{\[styles\.stepNumber, \{ borderRadius: radius\.pill \}, stepDotSize\(fontScale, 24\)\]\}/);
    expect(page).toMatch(/style=\{\[text\('caption'\), styles\.stepNumberText\]\} maxFontSizeMultiplier=\{STEP_NUMBER_MAX_SCALE\}/);
  });
  it('keeps the normal size as drawn: a row, the number in a 24 pt dot beside the words', () => {
    expect(page).toContain("step: { flexDirection: 'row', alignItems: 'flex-start' },");
    expect(page).toContain('stepNumber: { width: 24, height: 24, marginTop: 1,');
  });
  it('still reads each step out as one item: "Step 2. …"', () => {
    expect(page).toContain('accessible accessibilityLabel={`Step ${i + 1}. ${step}`}');
  });
});
