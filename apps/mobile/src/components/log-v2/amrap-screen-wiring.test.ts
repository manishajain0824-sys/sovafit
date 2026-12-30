// The AMRAP window's wiring, read from its source (the screen has hooks and native views; the rules are in amrap-logic).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./amrap-screen.tsx', import.meta.url), 'utf8');
const timeUp = source.slice(source.indexOf('testID="amrap-score"'), source.indexOf('// Running or paused'));

describe('Time is up', () => {
  it('draws the Skip link only when the question can open (0 rounds, nothing to save)', () => {
    expect(timeUp).toContain('testID="amrap-skip"');
    expect(timeUp).toMatch(/\{skipLinkShown\(phase, rounds, canSave\) \? \(\s*<Pressable testID="amrap-skip"/);
  });
  it('before Start the link is always there', () => {
    const before = source.slice(source.indexOf('testID="amrap-plan"'), source.indexOf('testID="amrap-score"'));
    expect(before).toContain('testID="amrap-skip"');
    expect(before).not.toContain('skipLinkShown');
  });
});

// The look, against drawing-v9 / v17 (Manager look check, 28 Dec).
const parts = readFileSync(new URL('./amrap-parts.tsx', import.meta.url), 'utf8');

describe('the look as drawn', () => {
  it('the plan, score and round cards are the painter hero card (outline and soft gradient)', () => {
    for (const id of ['amrap-plan', 'amrap-score', 'amrap-round-card']) expect(source).toContain(`<Card testID="${id}" variant="hero"`);
    expect(source).not.toContain('<Hero');
  });
  it('the small labels on the plan and score cards are in the accent text colour', () => {
    expect(source.match(/styles\.kicker/g)).toHaveLength(2);
    expect(source).toMatch(/kicker: \{ color: palette\.copperText/);
  });
  it('Reps in total has the accent line', () => {
    expect(source).toContain('<Card testID="amrap-totals" variant="l1" accent');
  });
  it('list rows are divided by lines (the Divider view, never a per-side border colour)', () => {
    expect(source.match(/<View key=\{r\.id\} style=\{styles\.planRow\}>\s*<Divider edge="top" \/>/g)).toHaveLength(2);
    expect(parts).toMatch(/styles\.stepRow, \{ gap: space\[2\] \}\]\}>\s*<Divider edge="top" \/>/);
  });
  it('Save score is not dimmed by the 2 s guard (the press is still ignored)', () => {
    expect(source).toContain('ariaDisabled={!canSave}');
    expect(source).toContain('if (!canSave || timeUpDead(endedSince.current, Date.now())');
  });
  it('the round times card keeps the height of three rows', () => {
    expect(parts).toMatch(/timesTall: \{ minHeight: 166 \}/);
    expect(source).toContain('tall={!(long8 || largest)}');
  });
  it('the paused dial is one plain grey circle with a thin border, no rings', () => {
    expect(parts).toMatch(/\{paused \? null : \(\s*<>/);
    expect(parts).toContain('paused && { borderWidth: 1.5, borderColor: palette.line }');
    expect(parts).toContain('const bg = paused ? palette.fill');
  });
  it('the End and Skip sheets have no X (Edit reps keeps it)', () => {
    for (const id of ['amrap-ask-sheet', 'amrap-skip-sheet']) expect(source).toMatch(new RegExp(`testID="${id}" closeX=\\{false\\}`));
    expect(source.match(/closeX=\{false\}/g)).toHaveLength(2);
    expect(parts).toMatch(/\{closeX \? \(\s*<Pressable testID=\{`\$\{testID\}-x`\}/);
  });
  it('Skip it moves on only once its question has left the screen', () => {
    // Moving on can open the finish sheet, and iOS drops a pop-up opened while another is still closing.
    const skipIt = source.slice(source.indexOf('const skipIt = '), source.indexOf('const skipClosed = '));
    expect(skipIt).not.toContain('onSkipped()');
    expect(source).toMatch(/const skipClosed = \(\) => \{\s*if \(skipping\.current\) onSkipped\(\);/);
    expect(source).toMatch(/testID="amrap-skip-sheet"[^>]*onDismiss=\{skipClosed\}/);
    expect(parts).toMatch(/<BottomSheet [^>]*onDismiss=\{onDismiss\}/);
  });
  it('"not compared" shows only once a rep number differs from the coach', () => {
    expect(source).toContain('const notCompared = hasOwnRepsWith(block, draft.length ? draft : rows.map((r) => r.reps));');
  });
});

const stepBody = readFileSync(new URL('./step-body.tsx', import.meta.url), 'utf8');

describe('a skipped AMRAP\'s set rows', () => {
  const setsCardPart = stepBody.slice(stepBody.indexOf('<SetsCard'), stepBody.indexOf('subline={<ProgressionLine'));
  it('look read only: no tick, mark all, drop or add set', () => {
    expect(stepBody).toContain('stepRowsReadOnly(log, stop.blockIndex, readOnly)');
    expect(setsCardPart).toContain('readOnly={rowsReadOnly}');
    expect(setsCardPart).toContain('onMarkAll={rowsReadOnly ||');
    expect(setsCardPart).toContain('drop={!rowsReadOnly &&');
    expect(setsCardPart).toContain('onAddSet={rowsReadOnly ?');
  });
});
