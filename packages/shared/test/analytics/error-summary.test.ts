import { describe, expect, it } from 'vitest';
import { errorSummary } from '../../src/analytics/error-summary';

describe('errorSummary', () => {
  it('keeps the class, code and status, never the message', () => {
    const db = { name: 'PostgrestError', code: '23505', message: 'Key (email)=(luca@example.com) already exists', details: 'Luca' };
    expect(errorSummary(db)).toBe('PostgrestError 23505');
    expect(errorSummary(Object.assign(new TypeError('Luca Patel'), { status: 500 }))).toBe('TypeError 500');
    expect(errorSummary(new Error('luca@example.com'))).toBe('Error');
  });

  it('rejects codes and names that could carry text', () => {
    expect(errorSummary({ name: 'Luca Patel', code: 'luca@example.com' })).toBe('Object');
    expect(errorSummary('Luca Patel')).toBe('string');
    expect(errorSummary(null)).toBe('no error');
  });
});
