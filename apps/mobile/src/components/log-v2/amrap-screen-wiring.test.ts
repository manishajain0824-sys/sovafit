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
