// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SovaQuota } from '@/lib/sova/limits';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/lib/sova/history', () => ({ saveChat: () => Promise.resolve('saved') }));
vi.mock('@/lib/supabase/client', () => {
  const client = { functions: { invoke } };
  return { createBrowserSupabase: () => client };
});
vi.mock('@/lib/sova/reads', () => ({
  supabaseReads: () => ({ clients: () => Promise.resolve([{ id: '1c000000-0000-4000-8000-000000000003', name: 'Sam Lee' }]), off: () => Promise.resolve([]) }),
}));
vi.mock('./confirm-card', () => ({ ConfirmCard: () => <button type="button">Confirm</button> }));

import { SovaPanel } from './sova-panel';

const WS = '0a000000-0000-4000-8000-000000000001';
const SAM = '1c000000-0000-4000-8000-000000000003';
const inHours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const quota = (over: Partial<SovaQuota> = {}): SovaQuota => ({ limit: 120, left: 84, reached: null, resetsAt: inHours(5), ...over });
const reply = (q: SovaQuota, content: unknown[] = [{ type: 'text', text: 'Three clients.' }]) => ({ data: { stop: 'end_turn', content, usage: {}, quota: q }, error: null });

let host: HTMLDivElement;
let root: Root;
let status: SovaQuota;
let answers: unknown[];
const posts = () => invoke.mock.calls.filter(([, o]) => (o as { method: string }).method === 'POST').length;
const box = () => host.querySelector<HTMLInputElement>('input')!;
const send = () => host.querySelector<HTMLButtonElement>('button[aria-label="Send question"]')!;
const chips = () => [...host.querySelectorAll('button')].filter((b) => /needs me today|week|Draft a reply|my notes/.test(b.textContent ?? ''));
const typeIn = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box(), text);
    box().dispatchEvent(new Event('input', { bubbles: true }));
  });
const submit = () => act(() => { host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
const settle = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  Element.prototype.scrollTo = vi.fn();
  status = quota();
  answers = [];
  invoke.mockReset();
  invoke.mockImplementation((_fn: string, o: { method: string }) => Promise.resolve(o.method === 'GET' ? { data: { on: true, workspaceId: WS, quota: status }, error: null } : answers.shift()));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  vi.useRealTimers();
  act(() => root.unmount());
  host.remove();
});
const open = async (initialQuota: SovaQuota | null = null) => {
  act(() => root.render(<SovaPanel open workspaceId={WS} units="kg" initialQuota={initialQuota} onClose={() => {}} />));
  await settle();
};

describe('Sova uses left, in the drawer', () => {
  it('the line above the box describes it, and follows each answer', async () => {
    await open();
    const line = () => document.getElementById(box().getAttribute('aria-describedby')!)!.textContent;
    expect(line()).toBe('84 of 120 uses left today');
    answers = [reply(quota({ left: 8 }))];
    act(() => chips()[0]!.click());
    await settle();
    expect(host.textContent).toContain('Three clients.');
    expect(line()).toBe('8 uses left today');
    expect(box().readOnly).toBe(false);
  });

  it('none left: the box stays open for ready answers only; pasting notes still works, the other chips say why (drawing free-v1, screen 8)', async () => {
    status = quota({ left: 0, reached: 'coach_day' });
    await open();
    expect(box().disabled).toBe(false);
    expect([box().readOnly, box().getAttribute('aria-disabled')]).toEqual([false, null]);
    expect(box().placeholder).toBe('Ask Sova…');
    expect(document.getElementById(box().getAttribute('aria-describedby')!)!.textContent).toMatch(/^No uses left\. More at .*, in 5 h\.$/);
    expect(chips().length).toBe(4);
    expect(chips().filter((c) => !c.disabled).map((c) => c.textContent)).toEqual(['Turn my notes into a workout']);
    expect(host.textContent).toMatch(/The other three are off until .*: no uses left\./);
    expect(send().disabled).toBe(true);
    submit();
    await settle();
    expect(posts()).toBe(0);
    // A question for the AI: the drawing's words and a row to write it yourself, nothing sent.
    typeIn('Draft a reply to Sam');
    submit();
    await settle();
    expect(posts()).toBe(0);
    expect(host.textContent).toContain('You’ve used today’s questions. Drafting needs Sova’s AI, so try again tomorrow.');
    expect(host.querySelector(`a[href="/messages/${SAM}"]`)?.textContent).toContain('Write it yourself');
    expect(host.textContent).toContain('0 of 120 uses left today. Ready answers still work.');
    expect(host.textContent).not.toMatch(/No uses left/);
    // A ready answer still works, is not counted, and offers no "Ask Sova instead".
    typeIn('Where do I change units?');
    submit();
    await settle();
    expect(posts()).toBe(0);
    expect(host.textContent).toContain('Ready answer · no AI used');
    expect(host.textContent).toContain('Change them on your Profile page.');
    expect(host.textContent).not.toContain('Ask Sova instead');
  });

  it('the last question: its answer and its card stay, Confirm still works, then Sova says it is the last', async () => {
    await open();
    answers = [
      reply(quota({ left: 0, reached: 'coach_day' }), [{ type: 'text', text: 'Check it, then press Confirm.' }, { type: 'tool_use', id: 't1', name: 'send_message', input: { client_id: SAM, body: 'Hi Sam' } }]),
    ];
    act(() => chips()[2]!.click());
    await settle();
    expect(host.textContent).toContain('Check it, then press Confirm.');
    expect(host.textContent).toContain('That’s all 120 uses for today.');
    expect(box().readOnly).toBe(false); // ready answers still work
    const confirm = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Confirm')!;
    expect(confirm.disabled).toBe(false);
    const before = posts();
    act(() => confirm.click()); // a tap inside a card never asks the model
    await settle();
    expect(posts()).toBe(before);
  });

  it('a refusal by the team, the everyone limit or the money stop says so, with no empty answer beside it', async () => {
    const { FunctionsHttpError } = await import('@supabase/supabase-js');
    for (const [reached, words] of [['workspace_day', 'Your team has no uses left today.'], ['global_day', 'Sova has reached today’s limit for all coaches.'], ['paused', 'Sova can’t answer that right now. Please try again later.']] as const) {
      act(() => root.unmount());
      root = createRoot(host);
      await open();
      answers = [{ data: null, error: new FunctionsHttpError(Response.json({ error: { workspace_day: 'workspace_daily_limit', global_day: 'global_daily_limit', paused: 'assistant_paused' }[reached], quota: quota({ reached, ...(reached === 'paused' ? { resetsAt: null } : {}) }) }, { status: 429 })) }];
      act(() => chips()[0]!.click());
      await settle();
      expect(host.textContent).toContain(words);
      expect(host.textContent).not.toContain('Try again in a minute');
      // The refusal, and the one thing that still works without a use.
      expect([...host.querySelectorAll('[class*="bot"]')].map((b) => b.textContent)).toEqual([expect.stringContaining(words), 'You can still paste other notes:Turn my notes into a workout']);
      expect(box().readOnly).toBe(reached === 'paused'); // a day's limit leaves ready answers
    }
  });

  it('the money stop: only the one sentence in the message, line and box, and an open card still confirms', async () => {
    const words = 'Sova can’t answer that right now. Please try again later.';
    await open();
    answers = [
      reply(quota({ left: 49, reached: 'paused', resetsAt: null }), [{ type: 'text', text: 'Check it, then press Confirm.' }, { type: 'tool_use', id: 't1', name: 'send_message', input: { client_id: SAM, body: 'Hi Sam' } }]),
    ];
    act(() => chips()[2]!.click());
    await settle();
    expect(document.getElementById(box().getAttribute('aria-describedby')!)!.textContent).toBe(words);
    expect([box().placeholder, box().readOnly]).toEqual(['Try again later', true]);
    expect(host.textContent.split(words).length - 1).toBe(2); // the message and the line
    expect(host.textContent).not.toMatch(/month|limit|all coaches|uses left|back at/i);
    const confirm = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Confirm')!;
    expect(confirm.disabled).toBe(false);
  });

  it('a failed question leaves the count as it was', async () => {
    await open();
    answers = [{ data: null, error: new Error('down') }];
    act(() => chips()[0]!.click());
    await settle();
    expect(host.textContent).toContain('Sova can’t answer right now.');
    expect(host.textContent).toContain('84 of 120 uses left today');
  });

  it('the money stop has no time, so an open drawer asks again every 10 minutes and comes back', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    status = quota({ reached: 'paused', resetsAt: null });
    await open(status);
    expect(box().readOnly).toBe(true);
    status = quota();
    act(() => { vi.advanceTimersByTime(11 * 60_000); });
    await settle();
    expect(box().readOnly).toBe(false);
    expect(posts()).toBe(0);
  });

  it('comes back by itself when the day resets', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    status = quota({ left: 0, reached: 'coach_day', resetsAt: inHours(0.01) });
    await open(status);
    expect(host.textContent).toMatch(/No uses left\. More at/);
    status = quota({ left: 120, resetsAt: inHours(24) });
    act(() => { vi.advanceTimersByTime(60_000); });
    await settle();
    expect(box().readOnly).toBe(false);
    expect(host.textContent).toContain('120 of 120 uses left today');
  });
});
