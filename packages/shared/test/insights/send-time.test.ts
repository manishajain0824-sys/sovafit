import { describe, expect, it } from 'vitest';
// Loaded here, not inside the test: the index pulls in ~300 files, which on a busy CI runner passed the test's 5 s limit.
import * as shared from '../../src/index';
import { SEND_MINUTE_MAX, SEND_MINUTE_MIN, suggestedSendTime } from '../../src/insights/send-time';

const opts = { quietStart: '21:00', quietEnd: '07:00', fallback: '08:30' };

describe('suggestedSendTime', () => {
  it('meal: median first meal minus 30 minutes', () => {
    const r = suggestedSendTime('meal', ['08:00', '08:30', '09:00', '10:00'], opts);
    expect(r).toMatchObject({ time: '08:15', source: 'first_meal' });
    expect(r.basis).toMatchObject({ days: 4 });
  });
  it('meal: clamps to 07:00 to 11:00', () => {
    expect(suggestedSendTime('meal', ['05:00', '05:10', '05:20'], { ...opts, quietEnd: '06:00' }).time).toBe('07:00');
    expect(suggestedSendTime('meal', ['13:00', '14:00', '15:00'], opts).time).toBe('11:00');
  });
  it('meal: moves to the end of quiet hours when inside them', () => {
    expect(suggestedSendTime('meal', ['08:00', '08:00', '08:00'], { ...opts, quietEnd: '08:00' }).time).toBe('08:00');
    expect(suggestedSendTime('meal', ['08:00', '08:00', '08:00'], { quietStart: '07:00', quietEnd: '09:30', fallback: '08:30' }).time).toBe('09:30');
  });
  it('meal: fewer than 3 days gives the default', () => {
    expect(suggestedSendTime('meal', ['08:00', '09:00'], opts)).toMatchObject({ time: '08:30', source: 'default' });
    expect(suggestedSendTime('meal', [], opts).source).toBe('default');
  });
  it('workout: median completion minus 2 hours', () => {
    expect(suggestedSendTime('workout', ['18:00', '18:30', '19:00'], opts)).toMatchObject({ time: '16:30', source: 'workout_completion' });
  });
  it('workout: no data gives 09:00', () => {
    expect(suggestedSendTime('workout', [], opts)).toMatchObject({ time: '09:00', source: 'default' });
  });
  it('workout: midnight wrap goes to the previous evening, then quiet hours apply', () => {
    const noQuiet = { quietStart: '03:00', quietEnd: '04:00', fallback: '09:00' };
    expect(suggestedSendTime('workout', ['01:00', '01:00'], noQuiet).time).toBe('21:00'); // 23:00 capped at 21:00
    expect(suggestedSendTime('workout', ['01:00', '01:00'], opts).time).toBe('07:00');
  });
  it('quiet hours that wrap midnight are respected', () => {
    expect(suggestedSendTime('workout', ['22:00', '22:00'], opts).time).toBe('20:00');
    expect(suggestedSendTime('workout', ['23:30', '23:30'], opts).time).toBe('07:00');
  });
});

describe('send time stays within the allowed send_minute range', () => {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const inRange = (t: string) => mins(t) >= SEND_MINUTE_MIN && mins(t) <= SEND_MINUTE_MAX;
  it('bounds are 06:00 and 21:00', () => {
    expect([SEND_MINUTE_MIN, SEND_MINUTE_MAX]).toEqual([360, 1260]);
  });
  it('workout median 06:00 gives 06:00, not 04:00 (clamped up)', () => {
    expect(suggestedSendTime('workout', ['06:00', '06:00'], { quietStart: '22:00', quietEnd: '05:00', fallback: '09:00' }).time).toBe('06:00');
  });
  it('late workout median is capped at 21:00', () => {
    expect(suggestedSendTime('workout', ['23:30', '23:30'], { quietStart: '03:00', quietEnd: '04:00', fallback: '09:00' }).time).toBe('21:00');
  });
  it('default fallback and quiet-hours move stay in range', () => {
    const wide = { quietStart: '21:00', quietEnd: '05:00', fallback: '05:00' };
    expect(inRange(suggestedSendTime('meal', [], wide).time)).toBe(true);
    expect(inRange(suggestedSendTime('meal', ['08:00', '08:00', '08:00'], { quietStart: '06:00', quietEnd: '23:00', fallback: '08:30' }).time)).toBe(true);
    expect(inRange(suggestedSendTime('workout', [], { quietStart: '08:00', quietEnd: '23:30', fallback: '09:00' }).time)).toBe(true);
  });
});

describe('package exports', () => {
  it('exposes the P2a functions from the index', () => {
    expect(typeof shared.weekdayPattern).toBe('function');
    expect(typeof shared.weekdayPatterns).toBe('function');
    expect(typeof shared.suggestedSendTime).toBe('function');
  });
});
