import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

const post = (body: string) => POST(new NextRequest('https://site.test/csp-report', { method: 'POST', body }));

describe('POST /csp-report', () => {
  it('logs one short line per report, in either browser format, and answers 204', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const res = await post(JSON.stringify({ 'csp-report': { 'effective-directive': 'script-src', 'blocked-uri': 'https://evil.test/x.js', 'document-uri': 'https://site.test/a' } }));
    expect(res.status).toBe(204);
    await post(JSON.stringify([{ type: 'csp-violation', body: { effectiveDirective: 'img-src', blockedURL: 'https://img.test/a.png' } }]));
    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[1])).toContain('script-src');
    expect(String(warn.mock.calls[1]?.[1])).toContain('img-src');
    warn.mockRestore();
  });
  it('ignores junk', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect((await post('not json')).status).toBe(204);
    expect((await post('{"x":1}')).status).toBe(204);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
  it('refuses a body over 8 KB without logging it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const big = JSON.stringify({ 'csp-report': { 'effective-directive': 'x'.repeat(9000) } });
    expect((await post(big)).status).toBe(413);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
