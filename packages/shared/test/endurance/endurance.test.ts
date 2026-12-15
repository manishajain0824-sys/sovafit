import { describe, expect, it } from 'vitest';
import {
  MAX_ENTRY_DISTANCE_M,
  tierThresholdInUnit,
  ENDURANCE_TIERS,
  countsTowardEndurance,
  cumulativeDistanceM,
  dedupeDistanceEntries,
  enduranceProgress,
  isAppleHealthDuplicate,
  remainingInUnit,
  type DistanceEntry,
} from '../../src/endurance/endurance';

const T0 = Date.UTC(2026, 11, 1, 8, 0, 0);
const e = (o: Partial<DistanceEntry> & { id: string }): DistanceEntry => ({
  source: 'manual', trackingType: 'cardio', startMs: T0, durationS: 1800, distanceM: 5000, ...o,
});

describe('tiers', () => {
  it('has 11 ascending tiers Rookie to Immortal', () => {
    expect(ENDURANCE_TIERS.map((t) => t.thresholdKm)).toEqual([1, 5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000]);
    expect(ENDURANCE_TIERS.map((t) => t.label)).toEqual(['Rookie', 'Challenger', 'Contender', 'Competitor', 'Endurance', 'Elite', 'Champion', 'Legend', 'Unstoppable', 'Icon', 'Immortal']);
    expect(ENDURANCE_TIERS[0]!.id).toBe('rookie');
    expect(ENDURANCE_TIERS[10]!.id).toBe('immortal');
  });
});

describe('cumulativeDistanceM', () => {
  it('sums every distance entry and ignores missing or bad values', () => {
    const total = cumulativeDistanceM([
      e({ id: 'a', distanceM: 5000, startMs: T0 }),
      e({ id: 'b', distanceM: 1500, startMs: T0 + 86_400_000 }),
      e({ id: 'c', distanceM: null, startMs: T0 + 2 * 86_400_000 }),
      e({ id: 'd', distanceM: -5, startMs: T0 + 3 * 86_400_000 }),
      e({ id: 'f', distanceM: NaN, startMs: T0 + 4 * 86_400_000 }),
    ]);
    expect(total).toBe(6500);
  });
  it('counts by tracking type: distance and every cardio type, not weight_distance or others', () => {
    for (const t of ['distance', 'cardio', 'cardio_incline', 'cardio_level']) expect(countsTowardEndurance(t)).toBe(true);
    for (const t of ['weight_distance', 'weight_reps', 'time', 'reps']) expect(countsTowardEndurance(t)).toBe(false);
    expect(cumulativeDistanceM([e({ id: 's', trackingType: 'cardio_level' }), e({ id: 'x', trackingType: 'weight_distance' })])).toBe(5000);
  });
  it('ignores a typo entry over the cap', () => {
    expect(cumulativeDistanceM([e({ id: 'a', distanceM: 500_000 }), e({ id: 'b', distanceM: MAX_ENTRY_DISTANCE_M, startMs: T0 + 9e7 })])).toBe(MAX_ENTRY_DISTANCE_M);
  });
  it('is 0 with no entries', () => expect(cumulativeDistanceM([])).toBe(0));
});

describe('Apple Health double count', () => {
  const manual = e({ id: 'm' });
  it('drops an import of the same activity', () => {
    const imp = e({ id: 'h', source: 'apple_health', startMs: T0 + 2 * 60_000, distanceM: 5100 });
    expect(isAppleHealthDuplicate(imp, manual)).toBe(true);
    expect(cumulativeDistanceM([manual, imp])).toBe(5000);
    expect(cumulativeDistanceM([imp, manual])).toBe(5000);
  });
  it('matches by 50% overlap of the shorter activity, even with starts far apart', () => {
    const imp = e({ id: 'h', source: 'apple_health', startMs: T0 + 25 * 60_000, durationS: 600, distanceM: 4800 });
    expect(isAppleHealthDuplicate(imp, manual)).toBe(true);
    const barely = e({ id: 'h2', source: 'apple_health', startMs: T0 + 29 * 60_000, durationS: 1800, distanceM: 4800 });
    expect(isAppleHealthDuplicate(barely, manual)).toBe(false);
  });
  it('falls back to a 15 minute start window when a duration is missing', () => {
    const near = e({ id: 'h', source: 'apple_health', durationS: null, startMs: T0 + 10 * 60_000 });
    const far = e({ id: 'h2', source: 'apple_health', durationS: null, startMs: T0 + 40 * 60_000 });
    expect(isAppleHealthDuplicate(near, manual)).toBe(true);
    expect(isAppleHealthDuplicate(far, manual)).toBe(false);
    expect(isAppleHealthDuplicate(near, e({ id: 'm0', durationS: null }))).toBe(true);
  });
  it('treats an Infinity duration as missing', () => {
    const inf = e({ id: 'h', source: 'apple_health', durationS: Infinity, startMs: T0 + 40 * 60_000 });
    expect(isAppleHealthDuplicate(inf, manual)).toBe(false);
  });
  it('matches 1:1: one manual entry cancels only one of two imports', () => {
    const i1 = e({ id: 'i1', source: 'apple_health' });
    const i2 = e({ id: 'i2', source: 'apple_health' });
    expect(cumulativeDistanceM([manual, i1, i2])).toBe(10000);
    expect(cumulativeDistanceM([manual, e({ id: 'm2' }), i1, i2])).toBe(10000);
  });
  it('collapses the same Apple Health workout id seen twice', () => {
    const i1 = e({ id: 'i1', source: 'apple_health', externalId: 'hk-1', startMs: T0 + 9e7 });
    const i2 = e({ id: 'i2', source: 'apple_health', externalId: 'hk-1', startMs: T0 + 9e7 });
    expect(cumulativeDistanceM([i1, i2])).toBe(5000);
  });
  it('never matches when either side has a missing or bad distance', () => {
    for (const bad of [null, NaN, Infinity, -1, 0]) {
      expect(isAppleHealthDuplicate(e({ id: 'h', source: 'apple_health' }), e({ id: 'mb', distanceM: bad }))).toBe(false);
      expect(isAppleHealthDuplicate(e({ id: 'h', source: 'apple_health', distanceM: bad }), manual)).toBe(false);
    }
    // a manual NaN entry counts 0 and must not swallow the import
    expect(cumulativeDistanceM([e({ id: 'mb', distanceM: NaN }), e({ id: 'h', source: 'apple_health' })])).toBe(5000);
  });
  it('keeps an import at a different time', () => {
    const imp = e({ id: 'h', source: 'apple_health', startMs: T0 + 6 * 3_600_000 });
    expect(cumulativeDistanceM([manual, imp])).toBe(10000);
  });
  it('keeps an import with a very different distance', () => {
    const imp = e({ id: 'h', source: 'apple_health', distanceM: 2000 });
    expect(cumulativeDistanceM([manual, imp])).toBe(7000);
  });
  it('never merges two manual entries or two imports', () => {
    expect(cumulativeDistanceM([manual, e({ id: 'm2' })])).toBe(10000);
    const i1 = e({ id: 'i1', source: 'apple_health' });
    const i2 = e({ id: 'i2', source: 'apple_health' });
    expect(dedupeDistanceEntries([i1, i2])).toHaveLength(2);
  });
});

describe('enduranceProgress', () => {
  it('below the first tier', () => {
    const p = enduranceProgress(400);
    expect(p.current).toBeNull();
    expect(p.next?.id).toBe('rookie');
    expect(p.remainingM).toBe(600);
    expect(p.fraction).toBeCloseTo(0.4);
  });
  it('exactly on a threshold reaches the tier', () => {
    const p = enduranceProgress(5000);
    expect(p.current?.id).toBe('challenger');
    expect(p.next?.id).toBe('contender');
    expect(p.remainingM).toBe(5000);
    expect(p.fraction).toBe(0);
  });
  it('mid band', () => {
    const p = enduranceProgress(30_000);
    expect(p.current?.id).toBe('competitor');
    expect(p.next?.id).toBe('endurance');
    expect(p.remainingM).toBe(20_000);
    expect(p.fraction).toBeCloseTo(0.2);
  });
  it('top tier has no next', () => {
    const p = enduranceProgress(9_000_000);
    expect(p.current?.id).toBe('immortal');
    expect(p.next).toBeNull();
    expect(p.remainingM).toBe(0);
    expect(p.fraction).toBe(1);
  });
  it('treats bad totals as 0', () => expect(enduranceProgress(NaN).current).toBeNull());
  it('converts remaining distance with the shared unit logic', () => {
    const p = enduranceProgress(0);
    expect(remainingInUnit(p, 'km')).toBe(1);
    expect(remainingInUnit(p, 'mi')).toBe(0.62);
    expect(tierThresholdInUnit(ENDURANCE_TIERS[1]!, 'mi')).toBe(3.11);
    expect(tierThresholdInUnit(ENDURANCE_TIERS[1]!, 'km')).toBe(5);
  });
});
