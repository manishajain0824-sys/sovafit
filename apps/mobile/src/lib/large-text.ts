/** From this system text scale (iOS accessibility sizes) the grids reflow to one column instead of squeezing words. */
export const LARGE_TEXT_SCALE = 1.5;

/** True when the phone's text size is large enough that rows and grids must stack. Normal sizes are never large. */
export function isLargeText(fontScale: number): boolean {
  return Number.isFinite(fontScale) && fontScale >= LARGE_TEXT_SCALE;
}

/** Big headings stop growing here, so a one-word title ("Notifications") fits a phone line instead of breaking mid-word. */
export const TITLE_MAX_SCALE = 1.35;

/** Rows of text next to controls: at large text they wrap onto a second line instead of squeezing the text. */
export function wrapWhenLarge(large: boolean): { flexWrap?: 'wrap'; rowGap?: number } {
  return large ? { flexWrap: 'wrap', rowGap: 4 } : {};
}

/** The comment box and its Post button sit side by side; at large text the button drops below so the box keeps its width. */
export function composerDirection(large: boolean): 'row' | 'column' {
  return large ? 'column' : 'row';
}

/** A row whose parts no longer fit side by side at large text: the parts go one under the other, left-aligned. */
export function stackWhenLarge(large: boolean): { flexDirection?: 'column'; alignItems?: 'flex-start' } {
  return large ? { flexDirection: 'column', alignItems: 'flex-start' } : {};
}

/** For a child that was `flex: 1` in a row: in the stacked column it keeps its own height and the full width. */
export function stackedFill(large: boolean): { flex?: 0; alignSelf?: 'stretch' } {
  return large ? { flex: 0, alignSelf: 'stretch' } : {};
}

/** The Add pill when its words wrap at large text: more room at the sides and top so wrapped words clear the round ends. */
export function addPillLargeStyle(large: boolean): { paddingHorizontal?: number; paddingVertical?: number } {
  return large ? { paddingHorizontal: 28, paddingVertical: 10 } : {};
}

/**
 * A one-word button label ("Continue") at large text shrinks to fit its line instead of breaking inside the word.
 * Several-word labels already wrap between words; at normal sizes nothing changes.
 */
export function buttonLabelFit(title: string, large: boolean): { numberOfLines?: 1; adjustsFontSizeToFit?: true; minimumFontScale?: number } {
  if (!large || /\s/.test(title.trim())) return {};
  return { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 };
}

/**
 * A one-word screen title ("Consistency") at large text shrinks to fit its line instead of breaking inside the word.
 * Titles of several words already wrap between words; at normal sizes nothing changes.
 */
export function titleFit(title: string, large: boolean): { numberOfLines?: 1; adjustsFontSizeToFit?: true; minimumFontScale?: number } {
  return buttonLabelFit(title, large);
}

/**
 * A big number that stays on one line at large text ("12h 40m" on History): it shrinks to its line instead of ending
 * in "…". At normal sizes nothing changes.
 */
export function numberFit(large: boolean): { numberOfLines?: 1; adjustsFontSizeToFit?: true; minimumFontScale?: number } {
  return large ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 } : {};
}

/** Chart labels in a narrow column stop growing where "large" begins, so a week's count and name fit above and below its bar. */
export const CHART_LABEL_MAX_SCALE = LARGE_TEXT_SCALE;

type LabelFit = { numberOfLines?: 1; adjustsFontSizeToFit?: true; minimumFontScale?: number; maxFontSizeMultiplier?: number };

/**
 * A small label over or under one bar of a chart ("3", "w7", "now"): at large text it stays on one line, grows no
 * further than CHART_LABEL_MAX_SCALE and shrinks to its column, instead of breaking ("n/ow") or running over what is
 * above the chart. At normal sizes nothing changes.
 */
export function chartLabelFit(large: boolean): LabelFit {
  return large ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5, maxFontSizeMultiplier: CHART_LABEL_MAX_SCALE } : {};
}

/** A calendar's day number grows to twice its size at most: two digits still fit a day's box on a small phone. */
export const DAY_NUMBER_MAX_SCALE = 2;

/** A day number in a month calendar at large text: whole, on one line, inside its box. At normal sizes nothing changes. */
export function dayNumberFit(large: boolean): LabelFit {
  return large ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5, maxFontSizeMultiplier: DAY_NUMBER_MAX_SCALE } : {};
}

// ---- Workout Summary at large text (spec 2026-12-26-largest-text-summary) ----

/** From this scale the summary's exercise rows use the stacked layout (name on its own line); the whole list switches together. */
export const STACK_ROWS_SCALE = 1.1;

/** True from font scale 1.1: the Exercise progress rows stack. Never true for bad values. */
export function isStackedRows(fontScale: number): boolean {
  return Number.isFinite(fontScale) && fontScale >= STACK_ROWS_SCALE;
}

/** Most of the summary's words stop growing here, so a long exercise name still fits a small phone. */
export const SUMMARY_MAX_SCALE = 2.6;

/** The result card's ring: as today (92, stroke 9) below large text, both scaled together to 170 from it. */
export function summaryRing(large: boolean): { size: number; stroke: number } {
  return large ? { size: 170, stroke: (9 * 170) / 92 } : { size: 92, stroke: 9 };
}

/** The words inside the ring: never grow below large text; stop at 1.8 (66 of the 68 px inside the ring) from it. */
export function ringWordsMaxScale(large: boolean): number {
  return large ? 1.8 : 1;
}

/** Total load bars: widths 34 / 44 as today; x1.5 (51 / 66, heights and arrow too) at large text. */
export function compareBars(large: boolean): { last: number; now: number; scale: number } {
  return large ? { last: 51, now: 66, scale: 1.5 } : { last: 34, now: 44, scale: 1 };
}

/** A chart legend's colour square: 12 pt at the standard text size, growing with the words beside it (a 12 pt dot is lost beside the largest text). */
export function legendSwatch(fontScale: number): { width: number; height: number; borderRadius: number } {
  const size = Math.round(12 * Math.max(1, fontScale));
  return { width: size, height: size, borderRadius: Math.round(size / 4) };
}

/** A recipe step's number stops growing at twice its size; its circle grows with it (stepDotSize). */
export const STEP_NUMBER_MAX_SCALE = 2;

/**
 * The circle around a recipe step's number: 26 pt as drawn at the standard text size, growing with the number up to
 * STEP_NUMBER_MAX_SCALE (a fixed 26 pt circle cut the number to a stub at the largest text). `base` is the circle as
 * drawn on the screen that asks: 26 on the recipe page, 24 on the coach's shared recipe.
 */
export function stepDotSize(fontScale: number, base = 26): { width: number; height: number; borderRadius: number } {
  const k = Number.isFinite(fontScale) ? Math.min(STEP_NUMBER_MAX_SCALE, Math.max(1, fontScale)) : 1;
  const size = Math.round(base * k);
  return { width: size, height: size, borderRadius: size / 2 };
}

/**
 * A recipe step at large text (from 1.5, isLargeText): the number sits ABOVE its step, so the words get the card's full
 * width. Beside a 52 pt circle the largest text had 274 pt on a big phone and broke "vegetable / s.". Null below 1.5:
 * the page keeps its own styles, exactly as drawn. Steps stand 20 apart then, a number 8 above its own step.
 */
export function stepLayout(fontScale: number): {
  list: { gap: number };
  row: { flexDirection: 'column'; gap: number };
  text: { flex: 0; alignSelf: 'stretch'; paddingTop: 0 };
} | null {
  if (!isLargeText(fontScale)) return null;
  return { list: { gap: 20 }, row: { flexDirection: 'column', gap: 8 }, text: { flex: 0, alignSelf: 'stretch', paddingTop: 0 } };
}

const NBSP = '\u00A0';
/** A number and its unit stay on one line: "12,480 lb". */
export function keepTogether(text: string): string {
  return text.replace(/ /g, NBSP);
}

/** A number keeps its unit on its line ("1 serving is 13 g" never ends a line with "13"); other spaces still break. */
export function keepUnitTogether(text: string): string {
  return text.replace(/(\d) (g|kg|lb|oz|ml|kcal)\b/g, `$1${NBSP}$2`);
}

/**
 * "P 16 g · C 88 g · F 3 g": each letter stays with its number and unit, so the line breaks only at the dots (never
 * "P / 16 g").
 */
export function keepGroupsTogether(text: string): string {
  return text.split(' · ').map(keepTogether).join(' · ');
}

/** "× 8" never splits, so the reps don't land alone on a line; the line may still break before the ×. */
export function keepRepsTogether(detail: string): string {
  return detail.replace(/× (\d)/g, `×${NBSP}$1`);
}

/** In "Last 50 lb × 10": "50 lb" and "× 10" each stay in one piece; the line may still break between them. */
export function keepSetTogether(detail: string): string {
  return keepRepsTogether(detail.replace(/(\d[\d.,]*) (lb|kg)\b/g, `$1${NBSP}$2`));
}

/**
 * The "Values per" box on Create a food: 96 wide at normal sizes; from there it grows with the text so "100" stays
 * whole at the largest size instead of showing "1". The scale is held to 1..3.2 (iOS's largest is about 3.1).
 */
export function perBoxWidth(fontScale: number): number {
  const scale = Number.isFinite(fontScale) ? Math.min(Math.max(fontScale, 1), 3.2) : 1;
  return Math.max(96, Math.ceil(41 * scale) + 34);
}

/** From this text scale a very long word gets places to break (breakLongWords). */
export const LONG_WORD_SCALE = 2;
/** Words this long cannot fit one line of a small phone at the largest text; shorter ones are left whole. */
export const LONG_WORD_LETTERS = 12;

const SOFT_HYPHEN = '\u00AD';
const isVowel = (letter: string | undefined): boolean => letter !== undefined && /[aeiouy]/i.test(letter);
const isConsonant = (letter: string | undefined): boolean => letter !== undefined && !isVowel(letter);

/**
 * At the largest text sizes (from LONG_WORD_SCALE) a word of LONG_WORD_LETTERS letters or more cannot fit one line, and
 * the phone then cuts it anywhere, with no hyphen ("straightfor / ward"). This marks places where it may break WITH a
 * hyphen (soft hyphens, drawn only where a line really ends there): before a single consonant between two vowels
 * ("Unbe-lievably") and between two consonants that stand between vowels ("straightfor-ward"), never leaving fewer than
 * 2 letters before or 3 after. Below that scale, and for every shorter word, the text comes back unchanged.
 */
export function breakLongWords(text: string, fontScale: number): string {
  if (!Number.isFinite(fontScale) || fontScale < LONG_WORD_SCALE) return text;
  return text.replace(/[A-Za-z]+/g, (word) => {
    if (word.length < LONG_WORD_LETTERS) return word;
    let out = word.slice(0, 2);
    let last = 0;
    for (let i = 2; i < word.length; i += 1) {
      const single = isVowel(word[i - 1]) && isConsonant(word[i]) && isVowel(word[i + 1]);
      const pair = isVowel(word[i - 2]) && isConsonant(word[i - 1]) && isConsonant(word[i]) && isVowel(word[i + 1]);
      if ((single || pair) && i - last >= 2 && word.length - i >= 3) {
        out += SOFT_HYPHEN;
        last = i;
      }
      out += word[i];
    }
    return out;
  });
}
