import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/middleware', () => ({ updateSession: () => undefined }));
import { config } from './proxy';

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
