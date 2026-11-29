import { describe, expect, it } from 'vitest';
import { normaliseCode } from './fresh';

describe('normaliseCode', () => {
  it('six digits only', () => {
    expect(normaliseCode(' 123 456 ')).toBe('123456');
    expect(normaliseCode('12345')).toBeNull();
    expect(normaliseCode('12345a')).toBeNull();
    expect(normaliseCode(123456)).toBeNull();
  });
});
