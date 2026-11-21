import { describe, expect, it } from 'vitest';
import { isInternalEmail, parseInternalEmails } from '../../src/analytics/internal';

describe('parseInternalEmails', () => {
  it('splits, trims and lowercases a comma-separated list, dropping junk', () => {
    expect(parseInternalEmails(' Owner@Example.com, tester@example.org ,, not-an-email ')).toEqual([
      'owner@example.com',
      'tester@example.org',
    ]);
  });
  it('is empty when unset', () => {
    expect(parseInternalEmails(undefined)).toEqual([]);
    expect(parseInternalEmails('')).toEqual([]);
  });
});

describe('isInternalEmail', () => {
  const list = parseInternalEmails('owner@example.com');
  it('matches a listed address with or without a plus tag', () => {
    expect(isInternalEmail('Owner+smoke@Example.com', list)).toBe(true);
    expect(isInternalEmail('owner@example.com', list)).toBe(true);
  });
  it('does not match other users, empty values or an empty list', () => {
    expect(isInternalEmail('coach@example.com', list)).toBe(false);
    expect(isInternalEmail(null, list)).toBe(false);
    expect(isInternalEmail(undefined, list)).toBe(false);
    expect(isInternalEmail('owner@example.com', [])).toBe(false);
  });
});
