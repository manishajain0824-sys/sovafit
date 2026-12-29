import { describe, expect, it } from 'vitest';
import { authUnreachable } from '../../src';

const named = (name: string, status?: number) => Object.assign(new Error('x'), { name, status });

describe('authUnreachable', () => {
  it('is true when Supabase Auth gave no answer about the session', () => {
    expect(authUnreachable(named('AuthRetryableFetchError', 0))).toBe(true);
    expect(authUnreachable(named('AuthRetryableFetchError', 503))).toBe(true);
    expect(authUnreachable(named('AuthUnknownError'))).toBe(true);
    expect(authUnreachable(named('AuthApiError', 500))).toBe(true);
    expect(authUnreachable(named('AuthApiError', 429))).toBe(true);
  });
  it('is false for no error and for a clear answer', () => {
    for (const none of [null, undefined, 'x', new Error('invalid JWT')]) expect(authUnreachable(none)).toBe(false);
    expect(authUnreachable(named('AuthSessionMissingError', 400))).toBe(false);
    expect(authUnreachable(named('AuthInvalidJwtError', 400))).toBe(false);
    expect(authUnreachable(named('AuthApiError', 400))).toBe(false);
    expect(authUnreachable(named('AuthApiError', 403))).toBe(false);
  });
});
