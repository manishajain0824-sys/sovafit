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
  const alpha = t === 'dark' ? 0.1 : 0.07;
  return { line: c.primary, lineWidth: 3, gradientFrom: rgba(c.primary, alpha), gradientTo: rgba(c.primary, 0), gradientEnd: 0.58, peak: mixHex(c.card, c.primary, alpha) } as const;
}
export const accentSmall = { light: accentSmallFor('light'), dark: accentSmallFor('dark') } as const;

/**
 * Large accent card (rule 3, option B): hairline = accent mixed into the divider (stronger in Light so it shows on
 * white), plus a radial glow from the top-left corner. `peak` is the glow's strongest point over the card.
 */
function accentLargeFor(t: ThemeName) {
  const c = colors[t];
  const borderMix = t === 'dark' ? 0.45 : 0.55;
  // Dark is 10%, not the planned 16%: accent words (copperText) on the glow corner are 4.16 : 1 at 16%, 4.58 at 10%.
  const glowAlpha = t === 'dark' ? 0.1 : 0.12;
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

export type PillVariant = 'neutral' | 'info' | 'success' | 'saved';
/** Pills (status, counts): radius pill, shadow.sm. neutral = Same, info = First time, success = +30 lb, saved = outlined green chip. */
export const pill = {
  radius: radius.pill,
  light: {
    neutral: { bg: colors.light.fill, fg: colors.light.text2, border: null },
    info: { bg: colors.light.infoBg, fg: colors.light.info, border: null },
    success: { bg: colors.light.successBg, fg: colors.light.successText, border: null },
    saved: { bg: 'transparent', fg: colors.light.successText, border: colors.light.success },
  },
  dark: {
    neutral: { bg: colors.dark.fill, fg: colors.dark.text2, border: null },
    info: { bg: colors.dark.infoBg, fg: colors.dark.info, border: null },
    success: { bg: colors.dark.successBg, fg: colors.dark.successText, border: null },
    saved: { bg: 'transparent', fg: colors.dark.successText, border: colors.dark.success },
  },
} as const satisfies { radius: number } & Record<ThemeName, Record<PillVariant, { bg: string; fg: string; border: string | null }>>;

export type ChartMetric = 'protein' | 'carbs' | 'fat' | 'weight' | 'volume' | 'strength' | 'consistency';
/** One fixed colour per metric, per theme (rule 5). Macros are functional (the mockups' protein / carbs / fat). */
const metricColor: Record<ThemeName, Record<ChartMetric, string>> = {
  light: { protein: '#B04E36', carbs: '#3F7A52', fat: '#8F6A10', weight: colors.light.chartWeight, volume: colors.light.data1, strength: colors.light.data3, consistency: colors.light.chartReps },
  dark: { protein: '#D7826A', carbs: '#7FB38A', fat: '#D8B45C', weight: colors.dark.chartWeight, volume: colors.dark.data1, strength: colors.dark.data3, consistency: colors.dark.chartReps },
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
  empty: { track: 'fill' as ColorToken, text: 'text2' as ColorToken },
} as const;
