import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DESCRIPTION_LINES, descriptionIsLong } from './recipes-logic';

// "See more" never showed on iPhone: the page counted the lines of the description it had already cut to 2 lines, and
// iOS reports only the lines it draws. The count now comes from an unseen, uncut copy of the same words.
const page = readFileSync(fileURLToPath(new URL('../app/(app)/recipes/[id].tsx', import.meta.url)), 'utf8');
const visible = page.slice(page.indexOf('testID="recipe-description-measure"'), page.indexOf('testID="recipe-description-toggle"'));

describe('recipe description: See more', () => {
  it('a long description (more lines than the page shows) gets See more', () => {
    expect(DESCRIPTION_LINES).toBe(2);
    expect(descriptionIsLong(3)).toBe(true);
    expect(descriptionIsLong(9)).toBe(true);
  });
  it('a short description (it fits) gets none', () => {
    expect(descriptionIsLong(0)).toBe(false);
    expect(descriptionIsLong(1)).toBe(false);
    expect(descriptionIsLong(2)).toBe(false);
  });
  it('the lines are counted on an uncut copy: same words and text style, never drawn, never read out, never touched', () => {
    const copy = page.slice(page.lastIndexOf('<Text', page.indexOf('testID="recipe-description-measure"')), page.indexOf('testID="recipe-description-measure"'));
    expect(copy).not.toContain('numberOfLines');
    expect(copy).toContain('onTextLayout={(e) => setDescLong(descriptionIsLong(e.nativeEvent.lines.length))}');
    expect(copy).toContain('style={[font(500, 13.5), styles.descriptionText, styles.measure]}');
    expect(copy).toContain('accessibilityElementsHidden');
    expect(copy).toContain('importantForAccessibility="no-hide-descendants"');
    expect(copy).toContain('pointerEvents="none"');
    expect(page).toMatch(/measure: \{ position: 'absolute', left: 0, right: 0, opacity: 0 \}/);
  });
  it('the description people see is cut to those lines until it is opened, and no longer counts its own lines', () => {
    expect(visible).toContain('numberOfLines={descOpen ? undefined : DESCRIPTION_LINES}');
    expect(visible).not.toContain('onTextLayout');
    expect(visible).toContain("title={descOpen ? 'See less' : 'See more'}");
  });
});
