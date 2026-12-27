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

import { WhoReacted } from './message-actions';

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
function view(onClose: () => void, mine = false) {
  return (
    <WhoReacted
      rows={mine ? [...rows, { userId: 'sam', reaction: 'fire' as const, updatedAt: '2026-12-26T10:01:00Z', name: 'Sam' }] : rows}
      viewerId="sam"
      viewerName="Sam Mercer"
      nameOf={() => 'Marco'}
      anchor={anchor}
      canTakeOff
      onTakeOff={() => undefined}
      onClose={onClose}
    />
  );
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const key = (el: Element, k: string, shiftKey = false) => act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true })));

describe('WhoReacted focus', () => {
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
