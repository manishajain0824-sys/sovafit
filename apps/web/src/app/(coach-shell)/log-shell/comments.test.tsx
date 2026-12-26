// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- act() takes an async callback */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const deleteComment = vi.fn<(id: string) => Promise<{ ok: boolean }>>(() => Promise.resolve({ ok: true }));
vi.mock('@/app/(coach)/clients/[clientId]/logs/[logId]/actions', () => ({ addComment: vi.fn(), deleteComment: (id: string) => deleteComment(id) }));
vi.mock('@/lib/page-refresh', () => ({ useAfterAction: () => () => Promise.resolve() }));
vi.mock('@/lib/analytics/use-analytics-task', () => ({ useAnalyticsTask: () => () => undefined }));
vi.mock('@/components/reload-button', () => ({ ReloadButton: () => null }));
vi.mock('@/app/(coach-shell)/activity/local-date-time', () => ({ LocalDateTime: () => null }));
vi.mock('@/components/ui/adaptive-dialog.module.css', () => ({ default: new Proxy({}, { get: (_t, k) => String(k) }) }));
vi.mock('@/lib/use-history-layer', () => ({ useHistoryLayer: () => ({ release: () => Promise.resolve() }) }));
HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined })) as unknown as typeof window.matchMedia;

import { Comments } from './comments';

let root: Root;
let host: HTMLElement;
const button = (t: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === t);
beforeEach(() => {
  deleteComment.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<Comments logId="l1" clientName="Dana Lee" comments={[{ id: 'c1', body: 'Nice', createdAt: '2026-12-01T10:00:00Z', authorName: 'Coach', mine: true }]} />));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

describe('Delete comment', () => {
  it('asks in our own box, with the drawn words, and not with window.confirm', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    await act(async () => button('Delete comment')!.click());
    expect(confirm).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Delete this comment?');
    expect(document.body.textContent).toContain('Dana won’t see it any more.');
    expect(button('Keep it')).toBeTruthy();
    expect(deleteComment).not.toHaveBeenCalled();
  });
  it('Delete deletes it', async () => {
    await act(async () => button('Delete comment')!.click());
    await act(async () => { button('Delete')!.click(); });
    await act(async () => {});
    expect(deleteComment).toHaveBeenCalledWith('c1');
  });
  it('Keep it changes nothing', async () => {
    await act(async () => button('Delete comment')!.click());
    await act(async () => { button('Keep it')!.click(); });
    await act(async () => {});
    expect(deleteComment).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('Delete this comment?');
  });
  it('Escape changes nothing', async () => {
    await act(async () => button('Delete comment')!.click());
    await act(async () => { document.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true })); });
    await act(async () => {});
    expect(deleteComment).not.toHaveBeenCalled();
  });
});
