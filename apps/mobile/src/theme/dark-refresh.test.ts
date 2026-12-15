import { colors, contrastRatio, type ColorToken } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { darkLiftStyle, REFRESH_DARK, REFRESH_EXTRA_DARK } from './dark-refresh';
import { REFRESH_LIGHT } from './light-refresh';

const D = REFRESH_DARK;
const X = REFRESH_EXTRA_DARK;

describe('dark-theme palette: Sumi Copper (owner 12 Dec, DT-1)', () => {
  it('uses the approved values', () => {
    expect(D.bg).toBe('#17191B');
    expect(D.card).toBe('#232527');
    expect(X.elevated).toBe('#2C2E30');
    expect(D.divider).toBe('#33363A');
    expect(D.text).toBe('#DBC6B4');
    expect(D.text2).toBe('#A79F97');
    expect(D.copperText).toBe('#E27D3D');
    expect(D.primary).toBe('#E27D3D');
    expect(D.onPrimary).toBe('#17191B');
    expect(X.primaryPressed).toBe('#8E5030');
    expect(D.onPressed).toBe('#FFFFFF');
    expect(D.brand).toBe('#E27D3D');
    expect(D.meter).toBe('#E27D3D');
    expect(D.fill).toBe('#2C2E30');
    expect(D.line).toBe('#7B7F83');
    expect(X.selectedTint).toBe('#42332B');
    expect(X.selectedEdge).toBe('#E27D3D');
    expect(X.tabBar).toBe('#1D1F21');
    expect(D.mine).toBe('#42332B');
  });

  it('keeps the aliases on their roles (border = divider, ink = text, surface = fill…)', () => {
    expect(D.border).toBe(D.divider);
    expect(D.ink).toBe(D.text);
    expect(D.inkMuted).toBe(D.text2);
    expect(D.surface).toBe(D.fill);
    expect(D.borderStrong).toBe(D.line);
    expect(D.surfaceSidebar).toBe(D.bg);
  });

  it('keeps "Done" green, the warning and status colours, the exercise colours and the body map as they are', () => {
    for (const k of ['success', 'successText', 'error', 'errorBg', 'warning', 'warningBg', 'info', 'exercise1', 'exercise2', 'mapSkin', 'selected', 'onSelected'] as ColorToken[]) {
      expect(D[k]).toBe(colors.dark[k]);
    }
  });

  it('is the shared token set (the coach website reads the same) and the Light refresh is the new Light too', () => {
    expect(colors.dark.bg).toBe(D.bg);
    expect(colors.dark.primary).toBe(D.primary);
    expect(REFRESH_LIGHT.bg).toBe(colors.light.bg);
    expect(REFRESH_LIGHT.primary).toBe('#4E6275');
  });

  // The mockup's contrast table (WCAG 2.2: 4.5 : 1 text, 3 : 1 icons, bars and field edges).
  const pairs: Array<[string, string, string, number]> = [
    ['text on page', D.text, D.bg, 4.5],
    ['text on card', D.text, D.card, 4.5],
    ['text on elevated', D.text, X.elevated, 4.5],
    ['secondary on card', D.text2, D.card, 4.5],
    ['secondary on elevated', D.text2, X.elevated, 4.5],
    ['secondary on chip', D.text2, D.fill, 4.5],
    ['light copper on card', D.copperText, D.card, 4.5],
    ['light copper on elevated', D.copperText, X.elevated, 4.5],
    ['light copper on the tab bar', D.copperText, X.tabBar, 4.5],
    ['light label on button copper (all primary buttons)', D.onPrimary, D.primary, 4.5],
    ['white label on deep copper (pressed)', D.onPressed, X.primaryPressed, 4.5],
    ['light label on small copper buttons', D.onPrimary, X.smallPrimary, 4.5],
    ['light label on the copper tint (selected)', D.text, X.selectedTint, 4.5],
    ['light text on my chat bubble', D.text, D.mine, 4.5],
    ['muted label on the disabled button', D.text2, X.disabled, 4.5],
    ['button copper fill vs page', D.primary, D.bg, 3],
    ['copper hairline on the tint (selected edge)', X.selectedEdge, D.bg, 3],
    ['field edge on page', D.line, D.bg, 3],
    ['field edge on card', D.line, D.card, 3],
    ['field edge on the input fill', D.line, X.input, 3],
    ['done on elevated', D.successText, X.elevated, 4.5],
    ['overdue on card', D.error, D.card, 4.5],
    ['light text on the feature card', X.onFeature, X.feature, 4.5],
    ['muted on the feature card', X.onFeature2, X.feature, 4.5],
    ['copper on the feature card', X.orangeOnFeature, X.feature, 4.5],
    ['copper icons on card', D.brand, D.card, 3],
  ];
  it.each(pairs)('%s passes', (_name, fg, bg, min) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(min);
  });

  it('primary copper #E27D3D is AA text on the page and cards (it replaced the failing light copper); secondary copper #B8734F is marks only', () => {
    expect(contrastRatio(D.copperText, D.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#B8734F', D.card)).toBeLessThan(4.5);
  });
});

describe('gate off (and Light) look exactly as before', () => {
  it('no lift: the view gets no border or shadow', () => {
    for (const k of ['card', 'elevated', 'feature', 'button', 'tabBar', 'outline', 'segment'] as const) expect(darkLiftStyle(k, false)).toBeNull();
    expect(darkLiftStyle('card', true)).toMatchObject({ borderWidth: 1, borderColor: 'transparent' }); // Dark cards are tonal: no border
    expect(darkLiftStyle('segment', true)).toMatchObject({ borderWidth: 1, borderColor: '#E27D3D' });
  });

  it('no glow: dark shadows are black and low', () => {
    for (const k of ['card', 'elevated', 'feature'] as const) expect(JSON.stringify(darkLiftStyle(k, true)?.boxShadow)).not.toMatch(/rgba\((?!0, 0, 0)/);
  });
});
