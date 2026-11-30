import { describe, expect, it } from 'vitest';
import {
  renderSignupCodeEmail,
  renderSignupNoticeEmail,
  renderTrialEndedEmail,
  renderTrialEndingEmail,
  renderWelcomeEmail,
} from '../../src/email/billing-emails';

describe('billing emails', () => {
  it('code email carries the code in text and html', () => {
    const m = renderSignupCodeEmail({ firstName: 'Maya', code: '123456' });
    expect(m.subject).toBe('123456 is your Sovafit code');
    expect(m.text).toContain('123456');
    expect(m.html).toContain('123456');
    expect(m.text).toContain('15 minutes');
  });

  it('escapes names in html', () => {
    const m = renderSignupCodeEmail({ firstName: '<script>x</script>', code: '000111' });
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
  });

  it('notice emails say why there is no code, with the sign-in link', () => {
    const url = 'https://coach.sovafit.app/sign-in';
    const exists = renderSignupNoticeEmail({ firstName: '', reason: 'exists', signInUrl: url });
    expect(exists.subject).toBe('You already have a Sovafit account');
    expect(exists.text).toContain(url);
    expect(renderSignupNoticeEmail({ firstName: 'A', reason: 'trial_used', signInUrl: url }).text).toMatch(/already had a free trial/);
    expect(renderSignupNoticeEmail({ firstName: 'A', reason: 'business_used', signInUrl: url }).text).toMatch(/business/);
  });

  it('welcome email gives the trial end date in the coach time zone', () => {
    const m = renderWelcomeEmail({
      firstName: 'Maya',
      workspaceName: 'Maya Fit',
      trialEndsAt: '2026-12-31T20:00:00Z',
      timeZone: 'Asia/Kolkata',
      signInUrl: 'https://coach.sovafit.app/sign-in',
    });
    expect(m.subject).toBe('Welcome to Sovafit');
    expect(m.text).toContain('1 January 2027');
    expect(m.text).toContain('15 clients');
    expect(m.text).toContain('https://coach.sovafit.app/sign-in');
  });

  it('falls back to UTC for an unknown time zone', () => {
    const m = renderTrialEndingEmail({ firstName: 'Maya', trialEndsAt: '2026-12-31T20:00:00Z', timeZone: 'Mars/Base', subscriptionUrl: 'https://x/subscription' });
    expect(m.text).toContain('31 December 2026');
    expect(m.subject).toBe('Your Sovafit trial ends soon');
    expect(m.text).toContain('https://x/subscription');
  });

  it('trial ended email explains the Free plan', () => {
    const m = renderTrialEndedEmail({ firstName: 'Maya', subscriptionUrl: 'https://x/subscription' });
    expect(m.subject).toBe('Your Sovafit trial has ended');
    expect(m.text).toContain('5 clients');
    expect(m.text).toMatch(/Nothing is deleted/);
  });
});
