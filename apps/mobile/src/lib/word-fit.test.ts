import { describe, expect, it } from 'vitest';
import { longWordMaxScale } from './word-fit';

const LARGEST = 3.12;
/** The "Join <coach>" pill on the small phone (375 pt), without its sides, and its 19 pt label. */
const PILL = 263;

describe('longWordMaxScale: the longest word stays in one piece at large text', () => {
  it('changes nothing at normal sizes, however long the word', () => {
    for (const scale of [0.82, 1, 1.12, 1.35, 1.49]) expect(longWordMaxScale('Join Internationalisation', 19, 60, scale)).toBeUndefined();
  });

  it('changes nothing when every word fits as it is', () => {
    expect(longWordMaxScale('Go to sign in', 19, PILL, LARGEST)).toBeUndefined();
    expect(longWordMaxScale('Join Demo Coaching', 19, 600, LARGEST)).toBeUndefined();
  });

  it('stops "Join Demo Coaching" growing before "Coaching" breaks on the small phone', () => {
    const scale = longWordMaxScale('Join Demo Coaching', 19, PILL, LARGEST);
    expect(scale).toBeGreaterThan(1.5);
    expect(scale).toBeLessThan(LARGEST);
  });

  it('goes by the longest word, not by the whole text, and a hyphen is a place to break', () => {
    expect(longWordMaxScale('a b c d Coaching', 19, PILL, LARGEST)).toBe(longWordMaxScale('Coaching', 19, PILL, LARGEST));
    expect(longWordMaxScale('Knee-to-Wall', 19, PILL, LARGEST)).toBeUndefined();
  });

  it('gives a longer word less, and never goes below the normal size', () => {
    const coaching = longWordMaxScale('Join Coaching', 19, PILL, LARGEST)!;
    expect(longWordMaxScale('Join Transformations', 19, PILL, LARGEST)!).toBeLessThan(coaching);
    expect(longWordMaxScale(`Join ${'m'.repeat(60)}`, 19, PILL, LARGEST)).toBe(1);
  });

  it('waits for the width: nothing before the line has been measured', () => {
    expect(longWordMaxScale('Join Demo Coaching', 19, 0, LARGEST)).toBeUndefined();
    expect(longWordMaxScale('', 19, PILL, LARGEST)).toBeUndefined();
  });
});
