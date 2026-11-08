import { describe, expect, it } from 'vitest';
import { isInternalEmail } from '../../src/analytics/internal';

describe('isInternalEmail', () => {
  it('matches the PO addresses with or without a plus tag', () => {
    expect(isInternalEmail('owner+smoke@example.com')).toBe(true);
    expect(isInternalEmail('owner@example.com')).toBe(true);
  });
  it('does not match real users or empty values', () => {
    expect(isInternalEmail('coach-luca@example.com')).toBe(false);
    expect(isInternalEmail(null)).toBe(false);
    expect(isInternalEmail(undefined)).toBe(false);
  });
});
