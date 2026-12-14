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

// Washes, glows and tinted pills carry text / text2 (palette white), never copperText: Dark #D47B45 is only 3.7-4.25 : 1 on them.
const peakText = ['text', 'text2'] as const;

describe.each(themes)('accent cards in %s', (t) => {
  const c = colors[t];
  it('small: 3.5 px line in the accent, gradient fades to transparent', () => {
    expect(accentSmall[t].line).toBe(c.primary);
    expect(accentSmall[t].lineWidth).toBe(3.5);
    expect(accentSmall[t].gradientTo).toMatch(/, 0\)$/);
    expect(contrastRatio(accentSmall[t].line, c.card)).toBeGreaterThanOrEqual(3);
  });
  it.each(peakText)('small: %s on the gradient peak >= 4.5 : 1', (fg) => {
    expect(contrastRatio(c[fg], accentSmall[t].peak)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(peakText)('large: %s on the glow corner >= 4.5 : 1', (fg) => {
    expect(contrastRatio(c[fg], accentLarge[t].peak)).toBeGreaterThanOrEqual(4.5);
  });
  it('small tile: bottom-edge line in the same primary token, wash text >= 4.5 : 1', () => {
    expect(accentSmall[t].tile).toMatchObject({ line: c.primary, edge: 'bottom' });
    expect(accentSmall[t].line).toBe(accentSmall[t].tile.line);
    for (const fg of peakText) expect(contrastRatio(c[fg], accentSmall[t].tile.peak)).toBeGreaterThanOrEqual(4.5);
  });
  it('large: hairline is tinted by the accent and visible on the card (>= 1.3 : 1; Light on white too)', () => {
    expect(accentLarge[t].border).not.toBe(mixHex(c.divider, c.divider, 0));
    expect(contrastRatio(accentLarge[t].border, c.card)).toBeGreaterThanOrEqual(1.3);
  });
  it('large: the glow is a visible tint of the card (Light 20%, Dark 18%, per mockups)', () => {
    expect(accentLarge[t].glowOpacity).toBeGreaterThanOrEqual(t === 'light' ? 0.2 : 0.18);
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
  const variants: PillVariant[] = ['neutral', 'action', 'saved'];
  it.each(variants)('%s: text on its fill (and on the card for the outlined one) >= 4.5 : 1', (v) => {
    const p = pill[t][v];
    const base = p.bg === 'transparent' ? c.card : p.bg;
    expect(contrastRatio(p.fg, base)).toBeGreaterThanOrEqual(4.5);
    if (p.bg === 'transparent') expect(contrastRatio(p.fg, c.bg)).toBeGreaterThanOrEqual(4.5);
  });
  it('filled pills are visible off the card; saved has a >= 3 : 1 outline', () => {
    for (const v of ['neutral', 'action'] as const) expect(contrastRatio(pill[t][v].bg, c.card)).toBeGreaterThanOrEqual(1.05);
    expect(pill[t].saved.border).not.toBeNull();
    expect(contrastRatio(pill[t].saved.border, c.card)).toBeGreaterThanOrEqual(3);
  });
  it('action uses the primary (Dark hairline + wash + palette-white text, Light solid + white); no blue or green accent pills', () => {
    expect(pill[t].action.fg).toBe(t === 'dark' ? c.text : c.onPrimary);
    if (t === 'light') expect(pill.light.action.bg).toBe('#4E6275');
    else expect(pill.dark.action.border).toBe(c.primary);
    expect(Object.keys(pill[t]).sort()).toEqual(['action', 'neutral', 'saved']);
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
  it('non-macro series are primary or neutral tints: no blue/teal, no copper in Light', () => {
    const m = chartTheme.metric[t];
    expect(m.weight).toBe(c.primary);
    for (const k of ['volume', 'strength', 'consistency'] as const) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(m[k].slice(i, i + 2), 16)) as [number, number, number];
      expect(b - r).toBeLessThanOrEqual(t === 'light' ? 40 : 12); // neutral or slate tint, never a blue
      expect(g > r && g > b).toBe(false);
    }
    if (t === 'light') for (const k of ['weight', 'volume', 'strength', 'consistency'] as const) expect(parseInt(m[k].slice(1, 3), 16)).toBeLessThanOrEqual(parseInt(m[k].slice(5, 7), 16) + 40); // never orange (red far above blue)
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

describe.each(themes)('palette-white text on tinted surfaces in %s', (t) => {
  const c = colors[t];
  it.each(['fill', 'selectedTint', 'track', 'warningBg', 'infoBg'] as const)('text on %s >= 4.5 : 1', (bg) => {
    expect(contrastRatio(c.text, c[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it.each(['bg', 'card'] as const)('copperText on %s >= 4.5 : 1 (the only surfaces it is used on)', (bg) => {
    expect(contrastRatio(c.copperText, c[bg])).toBeGreaterThanOrEqual(4.5);
  });
  it('side tint and track tokens exist', () => {
    expect(c.side).toBe(t === 'dark' ? '#121415' : '#FFFFFF');
    expect(c.track).toBe(t === 'dark' ? '#33363A' : '#E6EBEF');
  });
});
