// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('@/lib/analytics/use-analytics-task', () => ({ useAnalyticsTask: () => () => undefined }));
vi.mock('@/components/ui', () => ({
  ErrorText: () => null,
  Button: ({ children, disabled }: { children: React.ReactNode; disabled?: boolean }) => (
    <button type="submit" disabled={disabled}>
      {children}
    </button>
  ),
}));

import { Composer } from './composer';

let root: Root;
let host: HTMLElement;
const onSend = vi.fn();

function mount(touch: boolean) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: touch && q === '(pointer: coarse)' }));
  act(() => root.render(<Composer onSend={onSend} initialBody="" />));
}
function typeText(el: HTMLTextAreaElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function pressEnter(el: HTMLElement, init: KeyboardEventInit = {}) {
  const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
  act(() => void el.dispatchEvent(e));
  return e;
}

beforeEach(() => {
  onSend.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('message box: Return', () => {
  it('on a computer Enter sends and Shift+Enter makes a new line', () => {
    mount(false);
    const area = host.querySelector('textarea')!;
    typeText(area, 'Hi');
    expect(pressEnter(area, { shiftKey: true }).defaultPrevented).toBe(false);
    expect(onSend).not.toHaveBeenCalled();
    expect(pressEnter(area).defaultPrevented).toBe(true);
    expect(onSend).toHaveBeenCalledTimes(1);
  });
  it('on a touch device (phone, iPad with a keyboard) Return makes a new line and sends nothing', () => {
    mount(true);
    const area = host.querySelector('textarea')!;
    typeText(area, 'Hi');
    expect(pressEnter(area).defaultPrevented).toBe(false);
    expect(onSend).not.toHaveBeenCalled();
  });
  it('on a touch device the Send button sends', () => {
    mount(true);
    typeText(host.querySelector('textarea')!, 'Hi');
    act(() => void host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    expect(onSend).toHaveBeenCalledTimes(1);
  });
});
