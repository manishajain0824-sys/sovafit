import { describe, expect, it } from 'vitest';
import { nextRenewal, renewalSentence } from '../../src';

const SENTENCE = 'Test words: {plan}, each {period}, {price}.';

describe('renewalSentence', () => {
  it('fills the three blanks', () => {
    expect(renewalSentence(SENTENCE, { plan: 'Pro', period: 'year', price: '$390' })).toBe('Test words: Pro, each year, $390.');
  });
  it('is null when a blank is missing, twice or unknown: then there are no words to show', () => {
    for (const s of ['Test words only.', 'Test {plan} {price}', `${SENTENCE} {price}`, `${SENTENCE} {date}`]) {
      expect(renewalSentence(s, { plan: 'Pro', period: 'month', price: '$39' })).toBeNull();
    }
  });
});

describe('nextRenewal', () => {
  it.each([
    ['2026-12-24T09:00:00Z', 'month', '2027-01-24T09:00:00.000Z'],
    ['2027-01-31T09:00:00Z', 'month', '2027-02-28T09:00:00.000Z'],
    ['2026-12-24T09:00:00Z', 'year', '2027-12-24T09:00:00.000Z'],
    ['2028-02-29T09:00:00Z', 'year', '2029-02-28T09:00:00.000Z'],
  ] as const)('%s + 1 %s', (from, period, want) => {
    expect(nextRenewal(Date.parse(from), period)).toBe(want);
  });
});
