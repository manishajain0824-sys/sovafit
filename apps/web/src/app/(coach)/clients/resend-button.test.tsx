// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const sendInvites = vi.fn<(input: unknown) => Promise<unknown>>().mockResolvedValue({ ok: true, results: [{ email: 'sam@example.com', status: 'sent' }] });
vi.mock('./actions', () => ({ sendInvites }));

const { useResendInvite } = await import('./resend-button');

/** A past client's row: it has no pending invite, so no id. */
function Row() {
  const { resend } = useResendInvite({ email: 'sam@example.com', firstName: 'Sam', lastName: 'Lee' });
  return <button type="button" onClick={resend}>Re-invite</button>;
}

it('inviting a past client again names no invite: there is none yet', async () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(() => { root.render(<Row />); return Promise.resolve(); });
  await act(() => { host.querySelector('button')!.click(); return Promise.resolve(); });
  expect(sendInvites).toHaveBeenCalledWith([{ email: 'sam@example.com', firstName: 'Sam', lastName: 'Lee' }]);
  act(() => root.unmount());
});
