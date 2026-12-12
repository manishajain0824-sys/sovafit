import { colors, contrastRatio, type ColorToken } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import { liftStyle, REFRESH_EXTRA, REFRESH_LIGHT } from './light-refresh';
import { logTextStyle, textStyle } from './typography';

const L = REFRESH_LIGHT;
const X = REFRESH_EXTRA;

describe('light-theme palette: Sumi Moonstone + Slate Blue (owner 12 Dec, DT-1)', () => {
  it('uses the approved values', () => {
    expect(L.bg).toBe('#F0F0ED');
    expect(L.card).toBe('#FFFFFF');
    expect(X.elevated).toBe('#FFFFFF');
    expect(L.primary).toBe('#4E6275');
    expect(L.brand).toBe('#687D91');
    expect(L.copperText).toBe('#4E6275');
    expect(L.text).toBe('#292D32');
    expect(L.text2).toBe('#41464B');
    expect(L.text3).toBe('#63676C');
    expect(L.divider).toBe('#DCE2E6');
    expect(L.line).toBe('#7E8A96');
    expect(X.feature).toBe('#292D32');
    expect(X.outline).toBe('#7E8A96');
    expect(X.track).toBe('#DCE2E6');
  });

  it('keeps the aliases on their roles (border = divider, ink = text, surface = fill…)', () => {
    expect(L.border).toBe(L.divider);
    expect(L.ink).toBe(L.text);
    expect(L.inkMuted).toBe(L.text2);
    expect(L.surface).toBe(L.fill);
    expect(L.borderStrong).toBe(L.line);
  });

  it('keeps "Done" green and the status colours as they are', () => {
    for (const k of ['success', 'successText', 'error', 'warning', 'info', 'exercise1', 'exercise2'] as ColorToken[]) expect(L[k]).toBe(colors.light[k]);
  });

  it('is the shared token set (the coach website reads the same)', () => {
    expect(colors.light.bg).toBe(L.bg);
    expect(colors.light.primary).toBe(L.primary);
  });

  // The mockup's contrast table (WCAG 2.2: 4.5 : 1 text, 3 : 1 large text, icons, bars and outlines).
  const pairs: Array<[string, string, string, number]> = [
    ['text on card', L.text, L.card, 4.5],
    ['text on page', L.text, L.bg, 4.5],
    ['text on white', L.text, X.elevated, 4.5],
    ['secondary on card', L.text2, L.card, 4.5],
    ['secondary on page', L.text2, L.bg, 4.5],
    ['secondary on chip fill', L.text2, L.fill, 4.5],
    ['text on chip fill', L.text, L.fill, 4.5],
    ['Deep Slate on card', L.copperText, L.card, 4.5],
    ['Deep Slate on page', L.copperText, L.bg, 4.5],
    ['Deep Slate on white', L.copperText, X.elevated, 4.5],
    ['white on burnt (small buttons)', '#FFFFFF', X.smallPrimary, 4.5],
    ['white on Deep Slate (primary buttons)', L.onPrimary, L.primary, 4.5],
    ['slate marks on card', L.brand, L.card, 3],
    ['cream on charcoal', X.onFeature, X.feature, 4.5],
    ['muted on charcoal', X.onFeature2, X.feature, 4.5],
    ['light slate on charcoal', X.orangeOnFeature, X.feature, 4.5],
    ['done on white', L.successText, X.elevated, 4.5],
    ['done on card', L.successText, L.card, 4.5],
    ['date over the sky photo', X.heroDate, L.bg, 4.5],
    ['selected chip text', L.onSelected, L.selected, 4.5],
    ['input outline on white', L.line, X.elevated, 3],
    ['secondary button outline on white', X.outline, X.elevated, 3],
    ['error on card', L.error, L.card, 4.5],
  ];
  it.each(pairs)('%s passes', (_name, fg, bg, min) => {
    expect(contrastRatio(fg, bg)).toBeGreaterThanOrEqual(min);
  });

  it('Slate #687D91 is marks only: it fails 4.5 : 1 as text on the page, so words use Deep Slate', () => {
    expect(contrastRatio(L.brand, L.bg)).toBeLessThan(4.5);
  });
});

describe('gate off (and Dark) look exactly as before', () => {
  it('no lift: the view gets no border or shadow', () => {
    for (const k of ['card', 'elevated', 'feature', 'button', 'tabBar', 'outline', 'segment'] as const) expect(liftStyle(k, false)).toBeNull();
    expect(liftStyle('card', true)).toMatchObject({ borderWidth: 1, borderColor: '#DCE2E6' });
  });

  it('type roles are unchanged unless the refresh is on; on, only bigNumber moves to the bold sans', () => {
    expect(textStyle('bigNumber', 'phone').fontFamily).toBe('PlayfairDisplay_700Bold');
    expect(textStyle('bigNumber', 'phone', true).fontFamily).toBe('BricolageGrotesque_800ExtraBold');
    expect(textStyle('screenTitle', 'phone', true)).toEqual(textStyle('screenTitle', 'phone'));
    expect(logTextStyle('bigNumber', 'phone', false)).toEqual(logTextStyle('bigNumber', 'phone'));
  });
});
