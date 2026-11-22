// One badge for every small label in the app (approved LG6 board): W / F / ↓ Drop on a set, the A1 / B1 exercise
// tags, "Each side" and "Tempo 3-1-1-0", "Heaviest yet", "Locked". Pure numbers and colours here; the component is
// components/ui/badge.tsx.
import { colors, tapTarget } from '@caltracker/design-tokens';

const palette = colors.light;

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

export type ExerciseTone = { fill: string; accent: string };

/**
 * Each exercise of a superset its own colour, from the palette (approved LG1 board): B1 blue, B2 yellow, B3 green,
 * then round again. The tag and the left stripe on its rows use it; the letter always shows, so colour is never the
 * only cue.
 */
const TONES: readonly ExerciseTone[] = [
  { fill: palette.blue, accent: palette.magenta },
  { fill: palette.tape, accent: palette.amberDeep },
  { fill: palette.mapNormal, accent: palette.mapNormalLine },
  { fill: palette.dangerBg, accent: palette.danger },
];

/** The colour of the exercise at `index` (0 = A1 / B1). */
export function exerciseTone(index: number): ExerciseTone {
  const i = Number.isFinite(index) && index >= 0 ? Math.floor(index) : 0;
  return TONES[i % TONES.length];
}

/** The colour for a tag like "B2" (its number), or null for anything else. */
export function toneForLabel(label: string | null | undefined): ExerciseTone | null {
  const m = label ? /^[A-Z](\d+)$/.exec(label.trim()) : null;
  return m ? exerciseTone(Number(m[1]) - 1) : null;
}
