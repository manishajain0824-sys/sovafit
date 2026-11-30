import { describe, expect, it } from 'vitest';
import { isSameOrigin } from './same-origin';

const req = (headers: Record<string, string>) => new Request('http://admin.local/billing/export', { method: 'POST', headers });

describe('isSameOrigin', () => {
  it('accepts a form posted from this site', () => {
    expect(isSameOrigin(req({ host: 'admin.sovafit.app', origin: 'https://admin.sovafit.app' }))).toBe(true);
    expect(isSameOrigin(req({ host: 'localhost:3100', origin: 'http://localhost:3100' }))).toBe(true);
  });
  it('refuses another site, a missing origin and a malformed one', () => {
    expect(isSameOrigin(req({ host: 'admin.sovafit.app', origin: 'https://evil.example' }))).toBe(false);
    expect(isSameOrigin(req({ host: 'admin.sovafit.app' }))).toBe(false);
    expect(isSameOrigin(req({ host: 'admin.sovafit.app', origin: 'null' }))).toBe(false);
  });
  it('refuses when the browser says the request is cross-site', () => {
    expect(isSameOrigin(req({ host: 'admin.sovafit.app', origin: 'https://admin.sovafit.app', 'sec-fetch-site': 'cross-site' }))).toBe(false);
  });
});
