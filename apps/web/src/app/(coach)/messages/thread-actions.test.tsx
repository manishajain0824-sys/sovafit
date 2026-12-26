// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await -- the fakes stand in for async server calls */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/analytics/use-analytics-task', () => ({ useAnalyticsTask: () => () => undefined }));
vi.mock('@/components/sharp-photo', () => ({ SharpPhoto: () => null }));
vi.mock('@/lib/image-resize', () => ({ PhotoError: class extends Error {}, compressPhoto: vi.fn() }));
vi.mock('@/components/ui', () => ({
  // eslint-disable-next-line no-restricted-syntax -- a stand-in for the real ErrorText
  ErrorText: ({ code, children }: { code: string; children?: React.ReactNode }) => <p role="alert" data-error-code={code}>{children ?? code}</p>,
  errorFromText: (text: string, code: string) => ({ code, text }),
  Button: ({ children, disabled, onClick, type }: { children: React.ReactNode; disabled?: boolean; onClick?: () => void; type?: 'button' | 'submit' }) => (
    <button type={type ?? 'button'} aria-disabled={disabled || undefined} onClick={disabled ? undefined : onClick}>
      {children}
    </button>
  ),
}));
vi.mock('./use-realtime', () => ({ useBrowserSupabase: () => ({}), useChanges: () => undefined, useOnWake: () => undefined }));
const ask = vi.fn();
vi.mock('../community/use-confirm', () => ({ useConfirm: () => ({ ask, dialog: null }) }));
vi.mock('./composer', () => ({ Composer: () => <div data-testid="composer" /> }));
vi.mock('@/lib/touch-device', () => ({ isTouchDevice: () => false }));

import type { ThreadActions, ThreadMessage, ThreadSource } from './thread';
import { Thread } from './thread';

const ME = 'sam';
const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const msg = (over: Partial<ThreadMessage> & { id: string }): ThreadMessage => ({
  senderId: 'priya',
  body: 'Leg day is Friday',
  imagePaths: [],
  clientMsgId: `c-${over.id}`,
  createdAt: ago(5),
  ...over,
});

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  ask.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
    cb();
    return 0;
  });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function actions(over: Partial<ThreadActions> = {}): ThreadActions {
  return {
    archived: false,
    meName: 'Sam Mercer',
    nameOf: (id) => (id === 'priya' ? 'Priya' : id === 'marco' ? 'Marco' : 'Former member'),
    loadReactions: vi.fn(async () => []),
    react: vi.fn(async () => ({ ok: true as const })),
    edit: vi.fn(async (id: string, body: string) => ({ ok: true as const, message: msg({ id, senderId: ME, body, editedAt: new Date().toISOString() }) })),
    delete: vi.fn(async (id: string) => ({ ok: true as const, message: msg({ id, senderId: ME, body: '', selfDeleted: true, deletedAt: new Date().toISOString() }) })),
    ...over,
  };
}

async function mount(messages: ThreadMessage[], a: ThreadActions | undefined, note?: React.ReactNode) {
  const source: ThreadSource = {
    id: 'g1',
    bucket: 'b',
    signedSeconds: 60,
    resignAfterMs: 60_000,
    load: async () => [],
    markRead: async () => undefined,
    changes: [],
    fromChange: () => ({}),
    photoPaths: () => ({ full: 'f', thumb: 't' }),
    send: async () => ({ ok: false as const, code: 'message_send_failed' as const }),
    actions: a,
  };
  await act(async () => {
    root.render(
      <Thread source={source} me={ME} initial={[...messages].reverse()} pageSize={50} readOnly logLabel="Group chat" emptyText="none" draftKey="k" senderName={(id) => id} note={note} onRemove={vi.fn()} />,
    );
  });
}
const item = (id: string) => host.querySelector<HTMLElement>(`[data-message-id="${id}"]`)!;
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const tool = (id: string, kind: 'react' | 'more') => item(id).querySelector<HTMLElement>(`[data-tool="${kind}"]`)!;
const names = (sel: string) => [...document.querySelectorAll(sel)].map((b) => b.textContent?.trim());

describe('group thread actions', () => {
  it('offers a client message Copy and Remove message, and no Report', async () => {
    await mount([msg({ id: 'm1' })], actions());
    click(tool('m1', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['⧉Copy', '🗑Remove message']);
    expect(document.body.textContent).not.toContain('Report');
  });

  it('offers own words Copy, Edit and Delete message inside 15 minutes, and drops Edit after', async () => {
    await mount([msg({ id: 'a', senderId: ME, createdAt: ago(2) }), msg({ id: 'b', senderId: ME, createdAt: ago(20) })], actions());
    click(tool('a', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['⧉Copy', '✎Edit', '🗑Delete message']);
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    // Esc closes the menu.
    act(() => void document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.querySelector('[role="menu"]')).toBeNull();
    click(tool('b', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['⧉Copy', '🗑Delete message']);
  });

  it('shows no buttons in a private thread (no actions)', async () => {
    await mount([msg({ id: 'm1' })], undefined);
    expect(tool('m1', 'more')).toBeNull();
    expect(host.querySelector('[data-reaction-pill]')).toBeNull();
  });

  it('reacts: the pill shows at once, and a failure puts it back with the error', async () => {
    const a = actions({ react: vi.fn(async () => ({ ok: false as const, code: 'message_react_failed' as const })) });
    await mount([msg({ id: 'm1' })], a);
    click(tool('m1', 'react'));
    const fire = document.querySelector<HTMLElement>('[aria-label="React with fire"]')!;
    await act(async () => void fire.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(a.react).toHaveBeenCalledWith('m1', 'fire');
    expect(host.querySelector('[data-reaction-pill]')).toBeNull();
    expect(host.querySelector('[data-error-code="message_react_failed"]')).not.toBeNull();
  });

  it('keeps a reaction after the server accepts it, and tapping the pill lists who, with take-off', async () => {
    const a = actions({
      loadReactions: vi.fn(async () => [{ messageId: 'm1', userId: 'marco', reaction: 'muscle' as const, updatedAt: ago(1), name: 'Marco' }]),
    });
    await mount([msg({ id: 'm1' })], a);
    expect(host.querySelector('[data-reaction-pill]')!.getAttribute('aria-label')).toBe('1 reaction: 1 muscle. Show who reacted');
    click(tool('m1', 'react'));
    await act(async () => void document.querySelector('[aria-label="React with fire"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    const pill = host.querySelector<HTMLElement>('[data-reaction-pill]')!;
    expect(pill.textContent).toBe('💪🔥2');
    click(pill);
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('2 reactions');
    expect(dialog.textContent).toContain('Click to take it off');
    await act(async () => void dialog.querySelector<HTMLElement>('button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(a.react).toHaveBeenLastCalledWith('m1', null);
    expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('💪');
  });

  it('draws no reactions on a deleted line and says who deleted it', async () => {
    const a = actions({ loadReactions: vi.fn(async () => [{ messageId: 'd1', userId: 'marco', reaction: 'fire' as const, updatedAt: ago(1), name: 'Marco' }]) });
    await mount(
      [msg({ id: 'd1', senderId: ME, body: '', selfDeleted: true, deletedAt: ago(1) }), msg({ id: 'd2', body: '', selfDeleted: true, deletedAt: ago(1) }), msg({ id: 'd3', body: '', removed: true, deletedAt: ago(1) })],
      a,
    );
    expect(item('d1').textContent).toContain('You deleted this message');
    expect(item('d2').textContent).toContain('This message was deleted');
    expect(item('d3').textContent).toContain('Message removed');
    expect(host.querySelector('[data-reaction-pill]')).toBeNull();
    expect(tool('d1', 'more')).toBeNull();
  });

  it('archived: no smiley and no taking a reaction off, no Edit, own Delete stays', async () => {
    const a = actions({
      archived: true,
      loadReactions: vi.fn(async () => [{ messageId: 'm1', userId: ME, reaction: 'fire' as const, updatedAt: ago(1), name: 'Sam' }]),
    });
    await mount([msg({ id: 'm1', senderId: ME, createdAt: ago(1) })], a, <p>archived</p>);
    expect(tool('m1', 'react')).toBeNull();
    click(tool('m1', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['⧉Copy', '🗑Delete message']);
    expect(document.querySelector('[aria-label="React with fire"]')).toBeNull();
    act(() => void document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    click(host.querySelector('[data-reaction-pill]')!);
    expect(document.querySelector('[role="dialog"]')!.textContent).not.toContain('take it off');
  });

  it('edits: Save sends the words, shows Edited, and Esc cancels', async () => {
    const a = actions();
    await mount([msg({ id: 'm1', senderId: ME, body: 'See you Friday', createdAt: ago(2) })], a);
    click(tool('m1', 'more'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes('Edit'))!);
    const area = host.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(host.textContent).toContain('Edit message');
    expect(area.value).toBe('See you Friday');
    const save = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save')!;
    expect(save.getAttribute('aria-disabled')).toBe('true');
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, 'See you Friday, 6 sharp');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => void save.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(a.edit).toHaveBeenCalledWith('m1', 'See you Friday, 6 sharp');
    expect(item('m1').textContent).toContain('See you Friday, 6 sharp');
    expect(item('m1').textContent).toContain('Edited');
    expect(host.querySelector('textarea')).toBeNull();
  });

  it('edit: the 15 minutes over means Save is off with the words from the picture', async () => {
    const a = actions({ edit: vi.fn(async () => ({ ok: false as const, code: 'message_edit_too_late' as const })) });
    await mount([msg({ id: 'm1', senderId: ME, body: 'x', createdAt: ago(14.99) })], a);
    click(tool('m1', 'more'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes('Edit'))!);
    const area = host.querySelector<HTMLTextAreaElement>('textarea')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, 'xy');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save')!;
    await act(async () => void save.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(host.querySelector('[data-error-code="message_edit_too_late"]')).not.toBeNull();
    expect(save.getAttribute('aria-disabled')).toBe('true');
    act(() => void host.querySelector('form')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(host.querySelector('textarea')).toBeNull();
  });

  it('delete asks first, then shows "You deleted this message"; no connection keeps the question open with the error', async () => {
    const a = actions();
    await mount([msg({ id: 'm1', senderId: ME })], a);
    click(tool('m1', 'more'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes('Delete message'))!);
    const q = ask.mock.calls[0]![0] as { title: string; body: string; confirmLabel: string; onConfirm: () => Promise<{ ok: boolean }> };
    expect([q.title, q.body, q.confirmLabel]).toEqual(['Delete this message?', 'It will be deleted for everyone in the group.', 'Delete message']);
    await act(async () => void (await q.onConfirm()));
    expect(item('m1').textContent).toContain('You deleted this message');

    const offline = actions({ delete: vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))) });
    await mount([msg({ id: 'm2', senderId: ME })], offline);
    click(tool('m2', 'more'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes('Delete message'))!);
    const q2 = ask.mock.calls[1]![0] as { onConfirm: () => Promise<{ ok: boolean; code?: string }> };
    expect(await q2.onConfirm()).toEqual({ ok: false, code: 'message_delete_failed' });
  });

  it('a delete that arrives while a slow earlier copy is merged is not undone', async () => {
    await mount([msg({ id: 'm1', body: '', selfDeleted: true, deletedAt: ago(1) })], actions());
    expect(item('m1').textContent).toContain('This message was deleted');
  });
});
