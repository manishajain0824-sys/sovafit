// Painter tokens (B0a, 15 Dec 2026): accent cards, pill variants and the chart theme. Tokens only; screens and components
// adopt them in later batches. Colours come from colors.ts so a theme change flows through.
import { colors, type ColorToken, type ThemeName } from './colors';
import { radius } from './scale';


function hex(c: string): [number, number, number] {
  const h = c.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** `over` blended onto `base` at `alpha` (both #RRGGBB), as #RRGGBB. Used to measure text on a tinted gradient or glow. */
export function mixHex(base: string, over: string, alpha: number): string {
  const b = hex(base);
  const o = hex(over);
  return `#${b.map((v, i) => Math.round(v * (1 - alpha) + o[i]! * alpha).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

const rgba = (c: string, a: number) => `rgba(${hex(c).join(', ')}, ${a})`;

/** `c` (#RRGGBB) at alpha `a` as an rgba() string. */
export const hexAlpha = rgba;

/**
 * Small accent card (rules 1, 4): a 3 px accent line that follows the card's own corner radius (an overlay with the
 * card's radius and only a left border, tapering at the corners, never a square bar) plus a gradient from the left
 * fading to transparent by `gradientEnd` of the width. The icon tile keeps its own solid fill above the gradient.
 * `peak` is the gradient's strongest point over the card (where text is measured).
 */
function accentSmallFor(t: ThemeName) {
  const c = colors[t];
  const alpha = 0.15; // mockups today-you.html: 15% in both themes
  const wash = { gradientFrom: rgba(c.primary, alpha), gradientTo: rgba(c.primary, 0), peak: mixHex(c.card, c.primary, alpha) };
  return {
    line: c.primary,
    lineWidth: 3.5,
    ...wash,
    gradientEnd: 0.62,
    // Small tile (rule 21): curved bottom-edge line with an upward wash, same primary token.
    tile: { line: c.primary, lineWidth: 3.5, edge: 'bottom', washFrom: wash.gradientFrom, washTo: wash.gradientTo, washEnd: 0.55, peak: wash.peak },
  } as const;
}
export const accentSmall = { light: accentSmallFor('light'), dark: accentSmallFor('dark') } as const;

/**
 * Large accent card (rule 3, option B): hairline = accent mixed into the divider (stronger in Light so it shows on
 * white), plus a radial glow from the top-left corner. `peak` is the glow's strongest point over the card.
 */
function accentLargeFor(t: ThemeName) {
  const c = colors[t];
  const borderMix = t === 'dark' ? 0.45 : 0.55;
  // Mockup glow: 18% Dark, 20% Light (contrast of text and accent words on the peak is tested).
  const glowAlpha = t === 'dark' ? 0.18 : 0.2;
  return {
    border: mixHex(c.divider, c.primary, borderMix),
    borderWidth: 1,
    glowColor: c.primary,
    glowOpacity: glowAlpha,
    glowOrigin: 'top-left',
    glowRadius: 0.6,
    peak: mixHex(c.card, c.primary, glowAlpha),
  } as const;
}
export const accentLarge = { light: accentLargeFor('light'), dark: accentLargeFor('dark') } as const;

export type PillVariant = 'neutral' | 'action' | 'saved';
/**
 * Pills (status, counts): radius pill, shadow.sm. neutral = Same, action = First time / +30 lb (rules 16, 17, 22: primary,
 * never blue or green; Dark = 1.5 px primary hairline + primary wash + palette-white text, Light = solid primary + white),
 * saved = outlined green chip (the one functional-success pill).
 */
export const pill = {
  radius: radius.pill,
  light: {
    neutral: { bg: colors.light.fill, fg: colors.light.text2, border: null },
    action: { bg: colors.light.primary, fg: colors.light.onPrimary, border: null },
    saved: { bg: 'transparent', fg: colors.light.successText, border: colors.light.success },
  },
  dark: {
    neutral: { bg: colors.dark.fill, fg: colors.dark.text2, border: null },
    action: { bg: mixHex(colors.dark.card, colors.dark.primary, 0.18), fg: colors.dark.text, border: colors.dark.primary, borderWidth: 1.5 },
    saved: { bg: 'transparent', fg: colors.dark.successText, border: colors.dark.success },
  },
} as const satisfies { radius: number } & Record<ThemeName, Record<PillVariant, { bg: string; fg: string; border: string | null; borderWidth?: number }>>;

export type ChartMetric = 'protein' | 'carbs' | 'fat' | 'weight' | 'volume' | 'strength' | 'consistency';
/** One fixed colour per metric, per theme (rule 5). Macros are functional (the mockups' protein / carbs / fat). */
const metricColor: Record<ThemeName, Record<ChartMetric, string>> = {
  // Non-macro series = primary + neutral tints (no blue / teal, no copper in Light, rules 13 + 16 + 17).
  light: { protein: '#B04E36', carbs: '#3F7A52', fat: '#8F6A10', weight: colors.light.primary, volume: colors.light.text2, strength: colors.light.controlEdge, consistency: colors.light.text3 },
  dark: { protein: '#D7826A', carbs: '#7FB38A', fat: '#D8B45C', weight: colors.dark.primary, volume: colors.dark.text2, strength: colors.dark.line, consistency: mixHex(colors.dark.card, colors.dark.text, 0.5) },
};

/**
 * The one chart look (mobile charts/line-chart.tsx and web components/charts adopt it later). Colour fields are
 * ColorToken names (resolve with colors[theme]) except `metric`, which is fixed hex per theme. Empty state = a muted
 * track and one line of text in `empty.text` (the wording itself is Luis's, not a token).
 */
export const chartTheme = {
  metric: metricColor,
  axis: { fontSize: 11, color: 'text2' as ColorToken },
  grid: { color: 'divider' as ColorToken, width: 1 },
  barRadius: radius.pill,
  lineWidth: 2,
  ringStroke: 10,
  progressBarHeight: 6,
  empty: { track: 'track' as ColorToken, text: 'text2' as ColorToken },
} as const;

/**
 * Card levels (rule 26/27, mockups today-you.html). L1 card = card fill + `edge` hairline + shadow.md; hero = `heroBorder`
 * + `heroGlow` radial (240 x 100 at the top-left, transparent by 72%) + shadow.lg; nested = `nest` fill + `nestBd` hairline +
 * shadow.sm, radius = parent radius minus 6. Edges are decorative (1.3-1.5 : 1): separation comes from edge, shadow and fill together.
 */
export const cardLevels = {
  light: { edge: '#CED5DB', nest: '#F3F5F7', nestBd: '#DCE2E6', heroBorder: 'rgba(78, 98, 117, 0.55)', heroGlow: 'rgba(78, 98, 117, 0.16)', highlight: 'rgba(255, 255, 255, 0)' },
  dark: { edge: '#38393A', nest: '#2C2E30', nestBd: '#3A3C3F', heroBorder: 'rgba(226, 125, 61, 0.5)', heroGlow: 'rgba(226, 125, 61, 0.22)', highlight: 'rgba(243, 233, 222, 0.07)' },
} as const satisfies Record<ThemeName, Record<string, string>>;
export const heroGlowShape = { width: 240, height: 100, stop: 0.72 } as const;
/** Nested items sit inside a parent: radius = parent radius minus this (rule 26). */
export const nestedRadiusInset = 6;

/** A #RRGGBB colour at `alpha` as an rgba() string (components never write rgba literals: tokens only). */
export const withAlpha = rgba;

/** Small-card wash (rule 26: 10% of primary, gone by 55% of the width or height). */
export const tileWash = {
  light: { from: rgba(colors.light.primary, 0.1), to: rgba(colors.light.primary, 0), end: 0.55 },
  dark: { from: rgba(colors.dark.primary, 0.1), to: rgba(colors.dark.primary, 0), end: 0.55 },
} as const;

/**
 * Icon tile on a gradient or accent card (owner, 16 Dec): the tile's inside is a solid, darker fill than the card's wash so
 * the glyph (primary, or accentText on the week card) reads at >= 3 : 1. Dark = the card toward black; Light = the card
 * toward the primary slate. One token for every tile that sits on a gradient card.
 */
function iconTileOnGradientFor(t: ThemeName) {
  const c = colors[t];
  return { fill: t === 'dark' ? mixHex(c.card, '#000000', 0.55) : mixHex(c.card, c.primary, 0.2) } as const;
}
export const iconTileOnGradient = { light: iconTileOnGradientFor('light'), dark: iconTileOnGradientFor('dark') } as const;

/**
 * Long accent card (the Food week card): a gradient INSIDE the card running right to left. `edge` is a stronger card
 * surface at the right edge (a see-through overlay, so it works over any card fill) fading out by `edgeEnd`, so the edge
 * separates from the page gradient; the accent wash stays on the left. `peak` is the strongest right-edge surface over the
 * card and `leftPeak` the accent wash's, where text is measured.
 */
function accentLongFor(t: ThemeName) {
  const c = colors[t];
  const edgeColor = t === 'dark' ? c.text : c.primary;
  const edgeAlpha = t === 'dark' ? 0.06 : 0.12;
  const washAlpha = 0.12;
  return {
    edgeFrom: rgba(edgeColor, edgeAlpha),
    edgeTo: rgba(edgeColor, 0),
    edgeEnd: 0.6,
    washFrom: rgba(c.accentText, washAlpha),
    washTo: rgba(c.accentText, 0),
    washEnd: 0.45,
    peak: mixHex(c.card, edgeColor, edgeAlpha),
    leftPeak: mixHex(c.card, c.accentText, washAlpha),
  } as const;
}
export const accentLong = { light: accentLongFor('light'), dark: accentLongFor('dark') } as const;
