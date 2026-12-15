import { describe, expect, it } from 'vitest';
import { isValidCheckinSchedule, nextCheckinRun, zonedWallTimeToInstant, type CheckinSchedule } from '../../src/insights/checkin';

const NY = 'America/New_York';
const base: CheckinSchedule = { weekday: 7, time: '09:00', timeZone: NY, everyWeeks: 1, startDate: '2026-02-23' };

describe('nextCheckinRun', () => {
  it('weekly: the next Sunday 09:00 local, strictly after the given instant', () => {
    expect(nextCheckinRun(base, '2026-02-23T00:00:00Z')).toBe('2026-03-01T14:00:00.000Z'); // EST
    expect(nextCheckinRun(base, '2026-03-01T14:00:00Z')).toBe('2026-03-08T13:00:00.000Z'); // after spring forward: EDT
    expect(nextCheckinRun(base, '2026-03-01T13:59:59Z')).toBe('2026-03-01T14:00:00.000Z');
  });

  it('keeps 09:00 local across the autumn change', () => {
    expect(nextCheckinRun(base, '2026-10-25T14:00:00Z')).toBe('2026-11-01T14:00:00.000Z'); // EST again
    expect(nextCheckinRun(base, '2026-10-18T12:00:00Z')).toBe('2026-10-18T13:00:00.000Z'); // EDT
  });

  it('a time that does not exist (02:30 on spring-forward day) runs just after the gap', () => {
    const s = { ...base, time: '02:30' };
    expect(nextCheckinRun(s, '2026-03-02T00:00:00Z')).toBe('2026-03-08T07:30:00.000Z'); // 03:30 EDT
  });

  it('a time that happens twice (01:30 on fall-back day) runs the first time', () => {
    const s = { ...base, time: '01:30' };
    expect(nextCheckinRun(s, '2026-10-26T00:00:00Z')).toBe('2026-11-01T05:30:00.000Z'); // 01:30 EDT
  });

  it('southern hemisphere zone and a zone ahead of UTC', () => {
    const s: CheckinSchedule = { ...base, timeZone: 'Pacific/Auckland', weekday: 1, time: '08:00', startDate: '2026-09-21' };
    expect(nextCheckinRun(s, '2026-09-20T00:00:00Z')).toBe('2026-09-20T20:00:00.000Z'); // Mon 08:00 NZST (+12)
        expect(nextCheckinRun(s, '2026-09-27T00:00:00Z')).toBe('2026-09-27T19:00:00.000Z'); // Mon 28 Sep 08:00 NZDT (+13)
  });

  it.each([1, 2, 3, 4])('every %i week(s) steps from the first send', (n) => {
    const s = { ...base, everyWeeks: n, weekday: 3 as const, time: '10:00', timeZone: 'UTC', startDate: '2026-01-05' };
    const first = nextCheckinRun(s, '2026-01-05T00:00:00Z');
    expect(first).toBe('2026-01-07T10:00:00.000Z');
    const second = nextCheckinRun(s, first);
    expect((Date.parse(second) - Date.parse(first)) / 86_400_000).toBe(7 * n);
    // far in the future still lands on the same cadence
    const far = Date.parse(nextCheckinRun(s, '2027-06-15T00:00:00Z'));
    expect(((far - Date.parse(first)) / 86_400_000) % (7 * n)).toBe(0);
  });

  it('the first send is the first matching weekday on or after the start date', () => {
    const s = { ...base, timeZone: 'UTC', weekday: 1 as const, startDate: '2026-01-07' }; // a Wednesday
    expect(nextCheckinRun(s, '2026-01-01T00:00:00Z')).toBe('2026-01-12T09:00:00.000Z');
    expect(nextCheckinRun({ ...s, startDate: '2026-01-05' }, '2026-01-01T00:00:00Z')).toBe('2026-01-05T09:00:00.000Z');
  });

  it('is the same in any process time zone', () => {
    expect(zonedWallTimeToInstant('2026-07-01', '12:00', 'Europe/London')).toBe(Date.UTC(2026, 6, 1, 11, 0));
  });

  it('rejects an invalid schedule', () => {
    expect(() => nextCheckinRun({ ...base, everyWeeks: 5 }, '2026-01-01T00:00:00Z')).toThrow(RangeError);
    expect(isValidCheckinSchedule({ ...base, time: '25:00' })).toBe(false);
    expect(isValidCheckinSchedule({ ...base, timeZone: 'Mars/Base' })).toBe(false);
    expect(isValidCheckinSchedule({ ...base, everyWeeks: 4 })).toBe(true);
  });
});
