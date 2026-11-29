import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_FROM, mailEnv, sendToSupport } from './mailer';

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
