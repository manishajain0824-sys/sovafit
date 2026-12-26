import { describe, expect, it } from 'vitest';
import { AWARD_RETRY_GAPS_MS, awardRetryDelayMs } from './awards-retry';

const FIN = '2026-12-25T10:00:00.000Z';
const at = (s: number) => Date.parse(FIN) + s * 1000;

describe('awardRetryDelayMs', () => {
  it('asks again after a growing gap for a workout just finished', () => {
    expect(AWARD_RETRY_GAPS_MS.map((_, i) => awardRetryDelayMs(FIN, at(5), i))).toEqual(AWARD_RETRY_GAPS_MS);
    expect(AWARD_RETRY_GAPS_MS[1]).toBeGreaterThan(AWARD_RETRY_GAPS_MS[0]);
  });
  it('stops after the cap', () => {
    expect(awardRetryDelayMs(FIN, at(5), AWARD_RETRY_GAPS_MS.length)).toBeNull();
  });
  it('never polls an old workout', () => {
    expect(awardRetryDelayMs(FIN, at(10 * 60), 0)).toBeNull();
    expect(awardRetryDelayMs(FIN, at(60 * 60 * 24), 0)).toBeNull();
  });
  it('still asks when the phone clock runs a little behind the server (the finish time looks like the future)', () => {
    expect(awardRetryDelayMs(FIN, at(-2), 0)).toBe(AWARD_RETRY_GAPS_MS[0]);
    expect(awardRetryDelayMs(FIN, at(-90), 0)).toBe(AWARD_RETRY_GAPS_MS[0]);
    expect(awardRetryDelayMs(FIN, at(-10 * 60), 0)).toBeNull();
  });
  it('does nothing without a finish time', () => {
    expect(awardRetryDelayMs(null, at(5), 0)).toBeNull();
    expect(awardRetryDelayMs('nonsense', at(5), 0)).toBeNull();
  });
});
