import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../actions', () => ({ redeemRecoveryCode: vi.fn(), verifyCode: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: vi.fn() }));

const { VerifyForm } = await import('./verify-form');

// The server render is what the browser shows before React takes over the page.
const html = (kind: 'code' | 'recovery') => renderToStaticMarkup(<VerifyForm userId="u1" kind={kind} next="/home" hasTotp hasPasskey={false} />);
const codeForm = (out: string) => /<form class="[^"]*"[^>]*>/.exec(out.slice(out.indexOf('<form')))?.[0] ?? '';

describe('VerifyForm before React takes over', () => {
  it.each(['code', 'recovery'] as const)('%s: the submit button is natively disabled (a browser submit would skip the handler)', (kind) => {
    const out = html(kind);
    const button = /<button[^>]*type="submit"[^>]*>/.exec(out)?.[0] ?? '';
    expect(button).toMatch(/\sdisabled=""/);
    expect(button).toContain('aria-disabled="true"');
  });

  it.each(['code', 'recovery'] as const)('%s: the form posts (the code never goes into the address) and is not marked hydrated', (kind) => {
    const form = codeForm(html(kind));
    expect(form).toContain('method="post"');
    expect(form).not.toContain('data-hydrated');
  });

  it('keeps the one-time-code autofill on the code field', () => {
    const input = /<input[^>]*name="code"[^>]*>/.exec(html('code'))?.[0] ?? '';
    expect(input).toContain('autoComplete="one-time-code"');
  });

  it('the sign-out Back form stays a plain post to /auth/sign-out', () => {
    expect(html('code')).toContain('<form action="/auth/sign-out" method="post">');
  });
});
