import { describe, expect, it } from 'vitest';
import { coachOrigin, newSignupCode, parseCoachBirthDate, parseSignup, parseSignupCode, signupCodeHash, signupPepper, utcTomorrow } from './signup';

// Typed asymmetric matchers (expect.string* return any).
const has = (re: RegExp): string => expect.stringMatching(re) as string;
const hasText = (s: string): string => expect.stringContaining(s) as string;

const form = (over: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ name: 'Maya  Torres Lee', business: 'Maya Fit', email: ' Maya@Example.com ', password: 'correct horse', timezone: 'Asia/Kolkata', adult: 'on', ...over })) f.set(k, v);
  return f;
};

describe('parseSignup', () => {
  it('splits the name, lower-cases the email and keeps the password as typed', () => {
    expect(parseSignup(form())).toEqual({
      ok: true,
      data: { firstName: 'Maya', lastName: 'Torres Lee', business: 'Maya Fit', email: 'maya@example.com', password: 'correct horse', timezone: 'Asia/Kolkata', dateOfBirth: null },
    });
  });
  it('asks for each missing field', () => {
    expect(parseSignup(form({ name: ' ' }))).toMatchObject({ ok: false, field: 'name' });
    expect(parseSignup(form({ business: '' }))).toMatchObject({ ok: false, field: 'business' });
    expect(parseSignup(form({ business: 'x'.repeat(81) }))).toMatchObject({ ok: false, field: 'business' });
    expect(parseSignup(form({ business: '!!!' }))).toMatchObject({ ok: false, field: 'business' });
    expect(parseSignup(form({ email: 'nope' }))).toMatchObject({ ok: false, field: 'email' });
  });
  it('needs a password of 10 to 72 characters', () => {
    expect(parseSignup(form({ password: 'short' }))).toMatchObject({ ok: false, field: 'password', message: hasText('10') });
    expect(parseSignup(form({ password: 'x'.repeat(73) }))).toMatchObject({ ok: false, field: 'password' });
  });
  it('refuses throwaway email services', () => {
    expect(parseSignup(form({ email: 'a@mailinator.com' }))).toMatchObject({ ok: false, field: 'email', message: has(/temporary/i) });
  });
  it('drops an unknown time zone', () => {
    expect(parseSignup(form({ timezone: 'Mars/Base' }))).toMatchObject({ ok: true, data: { timezone: null } });
  });
  it('needs the "18 or older" box, and refuses an under-18 date of birth even when ticked', () => {
    expect(parseSignup(form({ adult: '' }))).toMatchObject({ ok: false, field: 'adult' });
    expect(parseSignup(form({ dob: '1988-06-01' }))).toMatchObject({ ok: true, data: { dateOfBirth: '1988-06-01' } });
    expect(parseSignup(form({ dob: `${new Date().getUTCFullYear() - 10}-01-01` }))).toEqual({
      ok: false,
      field: 'dob',
      message: 'Sovafit is for adults 18 and over.',
    });
    expect(parseSignup(form({ dob: '1988-02-31' }))).toMatchObject({ ok: false, field: 'dob' });
  });
  it('flags the honeypot', () => {
    expect(parseSignup(form({ website: 'http://spam' }))).toEqual({ ok: false, field: null, message: 'honeypot' });
  });
});

describe('codes', () => {
  it('makes 6-digit codes', () => {
    for (let i = 0; i < 50; i++) expect(newSignupCode()).toMatch(/^\d{6}$/);
  });
  it('accepts a typed code with spaces, refuses anything else', () => {
    expect(parseSignupCode(' 123 456 ')).toBe('123456');
    expect(parseSignupCode('12345')).toBeNull();
    expect(parseSignupCode('abcdef')).toBeNull();
    expect(parseSignupCode(null)).toBeNull();
  });
  it('hashes the code with a server secret, bound to the sign-up id', async () => {
    const pepper = 'pepper-0123456789abcdef';
    const a = await signupCodeHash('id-1', '123456', pepper);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).toBe(await signupCodeHash('id-1', '123456', pepper));
    expect(a).not.toBe(await signupCodeHash('id-2', '123456', pepper));
    expect(a).not.toBe(await signupCodeHash('id-1', '123456', 'another-pepper-0123456789'));
  });
  it('production: only SIGNUP_CODE_PEPPER, 32+ characters', () => {
    const long = 'signup-pepper-0123456789abcdef-0123';
    expect(signupPepper({ NODE_ENV: 'production', SIGNUP_CODE_PEPPER: long })).toBe(long);
    expect(signupPepper({ NODE_ENV: 'production', SIGNUP_CODE_PEPPER: 'signup-pepper-0123456789' })).toBeNull();
    expect(signupPepper({ NODE_ENV: 'production', RECOVERY_CODE_PEPPER: long })).toBeNull();
  });
  it('development: SIGNUP_CODE_PEPPER, else RECOVERY_CODE_PEPPER (16+ characters)', () => {
    expect(signupPepper({ SIGNUP_CODE_PEPPER: 'signup-pepper-0123456789', RECOVERY_CODE_PEPPER: 'recovery-pepper-0123456789' })).toBe('signup-pepper-0123456789');
    expect(signupPepper({ RECOVERY_CODE_PEPPER: 'recovery-pepper-0123456789' })).toBe('recovery-pepper-0123456789');
    expect(signupPepper({ SIGNUP_CODE_PEPPER: 'short' })).toBeNull();
    expect(signupPepper({})).toBeNull();
  });
});

describe('coachOrigin', () => {
  it('sends the root domain to the coach site, and local hosts to localhost', () => {
    expect(coachOrigin('sovafit.app')).toBe('https://coach.sovafit.app');
    expect(coachOrigin('127.0.0.1:3000')).toBe('http://localhost:3000');
    expect(coachOrigin('localhost:3100')).toBe('http://localhost:3100');
    expect(coachOrigin(null)).toBe('https://coach.sovafit.app');
    expect(coachOrigin('evil.example')).toBe('https://coach.sovafit.app');
  });
});

describe('parseCoachBirthDate', () => {
  it('is optional, and counts an 18th birthday from tomorrow in UTC', () => {
    expect(parseCoachBirthDate('', '2026-12-09')).toEqual({ ok: true, date: null });
    expect(parseCoachBirthDate(null, '2026-12-09')).toEqual({ ok: true, date: null });
    expect(parseCoachBirthDate('2008-12-09', '2026-12-09')).toEqual({ ok: true, date: '2008-12-09' });
    expect(parseCoachBirthDate('2008-12-10', '2026-12-09')).toMatchObject({ ok: false, field: 'dob' });
    expect(utcTomorrow(Date.UTC(2026, 11, 8, 23, 0))).toBe('2026-12-09');
  });
});
