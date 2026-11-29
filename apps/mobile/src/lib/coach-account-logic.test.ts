import { describe, expect, it } from 'vitest';
import { COACH_SITE_DEFAULT, coachSiteUrl, noCoachScreen, signedInAs, siteHost } from './coach-account-logic';

describe('noCoachScreen', () => {
  it('shows the coach account screen to an owner or staff with no client role', () => {
    expect(noCoachScreen(['owner'])).toBe('coach-account');
    expect(noCoachScreen(['staff'])).toBe('coach-account');
    expect(noCoachScreen(['owner', 'staff'])).toBe('coach-account');
  });
  it('keeps the invite screen for clients and people with no membership', () => {
    expect(noCoachScreen([])).toBe('invite');
    expect(noCoachScreen(['client'])).toBe('invite');
    // A coach who is also someone's client is a client in this app.
    expect(noCoachScreen(['owner', 'client'])).toBe('invite');
  });
});

describe('coachSiteUrl', () => {
  it('defaults to the coach site on the root domain', () => {
    expect(COACH_SITE_DEFAULT).toBe('https://sovafit.app');
    expect(coachSiteUrl(undefined)).toBe(COACH_SITE_DEFAULT);
    expect(coachSiteUrl('')).toBe(COACH_SITE_DEFAULT);
    expect(coachSiteUrl('  ')).toBe(COACH_SITE_DEFAULT);
  });
  it('uses a configured web address', () => {
    expect(coachSiteUrl('https://coach.example.test')).toBe('https://coach.example.test');
    expect(coachSiteUrl(' http://127.0.0.1:3000/ ')).toBe('http://127.0.0.1:3000/');
  });
  it('ignores anything that is not a web address', () => {
    expect(coachSiteUrl('javascript:alert(1)')).toBe(COACH_SITE_DEFAULT);
    expect(coachSiteUrl('sovafit.app')).toBe(COACH_SITE_DEFAULT);
  });
});

describe('siteHost', () => {
  it('shows the address without the scheme or a trailing slash', () => {
    expect(siteHost('https://sovafit.app')).toBe('sovafit.app');
    expect(siteHost('https://sovafit.app/')).toBe('sovafit.app');
    expect(siteHost('https://staging.sovafit.app/')).toBe('staging.sovafit.app');
    expect(siteHost('http://127.0.0.1:3000/coach')).toBe('127.0.0.1:3000');
    expect(siteHost('https://www.sovafit.app?x=1')).toBe('www.sovafit.app');
  });
});

describe('signedInAs', () => {
  it('uses the name, or the email when there is no name', () => {
    expect(signedInAs(' Marco Bellini ', 'marco@example.test')).toBe('Marco Bellini');
    expect(signedInAs('', 'marco@example.test')).toBe('marco@example.test');
    expect(signedInAs(null, undefined)).toBe('a coach');
  });
});
