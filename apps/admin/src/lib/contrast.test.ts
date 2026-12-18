import { contrastRatio } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { adminTokenCss } from './theme';

/** WCAG contrast of the colours the admin pages actually use, in both themes: 4.5 for text, 3 for UI shapes. */
const css = adminTokenCss();
const split = css.indexOf(':root[data-theme="dark"]{');
const vars = (block: string) => Object.fromEntries([...block.matchAll(/--ct-([a-z0-9-]+):(#[0-9A-Fa-f]{6}|rgba?\([^)]*\))[;}]/g)].map((m) => [m[1]!, m[2]!]));
const light = vars(css.slice(0, split));
const themes = { light, dark: { ...light, ...vars(css.slice(split, css.indexOf('@media'))) } };

const TEXT: Array<[string, string]> = [
  ['text', 'bg'], ['text', 'card'], ['text', 'fill'], ['text2', 'bg'], ['text2', 'card'], ['text', 'surface-sidebar'], ['text2', 'surface-sidebar'],
  ['on-primary', 'primary'], ['success-text', 'success-bg'], ['text', 'warning-bg'], ['text', 'error-bg'],
];
const UI: Array<[string, string]> = [['primary', 'bg'], ['primary', 'card'], ['control-edge', 'bg'], ['control-edge', 'card'], ['text', 'bg'], ['error', 'card']];

describe.each(Object.entries(themes))('%s theme contrast', (_name, t) => {
  it.each([...TEXT.map((p) => [...p, 4.5] as const), ...UI.map((p) => [...p, 3] as const)])('%s on %s is at least %d', (fg, bg, min) => {
    expect(t[fg], fg).toBeDefined();
    expect(t[bg], bg).toBeDefined();
    expect(contrastRatio(t[fg]!, t[bg]!)).toBeGreaterThanOrEqual(min);
  });
});
