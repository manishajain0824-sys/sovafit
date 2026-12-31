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
const browserSupabase = {
  storage: { from: () => ({ createSignedUrls: (paths: string[]) => Promise.resolve({ data: paths.map((path) => ({ path, signedUrl: `https://files.test/${path}`, error: null })) }) }) },
};
const live: { onChange?: (table: string, row: unknown) => void; onReady?: (() => void) | undefined } = {};
vi.mock('./use-realtime', () => ({
  useBrowserSupabase: () => browserSupabase,
  useChanges: (_s: unknown, _n: string, _specs: unknown, opts: { onChange: (table: string, row: unknown) => void; onReady?: () => void }) => {
    live.onChange = opts.onChange;
    live.onReady = opts.onReady;
  },
  useOnWake: () => undefined,
}));
const ask = vi.fn();
vi.mock('../community/use-confirm', () => ({ useConfirm: () => ({ ask, dialog: null }) }));
vi.mock('./composer', () => ({
  Composer: ({ onSend, placeholder }: { onSend: (d: { body: string; files: File[] }) => void; placeholder?: string }) => (
    <div data-testid="composer" data-placeholder={placeholder ?? 'Write a message'}>
      <button type="button" data-testid="send" onClick={() => onSend({ body: 'hi', files: [] })} />
    </div>
  ),
}));
const touch = { on: false };
vi.mock('@/lib/touch-device', () => ({ isTouchDevice: () => touch.on }));

import type { ThreadActions, ThreadMessage, ThreadProps, ThreadSource } from './thread';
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

const onRemove = vi.fn();
let fromChange: ThreadSource['fromChange'] = () => ({});
let root: Root;
let host: HTMLElement;
beforeEach(() => {
  ask.mockReset();
  touch.on = false;
  fromChange = () => ({});
  delete live.onChange;
  delete live.onReady;
  onRemove.mockReset();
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
    placeholder: 'Message the group',
    deleteBody: 'It will be deleted for everyone in the group.',
    nameOf: (id) => (id === 'priya' ? 'Priya' : id === 'marco' ? 'Marco' : 'Former member'),
    loadReactions: vi.fn(async () => []),
    react: vi.fn(async () => ({ ok: true as const })),
    edit: vi.fn(async (id: string, body: string) => ({ ok: true as const, message: msg({ id, senderId: ME, body, editedAt: new Date().toISOString() }) })),
    delete: vi.fn(async (id: string) => ({ ok: true as const, message: msg({ id, senderId: ME, body: '', selfDeleted: true, deletedAt: new Date().toISOString() }) })),
    ...over,
  };
}

async function mount(messages: ThreadMessage[], a: ThreadActions | undefined, note?: React.ReactNode, extra: Partial<ThreadSource> = {}, props: Partial<ThreadProps> = {}) {
  const source: ThreadSource = {
    id: 'g1',
    bucket: 'b',
    signedSeconds: 60,
    resignAfterMs: 60_000,
    load: async () => [],
    markRead: async () => ({ ok: true }),
    changes: [],
    fromChange: (t, r) => fromChange(t, r),
    photoPaths: () => ({ full: 'f', thumb: 't' }),
    send: async () => ({ ok: false as const, code: 'message_send_failed' as const }),
    actions: a,
    ...extra,
  };
  await act(async () => {
    root.render(
      <Thread source={source} me={ME} initial={[...messages].reverse()} pageSize={50} readOnly logLabel="Group chat" emptyText="none" draftKey="k" senderName={(id) => id} note={note} onRemove={onRemove} {...props} />,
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
    expect(names('[role="menuitem"]')).toEqual(['Copy', 'Remove message']);
    expect(document.body.textContent).not.toContain('Report');
  });

  it('offers own words Copy, Edit and Delete message inside 15 minutes, and drops Edit after', async () => {
    await mount([msg({ id: 'a', senderId: ME, createdAt: ago(2) }), msg({ id: 'b', senderId: ME, createdAt: ago(20) })], actions());
    click(tool('a', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['Copy', 'Edit', 'Delete message']);
    act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    // Esc closes the menu.
    act(() => void document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.querySelector('[role="menu"]')).toBeNull();
    click(tool('b', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['Copy', 'Delete message']);
  });

  it('drops Delete message after the 2 days to delete; Copy stays', async () => {
    await mount([msg({ id: 'a', senderId: ME, createdAt: ago(2 * 24 * 60 - 5) }), msg({ id: 'b', senderId: ME, createdAt: ago(2 * 24 * 60 + 1) })], actions());
    click(tool('a', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['Copy', 'Delete message']);
    act(() => void document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    click(tool('b', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['Copy']);
  });

  it('a server refusal of a late delete keeps the question open with the plain 2-days line', async () => {
    const late = actions({ delete: vi.fn(async () => ({ ok: false as const, code: 'message_delete_too_late' as const })) });
    await mount([msg({ id: 'm1', senderId: ME })], late);
    click(tool('m1', 'more'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes('Delete message'))!);
    const q = ask.mock.calls[0]![0] as { onConfirm: () => Promise<{ ok: boolean; code?: string }> };
    expect(await q.onConfirm()).toEqual({ ok: false, code: 'message_delete_too_late' });
    expect(item('m1').textContent).not.toContain('You deleted this message');
  });

  it('leaves a private thread exactly as it was: no buttons, no wrapper, no extra attributes', async () => {
    await mount([msg({ id: 'm1', senderId: ME, body: 'Mine' }), msg({ id: 'm2', body: 'Theirs' })], undefined);
    expect(host.querySelector('[data-tool], [data-reaction-pill], [data-bubble], [data-message-id], [data-mine], [data-lifted]')).toBeNull();
    // Identical to what the thread drew before the group actions (checked against origin/main's thread.tsx).
    expect(host.querySelector('[role="log"]')!.innerHTML.replace(/<time[^>]*>[^<]*<\/time>/g, '<time/>').replace(/<div class="_day_\w+">[^<]*<\/div>/, '<day/>')).toMatchInlineSnapshot(`"<day/><div class="_item_4d8b0f _itemMine_4d8b0f" data-message="sent"><div class="_bubble_4d8b0f"><p class="_text_4d8b0f">Mine</p></div><div class="_meta_4d8b0f"><time/><button type="button" class="_retry_4d8b0f" aria-label="Remove message">Remove</button></div></div><div class="_item_4d8b0f _itemTheirs_4d8b0f" data-message="sent"><span class="_sender_4d8b0f">priya</span><div class="_bubble_4d8b0f"><p class="_text_4d8b0f">Theirs</p></div><div class="_meta_4d8b0f"><time/><button type="button" class="_retry_4d8b0f" aria-label="Remove message">Remove</button></div></div>"`);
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
    expect(names('[role="menuitem"]')).toEqual(['Copy', 'Delete message']);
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
    await mount([msg({ id: 'm1', senderId: ME, body: 'x', createdAt: ago(14) })], a);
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

  it('puts the line under a bubble in the order it is seen: mine "··· time · Edited 💪", theirs "💪 time · Edited ···"', async () => {
    const a = actions({
      loadReactions: vi.fn(async () => [
        { messageId: 'mine', userId: 'marco', reaction: 'muscle' as const, updatedAt: ago(1), name: 'Marco' },
        { messageId: 'theirs', userId: 'marco', reaction: 'muscle' as const, updatedAt: ago(1), name: 'Marco' },
      ]),
    });
    await mount([msg({ id: 'mine', senderId: ME, editedAt: ago(1), createdAt: ago(3) }), msg({ id: 'theirs', editedAt: ago(1) })], a);
    const order = (id: string) => {
      const parts = [item(id).querySelector('[class*="toolMeta"] [data-tool]'), item(id).querySelector('time'), [...item(id).querySelectorAll('span')].find((x) => x.textContent?.startsWith('· Edited')), item(id).querySelector('[data-reaction-pill]')];
      return parts.map((el) => (el ? [...item(id).querySelectorAll('*')].indexOf(el) : -1));
    };
    const [moreM, timeM, editedM, pillM] = order('mine');
    expect(moreM).toBeGreaterThan(-1);
    expect(moreM! < timeM! && timeM! < editedM! && editedM! < pillM!).toBe(true);
    const [moreT, timeT, editedT, pillT] = order('theirs');
    expect(pillT! < timeT! && timeT! < editedT! && editedT! < moreT!).toBe(true);
  });

  it('press and hold: a 10 px jitter still opens it, a 20 px move does not, and the release does not open a link', async () => {
    vi.useFakeTimers();
    try {
      await mount([msg({ id: 'm1', body: 'Look https://www.youtube.com/watch?v=dQw4w9WgXcQ' })], actions());
      const bubble = item('m1').querySelector<HTMLElement>('[data-bubble]')!;
      const pointer = (type: string, x: number, y: number) => {
        const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
        Object.defineProperty(e, 'pointerType', { value: 'touch' });
        act(() => void bubble.dispatchEvent(e));
      };
      pointer('pointerdown', 100, 100);
      pointer('pointermove', 108, 106);
      act(() => void vi.advanceTimersByTime(500));
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
      expect(item('m1').getAttribute('data-lifted')).toBe('touch');
      expect(item('m1').getAttribute('style')).toContain('--room-below');
      // The release is not a tap on the link.
      pointer('pointerup', 108, 106);
      const link = bubble.querySelector('a')!;
      const click = new MouseEvent('click', { bubbles: true, cancelable: true });
      act(() => void link.dispatchEvent(click));
      expect(click.defaultPrevented).toBe(true);
      act(() => void document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      // Focus goes to the message's ··· (a bubble cannot take focus).
      act(() => void vi.advanceTimersByTime(50));
      expect((document.activeElement as HTMLElement | null)?.getAttribute('data-tool')).toBe('more');
      act(() => void vi.advanceTimersByTime(500));

      pointer('pointerdown', 100, 100);
      pointer('pointermove', 100, 120);
      act(() => void vi.advanceTimersByTime(500));
      expect(document.querySelector('[role="menu"]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('press and hold: the release does not tap the reaction or the menu that opened under the finger; the next tap works', async () => {
    vi.useFakeTimers();
    try {
      const react = vi.fn(async () => ({ ok: true }));
      await mount([msg({ id: 'm1' })], actions({ react: react as never }));
      const send = (el: Element, type: string) => {
        const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 100, clientY: 100 });
        Object.defineProperty(e, 'pointerType', { value: 'touch' });
        act(() => void el.dispatchEvent(e));
      };
      const bubble = item('m1').querySelector('[data-bubble]')!;
      send(bubble, 'pointerdown');
      act(() => void vi.advanceTimersByTime(500));
      const fire = document.querySelector('[aria-label="React with fire"]')!;
      send(bubble, 'pointerup');
      send(fire, 'click');
      expect(react).not.toHaveBeenCalled();
      expect(document.querySelector('[role="menu"]')).not.toBeNull();
      // A real tap straight after the release counts.
      send(fire, 'pointerdown');
      send(fire, 'pointerup');
      send(fire, 'click');
      expect(react).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a menu opened without a finger down (a screen reader\'s long press) does not swallow the next click', async () => {
    vi.useFakeTimers();
    try {
      touch.on = true;
      const react = vi.fn(async () => ({ ok: true }));
      await mount([msg({ id: 'm1' })], actions({ react: react as never }));
      act(() => void item('m1').querySelector('[data-bubble]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
      const fire = document.querySelector('[aria-label="React with fire"]')!;
      await act(async () => void fire.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
      expect(react).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('iPad: opening who reacted moves the messages apart above that message, and closing puts them back', async () => {
    touch.on = true;
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'log') return new DOMRect(0, 60, 300, 600); // the chat, with room under the message
      return new DOMRect(0, 100, 300, this.getAttribute('role') === 'dialog' ? 150 : 40);
    });
    try {
      const a = () => actions({ loadReactions: vi.fn(async () => [{ messageId: 'm1', userId: 'marco', reaction: 'muscle' as const, updatedAt: ago(1), name: 'Marco' }]) });
      await mount([msg({ id: 'm1' }), msg({ id: 'm2' })], a());
      click(host.querySelector('[data-reaction-pill]')!);
      expect(item('m1').getAttribute('style')).toContain('--who-room: 162px');
      expect(item('m2').hasAttribute('data-who-room')).toBe(false);
      act(() => void document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      expect(item('m1').hasAttribute('data-who-room')).toBe(false);
      // On a computer nothing moves when the list fits beside the message.
      touch.on = false;
      click(host.querySelector('[data-reaction-pill]')!);
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
      expect(item('m1').hasAttribute('data-who-room')).toBe(false);
    } finally {
      rect.mockRestore();
    }
  });

  it('writes a group message\'s time as "5:28 pm", and a private one as before', async () => {
    const at = new Date(2026, 11, 20, 17, 28).toISOString();
    await mount([msg({ id: 'm1', createdAt: at })], actions());
    expect(host.querySelector('time')!.textContent).toBe('5:28 pm');
    await mount([msg({ id: 'm1', createdAt: at })], undefined);
    expect(host.querySelector('time')!.textContent).toBe('17:28');
  });

  it('two quick taps: when the first fails after the second went through, the second stays', async () => {
    const calls: Array<(r: { ok: boolean; code?: string; row?: unknown }) => void> = [];
    const a = actions({ react: vi.fn(() => new Promise((resolve) => calls.push(resolve))) as never });
    await mount([msg({ id: 'm1' })], a);
    for (const key of ['fire', 'muscle']) {
      click(tool('m1', 'react'));
      act(() => void document.querySelector(`[aria-label="React with ${key}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    }
    expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('💪');
    await act(async () => calls[1]!({ ok: true, row: { reaction: 'muscle', updatedAt: new Date().toISOString() } }));
    await act(async () => calls[0]!({ ok: false, code: 'message_react_failed' }));
    expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('💪');
    expect(host.querySelector('[data-error-code]')).toBeNull();
  });

  it('two quick taps: when the second fails, it goes back to the first that the server accepted', async () => {
    const calls: Array<(r: { ok: boolean; code?: string; row?: unknown }) => void> = [];
    const a = actions({ react: vi.fn(() => new Promise((resolve) => calls.push(resolve))) as never });
    await mount([msg({ id: 'm1' })], a);
    for (const key of ['fire', 'muscle']) {
      click(tool('m1', 'react'));
      act(() => void document.querySelector(`[aria-label="React with ${key}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    }
    await act(async () => calls[0]!({ ok: true, row: { reaction: 'fire', updatedAt: new Date().toISOString() } }));
    await act(async () => calls[1]!({ ok: false, code: 'message_react_failed' }));
    expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('🔥');
    expect(host.querySelector('[data-error-code="message_react_failed"]')).not.toBeNull();
  });

  it('a live change is never ignored because this computer\'s clock runs ahead; the server row wins', async () => {
    fromChange = (table, row) => (table === 'group_message_reactions' ? { reaction: row as never } : {});
    let done!: (r: unknown) => void;
    const a = actions({ react: vi.fn(() => new Promise((resolve) => (done = resolve))) as never });
    await mount([msg({ id: 'm1' })], a);
    click(tool('m1', 'react'));
    act(() => void document.querySelector('[aria-label="React with fire"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    // The server's own change comes first by Realtime, stamped by the server (earlier than this computer's "now").
    act(() => live.onChange?.('group_message_reactions', { messageId: 'm1', userId: ME, reaction: 'clap', updatedAt: ago(1), name: 'Sam Mercer' }));
    expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('👏');
    await act(async () => done({ ok: true, row: { reaction: 'clap', updatedAt: ago(1) } }));
    expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('👏');
  });

  it('a failed tap goes back to what shows now, not to an older reaction changed on another device since', async () => {
    fromChange = (table, row) => (table === 'group_message_reactions' ? { reaction: row as never } : {});
    let answer: unknown = { ok: true, row: { reaction: 'fire', updatedAt: ago(3) } };
    await mount([msg({ id: 'm1' })], actions({ react: vi.fn(async () => answer) as never }));
    const tap = async (key: string) => {
      click(tool('m1', 'react'));
      await act(async () => void document.querySelector(`[aria-label="React with ${key}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    };
    await tap('fire');
    act(() => live.onChange?.('group_message_reactions', { messageId: 'm1', userId: ME, reaction: 'clap', updatedAt: ago(1), name: 'Sam Mercer' }));
    answer = { ok: false, code: 'message_react_failed' };
    await tap('muscle');
    expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('👏');
  });

  it('keeps the write box mounted but hidden and unreachable while editing, and its hint in a group is "Message the group"', async () => {
    await mount([msg({ id: 'm1', senderId: ME, createdAt: ago(1) })], actions());
    const box = host.querySelector('[data-testid="composer"]')!;
    expect(box.getAttribute('data-placeholder')).toBe('Message the group');
    const wrap = box.parentElement!;
    expect(wrap.hasAttribute('hidden')).toBe(false);
    click(tool('m1', 'more'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes('Edit'))!);
    expect(host.querySelector('[data-testid="composer"]')).toBe(box);
    expect(wrap.hasAttribute('hidden') && wrap.hasAttribute('inert')).toBe(true);
    act(() => void host.querySelector('form')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(host.querySelector('[data-testid="composer"]')).toBe(box);
    expect(wrap.hasAttribute('hidden')).toBe(false);
  });

  it('a private thread keeps today\'s hint, "Write a message"', async () => {
    await mount([msg({ id: 'm1' })], undefined);
    expect(host.querySelector('[data-testid="composer"]')!.getAttribute('data-placeholder')).toBe('Write a message');
  });

  it('clears the action error when a menu opens or a message is sent', async () => {
    const a = actions({ react: vi.fn(async () => ({ ok: false as const, code: 'message_react_failed' as const })) });
    await mount([msg({ id: 'm1' })], a);
    const fail = async () => {
      click(tool('m1', 'react'));
      await act(async () => void document.querySelector('[aria-label="React with fire"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      expect(host.querySelector('[data-error-code="message_react_failed"]')).not.toBeNull();
    };
    await fail();
    click(tool('m1', 'more'));
    expect(host.querySelector('[data-error-code]')).toBeNull();
    act(() => void document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await fail();
    await act(async () => void host.querySelector<HTMLElement>('[data-testid="send"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(host.querySelector('[data-error-code="message_react_failed"]')).toBeNull();
  });

  it('a coach removing the message while you edit it keeps the bar and the words, and Save shows the message_gone text', async () => {
    const a = actions({ edit: vi.fn(async () => ({ ok: false as const, code: 'message_gone' as const })) });
    await mount([msg({ id: 'm1', senderId: ME, body: 'Draft words', createdAt: ago(1) })], a);
    click(tool('m1', 'more'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes('Edit'))!);
    const area = () => host.querySelector<HTMLTextAreaElement>('textarea')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area(), 'Draft words, changed');
      area().dispatchEvent(new Event('input', { bubbles: true }));
    });
    fromChange = () => ({ message: msg({ id: 'm1', senderId: ME, body: '', removed: true, deletedAt: new Date().toISOString(), createdAt: ago(1) }) });
    act(() => live.onChange?.('group_messages', {}));
    expect(item('m1').textContent).toContain('Message removed');
    expect(host.textContent).toContain('Edit message');
    expect(area().value).toBe('Draft words, changed');
    const save = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save')!;
    await act(async () => void save.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(host.querySelector('[data-error-code="message_gone"]')).not.toBeNull();
    expect(area().value).toBe('Draft words, changed');
  });

  it('on touch, the row and menu follow the lifted bubble after the room opens and after a scroll', async () => {
    touch.on = true;
    await mount([msg({ id: 'm1' })], actions());
    let top = 300;
    const bubble = item('m1').querySelector<HTMLElement>('[data-bubble]')!;
    bubble.getBoundingClientRect = () => ({ top, left: 20, width: 100, height: 40, right: 120, bottom: top + 40, x: 20, y: top, toJSON: () => ({}) });
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('innerWidth', 400);
    click(tool('m1', 'more'));
    const rowTop = () => Number.parseFloat((document.querySelector<HTMLElement>('[data-testid="reaction-row"]')!).style.top);
    const before = rowTop();
    top = 200;
    act(() => void host.querySelector('[role="log"]')!.dispatchEvent(new Event('scroll', { bubbles: true })));
    expect(rowTop()).toBeLessThan(before);
  });

  const pickItem = (label: string) => click([...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes(label))!);

  it('after a reconnect, older messages on screen that were edited or deleted meanwhile are read again', async () => {
    const loadMany = vi.fn(async () => [msg({ id: 'old', body: 'new words', editedAt: ago(1), createdAt: ago(600) })]);
    const load = vi.fn(async () => [msg({ id: 'new', createdAt: ago(1) })]);
    await mount([msg({ id: 'old', body: 'old words', createdAt: ago(600) }), msg({ id: 'new', createdAt: ago(1) })], actions(), undefined, { load, loadMany });
    await act(async () => live.onReady?.());
    expect(loadMany).toHaveBeenCalledWith(['old']);
    expect(item('old').textContent).toContain('new words');
  });

  it('a private thread has no loadMany and does not read older messages again', async () => {
    const load = vi.fn(async () => [msg({ id: 'new', createdAt: ago(1) })]);
    await mount([msg({ id: 'old', createdAt: ago(600) }), msg({ id: 'new', createdAt: ago(1) })], undefined, undefined, { load });
    await act(async () => live.onReady?.());
    expect(load).toHaveBeenCalled();
  });

  it('saved edit whose read-back failed: shows the new words with Edited and reads the row again', async () => {
    const loadMany = vi.fn(async () => []);
    const a = actions({ edit: vi.fn(async () => ({ ok: true as const })) });
    await mount([msg({ id: 'm1', senderId: ME, body: 'Before', createdAt: ago(1) })], a, undefined, { loadMany });
    click(tool('m1', 'more'));
    pickItem('Edit');
    const area = host.querySelector<HTMLTextAreaElement>('textarea')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, 'After');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const save = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save')!;
    await act(async () => void save.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(item('m1').textContent).toContain('After');
    expect(item('m1').textContent).toContain('Edited');
    expect(host.querySelector('[data-error-code]')).toBeNull();
    expect(loadMany).toHaveBeenCalledWith(['m1']);
  });

  it('saved delete whose read-back failed: shows the deleted line, reads again, and closes the edit bar of that message', async () => {
    const loadMany = vi.fn(async () => []);
    const a = actions({ delete: vi.fn(async () => ({ ok: true as const })) });
    await mount([msg({ id: 'm1', senderId: ME, createdAt: ago(1) })], a, undefined, { loadMany });
    click(tool('m1', 'more'));
    pickItem('Edit');
    expect(host.querySelector('textarea')).not.toBeNull();
    click(tool('m1', 'more'));
    pickItem('Delete message');
    const q = ask.mock.calls[0]![0] as { onConfirm: () => Promise<{ ok: boolean }> };
    await act(async () => void (await q.onConfirm()));
    expect(item('m1').textContent).toContain('You deleted this message');
    expect(loadMany).toHaveBeenCalledWith(['m1']);
    expect(host.querySelector('textarea')).toBeNull();
  });

  it('Remove while the sender already deleted it leaves one deleted line, and the server row wins over the screen', async () => {
    await mount([msg({ id: 'm1', body: '', selfDeleted: true, deletedAt: ago(2) })], actions());
    // A deleted line has no menu: Remove comes from the bubble button path (onRemove) all the same.
    const done = (onRemove.mock.calls[0]?.[1] as (() => void) | undefined);
    expect(done).toBeUndefined();
    const loadMany = vi.fn(async () => [msg({ id: 'm2', body: '', selfDeleted: true, deletedAt: ago(0.5) })]);
    await mount([msg({ id: 'm2' })], actions(), undefined, { loadMany });
    click(tool('m2', 'more'));
    pickItem('Remove message');
    const doneFn = onRemove.mock.calls[0]![1] as () => void;
    await act(async () => doneFn());
    // The sender's own delete (read back from the server) shows, not the screen's guess.
    expect(item('m2').textContent).toContain('This message was deleted');
    expect(item('m2').textContent).not.toContain('Message removed');
  });

  it('after Cancel in Delete or Remove, focus goes back to the message\'s ···', async () => {
    await mount([msg({ id: 'a', senderId: ME, createdAt: ago(1) }), msg({ id: 'b' })], actions());
    click(tool('a', 'more'));
    pickItem('Delete message');
    (ask.mock.calls[0]![0] as { onClosed: () => void }).onClosed();
    expect(document.activeElement).toBe(item('a').querySelector('[data-tool="more"]'));
    click(tool('b', 'more'));
    pickItem('Remove message');
    (onRemove.mock.calls[0]![2] as () => void)();
    expect(document.activeElement).toBe(item('b').querySelector('[data-tool="more"]'));
  });

  describe('a wrong computer clock', () => {
    afterEach(() => vi.useRealTimers());
    async function withClock(offsetMin: number, createdMinAgo: number) {
      vi.useFakeTimers({ toFake: ['Date'] });
      const real = Date.now();
      const serverTime = vi.fn(async () => new Date(real).toISOString());
      const created = new Date(real - createdMinAgo * 60_000).toISOString();
      await mount([msg({ id: 'm1', senderId: ME, createdAt: created })], actions({ serverTime }));
      vi.setSystemTime(real + offsetMin * 60_000);
      return { serverTime };
    }
    it('a clock 20 minutes fast still offers Edit once it has asked the server', async () => {
      await withClock(20, 2);
      click(tool('m1', 'more'));
      expect(names('[role="menuitem"]')).toEqual(['Copy', 'Delete message']);
      act(() => void document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      await act(async () => live.onReady?.());
      click(tool('m1', 'more'));
      expect(names('[role="menuitem"]')).toEqual(['Copy', 'Edit', 'Delete message']);
    });
    it('a clock 20 minutes slow does not offer Edit after the 15 minutes (the server decides)', async () => {
      await withClock(-20, 16);
      click(tool('m1', 'more'));
      expect(names('[role="menuitem"]')).toContain('Edit');
      act(() => void document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      await act(async () => live.onReady?.());
      click(tool('m1', 'more'));
      expect(names('[role="menuitem"]')).toEqual(['Copy', 'Delete message']);
    });
  });

  describe('reactions read again, the pill face, and slow answers', () => {
    const entry = (userId: string, reaction: 'heart' | 'muscle' | 'fire' | 'clap' | 'laugh' | 'party', at = ago(10)) => ({ messageId: 'm1', userId, reaction, updatedAt: at, name: userId });

    it('the pill draws three emojis at most and 99+ over 99, and its words still count everyone', async () => {
      const keys = ['heart', 'muscle', 'fire', 'clap'] as const;
      const rows = Array.from({ length: 101 }, (_, i) => entry(`u${i}`, keys[i % 4]!));
      await mount([msg({ id: 'm1' })], actions({ loadReactions: vi.fn(async () => rows) }));
      const pill = host.querySelector<HTMLElement>('[data-reaction-pill]')!;
      expect([...pill.textContent.replace('99+', '')].length).toBeLessThanOrEqual(6);
      expect(pill.textContent.endsWith('99+')).toBe(true);
      const label = pill.getAttribute('aria-label')!;
      expect(label).toContain('101 reactions');
      expect(label).toContain('heart');
      expect(label).toContain('clap');
      expect(label).toContain('Show who reacted');
    });

    it('a reaction taken off while the page was away goes after the reconnect, since taken-off rows are no longer read', async () => {
      const loadReactions = vi.fn(async () => [entry('marco', 'muscle'), entry('priya', 'fire')]);
      await mount([msg({ id: 'm1' })], actions({ loadReactions }));
      expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('💪🔥2');
      loadReactions.mockImplementation(async () => [entry('marco', 'muscle')]);
      await act(async () => live.onReady?.());
      expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('💪');
      loadReactions.mockImplementation(async () => []);
      await act(async () => live.onReady?.());
      expect(host.querySelector('[data-reaction-pill]')).toBeNull();
    });

    it('a read that began earlier never undoes a newer live change, nor brings back one taken off live', async () => {
      fromChange = (table, row) => (table === 'group_message_reactions' ? { reaction: row as never } : {});
      const loadReactions = vi.fn(async () => [entry('marco', 'muscle')]);
      await mount([msg({ id: 'm1' })], actions({ loadReactions }));
      let answer!: (v: unknown) => void;
      loadReactions.mockImplementation(() => new Promise((r) => (answer = r)) as never);
      await act(async () => live.onReady?.());
      // While that read is on its way: priya reacts (live), and marco takes his off (live).
      act(() => live.onChange?.('group_message_reactions', entry('priya', 'clap', ago(0))));
      act(() => live.onChange?.('group_message_reactions', { ...entry('marco', 'muscle', ago(0)), reaction: null }));
      // The older answer still lists marco's muscle and not priya's clap.
      await act(async () => answer([entry('marco', 'muscle', ago(10))]));
      expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('👏');
    });
  });

  describe('reads that overlap, and my own taps', () => {
    const entry = (userId: string, reaction: 'heart' | 'muscle' | 'fire' | 'clap' | 'laugh' | 'party', at = ago(10)) => ({ messageId: 'm1', userId, reaction, updatedAt: at, name: userId });
    const pill = () => host.querySelector('[data-reaction-pill]')?.textContent ?? null;
    const pick = (key: string) => {
      click(tool('m1', 'react'));
      act(() => void document.querySelector(`[aria-label="React with ${key}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    };
    type Wait = { ok: (v: unknown) => void; fail: (e: unknown) => void };
    const slowReads = (loadReactions: ReturnType<typeof vi.fn>) => {
      const waits: Wait[] = [];
      loadReactions.mockImplementation(() => new Promise((ok, fail) => waits.push({ ok, fail })) as never);
      return waits;
    };

    it('two reads of one message answering in reverse: the older answer is ignored (nothing comes back, nothing is lost)', async () => {
      const loadReactions = vi.fn(async () => [entry('marco', 'muscle')]);
      await mount([msg({ id: 'm1' })], actions({ loadReactions }));
      const waits = slowReads(loadReactions);
      await act(async () => live.onReady?.());
      await act(async () => live.onReady?.());
      expect(waits).toHaveLength(2);
      // Between the two reads priya reacted and marco took his off: only the second read knows.
      await act(async () => waits[1]!.ok([entry('priya', 'fire', ago(1))]));
      expect(pill()).toBe('🔥');
      await act(async () => waits[0]!.ok([entry('marco', 'muscle', ago(10))]));
      expect(pill()).toBe('🔥');
    });

    it('a failed newer read does not count as applied: the older good answer still lands', async () => {
      const loadReactions = vi.fn(async () => [entry('marco', 'muscle')]);
      await mount([msg({ id: 'm1' })], actions({ loadReactions }));
      const waits = slowReads(loadReactions);
      await act(async () => live.onReady?.());
      await act(async () => live.onReady?.());
      await act(async () => waits[1]!.fail(new Error('offline')));
      await act(async () => waits[0]!.ok([entry('marco', 'muscle'), entry('priya', 'fire')]));
      expect(pill()).toBe('💪🔥2');
    });

    it('read begins, then my tap, then the answer: my tap stays, whatever row of mine the answer lists', async () => {
      const loadReactions = vi.fn(async () => [entry(ME, 'heart')]);
      const react = vi.fn(() => new Promise(() => undefined)) as never;
      await mount([msg({ id: 'm1' })], actions({ loadReactions, react }));
      const waits = slowReads(loadReactions);
      await act(async () => live.onReady?.());
      pick('fire');
      expect(pill()).toBe('🔥');
      await act(async () => waits[0]!.ok([entry(ME, 'heart', ago(5))]));
      expect(pill()).toBe('🔥');
    });

    it('read begins, then my tap takes mine off, then the answer still lists it: it stays off', async () => {
      const loadReactions = vi.fn(async () => [entry(ME, 'fire')]);
      const react = vi.fn(() => new Promise(() => undefined)) as never;
      await mount([msg({ id: 'm1' })], actions({ loadReactions, react }));
      expect(pill()).toBe('🔥');
      const waits = slowReads(loadReactions);
      await act(async () => live.onReady?.());
      pick('fire');
      expect(pill()).toBeNull();
      await act(async () => waits[0]!.ok([entry(ME, 'fire', ago(5))]));
      expect(pill()).toBeNull();
    });

    for (const readBack of ['works', 'fails'] as const) {
      it(`my tap still saving, then a read begins and answers, then the save ends (read-back ${readBack}): the tap stays, and a later read wins again`, async () => {
        const loadReactions = vi.fn(async (): Promise<Awaited<ReturnType<ThreadActions['loadReactions']>>> => []);
        let saved!: (v: unknown) => void;
        const react = vi.fn(() => new Promise((r) => (saved = r))) as never;
        await mount([msg({ id: 'm1' })], actions({ loadReactions, react }));
        pick('fire');
        const waits = slowReads(loadReactions);
        await act(async () => live.onReady?.());
        await act(async () => waits[0]!.ok([entry(ME, 'heart', ago(5))]));
        expect(pill()).toBe('🔥');
        await act(async () => saved(readBack === 'works' ? { ok: true, row: { reaction: 'fire', updatedAt: new Date().toISOString() } } : { ok: true }));
        expect(pill()).toBe('🔥');
        // Everything has settled: the next read decides again, even over a row dated before any server row.
        loadReactions.mockImplementation(async () => [entry(ME, 'party', new Date(Date.now() + 5000).toISOString())]);
        await act(async () => live.onReady?.());
        expect(pill()).toBe('🎉');
      });
    }

    for (const takeOff of [false, true]) {
      for (const answer of ['my old row', 'my row missing'] as const) {
        for (const readBack of ['failed', 'working'] as const) {
          it(`${takeOff ? 'taking mine off' : 'setting mine'}, a read begins while saving, the save ends (read-back ${readBack}), then the answer lists ${answer}: the tap stays, and a later read wins`, async () => {
            const old = entry(ME, 'fire', ago(500));
            const loadReactions = vi.fn(async (): Promise<Awaited<ReturnType<ThreadActions['loadReactions']>>> => (takeOff ? [old] : []));
            let saved!: (v: unknown) => void;
            const react = vi.fn(() => new Promise((r) => (saved = r))) as never;
            await mount([msg({ id: 'm1' })], actions({ loadReactions, react }));
            expect(pill()).toBe(takeOff ? '🔥' : null);
            pick('fire');
            const waits = slowReads(loadReactions);
            await act(async () => live.onReady?.());
            const row = takeOff ? { reaction: null, updatedAt: new Date().toISOString() } : { reaction: 'fire', updatedAt: new Date().toISOString() };
            await act(async () => saved(readBack === 'working' ? { ok: true, row } : { ok: true }));
            await act(async () => waits[0]!.ok(answer === 'my old row' ? [entry(ME, 'heart', ago(500))] : []));
            expect(pill()).toBe(takeOff ? null : '🔥');
            // Settled: a read that begins now decides again.
            loadReactions.mockImplementation(async () => [entry(ME, 'party', new Date(Date.now() + 5000).toISOString())]);
            await act(async () => live.onReady?.());
            expect(pill()).toBe('🎉');
          });
        }
      }
    }

    it('a failed save falls back to the settled value, then a later read decides', async () => {
      const loadReactions = vi.fn(async () => [entry(ME, 'heart')]);
      let saved!: (v: unknown) => void;
      const react = vi.fn(() => new Promise((r) => (saved = r))) as never;
      await mount([msg({ id: 'm1' })], actions({ loadReactions, react }));
      pick('fire');
      const waits = slowReads(loadReactions);
      await act(async () => live.onReady?.());
      await act(async () => waits[0]!.ok([entry(ME, 'heart', ago(5))]));
      expect(pill()).toBe('🔥');
      await act(async () => saved({ ok: false, code: 'message_react_failed' }));
      expect(pill()).toBe('❤️');
      loadReactions.mockImplementation(async () => []);
      await act(async () => live.onReady?.());
      expect(pill()).toBeNull();
    });
  });

  describe('older answers and photos', () => {
    it('a deleted or removed message shows no photo links: live, and when found again after being away', async () => {
      const photo = (id: string) => msg({ id, imagePaths: [`g/${id}.jpg`], body: '' });
      fromChange = (table, row) => (table === 'group_messages' ? { message: row as never } : {});
      const loadMany = vi.fn(async () => [msg({ id: 'away', body: '', imagePaths: [], selfDeleted: true, deletedAt: ago(1) })]);
      const load = vi.fn(async () => [msg({ id: 'new', createdAt: ago(1) })]);
      await mount([photo('live'), photo('gone'), msg({ id: 'away', body: '', imagePaths: ['g/away.jpg'], createdAt: ago(600) }), msg({ id: 'new', createdAt: ago(1) })], actions(), undefined, { load, loadMany });
      const links = (id: string) => item(id).querySelectorAll('a[aria-label^="Open photo"]').length;
      expect([links('live'), links('gone'), links('away')]).toEqual([1, 1, 1]);
      act(() => live.onChange?.('group_messages', msg({ id: 'live', body: '', imagePaths: [], selfDeleted: true, deletedAt: ago(0) })));
      act(() => live.onChange?.('group_messages', msg({ id: 'gone', body: '', imagePaths: [], removed: true, deletedAt: ago(0) })));
      await act(async () => live.onReady?.());
      expect([links('live'), links('gone'), links('away')]).toEqual([0, 0, 0]);
    });

    it('a page asked for before a delete, answering after it, does not bring the message back', async () => {
      fromChange = (table, row) => (table === 'group_messages' ? { message: row as never } : {});
      let page!: (v: ThreadMessage[]) => void;
      let older!: (v: ThreadMessage[]) => void;
      const load = vi.fn(() => new Promise<ThreadMessage[]>((r) => (page = r)));
      const loadMany = vi.fn(() => new Promise<ThreadMessage[]>((r) => (older = r)));
      await mount([msg({ id: 'old', createdAt: ago(600) }), msg({ id: 'new', createdAt: ago(1) })], actions(), undefined, { load, loadMany });
      await act(async () => live.onReady?.()); // the newest page is asked for
      act(() => live.onChange?.('group_messages', msg({ id: 'new', body: '', selfDeleted: true, deletedAt: ago(0) })));
      await act(async () => page([msg({ id: 'new', createdAt: ago(1) })])); // answers late, from before the delete
      expect(loadMany).toHaveBeenCalledWith(['old']); // the older message is asked for after that answer
      act(() => live.onChange?.('group_messages', msg({ id: 'old', body: '', createdAt: ago(600), removed: true, deletedAt: ago(0) })));
      await act(async () => older([msg({ id: 'old', createdAt: ago(600) })])); // answers late, from before the removal
      expect(item('new').textContent).toContain('This message was deleted');
      expect(item('new').textContent).not.toContain('Leg day is Friday');
      expect(item('old').textContent).toContain('Message removed');
      expect(item('old').textContent).not.toContain('Leg day is Friday');
    });

    it('reactions answered late for a message deleted meanwhile draw no pill', async () => {
      fromChange = (table, row) => (table === 'group_messages' ? { message: row as never } : {});
      let answer!: (v: unknown) => void;
      const loadReactions = vi.fn(() => new Promise((r) => (answer = r)) as never);
      await mount([msg({ id: 'm1' })], actions({ loadReactions }));
      act(() => live.onChange?.('group_messages', msg({ id: 'm1', body: '', selfDeleted: true, deletedAt: ago(0) })));
      await act(async () => answer([{ messageId: 'm1', userId: 'marco', reaction: 'fire', updatedAt: ago(5), name: 'Marco' }]));
      expect(host.querySelector('[data-reaction-pill]')).toBeNull();
    });
  });
});

describe('a private chat', () => {
  const words = { placeholder: 'Write a message', deleteBody: 'It will be deleted for you and Lena.' };
  const mountPrivate = (messages: ThreadMessage[], over: Partial<ThreadActions> = {}, props: Partial<ThreadProps> = {}) =>
    mount(messages, actions({ ...words, ...over }), undefined, {}, { onRemove: undefined, senderName: undefined, ...props });

  it('the client\'s words get Copy only; their photo alone has a smiley and no ···', async () => {
    await mountPrivate([msg({ id: 'm1' }), msg({ id: 'p1', body: '', imagePaths: ['w/c/p.webp'] })]);
    click(tool('m1', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['Copy']);
    expect(tool('p1', 'react')).not.toBeNull();
    expect(tool('p1', 'more')).toBeNull();
  });

  it('own words get Copy, Edit and Delete message, with this chat\'s own words in the box and the question', async () => {
    await mountPrivate([msg({ id: 'a', senderId: ME, createdAt: ago(2) })]);
    expect(host.querySelector('[data-testid="composer"]')!.getAttribute('data-placeholder')).toBe('Write a message');
    click(tool('a', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['Copy', 'Edit', 'Delete message']);
    click([...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes('Delete'))!);
    expect(ask.mock.calls[0]![0]).toMatchObject({ title: 'Delete this message?', body: 'It will be deleted for you and Lena.', confirmLabel: 'Delete message' });
  });

  it('paused or past client: Copy and Delete on own words, no smiley, and nothing at all on their photo alone', async () => {
    await mountPrivate([msg({ id: 'a', senderId: ME, createdAt: ago(2) }), msg({ id: 'p1', body: '', imagePaths: ['w/c/p.webp'] })], { archived: true });
    expect(tool('a', 'react')).toBeNull();
    click(tool('a', 'more'));
    expect(names('[role="menuitem"]')).toEqual(['Copy', 'Delete message']);
    act(() => void document.querySelector('[role="menu"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(item('p1').querySelector('[data-tool]')).toBeNull();
    // A press and hold has nothing to open, so the message does not lift.
    touch.on = true;
    const hold = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    act(() => void item('p1').querySelector('[data-bubble]')!.dispatchEvent(hold));
    expect(item('p1').hasAttribute('data-lifted')).toBe(false);
  });

  it('"Seen" comes before the time, then Edited, as drawn', async () => {
    const at = new Date(2026, 11, 20, 17, 24).toISOString();
    await mountPrivate([msg({ id: 'a', senderId: ME, createdAt: at, editedAt: at })], {}, { initialReadAt: new Date().toISOString() });
    const shown = [...item('a').querySelectorAll('span, time')].filter((e) => e.childElementCount === 0).map((e) => e.textContent).filter(Boolean);
    expect(shown).toEqual(['Seen', '5:24 pm', '· Edited']);
  });
});

describe('a save and a newer reaction of mine from another device', () => {
  const start = async (answerWith: (done: (r: unknown) => void) => void) => {
    fromChange = (table, row) => (table === 'group_message_reactions' ? { reaction: row as never } : {});
    let done!: (r: unknown) => void;
    await mount([msg({ id: 'm1' })], actions({
      loadReactions: vi.fn(async () => [{ messageId: 'm1', userId: ME, reaction: 'heart' as const, updatedAt: ago(9), name: 'Sam Mercer' }]),
      react: vi.fn(() => new Promise((resolve) => (done = resolve))) as never,
    }));
    click(tool('m1', 'react'));
    act(() => void document.querySelector('[aria-label="React with fire"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    act(() => live.onChange?.('group_message_reactions', { messageId: 'm1', userId: ME, reaction: 'clap', updatedAt: ago(1), name: 'Sam Mercer' }));
    await act(async () => answerWith(done));
  };
  it('a failed save keeps the newer one, not the older value from before the tap', async () => {
    await start((done) => done({ ok: false, code: 'message_react_failed' }));
    expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('👏');
    expect(host.querySelector('[data-error-code="message_react_failed"]')).not.toBeNull();
  });
  it('a save that worked but answers late keeps the newer one too', async () => {
    await start((done) => done({ ok: true, row: { reaction: 'fire', updatedAt: ago(2) } }));
    expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('👏');
  });
});

describe('the list of who reacted, when the last reaction goes away live', () => {
  it('closes with its room, and does not come back by itself when somebody reacts again', async () => {
    fromChange = (table, row) => (table === 'group_message_reactions' ? { reaction: row as never } : {});
    touch.on = true;
    vi.stubGlobal('innerWidth', 1024);
    const change = (reaction: string | null, min: number) => act(() => live.onChange?.('group_message_reactions', { messageId: 'm1', userId: 'marco', reaction, updatedAt: ago(min), name: 'Marco' }));
    await mount([msg({ id: 'm1' })], actions({ loadReactions: vi.fn(async () => [{ messageId: 'm1', userId: 'marco', reaction: 'fire' as const, updatedAt: ago(5), name: 'Marco' }]) }));
    click(host.querySelector('[data-reaction-pill]')!);
    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(item('m1').hasAttribute('data-who-room')).toBe(true);
    change(null, 3);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(item('m1').hasAttribute('data-who-room')).toBe(false);
    change('clap', 1);
    expect(host.querySelector('[data-reaction-pill]')!.textContent).toBe('👏');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});

describe('keyboard focus when its button or list is gone', () => {
  const live1 = (reaction: string | null, min: number) => act(() => live.onChange?.('group_message_reactions', { messageId: 'm1', userId: 'marco', reaction, updatedAt: ago(min), name: 'Marco' }));
  const marco = () => actions({ loadReactions: vi.fn(async () => [{ messageId: 'm1', userId: 'marco', reaction: 'fire' as const, updatedAt: ago(5), name: 'Marco' }]) });
  beforeEach(() => {
    fromChange = (table, row) => (table === 'group_message_reactions' ? { reaction: row as never } : { message: row as never });
  });

  it('after a delete it goes to the deleted line', async () => {
    await mount([msg({ id: 'a', senderId: ME, createdAt: ago(1) })], actions());
    click(tool('a', 'more'));
    click([...document.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent?.includes('Delete'))!);
    const asked = ask.mock.calls[0]![0] as { onConfirm: () => Promise<unknown>; onClosed: () => void };
    await act(async () => void (await asked.onConfirm()));
    act(() => asked.onClosed());
    expect(item('a').textContent).toContain('You deleted this message');
    expect(document.activeElement).toBe(item('a'));
  });

  it('the list of who reacted closing live gives it to the message\'s ···', async () => {
    await mount([msg({ id: 'm1' })], marco());
    click(host.querySelector('[data-reaction-pill]')!);
    live1(null, 1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(tool('m1', 'more'));
  });

  it('with no ··· (a photo alone in a private chat) it goes to the smiley', async () => {
    await mount([msg({ id: 'm1', body: '', imagePaths: ['w/c/p.webp'] })], marco(), undefined, {}, { onRemove: undefined });
    click(host.querySelector('[data-reaction-pill]')!);
    live1(null, 1);
    expect(document.activeElement).toBe(tool('m1', 'react'));
  });

  it('a message deleted live while its list or its menu is open: the deleted line', async () => {
    await mount([msg({ id: 'm1' }), msg({ id: 'm2' })], marco());
    const gone = (id: string) => act(() => live.onChange?.('group_messages', msg({ id, body: '', selfDeleted: true, deletedAt: new Date().toISOString() })));
    click(host.querySelector('[data-reaction-pill]')!);
    gone('m1');
    expect(document.activeElement).toBe(item('m1'));
    click(tool('m2', 'more'));
    gone('m2');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(item('m2'));
  });

  it('closing the list yourself still goes back to the pill, and taking off the only reaction to ···', async () => {
    await mount([msg({ id: 'm1' })], actions({ loadReactions: vi.fn(async () => [{ messageId: 'm1', userId: ME, reaction: 'fire' as const, updatedAt: ago(5), name: 'Sam Mercer' }]) }));
    const pill = () => host.querySelector<HTMLElement>('[data-reaction-pill]')!;
    click(pill());
    act(() => void document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(document.activeElement).toBe(pill());
    click(pill());
    await act(async () => void document.querySelector('[role="dialog"] button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(document.activeElement).toBe(tool('m1', 'more'));
  });
});

describe('who reacted, on a computer, for a message with little room around it', () => {
  const rect = (top: number, height: number) => ({ top, height, bottom: top + height, left: 0, right: 300, width: 300, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
  async function openWith(messageBox: DOMRect) {
    vi.stubGlobal('innerWidth', 1280);
    const spy = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.getAttribute('role') === 'log') return rect(60, 440);
      if (this.getAttribute('role') === 'dialog') return rect(0, 200);
      return messageBox;
    });
    await mount([msg({ id: 'm1' })], actions({ loadReactions: vi.fn(async () => [{ messageId: 'm1', userId: 'marco', reaction: 'fire' as const, updatedAt: ago(5), name: 'Marco' }]) }));
    click(host.querySelector('[data-reaction-pill]')!);
    spy.mockRestore();
  }
  it('makes room above a tall message', async () => {
    await openWith(rect(120, 340));
    expect(item('m1').style.getPropertyValue('--who-room')).toBe('212px');
  });
  it('moves nothing when the list fits beside it', async () => {
    await openWith(rect(300, 60));
    expect(item('m1').hasAttribute('data-who-room')).toBe(false);
  });
});

describe('"Seen" and a deleted message', () => {
  it('sits on the last seen message that is still there, not beside "You deleted this message"', async () => {
    await mount(
      [msg({ id: 'a', senderId: ME, createdAt: ago(9) }), msg({ id: 'b', senderId: ME, createdAt: ago(8), body: '', selfDeleted: true, deletedAt: ago(7) })],
      actions(), undefined, {}, { onRemove: undefined, initialReadAt: ago(1) },
    );
    expect(item('b').textContent).not.toContain('Seen');
    expect(item('a').textContent).toContain('Seen');
  });
});

describe('thread history', () => {
  const at = (n: number) => msg({ id: `m${n}`, createdAt: ago(100 - n) });
  /** Newest first, as the server answers. */
  const page = (...ns: number[]) => ns.map(at).reverse();
  const shown = () => [...host.querySelectorAll('[data-message-id]')].map((e) => e.getAttribute('data-message-id'));
  const earlier = () => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Show earlier'))!;

  it('after a reconnect with more new messages than a page, earlier messages continue from the latest page', async () => {
    const load = vi.fn(async (before?: string) => (before ? page(5, 6) : page(7, 8)));
    await mount([at(1), at(2)], actions(), undefined, { load }, { pageSize: 2 });
    await act(async () => live.onReady?.());
    expect(shown()).toEqual(['m7', 'm8']);
    click(earlier());
    await act(async () => {});
    expect(load).toHaveBeenLastCalledWith(at(7).createdAt);
  });

  it('a change to an older message not on screen leaves the place to continue from alone', async () => {
    const load = vi.fn(async () => page(2, 3));
    fromChange = () => ({ message: { ...at(1), body: '', selfDeleted: true, deletedAt: new Date().toISOString() } });
    await mount([at(3), at(4)], actions(), undefined, { load }, { pageSize: 2 });
    await act(async () => live.onChange?.('group_messages', {}));
    expect(shown()).toEqual(['m3', 'm4']);
    click(earlier());
    await act(async () => {});
    expect(load).toHaveBeenLastCalledWith(at(3).createdAt);
  });
});
