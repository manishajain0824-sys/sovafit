import { describe, expect, it } from 'vitest';
import { isMissingTableError } from './missing-table';

describe('isMissingTableError', () => {
  it('knows a missing table from Postgres and from PostgREST', () => {
    expect(isMissingTableError({ code: '42P01' })).toBe(true);
    expect(isMissingTableError({ code: 'PGRST205' })).toBe(true);
  });

  it('leaves every other error alone', () => {
    expect(isMissingTableError({ code: '42501' })).toBe(false);
    expect(isMissingTableError({ code: '57014' })).toBe(false);
    expect(isMissingTableError({})).toBe(false);
    expect(isMissingTableError(null)).toBe(false);
    expect(isMissingTableError(undefined)).toBe(false);
  });
});
