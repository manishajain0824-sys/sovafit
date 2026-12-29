import { describe, expect, it } from 'vitest';
import { CSP_HEADER, PERMISSIONS_POLICY, REPORTING_ENDPOINTS, buildCsp, cspReportSummaries, makeNonce, safeUrl } from '../../src/auth/csp';

const directive = (csp: string, name: string) => csp.split('; ').find((d) => d.startsWith(`${name} `)) ?? '';

describe('buildCsp', () => {
  const csp = buildCsp({ nonce: 'abc', supabaseUrl: 'https://ref.supabase.co/', posthogHost: 'https://us.i.posthog.com', youtube: true, dev: false });
  it('allows only nonced scripts (and what they load), plus Turnstile', () => {
    expect(directive(csp, 'script-src')).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic' https://challenges.cloudflare.com");
  });
  it('locks down plugins, <base>, form targets and framing', () => {
    for (const d of ["object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"]) expect(csp).toContain(d);
  });
  it('lets the page reach Supabase (https and Realtime wss), PostHog and Turnstile', () => {
    expect(directive(csp, 'connect-src')).toBe(
      "connect-src 'self' https://ref.supabase.co wss://ref.supabase.co https://us.i.posthog.com https://*.posthog.com https://challenges.cloudflare.com",
    );
    expect(directive(csp, 'img-src')).toContain('https://ref.supabase.co');
    expect(directive(csp, 'frame-src')).toBe('frame-src https://challenges.cloudflare.com https://www.youtube-nocookie.com');
  });
  it('Razorpay hosts are allowed only where asked (the coach site), for Checkout', () => {
    const base = { nonce: 'n', supabaseUrl: 'https://ref.supabase.co', dev: false };
    expect(buildCsp(base)).not.toContain('razorpay');
    const rzp = buildCsp({ ...base, razorpay: true });
    expect(directive(rzp, 'script-src')).toContain('https://checkout.razorpay.com');
    expect(directive(rzp, 'frame-src')).toBe('frame-src https://challenges.cloudflare.com https://api.razorpay.com https://checkout.razorpay.com');
    expect(directive(rzp, 'connect-src')).toContain('https://api.razorpay.com https://lumberjack.razorpay.com');
    expect(directive(rzp, 'img-src')).toContain('https://cdn.razorpay.com');
  });
  it('the admin site gets no PostHog or YouTube, and dev allows eval', () => {
    const admin = buildCsp({ nonce: 'n', supabaseUrl: 'http://127.0.0.1:54321', dev: true });
    expect(admin).not.toContain('posthog');
    expect(admin).not.toContain('youtube');
    expect(directive(admin, 'connect-src')).toContain('ws://127.0.0.1:54321');
    expect(directive(admin, 'script-src')).toContain("'unsafe-eval'");
  });
  it('ignores a missing or broken Supabase URL', () => {
    expect(buildCsp({ nonce: 'n', supabaseUrl: 'not a url', dev: false })).not.toContain('not a url');
  });
  it('starts in report-only, and says where to report', () => {
    expect(CSP_HEADER).toBe('Content-Security-Policy-Report-Only');
    expect(directive(csp, 'report-uri')).toBe('report-uri /csp-report');
    expect(directive(csp, 'report-to')).toBe('report-to csp');
    expect(REPORTING_ENDPOINTS).toBe('csp="/csp-report"');
  });
  it('allows YouTube thumbnails from both of its image hosts', () => {
    expect(directive(csp, 'img-src')).toContain('https://img.youtube.com https://i.ytimg.com');
  });
});

describe('makeNonce', () => {
  it('is fresh base64 every time', () => {
    const a = makeNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(makeNonce()).not.toBe(a);
  });
});

describe('PERMISSIONS_POLICY', () => {
  it('turns off device features but keeps passkeys on the site', () => {
    expect(PERMISSIONS_POLICY).toContain('camera=()');
    expect(PERMISSIONS_POLICY).toContain('geolocation=()');
    expect(PERMISSIONS_POLICY).toContain('publickey-credentials-get=(self)');
    expect(PERMISSIONS_POLICY).toContain('publickey-credentials-create=(self)');
  });
});

describe('CSP reports (what gets logged)', () => {
  it('URLs without the query, invite tokens and auth paths hidden', () => {
    expect(safeUrl('https://site.test/clients/abc?token=secret#x')).toBe('https://site.test/clients/abc');
    expect(safeUrl('https://site.test/invite/TOKEN123/accept')).toBe('https://site.test/invite/…/accept');
    expect(safeUrl('https://site.test/auth/confirm?token_hash=x')).toBe('https://site.test/auth/…');
    expect(safeUrl('inline')).toBe('inline');
    expect(safeUrl('javascript:alert(1)')).toBe('javascript');
    expect(safeUrl(42)).toBeUndefined();
  });
  it('reads both browser formats', () => {
    expect(cspReportSummaries({ 'csp-report': { 'effective-directive': 'img-src' } })[0]?.directive).toBe('img-src');
    expect(cspReportSummaries([{ type: 'csp-violation', body: { effectiveDirective: 'script-src' } }])[0]?.directive).toBe('script-src');
    expect(cspReportSummaries({ x: 1 })).toEqual([]);
  });
});
