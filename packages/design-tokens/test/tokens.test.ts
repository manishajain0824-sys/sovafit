import { describe, expect, it } from 'vitest';
import { colors, contrastRatio, DEFAULT_APPEARANCE, EXERCISE_COLOR_TOKENS, parseAppearance, recipeTagColors, resolveTheme, toThemedCssVariables } from '../src/index';

describe('colour tokens (TH1, 2026-11-23)', () => {
  it('has the same names in both themes', () => {
    expect(Object.keys(colors.dark).sort()).toEqual(Object.keys(colors.light).sort());
  });

  it('matches the TH1 board', () => {
    expect(colors.light).toMatchObject({ bg: '#F0F0ED', card: '#FFFFFF', fill: '#F6F6F4', text: '#292D32', text2: '#41464B', text3: '#63676C', copperText: '#4E6275', accentText: '#4E6275', brand: '#687D91', line: '#7E8A96', divider: '#DCE2E6' });
    expect(colors.dark).toMatchObject({ bg: '#17191B', card: '#232527', fill: '#2C2E30', text: '#F3E9DE', text2: '#C9C0B7', copperText: '#D77E47', accentText: '#D77E47', brand: '#E27D3D', line: '#7B7F83', divider: '#303234' });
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
  it("the meal plan's under-goal blue is the drawing's, a step darker in Light so it reads on the column fill", () => {
    expect([colors.light.under, colors.dark.under]).toEqual(['#2a66cc', '#6fa8ff']);
  });
});

describe('the whose-recipe tag (Luis, 31 Dec 2026)', () => {
  it('keeps its 12 px words readable on both tags in both themes', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const tag of [recipeTagColors[scheme].coach, recipeTagColors[scheme].member]) expect(contrastRatio(tag.text, tag.bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
