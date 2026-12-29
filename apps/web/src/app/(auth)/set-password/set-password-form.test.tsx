// @vitest-environment jsdom
import { act } from 'react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SetPasswordState } from './actions';

// Set password: the same check as the sign-in page. What is in the two boxes before the page's own code has started
// must be what Set password sends, and a refusal still shows its message.

const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

const sent: { password: FormDataEntryValue | null; confirm: FormDataEntryValue | null }[] = [];
vi.mock('./actions', () => ({
  setPassword: (_prev: SetPasswordState, form: FormData): Promise<SetPasswordState> => {
    sent.push({ password: form.get('password'), confirm: form.get('confirm') });
    return Promise.resolve({ code: 'server_error' });
  },
}));

const { SetPasswordForm } = await import('./set-password-form');

const page = <SetPasswordForm asks={false} />;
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

it('passwords that were in the boxes before the page started are the ones sent', async () => {
  box.querySelector<HTMLInputElement>('input[name="password"]')!.value = 'a-long-password-1';
  box.querySelector<HTMLInputElement>('input[name="confirm"]')!.value = 'a-long-password-1';
  act(() => {
    root = hydrateRoot(box, page);
  });
  await act(async () => {
    box.querySelector('form')!.requestSubmit();
    await Promise.resolve();
  });
  expect(sent).toEqual([{ password: 'a-long-password-1', confirm: 'a-long-password-1' }]);
  expect(box.querySelector('[role="alert"]')).not.toBeNull();
});
