import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Source checks: the screen uses hooks and native parts, so the wiring is read from the file (as recipe-page-look.test.ts does).
const screen = fs.readFileSync(path.join(__dirname, '../app/(app)/food/custom.tsx'), 'utf8');

describe('Create a food / Edit food at large text (wiring)', () => {
  it('the title uses the app-wide title cap, so "Create a food" keeps its words whole', () => {
    expect(screen).toContain('<Text style={[foodText.title, styles.flex]} accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_SCALE}>');
    expect(screen).toMatch(/import \{[^}]*\bTITLE_MAX_SCALE\b[^}]*\} from '@\/theme\/theme';/);
  });

  it("every number card gets the phone's text size", () => {
    expect(screen).toContain('const { fontScale } = useWindowDimensions();');
    for (const card of ['LabelNumbersCard', 'PerAmountCard', 'NutrientCards']) expect(screen).toMatch(new RegExp(`<${card} form=\\{form\\} [^\\n]* fontScale=\\{fontScale\\} />`));
  });
});
