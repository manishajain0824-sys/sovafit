import { describe, expect, it } from 'vitest';
import { clockTime, isLargeText, timeWrapped } from './chat-format';

describe('clockTime', () => {
  it('writes 12-hour times in the given zone without relying on locale data', () => {
    expect(clockTime('2026-11-05T14:05:00.000Z', 'UTC')).toBe('2:05 pm');
    expect(clockTime('2026-11-05T00:30:00.000Z', 'UTC')).toBe('12:30 am');
    expect(clockTime('2026-11-05T12:00:00.000Z', 'UTC')).toBe('12:00 pm');
    expect(clockTime('2026-11-05T14:05:00.000Z', 'Pacific/Auckland')).toBe('3:05 am');
  });
});

// Chat polish: the time sits on the last line of the words when it fits; when the room kept for it wrapped onto a line
// of its own, the bubble gives it a short row instead.
describe('timeWrapped', () => {
  const stamp = 'Edited · 5:32 pm · Seen';
  const line = (text: string) => ({ text });
  it('false while the last line still has words', () => {
    expect(timeWrapped([line('see you\u2003Edited\u00a0·\u00a05:32\u00a0pm\u00a0·\u00a0Seen')], stamp)).toBe(false);
    expect(timeWrapped([], stamp)).toBe(false);
  });
  it('true when the last line is only the room for the time, also when it broke inside', () => {
    expect(timeWrapped([line('see you there\u2003'), line('Edited\u00a0·\u00a05:32\u00a0pm\u00a0·\u00a0Seen')], stamp)).toBe(true);
    expect(timeWrapped([line('see you'), line('\u00a0Seen')], stamp)).toBe(true);
  });
});

describe('isLargeText', () => {
  it('from twice the normal size', () => {
    expect(isLargeText(1.79)).toBe(false);
    expect(isLargeText(2.14)).toBe(true);
    expect(isLargeText(3.57)).toBe(true);
  });
});
