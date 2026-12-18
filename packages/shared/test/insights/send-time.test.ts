import { describe, expect, it } from 'vitest';
import { suggestedSendTime } from '../../src/insights/send-time';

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
    expect(suggestedSendTime('workout', ['01:00', '01:00'], noQuiet).time).toBe('23:00');
    expect(suggestedSendTime('workout', ['01:00', '01:00'], opts).time).toBe('07:00');
  });
  it('quiet hours that wrap midnight are respected', () => {
    expect(suggestedSendTime('workout', ['22:00', '22:00'], opts).time).toBe('20:00');
    expect(suggestedSendTime('workout', ['23:30', '23:30'], opts).time).toBe('07:00');
  });
});

describe('package exports', () => {
  it('exposes the P2a functions from the index', async () => {
    const m = await import('../../src/index');
    expect(typeof m.weekdayPattern).toBe('function');
    expect(typeof m.weekdayPatterns).toBe('function');
    expect(typeof m.suggestedSendTime).toBe('function');
  });
});
