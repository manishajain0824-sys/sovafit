import { describe, expect, it } from 'vitest';
import { appleAppSiteAssociation } from '../../src/invites/universal-links';
import { CLIENT_RESET_PATH, clientAppSiteAssociation, clientResetRedirect } from '../../src/invites/client-reset-link';
import { UNIVERSAL_LINK_PATHS } from '../../src/invites/universal-links';

describe('client password reset link', () => {
  it('is a universal link on the apex', () => {
    expect(CLIENT_RESET_PATH).toBe('/app/reset');
    expect(clientResetRedirect()).toBe('https://sovafit.app/app/reset');
    expect(clientResetRedirect('staging.sovafit.app')).toBe('https://staging.sovafit.app/app/reset');
  });
  it('is added to the AASA file next to the invite paths', () => {
    const aasa = clientAppSiteAssociation(['ABCDE12345.app.sovafit.client']);
    expect(aasa.applinks.details[0]?.appIDs).toEqual(['ABCDE12345.app.sovafit.client']);
    expect(aasa.applinks.details[0]?.components.map((c) => c['/'])).toEqual([...UNIVERSAL_LINK_PATHS, CLIENT_RESET_PATH]);
  });
  it('offers saved passwords to the new app only (webcredentials), never the old app', () => {
    const aasa = clientAppSiteAssociation(['ABCDE12345.app.caltracker.client', '2FLKGUL793.app.sovafit.client']);
    expect(aasa.webcredentials).toEqual({ apps: ['2FLKGUL793.app.sovafit.client'] });
    expect(JSON.stringify(aasa.webcredentials)).not.toContain('caltracker');
  });
  it('leaves applinks exactly as before, apart from the reset path', () => {
    const ids = ['ABCDE12345.app.caltracker.client', '2FLKGUL793.app.sovafit.client'];
    const { applinks } = clientAppSiteAssociation(ids);
    const base = appleAppSiteAssociation(ids).applinks;
    expect(applinks.details[0]?.appIDs).toEqual(base.details[0]?.appIDs);
    expect(applinks.details[0]?.components.slice(0, -1)).toEqual(base.details[0]?.components);
  });
});
