// Small iPhone at the largest text (checks/you-week-boxes/se-largest, 26 Dec 2026): the titles broke inside the word
// ("Histo/ry", "Consistenc/y"), Consistency's three tiles broke their words letter by letter ("pla/nne/d don/e") and
// History's month numbers ran into each other. At normal text sizes nothing changes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { numberFit, titleFit } from './large-text';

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
