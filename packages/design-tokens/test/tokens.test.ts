import { describe, expect, it } from 'vitest';
import { colors, DEFAULT_APPEARANCE, EXERCISE_COLOR_TOKENS, parseAppearance, resolveTheme, toThemedCssVariables } from '../src/index';

describe('colour tokens (TH1, 2026-11-23)', () => {
  it('has the same names in both themes', () => {
    expect(Object.keys(colors.dark).sort()).toEqual(Object.keys(colors.light).sort());
  });

  it('matches the TH1 board', () => {
    expect(colors.light).toMatchObject({ bg: '#F3E9DE', card: '#FBF6F0', fill: '#E8D8C8', text: '#171717', text2: '#5F5750', copperText: '#8E5030', brand: '#B8734F', line: '#857A71', divider: '#E2D3C3' });
    expect(colors.dark).toMatchObject({ bg: '#171717', card: '#292725', fill: '#33302D', text: '#F3E9DE', text2: '#A69D94', copperText: '#D49A73', brand: '#B8734F', line: '#85796F', divider: '#49423C' });
  });

  it('keeps the older names as aliases of the roles', () => {
    for (const t of ['light', 'dark'] as const) {
      const c = colors[t];
      expect(c.ink).toBe(c.text);
      expect(c.inkMuted).toBe(c.text2);
      expect(c.surface).toBe(c.fill);
      expect(c.border).toBe(c.divider);
      expect(c.borderStrong).toBe(c.line);
      expect(c.danger).toBe(c.error);
    }
  });

  it('has no lime (UI rules §2.1: copper = primary)', () => {
    expect(Object.keys(colors.light)).not.toContain('lime');
    expect(Object.values(colors.light).map((v) => v.toUpperCase())).not.toContain('#C8F169');
  });
});

describe('appearance', () => {
  it('defaults the app to the phone and the coach site to dark', () => {
    expect(DEFAULT_APPEARANCE).toEqual({ app: 'system', web: 'dark' });
  });
  it('parses stored values and falls back on junk', () => {
    expect(parseAppearance('light', 'dark')).toBe('light');
    expect(parseAppearance('sepia', 'dark')).toBe('dark');
    expect(parseAppearance(undefined, 'system')).toBe('system');
  });
  it('resolves system from the device', () => {
    expect(resolveTheme('system', 'dark')).toBe('dark');
    expect(resolveTheme('system', null)).toBe('light');
    expect(resolveTheme('light', 'dark')).toBe('light');
  });
});

describe('web breakpoints (UI rules §1)', () => {
  it('has phone < 600, tablet 600–1199 and desktop ≥ 1200', async () => {
    const { breakpoints } = await import('../src/index');
    expect(breakpoints.tablet).toBe(600);
    expect(breakpoints.desktop).toBe(1200);
  });
});

describe('superset exercise palette (logger board, 2026-11-28)', () => {
  it('is blue, orange, teal, olive/yellow in that order, in both themes', () => {
    expect(EXERCISE_COLOR_TOKENS.map((t) => colors.light[t])).toEqual(['#173E73', '#A85B00', '#007A80', '#4F4700']);
    expect(EXERCISE_COLOR_TOKENS.map((t) => colors.dark[t])).toEqual(['#4E98E6', '#DB8A34', '#5EEAD4', '#F0E27C']);
  });

  it('has no pink (PO rule): every exercise colour leans away from magenta', () => {
    for (const t of ['light', 'dark'] as const) {
      for (const token of EXERCISE_COLOR_TOKENS) {
        const hex = colors[t][token];
        const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
        // Pink/magenta = red and blue both well above green.
        expect(r > g + 40 && b > g + 40).toBe(false);
      }
    }
  });

  it('becomes --ct-exercise1 … 4 custom properties', () => {
    const css = toThemedCssVariables();
    expect(css).toContain('--ct-exercise1:#173E73;');
    expect(css).toContain('--ct-exercise3:#5EEAD4;');
    expect(css).toContain('--ct-on-exercise:#FFFFFF;');
  });
});
