import { describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { PERMISSIONS_POLICY } from '@caltracker/shared';

let seen: NextRequest | null = null;
vi.mock('@/lib/supabase/middleware', () => ({
  updateSession: (r: NextRequest) => {
    seen = r;
    return Promise.resolve(NextResponse.next({ request: r }));
  },
}));

import { proxy } from './proxy';
import nextConfig from '../next.config';

describe('proxy: Content-Security-Policy', () => {
  it('sends a nonce-based policy (report-only) and hands the same nonce to Next.js', async () => {
    const res = await proxy(new NextRequest('https://admin.sovafit.app/overview'));
    const csp = res.headers.get('content-security-policy-report-only') ?? '';
    const nonce = seen?.headers.get('x-nonce');
    expect(nonce).toBeTruthy();
    expect(csp).toContain(`'nonce-${nonce}'`);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(seen?.headers.get('content-security-policy-report-only')).toBe(csp);
  });
  it('a new nonce on every request', async () => {
    const a = (await proxy(new NextRequest('https://admin.sovafit.app/overview'))).headers.get('content-security-policy-report-only');
    const b = (await proxy(new NextRequest('https://admin.sovafit.app/overview'))).headers.get('content-security-policy-report-only');
    expect(a).not.toBe(b);
  });
});

describe('next.config security headers', () => {
  it('keeps the enforced frame-ancestors and sends the shared Permissions-Policy', async () => {
    const rules = await nextConfig.headers!();
    const headers = Object.fromEntries(rules[0]!.headers.map((h) => [h.key, h.value]));
    expect(headers['Content-Security-Policy']).toBe("frame-ancestors 'none'");
    expect(headers['Permissions-Policy']).toBe(PERMISSIONS_POLICY);
  });
});
