import { describe, expect, it } from 'vitest';
import { bare, redact } from './log-redact';

describe('redact', () => {
  it('strips query strings and fragments inside the text', () => {
    expect(redact('GET https://coach.sovafit.app/security/verify?code=557059&next=%2Fhome failed')).toBe(
      'GET https://coach.sovafit.app/security/verify?<query> failed',
    );
    expect(redact('fetch /auth/v1/token?grant_type=refresh_token#x 400')).toBe('fetch /auth/v1/token?<query> 400');
  });

  it('hides JWTs, sb_ keys and 6-digit codes', () => {
    expect(redact('Bearer eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl')).toBe('Bearer <jwt>');
    expect(redact('key sb_publishable_AbC123xyz')).toBe('key sb_publishable_<key>');
    expect(redact('code 557059 wrong')).toBe('code <digits> wrong');
  });

  it('hides opaque Supabase refresh tokens, named or not', () => {
    expect(redact('{"refresh_token":"v7lmj4u3qk2p"}')).toBe('{"refresh_token":"<token>"}');
    expect(redact('refresh_token=abc')).toBe('refresh_token=<token>');
    expect(redact('Invalid Refresh Token: Already Used (k3j9x2m1p0qz7w8e)')).toBe('Invalid Refresh Token: Already Used (<token>)');
  });

  it('keeps ordinary words and is capped', () => {
    expect(redact('TypeError: Cannot read properties of undefined')).toBe('TypeError: Cannot read properties of undefined');
    expect(redact('x'.repeat(500))).toHaveLength(300);
  });
});

describe('bare', () => {
  it('keeps origin and path only', () => {
    expect(bare('https://abc.supabase.co/auth/v1/token?grant_type=refresh_token#f')).toBe('https://abc.supabase.co/auth/v1/token');
    expect(bare('not a url')).toBe('<bad url>');
  });
});
