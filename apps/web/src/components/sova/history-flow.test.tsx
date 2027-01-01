// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JORDAN, SAM } from '@/lib/sova/eval/fixtures';
import type { OpenedChat } from '@/lib/sova/history';
import type { ChatRow } from '@/lib/sova/saved-chat';

const h = { saveChat: vi.fn(), listChats: vi.fn(), openChat: vi.fn(), deleteChats: vi.fn(), takeNotices: vi.fn() };
const askSova = vi.fn();
const rpc = vi.fn();
const off = vi.fn();
vi.mock('@/lib/sova/history', () => Object.fromEntries(['saveChat', 'listChats', 'openChat', 'deleteChats', 'takeNotices'].map((k) => [k, (...a: unknown[]) => h[k as keyof typeof h](...a) as unknown])));
vi.mock('@/lib/supabase/client', () => {
  const client = { rpc: (...a: unknown[]) => rpc(...a) as unknown, functions: { invoke: vi.fn() } };
  return { createBrowserSupabase: () => client };
});
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock('@/lib/sova/loop', () => ({ askSova: (...a: unknown[]) => askSova(...a) as unknown, emptyThread: () => ({ turns: [], clients: [], clientText: false }) }));
vi.mock('@/lib/sova/reads', () => ({ supabaseReads: () => ({ clients: () => Promise.resolve([JORDAN, SAM]), off: () => off() as unknown }) }));

import { SovaPanel } from './sova-panel';

const WS = '0a000000-0000-4000-8000-000000000001';
const onClose = vi.fn();
let host: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
/** What is on screen: a hidden view is not. */
const text = () => [...host.querySelectorAll('[hidden]')].reduce((t, el) => t.replace(el.textContent ?? '', ''), host.textContent ?? '');
const find = (label: string) => [...host.querySelectorAll('button')].filter((b) => !b.closest('[hidden]') && (b.textContent === label || b.getAttribute('aria-label') === label)).at(-1);
const tap = async (label: string) => {
  const b = find(label) ?? [...host.querySelectorAll('button')].find((x) => x.querySelector('b')?.textContent === label);
  if (!b) throw new Error(`no button "${label}" in: ${text()}`);
  act(() => b.click());
  await flush();
};
const say = async (words: string) => {
  const box = host.querySelector<HTMLInputElement>('input[aria-label="Ask Sova"]')!;
  // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the element below
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => { set.call(box, words); box.dispatchEvent(new Event('input', { bubbles: true })); });
  act(() => void host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await flush();
};
const reply = (texts: string[], more = {}) => askSova.mockResolvedValueOnce({ thread: { turns: [], clients: [SAM.id], clientText: false }, answer: { texts, views: [], read: [], card: null, error: null, ...more } });
type Saved = { title: string; note: string; clients: string[]; messages: { id: string; role: string; text: string; card?: { outcome: string } }[] };
const saves = () => h.saveChat.mock.calls.map((c) => ({ id: c[2] as string, isNew: c[3] as boolean, chat: c[4] as Saved }));
const rows = (...titles: string[]): ChatRow[] => titles.map((title, i) => ({ id: `t${i + 1}`, title, note: '', lastAt: new Date().toISOString() }));
const old = (over: Partial<OpenedChat> = {}): OpenedChat => ({
  id: 't1',
  lastAt: new Date().toISOString(),
  tainted: true,
  clients: [SAM.id],
  messages: [
    { id: 'm1', role: 'coach', text: 'Draft a reply to Sam' },
    { id: 'm2', role: 'card', text: '', card: { kind: 'message', title: 'To Sam Lee', body: 'Nice work, Sam.', outcome: 'confirmed', at: new Date().toISOString() } },
    { id: 'm3', role: 'card', text: '', card: { kind: 'workout', title: 'Lower body day for Jordan', outcome: 'cancelled' } },
  ],
  ...over,
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  vi.resetAllMocks();
  h.saveChat.mockResolvedValue('saved');
  h.listChats.mockResolvedValue(rows('Who needs me today?', 'Plan Alex’s week'));
  h.takeNotices.mockResolvedValue({ dropped: 0, clientRemoved: 0 });
  h.deleteChats.mockResolvedValue(true);
  h.openChat.mockResolvedValue(old());
  off.mockResolvedValue([]);
  rpc.mockResolvedValue({ data: null, error: null });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(<SovaPanel open workspaceId={WS} units="kg" onClose={onClose} />));
  await flush();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('saving as the chat goes', () => {
  it('saves after each answer: a new chat once, then only what is new', async () => {
    reply(['First.']);
    await say('Write something nice');
    reply(['Second.']);
    await say('And something short');
    const [a, b] = saves();
    expect([a!.isNew, b!.isNew, a!.id === b!.id]).toEqual([true, false, true]);
    expect(a!.chat.messages.map((m) => [m.role, m.text])).toEqual([['coach', 'Write something nice'], ['sova', 'First.']]);
    expect(b!.chat.messages.map((m) => m.text)).toEqual(['And something short', 'Second.']);
    expect(a!.chat.clients).toContain(SAM.id);
  });
  it('a failed save is sent again with the next one; + starts another chat', async () => {
    h.saveChat.mockResolvedValueOnce('failed');
    reply(['First.']);
    await say('Write something nice');
    expect(text()).toContain('Couldn’t save this chat. It will be saved with your next message.');
    reply(['Second.']);
    await say('And something short');
    expect(saves()[1]!.chat.messages).toHaveLength(4);
    expect(saves()[1]!.isNew).toBe(true);
    expect(text()).not.toContain('Couldn’t save');
    await tap('New chat');
    reply(['Third.']);
    await say('Something else now');
    expect(saves()[2]!.isNew).toBe(true);
    expect(saves()[2]!.id).not.toBe(saves()[1]!.id);
  });
  it('says when the chat is full, and keeps how its cards end', async () => {
    reply([], { card: { clientId: SAM.id, clientName: SAM.name, body: 'Nice work.', tainted: false } });
    await say('Write something nice');
    h.saveChat.mockResolvedValueOnce('full');
    reply(['More.']);
    await say('And something short');
    expect(text()).toContain('This chat is full, so new messages aren’t saved. Start a new chat with the + button.');
    await tap('Cancel');
    const last = saves().at(-1)!;
    expect(last.chat.messages.map((m) => m.card?.outcome)).toEqual(['cancelled']);
  });
  it('a chat deleted elsewhere stops: no write box, a new chat only', async () => {
    h.saveChat.mockResolvedValue('gone');
    reply(['First.']);
    await say('Write something nice');
    expect(text()).toContain('This chat was deleted');
    expect(text()).toContain('It’s no longer saved. Start a new chat to carry on.');
    expect(host.querySelector('form')).toBeNull();
    await tap('New chat');
    expect(host.querySelector('form')).not.toBeNull();
  });
  it('a client who left meanwhile: nothing more is saved, and it says so', async () => {
    h.saveChat.mockResolvedValue('client_gone');
    reply(['First.']);
    await say('Write something nice');
    reply(['Second.']);
    await say('And something short');
    expect(h.saveChat).toHaveBeenCalledTimes(1);
    expect(text()).toContain('This chat isn’t being saved');
  });
});

describe('the list', () => {
  it('shows the chats, the notices and the keep line', async () => {
    h.takeNotices.mockResolvedValue({ dropped: 1, clientRemoved: 2 });
    await tap('Saved chats');
    for (const words of ['Chats', 'Today', 'Who needs me today?', 'Your oldest chat was removed to keep 30.', '2 chats about a removed client were deleted.', 'Each chat is deleted 90 days after its last message. Only you can open them in Sovafit. Chats include client details and are deleted if that client leaves. Deleted chats stay in our backups for a while, until the backups expire.']) expect(text()).toContain(words);
    await tap('Back to the chat');
    expect(text()).not.toContain('Delete all chats');
  });
  it('empty, and could not load with Retry', async () => {
    h.listChats.mockResolvedValueOnce(null);
    await tap('Saved chats');
    expect(text()).toContain('Couldn’t load your chats');
    expect(text()).not.toContain('90 days after its last message');
    h.listChats.mockResolvedValueOnce([]);
    await tap('Retry');
    expect(text()).toContain('No saved chats');
    expect(find('Delete all chats')).toBeUndefined();
  });
  it('deletes only after the question, and Escape closes the question, not Sova', async () => {
    await tap('Saved chats');
    await tap('Delete “Who needs me today?”');
    expect(text()).toContain('“Who needs me today?” is removed now; backup copies stay for a while, until they expire. You can’t undo this. Anything you already confirmed stays as it is.');
    expect(document.activeElement?.textContent).toBe('Cancel');
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })));
    await flush();
    expect([host.querySelector('[role="alertdialog"]'), onClose.mock.calls.length, h.deleteChats.mock.calls.length]).toEqual([null, 0, 0]);
    h.deleteChats.mockResolvedValueOnce(false);
    await tap('Delete “Who needs me today?”');
    await tap('Delete');
    expect(text()).toContain('Couldn’t delete. Nothing was removed. Try again.');
    expect(text()).toContain('Who needs me today?');
    await tap('Delete “Who needs me today?”');
    await tap('Delete');
    expect(h.deleteChats).toHaveBeenLastCalledWith(expect.anything(), WS, 't1');
    expect(text()).not.toContain('Who needs me today?');
    await tap('Delete all chats');
    expect(text()).toContain('All your saved chats are removed now');
    await tap('Delete all');
    expect(h.deleteChats).toHaveBeenLastCalledWith(expect.anything(), WS, null);
    expect(text()).toContain('No saved chats');
  });
  it('Escape on the list closes Sova, and it opens on the chat again', async () => {
    await tap('Saved chats');
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })));
    await flush();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(find('Saved chats')).toBeDefined();
  });
  it('deleting the chat on screen shows that it is gone', async () => {
    reply(['First.']);
    await say('Write something nice');
    h.listChats.mockResolvedValue([{ ...rows('Write something nice')[0]!, id: saves()[0]!.id }]);
    await tap('Saved chats');
    await tap('Delete “Write something nice”');
    await tap('Delete');
    await tap('Back to the chat');
    expect(text()).toContain('This chat was deleted');
  });
});

describe('a chat opened again', () => {
  const openOld = async () => {
    await tap('Saved chats');
    await tap('Who needs me today?');
  };
  it('shows what was said and how the cards ended, with nothing to press', async () => {
    await openOld();
    for (const words of ['This chat read client messages. Check anything you take from it.', 'Saved chat from today. Numbers may have changed: ask again for fresh ones.', 'Draft a reply to Sam', 'Saved · message', 'To Sam Lee', 'Nice work, Sam.', 'Confirmed · ', 'Saved · workout', 'Cancelled. Nothing was added.']) expect(text()).toContain(words);
    expect(find('Confirm')).toBeUndefined();
    expect(h.saveChat).not.toHaveBeenCalled();
  });
  it('goes on in the same chat; the AI gets its clients, and none of the old answers', async () => {
    await openOld();
    reply(['Sure.']);
    await say('Make it a bit shorter please');
    const sent = (askSova.mock.calls[0]![0] as { thread: { clients: string[]; clientText: boolean } }).thread;
    expect(JSON.stringify(askSova.mock.calls[0])).not.toContain('Nice work, Sam.');
    expect(sent).toMatchObject({ clients: [SAM.id], clientText: true });
    expect(saves()[0]).toMatchObject({ id: 't1', isNew: false });
    expect(saves()[0]!.chat.messages.map((m) => m.text)).toEqual(['Make it a bit shorter please', 'Sure.']);
  });
  it('if who turned off AI can’t be read, the old questions stay out', async () => {
    off.mockRejectedValue(new Error('offline'));
    await openOld();
    reply(['Sure.']);
    await say('Make it a bit shorter please');
    expect(JSON.stringify(askSova.mock.calls[0])).not.toContain('Draft a reply to Sam');
  });
  it('deleted in another tab, or not readable', async () => {
    h.openChat.mockResolvedValueOnce('failed');
    await openOld();
    expect(text()).toContain('Couldn’t open that chat. Check your connection and try again.');
    h.openChat.mockResolvedValueOnce('gone');
    await tap('Who needs me today?');
    expect(text()).toContain('This chat was deleted');
  });
});
