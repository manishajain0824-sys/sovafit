// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Profile › Authenticator app: the pop-up around the form must know it is busy by the time "Checking…" is on screen, so
// Esc or × in that moment can't close it while the code is being checked.

const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

const mfa = {
  listFactors: vi.fn(() => Promise.resolve({ data: { all: [], totp: [] } })),
  unenroll: vi.fn(),
  enroll: vi.fn(() =>
    Promise.resolve({ data: { id: 'factor-1', totp: { qr_code: 'data:image/svg+xml,x', secret: 'ABCDEFGH' } }, error: null }),
  ),
  challengeAndVerify: vi.fn(() => new Promise<never>(() => {})), // still checking
};
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: () => ({ auth: { mfa } }) }));
vi.mock('./actions', () => ({ finishAuthenticatorSetup: vi.fn() }));

const { AuthenticatorEnrol } = await import('./authenticator-enrol');

function PopUp() {
  const [busy, setBusy] = useState(false);
  return (
    <div data-testid="pop-up" data-busy={busy}>
      <AuthenticatorEnrol onDone={() => {}} onPending={setBusy} />
    </div>
  );
}

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = true;
  act(() => root.unmount());
  host.remove();
});

it('the pop-up around it is busy as soon as "Checking…" shows', async () => {
  await act(() => {
    root.render(<PopUp />);
    return Promise.resolve();
  });
  const popUp = host.querySelector<HTMLElement>('[data-testid="pop-up"]')!;
  const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  expect(submit.textContent).toBe('Verify');
  expect(popUp.dataset.busy).toBe('false');

  // Without act(), which would run every effect before we look: what the page holds the moment the word appears.
  env.IS_REACT_ACT_ENVIRONMENT = false;
  const busyWhenShown = new Promise<string | undefined>((resolve) => {
    const seen = new MutationObserver(() => {
      if (!submit.textContent?.includes('Checking…')) return;
      seen.disconnect();
      resolve(popUp.dataset.busy);
    });
    seen.observe(host, { subtree: true, childList: true, characterData: true });
  });
  host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  expect(await busyWhenShown).toBe('true');
});
