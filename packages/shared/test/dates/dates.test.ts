import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  IsoDateSchema,
  addDays,
  diffDays,
  isoWeekday,
  localDateOf,
  zonedParts,
  localToday,
  monthGrid,
  programDayToDate,
  programEndDate,
  startOfWeek,
} from '../../src/dates/dates';

afterEach(() => vi.useRealTimers());

describe('date maths', () => {
  it('crosses year and leap-day boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('diffs days', () => {
    expect(diffDays('2026-03-01', '2026-03-29')).toBe(28);
    expect(diffDays('2026-03-29', '2026-03-01')).toBe(-28);
  });
  it('finds weekdays and week starts', () => {
    expect(isoWeekday('2026-11-09')).toBe(1);
    expect(isoWeekday('2026-11-15')).toBe(7);
    expect(startOfWeek('2026-11-15')).toBe('2026-11-09');
    expect(startOfWeek('2026-11-09')).toBe('2026-11-09');
  });
  it('builds a Monday-first month grid', () => {
    const grid = monthGrid('2026-11');
    expect(grid).toHaveLength(6);
    expect(grid[0]![0]).toBe('2026-10-26');
    expect(grid[5]![6]).toBe('2026-12-06');
    expect(grid.every((w) => w.length === 7)).toBe(true);
    expect(monthGrid('2027-02')).toHaveLength(4);
  });
});

describe('program dates', () => {
  it('survives DST changes', () => {
    expect(programDayToDate('2026-03-28', 1, 2)).toBe('2026-03-29');
    expect(programDayToDate('2026-03-07', 2, 2)).toBe('2026-03-15');
  });
  it('computes the end date', () => {
    expect(programEndDate('2026-11-09', 4)).toBe('2026-12-06');
  });
});

describe('localDateOf', () => {
  it("gives the calendar day of an instant in the viewer's zone", () => {
    // 11:30 pm on 31 Oct in Los Angeles is already 1 Nov in UTC and in Auckland.
    const iso = '2026-11-01T06:30:00Z';
    expect(localDateOf(iso, 'America/Los_Angeles')).toBe('2026-10-31');
    expect(localDateOf(iso, 'UTC')).toBe('2026-11-01');
    expect(localDateOf(iso, 'Pacific/Auckland')).toBe('2026-11-01');
    expect(localDateOf('2026-11-01T12:30:00+00:00', 'Pacific/Auckland')).toBe('2026-11-02');
  });

  it('returns YYYY-MM-DD in the device zone too', () => {
    expect(localDateOf('2026-11-01T06:30:00Z')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('localToday', () => {
  it('uses the viewer time zone', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-04T08:30:00Z'));
    expect(localToday('Pacific/Auckland')).toBe('2026-11-04');
    expect(localToday('America/Los_Angeles')).toBe('2026-11-04');
    vi.setSystemTime(new Date('2026-11-04T11:30:00Z'));
    expect(localToday('Pacific/Auckland')).toBe('2026-11-05');
    expect(localToday('America/Los_Angeles')).toBe('2026-11-04');
  });

  it('always returns YYYY-MM-DD, in the device zone too', () => {
    expect(localToday()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(localToday('Pacific/Auckland')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("does not rely on the locale's own date format (Hermes may not honour en-CA)", () => {
    // Fake only Date: faking Intl too would bypass the spy below.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-04T12:00:00Z'));
    // A runtime with limited locale data might format en-CA like en-US.
    // `format` is a getter that returns a bound function (TypeScript types it as a method, so patch it by hand).
    const proto = Intl.DateTimeFormat.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, 'format');
    Object.defineProperty(proto, 'format', { configurable: true, get: () => () => '1/4/2026' });
    try {
      expect(localToday('UTC')).toBe('2026-01-04');
    } finally {
      if (original) Object.defineProperty(proto, 'format', original);
    }
  });
});

describe('IsoDateSchema', () => {
  it('accepts real dates and rejects impossible ones', () => {
    expect(IsoDateSchema.safeParse('2026-02-28').success).toBe(true);
    expect(IsoDateSchema.safeParse('2026-02-31').success).toBe(false);
    expect(IsoDateSchema.safeParse('2026-02-30').success).toBe(false);
    expect(IsoDateSchema.safeParse('2026-2-3').success).toBe(false);
  });

  it('reports a badly formatted date as a format error instead of throwing', () => {
    for (const bad of ['31/12/2026', '', 'tomorrow']) {
      const r = IsoDateSchema.safeParse(bad);
      expect(r.success).toBe(false);
      expect(r.error?.issues.map((i) => i.message)).toEqual(['Use the format YYYY-MM-DD.']);
    }
  });
});

describe('zonedParts in UTC (no Intl: the web server renders every page in UTC)', () => {
  const intl = (instant: string | number | Date, timeZone: string) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
      hourCycle: 'h23', numberingSystem: 'latn',
    }).formatToParts(instant instanceof Date ? instant : new Date(instant));
    const get = (t: Intl.DateTimeFormatPartTypes) => Number(parts.find((p) => p.type === t)?.value ?? 0);
    return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24, minute: get('minute'), second: get('second') };
  };
  const instants: Array<string | number | Date> = [
    '2026-12-01T00:00:00Z', '2026-12-31T23:59:59.999Z', '2024-02-29T12:30:45Z', '2026-03-29T01:00:00+02:00',
    '2026-07-04T18:05:09.123-07:00', 0, 1767225599000, new Date('2030-01-01T00:00:00Z'), '2026-11-01',
  ];
  it.each(['UTC', 'Etc/UTC'])('matches Intl for %s', (tz) => {
    for (const i of instants) expect(zonedParts(i, tz)).toEqual(intl(i, tz));
    expect(localDateOf('2026-12-31T23:59:59Z', tz)).toBe('2026-12-31');
  });
  it('an invalid instant still throws, as Intl does', () => {
    expect(() => zonedParts('not a date', 'UTC')).toThrow(RangeError);
  });
});
