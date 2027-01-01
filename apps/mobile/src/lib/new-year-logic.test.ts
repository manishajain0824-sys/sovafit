import { describe, expect, it } from 'vitest';
import { greetingAlreadyDone, newYearLines, newYearToShow } from './new-year-logic';

// Local-time constructor: the greeting follows the phone's own calendar.
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

describe('Happy New Year greeting: when it plays', () => {
  it('plays on 1 January by the phone clock, from the first minute to the last', () => {
    expect(newYearToShow(new Date(2027, 0, 1, 0, 0), null)).toBe(2027);
    expect(newYearToShow(new Date(2027, 0, 1, 23, 59), null)).toBe(2027);
  });

  it('plays on no other day', () => {
    expect(newYearToShow(new Date(2026, 11, 31, 23, 59), null)).toBeNull();
    expect(newYearToShow(at(2027, 1, 2, 0), null)).toBeNull();
    expect(newYearToShow(at(2027, 2, 1), null)).toBeNull();
  });

  it('plays once in a year', () => {
    expect(newYearToShow(at(2027, 1, 1), 2027)).toBeNull();
  });

  it('plays again by itself the next year and after, with that year', () => {
    expect(newYearToShow(at(2028, 1, 1), 2027)).toBe(2028);
    expect(newYearToShow(at(2031, 1, 1), 2028)).toBe(2031);
  });
});

describe('Happy New Year greeting: the words', () => {
  it('names the client when the phone knows the first name', () => {
    expect(newYearLines('Maya')).toEqual(['Happy New Year,', 'Maya']);
  });

  it('greets without a name otherwise', () => {
    expect(newYearLines(null)).toEqual(['Happy', 'New Year!']);
    expect(newYearLines('  ')).toEqual(['Happy', 'New Year!']);
  });
});

describe('greetingAlreadyDone: whoever waits for the greeting (the year recap offer) need not wait', () => {
  it('on 1 January, once it played in an earlier session', () => {
    expect(greetingAlreadyDone(at(2027, 1, 1), 2027)).toBe(true);
  });
  it('not while it is still to play', () => {
    expect(greetingAlreadyDone(at(2027, 1, 1), null)).toBe(false);
    expect(greetingAlreadyDone(at(2027, 1, 1), 2026)).toBe(false);
  });
  it('on any other day: nothing to wait for (the offer itself stays January-only)', () => {
    expect(greetingAlreadyDone(at(2027, 1, 2), null)).toBe(true);
    expect(greetingAlreadyDone(at(2027, 6, 1), 2027)).toBe(true);
  });
});
