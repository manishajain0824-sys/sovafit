// @vitest-environment jsdom
import { act } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ForgotPasswordState } from './actions';

// Forgot password: the same check as the sign-in page. An email that is in the box before the page's own code has
// started must stay through the first redraw (the Cloudflare check answering) and be the one that is sent.

const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

const sent: (FormDataEntryValue | null)[] = [];
vi.mock('./actions', () => ({
  requestPasswordReset: (_prev: ForgotPasswordState, form: FormData): Promise<ForgotPasswordState> => {
    sent.push(form.get('email'));
    return Promise.resolve({ done: true });
  },
}));
let cloudflareAnswers: (token: string) => void = () => {};
vi.mock('@/components/turnstile', () => ({
  Turnstile: ({ onToken }: { onToken: (token: string) => void }) => {
    cloudflareAnswers = onToken;
    return <div data-testid="check" />;
  },
}));

const { ForgotPasswordForm } = await import('./forgot-password-form');

const page = <ForgotPasswordForm siteKey="site-key" />;
let box: HTMLDivElement;
let root: Root | null;
beforeEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = true;
  sent.length = 0;
  box = document.createElement('div');
  box.innerHTML = renderToString(page);
  document.body.append(box);
  root = null;
});
afterEach(() => {
  act(() => root?.unmount());
  box.remove();
});

it('an email that was in the box before the page started stays through a redraw and is the one sent', async () => {
  const email = box.querySelector<HTMLInputElement>('input[name="email"]')!;
  email.value = 'coach@example.com';
  act(() => {
    root = hydrateRoot(box, page);
  });
  act(() => cloudflareAnswers('token-1'));
  expect(email.value).toBe('coach@example.com');
  await act(async () => {
    box.querySelector('form')!.requestSubmit();
    await Promise.resolve();
  });
  expect(sent).toEqual(['coach@example.com']);
});
