import { colors, contrastRatio, type ColorToken } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { darkLiftStyle, REFRESH_DARK, REFRESH_EXTRA_DARK } from './dark-refresh';
import { REFRESH_LIGHT } from './light-refresh';

const D = REFRESH_DARK;
const X = REFRESH_EXTRA_DARK;

describe('dark-theme refresh palette (approved mockup, 3 Dec 2026)', () => {
  it('uses the approved values', () => {
    expect(D.bg).toBe('#121211');
    expect(D.card).toBe('#201E1C');
    expect(X.elevated).toBe('#292522');
    expect(D.divider).toBe('#39332E');
    expect(D.text).toBe('#F3E9DE');
    expect(D.text2).toBe('#A99D91');
    expect(D.copperText).toBe('#D49A73');
    expect(D.primary).toBe('#9A5835');
    expect(D.onPrimary).toBe('#F3E9DE');
    expect(X.primaryPressed).toBe('#8E5030');
    expect(D.brand).toBe('#B8734F');
    expect(D.meter).toBe('#B8734F');
    expect(D.fill).toBe('#332E2A');
    expect(D.line).toBe('#7A6E63');
    expect(X.selectedTint).toBe('#3A2A20');
    expect(X.selectedEdge).toBe('#B8734F');
    expect(X.tabBar).toBe('#0D0D0C');
    expect(D.mine).toBe('#4A3528');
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

  it('does not touch the shared tokens (the coach website) or the light refresh', () => {
    expect(colors.dark.bg).toBe('#171717');
    expect(colors.dark.primary).toBe('#B8734F');
    expect(REFRESH_LIGHT.bg).toBe('#F1E7DC');
    expect(REFRESH_LIGHT.primary).toBe('#D96828');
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
    ['light label on deep copper (pressed)', D.onPrimary, X.primaryPressed, 4.5],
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
    ['light copper on the feature card', X.orangeOnFeature, X.feature, 4.5],
    ['copper icons on card', D.brand, D.card, 3],
  ];
  it.each(pairs)('%s passes', (_name, fg, bg, min) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(min);
  });

  it('copper is never text: button copper and brand fail 4.5 : 1 on the cards, so words use copperText', () => {
    expect(contrastRatio(D.primary, D.card)).toBeLessThan(4.5);
    expect(contrastRatio(D.brand, X.elevated)).toBeLessThan(4.5);
  });
});

describe('gate off (and Light) look exactly as before', () => {
  it('no lift: the view gets no border or shadow', () => {
    for (const k of ['card', 'elevated', 'feature', 'button', 'tabBar', 'outline', 'segment'] as const) expect(darkLiftStyle(k, false)).toBeNull();
    expect(darkLiftStyle('card', true)).toMatchObject({ borderWidth: 1, borderColor: '#39332E' });
    expect(darkLiftStyle('segment', true)).toMatchObject({ borderWidth: 1, borderColor: '#B8734F' });
  });

  it('no glow: dark shadows are black and low', () => {
    for (const k of ['card', 'elevated', 'feature'] as const) expect(JSON.stringify(darkLiftStyle(k, true)?.boxShadow)).not.toMatch(/rgba\((?!0, 0, 0)/);
  });
});
