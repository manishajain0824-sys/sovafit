// A folded superset round's one line ("Round 2  ① 45 × 10  ② 70 × 12  ③ 25 × 12 · +2 drops  ⌄", owner, 30 Nov; the
// approved stacked-v3 mock-up): numbered dots in the exercise colours, on one line that never wraps, at the BIGGEST size
// that fits. Two exercises (no drops): always full size. Three or more items (the drops count is one) step down to 90%,
// 85%, 80%; then, compact, 75% and 70% ("220×10", drops as "+3↓", dots never under 14 pt), so three exercises and their
// drops fit an iPhone SE whole. Still too wide: the drops count keeps its room first, then the first parts whole, then
// "…" (the count always shows; the round's label and chevron are never squeezed; VoiceOver hears every part, drops
// included, from the round's button). Pure: log-pages.tsx draws it.

/** Full size (pt, the mock-up): the dot, its numeral, the value (bold), dot → value, and between two parts. */
export const SUMMARY_FULL = { dot: 20, numeral: 12, value: 15, dotGap: 5, partGap: 11 } as const;
/** The steps it may take with three or more items; the compact ones drop the spaces around × and shorten the drops. */
export const SUMMARY_STEPS = [
  { scale: 1, compact: false },
  { scale: 0.9, compact: false },
  { scale: 0.85, compact: false },
  { scale: 0.8, compact: false },
  { scale: 0.75, compact: true },
  { scale: 0.7, compact: true },
] as const;
/** The smallest numbered dot (pt). */
export const SUMMARY_MIN_DOT = 14;
/** Dynamic Type grows the line up to this much, no further (as the badges). */
export const SUMMARY_MAX_FONT_SCALE = 1.3;
/**
 * About how wide each character of a value is, as a share of its font size (Bricolage Grotesque bold), measured on the
 * staging build: "44 × 10" at 11.5 pt ≈ 37 pt (iPhone SE), "220 × 10" at 12 pt ≈ 46 pt (iPhone 17). Rounded up a
 * little so the line never overruns.
 */
const NARROW: Record<string, number> = { ' ': 0.27, '.': 0.29, ',': 0.29, '·': 0.29, '×': 0.52, ':': 0.29 };
const DIGIT = 0.57;
const OTHER = 0.6;
const ems = (text: string) => [...text].reduce((n, c) => n + (NARROW[c] ?? (c >= '0' && c <= '9' ? DIGIT : OTHER)), 0);

export type SummarySizes = { dot: number; numeral: number; value: number; dotGap: number; partGap: number };

/** The sizes at a step (1 … 0.7) and the phone's text size (capped); a compact step has the tightest gaps (2 / 4 pt). */
export function summarySizes(step: number, fontScale = 1, compact = false): SummarySizes {
  const k = step * Math.min(Math.max(1, fontScale), SUMMARY_MAX_FONT_SCALE);
  const r = (n: number) => Math.round(n * k * 2) / 2;
  return {
    dot: Math.max(SUMMARY_MIN_DOT, r(SUMMARY_FULL.dot)),
    numeral: Math.max(9, r(SUMMARY_FULL.numeral)),
    value: r(SUMMARY_FULL.value),
    // The gaps tighten faster than the type (step²), and to their least on a compact step.
    dotGap: compact ? 2 : Math.round(SUMMARY_FULL.dotGap * step * step),
    partGap: compact ? 4 : Math.round(SUMMARY_FULL.partGap * step * step),
  };
}

const textWidth = (text: string, s: SummarySizes) => ems(text) * s.value;

/** About how wide one part is: its dot, the gap, its value. */
export function partWidth(text: string, s: SummarySizes): number {
  return s.dot + s.dotGap + textWidth(text, s);
}

/** The drops at the end of the line: "· +1 drop", "· +2 drops", or compact "+2↓"; null without any. */
export function dropsSuffix(drops: number, compact = false): string | null {
  if (drops <= 0) return null;
  return compact ? `+${drops}↓` : `· +${drops} drop${drops === 1 ? '' : 's'}`;
}

/** A value as a compact step shows it: "220 × 10" → "220×10". */
export function compactValue(text: string): string {
  return text.replace(/ × /g, '×');
}

const lineWidth = (texts: readonly string[], suffix: string | null, s: SummarySizes) =>
  texts.reduce((n, t) => n + partWidth(t, s), 0) +
  Math.max(0, texts.length - 1) * s.partGap +
  (suffix ? s.partGap + textWidth(suffix, s) : 0);

/** What the line draws: its sizes, the values, how many show whole, the drops count (null without drops), and "…". */
export type SummaryFit = { sizes: SummarySizes; texts: string[]; shown: number; suffix: string | null; ellipsis: boolean };

/**
 * The folded line in `width` pt for these values and the round's drop count. Width 0 (not measured yet): full size,
 * everything (the line clips). At least one part shows (cut short by the line itself if even that is too wide).
 */
export function summaryFit(values: readonly string[], width: number, fontScale = 1, drops = 0): SummaryFit {
  const at = (step: (typeof SUMMARY_STEPS)[number]) => ({
    sizes: summarySizes(step.scale, fontScale, step.compact),
    texts: step.compact ? values.map(compactValue) : [...values],
    suffix: dropsSuffix(drops, step.compact),
  });
  // The drops count is an item: two exercises with drops may step down like three. Two alone stay full size.
  const steps = values.length + (drops > 0 ? 1 : 0) >= 3 ? SUMMARY_STEPS : SUMMARY_STEPS.slice(0, 1);
  if (width <= 0 || values.length === 0) return { ...at(steps[0]), shown: values.length, ellipsis: false };
  for (const step of steps) {
    const line = at(step);
    if (lineWidth(line.texts, line.suffix, line.sizes) <= width) return { ...line, shown: values.length, ellipsis: false };
  }
  // Still too wide: the drops count keeps its room first (it never goes), then as many whole parts as fit, then "…".
  const line = at(steps[steps.length - 1]);
  const kept = line.suffix ? line.sizes.partGap + textWidth(line.suffix, line.sizes) : 0;
  const more = line.sizes.partGap + line.sizes.value; // the gap and the "…"
  let shown = 0;
  while (shown < values.length && lineWidth(line.texts.slice(0, shown + 1), null, line.sizes) + more + kept <= width) shown += 1;
  return { ...line, shown: Math.max(1, shown), ellipsis: true };
}
