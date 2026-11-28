// One badge for every small label in the app (approved LG6 board): W / F / ↓ Drop on a set, the superset exercise
// number dots, "Each side" and "Tempo 3-1-1-0", "Heaviest yet", "Locked". Pure numbers and colours here; the component is
// components/ui/badge.tsx.
import { colors, tapTarget } from '@caltracker/design-tokens';
import { supersetExerciseMark, type ExerciseTone } from '@caltracker/shared';


/** Painted height: 26 pt, whatever the label. The 44 pt tap area is hitSlop around it, never paint. */
export const BADGE_HEIGHT = 26;
export const BADGE_FONT_SIZE = 13;
export const BADGE_LINE_HEIGHT = 16;
/** Dynamic Type grows the label up to this much; past it the badge would crowd its row. */
export const BADGE_MAX_FONT_SCALE = 1.3;

/** The badge's size at the phone's text size (`fontScale`, 1 = default). */
export function badgeMetrics(fontScale: number): { height: number; fontSize: number; lineHeight: number } {
  const k = Math.min(Math.max(fontScale, 1), BADGE_MAX_FONT_SCALE);
  const lineHeight = Math.round(BADGE_LINE_HEIGHT * k);
  return { height: Math.max(BADGE_HEIGHT, lineHeight + 8), fontSize: Math.round(BADGE_FONT_SIZE * k * 10) / 10, lineHeight };
}

/** The set table's tag column at the default text size: fits "↓ Drop", the widest badge (LG6 board). */
export const TAG_COLUMN_WIDTH = 58;
/** "↓ Drop" at 13 pt is about this wide, plus the badge's 8 pt padding each side. */
const DROP_LABEL_WIDTH = 40;
const BADGE_PADDING_X = 8;

/**
 * The tag column's width at the phone's text size: 58 pt, growing with the badge's label up to 1.3× so "↓ Drop" never
 * runs over the number boxes (build 9 review). The badge also shrinks its label to fit as a last resort.
 */
export function tagColumnWidth(fontScale: number): number {
  const k = Math.min(Math.max(fontScale, 1), BADGE_MAX_FONT_SCALE);
  return Math.max(TAG_COLUMN_WIDTH, Math.ceil(DROP_LABEL_WIDTH * k + 2 * BADGE_PADDING_X + 2));
}

/** hitSlop that brings a badge's tap area up to 44 pt each way (no slop once it is that big already). */
export function badgeHitSlop(height: number, width: number): { top: number; bottom: number; left: number; right: number } {
  const v = Math.max(0, Math.ceil((tapTarget.min - height) / 2));
  const h = Math.max(0, Math.ceil((tapTarget.min - width) / 2));
  return { top: v, bottom: v, left: h, right: h };
}

/**
 * Superset exercises are told apart by colour AND number, no more A1 / B1 (approved logger-changes board): the palette
 * tokens exercise1 … exercise4 (blue, orange, teal, olive in Light / yellow in Dark; no pink), from the shared
 * supersetExerciseMark. The number always shows on the colour, so colour is never the only cue.
 */
export type ExerciseMark = { number: number; token: ExerciseTone };

/** The exercise at `index` (0 = the first): its number and colour token. Any index is safe (junk = the first). */
export function exerciseMark(index: number): ExerciseMark {
  const i = Number.isFinite(index) && index >= 0 ? Math.floor(index) : 0;
  const m = supersetExerciseMark(i);
  return { number: m.number, token: m.tone };
}

/** The dot's colour and its number's colour in one theme. */
export function exerciseColours(index: number, scheme: 'light' | 'dark'): { fill: string; ink: string } {
  const c = colors[scheme];
  return { fill: c[exerciseMark(index).token], ink: c.onExercise };
}

/** The number dot's size: the badge height (26 pt); its tap area, when it has one, is hitSlop. */
export const EXERCISE_DOT_SIZE = BADGE_HEIGHT;

/** The badge's named tones (components/ui/badge.tsx); an object tone is an exercise's colour. */
export const BADGE_TONES = ['drop', 'surface', 'ink', 'tape', 'blue', 'bg'] as const;
export type NamedBadgeTone = (typeof BADGE_TONES)[number];

/** A badge's fill and label colour in one theme (the ink tone writes in the page colour). */
export function badgeColours(tone: NamedBadgeTone, scheme: 'light' | 'dark'): { fill: string; ink: string } {
  const c = colors[scheme];
  return { fill: c[tone], ink: tone === 'ink' ? c.bg : c.ink };
}
