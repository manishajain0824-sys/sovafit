// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nearestFirst, UndoToast } from './undo-toast';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const escape = () => {
  const button = document.querySelector<HTMLButtonElement>('[data-testid="undo-toast"] button')!;
  button.focus();
  act(() => void button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
};

// "Form discarded": the form is deleted for good when the toast closes, so Escape must not close it early.
it('Escape does nothing on a toast that did not ask for it', () => {
  const onDone = vi.fn();
  act(() => root.render(<UndoToast text="Form discarded" onUndo={() => {}} onDone={onDone} />));
  escape();
  expect(onDone).not.toHaveBeenCalled();
  expect(document.querySelector('[data-testid="undo-toast"]')).not.toBeNull();
});

it('with onEscape: calls that, never onDone', () => {
  const onDone = vi.fn();
  const onEscape = vi.fn();
  act(() => root.render(<UndoToast text="Removed Squat" onUndo={() => {}} onDone={onDone} onEscape={onEscape} />));
  escape();
  expect(onEscape).toHaveBeenCalledOnce();
  expect(onDone).not.toHaveBeenCalled();
});

it('nearestFirst: the next one, then the previous one, outwards', () => {
  expect(nearestFirst(['a', 'b', 'c', 'd', 'e'], 2)).toEqual(['d', 'b', 'e', 'a']);
  expect(nearestFirst(['a'], 0)).toEqual([]);
});
