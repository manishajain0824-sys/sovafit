// @vitest-environment jsdom
import { act, forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HomeData } from '@/lib/coach-home';

// A pending invite's window, opened from the client list, while a send runs and just after it (before the list behind
// it has been refreshed).

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const seen: { dirty?: boolean | undefined; busy?: boolean | undefined } = {};
vi.mock('@/components/ui', async (original) => ({
  ...(await original<object>()),
  AdaptiveDialog: forwardRef<unknown, { children: ReactNode; dirty?: boolean; busy?: boolean }>(function Dialog({ children, dirty, busy }, ref) {
    Object.assign(seen, { dirty, busy });
    useImperativeHandle(ref, () => ({ close: () => Promise.resolve(), requestClose: () => {} }));
    return <div role="dialog">{children}</div>;
  }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/clients',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../notifications/use-coach-notifications', () => ({ useRefreshWhenNotificationsRead: () => {} }));
const changeInviteEmail = vi.fn<(input: unknown) => Promise<unknown>>();
const sendInvites = vi.fn<(input: unknown) => Promise<unknown>>();
vi.mock('./actions', () => ({ changeInviteEmail, sendInvites, renameInvite: vi.fn(), updateInvitePlan: vi.fn(), inviteClient: vi.fn(), cancelInvite: vi.fn() }));

const { ClientDirectory } = await import('./client-directory');
// Next's router wraps this after our own code has, and marks every address write it hears. Unmarked, a write is repeated
// for up to 2 s (lib/url-state.ts): past the end of this file, when there is no window any more.
const writeAddress = window.history.replaceState.bind(window.history);
window.history.replaceState = (state: Record<string, unknown>, ...rest) => writeAddress(Object.assign(state, { __NA: true }), ...rest);
type Invite = Parameters<typeof ClientDirectory>[0]['invites'][number];

const invite: Invite = {
  id: 'inv-1', name: 'Ana Torres', email: 'ana@example.com', firstName: 'Ana', lastName: 'Torres',
  sentAt: '2026-12-20T10:00:00Z', expired: false, plan: null, planDetail: { kind: 'none' },
};
const data = { clients: [], workouts: [], assignments: [] } as unknown as HomeData;

let host: HTMLDivElement;
let root: Root;
const show = (invites: Invite[]) =>
  act(() => {
    root.render(<ClientDirectory data={data} invites={invites} lookbackDays={28} initialQuery="Ana" planOptions={{ library: [], programs: [], hints: {} as never }} />);
    return Promise.resolve();
  });
const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]')!;
const button = (words: string, inside: ParentNode = dialog()) => [...inside.querySelectorAll('button')].find((b) => b.textContent?.includes(words))!;
const click = (el: HTMLElement) => act(() => { el.click(); return Promise.resolve(); });
const typeEmail = (value: string) =>
  act(() => {
    const box = dialog().querySelector<HTMLInputElement>('input[type="email"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, value);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    return Promise.resolve();
  });

beforeEach(async () => {
  vi.clearAllMocks();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await show([invite]);
  await click(host.querySelector<HTMLElement>('[data-invite-id="inv-1"] button')!);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it('while "Save and resend" runs, "Resend invite" does nothing: it would invite the old email again', async () => {
  changeInviteEmail.mockReturnValue(new Promise(() => {}));
  await typeEmail('ana.new@example.com');
  await click(button('Save and resend to ana.new@example.com'));
  expect(changeInviteEmail).toHaveBeenCalledTimes(1);
  expect(button('Resend invite').getAttribute('aria-disabled')).toBe('true');
  await click(button('Resend invite'));
  expect(sendInvites).not.toHaveBeenCalled();
});

it('while "Resend invite" runs, "Save and resend" does nothing', async () => {
  sendInvites.mockReturnValue(new Promise(() => {}));
  await typeEmail('ana.new@example.com');
  await click(button('Resend invite'));
  expect(sendInvites).toHaveBeenCalledTimes(1);
  expect(button('Save and resend').getAttribute('aria-disabled')).toBe('true');
  await click(button('Save and resend'));
  expect(changeInviteEmail).not.toHaveBeenCalled();
});

it("at the plan's client limit the invite keeps its id: the window still takes the new email at once, so closing asks nothing", async () => {
  changeInviteEmail.mockResolvedValue({ ok: true, result: { email: 'ana.new@example.com', status: 'resent' }, inviteId: 'inv-1', planError: null, oldCancelled: true, keptOld: null });
  await typeEmail('ana.new@example.com');
  expect(seen.dirty).toBe(true);
  await click(button('Save and resend'));
  expect(dialog().textContent).toContain('Invite re-sent');
  expect(seen).toEqual({ dirty: false, busy: false });
  // A Resend now goes to the new email, not the old one.
  sendInvites.mockResolvedValue({ ok: true, results: [{ email: 'ana.new@example.com', status: 'resent' }] });
  await click(button('Resend invite'));
  expect(sendInvites).toHaveBeenCalledWith([{ email: 'ana.new@example.com', firstName: 'Ana', lastName: 'Torres', inviteId: 'inv-1' }]);
  // Once the list has the invite with its new email, the window follows the list again.
  await show([{ ...invite, name: 'Ana Maria Torres', email: 'ana.new@example.com' }]);
  expect(seen.dirty).toBe(false);
  await typeEmail('ana@example.com');
  expect(seen.dirty).toBe(true);
});

const CHANGED = 'This invite was changed or cancelled, so nothing was sent.';
const other = (n: number): Invite => ({ ...invite, id: `inv-o${n}`, name: `Ana Other${n}`, email: `ana.o${n}@example.com` });
const rows = () => [...host.querySelectorAll<HTMLElement>('[data-invite-id]')].map((r) => r.dataset.inviteId);
const row = (id = 'inv-1') => host.querySelector<HTMLElement>(`[data-invite-id="${id}"]`)!;
const resendRow = () => click(row().querySelector<HTMLElement>('[aria-label="Resend invite to ana@example.com"]')!);
const nothingSent = () => sendInvites.mockResolvedValue({ ok: true, results: [{ email: 'ana@example.com', status: 'error', message: CHANGED }] });

it("the row's Resend says which invite it means; when nothing was sent, its row stays with the reason after the list reloads", async () => {
  await show([other(1), invite, other(2)]);
  nothingSent();
  await resendRow();
  expect(sendInvites).toHaveBeenCalledWith([{ email: 'ana@example.com', firstName: 'Ana', lastName: 'Torres', inviteId: 'inv-1' }]);
  expect(row().textContent).toContain(CHANGED);

  // The invite is gone from the reloaded list: its row keeps its place and the reason, with nothing left to press.
  await show([other(1), other(2)]);
  expect(rows()).toEqual(['inv-o1', 'inv-1', 'inv-o2']);
  expect(row().textContent).toContain(CHANGED);
  expect(row().querySelectorAll('button')).toHaveLength(0);
  expect(host.textContent).toContain('Invited · 2');

  // It goes once the coach looks at something else.
  await click(button('Active', host));
  expect(rows()).toEqual(['inv-o1', 'inv-o2']);
});

it('the reason also stays when it was the only invite', async () => {
  nothingSent();
  await resendRow();
  await show([]);
  expect(rows()).toEqual(['inv-1']);
  expect(row().textContent).toContain(CHANGED);
});

it('an invite moved to a new email in place keeps its row, with the new email, the reason and Resend', async () => {
  nothingSent();
  await resendRow();
  await show([{ ...invite, email: 'ana.new@example.com' }]);
  expect(rows()).toEqual(['inv-1']);
  expect(row().textContent).toContain(CHANGED);
  expect(row().querySelector('[aria-label="Resend invite to ana.new@example.com"]')).not.toBeNull();
});

it('moved in place and then cancelled, the old row does not come back', async () => {
  nothingSent();
  await resendRow();
  await show([{ ...invite, email: 'ana.new@example.com' }]);
  await show([]);
  expect(rows()).toEqual([]);
});

it('an invite that was sent and then cancelled leaves the list as before', async () => {
  sendInvites.mockResolvedValue({ ok: true, results: [{ email: 'ana@example.com', status: 'resent' }] });
  await resendRow();
  await show([]);
  expect(rows()).toEqual([]);
});

it('in the open window the reason stays after the list reloads without the invite', async () => {
  nothingSent();
  await click(button('Resend invite'));
  await show([]);
  expect(dialog().textContent).toContain(CHANGED);
});

const emailBox = () => dialog().querySelector<HTMLInputElement>('input[type="email"]')!.value;

it('moved to a new email in another tab, the open window shows the new email', async () => {
  await show([{ ...invite, email: 'ana.new@example.com' }]);
  expect(emailBox()).toBe('ana.new@example.com');
  expect(seen.dirty).toBe(false);
});

it('an email the coach is typing is never replaced', async () => {
  await typeEmail('ana.typed@example.com');
  await show([{ ...invite, email: 'ana.new@example.com' }]);
  expect(emailBox()).toBe('ana.typed@example.com');
  expect(seen.dirty).toBe(true);
});
