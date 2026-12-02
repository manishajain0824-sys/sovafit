import { describe, expect, it } from 'vitest';
import { openFromCookie, viewFromCookie } from '@/components/calendar/view-cookie';
import { cookieValue } from './cookie-value';

const COACH = '3f2b8c1e-5d4a-4b6f-9e21-0a7c6d5e4f3b';

describe('cookieValue', () => {
  it('decodes what the page wrote (encodeURIComponent), so the remembered calendar view and open state read back', () => {
    // As components/calendar/stored-view.ts writes them: "<coach id>:<value>", encoded (":" becomes %3A).
    const header = `a=1; caltracker-calendar-view=${encodeURIComponent(`${COACH}:4w`)}; caltracker-calendar-open=${encodeURIComponent(`${COACH}:open`)}`;
    expect(viewFromCookie(cookieValue(header, 'caltracker-calendar-view'), COACH)).toBe('4w');
    expect(openFromCookie(cookieValue(header, 'caltracker-calendar-open'), COACH)).toBe(true);
    expect(cookieValue(`ct-tz=${encodeURIComponent('America/Los_Angeles')}`, 'ct-tz')).toBe('America/Los_Angeles');
  });
  it('keeps a value that is not encoded, or is badly encoded, as given; absent is undefined', () => {
    expect(cookieValue(`v=${COACH}:month`, 'v')).toBe(`${COACH}:month`);
    expect(cookieValue('v=%E0%A4%A', 'v')).toBe('%E0%A4%A');
    expect(cookieValue('v=1', 'w')).toBeUndefined();
    expect(cookieValue(null, 'v')).toBeUndefined();
  });
});
