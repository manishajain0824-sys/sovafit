// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/components/ui', () => ({
  Button: ({ children }: { children: React.ReactNode }) => <button type="submit">{children}</button>,
  // eslint-disable-next-line no-restricted-syntax -- a stand-in for the real ErrorText
  ErrorText: ({ code }: { code: string }) => <p role="alert">{code}</p>,
}));
vi.mock('@/lib/touch-device', () => ({ isTouchDevice: () => false }));

import { MessageMenu, WhoReacted, type MenuOpen } from './message-actions';

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const rows = [{ userId: 'marco', reaction: 'muscle' as const, updatedAt: '2026-12-26T10:00:00Z', name: 'Marco' }];
const anchor = { top: 100, left: 10, width: 20, height: 20 };
const bounds = { top: 0, left: 0, width: 800, height: 600 };
function view(onClose: () => void, mine = false) {
  return (
    <WhoReacted
      rows={mine ? [...rows, { userId: 'sam', reaction: 'fire' as const, updatedAt: '2026-12-26T10:01:00Z', name: 'Sam' }] : rows}
      viewerId="sam"
      viewerName="Sam Mercer"
      nameOf={() => 'Marco'}
      anchor={anchor}
      bounds={bounds}
      align="start"
      canTakeOff
      onTakeOff={() => undefined}
      onClose={onClose}
    />
  );
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const key = (el: Element, k: string, shiftKey = false) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true })));

describe('MessageMenu focus ring', () => {
  const open = (byKeyboard: boolean): MenuOpen => ({ id: 'm', mode: 'react', anchor, bubble: anchor, mine: false, items: [], canReact: true, myReaction: null, byKeyboard });
  const menu = (byKeyboard: boolean) => <MessageMenu open={open(byKeyboard)} touch={false} onReact={() => undefined} onPick={() => undefined} onClose={() => undefined} />;
  const frame = () => act(() => new Promise<void>((r) => requestAnimationFrame(() => r())));
  const quiet = () => document.querySelector('[data-no-ring]') !== null;

  it('opened by tap or mouse: the first button has focus but no ring, until a key is used', async () => {
    act(() => root.render(menu(false)));
    await frame();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('React with heart');
    expect(quiet()).toBe(true);
    key(document.activeElement!, 'ArrowRight');
    expect(document.activeElement?.getAttribute('aria-label')).not.toBe('React with heart');
    expect(quiet()).toBe(false);
  });
  it('opened by keyboard: the ring shows from the start', async () => {
    act(() => root.render(menu(true)));
    await frame();
    expect(quiet()).toBe(false);
  });
});

describe('WhoReacted focus', () => {
  it('writes the coach\'s own initials beside You', () => {
    act(() => root.render(view(vi.fn(), true)));
    expect(dialog().querySelector('li')!.textContent).toBe('SMYouClick to take it off🔥');
  });

  it('focuses the dialog itself, also with no reaction of your own, and Esc closes it', () => {
    const close = vi.fn();
    act(() => root.render(view(close)));
    expect(document.activeElement).toBe(dialog());
    key(dialog(), 'Escape');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('a live update (new onClose each render) does not pull focus back', () => {
    act(() => root.render(view(vi.fn(), true)));
    const take = dialog().querySelector<HTMLElement>('button')!;
    act(() => take.focus());
    act(() => root.render(view(vi.fn(), true)));
    expect(document.activeElement).toBe(take);
  });

  it('keeps Tab inside: from the last button to the first, and with no buttons nowhere', () => {
    act(() => root.render(view(vi.fn(), true)));
    const only = dialog().querySelector<HTMLElement>('button')!;
    act(() => only.focus());
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    act(() => void only.dispatchEvent(tab));
    expect(tab.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(only);
    act(() => root.render(view(vi.fn())));
    act(() => dialog().focus());
    const tab2 = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    act(() => void dialog().dispatchEvent(tab2));
    expect(tab2.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(dialog());
  });
});
