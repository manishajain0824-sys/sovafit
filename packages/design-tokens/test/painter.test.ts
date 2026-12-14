import { describe, expect, it } from 'vitest';
import { accentLarge, accentSmall, chartTheme, colors, contrastRatio, mixHex, pill, shadow, toCssVariables, toThemedCssVariables, type ChartMetric, type PillVariant } from '../src/index';

const themes = ['light', 'dark'] as const;

describe('shadow tokens', () => {
  it.each(themes)('has sm, md and lg in %s, getting stronger', (t) => {
    const blur = (s: string) => Math.max(...[...s.matchAll(/ (\d+(?:\.\d+)?)px (?:-?\d+(?:\.\d+)?px )?rgba/g)].map((m) => Number(m[1])));
    expect(blur(shadow.sm[t])).toBeLessThan(blur(shadow.md[t]));
    expect(blur(shadow.md[t])).toBeLessThan(blur(shadow.lg[t]));
  });
  it('Light is a low-opacity tint, never a black blob', () => {
    for (const k of ['sm', 'md', 'lg'] as const) {
      for (const m of shadow[k].light.matchAll(/rgba\(([^)]+)\)/g)) {
        const [r, , , a] = m[1]!.split(',').map(Number);
        expect(r).toBeLessThan(60);
        expect(a).toBeLessThanOrEqual(0.4);
      }
    }
  });
  it('Dark keeps a faint light top edge so the lift shows on near-black', () => {
    for (const k of ['sm', 'md', 'lg'] as const) expect(shadow[k].dark).toMatch(/^inset 0 1px 0 rgba\(255,255,255,\.\d+\)/);
  });
  it('is emitted as --ct-shadow-* variables', () => {
    expect(toCssVariables('light')).toContain(`--ct-shadow-md:${shadow.md.light};`);
    expect(toCssVariables('dark')).toContain(`--ct-shadow-lg:${shadow.lg.dark};`);
    expect(toThemedCssVariables()).not.toContain('undefined');
  });
});

describe.each(themes)('accent cards in %s', (t) => {
  const c = colors[t];
  it('small: 3 px line in the accent, gradient fades to transparent', () => {
    expect(accentSmall[t].line).toBe(c.primary);
    expect(accentSmall[t].lineWidth).toBe(3);
    expect(accentSmall[t].gradientTo).toMatch(/, 0\)$/);
    expect(contrastRatio(accentSmall[t].line, c.card)).toBeGreaterThanOrEqual(3);
  });
  it.each(['text', 'text2', 'copperText'] as const)('small: %s on the gradient peak >= 4.5 : 1', (fg) => {
    expect(contrastRatio(c[fg], accentSmall[t].peak)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['text', 'text2', 'copperText'] as const)('large: %s on the glow corner >= 4.5 : 1', (fg) => {
    expect(contrastRatio(c[fg], accentLarge[t].peak)).toBeGreaterThanOrEqual(4.5);
  });
  it('large: hairline is tinted by the accent and visible on the card (>= 1.3 : 1; Light on white too)', () => {
    expect(accentLarge[t].border).not.toBe(mixHex(c.divider, c.divider, 0));
    expect(contrastRatio(accentLarge[t].border, c.card)).toBeGreaterThanOrEqual(1.3);
  });
  it('large: the glow is a visible tint of the card (Light 12%, Dark 10%)', () => {
    expect(accentLarge[t].glowOpacity).toBeGreaterThanOrEqual(t === 'light' ? 0.12 : 0.1);
    expect(accentLarge[t].peak).not.toBe(c.card);
  });
});

describe('mixHex', () => {
  it('blends', () => {
    expect(mixHex('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mixHex('#FFFFFF', '#000000', 0)).toBe('#FFFFFF');
  });
});

describe.each(themes)('pills in %s', (t) => {
  const c = colors[t];
  const variants: PillVariant[] = ['neutral', 'info', 'success', 'saved'];
  it.each(variants)('%s: text on its fill (and on the card for the outlined one) >= 4.5 : 1', (v) => {
    const p = pill[t][v];
    const base = p.bg === 'transparent' ? c.card : p.bg;
    expect(contrastRatio(p.fg, base)).toBeGreaterThanOrEqual(4.5);
    if (p.bg === 'transparent') expect(contrastRatio(p.fg, c.bg)).toBeGreaterThanOrEqual(4.5);
  });
  it('filled pills are visible off the card; saved has a >= 3 : 1 outline', () => {
    for (const v of ['neutral', 'info', 'success'] as const) expect(contrastRatio(pill[t][v].bg, c.card)).toBeGreaterThanOrEqual(1.05);
    expect(pill[t].saved.border).not.toBeNull();
    expect(contrastRatio(pill[t].saved.border, c.card)).toBeGreaterThanOrEqual(3);
  });
  it('is fully round', () => expect(pill.radius).toBe(999));
});

describe.each(themes)('chartTheme in %s', (t) => {
  const c = colors[t];
  const metrics = Object.keys(chartTheme.metric[t]) as ChartMetric[];
  it('has one colour per metric, all different', () => {
    expect(metrics.sort()).toEqual(['carbs', 'consistency', 'fat', 'protein', 'strength', 'volume', 'weight']);
    expect(new Set(Object.values(chartTheme.metric[t])).size).toBe(7);
  });
  it.each(metrics)('%s is >= 3 : 1 on the card (graphic)', (m) => {
    expect(contrastRatio(chartTheme.metric[t][m], c.card)).toBeGreaterThanOrEqual(3);
  });
  it('axis text and the empty-state line are >= 4.5 : 1 on the card; the empty track is a muted fill', () => {
    expect(contrastRatio(c[chartTheme.axis.color], c.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c[chartTheme.empty.text], c.card)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(c[chartTheme.empty.text], c[chartTheme.empty.track])).toBeGreaterThanOrEqual(4.5);
  });
});

describe('chartTheme shape', () => {
  it('matches the plan: 11 px axis, 2 px line, 10 px rings, 6 px bars, round radii', () => {
    expect(chartTheme).toMatchObject({ axis: { fontSize: 11 }, lineWidth: 2, ringStroke: 10, progressBarHeight: 6, barRadius: 999 });
  });
});
