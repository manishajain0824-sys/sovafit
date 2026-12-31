// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- act() callbacks are async by contract */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunityOutcome } from './actions';
import type { FeedPost } from './data';
import { PostCard } from './post-card';

const addComment = vi.hoisted(() => vi.fn<(...a: unknown[]) => Promise<CommunityOutcome>>());
const editComment = vi.hoisted(() => vi.fn<(...a: unknown[]) => Promise<CommunityOutcome>>());
vi.mock('./actions', () => ({ addComment, editComment, deleteComment: vi.fn(), deletePost: vi.fn(), setPinned: vi.fn() }));
vi.mock('./reaction-bar', () => ({ ReactionBar: () => null }));
vi.mock('./use-confirm', () => ({ useConfirm: () => ({ ask: vi.fn(), dialog: null }) }));
vi.mock('@/lib/use-unsaved-guard', () => ({ useUnsavedGuard: () => ({ dialog: null }) }));
vi.mock('@/components/more-menu', () => ({
  MoreMenu: ({ items }: { items: { label: string; onSelect: () => void }[] }) =>
    items.map((i) => (
      <button key={i.label} type="button" onClick={i.onSelect}>
        {i.label}
      </button>
    )),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const comment = (id: string) => ({ id, parentId: null, authorId: 'me', authorName: `Name ${id}`, body: `Body ${id}`, mentionName: null, createdAt: '2026-12-20T10:00:00Z', editedAt: null, reactions: [] });
const post = { id: 'p1', authorId: 'a', authorName: 'Ana', authorIsCoach: false, authorAvatarUrl: null, body: '', createdAt: '2026-12-20T10:00:00Z', pinnedAt: null, reported: false, reactions: [], comments: [comment('c1'), comment('c2')], images: [], card: null } as unknown as FeedPost;

let host: HTMLDivElement;
let root: Root;
const input = () => host.querySelector<HTMLInputElement>('input[placeholder$="…"]')!;
const buttons = (label: string) => [...host.querySelectorAll('button')].filter((b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label);
const click = (el: Element) => act(async () => { (el as HTMLElement).click(); });
const set = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el) as object, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const pending = () => {
  let done!: () => void;
  const promise = new Promise<CommunityOutcome>((r) => (done = () => r({ ok: true })));
  return { promise, done };
};

beforeEach(async () => {
  addComment.mockReset().mockResolvedValue({ ok: true });
  editComment.mockReset().mockResolvedValue({ ok: true });
  window.matchMedia = () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<PostCard post={post} viewer={{ userId: 'me', name: 'Me' }} units="kg" now={Date.parse('2026-12-24T10:00:00Z')} />));
  await click(host.querySelector('[aria-controls]')!);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('coach community: what I have typed is kept', () => {
  it('a sent comment empties the box', async () => {
    await set(input(), 'Nice');
    await click(buttons('Send')[0]!);
    expect(addComment).toHaveBeenCalledWith('p1', 'Nice', undefined);
    expect(input().value).toBe('');
  });

  it('words typed while a comment is sending stay', async () => {
    const send = pending();
    addComment.mockReturnValue(send.promise);
    await set(input(), 'Nice');
    await click(buttons('Send')[0]!);
    await set(input(), 'And another');
    await act(async () => send.done());
    expect(input().value).toBe('And another');
  });

  it('a reply chosen while a comment is sending stays chosen', async () => {
    const send = pending();
    addComment.mockReturnValue(send.promise);
    await set(input(), 'Nice');
    await click(buttons('Send')[0]!);
    await click(buttons('Reply')[1]!);
    await act(async () => send.done());
    expect(host.querySelector('[data-testid="replying-to"]')?.textContent).toContain('Name c2');
    expect(input().value).toBe('');
  });

  it('choosing and cancelling Reply keep the words in the box', async () => {
    await set(input(), 'Half a thought');
    await click(buttons('Reply')[0]!);
    expect(input().value).toBe('Half a thought');
    await click(buttons('Cancel reply')[0]!);
    expect(input().value).toBe('Half a thought');
  });

  it('words typed in an edit while it is saving stay in the edit box', async () => {
    const save = pending();
    editComment.mockReturnValue(save.promise);
    await click(buttons('Edit comment')[0]!);
    const box = () => host.querySelector('textarea')!;
    await set(box(), 'Better');
    await click(buttons('Save')[0]!);
    await set(box(), 'Better still');
    await act(async () => save.done());
    expect(box().value).toBe('Better still');
  });
});
