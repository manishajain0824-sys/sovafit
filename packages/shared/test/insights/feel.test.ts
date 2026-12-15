import { describe, expect, it } from 'vitest';
import { FEELINGS, composeFinishNotes } from '../../src/logs/finish-note';
import { feelFromScore, feelScore, feelScoreFromNotes } from '../../src/insights/feel';

describe('feel mapping', () => {
  it('Easy, OK, Good, Hard, Max are 1 to 5', () => {
    expect(FEELINGS.map(feelScore)).toEqual([1, 2, 3, 4, 5]);
  });
  it('round-trips and rejects out-of-range scores', () => {
    for (const f of FEELINGS) expect(feelFromScore(feelScore(f))).toBe(f);
    expect(feelFromScore(0)).toBeNull();
    expect(feelFromScore(6)).toBeNull();
    expect(feelFromScore(2.5)).toBeNull();
  });
  it('reads the number from a finish note, null when there is none', () => {
    expect(feelScoreFromNotes(composeFinishNotes('Hard', 'legs heavy'))).toBe(4);
    expect(feelScoreFromNotes('Felt: Max')).toBe(5);
    expect(feelScoreFromNotes('legs heavy\nFelt: Easy')).toBeNull();
    expect(feelScoreFromNotes(null)).toBeNull();
  });
});
