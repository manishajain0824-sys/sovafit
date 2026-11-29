import { expect, test } from '@playwright/test';

// Every page sends the browser security headers from next.config.ts: no other site may frame it (clickjacking),
// browsers stay on https, and the framework isn't announced.
test('the sign-in page sends the security headers', async ({ request }) => {
  const res = await request.get('/sign-in');
  expect(res.status()).toBe(200);
  const headers = res.headers();
  expect(headers['content-security-policy']).toBe("frame-ancestors 'none'");
  expect(headers['x-frame-options']).toBe('DENY');
  expect(headers['strict-transport-security']).toBe('max-age=31536000');
  expect(headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers['x-powered-by']).toBeUndefined();
  expect(headers['permissions-policy']).toContain('camera=()');
  expect(headers['permissions-policy']).toContain('publickey-credentials-get=(self)');
  // The script policy (report-only for now), with a fresh nonce per response.
  const csp = headers['content-security-policy-report-only'] ?? '';
  expect(csp).toMatch(/script-src [^;]*'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain('report-uri /csp-report');
  expect(headers['reporting-endpoints']).toBe('csp="/csp-report"');
  expect((await request.post('/csp-report', { data: { 'csp-report': { 'effective-directive': 'img-src' } } })).status()).toBe(204);
  expect((await request.get('/sign-in')).headers()['content-security-policy-report-only']).not.toBe(csp);
});
