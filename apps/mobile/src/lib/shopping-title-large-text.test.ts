import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Source check, as custom-food-large-text.test.ts does: the screen uses hooks and native parts.
const screen = fs.readFileSync(path.join(__dirname, '../app/(app)/meal-plan/shopping.tsx'), 'utf8');

describe('Shopping list at large text (wiring)', () => {
  it('the title uses the app-wide title cap, so "Shopping" is not split inside the word', () => {
    expect(screen).toMatch(/<Text style=\{\[foodText\.title, styles\.title\]\} accessibilityRole="header" maxFontSizeMultiplier=\{TITLE_MAX_SCALE\} testID="shopping-title">/);
    expect(screen).toMatch(/import \{[^}]*\bTITLE_MAX_SCALE\b[^}]*\} from '@\/theme\/theme';/);
  });
});
