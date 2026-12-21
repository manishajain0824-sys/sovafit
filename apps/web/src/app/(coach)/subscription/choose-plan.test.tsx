// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('./actions', () => ({ startCheckout: vi.fn() }));

const { ChoosePlan } = await import('./choose-plan');

let root: Root;
let host: HTMLElement;
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name)!;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  refresh.mockClear();
  delete (window as { Razorpay?: unknown }).Razorpay;
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('ChoosePlan', () => {
  it('shows what recurs before the payment window: price and renewal, monthly then yearly', () => {
    act(() => root.render(createElement(ChoosePlan, { onStart: vi.fn() })));
    expect(host.textContent).toContain('₹1,499 a month, renews every month');
    act(() => button('Yearly').click());
    expect(host.textContent).toContain('₹14,990 a year, renews every year');
  });

  it('a double tap starts one checkout; the buttons stay disabled while it runs', async () => {
    let release!: (v: { ok: false; code: 'checkout_busy' }) => void;
    const onStart = vi.fn(() => new Promise<{ ok: false; code: 'checkout_busy' }>((r) => (release = r)));
    act(() => root.render(createElement(ChoosePlan, { onStart: onStart })));
    act(() => {
      button('Choose Pro').click();
      button('Choose Pro').click();
      button('Choose Solo').click();
    });
    await settle();
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledWith({ tier: 'pro', interval: 'monthly' });
    expect(button('Choose Solo').getAttribute('aria-disabled')).toBe('true');
    release({ ok: false, code: 'checkout_busy' });
    await settle();
    expect(host.textContent).toContain('a lot of payments');
    expect(button('Choose Solo').getAttribute('aria-disabled')).not.toBe('true');
  });

  it('sends the chosen interval and opens Checkout with the subscription id; the plan is not claimed as active', async () => {
    const opened: Record<string, unknown>[] = [];
    (window as unknown as { Razorpay: unknown }).Razorpay = class {
      constructor(public options: Record<string, unknown>) {
        opened.push(options);
      }
      open() {}
      on() {}
    };
    const onStart = vi.fn(() => Promise.resolve({ ok: true as const, subscriptionId: 'sub_1', keyId: 'rzp_test_k' }));
    act(() => root.render(createElement(ChoosePlan, { onStart: onStart })));
    act(() => button('Yearly').click());
    act(() => button('Choose Studio').click());
    await settle();
    expect(onStart).toHaveBeenCalledWith({ tier: 'studio', interval: 'yearly' });
    expect(opened[0]).toMatchObject({ key: 'rzp_test_k', subscription_id: 'sub_1' });
    (opened[0]!.handler as () => void)();
    await settle();
    expect(host.textContent).toContain('being confirmed');
    expect(refresh).toHaveBeenCalled();
    // After a payment nothing can be tapped: a second tap would create a second subscription.
    expect(button('Choose Studio').getAttribute('aria-disabled')).toBe('true');
    expect(button('Choose Solo').getAttribute('aria-disabled')).toBe('true');
    act(() => button('Choose Solo').click());
    await settle();
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('closing the Checkout window frees the buttons again', async () => {
    const opened: Record<string, unknown>[] = [];
    (window as unknown as { Razorpay: unknown }).Razorpay = class {
      constructor(options: Record<string, unknown>) {
        opened.push(options);
      }
      open() {}
      on() {}
    };
    const onStart = vi.fn(() => Promise.resolve({ ok: true as const, subscriptionId: 'sub_1', keyId: 'k' }));
    act(() => root.render(createElement(ChoosePlan, { onStart: onStart })));
    act(() => button('Choose Solo').click());
    await settle();
    expect(button('Choose Pro').getAttribute('aria-disabled')).toBe('true');
    act(() => (opened[0]!.modal as { ondismiss: () => void }).ondismiss());
    expect(button('Choose Pro').getAttribute('aria-disabled')).not.toBe('true');
  });
});
