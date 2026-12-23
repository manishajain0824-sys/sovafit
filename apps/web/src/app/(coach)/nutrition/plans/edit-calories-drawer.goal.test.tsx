// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditCaloriesDrawer } from './edit-calories-drawer';

vi.mock('../../clients/[clientId]/food-tab/actions', () => ({ saveTargets: vi.fn(async () => ({ ok: true })) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

async function mount() {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<EditCaloriesDrawer clientId="c1" firstName="Priya" goal={1700} protein={null} carbs={null} fat={null} figures={null} weekly={{ pattern: 'Linear', caption: null }} onSaved={() => {}} onClose={() => {}} />);
  });
  return document.querySelector<HTMLInputElement>('[data-testid="goal-input"] input, input[data-testid="goal-input"]')!;
}
async function edit(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('Goal field: commas only after the field is left', () => {
  it('a middle edit is kept as typed while focused (no regrouping that moves the cursor), grouped on blur', async () => {
    const el = await mount();
    expect(el.value).toBe('1,700');
    await edit(el, '1,8700'); // caret after "1,", typed 8
    expect(el.value).toBe('1,8700');
    await act(async () => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); el.blur(); });
    expect(el.value).toBe('18,700');
  });
  it('a middle delete then insert (1,700 -> 1,00 -> 1,800) is read as typed', async () => {
    const el = await mount();
    await edit(el, '1,00');
    expect(el.value).toBe('1,00');
    await edit(el, '1,800');
    expect(el.value).toBe('1,800');
  });
});
