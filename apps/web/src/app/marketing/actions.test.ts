import { beforeEach, describe, expect, it, vi } from 'vitest';

// The public-site form action: the order of its checks (gate → fields → Turnstile → quota → send → give back on a
// failed send), with every outside call mocked and recorded.
const calls: string[] = [];
let requestHeaders = new Headers({ host: 'sovafit.app', 'cf-connecting-ip': '203.0.113.7' });
let previewCookie: string | undefined;
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(requestHeaders),
  cookies: () => Promise.resolve({ get: () => (previewCookie ? { value: previewCookie } : undefined) }),
}));

const human = vi.fn<(...a: unknown[]) => Promise<boolean>>(() => Promise.resolve(true));
vi.mock('@/lib/coach-security/turnstile', () => ({
  TURNSTILE_FIELD: 'cf-turnstile-response',
  hostnameOf: (h: string | null) => h?.replace(/:\d+$/, '') ?? null,
  verifyTurnstile: (...a: unknown[]) => {
    calls.push('turnstile');
    return human(...a);
  },
}));

type Quota = { result: 'ok' | 'limited' | 'busy' | 'unavailable'; ticket: { form: string; visitor: string | null; email: string } | null };
const quota = vi.fn<(...a: unknown[]) => Promise<Quota>>();
const giveBack = vi.fn<(...a: unknown[]) => Promise<void>>(() => Promise.resolve());
vi.mock('@/lib/marketing/quota', () => ({
  takeSiteFormQuota: (...a: unknown[]) => {
    calls.push('quota');
    return quota(...a);
  },
  giveBackSiteFormQuota: (...a: unknown[]) => {
    calls.push('give-back');
    return giveBack(...a);
  },
}));

const send = vi.fn<(...a: unknown[]) => Promise<boolean>>(() => Promise.resolve(true));
vi.mock('@/lib/marketing/mailer', () => ({
  sendToSupport: (...a: unknown[]) => {
    calls.push('send');
    return send(...a);
  },
}));

const reported = vi.fn();
vi.mock('@/lib/analytics/server', () => ({ reportServerError: (e: unknown) => { reported(e); } }));

import { submitSiteForm, type SiteFormState } from './actions';

const TOKEN = 'preview-token-0123456789abcdef';
const START: SiteFormState = { status: 'idle', message: '', field: null, attempt: 0 };
const contact = (extra: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ kind: 'contact', name: 'Dana K.', email: 'dana@example.com', message: 'Hi', 'cf-turnstile-response': 't', ...extra })) f.set(k, v);
  return f;
};

beforeEach(() => {
  calls.length = 0;
  vi.unstubAllEnvs();
  vi.stubEnv('MARKETING_PREVIEW_TOKEN', TOKEN);
  previewCookie = TOKEN;
  requestHeaders = new Headers({ host: 'sovafit.app', 'cf-connecting-ip': '203.0.113.7' });
  human.mockResolvedValue(true);
  quota.mockResolvedValue({ result: 'ok', ticket: { form: 'contact', visitor: 'h', email: 'dana@example.com' } });
  send.mockResolvedValue(true);
  giveBack.mockClear();
  reported.mockClear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('submitSiteForm', () => {
  it('runs gate, fields, Turnstile, quota, then sends once with the visitor as Reply-To', async () => {
    const r = await submitSiteForm(START, contact());
    expect(r).toMatchObject({ status: 'sent', attempt: 1 });
    expect(calls).toEqual(['turnstile', 'quota', 'send']);
    expect(quota).toHaveBeenCalledWith('contact', '203.0.113.7', 'dana@example.com');
    expect(send.mock.calls[0]![0]).toMatchObject({ replyTo: 'dana@example.com', subject: '[Website] Website message: Dana K.' });
  });

  it('a hidden site (no preview cookie, not public) takes no posts and calls nothing', async () => {
    previewCookie = undefined;
    expect(await submitSiteForm(START, contact())).toMatchObject({ status: 'error' });
    requestHeaders = new Headers({ host: 'coach.sovafit.app' });
    previewCookie = TOKEN;
    expect(await submitSiteForm(START, contact())).toMatchObject({ status: 'error' });
    expect(calls).toEqual([]);
  });

  it('invalid fields stop before Turnstile; a filled honeypot looks sent but sends nothing', async () => {
    expect(await submitSiteForm(START, contact({ email: 'nope' }))).toMatchObject({ status: 'error', field: 'email' });
    expect(await submitSiteForm(START, contact({ website: 'spam' }))).toMatchObject({ status: 'sent' });
    expect(calls).toEqual([]);
  });

  it('a failed Turnstile stops before the quota', async () => {
    human.mockResolvedValue(false);
    expect(await submitSiteForm(START, contact())).toMatchObject({ status: 'error' });
    expect(calls).toEqual(['turnstile']);
  });

  it('over the visitor limit: refused, nothing sent, nothing reported', async () => {
    quota.mockResolvedValue({ result: 'limited', ticket: null });
    expect((await submitSiteForm(START, contact())).message).toContain('Too many messages from here');
    expect(calls).toEqual(['turnstile', 'quota']);
    expect(reported).not.toHaveBeenCalled();
  });

  it('a site-wide total used up: a neutral message, and it is reported', async () => {
    quota.mockResolvedValue({ result: 'busy', ticket: null });
    const r = await submitSiteForm(START, contact());
    expect(r.message).toBe('We’re getting a lot of messages right now. Please email support@sovafit.app.');
    expect(calls).toEqual(['turnstile', 'quota']);
    expect(reported).toHaveBeenCalledWith({ code: 'site_form_busy', where: 'action:marketing/site-form' });
  });

  it('a failed send gives the quota back and is reported', async () => {
    send.mockResolvedValue(false);
    expect(await submitSiteForm(START, contact())).toMatchObject({ status: 'error' });
    expect(calls).toEqual(['turnstile', 'quota', 'send', 'give-back']);
    expect(giveBack).toHaveBeenCalledWith({ form: 'contact', visitor: 'h', email: 'dana@example.com' });
    expect(reported).toHaveBeenCalledWith({ code: 'site_mail_failed', where: 'action:marketing/site-form' });
  });

  it('quota unavailable: refused in production (fails closed), reported', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    quota.mockResolvedValue({ result: 'unavailable', ticket: null });
    expect(await submitSiteForm(START, contact())).toMatchObject({ status: 'error' });
    expect(calls).toEqual(['turnstile', 'quota']);
    expect(reported).toHaveBeenCalledWith({ code: 'site_quota_failed', where: 'action:marketing/site-form' });
  });
});
