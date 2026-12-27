// @vitest-environment jsdom
import { act } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SignInState } from './actions';

// Coach sign-in: an email that is in the box before the page's own code has started (typed fast, or filled in by the
// browser) must stay there, and Continue must send it. The box is controlled and starts empty, so without care the
// first redraw (the Cloudflare check answering, a few ms later) writes that empty value over what the coach sees.

const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

const sent: { email: FormDataEntryValue | null; password: FormDataEntryValue | null }[] = [];
const signIn = vi.fn((prev: SignInState, form: FormData): Promise<SignInState> => {
  sent.push({ email: form.get('email'), password: form.get('password') });
  return Promise.resolve({ code: 'sign_in_check_failed', attempt: prev.attempt + 1 });
});
vi.mock('./actions', () => ({ signIn: (prev: SignInState, form: FormData) => signIn(prev, form) }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: () => ({ auth: {} }) }));
// The Cloudflare check, reduced to what the form sees of it: it hands over a token some time after the page started.
let cloudflareAnswers: (token: string) => void = () => {};
vi.mock('@/components/turnstile', () => ({
  Turnstile: ({ onToken }: { onToken: (token: string) => void }) => {
    cloudflareAnswers = onToken;
    return <div data-testid="check" />;
  },
}));

const { SignInForm } = await import('./sign-in-form');

const page = <SignInForm siteKey="site-key" next="" />;
let box: HTMLDivElement;
let root: Root | null;
const emailBox = () => box.querySelector<HTMLInputElement>('input[name="email"]')!;
const passwordBox = () => box.querySelector<HTMLInputElement>('input[name="password"]')!;
const form = () => box.querySelector('form')!;

/** The page as the server sent it; React has not taken it over yet. */
beforeEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = true;
  sent.length = 0;
  signIn.mockClear();
  box = document.createElement('div');
  box.innerHTML = renderToString(page);
  document.body.append(box);
  root = null;
});
afterEach(() => {
  act(() => root?.unmount());
  box.remove();
});

const pageStarts = () =>
  act(() => {
    root = hydrateRoot(box, page);
  });
const cloudflareSays = (token: string) => act(() => cloudflareAnswers(token));
/** What a keystroke does to a box: the browser's own value setter, then the event React listens to. */
function type(el: HTMLInputElement, text: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
async function pressContinue() {
  await act(async () => {
    form().requestSubmit();
    await Promise.resolve();
  });
}

it('an email typed before the page has started stays in the box when the page redraws', () => {
  type(emailBox(), 'coach@example.com');
  pageStarts();
  expect(emailBox().value).toBe('coach@example.com');
  cloudflareSays('token-1');
  expect(emailBox().value).toBe('coach@example.com');
});

it('an email the browser filled in before the page has started stays too (no typing event reaches the page)', () => {
  emailBox().value = 'coach@example.com';
  pageStarts();
  cloudflareSays('token-1');
  expect(emailBox().value).toBe('coach@example.com');
});

it('Continue sends the email that was there before the page started', async () => {
  emailBox().value = 'coach@example.com';
  passwordBox().value = 'a-password';
  pageStarts();
  cloudflareSays('token-1');
  await pressContinue();
  expect(sent).toEqual([{ email: 'coach@example.com', password: 'a-password' }]);
});

it('after a refused attempt the early email is still in the box and is sent again', async () => {
  emailBox().value = 'coach@example.com';
  passwordBox().value = 'wrong';
  pageStarts();
  cloudflareSays('token-1');
  await pressContinue();
  expect(box.querySelector('[role="alert"]')).not.toBeNull();
  expect(emailBox().value).toBe('coach@example.com');
  passwordBox().value = 'right';
  cloudflareSays('token-2');
  await pressContinue();
  expect(sent.map((s) => s.email)).toEqual(['coach@example.com', 'coach@example.com']);
});

it('what the coach types after the page has started replaces the early text', () => {
  emailBox().value = 'coach@exam';
  pageStarts();
  act(() => type(emailBox(), 'coach@example.com'));
  cloudflareSays('token-1');
  expect(emailBox().value).toBe('coach@example.com');
});

it('an empty box stays empty, and nothing is sent in its name', async () => {
  pageStarts();
  cloudflareSays('token-1');
  expect(emailBox().value).toBe('');
  await pressContinue();
  expect(signIn).not.toHaveBeenCalled();
});
