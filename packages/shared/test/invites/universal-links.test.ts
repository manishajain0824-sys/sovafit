import { describe, expect, it } from 'vitest';
import {
  APP_BUNDLE_ID,
  CLIENT_RESET_PATH,
  clientResetRedirect,
  LEGACY_APP_BUNDLE_ID,
  appleAppId,
  APP_LINK_HOST,
  COACH_HOST,
  LEGACY_SITE_HOST,
  SITE_HOST,
  UNIVERSAL_LINK_HOSTS,
  UNIVERSAL_LINK_PATHS,
  appleAppSiteAssociation,
  inviteAppLinks,
  isAppleTeamId,
} from '../../src/invites/universal-links';

describe('universal links', () => {
  it('claims every host in one list: the old staging site, the apex and the coach site (same order as build 18)', () => {
    expect(UNIVERSAL_LINK_HOSTS).toEqual(['staging.sovafit.app', 'sovafit.app', 'coach.sovafit.app']);
    expect(COACH_HOST).toBe('coach.sovafit.app');
    expect(SITE_HOST).toBe(COACH_HOST);
    expect(LEGACY_SITE_HOST).toBe('staging.sovafit.app');
    expect(APP_BUNDLE_ID).toBe('app.sovafit.client');
    expect(LEGACY_APP_BUNDLE_ID).toBe('app.caltracker.client');
  });

  it('opens the app through the other host than the page, so iOS does not keep the tap in Safari', () => {
    expect(APP_LINK_HOST).not.toBe(SITE_HOST);
    expect(UNIVERSAL_LINK_HOSTS).toContain(APP_LINK_HOST);
    expect(APP_LINK_HOST).not.toBe(COACH_HOST);
    expect(APP_LINK_HOST).not.toBe(LEGACY_SITE_HOST);
  });

  it('the invite page opens the app with the https universal link first, the custom scheme only as a fallback', () => {
    expect(inviteAppLinks('abc_DEF-123')).toEqual({
      universal: 'https://sovafit.app/invite/abc_DEF-123',
      fallback: 'caltracker://invite/abc_DEF-123',
    });
    expect(inviteAppLinks('a/b?c', 'example.test').universal).toBe('https://example.test/invite/a%2Fb%3Fc');
  });

  it('recognises an Apple Team ID (10 upper-case letters or digits)', () => {
    expect(isAppleTeamId('ABCDE12345')).toBe(true);
    expect(isAppleTeamId('abcde12345')).toBe(false);
    expect(isAppleTeamId('ABCDE1234')).toBe(false);
    expect(isAppleTeamId(undefined)).toBe(false);
    expect(isAppleTeamId(' ABCDE12345')).toBe(false);
  });

  it('the apple-app-site-association file claims only the invite paths, for this app', () => {
    expect(appleAppSiteAssociation([appleAppId('ABCDE12345')])).toEqual({
      applinks: {
        details: [
          {
            appIDs: ['ABCDE12345.app.sovafit.client'],
            components: [
              { '/': '/invite/*', comment: 'Invite and client password-reset links open the app (the token never goes through a custom URL scheme).' },
              { '/': '/app/reset', comment: 'Invite and client password-reset links open the app (the token never goes through a custom URL scheme).' },
            ],
          },
        ],
      },
    });
  });

  it('lists the old and the new app side by side while the Apple team moves', () => {
    const ids = [appleAppId('OLDTEAM123', LEGACY_APP_BUNDLE_ID), appleAppId('2FLKGUL793')];
    expect(appleAppSiteAssociation(ids).applinks.details[0]?.appIDs).toEqual([
      'OLDTEAM123.app.caltracker.client',
      '2FLKGUL793.app.sovafit.client',
    ]);
  });
});

describe('client password reset link', () => {
  it('is a universal link on the apex, and the app claims that path', () => {
    expect(clientResetRedirect()).toBe('https://sovafit.app/app/reset');
    expect(UNIVERSAL_LINK_PATHS).toContain(CLIENT_RESET_PATH);
  });
});
