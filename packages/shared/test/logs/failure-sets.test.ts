import { describe, expect, it } from 'vitest';
import { failureSetsLine, failureSetsParts } from '../../src/logs/failure-sets';

const n = (toFailure = false) => ({ setType: 'normal', target: { toFailure } });
const w = (toFailure = false) => ({ setType: 'warmup', target: { toFailure } });
const d = (toFailure = false) => ({ setType: 'drop', target: { toFailure } });

describe('failureSetsLine', () => {
  it('is null with no set to failure', () => {
    expect(failureSetsLine([n(), n(), n()])).toBeNull();
    expect(failureSetsLine([])).toBeNull();
  });
  it('names one set', () => {
    expect(failureSetsLine([n(), n(), n(true)])).toBe('Set 3: go to failure.');
  });
  it('names two sets with "and"', () => {
    expect(failureSetsLine([n(), n(true), n(true)])).toBe('Sets 2 and 3: go to failure.');
  });
  it('names three or more with commas and "and"', () => {
    expect(failureSetsLine([n(), n(true), n(true), n(true)])).toBe('Sets 2, 3 and 4: go to failure.');
    expect(failureSetsLine([n(true), n(true), n(true), n(true), n()])).toBe('Sets 1, 2, 3 and 4: go to failure.');
  });
  it('says "All sets" when every numbered set is to failure', () => {
    expect(failureSetsLine([n(true), n(true)])).toBe('All sets: go to failure.');
    expect(failureSetsLine([n(true), n(true), n(true)])).toBe('All sets: go to failure.');
  });
  it('says "Set 1" for a lone numbered set to failure', () => {
    expect(failureSetsLine([n(true)])).toBe('Set 1: go to failure.');
  });
  it('numbers count normal sets only; warm-ups and drops do not count', () => {
    expect(failureSetsLine([w(), n(), n(true)])).toBe('Set 2: go to failure.');
    expect(failureSetsLine([n(), d(true), n(true)])).toBe('Set 2: go to failure.');
    expect(failureSetsLine([w(true), n(), d(true)])).toBeNull();
    expect(failureSetsLine([w(), n(true), d(), n(true)])).toBe('All sets: go to failure.');
  });
});

describe('failureSetsParts', () => {
  it('marks the numbers bold', () => {
    expect(failureSetsParts([n(), n(true), n(true)])).toEqual([
      { text: 'Sets ', bold: false },
      { text: '2', bold: true },
      { text: ' and ', bold: false },
      { text: '3', bold: true },
      { text: ': go to failure.', bold: false },
    ]);
    expect(failureSetsParts([n(true), n(true)])).toEqual([{ text: 'All sets: go to failure.', bold: false }]);
    expect(failureSetsParts([n()])).toBeNull();
  });
});
