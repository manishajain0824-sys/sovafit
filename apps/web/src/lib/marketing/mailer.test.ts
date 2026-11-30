import { afterEach, describe, expect, it, vi } from 'vitest';

import { COACH_FROM, DEFAULT_FROM, coachMailEnv, mailEnv, sendCoachEmail, sendToSupport } from './mailer';

const mail = { subject: '[Website] Website message: Dana', text: 'Hello', replyTo: 'dana@example.com' };

afterEach(() => vi.restoreAllMocks());

describe('mailEnv', () => {
  it('reads the key and sender, with the verified default sender', () => {
    expect(mailEnv({ RESEND_API_KEY: 'k', NODE_ENV: 'production' })).toEqual({ apiKey: 'k', from: DEFAULT_FROM, production: true });
    expect(mailEnv({ SITE_FORM_FROM_EMAIL: 'X <x@sovafit.app>' }).from).toBe('X <x@sovafit.app>');
    expect(mailEnv({ RESEND_API_KEY: '' }).apiKey).toBeUndefined();
  });
});

describe('sendToSupport', () => {
  it('posts one email to support with the visitor as Reply-To', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(new Response('{}', { status: 200 })));
    expect(await sendToSupport(mail, { apiKey: 'key', from: DEFAULT_FROM, production: true }, fetchImpl)).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer key');
    expect(JSON.parse(init.body as string)).toEqual({ from: DEFAULT_FROM, to: ['support@sovafit.app'], reply_to: 'dana@example.com', subject: mail.subject, text: 'Hello' });
  });

  it('a refusal or network error is false and logged without the email or its content', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await sendToSupport(mail, { apiKey: 'key', from: DEFAULT_FROM, production: true }, () => Promise.resolve(new Response('no', { status: 422 })))).toBe(false);
    expect(await sendToSupport(mail, { apiKey: 'key', from: DEFAULT_FROM, production: true }, () => Promise.reject(new TypeError('boom dana@example.com')))).toBe(false);
    const logged = log.mock.calls.flat().join(' ');
    expect(logged).toContain('HTTP 422');
    expect(logged).toContain('TypeError');
    expect(logged).not.toContain('dana@example.com');
    expect(logged).not.toContain('Hello');
  });

  it('without a key: refuses in production, only logs in development', async () => {
    const fetchImpl = vi.fn();
    vi.spyOn(console, 'info').mockImplementation(() => {});
    expect(await sendToSupport(mail, { apiKey: undefined, from: DEFAULT_FROM, production: true }, fetchImpl)).toBe(false);
    expect(await sendToSupport(mail, { apiKey: undefined, from: DEFAULT_FROM, production: false }, fetchImpl)).toBe(true);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('sendCoachEmail', () => {
  const coachMail = { to: 'maya@example.com', subject: '123456 is your Sovafit code', html: '<p>123456</p>', text: '123456' };

  it('posts html and text to the coach from the hello@ sender', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(new Response('{}', { status: 200 })));
    expect(await sendCoachEmail(coachMail, coachMailEnv({ RESEND_API_KEY: 'key', NODE_ENV: 'production' }), fetchImpl)).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(JSON.parse(init.body as string)).toEqual({ from: COACH_FROM, to: ['maya@example.com'], subject: coachMail.subject, html: coachMail.html, text: '123456' });
  });

  it('without a key: Mailpit in development, refused in production', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(new Response('{"ID":"x"}', { status: 200 })));
    expect(await sendCoachEmail(coachMail, coachMailEnv({ MAIL_CATCHER_URL: 'http://127.0.0.1:54324' }), fetchImpl)).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:54324/api/v1/send');
    expect(JSON.parse(init.body as string)).toMatchObject({ To: [{ Email: 'maya@example.com' }], Subject: coachMail.subject, Text: '123456', HTML: coachMail.html });
    expect(await sendCoachEmail(coachMail, coachMailEnv({ NODE_ENV: 'production', MAIL_CATCHER_URL: 'http://x' }), fetchImpl)).toBe(false);
    expect(await sendCoachEmail(coachMail, coachMailEnv({ NODE_ENV: 'production', MAIL_CATCHER_URL: 'http://mail.example.com:54324' }), fetchImpl)).toBe(false);
    expect(await sendCoachEmail(coachMail, coachMailEnv({ NODE_ENV: 'production' }), fetchImpl)).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('a production build (the CI e2e run) may use a catcher on this machine only (loopback)', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(new Response('{"ID":"x"}', { status: 200 })));
    expect(await sendCoachEmail(coachMail, coachMailEnv({ NODE_ENV: 'production', MAIL_CATCHER_URL: 'http://127.0.0.1:54324' }), fetchImpl)).toBe(true);
    expect(await sendCoachEmail(coachMail, coachMailEnv({ NODE_ENV: 'production', MAIL_CATCHER_URL: 'http://localhost:54324/' }), fetchImpl)).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
