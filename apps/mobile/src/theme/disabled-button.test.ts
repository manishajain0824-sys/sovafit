import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { colors, contrastRatio } from '@caltracker/design-tokens';
import { REFRESH_DARK } from './dark-refresh';
import { REFRESH_LIGHT } from './light-refresh';

// Design review of #216: a disabled button ("Ask again") was 2.45 : 1 in Light and 3.06 : 1 in Dark. Every variant now
// shows its label (text2) on the muted fill, with no outline, shadow or press (components/ui/button.tsx).
describe('disabled button label', () => {
  const themes = {
    light: colors.light,
    dark: colors.dark,
    'light refresh': REFRESH_LIGHT,
    'dark refresh': REFRESH_DARK,
  };
  for (const [name, c] of Object.entries(themes)) {
    it(`reads at 4.5 : 1 or more on the muted fill in ${name}`, () => {
      expect(contrastRatio(c.text2, c.fill)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('uses the muted fill and label for every variant, not a faded face', () => {
    const src = readFileSync(new URL('../components/ui/button.tsx', import.meta.url), 'utf8');
    expect(src).toContain('const muted = off && !photoPill;');
    expect(src).toContain('muted && { backgroundColor: colors.fill }');
    expect(src).toContain('muted ? colors.text2');
    expect(src).toContain('!muted && (lift(');
  });
});
