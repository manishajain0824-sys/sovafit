// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveTargets } from '../../clients/[clientId]/food-tab/actions';
import { EditCaloriesDrawer } from './edit-calories-drawer';

vi.mock('../../clients/[clientId]/food-tab/actions', () => ({ saveTargets: vi.fn(() => Promise.resolve({ ok: true })) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

function mount() {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) { this.removeAttribute('open'); };
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(<EditCaloriesDrawer clientId="c1" firstName="Priya" goal={1700} protein={null} carbs={null} fat={null} figures={null} weekly={{ pattern: 'Linear', caption: null }} onSaved={() => {}} onClose={() => {}} />);
  });
  return document.querySelector<HTMLInputElement>('[data-testid="goal-input"] input, input[data-testid="goal-input"]')!;
}
function edit(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('Goal field: commas only after the field is left', () => {
  it('a middle edit is kept as typed while focused (no regrouping that moves the cursor), grouped on blur', () => {
    const el = mount();
    expect(el.value).toBe('1,700');
    edit(el, '1,8700'); // caret after "1,", typed 8
    expect(el.value).toBe('1,8700');
    act(() => { el.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); el.blur(); });
    expect(el.value).toBe('18,700');
  });
  it('a middle delete then insert (1,700 -> 1,00 -> 1,800) is read as typed', () => {
    const el = mount();
    edit(el, '1,00');
    expect(el.value).toBe('1,00');
    edit(el, '1,800');
    expect(el.value).toBe('1,800');
  });
});

describe('Look 7 M7: Save is solid before an edit', () => {
  it('Save is enabled with nothing changed and a tap only closes (no save); an empty goal disables it', () => {
    const el = mount();
    const save = document.querySelector<HTMLButtonElement>('[data-testid="goal-save"]')!;
    expect(save.disabled).toBe(false);
    const closed = vi.spyOn(HTMLDialogElement.prototype, 'close');
    act(() => { save.click(); });
    expect(closed).toHaveBeenCalled();
    closed.mockRestore();
    edit(el, '');
    const off = document.querySelector<HTMLButtonElement>('[data-testid="goal-save"]')!;
    expect(off.disabled || off.getAttribute('aria-disabled') === 'true').toBe(true);
  });
});

describe('A save whose call is rejected (dropped connection)', () => {
  it('shows the targets error and Save works again', async () => {
    vi.mocked(saveTargets).mockRejectedValueOnce(new Error('offline'));
    const el = mount();
    edit(el, '1800');
    const save = document.querySelector<HTMLButtonElement>('[data-testid="goal-save"]')!;
    await act(async () => { save.click(); await Promise.resolve(); });
    expect(document.body.textContent).toContain("Couldn't save the targets. Please try again.");
    expect(save.getAttribute('aria-busy')).not.toBe('true');
    await act(async () => { save.click(); await Promise.resolve(); });
    expect(saveTargets).toHaveBeenCalledTimes(2);
  });
});
