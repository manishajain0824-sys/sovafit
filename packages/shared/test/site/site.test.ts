import { describe, expect, it } from 'vitest';
import { LEGACY_SITE_HOSTS, SITE_HOST, SITE_URL, legacySiteRedirect } from '../../src/site/site';

describe('coach site address', () => {
  it('is the root domain over https', () => {
    expect(SITE_HOST).toBe('sovafit.app');
    expect(SITE_URL).toBe('https://sovafit.app');
    expect(LEGACY_SITE_HOSTS).toEqual(['staging.sovafit.app']);
  });
});

describe('legacySiteRedirect', () => {
  it('sends the old staging address to the root domain, keeping path and query', () => {
    expect(legacySiteRedirect('https://staging.sovafit.app/')).toBe('https://sovafit.app/');
    expect(legacySiteRedirect('https://staging.sovafit.app/sign-in')).toBe('https://sovafit.app/sign-in');
    expect(legacySiteRedirect('https://staging.sovafit.app/invite/abc_DEF-123')).toBe('https://sovafit.app/invite/abc_DEF-123');
    expect(
      legacySiteRedirect('https://staging.sovafit.app/auth/confirm?token_hash=pkce_x&type=recovery&next=/set-password'),
    ).toBe('https://sovafit.app/auth/confirm?token_hash=pkce_x&type=recovery&next=/set-password');
  });

  it('always lands on https and the default port', () => {
    expect(legacySiteRedirect('http://staging.sovafit.app:8443/clients?tab=all')).toBe('https://sovafit.app/clients?tab=all');
  });

  it('treats a trailing dot and upper case as the same host', () => {
    expect(legacySiteRedirect('https://staging.sovafit.app./privacy')).toBe('https://sovafit.app/privacy');
    expect(legacySiteRedirect('https://STAGING.Sovafit.App/terms')).toBe('https://sovafit.app/terms');
  });

  it('leaves the new address and every other host alone', () => {
    expect(legacySiteRedirect('https://sovafit.app/sign-in')).toBeNull();
    expect(legacySiteRedirect('https://admin.sovafit.app/')).toBeNull();
    expect(legacySiteRedirect('http://localhost:3000/sign-in')).toBeNull();
    expect(legacySiteRedirect('https://staging.sovafit.app.evil.example/')).toBeNull();
    expect(legacySiteRedirect('https://evilstaging.sovafit.app/')).toBeNull();
    expect(legacySiteRedirect('not a url')).toBeNull();
  });

  it('drops the fragment (browsers re-attach it) and keeps encoded characters as they are', () => {
    expect(legacySiteRedirect('https://staging.sovafit.app/a%20b?q=%26x#frag')).toBe('https://sovafit.app/a%20b?q=%26x');
  });
});
