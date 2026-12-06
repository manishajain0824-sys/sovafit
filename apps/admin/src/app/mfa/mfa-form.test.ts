import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./actions', () => ({ submitMfaCode: vi.fn() }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));

const { MfaForm } = await import('./mfa-form');

// The server render is what the browser shows before React takes over the page.
const html = renderToStaticMarkup(createElement(MfaForm, { factorId: 'factor-1' }));

describe('MfaForm before React takes over', () => {
  it('Verify is natively disabled even with a factor (a browser submit would skip the handler)', () => {
    const button = /<button[^>]*type="submit"[^>]*>/.exec(html)?.[0] ?? '';
    expect(button).toMatch(/\sdisabled=""/);
  });

  it('the form posts (the code never goes into the address) and is not marked hydrated', () => {
    const form = /<form[^>]*>/.exec(html)?.[0] ?? '';
    expect(form).toContain('method="post"');
    expect(form).not.toContain('data-hydrated');
  });

  it('keeps the field name and one-time-code autofill', () => {
    const input = /<input[^>]*name="code"[^>]*>/.exec(html)?.[0] ?? '';
    expect(input).toMatch(/autoComplete="one-time-code"/i);
  });
});
