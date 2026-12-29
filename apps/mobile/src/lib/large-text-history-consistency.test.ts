// Small iPhone at the largest text (checks/you-week-boxes/se-largest, 26 Dec 2026): the titles broke inside the word
// ("Histo/ry", "Consistenc/y"), Consistency's three tiles broke their words letter by letter ("pla/nne/d don/e") and
// History's month numbers ran into each other. At normal text sizes nothing changes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHART_LABEL_MAX_SCALE, DAY_NUMBER_MAX_SCALE, LARGE_TEXT_SCALE, chartLabelFit, dayNumberFit, numberFit, titleFit } from './large-text';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('titleFit', () => {
  it('changes nothing at normal text sizes', () => {
    expect(titleFit('Consistency', false)).toEqual({});
    expect(titleFit('Personal bests', false)).toEqual({});
  });

  it('at large text a one-word title shrinks to its line instead of breaking inside the word', () => {
    expect(titleFit('Consistency', true)).toEqual({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 });
    expect(titleFit(' History ', true)).toEqual({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 });
  });

  it('a title of several words keeps wrapping between its words', () => {
    expect(titleFit('Personal bests', true)).toEqual({});
  });
});

describe('the screens use it', () => {
  it('the section title of the You detail screens (Consistency, Strength, …)', () => {
    const parts = read('../components/progress/parts.tsx');
    expect(parts).toMatch(/text\('screenTitle'\)[^>]*maxFontSizeMultiplier=\{TITLE_MAX_SCALE\}[^>]*\{\.\.\.titleFit\(title, large\)\}/);
  });

  it("History's title stops growing like the other titles and fits its line", () => {
    const history = read('../app/(app)/history.tsx');
    expect(history).toMatch(/text\('screenTitle'\)[^>]*maxFontSizeMultiplier=\{TITLE_MAX_SCALE\}[^>]*\{\.\.\.titleFit\('History', large\)\}/);
  });

  it("History's month numbers go one under the other at large text, each with its word beside it", () => {
    const history = read('../app/(app)/history.tsx');
    expect(history).toContain('stackWhenLarge(large)');
    expect(history).toMatch(/function Stat\([^)]*large[^)]*\)/);
    expect(history).toContain('stackedFill(large)');
    expect(history).toContain('large && styles.statStack');
  });

  // The retake with real workouts (26 Dec): the month's training time ended in "…" ("45 min", "12h 40m").
  it("History's month numbers shrink to their line at large text instead of being cut off", () => {
    expect(numberFit(true)).toEqual({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5 });
    const history = read('../app/(app)/history.tsx');
    expect(history).toMatch(/<Text style=\{\[text\('bigNumber'\), styles\.ink, large && styles\.statNumber\]\} \{\.\.\.numberFit\(large\)\}>\{value\}<\/Text>/);
    // The number may not be wider than its card, or there is nothing to shrink to.
    expect(history).toMatch(/statNumber: \{ flexShrink: 1, maxWidth: '100%' \}/);
  });

  it('at normal text sizes the month numbers are as before: no line limit, no shrinking', () => {
    expect(numberFit(false)).toEqual({});
  });

  it("Consistency's three tiles go one under the other at large text", () => {
    const consistency = read('../app/(app)/progress-detail/consistency.tsx');
    expect(consistency).toContain('stackWhenLarge(large)');
    expect(consistency.match(/<StatBox\b[^/]*\bstacked=\{large\}/g)?.length).toBe(3);
    const parts = read('../components/progress/parts.tsx');
    expect(parts).toContain('stackedFill(stacked)');
  });
});

// The retake with real workouts (checks/one-logger-large-text/se-largest-real, 26 Dec 2026), older code: History's
// rows broke the date one letter a line ("T/u/e/2/2"), Consistency's chart labels ran over its heading and broke
// ("n/ow"), and the calendar's two-digit days were cut off. At normal text sizes nothing changes.
describe('small labels in a narrow column (chart, calendar)', () => {
  it('change nothing at normal text sizes', () => {
    expect(chartLabelFit(false)).toEqual({});
    expect(dayNumberFit(false)).toEqual({});
  });

  it('at large text a chart label stays on one line, grows no further than where "large" begins, and shrinks to its column', () => {
    expect(CHART_LABEL_MAX_SCALE).toBe(LARGE_TEXT_SCALE);
    expect(chartLabelFit(true)).toEqual({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5, maxFontSizeMultiplier: CHART_LABEL_MAX_SCALE });
  });

  it('at large text a calendar day stays whole: one line, at most twice its size, shrinking to its box', () => {
    expect(DAY_NUMBER_MAX_SCALE).toBe(2);
    expect(dayNumberFit(true)).toEqual({ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.5, maxFontSizeMultiplier: DAY_NUMBER_MAX_SCALE });
  });
});

describe('History rows and the Consistency chart and calendar at large text', () => {
  const history = read('../app/(app)/history.tsx');
  const consistency = read('../app/(app)/progress-detail/consistency.tsx');

  it("History's rows: the date is one line above the name, and the narrow date column is not drawn", () => {
    expect(history).toMatch(/<LogRow key=\{[^}]+\} row=\{[^}]+\} large=\{large\}/);
    expect(history).toMatch(/\{large \? null : \(\s*<View style=\{styles\.dateCol\}>/);
    expect(history).toMatch(/\{large \? <Text style=\{\[text\('caption'\), styles\.bold\]\}>\{keepTogether\(`\$\{row\.dow\} \$\{row\.num\}`\)\}<\/Text> : null\}\s*<Text style=\{text\('sectionHeading'\)\}>\{row\.name\}<\/Text>/);
  });

  it('at normal text sizes the date column is as before', () => {
    expect(history).toMatch(/dateCol: \{ width: tapTarget\.min, alignItems: 'center' \}/);
    expect(history).toMatch(/<Text style=\{\[text\('caption'\), styles\.bold\]\}>\{row\.dow\}<\/Text>\s*<Text style=\{\[text\('sectionHeading'\), styles\.dayNum\]\}>\{row\.num\}<\/Text>/);
  });

  it("the chart grows with its labels at large text, so they never run over the heading above", () => {
    expect(consistency).toMatch(/bars: \{ flexDirection: 'row', alignItems: 'flex-end', height: BAR_MAX \+ 44 \}/);
    expect(consistency).toMatch(/barsLarge: \{ height: undefined, minHeight: BAR_MAX \+ 44 \}/);
    expect(consistency).toContain('<View style={[styles.bars, large && styles.barsLarge, { gap: GAP }]}>');
  });

  it('both chart labels (the count above a bar, the week below it) fit their column', () => {
    expect(consistency.match(/large && styles\.fitLabel[^>]*\{\.\.\.chartLabelFit\(large\)\}>/g)?.length).toBe(2);
    expect(consistency).toMatch(/fitLabel: \{ alignSelf: 'stretch', textAlign: 'center' \}/);
  });

  // Small iPhone at the largest text (checks/batch-join-9/phone/sr, 27 Dec 2026): "All planned done" ran off the card's
  // edge ("All planned do"). An entry is never wider than the card and its words wrap; where it fits nothing moves.
  it("the chart legend's words wrap inside the card instead of running off its edge", () => {
    expect(consistency.match(/<View style=\{\[styles\.legendItem, \{ gap: GAP \}\]\}>/g)?.length).toBe(2);
    expect(consistency.match(/<Text style=\{\[text\('caption'\), styles\.legendLabel, \{ color: colors\.text \}\]\}>/g)?.length).toBe(2);
    expect(consistency).toMatch(/legendItem: \{ flexDirection: 'row', alignItems: 'center', maxWidth: '100%' \}/);
    expect(consistency).toMatch(/legendLabel: \{ flexShrink: 1 \}/);
    expect(consistency).toMatch(/legend: \{ flexDirection: 'row', flexWrap: 'wrap' \}/);
  });

  it('a calendar day fits its box', () => {
    expect(consistency).toMatch(/large && styles\.fitLabel,?\s*\]\}\s*\{\.\.\.dayNumberFit\(large\)\}\s*>\s*\{String\(d\.day\)\}/);
  });
});
