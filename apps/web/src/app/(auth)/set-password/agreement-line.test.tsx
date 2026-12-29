import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SIGNUP_TEXTS } from '@/lib/agreement-texts';
import { AgreementLine } from './agreement-line';

// The text between the tags. Only for reading a test's own markup, never to make anything safe.
const words = (html: string) => html.split(/<[^>]+>/).join('');

describe('AgreementLine', () => {
  it('names the texts it saves: today terms and privacy', () => {
    const html = renderToStaticMarkup(<AgreementLine />);
    expect(words(html)).toBe('By setting your password you agree to the Terms and Privacy Policy.');
    expect(html).toContain('href="/terms"');
    expect(html).toContain('href="/privacy"');
    expect(html).not.toContain('/refund');
  });
  it('with refunds on the list it is the approved sentence', () => {
    const html = renderToStaticMarkup(<AgreementLine texts={['terms', 'privacy', 'refunds']} />);
    expect(words(html)).toBe('By setting your password you agree to the Terms, Privacy Policy and Refund and cancellation policy.');
    expect(html).toContain('href="/refund"');
  });
});

describe('the coach sign-up form', () => {
  it('names exactly the texts that sign-up records', () => {
    const page = readFileSync(fileURLToPath(new URL('../../marketing/signup/page.tsx', import.meta.url)), 'utf8');
    const start = page.indexOf('you agree to the');
    const sentence = page.slice(start, page.indexOf('</p>', start));
    const href = { terms: '/terms', privacy: '/privacy', refunds: '/refund', health_data: '' };
    expect([...sentence.matchAll(/href\('([^']+)'\)/g)].map((m) => m[1])).toEqual(SIGNUP_TEXTS.map((k) => href[k]));
  });
});
