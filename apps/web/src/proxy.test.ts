import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/middleware', () => ({ updateSession: () => undefined }));
import { NextRequest } from 'next/server';
import { AASA_PATH, config, proxy } from './proxy';

/** The matcher is `/(<regex>)`: true when the proxy (session check, root-domain redirect) runs for the path. */
const runsOn = (path: string) => config.matcher.some((m) => new RegExp(`^${m}$`).test(path));

describe('proxy matcher', () => {
  it('leaves Apple’s universal-links file alone (no session, no redirect)', () => {
    expect(runsOn('/.well-known/apple-app-site-association')).toBe(false);
  });
  it('still runs for app pages, invite pages and look-alike paths', () => {
    expect(runsOn('/clients')).toBe(true);
    expect(runsOn('/invite/abc')).toBe(true);
    expect(runsOn('/.well-known/apple-app-site-association-x')).toBe(true);
    expect(runsOn('/.well-known/other')).toBe(true);
  });
  it('keeps the existing public files public', () => {
    expect(runsOn('/privacy')).toBe(false);
    expect(runsOn('/email/logo.png')).toBe(false);
  });
});

describe('universal links on both hosts', () => {
  it('the matcher keeps the AASA exclusion (a merge that rewrites the matcher must keep it)', () => {
    expect(AASA_PATH).toBe('/.well-known/apple-app-site-association');
    expect(config.matcher.join(' ')).toContain('.well-known/apple-app-site-association$');
    expect(runsOn(AASA_PATH)).toBe(false);
  });

  it('the apex serves the file itself (no 307 to staging), and still sends invite pages to staging', async () => {
    const file = await proxy(new NextRequest(`https://sovafit.app${AASA_PATH}`));
    expect(file.status).toBe(200);
    expect(file.headers.get('location')).toBeNull();
    const invite = await proxy(new NextRequest('https://sovafit.app/invite/abc'));
    expect(invite.status).toBe(307);
    expect(invite.headers.get('location')).toBe('https://staging.sovafit.app/invite/abc');
  });
});
