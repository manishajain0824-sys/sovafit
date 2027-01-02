// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Ready answers in the drawer (drawing free-v1): no AI call, thumbs, "Ask Sova instead", and client picks.

const invoke = vi.hoisted(() => vi.fn());
const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sova/history', () => ({ saveChat: () => Promise.resolve('saved') }));
vi.mock('@/lib/supabase/client', () => {
  const client = { functions: { invoke }, rpc };
  return { createBrowserSupabase: () => client };
});
const ALEX = '1a000000-0000-4000-8000-000000000001';
const JORDAN = '1b000000-0000-4000-8000-000000000002';
const JORDAN_E = '1b000000-0000-4000-8000-000000000012';
const SAM = '1c000000-0000-4000-8000-000000000003';
const weeks = vi.hoisted(() => [] as string[]);
vi.mock('@/lib/sova/reads', () => ({
  supabaseReads: () => ({
    clients: () => Promise.resolve([
      { id: ALEX, name: 'Alex Rivera' },
      { id: JORDAN_E, name: 'Jordan Ellis' },
      { id: JORDAN, name: 'Jordan Park' },
      { id: SAM, name: 'Sam Lee' },
    ]),
    off: () => Promise.resolve([{ id: '1e000000-0000-4000-8000-000000000005', name: 'Riley Chen' }]),
    needs: () => Promise.resolve([
      { clientId: ALEX, reason: 'No workout for 6 days' },
      { clientId: JORDAN, reason: 'Weekly check-in not reviewed' },
      { clientId: SAM, reason: 'Sent a message yesterday' },
    ]),
    waiting: () => Promise.resolve([{ clientId: SAM, reason: 'Sent a message yesterday' }]),
    week: (id: string) => {
      weeks.push(id);
      return Promise.resolve({ planned: 4, done: 3, missed: 0, workouts: [], lastTrained: 2, messages: 0 });
    },
    messages: () => Promise.resolve([]),
  }),
}));
vi.mock('./confirm-card', () => ({ ConfirmCard: () => <button type="button">Confirm</button> }));

import { SovaPanel } from './sova-panel';

const WS = '0a000000-0000-4000-8000-000000000001';
const QUOTA = { limit: 120, left: 84, reached: null, resetsAt: new Date(Date.now() + 5 * 3_600_000).toISOString() };

let host: HTMLDivElement;
let root: Root;
let answers: unknown[];
const posts = () => invoke.mock.calls.filter(([, o]) => (o as { method: string }).method === 'POST').length;
const buttons = (re: RegExp) => [...host.querySelectorAll('button')].filter((b) => re.test(b.textContent ?? '') || re.test(b.getAttribute('aria-label') ?? ''));
const click = (el: Element | undefined) => act(() => (el as HTMLElement).click());
const box = () => host.querySelector<HTMLInputElement>('input[aria-label="Ask Sova"]')!;
const typeAndSend = (text: string) => {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), text);
    box().dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
};
const settle = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollTo = vi.fn();
  answers = [];
  weeks.length = 0;
  invoke.mockReset();
  invoke.mockImplementation((_fn: string, o: { method: string }) => Promise.resolve(o.method === 'GET' ? { data: { on: true, workspaceId: WS, quota: QUOTA }, error: null } : answers.shift()));
  rpc.mockReset();
  rpc.mockResolvedValue({ data: null, error: null });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const open = async () => {
  act(() => root.render(<SovaPanel open workspaceId={WS} units="kg" initialQuota={QUOTA} onClose={() => {}} />));
  await settle();
};

describe('Sova ready answers in the drawer', () => {
  it('who needs me: answered without the AI, with rows, who was left out, what was read and thumbs', async () => {
    await open();
    click(buttons(/^Who needs me today\?$/)[0]);
    await settle();
    expect(posts()).toBe(0);
    const t = host.textContent;
    expect(t).toContain('Ready answer · no AI used');
    expect(t).toContain('3 clients need you today.');
    expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(expect.arrayContaining([`/clients/${ALEX}`, `/clients/${JORDAN}`, `/clients/${SAM}`]));
    expect(t).toContain('Not included: 1 client who turned off AI.');
    expect(t).toContain('What Sova read: 3 clients');
    expect(t).not.toContain('Needs attention');
    click(buttons(/^Helpful$/)[0]);
    await settle();
    expect(rpc).toHaveBeenCalledWith('assistant_send_feedback', { p_workspace: WS, p_kind: 'who_needs_me', p_thumb: 'up' });
    expect(host.textContent).toContain('Thanks for the feedback.');
    expect(buttons(/^Helpful$/)[0]!.getAttribute('aria-pressed')).toBe('true');
  });

  it('Ask Sova instead: the same question goes to the AI once, and both answers say what happened', async () => {
    await open();
    typeAndSend('How is Sam doing?');
    await settle();
    expect(host.textContent).toContain('Sam Lee did 3 of 4 workouts this week and last trained 2 days ago.');
    expect(host.textContent).toContain('What Sova read: Sam Lee’s week');
    answers = [{ data: { stop: 'end_turn', content: [{ type: 'text', text: 'Sam missed Friday.' }], usage: {}, quota: { ...QUOTA, left: 83 } }, error: null }];
    click(buttons(/^Ask Sova instead$/)[0]);
    await settle();
    expect(posts()).toBe(1);
    const body = JSON.parse(JSON.stringify(invoke.mock.calls.find(([, o]) => (o as { method: string }).method === 'POST')![1])) as { body: { messages: { role: string; content: unknown }[] } };
    // The ready answer's read is in the chat (plan 1e), then the same question again.
    const said = body.body.messages.filter((m) => typeof m.content === 'string').map((m) => m.content);
    expect(said).toEqual(['How is Sam doing?', 'How is Sam doing?']);
    expect(JSON.stringify(body.body.messages)).toContain('get_client_week');
    expect(host.textContent).toContain('You asked Sova instead.');
    expect(host.textContent).toContain('Sam missed Friday.');
    expect(buttons(/^Ask Sova instead$/)).toHaveLength(0);
    expect(host.querySelectorAll('[class*="me"]').length).toBe(1); // the question is not repeated
    expect(buttons(/^Not helpful$/)).toHaveLength(2); // thumbs under the AI answer too
  });

  it('thumbs down: Send adds the reason and, only if ticked, the question; Skip keeps the thumb', async () => {
    await open();
    typeAndSend('Where do I change units?');
    await settle();
    click(buttons(/^Not helpful$/)[0]);
    await settle();
    expect(host.textContent).toContain('What was wrong? (optional)');
    expect(host.textContent).toContain('Sovafit staff can read it for 30 days.');
    click(buttons(/^Not what I asked$/)[0]);
    click(buttons(/^Send$/)[0]);
    await settle();
    expect(rpc).toHaveBeenLastCalledWith('assistant_send_feedback', { p_workspace: WS, p_kind: 'where', p_thumb: 'down', p_reason: 'not_what_i_asked' });
    typeAndSend('How do I add an exercise?');
    await settle();
    click(buttons(/^Not helpful$/).at(-1));
    await settle();
    click(host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[0]);
    click(buttons(/^Send$/)[0]);
    await settle();
    expect(rpc).toHaveBeenLastCalledWith('assistant_send_feedback', { p_workspace: WS, p_kind: 'how_to', p_thumb: 'down', p_question: 'How do I add an exercise?' });
    typeAndSend('Who needs me today?');
    await settle();
    click(buttons(/^Not helpful$/).at(-1));
    click(buttons(/^Skip$/)[0]);
    await settle();
    expect(rpc).toHaveBeenLastCalledWith('assistant_send_feedback', { p_workspace: WS, p_kind: 'who_needs_me', p_thumb: 'down' });
    expect(posts()).toBe(0);
  });

  it('which one: never a guess; a tapped row reads that client by id', async () => {
    await open();
    typeAndSend('How is Jordan doing?');
    await settle();
    expect(host.textContent).toContain('Two clients are called Jordan. Which one?');
    expect(buttons(/^Helpful$/)).toHaveLength(0);
    weeks.length = 0;
    click(buttons(/^Jordan Ellis/)[0]);
    await settle();
    expect(weeks).toEqual([JORDAN_E]);
    expect(host.textContent).toContain('Jordan Ellis did 3 of 4 workouts this week');
    expect(posts()).toBe(0);
  });

  it('Summarise a week asks which client, with Search clients', async () => {
    await open();
    typeAndSend('Summarise a week');
    await settle();
    expect(host.textContent).toContain('Which client?');
    expect(buttons(/Last trained 2 days ago/)).toHaveLength(4);
    expect(host.querySelector('a[href="/clients"]')?.textContent).toBe('Search clients');
    expect(host.textContent).toContain('Not included: 1 client who turned off AI.');
  });
});
