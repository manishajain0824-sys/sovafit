import { describe, expect, it } from 'vitest';
import { LOW_AT, limitLine, limitStop, readQuota, type SovaQuota } from './limits';

const RESET = '2027-01-06T00:00:00+00:00';
const NOW = Date.parse('2027-01-05T19:00:00Z');
const quota = (over: Partial<SovaQuota> = {}): SovaQuota => ({ limit: 120, left: 84, reached: null, resetsAt: RESET, ...over });

describe('Sova uses left', () => {
  it('reads the proxy’s count, and shows nothing for anything else', () => {
    expect(readQuota(quota())).toEqual(quota());
    expect(readQuota({ ...quota(), reached: 'coach_day', left: 0 })?.reached).toBe('coach_day');
    for (const bad of [undefined, null, 'x', {}, { ...quota(), left: '3' }, { ...quota(), resetsAt: 'soon' }, { ...quota(), reached: 'someone' }]) expect(readQuota(bad)).toBeNull();
  });

  it('a quiet line, stronger at 10 or fewer', () => {
    expect(limitLine(quota(), NOW)).toEqual({ text: '84 of 120 uses left today', strong: false });
    expect(limitLine(quota({ left: LOW_AT + 1 }), NOW)).toEqual({ text: '11 of 120 uses left today', strong: false });
    expect(limitLine(quota({ left: 10 }), NOW)).toEqual({ text: '10 uses left today', strong: true });
    expect(limitLine(quota({ left: 1 }), NOW)).toEqual({ text: '1 use left today', strong: true });
    expect(limitLine(null, NOW)).toBeNull();
  });

  it('each limit in its own words, with the reset in the coach’s time zone and how long that is', () => {
    const chicago = 'America/Chicago'; // 00:00 UTC is 6:00 pm there
    expect(limitStop(quota({ left: 0, reached: 'coach_day' }), NOW, chicago)).toEqual({
      line: 'No uses left. More at 6:00 pm, in 5 h.',
      placeholder: 'More uses at 6:00 pm',
      chips: 'These are off until 6:00 pm: no uses left.',
      lead: 'That’s all 120 uses for today.',
      rest: 'You get 120 more at 6:00 pm.',
      more: 'Your chats are still here, and any card waiting for Confirm still works.',
    });
    const team = limitStop(quota({ reached: 'workspace_day' }), NOW, 'Asia/Kolkata')!;
    expect([team.line, team.placeholder, team.lead, team.rest]).toEqual([
      'Team limit reached. Back at 5:30 am, in 5 h.',
      'More uses at 5:30 am',
      'Your team has no uses left today.',
      'This isn’t only your own count. Sova is back at 5:30 am.',
    ]);
    const all = limitStop(quota({ reached: 'global_day' }), NOW, 'UTC')!;
    expect([all.line, all.placeholder, all.lead, all.rest]).toEqual([
      'Sova’s daily limit reached. Back at 12:00 am, in 5 h.',
      'Try again at 12:00 am',
      'Sova has reached today’s limit for all coaches.',
      'You did nothing wrong, and it’s back at 12:00 am. Everything else in Sovafit works as normal.',
    ]);
  });

  it('the monthly limit: the everyone words, with the day it is back in the coach’s time zone', () => {
    const month = quota({ reached: 'global_month', resetsAt: '2027-02-01T00:00:00+00:00' });
    expect(readQuota(month)).toEqual(month);
    expect(limitLine(month, NOW)).toBeNull();
    expect(limitStop(month, NOW, 'UTC')).toEqual({
      line: 'Sova’s monthly limit reached. Back 1 Feb, 12:00 am.',
      placeholder: 'Try again 1 Feb, 12:00 am',
      chips: 'These are off until 1 Feb, 12:00 am: no uses left.',
      lead: 'Sova has reached this month’s limit for all coaches.',
      rest: 'You did nothing wrong, and it’s back 1 Feb, 12:00 am. Everything else in Sovafit works as normal.',
    });
    expect(limitStop(month, NOW, 'America/Chicago')?.line).toBe('Sova’s monthly limit reached. Back 31 Jan, 6:00 pm.');
    expect(limitStop(month, Date.parse(month.resetsAt), 'UTC')).toBeNull();
  });

  it('minutes in the last hour; open again once the reset has passed', () => {
    const q = quota({ left: 0, reached: 'coach_day' });
    const at = (iso: string) => limitStop(q, Date.parse(iso), 'UTC')?.line;
    expect(at('2027-01-05T22:20:00Z')).toBe('No uses left. More at 12:00 am, in 2 h.');
    expect(at('2027-01-05T23:15:00Z')).toBe('No uses left. More at 12:00 am, in 45 min.');
    expect(at('2027-01-05T23:59:50Z')).toBe('No uses left. More at 12:00 am, in 1 min.');
    expect(at('2027-01-06T00:00:00Z')).toBeUndefined();
    expect(limitLine(q, Date.parse(RESET))).toBeNull();
    expect(limitStop(quota(), NOW, 'UTC')).toBeNull();
  });
});
