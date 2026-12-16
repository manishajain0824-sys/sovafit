import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors, contrastRatio } from '@caltracker/design-tokens';
import { DARK_REFRESH_TOKENS } from '@/lib/dark-refresh';
import { REFRESH_TOKENS } from '@/lib/light-refresh';

// The row action toast (row-toast.tsx): the running one is inverted (painter G7), the failed one stays on the card so
// its red error line and the secondary Dismiss button read as they do everywhere else. Both at least 4.5:1, every look.
const LOOKS = {
  light: colors.light,
  'light refresh': { ...colors.light, ...REFRESH_TOKENS },
  dark: colors.dark,
  'dark refresh': { ...colors.dark, ...DARK_REFRESH_TOKENS },
};
const css = readFileSync(join(__dirname, 'row-toast.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe.each(Object.entries(LOOKS))('row toast in %s', (_look, c) => {
  it('the running toast: background colour on the text colour', () => {
    expect(contrastRatio(c.bg, c.text)).toBeGreaterThanOrEqual(4.5);
  });
  it('the error toast: the error line and Dismiss (ink) on the card', () => {
    expect(contrastRatio(c.error, c.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c.ink, c.card)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the toast CSS', () => {
  it('inverts the running toast and puts the error toast on the card', () => {
    expect(css).toMatch(/\.toast \{[^}]*background: var\(--ct-text\)[^}]*color: var\(--ct-bg\)/);
    expect(css).toMatch(/\.toast\.toastError \{[^}]*background: var\(--ct-card\)[^}]*color: var\(--ct-ink\)/);
  });
  it('the component gives the error toast its class', () => {
    const tsx = readFileSync(join(__dirname, 'row-toast.tsx'), 'utf8');
    expect(tsx).toMatch(/\{`\$\{styles\.toast\} \$\{styles\.toastError\}`\}[\s\S]*<ErrorText/);
  });
});
