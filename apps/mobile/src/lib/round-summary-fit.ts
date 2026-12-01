// A folded superset round's one line ("Round 2  ① 45×10  ② 70×12  ③ 25×12  ⌄", owner, 30 Nov): numbered dots in the
// exercise colours, on one line that never wraps, at the BIGGEST size that fits. Two exercises: always full size.
// Three or more: 90%, then 80%, only when needed. Still too wide: the first parts whole, then "…" (the round's label and
// chevron are never squeezed; VoiceOver hears every part from the round's button). Pure: log-pages.tsx draws it.

/** Full size (pt): the dot, its numeral, dot → value, and between two parts. Values use the row's caption size. */
export const SUMMARY_FULL = { dot: 20, numeral: 12, dotGap: 5, partGap: 11 } as const;
/** The sizes it may step down to with three or more exercises. */
export const SUMMARY_STEPS = [1, 0.9, 0.8] as const;
/** Dynamic Type grows the line up to this much, no further (as the badges). */
export const SUMMARY_MAX_FONT_SCALE = 1.3;
/** About how wide one character of a value is, as a share of its font size (Bricolage digits ≈ 0.56). */
const CHAR = 0.58;

export type SummarySizes = { dot: number; numeral: number; dotGap: number; partGap: number; value: number };

/** The sizes at a step (1, 0.9, 0.8) for the row's caption size and the phone's text size (capped). */
export function summarySizes(step: number, caption: number, fontScale = 1): SummarySizes {
  const k = step * Math.min(Math.max(1, fontScale), SUMMARY_MAX_FONT_SCALE);
  const r = (n: number) => Math.round(n * k * 2) / 2;
  return {
    dot: r(SUMMARY_FULL.dot),
    numeral: r(SUMMARY_FULL.numeral),
    dotGap: Math.round(SUMMARY_FULL.dotGap * step),
    partGap: Math.round(SUMMARY_FULL.partGap * step),
    value: r(caption),
  };
}

/** About how wide one part is: its dot, the gap, its value. */
export function partWidth(text: string, s: SummarySizes): number {
  return s.dot + s.dotGap + text.length * CHAR * s.value;
}

const lineWidth = (texts: readonly string[], s: SummarySizes) =>
  texts.reduce((n, t) => n + partWidth(t, s), 0) + Math.max(0, texts.length - 1) * s.partGap;

export type SummaryFit = { sizes: SummarySizes; shown: number; ellipsis: boolean };

/**
 * The folded line's size and how many parts it shows whole in `width` pt. Width 0 (not measured yet): full size, every
 * part (the line clips). At least one part shows (cut short by the line itself if even that is too wide).
 */
export function summaryFit(texts: readonly string[], width: number, caption: number, fontScale = 1): SummaryFit {
  const steps = texts.length >= 3 ? SUMMARY_STEPS : SUMMARY_STEPS.slice(0, 1);
  const full = summarySizes(1, caption, fontScale);
  if (width <= 0 || texts.length === 0) return { sizes: full, shown: texts.length, ellipsis: false };
  for (const step of steps) {
    const sizes = summarySizes(step, caption, fontScale);
    if (lineWidth(texts, sizes) <= width) return { sizes, shown: texts.length, ellipsis: false };
  }
  const sizes = summarySizes(steps[steps.length - 1], caption, fontScale);
  const more = sizes.partGap + CHAR * sizes.value * 1.5; // the gap and the "…"
  let shown = 0;
  while (shown < texts.length && lineWidth(texts.slice(0, shown + 1), sizes) + more <= width) shown += 1;
  return { sizes, shown: Math.max(1, shown), ellipsis: true };
}

/** A part's value as the folded line shows it: "45 × 10" → "45×10", "+↓ 30 × 8" → "+↓ 30×8" (VoiceOver keeps "by"). */
export function compactTimes(text: string): string {
  return text.replace(/ × /g, '×');
}
