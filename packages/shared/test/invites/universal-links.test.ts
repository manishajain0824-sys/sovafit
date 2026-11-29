import { describe, expect, it } from 'vitest';
import {
  APP_BUNDLE_ID,
  UNIVERSAL_LINK_HOST,
  appleAppSiteAssociation,
  inviteAppLinks,
  isAppleTeamId,
} from '../../src/invites/universal-links';

describe('universal links', () => {
  it('has one host for the site the app claims (staging until go-live)', () => {
    expect(UNIVERSAL_LINK_HOST).toBe('staging.sovafit.app');
    expect(APP_BUNDLE_ID).toBe('app.caltracker.client');
  });

  it('the invite page opens the app with the https universal link first, the custom scheme only as a fallback', () => {
    expect(inviteAppLinks('abc_DEF-123')).toEqual({
      universal: 'https://staging.sovafit.app/invite/abc_DEF-123',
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
    expect(appleAppSiteAssociation('ABCDE12345')).toEqual({
      applinks: {
        details: [
          {
            appIDs: ['ABCDE12345.app.caltracker.client'],
            components: [{ '/': '/invite/*', comment: 'Invite links open the app (the token never goes through a custom URL scheme).' }],
          },
        ],
      },
    });
  });
});
