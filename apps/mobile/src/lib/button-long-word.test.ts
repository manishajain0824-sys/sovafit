import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The phone tests have no renderer: this reads the button's source (the sizes themselves: word-fit.test.ts).
const button = readFileSync(join(__dirname, '..', 'components', 'ui', 'button.tsx'), 'utf8');

describe('a button label of several words at large text', () => {
  it('is measured only at large text, less its side room and a spinner or icon', () => {
    expect(button).toContain('{...(large ? { onLayout:');
    expect(button).toContain('longWordMaxScale(title, fontSize ?? 0, faceWidth - 2 * FACE_SIDE - besideLabel, fontScale)');
    expect(button).toContain('const besideLabel = icon || busy ? ICON_ROOM : 0;');
    expect(button).toContain('paddingHorizontal: FACE_SIDE');
  });

  it('leaves one-word labels to buttonLabelFit, and never goes past a limit the screen gave', () => {
    expect(button).toContain('oneWord.numberOfLines ? undefined : longWordMaxScale(');
    expect(button).toContain('maxFontScale && wordScale ? Math.min(maxFontScale, wordScale) : maxFontScale ?? wordScale');
  });
});
