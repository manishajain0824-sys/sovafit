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
