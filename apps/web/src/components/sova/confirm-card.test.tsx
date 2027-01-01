// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const send = vi.fn();
vi.mock('@/lib/sova/send', () => ({ sendSovaCard: (...a: unknown[]): unknown => send(...a) }));
vi.mock('@/lib/supabase/client', () => ({ createBrowserSupabase: () => ({}) }));

import { ConfirmCard } from './confirm-card';

const SAM = '1c000000-0000-4000-8000-000000000003';
const WS = '0a000000-0000-4000-8000-000000000001';
const card = { clientId: SAM, clientName: 'Sam Lee', body: 'Great work this week, Sam.', tainted: true };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  send.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!;

describe('Sova Confirm card', () => {
  it('shows the fixed recipient, the text, the after-reading-client-messages banner; nothing autofocused', () => {
    act(() => root.render(<ConfirmCard card={card} workspaceId={WS} />));
    const text = host.textContent ?? '';
    expect(text).toContain('Send a message');
    expect(text).toContain('To Sam Lee');
    expect(text).toContain('1 client');
    expect(text).toContain('Great work this week, Sam.');
    expect(text).toContain('Suggested after reading client messages: check it');
    expect(text).toContain('Nothing is sent until you press Confirm.');
    expect(host.querySelector('[autofocus]')).toBeNull();
    expect(host.querySelector('form')).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });

  it('no banner when no client text was read', () => {
    act(() => root.render(<ConfirmCard card={{ ...card, tainted: false }} workspaceId={WS} />));
    expect(host.textContent).not.toContain('Suggested after reading');
  });

  it('a double click sends once, to the card’s client id in the Sova workspace', async () => {
    let finish: (v: string) => void = () => {};
    send.mockImplementation(() => new Promise((r) => (finish = r)));
    act(() => root.render(<ConfirmCard card={card} workspaceId={WS} />));
    await act(async () => {
      button('Confirm').click();
      button('Confirm').click();
      await Promise.resolve();
    });
    expect(send).toHaveBeenCalledTimes(1);
    const [, ws, sent] = send.mock.calls[0] as [unknown, string, { clientId: string; body: string; clientMsgId: string }];
    expect(ws).toBe(WS);
    expect(sent).toMatchObject({ clientId: SAM, body: card.body });
    await act(async () => {
      finish('sent');
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Sent to Sam Lee.');
    expect(button('Confirm')).toBeUndefined();
  });

  it('a retry after a failure reuses the same message id (stored once)', async () => {
    send.mockResolvedValueOnce('failed').mockResolvedValueOnce('sent');
    act(() => root.render(<ConfirmCard card={card} workspaceId={WS} />));
    await act(async () => {
      button('Confirm').click();
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Not sent');
    await act(async () => {
      button('Confirm').click();
      await Promise.resolve();
    });
    const ids = send.mock.calls.map((c) => (c[2] as { clientMsgId: string }).clientMsgId);
    expect(ids[0]).toBe(ids[1]);
  });

  it('a client who switched Sova off after the card was drawn: not sent, and it says why', async () => {
    send.mockResolvedValueOnce('off');
    act(() => root.render(<ConfirmCard card={card} workspaceId={WS} />));
    await act(async () => {
      button('Confirm').click();
      await Promise.resolve();
    });
    expect(host.textContent).toContain('Sam has turned off AI for their data');
    expect(button('Confirm')).toBeUndefined();
  });

  it('Cancel sends nothing', async () => {
    act(() => root.render(<ConfirmCard card={card} workspaceId={WS} />));
    await act(async () => {
      button('Cancel').click();
      await Promise.resolve();
    });
    expect(send).not.toHaveBeenCalled();
    expect(host.textContent).toContain('Cancelled. Nothing was sent.');
  });
});
