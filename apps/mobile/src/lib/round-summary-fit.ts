// A folded superset round's one line ("Round 2  ① 45 × 10  ② 70 × 12  ③ 25 × 12 · +2 drops  ⌄", owner, 30 Nov; the
// approved stacked-v3 mock-up): numbered dots in the exercise colours, on one line that never wraps, at the BIGGEST size
// that fits. Two exercises: always full size, on every iPhone. Three or more items (the drops count is one) step down
// to 90%, 85%, 80%, then 75% (an iPhone SE), only when needed. Still too wide: the drops count keeps its room first,
// then the first parts whole, then "…" (the count always shows; the round's label and chevron are never squeezed;
// VoiceOver hears every part, drops included, from the round's button). Pure: log-pages.tsx draws it.

/** Full size (pt, the mock-up): the dot, its numeral, the value (bold), dot → value, and between two parts. */
export const SUMMARY_FULL = { dot: 20, numeral: 12, value: 15, dotGap: 5, partGap: 11 } as const;
/** The sizes it may step down to with three or more exercises. */
export const SUMMARY_STEPS = [1, 0.9, 0.85, 0.8, 0.75] as const;
/** Dynamic Type grows the line up to this much, no further (as the badges). */
export const SUMMARY_MAX_FONT_SCALE = 1.3;
/**
 * About how wide each character of a value is, as a share of its font size (Bricolage Grotesque bold, measured on the
 * approved mock-up: "45 × 10" at 15 pt ≈ 41 pt; these round up a little so the line never overruns).
 */
const NARROW: Record<string, number> = { ' ': 0.24, '.': 0.26, ',': 0.26, '·': 0.26, '×': 0.48, ':': 0.26 };
const DIGIT = 0.52;
const OTHER = 0.56;
const ems = (text: string) => [...text].reduce((n, c) => n + (NARROW[c] ?? (c >= '0' && c <= '9' ? DIGIT : OTHER)), 0);

export type SummarySizes = { dot: number; numeral: number; value: number; dotGap: number; partGap: number };

/** The sizes at a step (1, 0.9, 0.85, 0.8) and the phone's text size (capped). */
export function summarySizes(step: number, fontScale = 1): SummarySizes {
  const k = step * Math.min(Math.max(1, fontScale), SUMMARY_MAX_FONT_SCALE);
  const r = (n: number) => Math.round(n * k * 2) / 2;
  return {
    dot: r(SUMMARY_FULL.dot),
    numeral: r(SUMMARY_FULL.numeral),
    value: r(SUMMARY_FULL.value),
    // The gaps tighten faster than the type (step²): at 75% they are about half, so three parts fit an iPhone SE.
    dotGap: Math.round(SUMMARY_FULL.dotGap * step * step),
    partGap: Math.round(SUMMARY_FULL.partGap * step * step),
  };
}

const textWidth = (text: string, s: SummarySizes) => ems(text) * s.value;

/** About how wide one part is: its dot, the gap, its value. */
export function partWidth(text: string, s: SummarySizes): number {
  return s.dot + s.dotGap + textWidth(text, s);
}

/** The drops at the end of the line: "· +1 drop", "· +2 drops"; null without any. */
export function dropsSuffix(drops: number): string | null {
  return drops > 0 ? `· +${drops} drop${drops === 1 ? '' : 's'}` : null;
}

const lineWidth = (texts: readonly string[], suffix: string | null, s: SummarySizes) =>
  texts.reduce((n, t) => n + partWidth(t, s), 0) +
  Math.max(0, texts.length - 1) * s.partGap +
  (suffix ? s.partGap + textWidth(suffix, s) : 0);

export type SummaryFit = { sizes: SummarySizes; shown: number; suffix: boolean; ellipsis: boolean };

/**
 * The folded line's size, how many parts it shows whole in `width` pt, and whether the drops suffix (an item like any
 * other) still shows. Width 0 (not measured yet): full size, everything (the line clips). At least one part shows (cut
 * short by the line itself if even that is too wide).
 */
export function summaryFit(texts: readonly string[], width: number, fontScale = 1, suffix: string | null = null): SummaryFit {
  // The drops suffix counts as an item: two exercises with drops may step down like three.
  const steps = texts.length + (suffix ? 1 : 0) >= 3 ? SUMMARY_STEPS : SUMMARY_STEPS.slice(0, 1);
  const hasSuffix = suffix !== null;
  const full = summarySizes(1, fontScale);
  if (width <= 0 || texts.length === 0) return { sizes: full, shown: texts.length, suffix: hasSuffix, ellipsis: false };
  for (const step of steps) {
    const sizes = summarySizes(step, fontScale);
    if (lineWidth(texts, suffix, sizes) <= width) return { sizes, shown: texts.length, suffix: hasSuffix, ellipsis: false };
  }
  // Still too wide: the drops count keeps its room first (it never goes), then as many whole parts as fit, then "…".
  const sizes = summarySizes(steps[steps.length - 1], fontScale);
  const kept = suffix ? sizes.partGap + textWidth(suffix, sizes) : 0;
  const more = sizes.partGap + sizes.value; // the gap and the "…"
  let shown = 0;
  while (shown < texts.length && lineWidth(texts.slice(0, shown + 1), null, sizes) + more + kept <= width) shown += 1;
  return { sizes, shown: Math.max(1, shown), suffix: hasSuffix, ellipsis: true };
}
