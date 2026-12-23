// The one shared look (dual theme, owner 12 Dec 2026: Dark Sumi Copper + Light Sumi Moonstone): soft card lift, tonal Dark / hairline
// Light edges, status colours apart from brand. Plain strings: React Native shadows, SVG and CSS custom properties all take them.

/**
 * Secondary copper (#B8734F): MARKS only (secondary bars, edges, the logo). The primary accent is `brand` / `accentText`
 * in colors.ts (Dark #E27D3D, Light Slate Blue). Words never use this one on cards or inputs (4.1 / 3.6 : 1).
 */
import { colors } from './colors';

export const copper = '#B8734F';

/** Card lift: a soft, low shadow (owner 12 Dec: keep the card pop). Light is tinted cool (Sumi #292D32), Dark black. */
export const elevation = {
  light: {
    card: '0px 1px 2px rgba(41, 45, 50, 0.05), 0px 8px 18px -12px rgba(41, 45, 50, 0.16)',
    feature: '0px 2px 4px rgba(41, 45, 50, 0.1), 0px 12px 24px -16px rgba(41, 45, 50, 0.3)',
  },
  dark: {
    card: '0px 1px 2px rgba(0, 0, 0, 0.24), 0px 8px 20px -14px rgba(0, 0, 0, 0.47)',
    feature: '0px 1px 2px rgba(0, 0, 0, 0.27), 0px 12px 28px -16px rgba(0, 0, 0, 0.55)',
  },
} as const;

/**
 * Card edges. Dark cards are separated by tone, not borders (hairline transparent); Light cards carry the Silver Mist
 * hairline (card vs page is only 1.14 : 1). `copper` is the feature card's accent edge (Dark copper, Light slate);
 * `selected` is the selected card's 1.5 px edge.
 */
export const edge = {
  light: { hairline: '#DCE2E6', copper: 'rgba(104, 125, 145, 0.6)', selected: '#687D91' },
  dark: { hairline: 'transparent', copper: 'rgba(226, 125, 61, 0.5)', selected: '#E27D3D' },
  width: 1,
  selectedWidth: 1.5,
} as const;

/** Card fills the kit draws: page, standard card, feature card, inset tile, chip, selected tint. */
export const surface = {
  light: { page: '#F0F0ED', card: '#FFFFFF', feature: '#292D32', inset: '#F6F6F4', chip: '#EDEFF1', selected: '#E6EBEF' },
  dark: { page: '#17191B', card: '#232527', feature: '#2C2E30', inset: '#2C2E30', chip: '#2C2E30', selected: '#42332B' },
} as const;

/** No page glow in the dual theme (opacity 0): kept so the kit's glow layer stays a no-op instead of being deleted. */
export const glow = {
  light: { color: '#687D91', opacity: 0 },
  dark: { color: '#E27D3D', opacity: 0 },
} as const;

/**
 * Control glow (ui-rules 8, Version 24 `--glow-strength`): Dark only, the Dark primary at 20% (Save 25% = 1.25 x).
 * control = Linear / Zigzag pill and Edit calories pill (14 px); day = higher-day buttons, phone higher-day boxes and
 * the selected phone day (12 px); save = Save (0 6px 22px). Light = none. The glow sits outside, so contrast is unchanged.
 */
const hexToRgb = (hex: string): string => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ');
const glowRgb = hexToRgb(colors.dark.primary);
export const controlGlow = {
  strength: 0.2,
  saveStrength: 0.25,
  light: { control: 'none', day: 'none', save: 'none' },
  dark: {
    control: `0 0 14px rgba(${glowRgb}, 0.2)`,
    day: `0 0 12px rgba(${glowRgb}, 0.2)`,
    save: `0 6px 22px rgba(${glowRgb}, 0.25)`,
  },
} as const;

/** The 40 px rounded-square badge that leads icon cards (icon 22, line 1.75), and the 20 px inline icon. */
export const iconBadge = { size: 40, radius: 12, icon: 22, stroke: 1.75, inline: 20, tint: 'rgba(226, 125, 61, 0.14)' } as const;
/** The badge tint per theme: copper on Dark, Slate on Light. */
export const iconBadgeTint = { light: 'rgba(104, 125, 145, 0.16)', dark: 'rgba(226, 125, 61, 0.14)' } as const;

type Tone = { bg: string; fg: string };
/**
 * Functional status colours, separate from brand (copper is not success, slate is not failure). `good`/`bad`/`neutral`/
 * `partial` are the DT-1 names; the recap's `up`/`down`/`same`/`first` map onto them (a step up is sage, a step back
 * coral, never blue), and `done`/`partial`/`none` are adherence. Every fg is >= 4.5 : 1 on its bg (test/look.test.ts).
 * Pills are for cards (>= 1.15 : 1 off the card colour).
 */
export const status = {
  light: {
    good: { bg: '#DDEBE1', fg: '#2F6F43' },
    bad: { bg: '#F4DFDA', fg: '#8E3524' },
    neutral: { bg: '#E6EBEF', fg: '#41464B' },
    partial: { bg: '#F1E8D3', fg: '#6E4A0E' },
    up: { bg: '#DDEBE1', fg: '#2F6F43' },
    down: { bg: '#F4DFDA', fg: '#8E3524' },
    same: { bg: '#E6EBEF', fg: '#41464B' },
    first: { bg: '#E6EBEF', fg: '#3F5061' },
    done: { bg: '#DDEBE1', fg: '#2F6F43' },
    none: { bg: '#E9ECEE', fg: '#41464B' },
  },
  dark: {
    good: { bg: '#2A3A2F', fg: '#8CCBA3' },
    bad: { bg: '#3E2C2E', fg: '#F0A397' },
    neutral: { bg: '#34373A', fg: '#C9C2BB' },
    partial: { bg: '#3A3325', fg: '#E3C58A' },
    up: { bg: '#2A3A2F', fg: '#8CCBA3' },
    down: { bg: '#3E2C2E', fg: '#F0A397' },
    same: { bg: '#34373A', fg: '#C9C2BB' },
    first: { bg: '#4A382E', fg: '#E8A06A' },
    done: { bg: '#2A3A2F', fg: '#8CCBA3' },
    none: { bg: '#34373A', fg: '#C9C2BB' },
  },
} as const satisfies Record<'light' | 'dark', Record<string, Tone>>;
export type StatusTone = keyof (typeof status)['light'];

/** Planner muscle coverage: functional green (covered) / red (missing, also hatched), not brand colours. Keep in cards. */
export const coverage = {
  light: { covered: '#397146', missing: '#A8432F' },
  dark: { covered: '#6FBF8A', missing: '#E07A6A' },
} as const;
