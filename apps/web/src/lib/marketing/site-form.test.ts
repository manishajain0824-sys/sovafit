import { describe, expect, it } from 'vitest';
import { HONEYPOT_FIELD, LIMITS, isEmail, parseSiteForm, siteFormEmail } from './site-form';

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const access = { name: 'Maya T.', email: 'Maya@Example.com', business: 'Maya Strength', country: 'India', message: 'About 20 clients' };

describe('parseSiteForm: request access', () => {
  it('accepts a full request, tidies spaces and lower-cases the email', () => {
    const r = parseSiteForm('access', form({ ...access, name: '  Maya   T. ' }));
    expect(r).toEqual({ ok: true, data: { kind: 'access', name: 'Maya T.', email: 'maya@example.com', business: 'Maya Strength', country: 'India', message: 'About 20 clients' } });
  });
  it('the message is optional', () => {
    expect(parseSiteForm('access', form({ ...access, message: '' })).ok).toBe(true);
  });
  it('needs a name, a real email and the business name', () => {
    expect(parseSiteForm('access', form({ ...access, name: ' ' }))).toMatchObject({ ok: false, field: 'name' });
    expect(parseSiteForm('access', form({ ...access, email: 'maya' }))).toMatchObject({ ok: false, field: 'email' });
    expect(parseSiteForm('access', form({ ...access, email: 'maya@example' }))).toMatchObject({ ok: false, field: 'email' });
    expect(parseSiteForm('access', form({ ...access, business: '' }))).toMatchObject({ ok: false, field: 'business' });
  });
  it('refuses over-long fields', () => {
    expect(parseSiteForm('access', form({ ...access, name: 'x'.repeat(LIMITS.name + 1) }))).toMatchObject({ ok: false, field: 'name' });
    expect(parseSiteForm('access', form({ ...access, business: 'x'.repeat(LIMITS.business + 1) }))).toMatchObject({ ok: false, field: 'business' });
    expect(parseSiteForm('access', form({ ...access, message: 'x'.repeat(LIMITS.message + 1) }))).toMatchObject({ ok: false, field: 'message' });
  });
  it('strips control characters, so nobody can add email headers or hide text', () => {
    const r = parseSiteForm('access', form({ ...access, name: 'Maya\r\nBcc: x@y.com', message: 'a\u0000b\r\n\r\n\r\n\r\nc' }));
    expect(r.ok && r.data.name).toBe('Maya Bcc: x@y.com');
    expect(r.ok && r.data.message).toBe('a b\n\nc');
  });
  it('a filled honeypot is a bot', () => {
    expect(parseSiteForm('access', form({ ...access, [HONEYPOT_FIELD]: 'https://spam' }))).toMatchObject({ ok: false, message: 'honeypot' });
  });
});

describe('parseSiteForm: contact and gym plans', () => {
  it('contact needs a message and drops the business', () => {
    expect(parseSiteForm('contact', form({ name: 'Dana', email: 'dana@x.com', message: '' }))).toMatchObject({ ok: false, field: 'message' });
    const r = parseSiteForm('contact', form({ name: 'Dana', email: 'dana@x.com', message: 'Hi', business: 'ignored' }));
    expect(r.ok && r.data.business).toBe('');
  });
  it('gym plans need only an email; anything else is dropped', () => {
    const r = parseSiteForm('gym', form({ email: 'owner@gym.com', name: 'x', message: 'y' }));
    expect(r).toEqual({ ok: true, data: { kind: 'gym', name: '', email: 'owner@gym.com', business: '', country: '', message: '' } });
    expect(parseSiteForm('gym', form({ email: '' }))).toMatchObject({ ok: false, field: 'email' });
  });
});

describe('isEmail', () => {
  it('simple shape, no spaces or angle brackets', () => {
    expect(isEmail('a@b.co')).toBe(true);
    expect(isEmail('a b@c.com')).toBe(false);
    expect(isEmail('<a@b.com>')).toBe(false);
    expect(isEmail(`${'a'.repeat(250)}@b.com`)).toBe(false);
  });
});

describe('siteFormEmail', () => {
  it('says what it is and who in the subject, and lists only filled fields', () => {
    const r = parseSiteForm('access', form(access));
    if (!r.ok) throw new Error('expected ok');
    const mail = siteFormEmail(r.data, { region: 'in', when: new Date('2026-11-30T10:00:00Z') });
    expect(mail.subject).toBe('[Website] Trial request: Maya T. (Maya Strength)');
    expect(mail.text).toContain('Email (typed by the visitor, not verified): maya@example.com');
    expect(mail.text).toContain('Replying goes to maya@example.com');
    expect(mail.text).toContain('Prices shown: India (INR)');
    expect(mail.text).toContain('\n\nAbout 20 clients\n');
    const gym = parseSiteForm('gym', form({ email: 'o@g.com' }));
    if (!gym.ok) throw new Error('expected ok');
    const g = siteFormEmail(gym.data, { region: 'us', when: new Date() });
    expect(g.subject).toBe('[Website] Gym plans: notify me: o@g.com');
    expect(g.text).not.toContain('Name:');
  });
});
